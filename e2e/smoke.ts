/**
 * Thử đồng bộ với GitHub thật, trên một repo private chỉ dùng để thử.
 * Biến môi trường: SMOKE_OWNER, SMOKE_REPO (tên phải kết thúc bằng "-thu"), SMOKE_TOKEN.
 */
import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import { AppDb } from '../src/data/db';
import { createRepo } from '../src/data/repo';
import type { Draft, Note } from '../src/data/types';
import { createSyncEngine } from '../src/sync/engine';
import { createGitHubRemote } from '../src/sync/github';
import { StaleHeadError } from '../src/sync/remote';

function env(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Thiếu biến môi trường ${name}`);
  return value;
}

const repoName = env('SMOKE_REPO');
// Bài thử ghi dữ liệu bịa, nên không bao giờ được chạy trên repo dữ liệu thật.
if (!repoName.endsWith('-thu')) throw new Error('SMOKE_REPO phải là repo thử, tên kết thúc bằng "-thu"');

const remote = createGitHubRemote({
  owner: env('SMOKE_OWNER'),
  repo: repoName,
  token: env('SMOKE_TOKEN'),
});

function machine(name: string) {
  const db = new AppDb(name);
  const engine = createSyncEngine(db, remote);
  return {
    db,
    repo: createRepo(db),
    async sync() {
      await engine.sync();
      expect(engine.getStatus()).toMatchObject({ state: 'idle' });
    },
  };
}
const A = machine('A');
const B = machine('B');

const run = Date.now();
const id = `thu-${run}`;
const path = `notes/${id}.json`;
const note = (body: string): Draft<Note> => ({
  id, kind: 'text', title: 'Đi chợ 🛒', body, items: [], color: 'none',
  labels: ['thử'], pinned: false, archived: false,
});

test('repo thử là private', async () => {
  expect(await remote.check()).toEqual({ isPrivate: true });
});

test('ghi ở máy A, đọc lại y hệt ở máy B', async () => {
  await A.repo.putRow('notes', note('Gạo "ST25"\nTrứng'));
  await A.repo.putRow('transactions', {
    id, kind: 'expense', amount: 45_000, category_id: 'thu', occurred_on: '2026-12-22', note: 'phở',
  });
  await A.sync();
  await B.sync();
  expect(await B.db.notes.get(id)).toEqual(await A.db.notes.get(id));
  expect(await B.db.transactions.get(id)).toEqual(await A.db.transactions.get(id));
});

test('hai máy cùng sửa: bản sau thắng, bản thua vẫn còn', async () => {
  const loser = await A.repo.putRow('notes', note('bản A'));
  await new Promise((r) => setTimeout(r, 5));
  await B.repo.putRow('notes', note('bản B'));
  await B.sync();
  await A.sync();
  expect((await A.db.notes.get(id))?.body).toBe('bản B');
  expect((await A.repo.listHistory('notes', id))[0]).toMatchObject({
    reason: 'conflict', row: { body: 'bản A' },
  });
  const tree = await remote.tree(await remote.head());
  expect(tree.has(`conflicts/notes/${id}-${loser.updated_at}.json`)).toBe(true);
});

test('hai máy cùng gửi một lúc: không mất khoản nào', async () => {
  const add = (m: typeof A, suffix: string) =>
    m.repo.putRow('transactions', {
      id: `${id}-${suffix}`, kind: 'expense', amount: 1000, category_id: 'thu',
      occurred_on: '2026-12-22', note: '',
    });
  await Promise.all([add(A, 'a'), add(B, 'b')]);
  await Promise.all([A.sync(), B.sync()]);
  await A.sync();
  await B.sync();
  for (const m of [A, B]) {
    const ids = (await m.db.transactions.toArray()).map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining([`${id}-a`, `${id}-b`]));
  }
});

test('ghi dựa trên commit cũ thì GitHub từ chối', async () => {
  const [, older] = await remote.versions(path, 1);
  await expect(
    remote.commit(older!.commit, new Map([['khong-duoc-co.json', '[]\n']]), 'không được có'),
  ).rejects.toThrow(StaleHeadError);
});

test('đọc được phiên bản cũ của ghi chú', async () => {
  const versions = await remote.versions(path, 1);
  expect(versions.length).toBeGreaterThanOrEqual(2);
  expect(await remote.fileAt(path, versions.at(-1)!.commit)).toContain('ST25');
  expect(await remote.fileAt('khong-co.json', versions[0]!.commit)).toBeNull();
});
