// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Session } from '../../app/session';
import { SessionContext } from '../../app/sessionContext';
import { Toast } from '../../app/Toast';
import { AppDb } from '../../data/db';
import { createRepo } from '../../data/repo';
import type { Transaction } from '../../data/types';
import { createCache } from '../../sync/cache';
import { createSyncEngine } from '../../sync/engine';
import { FakeRemote } from '../../sync/fakeRemote';
import { createOldVersions } from '../../sync/oldVersions';
import { NetworkError } from '../../sync/remote';
import { MoneyPage } from './MoneyPage';
import { categoryId, testTransaction } from './testMoney';

const DAY = 86_400_000;
const user = userEvent.setup();
let db: AppDb;
let remote: FakeRemote;
let session: Session;
let n = 0;
beforeEach(async () => {
  // Chrome mới trả về Promise; trả nó ra khỏi effect thì React dừng cả app.
  vi.stubGlobal('scrollTo', () => Promise.resolve());
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 9) });
  db = new AppDb(`money-${++n}`);
  remote = new FakeRemote();
  session = {
    db, repo: createRepo(db), cache: createCache(db, remote), oldVersions: createOldVersions(remote),
    engine: createSyncEngine(db, remote), show: () => () => {},
  } as unknown as Session;
  await session.repo.seedCategories();
});
afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await db.delete();
});
const show = () =>
  render(
    <SessionContext value={session}>
      <MemoryRouter initialEntries={['/thu-chi']}><MoneyPage /><Toast /></MemoryRouter>
    </SessionContext>,
  );
const add = (patch: Partial<Transaction> = {}) => session.repo.putRow('transactions', testTransaction(patch));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const amountBox = () => screen.getByLabelText<HTMLInputElement>('Số tiền');
const saved = (id = 't1') => db.transactions.get(id);
const rows = () => screen.queryAllByRole('button', { name: /^Sửa khoản/ }).map((b) => b.textContent);
const openAdd = async () => {
  await user.click(button('Thêm khoản'));
  await screen.findByRole('radio', { name: /Ăn uống/ });
};

test('gõ 45k → hiện 45.000 ₫ → chọn Ăn uống → Lưu → có trong danh sách', async () => {
  show();
  await openAdd();
  expect(document.activeElement).toBe(amountBox());
  await user.type(amountBox(), '45k');
  expect(screen.getByText('45.000 ₫')).toBeDefined();
  await user.click(screen.getByRole('radio', { name: /Ăn uống/ }));
  await user.click(button('Lưu'));
  await vi.waitFor(() => expect(rows()).toHaveLength(1));
  expect(rows()[0]).toMatch(/Ăn uống.*-45\.000 ₫/);
  expect(await db.transactions.toArray()).toMatchObject([
    { kind: 'expense', amount: 45_000, occurred_on: '2026-12-22', bucket: '2026-12' },
  ]);
});

test('nút nghìn và triệu thay cho gõ chữ', async () => {
  show();
  await openAdd();
  await user.type(amountBox(), '1');
  await user.click(button('triệu'));
  await user.type(amountBox(), '2');
  expect(screen.getByText('1.200.000 ₫')).toBeDefined();
});

test('thiếu tiền hoặc danh mục thì không lưu được', async () => {
  show();
  await openAdd();
  await user.click(button('Lưu'));
  expect(screen.getByRole('alert').textContent).toMatch(/số tiền/i);
  await user.type(amountBox(), '45k');
  await user.click(button('Lưu'));
  expect(screen.getByRole('alert').textContent).toMatch(/danh mục/i);
  await user.clear(amountBox());
  await user.type(amountBox(), 'abc');
  expect(screen.getByText('Chưa hiểu số tiền này')).toBeDefined();
  expect(await db.transactions.count()).toBe(0);
});

test('bấm Lưu hai lần nhanh chỉ tạo một dòng', async () => {
  show();
  await openAdd();
  await user.type(amountBox(), '45k');
  await user.click(screen.getByRole('radio', { name: /Ăn uống/ }));
  const save = button('Lưu');
  fireEvent.click(save);
  fireEvent.click(save);
  await vi.waitFor(() => expect(rows()).toHaveLength(1));
  expect(await db.transactions.count()).toBe(1);
  expect(await db.history.count()).toBe(0);
});

