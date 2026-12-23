import type { AppDb } from '../data/db';
import type { ConflictEntry, FileEntry, OutboxEntry, Row, TableName } from '../data/types';
import { unsentCount } from '../data/unsent';
import {
  attachmentPath,
  BadFileError,
  decodeFile,
  encodeFile,
  gitBlobSha,
  pathOf,
  tableOf,
} from './codec';
import { downloadText, localRows, mergeFile, openFile } from './localFiles';
import { AuthError, NetworkError, RateLimitError, type Remote, StaleHeadError } from './remote';
import { allNotes, emptyTrash, removeLeftovers, shasOf } from './trash';

const SCHEMA = 1;
const META_PATH = 'meta.json';
const META_TEXT = `${JSON.stringify({ app: 'so-tay', schema: SCHEMA })}\n`;
const MAX_ATTEMPTS = 5;
const MAX_DOWNLOADS = 6;

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'offline' | 'waiting' | 'error' | 'needs-token' | 'needs-update';
  /** Số thay đổi chưa lên GitHub, tính tới lượt đồng bộ gần nhất. */
  pending: number;
  lastSyncedAt: number | null;
  progress?: { done: number; total: number };
  message?: string;
  /** Lúc nên thử lại. */
  retryAt?: number;
}

export interface SyncEngine {
  /** Không bao giờ ném lỗi; kết quả nằm trong getStatus(). */
  sync: () => Promise<void>;
  getStatus: () => SyncStatus;
  subscribe: (cb: (s: SyncStatus) => void) => () => void;
}

class NeedsUpdateError extends Error {}

interface Upload {
  path: string;
  text: string;
  sha: string;
  /** Các dòng trong outbox nằm trong file này, kèm thời điểm sửa của bản được gửi. */
  sent: { entry: OutboxEntry; updated_at: number }[];
}

