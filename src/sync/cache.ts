import type { AppDb } from '../data/db';
import { pruneHistory } from '../data/history';
import type { FileEntry, MonthSummary, Note, NoteStub, Transaction } from '../data/types';
import { attachmentPath, BadFileError, encodeFile, gitBlobSha, tableOf } from './codec';
import { addSummaries, makeMonthSummary } from './digest';
import type { SyncEngine } from './engine';
import { localRows, openFile, putDigest } from './localFiles';
import { NetworkError, RateLimitError, type Remote } from './remote';
import { isPurged } from './trash';

/** Nội dung ghi chú, file đính kèm và khoản thu chi cũ không dùng trong ngần này ngày thì dọn khỏi máy. */
export const KEEP_DAYS = 3;
const DAY_MS = 86_400_000;
const PURGE_EVERY_MS = 6 * 3_600_000;
const MAX_DOWNLOADS = 6;
const PURGE_BATCH = 100;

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

  /**
   * Dọn một nhóm file trong một giao dịch: mỗi giao dịch làm màn hình đọc lại dữ liệu một lần,
   * nên dọn từng file sẽ làm app đứng khi có hàng nghìn file. Trả về số file đã dọn.
   */
  async function purgeFiles(paths: string[], oldest: number): Promise<number> {
    // Đối chiếu với GitHub lần cuối trước khi xóa. SHA phải tính ngoài giao dịch.
    const checked = await Promise.all(
      paths.map(async (path) => {
        const table = tableOf(path)!;
        const text = encodeFile(await localRows(db, table, path));
        return { path, table, text, sha: await gitBlobSha(text) };
      }),
    );

    const tables = [db.notes, db.transactions, db.outbox, db.files, db.stubs, db.months];
    return db.transaction('rw', tables, async () => {
      let count = 0;
      for (const { path, table, text, sha } of checked) {
        // Có lý do để giữ lại thì bỏ qua file đó.
        const file = await db.files.get(path);
        if (file?.state !== 'full' || file.last_used_at >= oldest || file.sha !== sha) continue;
        const current = await localRows(db, table, path);
        if (encodeFile(current) !== text) continue;
        const unsent = await db.outbox.bulkGet(current.map((r) => [table, r.id]));
        if (unsent.some(Boolean)) continue;

        await putDigest(db, path, current);
        await db.rows(table).bulkDelete(current.map((r) => r.id));
        await db.files.put({ ...file, state: 'none' });
        count++;
      }
      return count;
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
    /** Nội dung một file đính kèm, tải về nếu máy chưa có. */
    async openAttachment(sha: string): Promise<Loaded<Uint8Array<ArrayBuffer>>> {
      try {
        const here = await db.attachments.get(sha);
        if (here) {
          await db.attachments.update(sha, { last_used_at: Date.now() });
          return { state: 'ready', value: here.data };
        }
        const data = await remote.download(sha);
        // Máy kia có thể đã gửi phần chữ nhưng chưa gửi xong file.
        if (!data) return { state: 'missing' };
        if ((await gitBlobSha(data)) !== sha) throw new BadFileError(attachmentPath(sha));
        await db.attachments.put({ sha, data, pending: 0, last_used_at: Date.now() });
        return { state: 'ready', value: data };
      } catch (e) {
        return failed(e);
      }
    },

    monthRows,

    /** Mở một ghi chú, tải về nếu đã dọn. */
    async openNote(id: string): Promise<Loaded<Note>> {
      try {
        const known = (await db.notes.get(id)) ?? (await db.stubs.get(id));
        if (!known || isPurged(known)) return { state: 'missing' };
        await openFile(db, remote, `notes/${id}.json`);
      } catch (e) {
        return failed(e);
      }
      const value = await db.notes.get(id);
      return value && !isPurged(value) ? { state: 'ready', value } : { state: 'missing' };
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

    /** Mọi ghi chú chưa xóa hẳn, mới sửa trước. Ghi chú đã dọn thì là bản rút gọn. */
    async listNotes(): Promise<(Note | NoteStub)[]> {
      const all = await db.transaction('r', db.notes, db.stubs, async () => [
        ...(await db.notes.toArray()),
        ...(await db.stubs.toArray()),
      ]);
      return all.filter((n) => !isPurged(n)).sort((a, b) => b.updated_at - a.updated_at || (a.id < b.id ? -1 : 1));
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
      const files = await db.transaction('rw', db.files, async () => {
        const matched = await db.files.filter((f) => f.path.startsWith(prefix)).toArray();
        // Ghi nhận cả file đang đủ là vừa dùng, để lượt dọn chạy cùng lúc không xóa mất.
        const full = matched.filter((f) => f.state === 'full');
        await db.files.bulkPut(full.map((f) => ({ ...f, last_used_at: Date.now() })));
        return matched;
      });
      const bad = files.filter((f) => f.state === 'bad').map((f) => f.path);
      if (bad.length > 0) throw new BadFileError(bad.join(', '));
      await openAll(files.filter(isAway).map((f) => f.path), onProgress);
    },

    /** Dọn những file lâu không dùng. `visible`: các file đang hiện trên màn hình. */
    async purge(now: number, visible: Set<string>): Promise<{ files: number }> {
      const oldest = now - KEEP_DAYS * DAY_MS;
      const paths = (await db.files.toArray())
        .filter(({ path, state, last_used_at }) => {
          const table = tableOf(path);
          if (table !== 'notes' && table !== 'transactions') return false;
          return state === 'full' && last_used_at < oldest && !visible.has(path);
        })
        .map((f) => f.path);
      let count = 0;
      for (let i = 0; i < paths.length; i += PURGE_BATCH) {
        count += await purgeFiles(paths.slice(i, i + PURGE_BATCH), oldest);
      }
      await db.attachments
        .where('last_used_at')
        .below(oldest)
        .and((a) => a.pending === 0)
        .delete();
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
