/** Số bản cũ mỗi lần `versions` trả về. */
export const VERSIONS_PER_PAGE = 20;

/** Nơi giữ bản chính của dữ liệu. Bản thật là GitHub; test dùng bản giả lập. */
export interface Remote {
  /** Cũng kiểm tra quyền ghi, nếu repo là private. */
  check(): Promise<{ isPrivate: boolean }>;
  head(): Promise<string>;
  /** Đường dẫn -> SHA của nội dung. */
  tree(commit: string): Promise<Map<string, string>>;
  blob(sha: string): Promise<string>;
  /** Nội dung nguyên gốc của một file đính kèm. null: GitHub không có. */
  download(sha: string): Promise<Uint8Array<ArrayBuffer> | null>;
  /** Tải nội dung lên và trả về SHA. Chưa thuộc commit nào cho tới khi đưa vào `uploaded`. */
  upload(data: Uint8Array): Promise<string>;
  /**
   * Trả về commit mới. Ném StaleHeadError nếu `parent` không còn là commit mới nhất.
   * `files`: đường dẫn -> chữ. `uploaded`: đường dẫn -> SHA của nội dung đã tải lên, null là xóa file.
   */
  commit(
    parent: string,
    files: Map<string, string>,
    message: string,
    uploaded?: Map<string, string | null>,
  ): Promise<string>;
  /** Các commit có đổi file này, mới trước. `page` tính từ 1. */
  versions(path: string, page: number): Promise<{ commit: string; date: number }[]>;
  fileAt(path: string, commit: string): Promise<string | null>;
}

/** Máy khác vừa ghi trước. */
export class StaleHeadError extends Error {
  override name = 'StaleHeadError';
}

export class AuthError extends Error {
  override name = 'AuthError';
}

export class RateLimitError extends Error {
  override name = 'RateLimitError';
  readonly retryAt: number;
  constructor(retryAt: number) {
    super('GitHub đang giới hạn tốc độ');
    this.retryAt = retryAt;
  }
}

/** Mất mạng, hoặc GitHub đang trục trặc. Thử lại sau thì có thể được. */
export class NetworkError extends Error {
  override name = 'NetworkError';
  readonly offline: boolean;
  constructor(offline: boolean) {
    super(offline ? 'Không kết nối được tới GitHub' : 'GitHub đang trục trặc');
    this.offline = offline;
  }
}
