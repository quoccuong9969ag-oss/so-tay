import type { AppDb } from '../data/db';
import { pruneHistory } from '../data/history';
import type { FileEntry, MonthSummary, Note, NoteStub, Transaction } from '../data/types';
import { BadFileError, encodeFile, gitBlobSha, tableOf } from './codec';
import { addSummaries, makeMonthSummary } from './digest';
import type { SyncEngine } from './engine';
import { localRows, openFile, putDigest } from './localFiles';
import { NetworkError, RateLimitError, type Remote } from './remote';

/** Nội dung ghi chú và khoản thu chi không dùng trong ngần này ngày thì dọn khỏi máy. */
export const KEEP_DAYS = 3;
const DAY_MS = 86_400_000;
const PURGE_EVERY_MS = 6 * 3_600_000;
const MAX_DOWNLOADS = 6;

export type Loaded<T> =
  | { state: 'ready'; value: T }
  | { state: 'loading' }
  | { state: 'need-network' }
  | { state: 'missing' }
  | { state: 'error'; message: string };

const isAway = (f: FileEntry) => f.state === 'none' || f.state === 'partial';

function failed(e: unknown): { state: 'need-network' } | { state: 'error'; message: string } {
  if (e instanceof NetworkError || e instanceof RateLimitError) return { state: 'need-network' };
  return { state: 'error', message: e instanceof Error ? e.message : 'Lỗi không rõ' };
}

export function createCache(db: AppDb, remote: Remote) {
  async function openAll(
    paths: string[],
    onProgress?: (done: number, total: number) => void,
  ): Promise<void> {
    let next = 0;
    let done = 0;
    const worker = async () => {
      while (next < paths.length) {
        await openFile(db, remote, paths[next++]!);
        onProgress?.(++done, paths.length);
      }
    };
    await Promise.all(Array.from({ length: MAX_DOWNLOADS }, worker));
  }

  /** Dọn một file. Trả về false nếu có lý do để giữ lại. */
  async function purgeFile(path: string, oldest: number): Promise<boolean> {
    const table = tableOf(path)!;
    const rows = db.rows(table);
    // Đối chiếu với GitHub lần cuối trước khi xóa. SHA phải tính ngoài giao dịch.
    const text = encodeFile(await localRows(db, table, path));
    const sha = await gitBlobSha(text);

    return db.transaction('rw', [rows, db.outbox, db.files, db.stubs, db.months], async () => {
      const file = await db.files.get(path);
      if (file?.state !== 'full' || file.last_used_at >= oldest || file.sha !== sha) return false;
      const current = await localRows(db, table, path);
      if (encodeFile(current) !== text) return false;
      const unsent = await db.outbox.bulkGet(current.map((r) => [table, r.id]));
      if (unsent.some(Boolean)) return false;

      await putDigest(db, path, current);
      await rows.bulkDelete(current.map((r) => r.id));
      await db.files.put({ ...file, state: 'none' });
      return true;
    });
  }

  /** Các khoản có đủ nội dung trên máy của một tháng, tính theo `occurred_on`. */
  const monthRows = (month: string): Promise<Transaction[]> =>
    db.transactions
      .where('occurred_on')
      .between(`${month}-00`, `${month}-99`)
      .filter((r) => r.deleted_at === null)
      .toArray();

  return {
    monthRows,

    /** Mở một ghi chú, tải về nếu đã dọn. */
    async openNote(id: string): Promise<Loaded<Note>> {
      try {
        if (!(await db.notes.get(id)) && !(await db.stubs.get(id))) return { state: 'missing' };
        await openFile(db, remote, `notes/${id}.json`);
      } catch (e) {
        return failed(e);
      }
      const value = await db.notes.get(id);
      return value ? { state: 'ready', value } : { state: 'missing' };
    },

    /** Mọi khoản có `occurred_on` trong tháng, tải về các file còn thiếu. */
    async openMonth(month: string): Promise<Loaded<Transaction[]>> {
      try {
        const away = (await db.months.where('month').equals(month).toArray()).map((p) => p.path);
        const here = (await monthRows(month)).map((r) => `transactions/${r.bucket}.json`);
        await openAll([...new Set([...away, ...here])]);
      } catch (e) {
        return failed(e);
      }
      return { state: 'ready', value: await monthRows(month) };
    },

    /** Mọi ghi chú, mới sửa trước. Ghi chú đã dọn thì là bản rút gọn. */
    async listNotes(): Promise<(Note | NoteStub)[]> {
      const all = await db.transaction('r', db.notes, db.stubs, async () => [
        ...(await db.notes.toArray()),
        ...(await db.stubs.toArray()),
      ]);
      return all.sort((a, b) => b.updated_at - a.updated_at || (a.id < b.id ? -1 : 1));
    },

    /** Tổng của một tháng. Không cần mạng, kể cả khi các khoản đã dọn. */
    monthSummary(month: string): Promise<MonthSummary> {
      return db.transaction('r', db.transactions, db.months, async () => {
        const rows = await db.transactions
          .where('occurred_on')
          .between(`${month}-00`, `${month}-99`)
          .toArray();
        const parts = await db.months.where('month').equals(month).toArray();
        return addSummaries(month, [makeMonthSummary(month, rows), ...parts]);
      });
    },

    /** Tải mọi file còn thiếu có đường dẫn bắt đầu bằng `prefix`. Ném lỗi nếu không tải được đủ. */
    async loadAll(
      onProgress?: (done: number, total: number) => void,
      prefix = '',
    ): Promise<void> {
      const files = (await db.files.toArray()).filter((f) => f.path.startsWith(prefix));
      const bad = files.filter((f) => f.state === 'bad').map((f) => f.path);
      if (bad.length > 0) throw new BadFileError(bad.join(', '));
      await openAll(files.filter(isAway).map((f) => f.path), onProgress);
    },

    /** Dọn những file lâu không dùng. `visible`: các file đang hiện trên màn hình. */
    async purge(now: number, visible: Set<string>): Promise<{ files: number }> {
      const oldest = now - KEEP_DAYS * DAY_MS;
      let count = 0;
      for (const { path, state, last_used_at } of await db.files.toArray()) {
        const table = tableOf(path);
        if (table !== 'notes' && table !== 'transactions') continue;
        if (state !== 'full' || last_used_at >= oldest || visible.has(path)) continue;
        if (await purgeFile(path, oldest)) count++;
      }
      await pruneHistory(db);
      return { files: count };
    },
  };
}
export type Cache = ReturnType<typeof createCache>;

/** Dọn sau lượt đồng bộ thành công đầu tiên, rồi mỗi 6 giờ. Trả về hàm dừng. */
export function startPurging(
  engine: Pick<SyncEngine, 'subscribe'>,
  cache: Pick<Cache, 'purge'>,
  visible: () => Set<string>,
): () => void {
  let last = -Infinity;
  return engine.subscribe(({ state }) => {
    if (state !== 'idle' || Date.now() - last < PURGE_EVERY_MS) return;
    last = Date.now();
    // Dọn không được thì lần sau dọn tiếp; không ảnh hưởng tới dữ liệu.
    cache.purge(last, visible()).catch(() => {});
  });
}
