export type Kind = 'expense' | 'income';
export type TableName = 'categories' | 'budgets' | 'transactions' | 'notes';

/** Mốc thời gian tính bằng mili giây. */
export interface Base {
  id: string;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

export interface Category extends Base {
  kind: Kind;
  name: string;
  icon: string;
  color: string;
  sort_order: number;
}

export interface Budget extends Base {
  /** null là ngân sách tổng chi cả tháng. */
  category_id: string | null;
  amount: number;
}

export interface Transaction extends Base {
  /** Tháng "YYYY-MM" lúc tạo, không bao giờ đổi: quyết định khoản này nằm trong file nào. */
  bucket: string;
  kind: Kind;
  amount: number;
  category_id: string;
  /** "YYYY-MM-DD" */
  occurred_on: string;
  note: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Note extends Base {
  kind: 'text' | 'checklist';
  title: string;
  body: string;
  items: ChecklistItem[];
  color: string;
  labels: string[];
  pinned: boolean;
  archived: boolean;
}

export interface RowMap {
  categories: Category;
  budgets: Budget;
  transactions: Transaction;
  notes: Note;
}
export type Row = RowMap[TableName];

/** Phần dữ liệu nơi gọi cung cấp; các trường còn lại do kho dữ liệu tự quản. */
export type Draft<T> = Omit<T, 'created_at' | 'updated_at' | 'deleted_at' | 'bucket'>;

export interface HistoryEntry {
  hid: string;
  table: TableName;
  row_id: string;
  saved_at: number;
  reason: 'edit' | 'conflict' | 'restore' | 'delete';
  /** Bản TRƯỚC khi đổi. */
  row: Row;
}

/** Một dòng đã đổi trên máy nhưng chưa lên GitHub. */
export interface OutboxEntry {
  table: TableName;
  id: string;
}

/** Tình trạng một file trên GitHub, theo lần đồng bộ gần nhất. */
export interface FileEntry {
  path: string;
  /** SHA của nội dung đã hợp nhất vào máy. */
  sha: string;
  /**
   * full: máy có đủ mọi dòng. none: đã dọn khỏi máy. partial: đã dọn, rồi có dòng mới ghi thêm.
   * bad: không đọc được, nên không gửi gì vào file này.
   */
  state: 'full' | 'none' | 'partial' | 'bad';
  /** Lần cuối mở hoặc sửa thứ gì đó trong file. */
  last_used_at: number;
}

/** Bản rút gọn của ghi chú đã dọn khỏi máy, để danh sách vẫn hiện đủ. */
export type NoteStub = Omit<Note, 'body' | 'items' | 'created_at'> & { snippet: string; stub: true };

export interface MonthSummary {
  month: string;
  income: number;
  expense: number;
  days: { date: string; income: number; expense: number }[];
  categories: { category_id: string; kind: Kind; total: number; count: number }[];
}

/**
 * Phần đóng góp vào một tháng của một file đã dọn. Khoản đã sửa ngày nằm ở file của tháng khác,
 * nên một tháng có thể gồm nhiều phần, và một file có thể góp vào nhiều tháng.
 */
export type MonthPart = MonthSummary & { path: string };

/** Bản thua khi hai máy sửa trùng nhau, chờ gửi lên `conflicts/`. */
export interface ConflictEntry {
  path: string;
  text: string;
}

export interface MetaEntry {
  key: string;
  value: unknown;
}
