import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createGitHubRemote } from './github';
import { AuthError, NetworkError, RateLimitError, StaleHeadError } from './remote';

const TOKEN = 'github_pat_BIA_DAT_123';
const NOW = 1_800_000_000_000;
const API = 'https://api.github.com/repos/ai-do/kho';

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;
const fetchMock = vi.fn<Handler>();
const remote = createGitHubRemote({ owner: 'ai-do', repo: 'kho', token: TOKEN });

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const reply = (...responses: Response[]) => {
  for (const r of responses) fetchMock.mockResolvedValueOnce(r);
};
const sent = (i: number) => {
  const [url, init] = fetchMock.mock.calls[i]!;
  const body = init.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : undefined;
  return { url, method: init.method, headers: new Headers(init.headers), cache: init.cache, body };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('đọc', () => {
  test('gửi token ở header, không ở URL, và không dùng bộ nhớ đệm', async () => {
    reply(json({ object: { sha: 'abc' } }));
    expect(await remote.head()).toBe('abc');
    expect(sent(0)).toMatchObject({ url: `${API}/git/ref/heads/main`, method: 'GET', cache: 'no-store' });
    expect(sent(0).headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
  });

  test('repo private thì thử luôn quyền ghi, repo công khai thì không ghi gì', async () => {
    reply(json({ private: true }), json({ sha: 'x' }, 201), json({ private: false }));
    expect(await remote.check()).toEqual({ isPrivate: true });
    expect(sent(1)).toMatchObject({ method: 'POST', url: `${API}/git/blobs` });
    expect(await remote.check()).toEqual({ isPrivate: false });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  test('token chỉ có quyền đọc thì báo đúng quyền cần thêm', async () => {
    reply(json({ private: true }), json({ message: 'Resource not accessible' }, 403));
    await expect(remote.check()).rejects.toThrow('Contents ở mức Read and write');
  });

  test('cây chỉ gồm file, không gồm thư mục', async () => {
    reply(json({ truncated: false, tree: [
      { path: 'notes', type: 'tree', sha: 't' }, { path: 'notes/a.json', type: 'blob', sha: 'b' },
    ] }));
    expect(await remote.tree('c1')).toEqual(new Map([['notes/a.json', 'b']]));
    expect(sent(0).url).toBe(`${API}/git/trees/c1?recursive=1`);
  });

  test('cây bị cắt bớt thì báo lỗi, không coi là file bị xóa', async () => {
    reply(json({ truncated: true, tree: [] }));
    await expect(remote.tree('c1')).rejects.toThrow('quá nhiều file');
  });

  test('tiếng Việt qua base64 có xuống dòng không hỏng', async () => {
    const text = 'Đi chợ 🛒 mua gạo\n'.repeat(10);
    const content = Buffer.from(text).toString('base64').replace(/(.{60})/g, '$1\n');
    reply(json({ encoding: 'base64', content }));
    expect(await remote.blob('s')).toBe(text);
  });

  test('các phiên bản của một file', async () => {
    reply(json([{ sha: 'c9', commit: { committer: { date: '2026-12-22T03:00:00Z' } } }]));
    expect(await remote.versions('notes/a b.json', 2)).toEqual([
      { commit: 'c9', date: Date.parse('2026-12-22T03:00:00Z') },
    ]);
    const url = new URL(sent(0).url);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      path: 'notes/a b.json', sha: 'main', per_page: '20', page: '2',
    });
  });

  test('nội dung file ở một commit cũ, null nếu lúc đó chưa có', async () => {
    reply(new Response('Đi chợ'), json({}, 404));
    expect(await remote.fileAt('notes/a.json', 'c9')).toBe('Đi chợ');
    expect(sent(0).url).toBe(`${API}/contents/notes/a.json?ref=c9`);
    expect(await remote.fileAt('notes/a.json', 'c1')).toBeNull();
  });
});

describe('ghi', () => {
  const ok = () => [json({ tree: { sha: 'T0' } }), json({ sha: 'T1' }), json({ sha: 'C1' })];

  test('cây → commit → nhánh, luôn có force: false', async () => {
    reply(...ok(), json({}));
    expect(await remote.commit('C0', new Map([['a.json', 'ă']]), 'sync: 1 thay đổi')).toBe('C1');
    expect(sent(0)).toMatchObject({ method: 'GET', url: `${API}/git/commits/C0` });
    expect(sent(1)).toMatchObject({ method: 'POST', url: `${API}/git/trees`, body: {
      base_tree: 'T0', tree: [{ path: 'a.json', mode: '100644', type: 'blob', content: 'ă' }] } });
    expect(sent(2)).toMatchObject({ method: 'POST', url: `${API}/git/commits`, body: {
      message: 'sync: 1 thay đổi', tree: 'T1', parents: ['C0'] } });
    expect(sent(3)).toMatchObject({ method: 'PATCH', url: `${API}/git/refs/heads/main`, body: {
      sha: 'C1', force: false } });
  });

  test.each([422, 409])('%s khi cập nhật nhánh → StaleHeadError', async (status) => {
    reply(...ok(), json({}, status));
    await expect(remote.commit('C0', new Map(), 'm')).rejects.toThrow(StaleHeadError);
  });

  test('file đính kèm: gửi dạng base64, đưa vào cây bằng SHA, đọc lại nguyên từng byte', async () => {
    const data = Uint8Array.from({ length: 70_000 }, (_, i) => i % 256);
    reply(json({ sha: 'S' }, 201), ...ok(), json({}), new Response(data), json({}, 404));
    expect(await remote.upload(data)).toBe('S');
    expect(sent(0)).toMatchObject({ url: `${API}/git/blobs`, body: {
      encoding: 'base64', content: Buffer.from(data).toString('base64') } });
    await remote.commit('C0', new Map(), 'm', new Map([['attachments/S', 'S']]));
    expect(sent(2).body).toMatchObject({
      tree: [{ path: 'attachments/S', mode: '100644', type: 'blob', sha: 'S' }] });
    expect(await remote.download('S')).toEqual(data);
    expect(sent(5).headers.get('accept')).toBe('application/vnd.github.raw+json');
    expect(await remote.download('S')).toBeNull();
  });

  test('xóa file: gửi SHA null', async () => {
    reply(...ok(), json({}));
    await remote.commit('C0', new Map(), 'm', new Map([['attachments/S', null]]));
    expect(sent(1).body).toMatchObject({ tree: [{ path: 'attachments/S', sha: null }] });
  });

  test('422 ở bước khác không phải StaleHeadError', async () => {
    reply(json({ tree: { sha: 'T0' } }), json({}, 422));
    await expect(remote.commit('C0', new Map(), 'm')).rejects.not.toThrow(StaleHeadError);
  });
});

describe('lỗi', () => {
  const retryAt = async () => {
    const e: unknown = await remote.head().catch((err: unknown) => err);
    expect(e).toBeInstanceOf(RateLimitError);
    return (e as RateLimitError).retryAt - NOW;
  };

  test('401 → AuthError', async () => {
    reply(json({}, 401));
    await expect(remote.head()).rejects.toThrow(AuthError);
  });

  test('hết hạn mức → chờ theo X-RateLimit-Reset', async () => {
    reply(json({}, 403, {
      'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(NOW / 1000 + 90) }));
    expect(await retryAt()).toBe(90_000);
  });

  test.each([403, 429])('%s kèm Retry-After → chờ theo Retry-After', async (status) => {
    reply(json({}, status, { 'Retry-After': '30' }));
    expect(await retryAt()).toBe(30_000);
  });

  test('giới hạn phụ không ghi rõ thời gian → chờ 1 phút', async () => {
    reply(json({ message: 'You have exceeded a secondary rate limit.' }, 403), json({}, 429));
    expect(await retryAt()).toBe(60_000);
    expect(await retryAt()).toBe(60_000);
  });

  test('403 vì thiếu quyền không bị coi là quá hạn mức', async () => {
    reply(json({ message: 'Resource not accessible by personal access token' }, 403));
    await expect(remote.head()).rejects.toThrow('Contents');
  });

  test('5xx và mất mạng → NetworkError', async () => {
    reply(json({}, 502));
    await expect(remote.head()).rejects.toMatchObject({ name: 'NetworkError', offline: false });
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(remote.head()).rejects.toMatchObject({ name: 'NetworkError', offline: true });
  });

  test('đứt mạng khi đang đọc phản hồi → NetworkError', async () => {
    const body = new ReadableStream({ start: (c) => c.error(new TypeError('đứt')) });
    reply(new Response(body));
    await expect(remote.head()).rejects.toThrow(NetworkError);
  });

  test.each([400, 401, 403, 404, 409, 422, 429, 500])('token không lộ trong lỗi %s', async (status) => {
    reply(json({ message: `echo ${TOKEN}` }, status));
    const e = (await remote.head().catch((err: unknown) => err)) as Error;
    expect(e).toBeInstanceOf(Error);
    expect(`${e.message} ${e.stack} ${JSON.stringify(e)} ${String(e.cause)}`).not.toContain(TOKEN);
  });
  test('token không lộ trong lỗi mạng', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError(`Bearer ${TOKEN}`));
    const e = (await remote.head().catch((err: unknown) => err)) as Error;
    expect(`${e.message} ${e.stack} ${String(e.cause)}`).not.toContain(TOKEN);
  });
});
