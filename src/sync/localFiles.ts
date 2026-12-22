import type { AppDb } from '../data/db';
import { addHistory } from '../data/history';
import { sameContent } from '../data/rows';
import type { Note, OutboxEntry, Row, TableName, Transaction } from '../data/types';
import { BadFileError, decodeFile, encodeFile, gitBlobSha, tableOf } from './codec';
import { makeMonthParts, makeStub } from './digest';
import { pickWinner } from './merge';
import type { Remote } from './remote';

/** Đọc ghi dữ liệu trên máy theo từng file của GitHub. Dùng chung cho đồng bộ và dọn dẹp. */

export function localRows(db: AppDb, table: TableName, path: string): Promise<Row[]> {
  switch (table) {
    case 'transactions':
      return db.transactions.where('bucket').equals(path.slice(-12, -5)).toArray();
    case 'notes':
      return db.notes.where('id').equals(path.slice('notes/'.length, -'.json'.length)).toArray();
    default:
      return db.rows(table).toArray();
  }
}

export async function downloadText(remote: Remote, path: string, sha: string): Promise<string> {
  const text = await remote.blob(sha);
  // Nội dung hỏng trên đường truyền hay sai bảng mã đều lộ ra ở đây.
  if ((await gitBlobSha(text)) !== sha) throw new BadFileError(path);
  return text;
}

/** Thay các dòng của một file bằng bản rút gọn. Gọi bên trong giao dịch. */
export async function putDigest(db: AppDb, path: string, rows: Row[]): Promise<void> {
  await dropDigest(db, path);
  if (tableOf(path) === 'notes') await db.stubs.bulkPut((rows as Note[]).map(makeStub));
  else await db.months.bulkPut(makeMonthParts(path, rows as Transaction[]));
}

async function dropDigest(db: AppDb, path: string): Promise<void> {
  if (tableOf(path) === 'notes') {
    await db.stubs.delete(path.slice('notes/'.length, -'.json'.length));
  } else {
    await db.months.where('path').equals(path).delete();
  }
}

/**
 * Hợp nhất nội dung một file trên GitHub vào máy, trong một giao dịch.
 * File đã dọn thì chỉ cập nhật bản rút gọn, trừ khi `open`: người dùng cần nội dung đầy đủ.
 * Với `open`, trả về false và không làm gì nếu file đã đổi sang bản khác trong lúc tải.
 */
export async function mergeFile(
  db: AppDb,
  path: string,
  sha: string,
  remoteRows: Row[],
  { open = false } = {},
): Promise<boolean> {
  const table = tableOf(path)!;
  const rows = db.rows(table);
  const tables = [rows, db.outbox, db.history, db.conflicts, db.files, db.stubs, db.months];
  return db.transaction('rw', tables, async () => {
    const file = await db.files.get(path);
    if (open && file?.sha !== sha) return false;
    if (!open && file?.state === 'none') {
      await putDigest(db, path, remoteRows);
      await db.files.put({ ...file, sha });
      return true;
    }

    const local = new Map((await localRows(db, table, path)).map((r) => [r.id, r]));
    const lastEdit = Math.max(0, ...remoteRows.map((r) => r.updated_at));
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
        if (unsent && !sameContent(ours, theirs)) await keepLoser(db, table, ours);
        await rows.put(theirs);
      }
      if (unsent) await db.outbox.delete([table, theirs.id]);
    }
    // Dòng chỉ có trên máy thì phải chờ gửi, kể cả khi trước đây đã từng gửi.
    await db.outbox.bulkPut([...local.keys()].map((id) => ({ table, id })));
    await dropDigest(db, path);
    await db.files.put({
      path,
      sha,
      state: 'full',
      last_used_at: open ? Date.now() : (file?.last_used_at ?? lastEdit),
    });
    return true;
  });
}

async function keepLoser(db: AppDb, table: TableName, row: Row): Promise<void> {
  await addHistory(db, table, row, 'conflict', Math.max(Date.now(), row.updated_at));
  await db.conflicts.put({
    path: `conflicts/${table}/${row.id}-${row.updated_at}.json`,
    text: encodeFile([row]),
  });
}

/** Bảo đảm máy có đủ mọi dòng của một file, tải về nếu thiếu, và ghi nhận là vừa dùng. */
export async function openFile(db: AppDb, remote: Remote, path: string): Promise<void> {
  for (;;) {
    const file = await db.files.get(path);
    if (file?.state === 'bad') throw new BadFileError(path);
    if (!file || file.state === 'full') {
      await db.files.update(path, { last_used_at: Date.now() });
      return;
    }
    const rows = decodeFile(path, await downloadText(remote, path, file.sha));
    await mergeFile(db, path, file.sha, rows, { open: true });
    // Quay lại kiểm tra: lượt đồng bộ chạy cùng lúc có thể vừa đổi file này.
  }
}
