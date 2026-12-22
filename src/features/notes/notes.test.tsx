// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
import { NetworkError } from '../../sync/remote';
import { moveItem } from './ChecklistEditor';
import { NoteEditor } from './NoteEditor';
import { NotesPage } from './NotesPage';
import { testNote } from './testNote';
import { TrashPage } from './TrashPage';

const user = userEvent.setup();
const DAY = 86_400_000;
let db: AppDb;
let remote: FakeRemote;
let session: Session;
let n = 0;

beforeEach(() => {
  db = new AppDb(`notes-${++n}`);
  remote = new FakeRemote();
  const engine = createSyncEngine(db, remote, { sleep: () => Promise.resolve() });
  session = {
    db, engine, repo: createRepo(db), cache: createCache(db, remote), show: () => () => {},
  } as unknown as Session;
});
afterEach(async () => {
  cleanup();
  await new Promise((r) => setTimeout(r, 20)); // chờ lượt lưu lúc rời màn hình
  localStorage.clear();
  await db.delete();
});

const show = (path = '/ghi-chu') =>
  render(
    <SessionContext value={session}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/ghi-chu" element={<NotesPage view="active" />} />
          <Route path="/ghi-chu/thung-rac" element={<TrashPage />} />
          <Route path="/ghi-chu/:id" element={<NoteEditor />} />
        </Routes>
        <Toast />
      </MemoryRouter>
    </SessionContext>,
  );
const add = (patch: Partial<Note> = {}) => session.repo.putRow('notes', testNote(patch));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const saved = (id = 'n1') => db.notes.get(id);
const bodyBox = () => screen.findByLabelText<HTMLTextAreaElement>('Nội dung');
/** Gửi lên GitHub rồi dọn khỏi máy. */
async function purgeAll() {
  await session.engine.sync();
  await session.cache.purge(Date.now() + 4 * DAY, new Set());
}

test('thêm ghi chú, rời màn hình ngay vẫn lưu và hiện trong danh sách', async () => {
  show();
  await user.click(button('Thêm ghi chú'));
  await user.type(await bodyBox(), 'Mua gạo');
  await user.click(button(/Xong/));
  expect(await screen.findByText('Mua gạo')).toBeDefined();
  expect(await db.notes.count()).toBe(1);
});

test('mở ghi chú mới rồi quay ra ngay thì không để lại gì', async () => {
  show();
  await user.click(button('Thêm ghi chú'));
  await bodyBox();
  await user.click(button(/Xong/));
  await screen.findByText(/Chưa có ghi chú nào/);
  expect(await db.notes.count()).toBe(0);
});

test('app bị ẩn thì lưu ngay, không chờ 500 ms', async () => {
  await add({ body: 'cũ' });
  show('/ghi-chu/n1');
  fireEvent.change(await bodyBox(), { target: { value: 'mới' } });
  window.dispatchEvent(new Event('pagehide'));
  await vi.waitFor(async () => expect((await saved())?.body).toBe('mới'), 300);
});

test('Ctrl+Z, Ctrl+Y và nút ↶ ↷', async () => {
  await add({ body: 'cũ' });
  show('/ghi-chu/n1');
  const box = await bodyBox();
  fireEvent.change(box, { target: { value: 'mới' } });
  await user.type(box, '{Control>}z{/Control}');
  expect(box.value).toBe('cũ');
  await user.type(box, '{Control>}y{/Control}');
  expect(box.value).toBe('mới');
  await user.click(button('Hoàn tác'));
  expect(box.value).toBe('cũ');
  await user.click(button('Làm lại'));
  expect(box.value).toBe('mới');
});

test('đồng bộ về khi đang gõ không làm mất chữ hay nhảy con trỏ', async () => {
  await add({ body: 'một hai' });
  show('/ghi-chu/n1');
  const box = await bodyBox();
  await user.type(box, 'X', { initialSelectionStart: 3, initialSelectionEnd: 3 });
  const row = (await saved())!;
  await act(() => db.notes.put({ ...row, body: 'máy kia', updated_at: Date.now() + 5000 }));
  await screen.findByText(/vừa được sửa ở thiết bị khác/);
  expect([box.value, box.selectionStart]).toEqual(['mộtX hai', 4]);
  await user.click(button('Lấy bản kia'));
  await vi.waitFor(() => expect(box.value).toBe('máy kia'));
  expect(screen.queryByText(/vừa được sửa ở thiết bị khác/)).toBeNull();
});

test('xóa rồi bấm Hoàn tác thì ghi chú trở lại y nguyên', async () => {
  await add({ title: 'Đi chợ', body: 'Gạo', labels: ['nhà'], pinned: true, color: 'mint' });
  show();
  await user.click(await screen.findByText('Đi chợ'));
  const before = (await saved())!;
  await bodyBox();
  await user.click(button('Xóa'));
  await screen.findByText('Đã xóa ghi chú');
  await vi.waitFor(() => expect(screen.queryByText('Đi chợ')).toBeNull());
  await user.click(button('Hoàn tác'));
  expect(await screen.findByText('Đi chợ')).toBeDefined();
  expect({ ...(await saved()), updated_at: 0 }).toEqual({ ...before, updated_at: 0 });
});

test('lưu trữ rồi bấm Hoàn tác thì ghi chú trở lại y nguyên', async () => {
  await add({ title: 'Đi chợ', body: 'Gạo', pinned: true });
  show();
  await user.click(await screen.findByText('Đi chợ'));
  const before = (await saved())!;
  await bodyBox();
  await user.click(button('Lưu trữ'));
  await screen.findByText('Đã lưu trữ ghi chú');
  expect((await saved())?.archived).toBe(true);
  await user.click(button('Hoàn tác'));
  await vi.waitFor(async () => expect((await saved())?.archived).toBe(false));
  expect({ ...(await saved()), updated_at: 0 }).toEqual({ ...before, updated_at: 0 });
});

