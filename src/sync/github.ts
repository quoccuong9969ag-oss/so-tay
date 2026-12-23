import {
  AuthError,
  NetworkError,
  RateLimitError,
  type Remote,
  StaleHeadError,
  VERSIONS_PER_PAGE,
} from './remote';

const BRANCH = 'main';
const TIMEOUT_MS = 60_000;
/** File đính kèm lớn trên mạng di động cần lâu hơn. */
const FILE_TIMEOUT_MS = 5 * 60_000;

export interface GitHubConfig {
  owner: string;
  repo: string;
  token: string;
}

/** Phản hồi lỗi không thuộc các loại đã biết. Không kèm nội dung phản hồi hay header. */
class HttpError extends Error {
  override name = 'HttpError';
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function describe(status: number): string {
  switch (status) {
    case 403:
      return 'Token thiếu quyền: cần Contents ở mức Read and write cho repo dữ liệu';
    case 404:
      return 'Không thấy repo dữ liệu, hoặc token chưa được cấp quyền vào repo đó';
    case 409:
      return 'Repo dữ liệu đang trống: cần có sẵn một file, ví dụ README';
    default:
      return `GitHub báo lỗi ${status}`;
  }
}

function toBase64(data: Uint8Array): string {
  const CHUNK = 0x6000; // chia hết cho 3, nên ghép các đoạn lại vẫn đúng
  const parts: string[] = [];
  for (let i = 0; i < data.length; i += CHUNK) {
    parts.push(btoa(String.fromCharCode(...data.subarray(i, i + CHUNK))));
  }
  return parts.join('');
}

async function rateLimitedUntil(res: Response): Promise<number | null> {
  if (res.status !== 403 && res.status !== 429) return null;
  const retryAfter = Number(res.headers.get('Retry-After'));
  if (retryAfter > 0) return Date.now() + retryAfter * 1000;
  const reset = Number(res.headers.get('X-RateLimit-Reset'));
  if (res.headers.get('X-RateLimit-Remaining') === '0' && reset > 0) return reset * 1000;
  const secondary = /rate limit/i.test(await res.text().catch(() => ''));
  return res.status === 429 || secondary ? Date.now() + 60_000 : null;
}

export function createGitHubRemote({ owner, repo, token }: GitHubConfig): Remote {
  const root = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  async function request<T>(
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    read: (res: Response) => Promise<T>,
    body?: unknown,
    { accept = 'application/vnd.github+json', timeout = TIMEOUT_MS } = {},
  ): Promise<T> {
    let res: Response;
    try {
      res = await fetch(root + path, {
        method,
        // Không có dòng này, trình duyệt có thể trả bản cũ tới 60 giây.
        cache: 'no-store',
        headers: {
          Accept: accept,
          Authorization: `Bearer ${token}`,
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      // Bỏ lỗi gốc: không chắc nó không chứa header.
      throw new NetworkError(true);
    }
    if (!res.ok) {
      if (res.status === 401) throw new AuthError('Token không còn dùng được');
      if (res.status >= 500) throw new NetworkError(false);
      const retryAt = await rateLimitedUntil(res);
      if (retryAt !== null) throw new RateLimitError(retryAt);
      throw new HttpError(res.status, describe(res.status));
    }
    try {
      return await read(res);
    } catch {
      throw new NetworkError(true);
    }
  }

  const get = <T>(path: string) => request('GET', path, (r) => r.json() as Promise<T>);
  const send = <T>(method: 'POST' | 'PATCH', path: string, body: unknown) =>
    request(method, path, (r) => r.json() as Promise<T>, body);

  return {
    async check() {
      const isPrivate = (await get<{ private: boolean }>('')).private;
      // Tạo một blob rỗng không gắn vào đâu: cách duy nhất để biết token có quyền ghi hay không.
      if (isPrivate) await send('POST', '/git/blobs', { content: '', encoding: 'utf-8' });
      return { isPrivate };
    },

    async head() {
      return (await get<{ object: { sha: string } }>(`/git/ref/heads/${BRANCH}`)).object.sha;
    },

    async tree(commit) {
      const { tree, truncated } = await get<{
        truncated: boolean;
        tree: { path: string; type: string; sha: string }[];
      }>(`/git/trees/${commit}?recursive=1`);
      if (truncated) throw new Error('Repo dữ liệu có quá nhiều file, GitHub không liệt kê hết');
      return new Map(tree.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));
    },

    async blob(sha) {
      const { content } = await get<{ content: string }>(`/git/blobs/${sha}`);
      const bytes = Uint8Array.from(atob(content.replace(/\s/g, '')), (c) => c.charCodeAt(0));
      return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
    },

    async download(sha) {
      try {
        return await request(
          'GET',
          `/git/blobs/${sha}`,
          async (r) => new Uint8Array(await r.arrayBuffer()),
          undefined,
          { accept: 'application/vnd.github.raw+json', timeout: FILE_TIMEOUT_MS },
        );
      } catch (e) {
        if (e instanceof HttpError && e.status === 404) return null;
        throw e;
      }
    },

    async upload(data) {
      const body = { content: toBase64(data), encoding: 'base64' };
      const read = (r: Response) => r.json() as Promise<{ sha: string }>;
      return (await request('POST', '/git/blobs', read, body, { timeout: FILE_TIMEOUT_MS })).sha;
    },

    async commit(parent, files, message, uploaded = new Map()) {
      const base = await get<{ tree: { sha: string } }>(`/git/commits/${parent}`);
      const tree = await send<{ sha: string }>('POST', '/git/trees', {
        base_tree: base.tree.sha,
        tree: [
          ...[...files].map(([path, content]) => ({ path, mode: '100644', type: 'blob', content })),
          ...[...uploaded].map(([path, sha]) => ({ path, mode: '100644', type: 'blob', sha })),
        ],
      });
      const commit = await send<{ sha: string }>('POST', '/git/commits', {
        message,
        tree: tree.sha,
        parents: [parent],
      });
      try {
        await send('PATCH', `/git/refs/heads/${BRANCH}`, { sha: commit.sha, force: false });
      } catch (e) {
        if (e instanceof HttpError && (e.status === 422 || e.status === 409)) throw new StaleHeadError();
        throw e;
      }
      return commit.sha;
    },

    async versions(path, page) {
      const query = new URLSearchParams({
        path,
        sha: BRANCH,
        per_page: String(VERSIONS_PER_PAGE),
        page: String(page),
      });
      const commits = await get<{ sha: string; commit: { committer: { date: string } } }[]>(
        `/commits?${query}`,
      );
      return commits.map((c) => ({ commit: c.sha, date: Date.parse(c.commit.committer.date) }));
    },

    async fileAt(path, commit) {
      const encoded = path.split('/').map(encodeURIComponent).join('/');
      try {
        return await request(
          'GET',
          `/contents/${encoded}?ref=${commit}`,
          (r) => r.text(),
          undefined,
          { accept: 'application/vnd.github.raw+json' },
        );
      } catch (e) {
        if (e instanceof HttpError && e.status === 404) return null;
        throw e;
      }
    },
  };
}
