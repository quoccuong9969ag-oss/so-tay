import { Dexie, type Table } from 'dexie';
import type {
  AttachmentData,
  Budget,
  Category,
  ConflictEntry,
  FileEntry,
  HistoryEntry,
  MetaEntry,
  Note,
  NoteStub,
  OutboxEntry,
  Row,
  TableName,
  Transaction,
} from './types';

export class AppDb extends Dexie {
  declare categories: Table<Category, string>;
  declare budgets: Table<Budget, string>;
  declare transactions: Table<Transaction, string>;
  declare notes: Table<Note, string>;
  declare outbox: Table<OutboxEntry, [TableName, string]>;
  declare history: Table<HistoryEntry, string>;
  declare files: Table<FileEntry, string>;
  declare stubs: Table<NoteStub, string>;
  declare conflicts: Table<ConflictEntry, string>;
  declare attachments: Table<AttachmentData, string>;
  declare meta: Table<MetaEntry, string>;

  constructor(name = 'so-tay') {
    super(name);
    this.version(1).stores({
      categories: 'id',
      budgets: 'id',
      transactions: 'id, occurred_on, category_id, bucket',
      notes: 'id, updated_at',
      outbox: '[table+id]',
      history: 'hid, [table+row_id+saved_at], saved_at',
      files: 'path',
      conflicts: 'path',
      stubs: 'id, updated_at',
      // Không còn dùng. Giữ khai báo vì xóa bảng phải tăng phiên bản kho.
      months: '[path+month], month',
      meta: 'key',
    });
    this.version(2).stores({ attachments: 'sha, pending, last_used_at' });
  }

  rows(table: TableName): Table<Row, string> {
    return this.table(table);
  }
}

/** Kho dữ liệu của app. Test tự tạo kho riêng. */
export const db = new AppDb();