export function createSyncEngine(
  db: AppDb,
  remote: Remote,
  opts: { sleep?: (ms: number) => Promise<void> } = {},
): SyncEngine {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const listeners = new Set<(s: SyncStatus) => void>();
  let status: SyncStatus = { state: 'idle', pending: 0, lastSyncedAt: null };
  /** File đính kèm đã tải lên trong lần mở app này nhưng có thể chưa vào commit nào. */
  const uploaded = new Set<string>();
  let networkFailures = 0;
  let running: Promise<void> | null = null;
  let queued: Promise<void> | null = null;

  function setStatus(next: SyncStatus): void {
    status = next;
    listeners.forEach((cb) => cb(status));
  }

  async function checkMeta(sha: string): Promise<void> {
    const text = await downloadText(remote, META_PATH, sha);
    let meta: { app?: unknown; schema?: unknown } | null;
    try {
      meta = JSON.parse(text) as typeof meta;
    } catch {
      throw new BadFileError(META_PATH);
    }
    if (meta?.app !== 'so-tay' || typeof meta.schema !== 'number') throw new BadFileError(META_PATH);
    if (meta.schema > SCHEMA) throw new NeedsUpdateError();
    await db.files.put({ path: META_PATH, sha, state: 'full', last_used_at: 0 });
  }

  /** Đưa mọi thay đổi trên GitHub về máy. Trả về commit đã hợp nhất. */
  async function pull(): Promise<string> {
    const head = await remote.head();
    const known = new Map((await db.files.toArray()).map((f) => [f.path, f]));
    const base = (await db.meta.get('base_commit'))?.value;
    const hasBad = [...known.values()].some((f) => f.state === 'bad');
    if (head === base && !hasBad) return head;

    const tree = await remote.tree(head);
    // Xem meta trước tiên: dữ liệu của bản app mới hơn thì không được đụng vào.
    const metaSha = tree.get(META_PATH);
    if (metaSha !== undefined && metaSha !== known.get(META_PATH)?.sha) await checkMeta(metaSha);

    const changed = [...tree].filter(([path, sha]) => {
      const file = known.get(path);
      return tableOf(path) !== null && (file?.sha !== sha || file.state === 'bad');
    });
    await downloadAll(changed);

    for (const [path, file] of known) if (!tree.has(path)) await requeue(path, file);
    // Bản thua đã lên GitHub ở lượt trước, nhưng mất mạng nên máy chưa biết.
    await db.conflicts.bulkDelete([...tree.keys()].filter((p) => p.startsWith('conflicts/')));
    const sentFiles = (await pendingAttachments()).filter((sha) => tree.has(attachmentPath(sha)));
    await markAttachmentsSent(sentFiles);
    await resendAttachments(tree);
    await db.meta.put({ key: 'base_commit', value: head });
    return head;
  }

  async function downloadAll(files: [path: string, sha: string][]): Promise<void> {
    const total = files.length;
    if (total === 0) return;
    let next = 0;
    let done = 0;
    let failed = false;
    const report = () => setStatus({ ...status, progress: { done, total } });

    const worker = async () => {
      while (!failed && next < total) {
        const [path, sha] = files[next++]!;
        try {
          await mergeFile(db, path, sha, decodeFile(path, await downloadText(remote, path, sha)));
        } catch (e) {
          if (!(e instanceof BadFileError)) {
            failed = true;
            throw e;
          }
          await markBad(path, sha);
        }
        done++;
        report();
      }
    };

    report();
    // Chờ mọi luồng dừng hẳn, để phần đã tải được ghi lại và lượt sau không phải tải lại.
    const results = await Promise.allSettled(Array.from({ length: MAX_DOWNLOADS }, worker));
    const error = results.find((r) => r.status === 'rejected');
    if (error) throw error.reason;
  }

  async function markBad(path: string, sha: string): Promise<void> {
    await db.transaction('rw', db.files, async () => {
      const last_used_at = (await db.files.get(path))?.last_used_at ?? 0;
      await db.files.put({ path, sha, state: 'bad', last_used_at });
    });
  }

  /** File biến mất khỏi GitHub: giữ dữ liệu trên máy và chờ gửi lại. */
  async function requeue(path: string, known: FileEntry): Promise<void> {
    const table = tableOf(path);
    // Đã dọn khỏi máy thì lấy lại trước, từ bản cũ mà GitHub vẫn giữ theo SHA.
    if (table && known.state !== 'bad') await openFile(db, remote, path);
    await db.transaction('rw', [db.files, db.outbox, ...(table ? [db.rows(table)] : [])], async () => {
      if (table) {
        const rows = await localRows(db, table, path);
        await db.outbox.bulkPut(rows.map((r) => ({ table, id: r.id })));
      }
      await db.files.delete(path);
    });
  }

  /** Tháng đã dọn mà có khoản mới thì tải phần cũ về trước, nếu không sẽ ghi đè mất phần đó. */
  async function completePartialFiles(): Promise<void> {
    for (const { path } of await db.files.filter((f) => f.state === 'partial').toArray()) {
      try {
        await openFile(db, remote, path);
      } catch (e) {
        if (!(e instanceof BadFileError)) throw e;
        await markBad(path, (await db.files.get(path))!.sha);
      }
    }
  }

  /**
   * Dựng nội dung mới của mọi file có thay đổi, từ mọi dòng thuộc file đó.
   * File mà máy không có đủ dòng thì bỏ qua, các dòng của nó vẫn chờ trong outbox.
   */
  async function collectUploads(): Promise<Upload[]> {
    const files = await db.transaction(
      'r',
      [db.outbox, db.files, db.categories, db.budgets, db.transactions, db.notes],
      async () => {
        const byPath = new Map<string, { table: TableName; sent: Upload['sent'] }>();
        for (const entry of await db.outbox.toArray()) {
          const row = await db.rows(entry.table).get(entry.id);
          if (!row) continue;
          const path = pathOf(entry.table, row);
          const file = byPath.get(path) ?? { table: entry.table, sent: [] };
          file.sent.push({ entry, updated_at: row.updated_at });
          byPath.set(path, file);
        }
        const out: { path: string; rows: Row[]; sent: Upload['sent'] }[] = [];
        for (const [path, { table, sent }] of byPath) {
          const file = await db.files.get(path);
          if (file && file.state !== 'full') continue;
          out.push({ path, sent, rows: await localRows(db, table, path) });
        }
        return out;
      },
    );
    return Promise.all(
      files.map(async ({ path, rows, sent }) => {
        const text = encodeFile(rows);
        return { path, text, sent, sha: await gitBlobSha(text) };
      }),
    );
  }

  async function push(parent: string): Promise<void> {
    await completePartialFiles();
    const known = new Map((await db.files.toArray()).map((f) => [f.path, f]));
    const uploads = await collectUploads();
    const conflicts = await db.conflicts.toArray();

    const files = new Map<string, string>();
    if (!known.has(META_PATH)) files.set(META_PATH, META_TEXT);
    for (const u of uploads) if (known.get(u.path)?.sha !== u.sha) files.set(u.path, u.text);
    for (const c of conflicts) files.set(c.path, c.text);

    let commit = parent;
    if (files.size > 0) {
      const changes = uploads.reduce((sum, u) => sum + u.sent.length, conflicts.length);
      commit = await remote.commit(parent, files, `sync: ${changes} thay đổi`);
    }
    await markSent(uploads, conflicts, commit, await gitBlobSha(META_TEXT), files.has(META_PATH));
  }

  async function markSent(
    uploads: Upload[],
    conflicts: ConflictEntry[],
    commit: string,
    metaSha: string,
    metaSent: boolean,
  ): Promise<void> {
    await db.transaction(
      'rw',
      [db.outbox, db.files, db.conflicts, db.meta, db.categories, db.budgets, db.transactions, db.notes],
      async () => {
        for (const u of uploads) {
          const last_used_at =
            (await db.files.get(u.path))?.last_used_at ??
            Math.max(...u.sent.map((s) => s.updated_at));
          await db.files.put({ path: u.path, sha: u.sha, state: 'full', last_used_at });
          for (const { entry, updated_at } of u.sent) {
            // Đã sửa tiếp trong lúc gửi thì giữ lại cho lượt sau.
            const row = await db.rows(entry.table).get(entry.id);
            if (row?.updated_at === updated_at) await db.outbox.delete([entry.table, entry.id]);
          }
        }
        if (metaSent) await db.files.put({ path: META_PATH, sha: metaSha, state: 'full', last_used_at: 0 });
        await db.conflicts.bulkDelete(conflicts.map((c) => c.path));
        await db.meta.put({ key: 'base_commit', value: commit });
      },
    );
  }

  const pendingAttachments = () => db.attachments.where('pending').equals(1).primaryKeys();
  const markAttachmentsSent = (shas: string[]) =>
    db.attachments.where('sha').anyOf(shas).modify({ pending: 0 });

  /** Máy khác xóa file cùng một ghi chú hết hạn, mà ghi chú trên máy này còn dùng: gửi lại. */
  async function resendAttachments(tree: Map<string, string>): Promise<void> {
    await db.transaction('rw', db.attachments, db.notes, db.stubs, async () => {
      const here = await db.attachments.where('pending').equals(0).primaryKeys();
      const missing = here.filter((sha) => !tree.has(attachmentPath(sha)));
      if (missing.length === 0) return;
      const inUse = shasOf(await allNotes(db));
      const again = missing.filter((sha) => inUse.has(sha));
      again.forEach((sha) => uploaded.delete(sha));
      await db.attachments.where('sha').anyOf(again).modify({ pending: 1 });
    });
  }

  /** Gửi file đính kèm sau phần chữ, trong commit riêng: file lớn gửi hỏng không giữ chân ghi chú. */
  async function pushAttachments(): Promise<void> {
    const shas = await pendingAttachments();
    if (shas.length === 0) return;
    for (const sha of shas) {
      if (uploaded.has(sha)) continue;
      const file = await db.attachments.get(sha);
      if ((await remote.upload(file!.data)) !== sha) throw new BadFileError(attachmentPath(sha));
      uploaded.add(sha);
    }
    const parent = (await db.meta.get('base_commit'))!.value as string;
    const paths = new Map(shas.map((sha) => [attachmentPath(sha), sha]));
    const commit = await remote.commit(parent, new Map(), `sync: ${shas.length} file`, paths);
    await markAttachmentsSent(shas);
    await db.meta.put({ key: 'base_commit', value: commit });
  }

  async function exchange(): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      const head = await pull();
      try {
        await emptyTrash(db, Date.now());
        await push(head);
        await pushAttachments();
        await removeLeftovers(db, remote);
        break;
      } catch (e) {
        if (!(e instanceof StaleHeadError) || attempt === MAX_ATTEMPTS) throw e;
        await sleep(2 ** attempt * 100 * (1 + Math.random()));
      }
    }
    const bad = (await db.files.toArray()).filter((f) => f.state === 'bad');
    if (bad.length > 0) throw new BadFileError(bad.map((f) => f.path).join(', '));
  }

  function describeError(e: unknown): Pick<SyncStatus, 'state' | 'message' | 'retryAt'> {
    if (e instanceof AuthError) {
      return { state: 'needs-token', message: 'Token không còn dùng được. Hãy tạo token mới.' };
    }
    if (e instanceof NeedsUpdateError) {
      return { state: 'needs-update', message: 'Dữ liệu do bản app mới hơn ghi. Hãy cập nhật app.' };
    }
    if (e instanceof RateLimitError) {
      return { state: 'waiting', message: e.message, retryAt: e.retryAt };
    }
    if (e instanceof NetworkError) {
      const seconds = Math.min(300, 5 * 2 ** networkFailures++);
      return {
        state: e.offline ? 'offline' : 'waiting',
        message: e.message,
        retryAt: Date.now() + seconds * 1000,
      };
    }
    if (e instanceof StaleHeadError) {
      return { state: 'error', message: 'Nhiều máy đang cùng ghi. App sẽ thử lại sau.' };
    }
    return { state: 'error', message: e instanceof Error ? e.message : 'Lỗi không rõ' };
  }

  const countPending = () => unsentCount(db);

  async function run(): Promise<void> {
    // Token hỏng hoặc app cũ thì gọi lại cũng vô ích; bộ đồng bộ được tạo mới sau khi sửa.
    if (status.state === 'needs-token' || status.state === 'needs-update') return;
    if (status.state === 'waiting' && status.retryAt !== undefined && Date.now() < status.retryAt) return;

    let lastSyncedAt = status.lastSyncedAt;
    let result: Pick<SyncStatus, 'state' | 'message' | 'retryAt'>;
    try {
      lastSyncedAt ??= ((await db.meta.get('last_synced_at'))?.value as number | undefined) ?? null;
      setStatus({ state: 'syncing', pending: await countPending(), lastSyncedAt });
      await exchange();
      networkFailures = 0;
      lastSyncedAt = Date.now();
      await db.meta.put({ key: 'last_synced_at', value: lastSyncedAt });
      result = { state: 'idle' };
    } catch (e) {
      result = describeError(e);
    }
    const pending = await countPending().catch(() => status.pending);
    setStatus({ ...result, pending, lastSyncedAt });
  }

  /** Hai tab cùng mở thì chỉ một tab đồng bộ mỗi lúc. */
  function runLocked(): Promise<void> {
    const locks = (globalThis.navigator as Partial<Navigator> | undefined)?.locks;
    return locks ? locks.request(`sync:${db.name}`, run) : run();
  }

  function start(): Promise<void> {
    running = runLocked().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    sync() {
      if (!running) return start();
      // Lượt đang chạy có thể đã đọc xong outbox, nên cần đúng một lượt nữa sau nó.
      queued ??= running.then(() => {
        queued = null;
        return start();
      });
      return queued;
    },
    getStatus: () => status,
    subscribe(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
  };
}
