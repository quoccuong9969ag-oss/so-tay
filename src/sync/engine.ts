import type { AppDb } from '../data/db';
import { addHistory } from '../data/history';
import { sameContent } from '../data/rows';
import type { ConflictEntry, OutboxEntry, Row, TableName } from '../data/types';
import { BadFileError, decodeFile, encodeFile, gitBlobSha, pathOf, tableOf } from './codec';
import { pickWinner } from './merge';
import { AuthError, NetworkError, RateLimitError, type Remote, StaleHeadError } from './remote';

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
  sync(): Promise<void>;
  getStatus(): SyncStatus;
  subscribe(cb: (s: SyncStatus) => void): () => void;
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
  let networkFailures = 0;
  let running: Promise<void> | null = null;
  let queued: Promise<void> | null = null;

  function setStatus(next: SyncStatus): void {
    status = next;
    listeners.forEach((cb) => cb(status));
  }

  const localRows = (table: TableName, path: string): Promise<Row[]> => {
    switch (table) {
      case 'transactions':
        return db.transactions.where('bucket').equals(path.slice(-12, -5)).toArray();
      case 'notes':
        return db.notes.where('id').equals(path.slice('notes/'.length, -'.json'.length)).toArray();
      default:
        return db.rows(table).toArray();
    }
  };

  async function download(sha: string, path: string): Promise<string> {
    const text = await remote.blob(sha);
    // Nội dung hỏng trên đường truyền hay sai bảng mã đều lộ ra ở đây.
    if ((await gitBlobSha(text)) !== sha) throw new BadFileError(path);
    return text;
  }

  async function checkMeta(sha: string): Promise<void> {
    const text = await download(sha, META_PATH);
    let meta: { app?: unknown; schema?: unknown } | null;
    try {
      meta = JSON.parse(text) as typeof meta;
    } catch {
      throw new BadFileError(META_PATH);
    }
    if (meta?.app !== 'so-tay' || typeof meta.schema !== 'number') throw new BadFileError(META_PATH);
    if (meta.schema > SCHEMA) throw new NeedsUpdateError();
    await db.files.put({ path: META_PATH, sha, state: 'full' });
  }

  /** Hợp nhất một file vừa tải vào máy, trong một giao dịch. */
  async function mergeFile(path: string, sha: string, remoteRows: Row[]): Promise<void> {
    const table = tableOf(path)!;
    const rows = db.rows(table);
    await db.transaction('rw', [rows, db.outbox, db.history, db.conflicts, db.files], async () => {
      const local = new Map((await localRows(table, path)).map((r) => [r.id, r]));
      for (const theirs of remoteRows) {
        const ours = local.get(theirs.id);
        local.delete(theirs.id);
        const entry: OutboxEntry = { table, id: theirs.id };
        const winner = ours ? pickWinner(ours, theirs) : 'remote';

        if (winner === 'local') {
          await db.outbox.put(entry);
          continue;
        }
        const unsent = ours && (await db.outbox.get([table, theirs.id]));
        if (winner === 'remote') {
          if (unsent && !sameContent(ours, theirs)) await keepLoser(table, ours);
          await rows.put(theirs);
        }
        if (unsent) await db.outbox.delete([table, theirs.id]);
      }
      // Dòng chỉ có trên máy thì phải chờ gửi, kể cả khi trước đây đã từng gửi.
      await db.outbox.bulkPut([...local.keys()].map((id) => ({ table, id })));
      await db.files.put({ path, sha, state: 'full' });
    });
  }

  async function keepLoser(table: TableName, row: Row): Promise<void> {
    await addHistory(db, table, row, 'conflict', Math.max(Date.now(), row.updated_at));
    await db.conflicts.put({
      path: `conflicts/${table}/${row.id}-${row.updated_at}.json`,
      text: encodeFile([row]),
    });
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

    for (const path of known.keys()) if (!tree.has(path)) await requeue(path);
    // Bản thua đã lên GitHub ở lượt trước, nhưng mất mạng nên máy chưa biết.
    await db.conflicts.bulkDelete([...tree.keys()].filter((p) => p.startsWith('conflicts/')));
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
          await mergeFile(path, sha, decodeFile(path, await download(sha, path)));
        } catch (e) {
          if (!(e instanceof BadFileError)) {
            failed = true;
            throw e;
          }
          await db.files.put({ path, sha, state: 'bad' });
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

  /** File biến mất khỏi GitHub: giữ dữ liệu trên máy và chờ gửi lại. */
  async function requeue(path: string): Promise<void> {
    const table = tableOf(path);
    await db.transaction('rw', [db.files, db.outbox, ...(table ? [db.rows(table)] : [])], async () => {
      if (table) {
        const rows = await localRows(table, path);
        await db.outbox.bulkPut(rows.map((r) => ({ table, id: r.id })));
      }
      await db.files.delete(path);
    });
  }

  /** Dựng nội dung mới của mọi file có thay đổi, từ mọi dòng thuộc file đó. */
  async function collectUploads(): Promise<Upload[]> {
    const files = await db.transaction(
      'r',
      [db.outbox, db.categories, db.budgets, db.transactions, db.notes],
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
          out.push({ path, sent, rows: await localRows(table, path) });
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
    const known = new Map((await db.files.toArray()).map((f) => [f.path, f]));
    const uploads = (await collectUploads()).filter((u) => known.get(u.path)?.state !== 'bad');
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
          await db.files.put({ path: u.path, sha: u.sha, state: 'full' });
          for (const { entry, updated_at } of u.sent) {
            // Đã sửa tiếp trong lúc gửi thì giữ lại cho lượt sau.
            const row = await db.rows(entry.table).get(entry.id);
            if (row?.updated_at === updated_at) await db.outbox.delete([entry.table, entry.id]);
          }
        }
        if (metaSent) await db.files.put({ path: META_PATH, sha: metaSha, state: 'full' });
        await db.conflicts.bulkDelete(conflicts.map((c) => c.path));
        await db.meta.put({ key: 'base_commit', value: commit });
      },
    );
  }

  async function exchange(): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      const head = await pull();
      try {
        await push(head);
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

  const countPending = async () => (await db.outbox.count()) + (await db.conflicts.count());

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
