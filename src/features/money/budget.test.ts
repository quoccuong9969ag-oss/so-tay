import { expect, test } from 'vitest';
import { budgetProgress } from './budget';

test.each([
  [79, { percent: 79, left: 21, level: 'ok' }],
  [80, { percent: 80, left: 20, level: 'warn' }],
  [100, { percent: 100, left: 0, level: 'warn' }],
  [101, { percent: 101, left: -1, level: 'over' }],
])('hạn mức 100, chi %d', (spent, expected) => expect(budgetProgress(100, spent)).toEqual(expected));

test('sát ngưỡng thì phần trăm hiện ra không trái với mức', () => {
  expect(budgetProgress(1_000_000, 799_999)).toMatchObject({ percent: 79, level: 'ok' });
  expect(budgetProgress(1_000_000, 1_000_001)).toMatchObject({ percent: 101, level: 'over' });
});
