import { expect, test } from 'vitest';
import { fold } from './text';

test('bỏ dấu', () => expect(fold('Đi Chợ')).toBe('di cho'));
test('chữ dựng sẵn và chữ tổ hợp cho cùng kết quả', () =>
  expect(fold('Tiếng Việt'.normalize('NFD'))).toBe(fold('Tiếng Việt'.normalize('NFC'))));
