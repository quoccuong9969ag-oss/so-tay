import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AppDb } from '../data/db';
import { createRepo, type Repo } from '../data/repo';
import type { Draft, Note } from '../data/types';
import { type Cache, createCache } from './cache';
import { createSyncEngine, type SyncEngine } from './engine';
import { FakeRemote } from './fakeRemote';
import { NetworkError } from './remote';

const T0 = new Date('2026-12-22T03:00:00Z').getTime();
const DAY = 86_400_000;
const PATH = 'notes/n1.json';

interface Machine { db: AppDb; repo: Repo; engine: SyncEngine; cache: Cache }
let remote: FakeRemote;
let A: Machine;
let B: Machine;
let n = 0;
const machines: Machine[] = [];

function machine(): Machine {
  const db = new AppDb(`trash-${++n}`);
  const engine = createSyncEngine(db, remote, { sleep: () => Promise.resolve() });
  const m = { db, repo: createRepo(db), engine, cache: createCache(db, remote) };
  machines.push(m);
  return m;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: T0 });
  remote = new FakeRemote();
  A = machine();
  B = machine();
});
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(machines.splice(0).map((m) => m.db.delete()));
});

const note = (over: Partial<Draft<Note>> = {}): Draft<Note> => ({
  id: 'n1', kind: 'text', title: 'Đi chợ', body: 'Gạo', items: [], color: 'mint',
  labels: ['nhà'], pinned: true, archived: false, ...over,
});
const day = (days: number) => vi.setSystemTime(T0 + days * DAY);
const listed = async (m: Machine) => (await m.cache.listNotes()).map((x) => x.id);
const attachment = (sha: string) => ({ sha, name: 'riêng.png', type: 'image/png', size: 3 });

async function sync(...ms: Machine[]) {
  for (const m of ms) {
    await m.engine.sync();
    expect(m.engine.getStatus()).toMatchObject({ state: 'idle', pending: 0 });
  }
}
/** Tạo ghi chú rồi đưa vào thùng rác ở thời điểm T0; hai máy đều biết. */
async function trash(over: Partial<Draft<Note>> = {}) {
  await A.repo.putRow('notes', note(over));
  await A.repo.softDelete('notes', 'n1');
  await sync(A, B);
}

test('chưa đủ 30 ngày thì còn nguyên và lấy lại được', async () => {
  await trash();
  vi.setSystemTime(T0 + 30 * DAY - 1);
  await sync(A);
  expect(await listed(A)).toEqual(['n1']);
  await A.repo.undelete('notes', 'n1');
  expect(await A.db.notes.get('n1')).toMatchObject({ body: 'Gạo', deleted_at: null });
});

test('đủ 30 ngày thì mất ở mọi máy, GitHub chỉ còn dấu đã xóa không có nội dung', async () => {
  await trash();
  await A.repo.putRow('notes', note({ id: 'n2' }));
  day(30);
  await sync(A, B);
  for (const m of [A, B]) {
    expect(await listed(m)).toEqual(['n2']);
    expect(await m.cache.openNote('n1')).toEqual({ state: 'missing' });
  }
  expect(remote.files.get(PATH)).not.toMatch(/chợ|Gạo|nhà/);
  const commits = remote.commits.size;
  await sync(A, B, A);
  expect(remote.commits.size).toBe(commits);
});

test('ghi chú đã dọn khỏi máy cũng bị xóa, không cần tải nội dung về', async () => {
  await trash();
  day(4);
  await A.cache.purge(Date.now(), new Set());
  expect(await A.db.stubs.count()).toBe(1);
  day(30);
  remote.calls.length = 0;
  await sync(A);
  expect(remote.count('blob')).toBe(0);
  expect(await listed(A)).toEqual([]);
  expect(remote.files.get(PATH)).not.toContain('Gạo');
});

