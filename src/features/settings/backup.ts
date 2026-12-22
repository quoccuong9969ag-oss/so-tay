import type { AppDb } from '../../data/db';
import type { Repo } from '../../data/repo';
import type { RowMap, TableName } from '../../data/types';
import type { Cache } from '../../sync/cache';
import { isRow } from '../../sync/codec';

export interface BackupFile {
  app: 'so-tay';
  schema: 1;
  exported_at: string;
  data: { [K in TableName]: RowMap[K][] };
}

type Progress = (done: number, total: number) => void;

const TABLES: TableName[] = ['categories', 'budgets', 'transactions', 'notes'];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Kiểm tra file sao lưu. Sai bất kỳ chỗ nào thì ném lỗi, không nhận một phần. */
export function readBackup(file: unknown): BackupFile {
  if (!isObject(file) || file.app !== 'so-tay') {
    throw new Error('Đây không phải file sao lưu của Sổ Tay.');
  }
  if (file.schema !== 1) {
    throw new Error('File này do bản app khác tạo. Hãy cập nhật app rồi thử lại.');
  }
  const { data, exported_at } = file;
  const valid =
    typeof exported_at === 'string' &&
    !Number.isNaN(Date.parse(exported_at)) &&
    isObject(data) &&
    TABLES.every((table) => {
      const rows = data[table];
      return (
        Array.isArray(rows) &&
        rows.every((r) => isRow(table, r)) &&
        new Set(rows.map((r) => r.id)).size === rows.length
      );
    });
  if (!valid) throw new Error('File sao lưu bị hỏng hoặc thiếu dữ liệu.');
  return file as unknown as BackupFile;
}

/** Ô chữ bắt đầu bằng các dấu này sẽ bị Excel hiểu là công thức. */
function textCell(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function createBackup({ db, repo, cache }: { db: AppDb; repo: Repo; cache: Cache }) {
  /** Trong giao dịch đang đọc: chắc chắn chưa có gì bị dọn kể từ lúc tải xong. */
  async function mustBeComplete(prefix = ''): Promise<void> {
    const away = await db.files
      .filter((f) => f.path.startsWith(prefix) && f.state !== 'full')
      .count();
    if (away > 0) throw new Error('Dữ liệu trên máy chưa đủ. Hãy thử lại.');
  }

  return {
    /** Toàn bộ dữ liệu, kể cả thứ trong thùng rác. Không gồm token hay thông tin kết nối. */
    async exportJson(onProgress?: Progress): Promise<BackupFile> {
      await cache.loadAll(onProgress);
      return db.transaction(
        'r',
        [db.categories, db.budgets, db.transactions, db.notes, db.files],
        async () => {
          await mustBeComplete();
          return {
            app: 'so-tay',
            schema: 1,
            exported_at: new Date().toISOString(),
            data: {
              categories: await db.categories.toArray(),
              budgets: await db.budgets.toArray(),
              transactions: await db.transactions.toArray(),
              notes: await db.notes.toArray(),
            },
          };
        },
      );
    },

    async restoreJson(file: unknown, onProgress?: Progress): Promise<{ restored: number }> {
      const { data } = readBackup(file);
      // Cần đủ bản đang có để cất vào lịch sử trước khi đè.
      await cache.loadAll(onProgress);
      const { categories, budgets, transactions, notes } = data;
      return { restored: await repo.restoreRows({ categories, budgets, transactions, notes }) };
    },

    /** Các khoản từ ngày `from` tới ngày `to`, gồm cả hai. */
    async exportCsv(from: string, to: string, onProgress?: Progress): Promise<Blob> {
      const prefix = 'transactions/';
      await cache.loadAll(onProgress, prefix);
      const [rows, categories] = await db.transaction(
        'r',
        [db.transactions, db.categories, db.files],
        async () => {
          await mustBeComplete(prefix);
          return Promise.all([
            db.transactions.where('occurred_on').between(from, to, true, true).toArray(),
            db.categories.toArray(),
          ]);
        },
      );
      const names = new Map(categories.map((c) => [c.id, c.name]));
      const lines = rows
        .filter((r) => r.deleted_at === null)
        .sort((a, b) => (a.occurred_on < b.occurred_on ? -1 : a.occurred_on > b.occurred_on ? 1 : a.created_at - b.created_at))
        .map((r) =>
          [
            r.occurred_on,
            r.kind === 'income' ? 'Thu' : 'Chi',
            textCell(names.get(r.category_id) ?? ''),
            r.amount,
            textCell(r.note),
          ].join(','),
        );
      // BOM để Excel nhận ra tiếng Việt.
      const text = ['Ngày,Loại,Danh mục,Số tiền,Ghi chú', ...lines, ''].join('\r\n');
      return new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8' });
    },
  };
}
export type Backup = ReturnType<typeof createBackup>;
