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
import { CategoriesPage } from './CategoriesPage';

const user = userEvent.setup();
let db: AppDb;
let n = 0;
beforeEach(async () => {
  db = new AppDb(`categories-${++n}`);
  const repo = createRepo(db);
  await repo.seedCategories();
  render(
    <SessionContext value={{ db, repo } as unknown as Session}>
      <MemoryRouter><CategoriesPage /><Toast /></MemoryRouter>
    </SessionContext>,
  );
  await screen.findByText('Ăn uống');
});
afterEach(async () => {
  cleanup();
  await db.delete();
});
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const names = () =>
  within(screen.getByRole('region', { name: 'Chi' })).getAllByRole('listitem').map((li) =>
    li.querySelector('.name')?.textContent);

test('thêm danh mục chi, nằm cuối', async () => {
  await user.click(button('Thêm danh mục chi'));
  await user.type(screen.getByLabelText('Tên'), 'Thú cưng');
  await user.clear(screen.getByLabelText('Biểu tượng'));
  await user.type(screen.getByLabelText('Biểu tượng'), '🐈');
  await user.click(button('Lưu'));
  await vi.waitFor(() => expect(names().at(-1)).toBe('Thú cưng'));
  expect((await db.categories.toArray()).find((c) => c.name === 'Thú cưng')).toMatchObject({
    kind: 'expense', icon: '🐈', deleted_at: null,
  });
});

test('không nhận tên trống hoặc trùng', async () => {
  await user.click(button('Thêm danh mục chi'));
  await user.click(button('Lưu'));
  expect(screen.getByRole('alert').textContent).toMatch(/tên/i);
  await user.type(screen.getByLabelText('Tên'), ' ăn uống ');
  await user.click(button('Lưu'));
  expect(screen.getByRole('alert').textContent).toMatch(/đã có/i);
});

test('đổi tên và màu, giữ nguyên id', async () => {
  const before = (await db.categories.toArray()).find((c) => c.name === 'Ăn uống')!;
  await user.click(button('Sửa Ăn uống'));
  await user.clear(screen.getByLabelText('Tên'));
  await user.type(screen.getByLabelText('Tên'), 'Ăn ngoài');
  fireEvent.change(screen.getByLabelText('Màu'), { target: { value: '#112233' } });
  await user.click(button('Lưu'));
  await vi.waitFor(() => expect(names()[0]).toBe('Ăn ngoài'));
  expect(await db.categories.get(before.id)).toMatchObject({ name: 'Ăn ngoài', color: '#112233' });
});

test('sắp xếp lên xuống', async () => {
  await user.click(button('Chuyển Đi lại lên'));
  await vi.waitFor(() => expect(names().slice(0, 3)).toEqual(['Đi lại', 'Ăn uống', 'Nhà ở']));
  expect(button('Chuyển Đi lại lên')).toHaveProperty('disabled', true);
});

test('xóa rồi Hoàn tác', async () => {
  await user.click(button('Xóa Ăn uống'));
  await vi.waitFor(() => expect(names()).not.toContain('Ăn uống'));
  await user.click(button('Hoàn tác'));
  await vi.waitFor(() => expect(names()[0]).toBe('Ăn uống'));
});
