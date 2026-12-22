import { expect, test } from 'vitest';
import { newId, stableId } from './ids';

test('id mới là uuid và không trùng', () => {
  expect(newId()).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  expect(newId()).not.toBe(newId());
});
// Giá trị ghi cứng: namespace mà đổi thì các máy sẽ tạo danh mục mặc định trùng nhau.
test('id cố định không đổi giữa các bản app', () =>
  expect(stableId('category:expense-an-uong')).toBe('58073a36-2450-5820-801d-31cb3a28b5d2'));
