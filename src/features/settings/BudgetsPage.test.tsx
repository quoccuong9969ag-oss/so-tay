// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Session } from '../../app/session';
import { SessionContext } from '../../app/sessionContext';
import { AppDb } from '../../data/db';
import { createRepo } from '../../data/repo';
import { BudgetsPage } from './BudgetsPage';

const user = userEvent.setup();
let db: AppDb;
let n = 0;
beforeEach(async () => {
  db = new AppDb(`budgets-${++n}`);
  const repo = createRepo(db);
  await repo.seedCategories();
  render(
    <SessionContext value={{ db, repo } as unknown as Session}>
      <MemoryRouter><BudgetsPage /></MemoryRouter>
    </SessionContext>,
  );
  await screen.findByLabelText('Ăn uống');
});
afterEach(async () => {
  cleanup();
  await db.delete();
});
const active = async () => (await db.budgets.toArray()).filter((b) => b.deleted_at === null);

test('đặt, sửa rồi bỏ ngân sách; luôn chỉ có một dòng cho mỗi loại', async () => {
  const box = screen.getByLabelText('Tổng chi cả tháng');
  await user.type(box, '10tr');
  await user.tab();
  await vi.waitFor(async () => expect(await active()).toMatchObject([{ category_id: null, amount: 10_000_000 }]));
  await user.clear(box);
  await user.type(box, '12tr{Enter}');
  await vi.waitFor(async () => expect(await active()).toMatchObject([{ amount: 12_000_000 }]));
  await user.clear(box);
  await user.tab();
  await vi.waitFor(async () => expect(await active()).toEqual([]));
  await user.type(box, '9tr{Enter}');
  await vi.waitFor(async () => expect(await active()).toMatchObject([{ amount: 9_000_000 }]));
  expect(await db.budgets.count()).toBe(1);
});

test('số không hiểu được thì báo, không lưu', async () => {
  await user.type(screen.getByLabelText('Ăn uống'), 'abc');
  await user.tab();
  expect((await screen.findByRole('alert')).textContent).toMatch(/Chưa hiểu/);
  expect(await active()).toEqual([]);
});

test('chỉ danh mục chi mới có ngân sách', () => {
  expect(screen.queryByLabelText('Lương')).toBeNull();
});
