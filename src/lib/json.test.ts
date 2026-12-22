import { expect, test } from 'vitest';
import { canonicalJson } from './json';

test('thứ tự khóa không ảnh hưởng, kể cả ở trong', () =>
  expect(canonicalJson({ b: [{ y: 1, x: 'ă' }], a: null })).toBe('{"a":null,"b":[{"x":"ă","y":1}]}'));
test('thứ tự phần tử trong mảng được giữ', () =>
  expect(canonicalJson([2, 1])).toBe('[2,1]'));
test('khóa có giá trị undefined bị bỏ', () =>
  expect(canonicalJson({ a: undefined, b: 1 })).toBe('{"b":1}'));
