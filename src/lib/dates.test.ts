import { expect, test } from 'vitest';
import {
  addMonths,
  formatDate,
  formatDateTime,
  formatDay,
  formatMonth,
  monthOf,
  monthRange,
  todayLocal,
} from './dates';

test('0h30 sáng ở VN vẫn là ngày hôm nay', () =>
  expect(todayLocal(new Date('2026-12-21T17:30:00Z'))).toBe('2026-12-22'));
test('ngày và tháng một chữ số có thêm số 0', () =>
  expect(todayLocal(new Date('2027-01-05T05:00:00Z'))).toBe('2027-01-05'));
test('tháng của một ngày', () => expect(monthOf('2026-12-22')).toBe('2026-12'));
test('qua năm', () => expect(addMonths('2026-12', 1)).toBe('2027-01'));
test('lùi về năm trước', () => expect(addMonths('2027-01', -13)).toBe('2025-12'));
test('tháng 2 nhuận', () => expect(monthRange('2028-02')).toEqual(['2028-02-01', '2028-02-29']));
test('tháng 12', () => expect(monthRange('2026-12')).toEqual(['2026-12-01', '2026-12-31']));
test('hiện ngày và giờ kiểu Việt Nam', () => {
  expect(formatDate('2026-12-05')).toBe('05/12/2026');
  expect(formatDateTime(new Date('2026-12-21T17:05:00Z').getTime())).toBe('00:05 22/12/2026');
});

test('tên ngày và tháng để hiện', () => {
  expect(['2026-12-22', '2026-12-27', '2026-12-28'].map(formatDay)).toEqual(['T3 22/12', 'CN 27/12', 'T2 28/12']);
  expect(formatMonth('2026-12')).toBe('Tháng 12/2026');
});
