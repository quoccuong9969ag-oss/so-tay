import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AppDb } from '../data/db';
import { createRepo, type Repo } from '../data/repo';
import type { Draft, Note, Transaction } from '../data/types';
import { type Cache, createCache, startPurging } from './cache';
import { makeMonthSummary, makeStub } from './digest';
import { createSyncEngine, type SyncEngine, type SyncStatus } from './engine';
import { FakeRemote } from './fakeRemote';
import { NetworkError } from './remote';

const T0 = new Date('2026-12-22T03:00:00Z').getTime();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const DEC = 'transactions/2026-12.json';

interface Machine { db: AppDb; repo: Repo; engine: SyncEngine; cache: Cache }
let remote: FakeRemote;
let A: Machine;
let B: Machine;
let n = 0;
const machines: Machine[] = [];

function machine(): Machine {
  const db = new AppDb(`cache-${++n}`);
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
  id: 'n1', kind: 'text', title: 'Đi chợ', body: 'Gạo', items: [], color: 'none',
  labels: ['nhà'], pinned: false, archived: false, ...over,
});
const tx = (id: string, over: Partial<Draft<Transaction>> = {}): Draft<Transaction> => ({
  id, kind: 'expense', amount: 1000, category_id: 'c1', occurred_on: '2026-12-22', note: '', ...over,
});
const at = (ms: number) => vi.setSystemTime(T0 + ms);
const offline = () => { remote.hook = () => { throw new NetworkError(true); }; };
const online = () => { remote.hook = () => {}; };
const onGitHub = (path: string) => JSON.parse(remote.files.get(path)!) as { id: string }[];

async function sync(...ms: Machine[]) {
  for (const m of ms) {
    await m.engine.sync();
    expect(m.engine.getStatus()).toMatchObject({ state: 'idle' });
  }
}
const purge = (m: Machine, visible: string[] = []) => m.cache.purge(Date.now(), new Set(visible));

