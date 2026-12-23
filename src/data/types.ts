/**
 * Bản 2.0 bỏ sổ thu chi và checklist khỏi giao diện. Kiểu dữ liệu và phần đồng bộ của chúng vẫn còn,
 * để dữ liệu cũ không mất, thay đổi chưa gửi vẫn lên GitHub, và bản sao lưu vẫn đủ.
 */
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

/** Một ảnh hoặc file đính kèm. Nội dung nằm riêng ở `attachments/<sha>`. */
export interface Attachment {
  /** SHA mà git đặt cho nội dung: cùng nội dung thì cùng một file. */
  sha: string;
  name: string;
  type: string;
  size: number;
}

export interface Note extends Base {
  /** Checklist chỉ có ở ghi chú cũ, mở ra thì hiện dạng chữ (xem `asText`). */
  kind: 'text' | 'checklist';
  title: string;
  body: string;
  items: ChecklistItem[];
  color: string;
  labels: string[];
  pinned: boolean;
  archived: boolean;
  attachments?: Attachment[];
  /** Chỗ đứng do người dùng kéo tới, lớn thì đứng trước. Chưa kéo thì xếp theo lúc tạo. */
  position?: number;
  /** Đã xóa hẳn khỏi thùng rác: nội dung không còn, chỉ là dấu cho máy khác (xem `sync/trash.ts`). */
  purged?: true;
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
export type NoteStub = Omit<Note, 'body' | 'items' | 'created_at'> & {
  /** Bản rút gọn do app 1.0 tạo thì không có. */
  created_at?: number;
  snippet: string;
  stub: true;
};

/** Nội dung một file đính kèm đang có trên máy. */
export interface AttachmentData {
  sha: string;
  data: Uint8Array<ArrayBuffer>;
  /** 1: chưa lên GitHub, không được dọn. Là số vì IndexedDB không lập chỉ mục cho boolean. */
  pending: 0 | 1;
  last_used_at: number;
}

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
