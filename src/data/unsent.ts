import type { AppDb } from './db';

/** Số thay đổi trên máy chưa lên GitHub, gồm cả file đính kèm. */
export async function unsentCount(db: AppDb): Promise<number> {
  const counts = await Promise.all([
    db.outbox.count(),
    db.conflicts.count(),
    db.attachments.where('pending').equals(1).count(),
  ]);
  return counts.reduce((a, b) => a + b, 0);
}
