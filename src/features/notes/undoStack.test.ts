import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { type Content, createUndoStack } from './undoStack';

const text = (body: string): Content => ({ kind: 'text', title: '', body, items: [] });
const item = (id: string, t: string, done = false) => ({ id, text: t, done });
const list = (...items: Content['items']): Content => ({ kind: 'checklist', title: '', body: '', items });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function type(s: ReturnType<typeof createUndoStack>, from: string, more: string, gap = 100) {
  let body = from;
  for (const ch of more) {
    vi.advanceTimersByTime(gap);
    s.push(text((body += ch)));
  }
  return body;
}

test('gõ liền một mạch là một bước, ngừng 500 ms hoặc xuống dòng là bước mới', () => {
  const s = createUndoStack(text(''));
  let body = type(s, '', 'gạo');
  vi.advanceTimersByTime(500);
  body = type(s, body, ' tẻ');
  type(s, body, '\nx');
  expect(s.undo()?.body).toBe('gạo tẻ');
  expect(s.undo()?.body).toBe('gạo');
  expect(s.undo()?.body).toBe('');
  expect(s.undo()).toBeNull();
  expect(s.redo()?.body).toBe('gạo');
});

test('chọn một dòng rồi dán đè là một bước riêng, ↶ trả lại dòng cũ', () => {
  const s = createUndoStack(text(''));
  const before = type(s, '', 'Gạo ST25 10kg');
  vi.advanceTimersByTime(100);
  s.push(text('Gạo 5kg'));
  type(s, 'Gạo 5kg', '!');
  expect(s.undo()?.body).toBe('Gạo 5kg');
  expect(s.undo()?.body).toBe(before);
});

test('dán một từ ngắn thì nơi gọi báo là bước riêng', () => {
  const s = createUndoStack(text('Trứng'));
  type(s, 'Trứng', 's');
  s.push(text('Gạo'), { separate: true });
  expect(s.undo()?.body).toBe('Trứngs');
});

test('bỏ dấu kiểu Telex (thay vài chữ liền nhau) không tách bước', () => {
  const s = createUndoStack(text(''));
  for (const body of ['c', 'ch', 'cho', 'chơ', 'chợ', 'chợ ', 'chợ g']) {
    vi.advanceTimersByTime(100);
    s.push(text(body));
  }
  expect(s.undo()?.body).toBe('');
});

test('bàn phím xóa rồi chèn lại ngay để bỏ dấu cũng không tách bước', () => {
  const s = createUndoStack(text(''));
  type(s, '', 'cho');
  vi.advanceTimersByTime(100);
  s.push(text('ch'));
  s.push(text('chơ'));
  type(s, 'chơ', 'i');
  expect(s.undo()?.body).toBe('');
});

test('gõ rồi giữ phím xóa: ↶ trả lại chữ vừa gõ', () => {
  const s = createUndoStack(text(''));
  type(s, '', 'gạo');
  for (const body of ['gạ', 'g', '']) {
    vi.advanceTimersByTime(100);
    s.push(text(body));
  }
  expect(s.undo()?.body).toBe('gạo');
});

test('gõ sang ô khác là bước mới', () => {
  const s = createUndoStack(text(''));
  s.push({ ...text(''), title: 'a' });
  s.push({ ...text('b'), title: 'a' });
  expect(s.undo()).toMatchObject({ title: 'a', body: '' });
});

test('tích, xóa, kéo mục checklist và đổi kiểu đều hoàn tác được', () => {
  const [a, b] = [item('a', 'Gạo'), item('b', 'Trứng')];
  const states = [list(a, b), list({ ...a, done: true }, b), list(b, { ...a, done: true }), list(b), text('Trứng')];
  const s = createUndoStack(states[0]!);
  states.slice(1).forEach((c) => s.push(c));
  for (const c of states.slice(0, -1).reverse()) expect(s.undo()).toEqual(c);
  for (const c of states.slice(1)) expect(s.redo()).toEqual(c);
});

test('sau ↶ mà gõ tiếp thì ↷ bị xóa', () => {
  const s = createUndoStack(text(''));
  s.push(text('a'));
  s.undo();
  expect(s.canRedo).toBe(true);
  s.push(text('b'));
  expect([s.canRedo, s.redo()]).toEqual([false, null]);
  expect(s.undo()?.body).toBe('');
});

test('nội dung không đổi thì không thêm bước; quá giới hạn thì bỏ bước cũ nhất', () => {
  const s = createUndoStack(text('0'), 2);
  s.push(text('0'));
  expect(s.canUndo).toBe(false);
  for (const n of ['1', '2', '3']) s.push(text(n), { separate: true });
  expect([s.undo()?.body, s.undo()?.body, s.undo()]).toEqual(['2', '1', null]);
});
