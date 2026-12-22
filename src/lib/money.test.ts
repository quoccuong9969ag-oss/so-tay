import { expect, test } from 'vitest';
import { formatShort, formatVnd, parseVnd } from './money';

test.each([
  ['45k', 45_000], ['12k5', 12_500], ['1tr', 1_000_000], ['1tr2', 1_200_000],
  ['1tr25', 1_250_000], ['1tr050', 1_050_000], ['1,5tr', 1_500_000], ['1.5 TR', 1_500_000],
  ['1.500.000', 1_500_000], ['1,500,000', 1_500_000], ['95000', 95_000],
  ['', null], ['0', null], ['-5k', null], ['1.5.0', null], ['1.50', null], ['abc', null],
  ['9999999999999', null],
  // Ngoài bảng trong kế hoạch: các trường hợp ở ranh giới của quy tắc.
  ['  45K ', 45_000], ['0k', null], ['0,5k', 500],
  ['1,2345k', null], ['1,5tr2', null], ['1tr2345', null], ['1.500,000', null],
  ['999.999.999.999', 999_999_999_999], ['1000000000000', null], ['1000000tr', null],
])('parseVnd(%s)', (s, want) => expect(parseVnd(s)).toBe(want));

test.each([
  [1_500_000, '1.500.000 ₫'], [0, '0 ₫'], [999, '999 ₫'], [-95_000, '-95.000 ₫'],
])('formatVnd(%s)', (n, want) => expect(formatVnd(n)).toBe(want));

test('số tiền rút gọn cho ô nhỏ', () => {
  const cases: [number, string][] = [
    [0, '0'], [500, '500'], [45_000, '45k'], [45_500, '45,5k'], [302_500, '303k'], [999_990, '1tr'],
    [1_200_000, '1,2tr'], [1_234_567, '1,23tr'], [15_000_000, '15tr'], [2_500_000_000, '2,5tỷ'],
  ];
  for (const [amount, text] of cases) expect(formatShort(amount)).toBe(text);
});
