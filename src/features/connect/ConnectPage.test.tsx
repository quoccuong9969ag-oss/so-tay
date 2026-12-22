// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AppDb } from '../../data/db';
import { createRepo } from '../../data/repo';
import { ConnectPage } from './ConnectPage';
import { type Connection, loadConnection, saveConnection } from './connection';

const old: Connection = { owner: 'ai-do', repo: 'kho', token: 'github_pat_CU', expires_on: null };
let db: AppDb;
let n = 0;
const check = vi.fn<() => Promise<{ isPrivate: boolean }>>();
const user = userEvent.setup();

beforeEach(() => {
  db = new AppDb(`connect-${++n}`);
  check.mockResolvedValue({ isPrivate: true });
});
afterEach(async () => {
  cleanup();
  check.mockReset();
  await db.delete();
});

const show = (initial?: Connection) =>
  render(<ConnectPage db={db} initial={initial} makeRemote={() => ({ check })} />);
async function fill(repo = 'kho', token = 'github_pat_MOI') {
  const type = async (label: RegExp, text: string) => {
    const box = screen.getByLabelText(label);
    await user.clear(box);
    await user.type(box, text);
  };
  await type(/Tài khoản/, 'ai-do');
  await type(/Tên repo/, repo);
  await type(/^Token$/, token);
  await user.click(screen.getByRole('button', { name: 'Kết nối' }));
}

test('nhập đúng thì lưu kết nối; token nằm trong ô che', async () => {
  show();
  expect(screen.getByLabelText(/^Token$/)).toHaveProperty('type', 'password');
  await fill();
  await vi.waitFor(async () => expect((await loadConnection(db))?.token).toBe('github_pat_MOI'));
});

test('repo công khai: báo lỗi, không lưu gì', async () => {
  check.mockResolvedValue({ isPrivate: false });
  show();
  await fill();
  expect((await screen.findByRole('alert')).textContent).toContain('công khai');
  expect(await loadConnection(db)).toBeNull();
});

test('thiếu quyền: hiện đúng quyền cần thêm', async () => {
  check.mockRejectedValue(new Error('Token thiếu quyền: cần Contents ở mức Read and write'));
  show();
  await fill();
  expect((await screen.findByRole('alert')).textContent).toContain('Contents');
});

test('đổi sang repo khác khi máy đang có dữ liệu thì hỏi trước', async () => {
  await saveConnection(db, old);
  await createRepo(db).putRow('notes', { id: 'n1', kind: 'text', title: 'a', body: '', items: [],
    color: 'none', labels: [], pinned: false, archived: false });
  show(old);
  await fill('kho-khac');
  const dialog = await screen.findByRole('alertdialog');
  expect(dialog.textContent).toMatch(/1 thay đổi chưa gửi/);
  await user.click(screen.getByRole('button', { name: 'Hủy' }));
  expect((await loadConnection(db))?.repo).toBe('kho');
  await user.click(screen.getByRole('button', { name: 'Kết nối' }));
  await user.click(await screen.findByRole('button', { name: /Xóa và đổi/ }));
  await vi.waitFor(async () => expect((await loadConnection(db))?.repo).toBe('kho-khac'));
});
