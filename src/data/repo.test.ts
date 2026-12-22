import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AppDb } from './db';
import { createRepo, type Repo } from './repo';
import type { Draft, Note, Transaction } from './types';

const T0 = new Date('2026-12-22T03:00:00Z').getTime();
const DAY = 86_400_000;

let db: AppDb;
let repo: Repo;
let n = 0;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: T0 });
  db = new AppDb(`test-${++n}`);
  repo = createRepo(db);
});
afterEach(async () => {
  vi.useRealTimers();
  await db.delete();
});

const note = (over: Partial<Draft<Note>> = {}): Draft<Note> => ({
  id: 'n1', kind: 'text', title: 'Đi chợ', body: 'Gạo', items: [], color: 'none',
  labels: [], pinned: false, archived: false, ...over,
});
const tx = (over: Partial<Draft<Transaction>> = {}): Draft<Transaction> => ({
  id: 't1', kind: 'expense', amount: 45_000, category_id: 'c1',
  occurred_on: '2026-12-22', note: '', ...over,
});
const bodies = async (id = 'n1') =>
  (await repo.listHistory('notes', id)).map((h) => (h.row as Note).body);

describe('ghi', () => {
  test('ghi dòng, outbox và lịch sử cùng một giao dịch', async () => {
    await repo.putRow('notes', note());
    const saved = await repo.putRow('notes', note({ body: 'Trứng' }));
    expect(await db.notes.get('n1')).toEqual(saved);
    expect(await db.outbox.toArray()).toEqual([{ table: 'notes', id: 'n1' }]);
    expect(await repo.listHistory('notes', 'n1')).toMatchObject([
      { table: 'notes', row_id: 'n1', reason: 'edit', row: { body: 'Gạo' } },
    ]);
  });

  test('lỗi giữa chừng thì không ghi gì', async () => {
    const before = await repo.putRow('notes', note());
    await db.outbox.clear();
    // Outbox là bảng được ghi sau cùng, nên lỗi ở đây xảy ra khi dòng và lịch sử đã ghi.
    db.outbox.hook('creating', () => { throw new Error('hỏng'); });
    await expect(repo.putRow('notes', note({ body: 'Trứng' }))).rejects.toThrow('hỏng');
    expect(await db.notes.get('n1')).toEqual(before);
    expect(await db.history.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
  });

  test('sửa 3 lần chỉ có 1 mục outbox và 3 bản lịch sử, mới trước', async () => {
    for (const body of ['0', '1', '2', '3']) await repo.putRow('notes', note({ body }));
    expect(await db.outbox.count()).toBe(1);
    expect(await bodies()).toEqual(['2', '1', '0']);
  });

  test('tạo mới không sinh lịch sử', async () => {
    await repo.putRow('notes', note());
    expect(await db.history.count()).toBe(0);
  });

  test('ghi lại y hệt không sinh lịch sử, không vào outbox, không đổi updated_at', async () => {
    const first = await repo.putRow('notes', note());
    await db.outbox.clear();
    vi.setSystemTime(T0 + 1000);
    expect(await repo.putRow('notes', note())).toEqual(first);
    expect(await db.history.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
  });

  test('snapshot: false thì ghi nhưng không lưu lịch sử', async () => {
    await repo.putRow('notes', note());
    await repo.putRow('notes', note({ body: 'Trứng' }), { snapshot: false });
    expect((await db.notes.get('n1'))?.body).toBe('Trứng');
    expect(await db.history.count()).toBe(0);
  });

  test('updated_at luôn tăng kể cả khi đồng hồ lùi', async () => {
    const a = await repo.putRow('notes', note());
    vi.setSystemTime(T0 - DAY);
    const b = await repo.putRow('notes', note({ body: 'Trứng' }));
    expect(b.updated_at).toBe(a.updated_at + 1);
    expect(b.created_at).toBe(T0);
  });

  test('sửa ngày sang tháng khác không đổi bucket', async () => {
    expect((await repo.putRow('transactions', tx())).bucket).toBe('2026-12');
    const moved = await repo.putRow('transactions', tx({ occurred_on: '2027-01-02' }));
    expect(moved).toMatchObject({ bucket: '2026-12', occurred_on: '2027-01-02' });
  });

  test('trường lạ do bản app mới hơn thêm vẫn còn sau khi sửa', async () => {
    const row = await repo.putRow('notes', note());
    await db.notes.put({ ...row, reminder: 'x' } as Note);
    expect(await repo.putRow('notes', note({ body: 'Trứng' }))).toHaveProperty('reminder', 'x');
  });

  test.each([1.5, -1, Number.NaN, 2 ** 53])('từ chối số tiền %s', async (amount) => {
    await expect(repo.putRow('transactions', tx({ amount }))).rejects.toThrow('Số tiền');
    expect(await db.transactions.count()).toBe(0);
  });

  test('báo cho nơi đăng ký khi có thay đổi thật, thôi báo khi hủy đăng ký', async () => {
    const cb = vi.fn();
    const off = repo.onLocalWrite(cb);
    await repo.putRow('notes', note());
    await repo.putRow('notes', note());
    expect(cb).toHaveBeenCalledTimes(1);
    off();
    await repo.softDelete('notes', 'n1');
    expect(cb).toHaveBeenCalledTimes(1);
  });
});

describe('xóa', () => {
  test('xóa mềm rồi hoàn tác thì dòng trở lại y nguyên', async () => {
    const before = await repo.putRow('notes', note());
    await db.outbox.clear();
    await repo.softDelete('notes', 'n1');
    expect((await db.notes.get('n1'))?.deleted_at).toBe(T0);
    expect(await db.outbox.count()).toBe(1);
    expect(await repo.listHistory('notes', 'n1')).toMatchObject([{ reason: 'delete' }]);
    await repo.undelete('notes', 'n1');
    const { updated_at, ...rest } = (await db.notes.get('n1'))!;
    expect({ ...rest, updated_at: before.updated_at }).toEqual(before);
    expect(updated_at).toBeGreaterThan(before.updated_at);
  });

  test('xóa hai lần chỉ có một bản lịch sử', async () => {
    await repo.putRow('notes', note());
    await repo.softDelete('notes', 'n1');
    await repo.softDelete('notes', 'n1');
    expect(await db.history.count()).toBe(1);
  });

  test('tự lưu đến muộn không làm ghi chú đã xóa hiện lại', async () => {
    await repo.putRow('notes', note());
    await repo.softDelete('notes', 'n1');
    expect((await repo.putRow('notes', note({ body: 'Trứng' }))).deleted_at).toBe(T0);
  });

  test('xóa dòng không có trên máy thì báo lỗi', async () => {
    await expect(repo.softDelete('notes', 'khong-co')).rejects.toThrow('khong-co');
  });
});

describe('khôi phục', () => {
  test('khôi phục rồi khôi phục ngược lại ra đúng bản ban đầu', async () => {
    await repo.putRow('notes', note({ body: 'cũ' }));
    const current = await repo.putRow('notes', note({ body: 'mới' }));
    await repo.restoreVersion('notes', (await repo.listHistory('notes', 'n1'))[0]!.row);
    expect((await db.notes.get('n1'))?.body).toBe('cũ');
    const [latest] = await repo.listHistory('notes', 'n1');
    expect(latest).toMatchObject({ reason: 'restore', row: current });
    await repo.restoreVersion('notes', latest!.row);
    const back = (await db.notes.get('n1'))!;
    expect({ ...back, updated_at: current.updated_at }).toEqual(current);
  });

  test('khôi phục dòng đã xóa thì dòng hiện lại', async () => {
    await repo.putRow('notes', note({ body: 'cũ' }));
    await repo.putRow('notes', note({ body: 'mới' }));
    await repo.softDelete('notes', 'n1');
    const old = (await repo.listHistory('notes', 'n1')).at(-1)!;
    await repo.restoreVersion('notes', old.row);
    expect(await db.notes.get('n1')).toMatchObject({ body: 'cũ', deleted_at: null });
  });

  test('bản khôi phục mới hơn mọi bản đã có, để thắng khi đồng bộ', async () => {
    const v1 = await repo.putRow('notes', note({ body: 'cũ' }));
    const v2 = await repo.putRow('notes', note({ body: 'mới' }));
    await repo.restoreVersion('notes', v1);
    expect((await db.notes.get('n1'))!.updated_at).toBeGreaterThan(v2.updated_at);
  });
});

describe('dọn lịch sử', () => {
  const edit = async (id: string, times: number) => {
    for (let i = 0; i <= times; i++) await repo.putRow('notes', note({ id, body: String(i) }));
  };

  test('quá 30 bản thì xóa bản cũ nhất', async () => {
    await edit('n1', 32);
    await edit('n2', 2);
    await repo.pruneHistory();
    const left = await bodies();
    expect(left).toHaveLength(30);
    expect([left[0], left.at(-1)]).toEqual(['31', '2']);
    expect(await bodies('n2')).toHaveLength(2);
  });

  test('lịch sử quá 3 ngày bị xóa, trừ dòng còn trong outbox', async () => {
    await edit('n1', 1);
    await edit('n2', 1);
    await db.outbox.delete(['notes', 'n1']);
    vi.setSystemTime(T0 + 3 * DAY - 1);
    await repo.pruneHistory();
    expect(await db.history.count()).toBe(2);
    vi.setSystemTime(T0 + 3 * DAY + 10);
    await repo.pruneHistory();
    expect(await bodies('n1')).toEqual([]);
    expect(await bodies('n2')).toEqual(['0']);
  });

  test('quá tổng dung lượng thì xóa bản cũ nhất của mọi dòng', async () => {
    const big = 'ă'.repeat(1000); // 2000 byte
    for (const [i, id] of ['n1', 'n2', 'n1', 'n2'].entries()) {
      vi.setSystemTime(T0 + i * 1000);
      await repo.putRow('notes', note({ id, body: `${i}${big}` }));
    }
    vi.setSystemTime(T0 + 9000);
    await repo.putRow('notes', note({ id: 'n1', body: 'x' }));
    // Lịch sử: n1#0, n2#1, n1#2. Chỉ đủ chỗ cho hai bản mới nhất.
    await repo.pruneHistory({ perRow: 30, totalBytes: 5000, maxAgeDays: 3 });
    expect((await bodies('n1')).map((b) => b[0])).toEqual(['2']);
    expect((await bodies('n2')).map((b) => b[0])).toEqual(['1']);
  });
});

describe('danh mục mặc định', () => {
  test('có 9 danh mục chi, 3 danh mục thu, chờ gửi lên', async () => {
    await repo.seedCategories();
    const rows = await db.categories.toArray();
    expect(rows.filter((c) => c.kind === 'expense')).toHaveLength(9);
    expect(rows.filter((c) => c.kind === 'income')).toHaveLength(3);
    expect(rows.every((c) => c.created_at === 0 && c.updated_at === 1)).toBe(true);
    expect(await db.outbox.count()).toBe(12);
  });

  test('gọi 2 lần vẫn 12 danh mục và không đè danh mục đã sửa/xóa', async () => {
    await repo.seedCategories();
    const [a, b] = await db.categories.toArray();
    await repo.putRow('categories', { ...a!, name: 'Cà phê' });
    await repo.softDelete('categories', b!.id);
    await repo.seedCategories();
    expect(await db.categories.count()).toBe(12);
    expect((await db.categories.get(a!.id))?.name).toBe('Cà phê');
    expect((await db.categories.get(b!.id))?.deleted_at).toBe(T0);
  });
});