describe('khi nào dọn', () => {
  test('2 ngày 23 giờ chưa xóa; quá 3 ngày thì xóa', async () => {
    await A.repo.putRow('notes', note());
    await A.repo.putRow('transactions', tx('a'));
    await sync(A);
    at(2 * DAY + 23 * HOUR);
    expect(await purge(A)).toEqual({ files: 0 });
    at(3 * DAY + 1);
    expect(await purge(A)).toEqual({ files: 2 });
    expect(await A.db.notes.count()).toBe(0);
    expect(await A.db.transactions.count()).toBe(0);
  });

  test('mở xem lại hoặc sửa thì tính lại từ đầu', async () => {
    await A.repo.putRow('notes', note());
    await A.repo.putRow('transactions', tx('a'));
    await sync(A);
    at(2 * DAY);
    await A.cache.openNote('n1');
    await A.repo.putRow('transactions', tx('b'));
    await sync(A);
    at(4 * DAY);
    expect(await purge(A)).toEqual({ files: 0 });
    at(5 * DAY + 1);
    expect(await purge(A)).toEqual({ files: 2 });
  });

  test('còn trong outbox thì không xóa dù quá hạn', async () => {
    await A.repo.putRow('transactions', tx('a'));
    await sync(A);
    await A.repo.putRow('transactions', tx('b'));
    await A.repo.putRow('notes', note());
    at(9 * DAY);
    expect(await purge(A)).toEqual({ files: 0 });
    expect(await A.db.transactions.count()).toBe(2);
  });

  test('đang hiện trên màn hình thì không xóa', async () => {
    await A.repo.putRow('notes', note());
    await A.repo.putRow('notes', note({ id: 'n2' }));
    await sync(A);
    at(9 * DAY);
    expect(await purge(A, ['notes/n1.json'])).toEqual({ files: 1 });
    expect(await A.db.notes.toCollection().primaryKeys()).toEqual(['n1']);
  });

  test('danh mục và ngân sách không bao giờ bị dọn', async () => {
    await A.repo.putRow('categories', { id: 'c1', kind: 'expense', name: 'Ăn uống', icon: '🍜', color: '#ea580c', sort_order: 0 });
    await sync(A);
    at(99 * DAY);
    await purge(A);
    expect(await A.db.categories.count()).toBe(1);
  });

  test('nội dung trên máy khác bản trên GitHub thì không xóa', async () => {
    const row = await A.repo.putRow('notes', note());
    await sync(A);
    await A.db.notes.put({ ...row, body: 'ghi mà quên outbox' });
    at(9 * DAY);
    expect(await purge(A)).toEqual({ files: 0 });
  });

  test('sửa đúng lúc đang dọn: bản sửa không mất', async () => {
    for (let i = 0; i < 8; i++) await A.repo.putRow('notes', note({ id: `n${i}` }));
    await sync(A);
    at(9 * DAY);
    const edits = Array.from({ length: 8 }, async (_, i) => {
      for (let k = 0; k < i; k++) await A.db.meta.count();
      return A.repo.putRow('notes', note({ id: `n${i}`, body: 'mới' })).then(() => i, () => null);
    });
    const [saved] = await Promise.all([Promise.all(edits), purge(A)]);
    await sync(A);
    for (const i of saved.filter((x) => x !== null)) {
      expect(remote.files.get(`notes/n${i}.json`)).toContain('mới');
    }
    for (let i = 0; i < 8; i++) expect(await A.cache.openNote(`n${i}`)).toMatchObject({ state: 'ready' });
  });

  test('máy mới chỉ giữ nội dung của 3 ngày gần nhất', async () => {
    await A.repo.putRow('notes', note({ id: 'cu' }));
    at(5 * DAY);
    await A.repo.putRow('notes', note({ id: 'moi' }));
    await sync(A, B);
    await purge(B);
    expect(await B.db.notes.toCollection().primaryKeys()).toEqual(['moi']);
    expect((await B.cache.listNotes()).map((x) => x.id).sort()).toEqual(['cu', 'moi']);
  });

  test('chỉ dọn sau lượt đồng bộ thành công, rồi mỗi 6 giờ', () => {
    let emit!: (s: Partial<SyncStatus>) => void;
    const engine = { subscribe: (cb: (s: SyncStatus) => void) => {
      emit = (s) => cb(s as SyncStatus);
      return () => {};
    } };
    const run = vi.fn(() => Promise.resolve({ files: 0 }));
    const visible = new Set(['x']);
    startPurging(engine, { purge: run }, () => visible);
    for (const state of ['syncing', 'offline', 'error', 'waiting'] as const) emit({ state });
    expect(run).not.toHaveBeenCalled();
    emit({ state: 'idle' });
    expect(run).toHaveBeenCalledExactlyOnceWith(T0, visible);
    at(6 * HOUR - 1);
    emit({ state: 'idle' });
    expect(run).toHaveBeenCalledTimes(1);
    at(6 * HOUR);
    emit({ state: 'idle' });
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe('sau khi dọn', () => {
  test('danh sách ghi chú và tổng tháng không đổi', async () => {
    await A.repo.putRow('notes', note({ body: 'x'.repeat(300), pinned: true }));
    await A.repo.putRow('notes', note({ id: 'n2' }));
    await A.repo.softDelete('notes', 'n2');
    await A.repo.putRow('transactions', tx('a', { amount: 45_000 }));
    await A.repo.putRow('transactions', tx('b', { amount: 5_000, kind: 'income', occurred_on: '2026-12-01' }));
    await A.repo.putRow('transactions', tx('c'));
    await A.repo.softDelete('transactions', 'c');
    await sync(A);
    const months = await A.cache.monthSummary('2026-12');
    expect(months).toMatchObject({ income: 5_000, expense: 45_000 });
    const list = await A.cache.listNotes();
    at(9 * DAY);
    expect(await purge(A)).toEqual({ files: 3 });
    expect(await A.cache.monthSummary('2026-12')).toEqual(months);
    expect(await A.cache.listNotes()).toEqual(list.map((x) => makeStub(x as Note)));
  });

  test('mở lại thì tải về đúng bản cũ', async () => {
    const saved = await A.repo.putRow('notes', note());
    await A.repo.putRow('transactions', tx('a'));
    await sync(A);
    at(9 * DAY);
    await purge(A);
    expect(await A.cache.openNote('n1')).toEqual({ state: 'ready', value: saved });
    expect(await A.cache.openMonth('2026-12')).toMatchObject({ state: 'ready', value: [{ id: 'a' }] });
    expect(await A.db.stubs.count()).toBe(0);
    expect(await A.cache.monthSummary('2026-12')).toMatchObject({ expense: 1000 });
    expect(await purge(A)).toEqual({ files: 0 });
    await sync(A);
    expect(remote.count('commit')).toBe(1);
  });

  test('mất mạng, mở ghi chú đã dọn: need-network, không hiện ghi chú trống', async () => {
    await A.repo.putRow('notes', note());
    await A.repo.putRow('transactions', tx('a'));
    await sync(A);
    at(9 * DAY);
    await purge(A);
    offline();
    expect(await A.cache.openNote('n1')).toEqual({ state: 'need-network' });
    expect(await A.cache.openMonth('2026-12')).toEqual({ state: 'need-network' });
    expect(await A.cache.openNote('khong-co')).toEqual({ state: 'missing' });
    expect(await A.cache.openMonth('2020-01')).toEqual({ state: 'ready', value: [] });
  });

  test('không cho sửa ghi chú khi chưa tải nội dung', async () => {
    await A.repo.putRow('notes', note());
    await sync(A);
    at(9 * DAY);
    await purge(A);
    await expect(A.repo.putRow('notes', note({ body: '' }))).rejects.toThrow('tải');
    await expect(A.repo.softDelete('notes', 'n1')).rejects.toThrow('tải');
    expect(await A.db.outbox.count()).toBe(0);
  });

  test('máy khác sửa ghi chú đã dọn: bản rút gọn cập nhật, nội dung vẫn không giữ lại', async () => {
    await A.repo.putRow('notes', note());
    await sync(A, B);
    at(9 * DAY);
    await purge(A);
    await B.repo.putRow('notes', note({ title: 'Tên mới' }));
    await sync(B, A);
    expect(await A.db.notes.count()).toBe(0);
    expect(await A.cache.listNotes()).toMatchObject([{ title: 'Tên mới', stub: true }]);
    expect(await A.cache.openNote('n1')).toMatchObject({ value: { title: 'Tên mới', body: 'Gạo' } });
  });

  test('file của ghi chú đã dọn bị xóa trên GitHub: lấy lại từ bản cũ rồi gửi lại', async () => {
    await A.repo.putRow('notes', note());
    await sync(A);
    at(9 * DAY);
    await purge(A);
    remote.edit('notes/n1.json', null);
    await sync(A);
    expect(remote.files.get('notes/n1.json')).toContain('Gạo');
  });

  test('tải hết phần còn thiếu, có tiến độ', async () => {
    for (const id of ['n1', 'n2', 'n3']) await A.repo.putRow('notes', note({ id }));
    await sync(A);
    at(9 * DAY);
    await purge(A);
    const progress: [number, number][] = [];
    await A.cache.loadAll((done, total) => progress.push([done, total]));
    expect(progress.at(-1)).toEqual([3, 3]);
    expect(await A.db.notes.count()).toBe(3);
    offline();
    await expect(A.cache.loadAll()).resolves.toBeUndefined();
  });

  test('tải hết mà mất mạng thì báo lỗi', async () => {
    await A.repo.putRow('notes', note());
    await sync(A);
    at(9 * DAY);
    await purge(A);
    offline();
    await expect(A.cache.loadAll()).rejects.toThrow(NetworkError);
  });
});

describe('thêm khoản vào tháng đã dọn', () => {
  async function purgedMonth() {
    for (let i = 0; i < 50; i++) await A.repo.putRow('transactions', tx(`t${i}`));
    await sync(A);
    at(9 * DAY);
    expect(await purge(A)).toEqual({ files: 1 });
    offline();
    await A.repo.putRow('transactions', tx('moi'));
  }

  test('có mạng lại: GitHub có đủ 51 khoản', async () => {
    await purgedMonth();
    expect(await A.cache.monthSummary('2026-12')).toMatchObject({ expense: 51_000 });
    expect(await A.cache.openMonth('2026-12')).toEqual({ state: 'need-network' });
    online();
    await sync(A);
    expect(onGitHub(DEC)).toHaveLength(51);
    expect(await A.cache.monthSummary('2026-12')).toMatchObject({ expense: 51_000 });
    await sync(B);
    expect(await B.db.transactions.count()).toBe(51);
  });

  test('tải file cũ bị lỗi: không gửi file đó, khoản mới vẫn còn trong outbox', async () => {
    await purgedMonth();
    remote.hook = (op) => { if (op === 'blob') throw new NetworkError(false); };
    await A.engine.sync();
    expect(A.engine.getStatus()).toMatchObject({ state: 'waiting', pending: 1 });
    expect(onGitHub(DEC)).toHaveLength(50);
    expect(await A.db.transactions.count()).toBe(1);
  });

  test('máy khác cũng thêm trong lúc đó: đủ 52 khoản', async () => {
    await purgedMonth();
    online();
    await sync(B);
    await B.repo.putRow('transactions', tx('cua-b'));
    await sync(B, A, B);
    expect(onGitHub(DEC)).toHaveLength(52);
    expect(await A.db.transactions.toArray()).toEqual(await B.db.transactions.toArray());
  });
});

test('khoản dời từ tháng 12 sang tháng 1: sau khi dọn vẫn mở đúng tháng', async () => {
  await A.repo.putRow('transactions', tx('a'));
  await A.repo.putRow('transactions', tx('b'));
  await A.repo.putRow('transactions', tx('a', { occurred_on: '2027-01-02' }));
  await sync(A);
  at(9 * DAY);
  await purge(A);
  expect(await A.cache.monthSummary('2027-01')).toMatchObject({ expense: 1000 });
  expect(await A.cache.openMonth('2027-01')).toMatchObject({ state: 'ready', value: [{ id: 'a' }] });
  const dec = await A.cache.openMonth('2026-12');
  expect(dec.state === 'ready' && dec.value.map((t) => t.id)).toEqual(['b']);
});

describe('bản rút gọn', () => {
  const full: Note = { ...note(), created_at: 1, updated_at: 2, deleted_at: null };

  test('giữ đủ thứ danh sách cần, bỏ nội dung', () => {
    expect(makeStub(full)).toEqual({
      id: 'n1', kind: 'text', title: 'Đi chợ', snippet: 'Gạo', color: 'none', labels: ['nhà'],
      pinned: false, archived: false, updated_at: 2, created_at: 1, deleted_at: null, stub: true,
    });
  });
  test('đoạn đầu tối đa 100 ký tự, không cắt đôi emoji', () => {
    const { snippet } = makeStub({ ...full, body: '🛒'.repeat(200) });
    expect(snippet).toBe('🛒'.repeat(100));
  });
  test('checklist lấy chữ của các mục', () => {
    const items = [{ id: '1', text: 'Gạo', done: false }, { id: '2', text: 'Trứng', done: true }];
    expect(makeStub({ ...full, kind: 'checklist', body: '', items }).snippet).toBe('Gạo\nTrứng');
  });
  test('tổng hợp tháng theo ngày và theo danh mục, bỏ tháng khác và khoản đã xóa', () => {
    const row = (over: Partial<Transaction>): Transaction => ({
      ...tx('x'), bucket: '2026-12', created_at: 1, updated_at: 2, deleted_at: null, ...over });
    expect(makeMonthSummary('2026-12', [
      row({ amount: 10 }), row({ amount: 5, occurred_on: '2026-12-01' }),
      row({ amount: 7, kind: 'income', category_id: 'luong' }),
      row({ amount: 100, deleted_at: 3 }), row({ amount: 100, occurred_on: '2027-01-01' }),
    ])).toEqual({
      month: '2026-12', income: 7, expense: 15,
      days: [
        { date: '2026-12-01', income: 0, expense: 5 }, { date: '2026-12-22', income: 7, expense: 10 },
      ],
      categories: [
        { category_id: 'c1', kind: 'expense', total: 15, count: 2 },
        { category_id: 'luong', kind: 'income', total: 7, count: 1 },
      ],
    });
  });
});

describe('file đính kèm', () => {
  const data = new Uint8Array([0, 255, 10, 13]);
  const pending = async () => (await A.db.attachments.toArray()).map((a) => a.pending);

  test('chưa lên GitHub thì không dọn; đã lên thì dọn sau 3 ngày và mở lại tải về đúng', async () => {
    const sha = await A.repo.addAttachment(data);
    at(9 * DAY);
    await purge(A);
    expect(await pending()).toEqual([1]);
    await sync(A);
    expect(await pending()).toEqual([0]);
    await purge(A);
    expect(await A.db.attachments.count()).toBe(0);
    expect(await A.cache.openAttachment(sha)).toEqual({ state: 'ready', value: data });
    await purge(A); // vừa mở nên còn giữ
    expect(await A.db.attachments.count()).toBe(1);
  });

  test('GitHub chưa có, hoặc mất mạng, thì nói rõ là trường hợp nào', async () => {
    expect(await A.cache.openAttachment('a'.repeat(40))).toEqual({ state: 'missing' });
    remote.hook = () => { throw new NetworkError(true); };
    expect(await A.cache.openAttachment('a'.repeat(40))).toEqual({ state: 'need-network' });
  });

  test('nội dung tải về sai thì báo lỗi, không cất', async () => {
    remote.binaries.set('b'.repeat(40), data);
    expect(await A.cache.openAttachment('b'.repeat(40))).toMatchObject({ state: 'error' });
    expect(await A.db.attachments.count()).toBe(0);
  });
});
