import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AppDb } from '../../data/db';
import { unsentCount } from '../../data/unsent';
import { createRepo } from '../../data/repo';
import {
  applyReset, type Connection, daysUntilExpiry, disconnect, loadConnection, parseConnection,
  saveConnection, verifyConnection, wouldReplaceData,
} from './connection';

const conn: Connection = { owner: 'ai-do', repo: 'kho', token: 'github_pat_BIA', expires_on: null };
const draft = { id: 'n1', kind: 'text' as const, title: 'a', body: '', items: [], color: 'none',
  labels: [], pinned: false, archived: false };
let db: AppDb;
let n = 0;
beforeEach(() => { db = new AppDb(`conn-${++n}`); });
afterEach(() => db.delete());

describe('kiểm tra thông tin nhập', () => {
  const form = { owner: ' ai-do ', repo: ' kho ', token: ' github_pat_BIA ', expires_on: '' };
  test('bỏ khoảng trắng thừa', () => expect(parseConnection(form)).toEqual(conn));
  test('giữ ngày hết hạn', () =>
    expect(parseConnection({ ...form, expires_on: '2027-01-31' }).expires_on).toBe('2027-01-31'));
  test('token không bắt đầu bằng github_pat_ bị từ chối', () => {
    expect(() => parseConnection({ ...form, token: 'ghp_123' })).toThrow('github_pat_');
  });
  test.each(['owner', 'repo', 'token'])('thiếu %s', (key) =>
    expect(() => parseConnection({ ...form, [key]: ' ' })).toThrow());
  test.each(['a/b', 'https://github.com/a/b', 'có dấu'])('tên repo sai: %s', (repo) =>
    expect(() => parseConnection({ ...form, repo })).toThrow('Tên repo'));
});

describe('kiểm tra với GitHub', () => {
  test('repo công khai thì từ chối kết nối và giải thích', async () => {
    const remote = { check: () => Promise.resolve({ isPrivate: false }) };
    await expect(verifyConnection(remote)).rejects.toThrow(/công khai.*private/i);
  });
  test('repo private thì được', async () => {
    await expect(verifyConnection({ check: () => Promise.resolve({ isPrivate: true }) })).resolves.toBeUndefined();
  });
});

describe('lưu và đổi kết nối', () => {
  const seedData = async () => {
    await createRepo(db).putRow('notes', draft);
    await db.meta.put({ key: 'base_commit', value: 'c1' });
  };

  test('lưu rồi đọc lại', async () => {
    expect(await loadConnection(db)).toBeNull();
    await saveConnection(db, conn);
    expect(await loadConnection(db)).toEqual(conn);
  });

  test('thay token cùng repo: dữ liệu còn nguyên', async () => {
    await saveConnection(db, conn);
    await seedData();
    const next = { ...conn, owner: 'Ai-Do', token: 'github_pat_MOI' };
    expect(await wouldReplaceData(db, next)).toBe(false);
    await saveConnection(db, next);
    await applyReset(db);
    expect(await db.notes.count()).toBe(1);
    expect(await db.outbox.count()).toBe(1);
    expect((await loadConnection(db))?.token).toBe('github_pat_MOI');
  });

  test('đổi sang repo khác: báo trước là sẽ thay dữ liệu, và chỉ xóa khi mở lại app', async () => {
    await saveConnection(db, conn);
    const other = { ...conn, repo: 'kho-khac' };
    expect(await wouldReplaceData(db, other)).toBe(false); // máy chưa có gì
    await seedData();
    expect(await wouldReplaceData(db, other)).toBe(true);
    await saveConnection(db, other);
    expect(await db.notes.count()).toBe(1);
    await applyReset(db);
    for (const t of db.tables) expect(await t.count(), t.name).toBe(t.name === 'meta' ? 1 : 0);
    expect(await loadConnection(db)).toEqual(other);
  });

  test('ngắt kết nối: mở lại thì máy trống, không còn token', async () => {
    await saveConnection(db, conn);
    await seedData();
    expect(await unsentCount(db)).toBe(1);
    await disconnect(db);
    expect(await loadConnection(db)).toBeNull();
    await applyReset(db);
    for (const t of db.tables) expect(await t.count(), t.name).toBe(0);
  });

  test('mở app bình thường không xóa gì', async () => {
    await seedData();
    await applyReset(db);
    expect(await db.notes.count()).toBe(1);
  });
});

test('số ngày còn lại của token', () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T18:00:00Z') }); // 1h sáng 23/12 ở VN
  expect(daysUntilExpiry({ ...conn, expires_on: '2027-01-06' })).toBe(14);
  expect(daysUntilExpiry({ ...conn, expires_on: '2026-12-22' })).toBe(-1);
  expect(daysUntilExpiry(conn)).toBeNull();
  vi.useRealTimers();
});
