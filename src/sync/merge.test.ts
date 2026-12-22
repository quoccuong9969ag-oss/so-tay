import { expect, test } from 'vitest';
import type { Budget } from '../data/types';
import { pickWinner } from './merge';

const row = (over: Partial<Budget> = {}): Budget => ({
  id: 'b1', category_id: null, amount: 1, created_at: 1, updated_at: 5, deleted_at: null, ...over,
});

test('updated_at lớn hơn thắng', () => {
  expect(pickWinner(row({ updated_at: 6 }), row({ amount: 9 }))).toBe('local');
  expect(pickWinner(row({ amount: 9 }), row({ updated_at: 6 }))).toBe('remote');
});
test('giống hệt nhau thì same, dù khác thứ tự khóa', () => {
  const flipped = Object.fromEntries(Object.entries(row()).reverse()) as unknown as Budget;
  expect(pickWinner(row(), flipped)).toBe('same');
});
test('updated_at bằng nhau: đổi vai local/remote vẫn chọn cùng một nội dung', () => {
  const a = row({ amount: 1 });
  const b = row({ amount: 2 });
  const chosen = (local: Budget, remote: Budget) =>
    pickWinner(local, remote) === 'local' ? local : remote;
  expect(chosen(a, b)).toEqual(chosen(b, a));
  expect(pickWinner(a, b)).not.toBe('same');
});
