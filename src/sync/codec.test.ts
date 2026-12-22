import { describe, expect, test } from 'vitest';
import type { Budget, Category, Note, Row, Transaction } from '../data/types';
import { BadFileError, decodeFile, encodeFile, gitBlobSha, pathOf, tableOf } from './codec';

const base = { created_at: 1, updated_at: 2, deleted_at: null };
const tx = (over: Partial<Transaction> = {}): Transaction => ({
  ...base, id: 't1', bucket: '2026-12', kind: 'expense', amount: 45_000,
  category_id: 'c1', occurred_on: '2026-12-22', note: '', ...over,
});
const note = (over: Partial<Note> = {}): Note => ({
  ...base, id: 'n1', kind: 'checklist', title: 'Đi chợ', body: '',
  items: [{ id: 'i1', text: 'Gạo', done: false }],
  color: 'none', labels: ['nhà'], pinned: false, archived: false, ...over,
});
const category: Category = {
  ...base, id: 'c1', kind: 'expense', name: 'Ăn uống', icon: '🍜', color: '#ea580c', sort_order: 0,
};
const budget: Budget = { ...base, id: 'b1', category_id: null, amount: 5_000_000 };

test('SHA khớp với git', async () => {
  expect(await gitBlobSha('')).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');
  expect(await gitBlobSha('Đi chợ\n')).toBe('bae0eb75ab340769396446c018d34f8f78740f26');
});

describe('đường dẫn', () => {
  test.each([
    ['categories', category, 'categories.json'],
    ['budgets', budget, 'budgets.json'],
    ['transactions', tx(), 'transactions/2026-12.json'],
    ['notes', note(), 'notes/n1.json'],
  ] as const)('%s', (table, row, path) => {
    expect(pathOf(table, row)).toBe(path);
    expect(tableOf(path)).toBe(table);
  });

  test('sửa occurred_on từ 12/2026 sang 01/2027 vẫn ở transactions/2026-12.json', () =>
    expect(pathOf('transactions', tx({ occurred_on: '2027-01-02' }))).toBe('transactions/2026-12.json'));

  test.each([
    'meta.json', 'README.md', 'conflicts/notes/n1-5.json', 'notes/a/b.json', 'notes/.json',
    'transactions/2026.json', 'transactions/2026-13.json', 'x/categories.json',
  ])('bỏ qua file lạ %s', (path) => expect(tableOf(path)).toBeNull());
});

describe('nội dung file', () => {
  test('mỗi dòng dữ liệu nằm trên một dòng chữ, xếp theo id', () => {
    const lines = encodeFile([tx({ id: 'b' }), tx({ id: 'a' })]).split('\n');
    expect(lines).toHaveLength(5);
    expect([lines[0], lines[3], lines[4]]).toEqual(['[', ']', '']);
    expect(JSON.parse(lines[1]!.replace(/,$/, ''))).toEqual(tx({ id: 'a' }));
    expect(JSON.parse(lines[2]!)).toEqual(tx({ id: 'b' }));
  });

  test('đảo thứ tự dòng và thứ tự khóa vẫn ra cùng file', () => {
    const flip = (r: Row) => Object.fromEntries(Object.entries(r).reverse()) as unknown as Row;
    const a = tx({ id: 'a' });
    const b = tx({ id: 'b' });
    expect(encodeFile([flip(b), flip(a)])).toBe(encodeFile([a, b]));
  });

  test('ghi rồi đọc lại giống hệt, có tiếng Việt, emoji, xuống dòng, dấu ngoặc kép', () => {
    const row = note({ title: 'Đi "chợ" 🛒', body: 'dòng 1\ndòng 2\u2028\\n', deleted_at: 9 });
    expect(decodeFile('notes/n1.json', encodeFile([row]))).toEqual([row]);
  });

  test.each([
    ['categories.json', category], ['budgets.json', budget], ['transactions/2026-12.json', tx()],
  ] as const)('đọc lại được %s', (path, row) =>
    expect(decodeFile(path, encodeFile([row]))).toEqual([row]));

  test('file không có dòng nào', () => expect(decodeFile('budgets.json', encodeFile([]))).toEqual([]));

  test('trường lạ do bản app mới thêm được giữ nguyên khi ghi lại', () => {
    const text = encodeFile([{ ...tx(), wallet: { id: 'w' } } as Row]);
    expect(text).toContain('"wallet":{"id":"w"}');
    expect(encodeFile(decodeFile('transactions/2026-12.json', text))).toBe(text);
  });
});

describe('file hỏng', () => {
  const bad = (path: string, rows: unknown) => () => decodeFile(path, JSON.stringify(rows));
  const TX = 'transactions/2026-12.json';

  test.each([
    ['JSON hỏng', () => decodeFile(TX, '[{"id":')],
    ['không phải mảng', bad(TX, {})],
    ['dòng là null', bad(TX, [null])],
    ['amount là chữ', bad(TX, [{ ...tx(), amount: '45000' }])],
    ['amount số lẻ', bad(TX, [{ ...tx(), amount: 1.5 }])],
    ['amount âm', bad(TX, [{ ...tx(), amount: -1 }])],
    ['thiếu updated_at', bad(TX, [{ ...tx(), updated_at: undefined }])],
    ['ngày sai dạng', bad(TX, [{ ...tx(), occurred_on: '22/12/2026' }])],
    ['kind lạ', bad(TX, [{ ...tx(), kind: 'loan' }])],
    ['bucket khác tên file', bad(TX, [tx({ bucket: '2026-11' })])],
    ['trùng id', bad(TX, [tx(), tx({ amount: 1 })])],
    ['id ghi chú khác tên file', bad('notes/n2.json', [note()])],
    ['mục checklist sai', bad('notes/n1.json', [{ ...note(), items: [{ id: 'i', text: 1, done: false }] }])],
    ['nhãn sai', bad('notes/n1.json', [{ ...note(), labels: [1] }])],
    ['file lạ', bad('meta.json', [])],
  ])('%s → BadFileError', (_name, read) => expect(read).toThrow(BadFileError));

  test('lỗi có tên file nhưng không có nội dung', () => {
    const read = bad(TX, [{ ...tx({ note: 'bí mật' }), amount: 1.5 }]);
    expect(read).toThrow(TX);
    expect(read).not.toThrow(/bí mật/);
  });
});
