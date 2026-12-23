import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { AppDb } from '../../data/db';
import { createRepo, type Repo } from '../../data/repo';
import { testTransaction } from '../../data/testTransaction';
import type { Note } from '../../data/types';
import { type Cache, createCache } from '../../sync/cache';
import { createSyncEngine, type SyncEngine } from '../../sync/engine';
import { FakeRemote } from '../../sync/fakeRemote';
import { NetworkError } from '../../sync/remote';
import { saveConnection } from '../connect/connection';
import { testNote } from '../notes/testNote';
import { type Backup, createBackup } from './backup';

interface Machine { db: AppDb; repo: Repo; cache: Cache; engine: SyncEngine; remote: FakeRemote; backup: Backup }
let machines: Machine[] = [];
let n = 0;
function machine(): Machine {
  const db = new AppDb(`backup-${++n}`);
  const remote = new FakeRemote();
  const repo = createRepo(db);
  const cache = createCache(db, remote);
  const m = { db, remote, repo, cache, engine: createSyncEngine(db, remote), backup: createBackup({ db, repo, cache }) };
  machines.push(m);
  return m;
}
let A: Machine;
beforeEach(async () => {
  A = machine();
  await A.repo.putRow('categories', { id: 'c1', kind: 'expense', name: 'Ăn uống', icon: '🍜', color: '#ea580c', sort_order: 0 });
  await A.repo.putRow('transactions', testTransaction({ note: 'phở' }));
  await A.repo.putRow('transactions', testTransaction({ id: 't2', occurred_on: '2026-11-30' }));
  await A.repo.putRow('notes', testNote({ body: 'nội dung', labels: ['nhà'] }));
  await A.repo.putRow('notes', testNote({ id: 'n2', body: 'bỏ' }));
  await A.repo.softDelete('notes', 'n2');
  await A.repo.putRow('budgets', { id: 'b1', category_id: null, amount: 5 });
});
afterEach(async () => {
  await Promise.all(machines.map((m) => m.db.delete()));
  machines = [];
});
const purge = async (m: Machine) => {
  await m.engine.sync();
  await m.cache.purge(Date.now() + 4 * 86_400_000, new Set());
};
const json = async (m: Machine) => JSON.parse(JSON.stringify(await m.backup.exportJson())) as unknown;
const contents = async ({ db }: Machine) => {
  const all = await Promise.all([db.categories, db.budgets, db.transactions, db.notes].map((t) => t.toArray()));
  return all.map((rows) => (rows as object[]).map((r) => ({ ...r, updated_at: 0 })));
};

test('có tháng đã dọn vẫn xuất đủ', async () => {
  await purge(A);
  expect([await A.db.transactions.count(), await A.db.notes.count()]).toEqual([0, 0]);
  const file = await A.backup.exportJson();
  expect(file).toMatchObject({ app: 'so-tay', schema: 1 });
  expect(Object.values(file.data).map((rows) => rows.length)).toEqual([1, 1, 2, 2]);
});

test('đang tải để xuất mà app dọn máy thì vẫn xuất đủ', async () => {
  await A.engine.sync();
  await A.db.files.toCollection().modify({ last_used_at: 0 });
  // Chỉ một ghi chú đã dọn; các file khác đang đủ nhưng tới hạn dọn.
  await A.cache.purge(Date.now(), new Set([...A.remote.files.keys()].filter((p) => p !== 'notes/n1.json')));
  A.remote.hook = async (op) => {
    if (op === 'blob') await A.cache.purge(Date.now(), new Set());
  };
  const file = await A.backup.exportJson();
  expect(Object.values(file.data).map((rows) => rows.length)).toEqual([1, 1, 2, 2]);
});

test('thiếu dữ liệu mà mất mạng thì báo lỗi, không xuất file thiếu', async () => {
  await purge(A);
  A.remote.hook = () => { throw new NetworkError(true); };
  await expect(A.backup.exportJson()).rejects.toBeInstanceOf(NetworkError);
});

test('xuất rồi khôi phục vào máy trống ra dữ liệu giống hệt, trừ updated_at', async () => {
  const B = machine();
  expect(await B.backup.restoreJson(await json(A))).toEqual({ restored: 6 });
  expect(await contents(B)).toEqual(await contents(A));
  // Chưa có trên GitHub của máy B nên mọi dòng phải chờ gửi.
  expect(await B.db.outbox.count()).toBe(6);
  await B.engine.sync();
  expect(B.remote.files.has('notes/n1.json')).toBe(true);
});

test('khôi phục đè bản đang có và bản bị đè nằm trong lịch sử', async () => {
  const file = await json(A);
  await A.repo.putRow('notes', testNote({ body: 'viết sau', labels: ['nhà'] }));
  await purge(A);
  expect(await A.backup.restoreJson(file)).toEqual({ restored: 1 });
  expect((await A.db.notes.get('n1'))?.body).toBe('nội dung');
  expect(((await A.repo.listHistory('notes', 'n1'))[0]!.row as Note).body).toBe('viết sau');
});

test('thứ không có trong file thì giữ nguyên; khôi phục lại lần nữa không đổi gì', async () => {
  const file = await json(A);
  await A.repo.putRow('notes', testNote({ id: 'moi', body: 'mới' }));
  expect(await A.backup.restoreJson(file)).toEqual({ restored: 0 });
  expect((await A.db.notes.get('moi'))?.body).toBe('mới');
});

test('khoản đang nằm ở file tháng nào thì vẫn ở đó, không bị nhân đôi', async () => {
  const file = (await json(A)) as { data: { transactions: { id: string; bucket: string; amount: number }[] } };
  const row = file.data.transactions.find((t) => t.id === 't1')!;
  Object.assign(row, { bucket: '2025-01', amount: 7 });
  await A.backup.restoreJson(file);
  expect(await A.db.transactions.get('t1')).toMatchObject({ bucket: '2026-12', amount: 7 });
});

test('file sai định dạng không ghi gì', async () => {
  const good = (await json(A)) as { data: Record<string, unknown[]> };
  const B = machine();
  const bad: unknown[] = [
    null, 'chữ', {}, { ...good, exported_at: 'x' }, { ...good, app: 'khac' }, { ...good, schema: 2 }, { ...good, data: {} },
    { ...good, data: { ...good.data, notes: [{ id: 'x' }] } },
    { ...good, data: { ...good.data, notes: [testNote({ id: '../x' })] } },
    { ...good, data: { ...good.data, notes: [testNote(), testNote()] } },
    { ...good, data: { ...good.data, transactions: [testTransaction({ bucket: 'x' })] } },
    { ...good, data: { ...good.data, transactions: [testTransaction({ amount: 1.5 })] } },
  ];
  for (const file of bad) await expect(B.backup.restoreJson(file)).rejects.toThrow();
  expect((await contents(B)).flat()).toEqual([]);
  expect(await B.db.outbox.count()).toBe(0);
});

test('file xuất không chứa token', async () => {
  await saveConnection(A.db, { owner: 'ai-do', repo: 'kho', token: 'github_pat_BIA', expires_on: null });
  expect(JSON.stringify(await json(A))).not.toMatch(/github_pat_BIA|ai-do/);
});

test('ghi chú đã xóa hẳn khỏi thùng rác không vào bản sao lưu', async () => {
  await A.db.notes.update('n2', { deleted_at: Date.now() - 31 * 86_400_000 });
  await A.engine.sync();
  expect((await A.backup.exportJson()).data.notes.map((x) => x.id)).toEqual(['n1']);
});
