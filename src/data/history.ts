import { Dexie } from 'dexie';
import { newId } from '../lib/ids';
import type { AppDb } from './db';
import type { HistoryEntry, Row, TableName } from './types';

const DAY_MS = 86_400_000;

export interface HistoryLimits {
  perRow: number;
  totalBytes: number;
  maxAgeDays: number;
}
const DEFAULT_LIMITS: HistoryLimits = { perRow: 30, totalBytes: 20 * 1024 * 1024, maxAgeDays: 3 };

export const historyEntry = (
  table: TableName,
  row: Row,
  reason: HistoryEntry['reason'],
  savedAt: number,
): HistoryEntry => ({ hid: newId(), table, row_id: row.id, saved_at: savedAt, reason, row });

/** Cất bản hiện tại của một dòng. Gọi bên trong giao dịch đang ghi dòng đó. */
export async function addHistory(
  db: AppDb,
  table: TableName,
  row: Row,
  reason: HistoryEntry['reason'],
  savedAt: number,
): Promise<void> {
  await db.history.add(historyEntry(table, row, reason, savedAt));
}

/** Các bản cũ của một dòng, mới trước. */
export function listHistory(db: AppDb, table: TableName, rowId: string): Promise<HistoryEntry[]> {
  return db.history
    .where('[table+row_id+saved_at]')
    .between([table, rowId, Dexie.minKey], [table, rowId, Dexie.maxKey])
    .reverse()
    .toArray();
}

export async function pruneHistory(db: AppDb, limits = DEFAULT_LIMITS): Promise<void> {
  const oldest = Date.now() - limits.maxAgeDays * DAY_MS;
  const encoder = new TextEncoder();

  await db.transaction('rw', db.history, db.outbox, async () => {
    const pending = new Set((await db.outbox.toArray()).map((o) => `${o.table}/${o.id}`));
    const perRow = new Map<string, number>();
    const drop: string[] = [];
    let bytes = 0;

    // Duyệt từ mới đến cũ, nên thứ vượt giới hạn luôn là bản cũ nhất.
    await db.history.orderBy('saved_at').reverse().each((entry) => {
      const key = `${entry.table}/${entry.row_id}`;
      const count = (perRow.get(key) ?? 0) + 1;
      const expired = entry.saved_at < oldest && !pending.has(key);
      if (expired || count > limits.perRow) {
        drop.push(entry.hid);
        return;
      }
      perRow.set(key, count);
      bytes += encoder.encode(JSON.stringify(entry)).length;
      if (bytes > limits.totalBytes) drop.push(entry.hid);
    });

    await db.history.bulkDelete(drop);
  });
}
