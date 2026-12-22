import { expect, test } from 'vitest';
import { NOTE_COLORS } from './colors';

const channel = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

test('đủ 10 màu, mỗi màu một tên', () => {
  expect(NOTE_COLORS).toHaveLength(10);
  expect(new Set(NOTE_COLORS.flatMap((c) => [c.key, c.name])).size).toBe(20);
});

// Chữ chính, chữ phụ và link, lấy từ theme.css.
test.each(NOTE_COLORS)('màu $name đọc rõ ở cả sáng và tối', ({ light, dark }) => {
  for (const fg of ['#1c1917', '#57534e', '#0f766e']) expect(contrast(fg, light)).toBeGreaterThanOrEqual(4.5);
  for (const fg of ['#fafaf9', '#a8a29e', '#5eead4']) expect(contrast(fg, dark)).toBeGreaterThanOrEqual(4.5);
});