test('checklist: Enter thêm dòng, Backspace ở dòng trống xóa dòng, mục xong dồn xuống', async () => {
  await add({ body: 'Gạo\nTrứng' });
  show('/ghi-chu/n1');
  await bodyBox();
  await user.click(button('Đổi thành checklist'));
  const boxes = () => screen.getAllByLabelText<HTMLTextAreaElement>('Nội dung mục');
  const texts = () => boxes().map((b) => b.value);
  expect(texts()).toEqual(['Gạo', 'Trứng']);

  await user.type(boxes()[0]!, '{Enter}');
  expect(texts()).toEqual(['Gạo', '', 'Trứng']);
  expect(document.activeElement).toBe(boxes()[1]);
  await user.keyboard('{Backspace}');
  expect(texts()).toEqual(['Gạo', 'Trứng']);
  expect(document.activeElement).toBe(boxes()[0]);

  await user.click(screen.getByRole('checkbox', { name: 'Gạo' }));
  expect(texts()).toEqual(['Trứng', 'Gạo']);
  expect(screen.getByText('Đã xong (1)')).toBeDefined();

  await user.click(button('Xóa mục: Trứng'));
  await user.click(button('Hoàn tác'));
  await user.click(button('Hoàn tác'));
  expect(texts()).toEqual(['Gạo', 'Trứng']);
});

test('checklist: dán nhiều dòng thành nhiều mục', async () => {
  await add({ kind: 'checklist', items: [{ id: 'a', text: '', done: false }] });
  show('/ghi-chu/n1');
  await user.click(await screen.findByLabelText('Nội dung mục'));
  await user.paste('Gạo\nTrứng\nSữa');
  expect(screen.getAllByLabelText<HTMLTextAreaElement>('Nội dung mục').map((b) => b.value)).toEqual([
    'Gạo', 'Trứng', 'Sữa',
  ]);
});

test('kéo mục: chỉ đổi chỗ trong các mục chưa xong', () => {
  const items = ['a', 'b', 'x', 'c'].map((id) => ({ id, text: id, done: id === 'x' }));
  const order = (id: string, to: number) => moveItem(items, id, to).map((i) => i.id).join('');
  expect([order('a', 1), order('c', 0), order('a', 99), order('x', 0)]).toEqual([
    'bacx', 'cabx', 'bcax', 'abxc',
  ]);
});

test('chỉ link http(s) bấm được, nội dung hiện dạng chữ thuần', async () => {
  await add({ body: '<img src=x onerror=alert(1)> https://vi.du/a javascript:alert(1)' });
  show('/ghi-chu/n1');
  await bodyBox();
  const links = screen.getAllByRole('link');
  expect(links.map((a) => [a.getAttribute('href'), a.getAttribute('rel')])).toEqual([
    ['https://vi.du/a', 'noopener noreferrer'],
  ]);
  expect(document.querySelector('img')).toBeNull();
});

test('thêm nhãn, bỏ nhãn', async () => {
  await add({ body: 'a' });
  show('/ghi-chu/n1');
  await user.type(await screen.findByLabelText('Thêm nhãn'), ' Gia  đình {Enter}');
  await user.click(button('Bỏ nhãn Gia đình'));
  expect(screen.queryByRole('button', { name: /Bỏ nhãn/ })).toBeNull();
});

test('ghi chú đã dọn: mất mạng thì báo cần mạng, có mạng thì thử lại là mở được', async () => {
  await add({ title: 'Cũ', body: 'nội dung dài' });
  await purgeAll();
  expect(await saved()).toBeUndefined();
  remote.hook = () => { throw new NetworkError(true); };
  show('/ghi-chu/n1');
  await screen.findByText(/Cần có mạng để mở/);
  remote.hook = () => {};
  await user.click(button('Thử lại'));
  expect((await bodyBox()).value).toBe('nội dung dài');
});

test('tìm toàn bộ nội dung thấy chữ ở cuối ghi chú đã dọn', async () => {
  await add({ title: 'Nhật ký', body: `${'x '.repeat(200)}kho báu` });
  await purgeAll();
  show();
  await screen.findByText('Nhật ký');
  await user.type(screen.getByLabelText('Tìm ghi chú'), 'kho bau');
  await screen.findByText('Không tìm thấy ghi chú nào.');
  await user.click(button('Tìm trong toàn bộ nội dung'));
  expect(await screen.findByText('Nhật ký')).toBeDefined();
});

test('mở ghi chú từ kết quả tìm rồi quay lại vẫn còn kết quả tìm', async () => {
  await add({ title: 'Đi chợ', body: 'a' });
  show();
  await user.type(screen.getByLabelText('Tìm ghi chú'), 'di cho');
  await user.click(await screen.findByText('Đi chợ'));
  await bodyBox();
  await user.click(button(/Xong/));
  expect((await screen.findByLabelText<HTMLInputElement>('Tìm ghi chú')).value).toBe('di cho');
});

test('thùng rác: lấy lại được cả ghi chú đã dọn khỏi máy', async () => {
  await add({ title: 'Bỏ đi', body: 'nội dung' });
  await session.repo.softDelete('notes', 'n1');
  await purgeAll();
  show('/ghi-chu/thung-rac');
  const card = (await screen.findByText('Bỏ đi')).closest('li')!;
  await user.click(within(card).getByRole('button', { name: 'Lấy lại' }));
  await screen.findByText('Thùng rác đang trống.');
  expect(await saved()).toMatchObject({ body: 'nội dung', deleted_at: null });
});