test('xóa rồi Hoàn tác thì khoản trở lại y nguyên', async () => {
  const before = await add({ note: 'phở' });
  show();
  await user.click(await screen.findByRole('button', { name: /^Sửa khoản/ }));
  await user.click(await screen.findByRole('button', { name: 'Xóa' }));
  await screen.findByText('Đã xóa khoản');
  await vi.waitFor(() => expect(rows()).toEqual([]));
  await user.click(button('Hoàn tác'));
  await vi.waitFor(() => expect(rows()).toHaveLength(1));
  expect({ ...(await saved()), updated_at: 0 }).toEqual({ ...before, updated_at: 0 });
});

test('sửa số tiền rồi Hoàn tác thì về số cũ', async () => {
  await add();
  show();
  await user.click(await screen.findByRole('button', { name: /^Sửa khoản/ }));
  expect(amountBox().value).toBe('45.000');
  await user.clear(amountBox());
  await user.type(amountBox(), '54k');
  await user.click(button('Lưu'));
  await screen.findByText('Đã sửa khoản');
  expect((await saved())?.amount).toBe(54_000);
  await user.click(button('Hoàn tác'));
  await vi.waitFor(async () => expect((await saved())?.amount).toBe(45_000));
});

test('thêm khoản rồi Hoàn tác thì không còn trong sổ', async () => {
  show();
  await openAdd();
  await user.type(amountBox(), '45k');
  await user.click(screen.getByRole('radio', { name: /Ăn uống/ }));
  await user.click(button('Lưu'));
  await screen.findByText('Đã thêm khoản');
  await user.click(button('Hoàn tác'));
  await vi.waitFor(() => expect(rows()).toEqual([]));
});

test('chuyển tháng; sửa ngày sang tháng khác thì mở tháng đó, không nhân đôi', async () => {
  await add();
  show();
  await user.click(await screen.findByRole('button', { name: /^Sửa khoản/ }));
  fireEvent.change(screen.getByLabelText('Ngày'), { target: { value: '2026-11-30' } });
  await user.click(button('Lưu'));
  await screen.findByRole('heading', { name: 'Tháng 11/2026' });
  await vi.waitFor(() => expect(rows()).toHaveLength(1));
  expect(await saved()).toMatchObject({ occurred_on: '2026-11-30', bucket: '2026-12' });
  await user.click(button('Tháng sau'));
  await screen.findByRole('heading', { name: 'Tháng 12/2026' });
  await vi.waitFor(() => expect(rows()).toEqual([]));
});

test('tìm theo ghi chú và danh mục, không cần dấu', async () => {
  await add({ note: 'phở bò' });
  await add({ id: 't2', category_id: categoryId('Đi lại'), note: 'xăng' });
  show();
  await vi.waitFor(() => expect(rows()).toHaveLength(2));
  await user.type(screen.getByLabelText('Tìm khoản'), 'pho');
  expect(rows()).toHaveLength(1);
  await user.clear(screen.getByLabelText('Tìm khoản'));
  await user.type(screen.getByLabelText('Tìm khoản'), 'di lai');
  expect(rows()[0]).toContain('xăng');
});

test('danh mục hay dùng đứng trước', async () => {
  await add({ category_id: categoryId('Giải trí'), occurred_on: '2026-11-02' });
  show();
  await openAdd();
  const names = () => within(screen.getByRole('group', { name: 'Danh mục' })).getAllByRole('radio');
  await vi.waitFor(() => expect(names()[0]!.getAttribute('aria-label')).toBe('Giải trí'));
});

test('danh mục đã xóa vẫn hiện tên ở khoản cũ, không chọn được cho khoản mới', async () => {
  await add();
  await session.repo.softDelete('categories', categoryId('Ăn uống'));
  show();
  await vi.waitFor(() => expect(rows()[0]).toContain('Ăn uống'));
  await user.click(button('Thêm khoản'));
  await screen.findByRole('radio', { name: 'Đi lại' });
  expect(screen.queryByRole('radio', { name: /Ăn uống/ })).toBeNull();
});

