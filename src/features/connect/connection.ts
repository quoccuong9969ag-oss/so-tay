import type { AppDb } from '../../data/db';
import { todayLocal } from '../../lib/dates';
import type { GitHubConfig } from '../../sync/github';
import type { Remote } from '../../sync/remote';

const KEY = 'connection';
const RESET = 'reset';
const DAY_MS = 86_400_000;

export interface Connection extends GitHubConfig {
  /** "YYYY-MM-DD", chỉ để nhắc. null là không biết. */
  expires_on: string | null;
}

export interface ConnectionForm {
  owner: string;
  repo: string;
  token: string;
  expires_on: string;
}

/** Kiểm tra thông tin người dùng nhập. Ném lỗi có thông báo để hiện ra. */
export function parseConnection(form: ConnectionForm): Connection {
  const owner = form.owner.trim();
  const repo = form.repo.trim();
  const token = form.token.trim();
  if (!/^[A-Za-z0-9-]+$/.test(owner)) throw new Error('Tài khoản GitHub chưa đúng');
  if (!/^[A-Za-z0-9._-]+$/.test(repo)) {
    throw new Error('Tên repo chưa đúng: chỉ nhập tên, không nhập cả địa chỉ');
  }
  if (!token.startsWith('github_pat_')) {
    throw new Error('Cần fine-grained token, bắt đầu bằng github_pat_');
  }
  return { owner, repo, token, expires_on: form.expires_on || null };
}

export async function verifyConnection(remote: Pick<Remote, 'check'>): Promise<void> {
  if (!(await remote.check()).isPrivate) {
    throw new Error(
      'Repo này đang công khai, ai cũng đọc được ghi chú và thu chi của bạn. ' +
        'Hãy chuyển repo sang private rồi kết nối lại.',
    );
  }
}

export async function loadConnection(db: AppDb): Promise<Connection | null> {
  return ((await db.meta.get(KEY))?.value as Connection | undefined) ?? null;
}

const sameRepo = (a: Connection, b: Connection) =>
  a.owner.toLowerCase() === b.owner.toLowerCase() && a.repo.toLowerCase() === b.repo.toLowerCase();

/** Kết nối này trỏ tới repo khác, trong khi máy đang giữ dữ liệu của repo cũ. */
export async function wouldReplaceData(db: AppDb, next: Connection): Promise<boolean> {
  const current = await loadConnection(db);
  if (!current || sameRepo(current, next)) return false;
  const counts = await Promise.all([db.files.count(), db.outbox.count(), db.conflicts.count()]);
  return counts.some((c) => c > 0);
}

export async function unsentCount(db: AppDb): Promise<number> {
  return (await db.outbox.count()) + (await db.conflicts.count());
}

export async function saveConnection(db: AppDb, next: Connection): Promise<void> {
  const reset = await wouldReplaceData(db, next);
  await db.transaction('rw', db.meta, async () => {
    if (reset) await db.meta.put({ key: RESET, value: true });
    await db.meta.put({ key: KEY, value: next });
  });
}

export async function disconnect(db: AppDb): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    await db.meta.put({ key: RESET, value: true });
    await db.meta.delete(KEY);
  });
}

/**
 * Xóa dữ liệu của kết nối cũ, nếu lần trước có yêu cầu. Chạy lúc mở app, trước khi đồng bộ:
 * xóa ngay lúc bấm thì lượt đồng bộ đang dở có thể ghi dữ liệu cũ trở lại.
 */
export async function applyReset(db: AppDb): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    if (!(await db.meta.get(RESET))) return;
    const connection = await db.meta.get(KEY);
    await Promise.all(db.tables.map((t) => t.clear()));
    if (connection) await db.meta.put(connection);
  });
}

/** Số ngày tới hạn của token; âm là đã quá hạn, null là không biết. */
export function daysUntilExpiry({ expires_on }: Connection): number | null {
  if (!expires_on) return null;
  return Math.round((Date.parse(expires_on) - Date.parse(todayLocal())) / DAY_MS);
}
