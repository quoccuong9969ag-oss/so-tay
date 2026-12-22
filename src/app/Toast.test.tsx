// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { showUndo, Toast } from './Toast';

beforeEach(() => {
  vi.useFakeTimers();
  render(<Toast />);
});
afterEach(() => {
  act(() => void vi.runAllTimers());
  cleanup();
  vi.useRealTimers();
});

test('hiện 6 giây rồi tự ẩn', () => {
  act(() => showUndo('Đã xóa ghi chú', () => Promise.resolve()));
  act(() => void vi.advanceTimersByTime(5900));
  expect(screen.getByText('Đã xóa ghi chú')).toBeDefined();
  act(() => void vi.advanceTimersByTime(200));
  expect(screen.queryByText('Đã xóa ghi chú')).toBeNull();
});

test('thông báo sau thay thông báo trước và có đủ 6 giây của nó', () => {
  act(() => showUndo('một', () => Promise.resolve()));
  act(() => void vi.advanceTimersByTime(5000));
  act(() => showUndo('hai', () => Promise.resolve()));
  act(() => void vi.advanceTimersByTime(5000));
  expect(screen.queryByText('một')).toBeNull();
  expect(screen.getByText('hai')).toBeDefined();
});

test('bấm Hoàn tác thì chạy đúng một lần rồi ẩn; hỏng thì báo', async () => {
  const undo = vi.fn(() => Promise.reject(new Error('Hết chỗ')));
  act(() => showUndo('Đã xóa', undo));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Hoàn tác' }));
    await Promise.resolve();
  });
  expect(undo).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/Không hoàn tác được: Hết chỗ/)).toBeDefined();
  expect(screen.queryByRole('button')).toBeNull();
});
