import { expect, test } from 'vitest';
import { formatDate, formatDateTime, monthOf, todayLocal } from './dates';

test('0h30 sáng ở VN vẫn là ngày hôm nay', () =>
  expect(todayLocal(new Date('2026-12-21T17:30:00Z'))).toBe('2026-12-22'));
test('ngày và tháng một chữ số có thêm số 0', () =>
  expect(todayLocal(new Date('2027-01-05T05:00:00Z'))).toBe('2027-01-05'));
test('tháng của một ngày', () => expect(monthOf('2026-12-22')).toBe('2026-12'));
test('hiện ngày và giờ kiểu Việt Nam', () => {
  expect(formatDate('2026-12-05')).toBe('05/12/2026');
  expect(formatDateTime(new Date('2026-12-21T17:05:00Z').getTime())).toBe('00:05 22/12/2026');
});
