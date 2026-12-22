import { expect, test } from 'vitest';
import { diffLines } from './diff';

const short = (a: string, b: string) =>
  diffLines(a, b).map((l) => ({ same: ' ', add: '+', del: '-' })[l.type] + l.text);

test('ghi đè một dòng', () =>
  expect(diffLines('Gạo ST25 10kg\nTrứng', 'Gạo 5kg\nTrứng')).toEqual([
    { type: 'del', text: 'Gạo ST25 10kg' },
    { type: 'add', text: 'Gạo 5kg' },
    { type: 'same', text: 'Trứng' },
  ]));

test('chèn, xóa ở giữa, dòng lặp lại và nội dung trống', () => {
  expect(short('a\nb\nc', 'a\nx\nb\nc')).toEqual([' a', '+x', ' b', ' c']);
  expect(short('a\nb\nc\nd', 'a\nd')).toEqual([' a', '-b', '-c', ' d']);
  expect(short('a\nb\na', 'a\na')).toEqual([' a', '-b', ' a']);
  expect(short('', 'a')).toEqual(['+a']);
  expect(short('a', '')).toEqual(['-a']);
  expect(short('', '')).toEqual([]);
});

test('ghép lại luôn ra đúng hai bản, kể cả khi rất dài', () => {
  const rebuild = (a: string, b: string) => {
    const lines = diffLines(a, b);
    const side = (skip: string) => lines.filter((l) => l.type !== skip).map((l) => l.text).join('\n');
    expect([side('add'), side('del')]).toEqual([a, b]);
  };
  const random = (n: number) => Array.from({ length: n }, () => 'abcd'[Math.floor(Math.random() * 4)]).join('\n');
  for (let i = 0; i < 200; i++) rebuild(random(1 + (i % 9)), random(1 + (i % 7)));
  rebuild(Array.from({ length: 6000 }, (_, i) => `a${i}`).join('\n'), random(6000));
});
