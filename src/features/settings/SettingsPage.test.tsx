// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Session } from '../../app/session';
import { SessionContext } from '../../app/sessionContext';
import { AppDb } from '../../data/db';
import { createRepo } from '../../data/repo';
import type { SyncStatus } from '../../sync/engine';
import { loadConnection, saveConnection } from '../connect/connection';
import { SettingsPage } from './SettingsPage';

const connection = { owner: 'ai-do', repo: 'kho', token: 'github_pat_BIA', expires_on: null };
const user = userEvent.setup();
let db: AppDb;
let n = 0;
let status: SyncStatus;
const sync = vi.fn(() => Promise.resolve());

beforeEach(async () => {
  db = new AppDb(`settings-${++n}`);
  await saveConnection(db, connection);
  status = { state: 'idle', pending: 0, lastSyncedAt: new Date(2026, 11, 22, 14, 32).getTime() };
});
afterEach(async () => {
  cleanup();
  await db.delete();
});
const show = () => {
  const engine = { sync, getStatus: () => status, subscribe: () => () => {} };
  const session = { db, connection, engine, repo: createRepo(db) } as unknown as Session;
  render(
    <MemoryRouter><SessionContext value={session}><SettingsPage /></SessionContext></MemoryRouter>,
  );
};
const addNote = () => createRepo(db).putRow('notes', { id: 'n1', kind: 'text', title: 'a', body: '',
  items: [], color: 'none', labels: [], pinned: false, archived: false });

test('ngắt kết nối khi outbox còn mục thì cảnh báo số thay đổi sẽ mất', async () => {
  await addNote();
  show();
  await user.click(screen.getByRole('button', { name: 'Ngắt kết nối' }));
  expect((await screen.findByRole('alertdialog')).textContent).toMatch(/1 thay đổi chưa gửi.*sẽ mất/);
  await user.click(screen.getByRole('button', { name: 'Hủy' }));
  expect(await loadConnection(db)).not.toBeNull();
  await user.click(screen.getByRole('button', { name: 'Ngắt kết nối' }));
  await user.click(await screen.findByRole('button', { name: 'Ngắt và xóa khỏi máy' }));
  await vi.waitFor(async () => expect(await loadConnection(db)).toBeNull());
});

test('mọi thứ đã gửi: nói rõ dữ liệu vẫn còn trên GitHub', async () => {
  show();
  await user.click(screen.getByRole('button', { name: 'Ngắt kết nối' }));
  const text = (await screen.findByRole('alertdialog')).textContent;
  expect(text).toContain('vẫn còn trên GitHub');
  expect(text).not.toContain('sẽ mất');
});

test('hiện lần đồng bộ gần nhất và nút đồng bộ', async () => {
  show();
  expect(await screen.findByText(/Đã đồng bộ lúc 14:32 22\/12\/2026/)).toBeDefined();
  await user.click(screen.getByRole('button', { name: 'Đồng bộ ngay' }));
  expect(sync).toHaveBeenCalled();
});

test('có thay đổi chờ gửi và lỗi thì hiện cả hai', async () => {
  await addNote();
  status = { state: 'error', pending: 1, lastSyncedAt: null, message: 'Không đọc được file x.json' };
  show();
  expect(await screen.findByText(/1 thay đổi chờ gửi/)).toBeDefined();
  expect(screen.getByText(/x\.json/)).toBeDefined();
});

test('token không hiện ở bất kỳ đâu', () => {
  show();
  expect(document.body.innerHTML).not.toContain(connection.token);
});
