import type { BrowserContext, Route } from '@playwright/test';
import { FakeRemote } from '../src/sync/fakeRemote';
import { StaleHeadError } from '../src/sync/remote';

/** Trả lời các lệnh gọi api.github.com của trình duyệt bằng GitHub giả lập. */
export async function serveFakeGitHub(context: BrowserContext, remote = new FakeRemote()) {
  const trees = new Map<string, Map<string, string>>();
  const commits = new Map<string, { parent: string; tree: string; message: string }>();
  const state = { remote, isPrivate: true };

  await context.route('https://api.github.com/**', async (route: Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/repos\/[^/]+\/[^/]+/, '');
    const key = `${request.method()} ${path}`;
    const reply = (body: unknown, status = 200) =>
      route.fulfill({ status, json: body, headers: { 'access-control-allow-origin': '*' } });

    if (request.method() === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': 'authorization, content-type',
          'access-control-allow-methods': 'GET, POST, PATCH',
        },
      });
    }
    if (key === 'GET ') return reply({ private: state.isPrivate });
    if (key === 'POST /git/blobs') return reply({ sha: 'blob' }, 201);
    if (key === 'GET /git/ref/heads/main') return reply({ object: { sha: await remote.head() } });
    if (key.startsWith('GET /git/trees/')) {
      const tree = await remote.tree(path.split('/').at(-1)!);
      return reply({
        truncated: false,
        tree: [...tree].map(([p, sha]) => ({ path: p, sha, type: 'blob' })),
      });
    }
    if (key.startsWith('GET /git/blobs/')) {
      const text = await remote.blob(path.split('/').at(-1)!);
      return reply({ content: Buffer.from(text).toString('base64') });
    }
    if (key.startsWith('GET /git/commits/')) return reply({ tree: { sha: 'base' } });
    if (key === 'GET /commits') {
      const query = new URL(request.url()).searchParams;
      const versions = await remote.versions(query.get('path')!, Number(query.get('page')));
      return reply(
        versions.map(({ commit, date }) => ({
          sha: commit,
          commit: { committer: { date: new Date(date).toJSON() } },
        })),
      );
    }
    if (key.startsWith('GET /contents/')) {
      const ref = new URL(request.url()).searchParams.get('ref')!;
      const text = await remote.fileAt(path.slice('/contents/'.length), ref);
      if (text === null) return reply({}, 404);
      return route.fulfill({ body: text, headers: { 'access-control-allow-origin': '*' } });
    }
    if (key === 'POST /git/trees') {
      const body = request.postDataJSON() as { tree: { path: string; content: string }[] };
      const sha = `tree-${trees.size}`;
      trees.set(sha, new Map(body.tree.map((f) => [f.path, f.content])));
      return reply({ sha }, 201);
    }
    if (key === 'POST /git/commits') {
      const body = request.postDataJSON() as { tree: string; parents: string[]; message: string };
      const sha = `commit-${commits.size}`;
      commits.set(sha, { parent: body.parents[0]!, tree: body.tree, message: body.message });
      return reply({ sha }, 201);
    }
    if (key === 'PATCH /git/refs/heads/main') {
      const { sha } = request.postDataJSON() as { sha: string };
      const commit = commits.get(sha)!;
      try {
        await remote.commit(commit.parent, trees.get(commit.tree)!, commit.message, sha);
        return await reply({});
      } catch (e) {
        if (e instanceof StaleHeadError) return reply({}, 422);
        throw e;
      }
    }
    return reply({ message: `Chưa giả lập ${key}` }, 404);
  });
  return state;
}
