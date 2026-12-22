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
  /** Trả về commit mới. Ném StaleHeadError nếu `parent` không còn là commit mới nhất. */
  commit(parent: string, files: Map<string, string>, message: string): Promise<string>;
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
