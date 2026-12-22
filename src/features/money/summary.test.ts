import { expect, test } from 'vitest';
import { summarize } from './summary';
import { testTransaction as t } from './testMoney';

test('dòng đã xóa không tính', () => {
  const s = summarize([t({ id: 'a' }), t({ id: 'b', deleted_at: 5 })]);
  expect(s).toMatchObject({ income: 0, expense: 45_000, balance: -45_000 });
  expect(s.byDay.flatMap((d) => d.rows.map((r) => r.id))).toEqual(['a']);
});

test('ngày cuối tháng vẫn tính; ngày mới trước, trong ngày thì khoản ghi sau trước', () => {
  const s = summarize([
    t({ id: 'a', occurred_on: '2026-12-01', amount: 1 }),
    t({ id: 'b', occurred_on: '2026-12-31', amount: 2, created_at: 1 }),
    t({ id: 'c', occurred_on: '2026-12-31', amount: 4, created_at: 2, kind: 'income' }),
  ]);
  expect(s).toMatchObject({ income: 4, expense: 3, balance: 1 });
  expect(s.byDay.map((d) => [d.date, d.income, d.expense, d.rows.map((r) => r.id).join('')])).toEqual([
    ['2026-12-31', 4, 2, 'cb'],
    ['2026-12-01', 0, 1, 'a'],
  ]);
});

test('theo danh mục: lớn trước', () => {
  const s = summarize([
    t({ id: 'a', category_id: 'x', amount: 1 }),
    t({ id: 'b', category_id: 'y', amount: 5 }),
    t({ id: 'c', category_id: 'x', amount: 2 }),
  ]);
  expect(s.byCategory).toEqual([
    { category_id: 'y', kind: 'expense', total: 5 },
    { category_id: 'x', kind: 'expense', total: 3 },
  ]);
});