test('dấu đã xóa được dọn thành bản rút gọn thì vẫn không hiện lại', async () => {
  await trash();
  day(30);
  await sync(A);
  day(40);
  await A.cache.purge(Date.now(), new Set());
  expect(await A.db.stubs.count()).toBe(1);
  expect(await listed(A)).toEqual([]);
  expect(await A.cache.openNote('n1')).toEqual({ state: 'missing' });
});

test('máy lâu ngày không mở không đưa ghi chú đã xóa trở lại', async () => {
  await A.repo.putRow('notes', note());
  await sync(A, B);
  await A.repo.softDelete('notes', 'n1');
  await sync(A);
  day(30);
  await sync(A);
  day(90);
  await sync(B, A);
  expect(await listed(A)).toEqual([]);
  expect(await listed(B)).toEqual([]);
});

test('máy kia đã lấy lại lúc mất mạng thì bản lấy lại thắng', async () => {
  await trash();
  day(20);
  await B.repo.undelete('notes', 'n1');
  day(30);
  await sync(A);
  day(31);
  await sync(B, A);
  expect(await A.db.notes.get('n1')).toMatchObject({ body: 'Gạo', deleted_at: null });
  expect(await listed(A)).toEqual(['n1']);
});

test('lấy lại trên máy khác đã lên GitHub thì máy này không xóa', async () => {
  await trash();
  day(29);
  await B.repo.undelete('notes', 'n1');
  await sync(B);
  day(30);
  await sync(A);
  expect(await listed(A)).toEqual(['n1']);
  expect(remote.files.get(PATH)).toContain('Gạo');
});

test('mất mạng thì chưa xóa gì', async () => {
  await trash();
  day(30);
  remote.hook = () => { throw new NetworkError(true); };
  await A.engine.sync();
  expect(await listed(A)).toEqual(['n1']);
});

test('sửa tiếp bản đang mở sau khi đã bị xóa rồi lấy lại thì ghi chú hiện lại', async () => {
  await trash();
  day(30);
  await sync(A);
  await A.repo.putRow('notes', note({ body: 'giữ' }));
  await A.repo.undelete('notes', 'n1');
  await A.repo.softDelete('notes', 'n1');
  expect(await listed(A)).toEqual(['n1']);
});

test('xóa cả ảnh và bản sửa trùng của ghi chú, giữ ảnh mà ghi chú khác còn dùng', async () => {
  const own = await A.repo.addAttachment(new Uint8Array([1]));
  const shared = await A.repo.addAttachment(new Uint8Array([2]));
  await A.repo.putRow('notes', note({ id: 'n2', attachments: [attachment(shared)] }));
  await trash({ attachments: [attachment(own), attachment(shared)] });
  remote.edit('conflicts/notes/n1-5.json', 'cũ');
  remote.edit('conflicts/notes/n2-5.json', 'cũ');
  day(30);
  await sync(A);
  const files = [...remote.files.keys()];
  expect(files).not.toContain(`attachments/${own}`);
  expect(files).not.toContain('conflicts/notes/n1-5.json');
  expect(files).toEqual(expect.arrayContaining([`attachments/${shared}`, 'conflicts/notes/n2-5.json', PATH]));
  expect(await A.db.attachments.toCollection().primaryKeys()).toEqual([shared]);
  expect(remote.files.get(PATH)).not.toContain('riêng');
});

test('mất mạng trước khi xóa ảnh trên GitHub thì lượt sau xóa tiếp', async () => {
  const own = await A.repo.addAttachment(new Uint8Array([1]));
  await trash({ attachments: [attachment(own)] });
  day(30);
  const before = remote.count('commit');
  remote.hook = (op) => {
    if (op === 'commit' && remote.count('commit') === before + 2) throw new NetworkError(true);
  };
  await A.engine.sync();
  expect(A.engine.getStatus().state).toBe('offline');
  expect(remote.files.has(`attachments/${own}`)).toBe(true);
  remote.hook = () => {};
  day(31);
  await sync(A);
  expect(remote.files.has(`attachments/${own}`)).toBe(false);
});
