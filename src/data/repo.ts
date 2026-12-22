import { monthOf } from '../lib/dates';
import { pathOf } from '../sync/codec';
import type { AppDb } from './db';
import * as history from './history';
import { sameContent } from './rows';
import { defaultCategories } from './seed';
import type { Draft, HistoryEntry, Row, RowMap, TableName, Transaction } from './types';

type Change = {
  row: Row;
  reason: HistoryEntry['reason'];
  snapshot?: boolean | ((old: Row) => boolean);
};

/** Mọi thay đổi dữ liệu trên máy đều đi qua đây, để không thiếu outbox hay lịch sử. */
export function createRepo(db: AppDb) {
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((cb) => cb());

  /**
   * Đọc dòng hiện tại, để `change` quyết định bản mới (null: không đổi gì), rồi ghi dòng,
   * lịch sử và outbox trong cùng một giao dịch.
   */
  async function write(
    table: TableName,
    id: string,
    change: (old: Row | undefined) => Change | null,
  ): Promise<Row | undefined> {
    const rows = db.rows(table);
    const result = await db.transaction('rw', [rows, db.history, db.outbox, db.files, db.stubs], async () => {
      const old = await rows.get(id);
      // Sửa khi chưa có nội dung đầy đủ thì sẽ ghi đè mất phần chưa tải.
      if (!old && table === 'notes' && (await db.stubs.get(id))) {
        throw new Error('Ghi chú này chưa được tải về máy');
      }
      const next = change(old);
      if (!next || (old && sameContent(old, next.row))) return { row: old, changed: false };

      // Luôn tăng, kể cả khi đồng hồ lùi: bản sửa sau phải thắng khi đồng bộ.
      const updated_at = Math.max(Date.now(), (old?.updated_at ?? 0) + 1, next.row.updated_at + 1);
      const row = { ...next.row, updated_at };
      const { snapshot = true } = next;
      if (old && (typeof snapshot === 'function' ? snapshot(old) : snapshot)) {
        await history.addHistory(db, table, old, next.reason, updated_at);
      }
      await rows.put(row);
      await db.outbox.put({ table, id });
      await markUsed(pathOf(table, row));
      return { row, changed: true };
    });
    if (result.changed) notify();
    return result.row;
  }

  async function markUsed(path: string): Promise<void> {
    const file = await db.files.get(path);
    if (!file) return;
    const state = file.state === 'none' ? 'partial' : file.state;
    await db.files.put({ ...file, state, last_used_at: Date.now() });
  }

  function mustExist(row: Row | undefined, table: TableName, id: string): Row {
    if (!row) throw new Error(`Không có dòng ${table}/${id} trên máy`);
    return row;
  }

  return {
    /**
     * Thêm hoặc sửa. Dòng đã xóa thì vẫn ở trạng thái đã xóa; dùng `undelete` để lấy lại.
     * `snapshot`: có cất bản cũ vào lịch sử không; hàm thì được gọi với đúng bản sắp bị thay.
     */
    async putRow<K extends TableName>(
      table: K,
      draft: Draft<RowMap[K]>,
      opts: { snapshot?: boolean | ((old: RowMap[K]) => boolean) } = {},
    ): Promise<RowMap[K]> {
      if ('amount' in draft && !(Number.isSafeInteger(draft.amount) && Number(draft.amount) >= 0)) {
        throw new Error('Số tiền phải là số nguyên không âm');
      }
      const row = await write(table, draft.id, (old) => ({
        reason: 'edit',
        snapshot: opts.snapshot as Change['snapshot'],
        row: {
          ...old, // giữ cả trường lạ do bản app mới hơn thêm vào
          ...draft,
          ...(table === 'transactions' && {
            bucket:
              (old as Transaction | undefined)?.bucket ??
              // Khoản cũ mà máy đã dọn: theo file cũ, nếu không nó sẽ có ở hai file.
              (draft as Partial<Transaction>).bucket ??
              monthOf((draft as unknown as Transaction).occurred_on),
          }),
          created_at: old?.created_at ?? Date.now(),
          updated_at: old?.updated_at ?? 0,
          deleted_at: old?.deleted_at ?? null,
        } as unknown as Row,
      }));
      return row as RowMap[K];
    },

    async softDelete(table: TableName, id: string): Promise<Row> {
      const result = await write(table, id, (old) => {
        const row = mustExist(old, table, id);
        return row.deleted_at === null
          ? { row: { ...row, deleted_at: Date.now() }, reason: 'delete' }
          : null;
      });
      return result!;
    },

    async undelete(table: TableName, id: string): Promise<Row> {
      const result = await write(table, id, (old) => ({
        row: { ...mustExist(old, table, id), deleted_at: null },
        reason: 'restore',
      }));
      return result!;
    },

    /** Đưa một bản cũ trở lại. Bản hiện tại được cất vào lịch sử trước. */
    async restoreVersion(table: TableName, version: Row): Promise<Row> {
      const result = await write(table, version.id, () => ({
        row: { ...version, deleted_at: null },
        reason: 'restore',
      }));
      return result!;
    },

    /**
     * Ghi các dòng từ bản sao lưu, tất cả hoặc không gì cả. Bản bị đè được cất vào lịch sử,
     * dòng không có trong bản sao lưu thì giữ nguyên. Trả về số dòng thật sự đổi.
     */
    async restoreRows(data: { [K in TableName]: RowMap[K][] }): Promise<number> {
      const tables = Object.keys(data) as TableName[];
      const stores = [...tables.map((t) => db.rows(t)), db.history, db.outbox, db.files, db.stubs];
      const count = await db.transaction('rw', stores, async () => {
        const now = Date.now();
        let changed = 0;
        for (const table of tables) {
          const ids = data[table].map((r) => r.id);
          if (table === 'notes' && (await db.stubs.bulkGet(ids)).some(Boolean)) {
            throw new Error('Có ghi chú chưa được tải về máy');
          }
          const olds = await db.rows(table).bulkGet(ids);
          const rows: Row[] = [];
          const replaced: HistoryEntry[] = [];
          data[table].forEach((saved, i) => {
            const old = olds[i];
            const row: Row = {
              ...saved,
              // Khoản đã có thì ở nguyên file cũ, nếu không nó sẽ có ở hai file.
              ...(old && 'bucket' in old && { bucket: old.bucket }),
            };
            if (old && sameContent(old, row)) return;
            row.updated_at = Math.max(now, (old?.updated_at ?? 0) + 1, saved.updated_at + 1);
            rows.push(row);
            if (old) replaced.push(history.historyEntry(table, old, 'restore', row.updated_at));
          });
          await db.history.bulkAdd(replaced);
          await db.rows(table).bulkPut(rows);
          await db.outbox.bulkPut(rows.map((r) => ({ table, id: r.id })));
          for (const path of new Set(rows.map((r) => pathOf(table, r)))) await markUsed(path);
          changed += rows.length;
        }
        return changed;
      });
      if (count > 0) notify();
      return count;
    },

    /** Thêm các danh mục mặc định còn thiếu; không đụng tới danh mục đã sửa hoặc đã xóa. */
    async seedCategories(): Promise<void> {
      const added = await db.transaction('rw', db.categories, db.outbox, async () => {
        const existing = new Set(await db.categories.toCollection().primaryKeys());
        const missing = defaultCategories().filter((c) => !existing.has(c.id));
        await db.categories.bulkAdd(missing);
        await db.outbox.bulkPut(missing.map((c) => ({ table: 'categories' as const, id: c.id })));
        return missing.length;
      });
      if (added > 0) notify();
    },

    /** Gọi `cb` sau mỗi thay đổi trên máy. Trả về hàm hủy đăng ký. */
    onLocalWrite(cb: () => void): () => void {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },

    listHistory: (table: TableName, rowId: string) => history.listHistory(db, table, rowId),
    pruneHistory: (limits?: history.HistoryLimits) => history.pruneHistory(db, limits),
  };
}
export type Repo = ReturnType<typeof createRepo>;
