import { Dexie, type Table } from 'dexie';
import type {
  Budget,
  Category,
  HistoryEntry,
  Note,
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
      stubs: 'id, updated_at',
      months: 'month',
      meta: 'key',
    });
  }

  rows(table: TableName): Table<Row, string> {
    return this.table(table);
  }
}

export const db = new AppDb();
