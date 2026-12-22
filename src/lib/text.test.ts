import { expect, test } from 'vitest';
import { findLinks, fold } from './text';

test('bỏ dấu', () => expect(fold('Đi Chợ')).toBe('di cho'));
test('chữ dựng sẵn và chữ tổ hợp cho cùng kết quả', () =>
  expect(fold('Tiếng Việt'.normalize('NFD'))).toBe(fold('Tiếng Việt'.normalize('NFC'))));

test('tìm link http(s), bỏ dấu câu ở cuối, không nhận loại khác', () => {
  expect(findLinks('xem https://vi.du/a?b=1, (http://b.vn/) và https://vi.du/a?b=1.')).toEqual([
    'https://vi.du/a?b=1',
    'http://b.vn/',
  ]);
  expect(findLinks('javascript:alert(1) data:text/html,x ftp://a.vn vi.du')).toEqual([]);
});
