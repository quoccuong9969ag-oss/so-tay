import { expect, test } from 'vitest';
import { makeStub } from '../../sync/digest';
import { filterNotes } from './filter';
import { testNote } from './testNote';

const ids = (notes: { id: string }[]) => notes.map((n) => n.id);
const active = (text: string, label?: string) => ({ text, label, view: 'active' as const });

test('tìm "di cho" ra "Đi chợ"', () => {
  const notes = [testNote({ id: 'a', title: 'Đi chợ' }), testNote({ id: 'b', title: 'Đọc sách' })];
  expect(ids(filterNotes(notes, active('di cho')).others)).toEqual(['a']);
  expect(ids(filterNotes(notes, active('  ')).others)).toEqual(['a', 'b']);
});

test('tìm được chữ trong checklist và nhãn', () => {
  const notes = [
    testNote({ id: 'a', kind: 'checklist', items: [{ id: 'i', text: 'Trứng gà', done: true }] }),
    testNote({ id: 'b', labels: ['Gia đình'] }),
  ];
  expect(ids(filterNotes(notes, active('trung')).others)).toEqual(['a']);
  expect(ids(filterNotes(notes, active('gia dinh')).others)).toEqual(['b']);
  expect(ids(filterNotes(notes, active('', 'Gia đình')).others)).toEqual(['b']);
});

test('lưu trữ và thùng rác không lẫn vào danh sách chính', () => {
  const notes = [
    testNote({ id: 'a' }),
    testNote({ id: 'luu', archived: true }),
    testNote({ id: 'xoa', archived: true, pinned: true, deleted_at: 5 }),
  ];
  expect(ids(filterNotes(notes, active('')).others)).toEqual(['a']);
  expect(ids(filterNotes(notes, { text: '', view: 'archived' }).others)).toEqual(['luu']);
  expect(filterNotes(notes, { text: '', view: 'trash' })).toMatchObject({ pinned: [], others: [{ id: 'xoa' }] });
});

test('đã kéo thì theo chỗ đã kéo; chưa kéo thì mới tạo trước, sửa không làm nhảy chỗ', () => {
  const notes = [
    testNote({ id: 'cu', created_at: 10, updated_at: 999 }),
    testNote({ id: 'keo', created_at: 5, position: 15 }),
    makeStub(testNote({ id: 'moi', created_at: 20 })),
  ];
  expect(ids(filterNotes(notes, active('')).others)).toEqual(['moi', 'keo', 'cu']);
});

test('ghim lên trước', () => {
  const notes = [
    testNote({ id: 'cu', updated_at: 1 }),
    testNote({ id: 'ghim', updated_at: 2, pinned: true }),
    testNote({ id: 'moi', updated_at: 3 }),
  ];
  const { pinned, others } = filterNotes(notes, active(''));
  expect([ids(pinned), ids(others)]).toEqual([['ghim'], ['moi', 'cu']]);
});

test('ghi chú đã dọn vẫn hiện trong danh sách và tìm được theo tiêu đề', () => {
  const stub = makeStub(testNote({ title: 'Đi chợ', body: `${'x'.repeat(200)} cuối` }));
  expect(ids(filterNotes([stub], active('')).others)).toEqual(['n1']);
  expect(ids(filterNotes([stub], active('di cho')).others)).toEqual(['n1']);
  expect(filterNotes([stub], active('cuoi')).others).toEqual([]);
});