test('tháng đã dọn: mất mạng vẫn có tổng, báo cần mạng để xem khoản; vẫn thêm được khoản mới', async () => {
  await add();
  await session.engine.sync();
  await session.cache.purge(Date.now() + 4 * DAY, new Set());
  remote.hook = () => { throw new NetworkError(true); };
  show();
  expect(await screen.findByText(/Cần có mạng để xem/)).toBeDefined();
  expect((await screen.findByLabelText('Tổng chi')).textContent).toContain('45.000 ₫');
  await openAdd();
  await user.type(amountBox(), '5k');
  await user.click(screen.getByRole('radio', { name: /Ăn uống/ }));
  await user.click(button('Lưu'));
  await vi.waitFor(() => expect(screen.getByLabelText('Tổng chi').textContent).toContain('50.000 ₫'));
  remote.hook = () => {};
  await user.click(button('Thử lại'));
  await vi.waitFor(() => expect(rows()).toHaveLength(2));
});

test('lịch sử của khoản: hiện "Số tiền: 45.000 ₫ → 54.000 ₫" và khôi phục được', async () => {
  await add();
  await add({ amount: 54_000 });
  show();
  await user.click(await screen.findByRole('button', { name: /^Sửa khoản/ }));
  await user.click(await screen.findByRole('button', { name: 'Lịch sử' }));
  expect(await screen.findByText('Số tiền: 45.000 ₫ → 54.000 ₫')).toBeDefined();
  await user.click(button('Khôi phục bản này'));
  await vi.waitFor(async () => expect((await saved())?.amount).toBe(45_000));
  await user.click(await screen.findByRole('button', { name: 'Hoàn tác' }));
  await vi.waitFor(async () => expect((await saved())?.amount).toBe(54_000));
});

const budget = (amount: number, category_id: string | null = null) =>
  session.repo.putRow('budgets', { id: `b-${category_id}`, category_id, amount });

test('ngân sách: hiện phần trăm, phần còn lại và cảnh báo bằng chữ', async () => {
  await add({ amount: 780_000 });
  await budget(1_000_000);
  await budget(700_000, categoryId('Ăn uống'));
  await budget(500_000, categoryId('Đi lại'));
  show();
  const total = await screen.findByRole('group', { name: 'Ngân sách tháng' });
  expect(total.textContent).toMatch(/78%.*Còn 220\.000 ₫/);
  const food = screen.getByRole('group', { name: 'Ngân sách Ăn uống' });
  expect(food.textContent).toMatch(/112%.*Vượt 80\.000 ₫/);
  // Danh mục chưa tới 80% thì không cần nhắc ở màn hình chính.
  expect(screen.queryByRole('group', { name: 'Ngân sách Đi lại' })).toBeNull();
});

test('lịch: ô hiện tổng trong ngày, bấm vào thấy khoản và thêm được khoản cho ngày đó', async () => {
  await add({ occurred_on: '2026-12-05', bucket: '2026-12' });
  await add({ id: 't2', kind: 'income', category_id: categoryId('Lương'), amount: 15_000_000, occurred_on: '2026-12-05' });
  show();
  await user.click(button('Lịch'));
  const cell = await screen.findByRole('button', { name: /^05\/12\/2026: thu 15\.000\.000 ₫, chi 45\.000 ₫/ });
  expect(cell.textContent).toMatch(/\+15tr.*-45k/);
  await user.click(cell);
  expect(rows()).toHaveLength(2);
  await user.click(button(/^06\/12\/2026/));
  expect(rows()).toHaveLength(0);
  await user.click(button('Thêm khoản ngày 06/12/2026'));
  expect((await screen.findByLabelText<HTMLInputElement>('Ngày')).value).toBe('2026-12-06');
});

test('báo cáo: theo danh mục, so với tháng trước, bấm danh mục thì mở danh sách khoản', async () => {
  await add({ amount: 300_000, note: 'phở' });
  await add({ id: 't2', amount: 100_000, category_id: categoryId('Đi lại') });
  await add({ id: 't3', amount: 500_000, occurred_on: '2026-11-03' });
  show();
  await user.click(button('Báo cáo'));
  const food = await screen.findByRole('button', { name: /Ăn uống/ });
  expect(food.textContent).toMatch(/75%/);
  expect(food.textContent).toMatch(/300\.000 ₫/);
  await vi.waitFor(() =>
    expect(screen.getByText(/Chi ít hơn tháng trước 100\.000 ₫ \(20%\)/)).toBeDefined());
  const year = screen.getByRole('table', { name: /12 tháng/, hidden: true });
  expect(within(year).getAllByRole('row', { hidden: true })).toHaveLength(13);
  await user.click(food);
  await vi.waitFor(() => expect(rows()).toHaveLength(1));
  await user.click(button(/Bỏ lọc Ăn uống/));
  expect(rows()).toHaveLength(2);
});
