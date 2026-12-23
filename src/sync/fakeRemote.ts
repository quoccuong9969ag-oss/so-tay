import { gitBlobSha } from './codec';
import { type Remote, StaleHeadError, VERSIONS_PER_PAGE } from './remote';

type Op = 'head' | 'tree' | 'blob' | 'download' | 'upload' | 'commit' | 'committed';
/** Đánh dấu một file không phải chữ: phần sau là SHA của nội dung trong `binaries`. */
const BINARY = 'binary:';
interface Commit {
  parent: string | null;
  files: Map<string, string>;
  message: string;
  date: number;
}

/** GitHub giả lập trong bộ nhớ, chỉ dùng trong test. */
export class FakeRemote implements Remote {
  readonly commits = new Map<string, Commit>();
  readonly calls: string[] = [];
  /** Nội dung đã tải lên, theo SHA. */
  readonly binaries = new Map<string, Uint8Array<ArrayBuffer>>();
  /** Chạy trước mỗi thao tác; 'committed' chạy sau khi đã ghi xong. Ném lỗi để giả lập sự cố. */
  hook: (op: Op, arg: string) => void | Promise<void> = () => {};
  private current = 'c0';

  constructor() {
    const files = new Map([['README.md', '# data\n']]);
    this.commits.set('c0', { parent: null, files, message: 'Initial commit', date: 0 });
  }

  get files(): Map<string, string> {
    return this.commits.get(this.current)!.files;
  }

  /** Giả lập ai đó sửa thẳng trên GitHub. null là xóa file. */
  edit(path: string, text: string | null): void {
    const files = new Map(this.files);
    if (text === null) files.delete(path);
    else files.set(path, text);
    this.append(files, 'sửa tay');
  }

  count(op: Op): number {
    return this.calls.filter((c) => c === op).length;
  }

  private append(
    files: Map<string, string>,
    message: string,
    id = `c${this.commits.size}`,
  ): string {
    this.commits.set(id, { parent: this.current, files, message, date: this.commits.size * 1000 });
    this.current = id;
    return id;
  }

  private async on(op: Op, arg = ''): Promise<void> {
    this.calls.push(op);
    await this.hook(op, arg);
  }

  check() {
    return Promise.resolve({ isPrivate: true });
  }

  async head() {
    await this.on('head');
    return this.current;
  }

  async tree(commit: string) {
    await this.on('tree', commit);
    const out = new Map<string, string>();
    for (const [path, text] of this.commits.get(commit)!.files) {
      const isBinary = text.startsWith(BINARY);
      out.set(path, isBinary ? text.slice(BINARY.length) : await gitBlobSha(text));
    }
    return out;
  }

  async blob(sha: string) {
    await this.on('blob', sha);
    // Như GitHub: nội dung cũ vẫn lấy được theo SHA, kể cả khi file đã đổi hoặc bị xóa.
    for (const { files } of this.commits.values()) {
      for (const text of files.values()) if ((await gitBlobSha(text)) === sha) return text;
    }
    throw new Error(`Không có blob ${sha}`);
  }

  async download(sha: string) {
    await this.on('download', sha);
    return this.binaries.get(sha) ?? null;
  }

  async upload(data: Uint8Array) {
    const sha = await gitBlobSha(data);
    await this.on('upload', sha);
    this.binaries.set(sha, new Uint8Array(data));
    return sha;
  }

  /** `sha`: đặt sẵn tên cho commit mới, khi nơi gọi đã báo tên đó cho app. */
  async commit(
    parent: string,
    files: Map<string, string>,
    message: string,
    uploaded = new Map<string, string | null>(),
    sha?: string,
  ) {
    await this.on('commit', parent);
    if (parent !== this.current) throw new StaleHeadError();
    for (const s of uploaded.values()) if (s !== null && !this.binaries.has(s)) throw new Error(`Chưa tải lên ${s}`);
    const next = new Map([...this.files, ...files]);
    for (const [path, s] of uploaded) {
      if (s !== null) next.set(path, BINARY + s);
      else if (!next.delete(path)) throw new Error(`Không có ${path} để xóa`);
    }
    const id = this.append(next, message, sha);
    await this.on('committed', id);
    return id;
  }

  versions(path: string, page: number) {
    const out: { commit: string; date: number }[] = [];
    for (let id: string | null = this.current; id !== null; ) {
      const c: Commit = this.commits.get(id)!;
      const before = c.parent === null ? undefined : this.commits.get(c.parent)!.files.get(path);
      if (c.files.get(path) !== before) out.push({ commit: id, date: c.date });
      id = c.parent;
    }
    return Promise.resolve(out.slice((page - 1) * VERSIONS_PER_PAGE, page * VERSIONS_PER_PAGE));
  }

  fileAt(path: string, commit: string) {
    return Promise.resolve(this.commits.get(commit)?.files.get(path) ?? null);
  }
}
