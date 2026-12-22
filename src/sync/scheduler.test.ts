import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { SyncStatus } from './engine';
import { startScheduler } from './scheduler';

let sync: ReturnType<typeof vi.fn<() => Promise<void>>>;
let write: () => void;
let emit: (s: Partial<SyncStatus>) => void;
let stop: () => void;
let doc: EventTarget & { visibilityState: string };

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', new EventTarget());
  sync = vi.fn(() => Promise.resolve());
  const engine = {
    sync,
    getStatus: () => ({ state: 'idle', pending: 0, lastSyncedAt: null }) as SyncStatus,
    subscribe: (cb: (s: SyncStatus) => void) => {
      emit = (s) => cb(s as SyncStatus);
      return () => { emit = () => {}; };
    },
  };
  stop = startScheduler(engine, (cb) => {
    write = cb;
    return () => { write = () => {}; };
  });
  expect(sync).toHaveBeenCalledTimes(1); // lúc mở app
  sync.mockClear();
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('có mạng lại', () => {
  window.dispatchEvent(new Event('online'));
  expect(sync).toHaveBeenCalledTimes(1);
});
test('app bị ẩn và khi hiện lại', () => {
  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  expect(sync).toHaveBeenCalledTimes(1);
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  expect(sync).toHaveBeenCalledTimes(2);
});
test('5 giây sau lần ghi cuối', () => {
  write();
  vi.advanceTimersByTime(4000);
  write();
  vi.advanceTimersByTime(4999);
  expect(sync).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(sync).toHaveBeenCalledTimes(1);
});
test('mỗi 60 giây khi đang mở, không chạy khi bị ẩn', () => {
  vi.advanceTimersByTime(120_000);
  expect(sync).toHaveBeenCalledTimes(2);
  doc.visibilityState = 'hidden';
  vi.advanceTimersByTime(120_000);
  expect(sync).toHaveBeenCalledTimes(2);
});
test('thử lại đúng giờ hẹn, chỉ một lần dù trạng thái báo nhiều lần', () => {
  emit({ state: 'offline', retryAt: 10_000 });
  emit({ state: 'offline', retryAt: 10_000 });
  vi.advanceTimersByTime(9_999);
  expect(sync).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(sync).toHaveBeenCalledTimes(1);
});
test('dừng thì không còn gì chạy', () => {
  write();
  emit({ state: 'offline', retryAt: 1000 });
  stop();
  vi.advanceTimersByTime(200_000);
  window.dispatchEvent(new Event('online'));
  expect(sync).not.toHaveBeenCalled();
});
