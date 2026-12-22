// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Session } from '../../app/session';
import { SessionContext } from '../../app/sessionContext';
import { Toast } from '../../app/Toast';
import { AppDb } from '../../data/db';
import { createRepo } from '../../data/repo';
import type { Note } from '../../data/types';
import { createCache } from '../../sync/cache';
import { createSyncEngine } from '../../sync/engine';
import { FakeRemote } from '../../sync/fakeRemote';
import { createOldVersions } from '../../sync/oldVersions';
import { NetworkError } from '../../sync/remote';
import { NoteEditor } from '../notes/NoteEditor';
import { testNote } from '../notes/testNote';

const user = userEvent.setup();
let db: AppDb;
let remote: FakeRemote;
let session: Session;
let n = 0;
beforeEach(() => {
  db = new AppDb(`history-${++n}`);
  remote = new FakeRemote();
  session = {
    db, repo: createRepo(db), cache: createCache(db, remote), oldVersions: createOldVersions(remote),
    engine: createSyncEngine(db, remote), show: () => () => {},
  } as unknown as Session;
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await new Promise((r) => setTimeout(r, 20));
  await db.delete();
});
const put = (patch: Partial<Note>) => session.repo.putRow('notes', testNote(patch));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const versions = async () => (await screen.findAllByRole('article')).map((a) => a.textContent);
async function openHistory() {
  render(
    <SessionContext value={session}>
      <MemoryRouter initialEntries={['/ghi-chu/n1']}>
        <Routes><Route path="/ghi-chu/:id" element={<NoteEditor />} /></Routes>
        <Toast />
      </MemoryRouter>
    </SessionContext>,
  );
  await user.click(await screen.findByRole('button', { name: 'Lịch sử' }));
}

test('hiện khác biệt so với bản hiện tại', async () => {
  await put({ body: 'Gạo ST25 10kg\nTrứng' });
  await put({ body: 'Gạo 5kg\nTrứng' });
  await openHistory();
  const [first] = await versions();
  expect(first).toContain('Gạo ST25 10kg');
  expect(first).toContain('Gạo 5kg');
});

test('khôi phục bản cũ xong, bản vừa bị thay nằm đầu lịch sử; Hoàn tác được', async () => {
  await put({ body: 'cũ' });
  await put({ body: 'mới' });
  await openHistory();
  await user.click(await screen.findByRole('button', { name: 'Khôi phục bản này' }));
  const box = await screen.findByLabelText<HTMLTextAreaElement>('Nội dung');
  expect(box.value).toBe('cũ');
  expect((await db.notes.get('n1'))?.body).toBe('cũ');
  expect(((await session.repo.listHistory('notes', 'n1'))[0]!.row as Note).body).toBe('mới');

  const toast = (await screen.findByText('Đã khôi phục bản cũ')).parentElement!;
  await user.click(within(toast).getByRole('button', { name: 'Hoàn tác' }));
  await vi.waitFor(async () => expect((await db.notes.get('n1'))?.body).toBe('mới'));
  expect(screen.getByLabelText<HTMLTextAreaElement>('Nội dung').value).toBe('mới');
});

test('phần đang gõ dở cũng được cất trước khi khôi phục', async () => {
  await put({ body: 'cũ' });
  await put({ body: 'mới' });
  await openHistory();
  await user.click(button(/Quay lại/));
  await user.type(await screen.findByLabelText('Nội dung'), ' dở');
  await user.click(button('Lịch sử'));
  await user.click((await screen.findAllByRole('button', { name: 'Khôi phục bản này' })).at(-1)!);
  await vi.waitFor(async () => expect((await db.notes.get('n1'))?.body).toBe('cũ'));
  const bodies = (await session.repo.listHistory('notes', 'n1')).map((h) => (h.row as Note).body);
  expect(bodies).toContain('mới dở');
});

test('bản do xung đột có nhãn "Từ thiết bị khác"', async () => {
  const row = await put({ body: 'thắng' });
  await db.history.add({
    hid: 'h', table: 'notes', row_id: 'n1', saved_at: 5, reason: 'conflict',
    row: { ...row, body: 'thua', updated_at: 5 },
  });
  await openHistory();
  expect((await versions())[0]).toContain('Từ thiết bị khác');
});

test('mất mạng: phần trên GitHub hiện thông báo, phần trên máy vẫn dùng được', async () => {
  await put({ body: 'cũ' });
  await put({ body: 'mới' });
  vi.spyOn(remote, 'versions').mockRejectedValue(new NetworkError(true));
  await openHistory();
  await user.click(button('Xem bản cũ hơn trên GitHub'));
  expect((await screen.findByRole('alert')).textContent).toMatch(/Cần có mạng/);
  expect(await versions()).toHaveLength(1);
  expect(button('Khôi phục bản này')).toBeDefined();
});

test('bản trên GitHub trùng nội dung bản trên máy chỉ hiện một lần', async () => {
  await put({ body: 'rất cũ' });
  await session.engine.sync();
  await put({ body: 'cũ' });
  await session.engine.sync();
  await put({ body: 'mới' });
  await session.engine.sync();
  await db.history.filter((h) => (h.row as Note).body === 'rất cũ').delete();
  await openHistory();
  expect(await versions()).toHaveLength(1);
  await user.click(button('Xem bản cũ hơn trên GitHub'));
  await vi.waitFor(async () => expect(await versions()).toHaveLength(2));
  expect((await versions())[1]).toContain('rất cũ');
  expect(screen.getByText('Đã hiện hết các bản cũ.')).toBeDefined();
});

test('chép một dòng của bản cũ', async () => {
  await put({ body: 'Gạo ST25\nTrứng' });
  await put({ body: 'Trứng' });
  await openHistory();
  await user.click(await screen.findByRole('button', { name: 'Chép dòng: Gạo ST25' }));
  expect(await navigator.clipboard.readText()).toBe('Gạo ST25');
  expect(await screen.findByText('Đã chép')).toBeDefined();
});

test('chỉ đổi màu thì nói rõ là chữ không đổi', async () => {
  await put({ body: 'a' });
  await put({ body: 'a', color: 'mint' });
  await openHistory();
  expect((await versions())[0]).toContain('Chữ không đổi');
});

test('chưa có bản cũ nào', async () => {
  await put({ body: 'a' });
  await openHistory();
  expect(await screen.findByText(/Chưa có bản cũ nào trên máy/)).toBeDefined();
});
