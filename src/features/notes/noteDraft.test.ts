import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AppDb } from '../../data/db';
import { createRepo, type Repo } from '../../data/repo';
import type { Note } from '../../data/types';
import { createNoteDraft, type NoteDraft } from './noteDraft';
import { testNote } from './testNote';

let db: AppDb;
let repo: Repo;
let n = 0;
let drafts: NoteDraft[];
beforeEach(() => {
  db = new AppDb(`draft-${++n}`);
  repo = createRepo(db);
  drafts = [];
});
afterEach(async () => {
  await Promise.all(drafts.map((d) => d.flush()));
  vi.restoreAllMocks();
  await db.delete();
});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const open = (note: Note, isNew = false) => {
  const d = createNoteDraft(repo, note, isNew);
  drafts.push(d);
  return d;
};
const saved = () => db.notes.get('n1');
const history = async () => (await repo.listHistory('notes', 'n1')).map((h) => (h.row as Note).body);
/** Bản của máy khác vừa được đồng bộ về. */
async function fromOther(patch: Partial<Note>): Promise<Note> {
  const old = await saved();
  const row = { ...old!, ...patch, updated_at: old!.updated_at + 1000 };
  await db.notes.put(row);
  return row;
}

test('tự lưu sau khi ngừng gõ 500 ms', async () => {
  const d = open(await repo.putRow('notes', testNote({ body: 'cũ' })));
  d.edit({ body: 'mới' });
  await wait(100);
  expect((await saved())?.body).toBe('cũ');
  await vi.waitFor(async () => expect((await saved())?.body).toBe('mới'), 2000);
});

test('ghi đè rồi đóng app ngay: bản cũ có trong lịch sử', async () => {
  const d = open(await repo.putRow('notes', testNote({ body: 'cũ' })));
  d.edit({ body: 'mới' });
  await d.flush();
  expect((await saved())?.body).toBe('mới');
  expect(await history()).toEqual(['cũ']);
});

test('mỗi lần mở soạn cất một bản, rồi cứ 5 phút một bản', async () => {
  const d = open(await repo.putRow('notes', testNote({ body: '0' })));
  let now = Date.now();
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  const save = async (body: string) => { d.edit({ body }); await d.flush(); };
  await save('1');
  await save('2');
  now += 5 * 60_000;
  await save('3');
  await save('4');
  expect(await history()).toEqual(['2', '0']);
});

test('ghi chú mới còn trống thì không lưu; có chữ rồi thì lưu, chưa có bản cũ nào', async () => {
  const d = open(testNote({ updated_at: 0 }), true);
  d.edit({ body: '  ' });
  d.edit({ color: 'mint' });
  await d.flush();
  expect(await saved()).toBeUndefined();
  d.edit({ body: 'a' });
  await d.flush();
  d.edit({ body: 'ab' });
  await d.flush();
  expect((await saved())?.body).toBe('ab');
  expect(await history()).toEqual([]);
});

test('đang gõ dở bộ gõ tiếng Việt không tạo bước giữa chừng', () => {
  const d = open(testNote({ body: '' }));
  for (const body of ['c', 'cho', 'chợ']) d.edit({ body }, { composing: true });
  expect(d.getState().canUndo).toBe(false);
  d.endComposition();
  d.undo();
  expect(d.getState()).toMatchObject({ canUndo: false, canRedo: true, note: { body: '' } });
});

test('hoàn tác cũng được lưu', async () => {
  const d = open(await repo.putRow('notes', testNote({ body: 'cũ' })));
  d.edit({ body: 'mới' });
  await d.flush();
  d.undo();
  await d.flush();
  expect((await saved())?.body).toBe('cũ');
});

test('chưa sửa gì mà có bản mới từ máy khác thì hiện luôn bản mới', async () => {
  const d = open(await repo.putRow('notes', testNote({ body: 'cũ' })));
  await d.receive(await fromOther({ body: 'máy kia' }));
  expect(d.getState()).toMatchObject({ note: { body: 'máy kia' }, other: null, canUndo: false });
});

test('bản do chính mình vừa lưu dội lại thì bỏ qua', async () => {
  const d = open(await repo.putRow('notes', testNote({ body: 'a' })));
  d.edit({ body: 'ab' });
  await d.flush();
  const echo = (await saved())!;
  d.edit({ body: 'abc' });
  await d.receive(echo);
  expect(d.getState()).toMatchObject({ note: { body: 'abc' }, other: null });
});

test('đang gõ mà có bản mới: giữ chữ đang gõ; Giữ bản này thì bản kia vào lịch sử', async () => {
  const d = open(await repo.putRow('notes', testNote({ body: 'cũ' })));
  d.edit({ body: 'của tôi' });
  await d.receive(await fromOther({ body: 'máy kia' }));
  expect(d.getState()).toMatchObject({ note: { body: 'của tôi' }, other: { body: 'máy kia' } });
  await d.keepMine();
  expect(d.getState().other).toBeNull();
  expect((await saved())?.body).toBe('của tôi');
  expect(await history()).toEqual(['máy kia']);
});

test('Lấy bản kia thì bản đang soạn vào lịch sử, và ↶ trả lại được', async () => {
  const d = open(await repo.putRow('notes', testNote({ body: 'cũ' })));
  d.edit({ body: 'của tôi' });
  await d.receive(await fromOther({ body: 'máy kia', color: 'mint' }));
  await d.takeOther();
  expect(d.getState()).toMatchObject({ note: { body: 'máy kia', color: 'mint' }, other: null });
  expect((await saved())?.body).toBe('máy kia');
  expect(await history()).toContain('của tôi');
  d.undo();
  await d.flush();
  expect((await saved())?.body).toBe('của tôi');
  expect(d.getState().other).toBeNull();
});

test('tự lưu trúng lúc bản kia vừa về, chưa kịp báo: bản kia vẫn không mất', async () => {
  const d = open(await repo.putRow('notes', testNote({ body: 'cũ' })));
  d.edit({ body: 'một' });
  await d.flush();
  await fromOther({ body: 'máy kia' });
  d.edit({ body: 'hai' });
  await d.flush();
  expect(await history()).toEqual(['máy kia', 'cũ']);
  expect(d.getState().other?.body).toBe('máy kia');
});

test('máy kia xóa khi đang gõ: Giữ bản này thì ghi chú không nằm trong thùng rác', async () => {
  const d = open(await repo.putRow('notes', testNote({ body: 'cũ' })));
  d.edit({ body: 'của tôi' });
  await d.receive(await fromOther({ deleted_at: 5 }));
  await d.keepMine();
  expect(await saved()).toMatchObject({ body: 'của tôi', deleted_at: null });
});

test('máy kia xóa khi đang gõ: Lấy bản kia thì ghi chú vào thùng rác', async () => {
  const d = open(await repo.putRow('notes', testNote({ body: 'cũ' })));
  d.edit({ body: 'của tôi' });
  await d.receive(await fromOther({ deleted_at: 5 }));
  await d.takeOther();
  expect((await saved())?.deleted_at).not.toBeNull();
  expect(d.getState().note.deleted_at).not.toBeNull();
  expect(await history()).toContain('của tôi');
});

test('xóa: lưu phần đang gõ trước; ghi chú mới còn trống thì không có gì để xóa', async () => {
  const d = open(await repo.putRow('notes', testNote({ body: 'cũ' })));
  d.edit({ body: 'mới' });
  expect(await d.remove()).toBe(true);
  expect(await saved()).toMatchObject({ body: 'mới' });
  expect((await saved())?.deleted_at).not.toBeNull();
  expect(await open(testNote({ id: 'n2' }), true).remove()).toBe(false);
});

test('lưu không được thì báo lỗi, giữ chữ và lần sau lưu lại', async () => {
  const d = open(await repo.putRow('notes', testNote({ body: 'cũ' })));
  vi.spyOn(repo, 'putRow').mockRejectedValueOnce(new Error('Hết chỗ'));
  d.edit({ body: 'mới' });
  await d.flush();
  expect(d.getState()).toMatchObject({ note: { body: 'mới' }, error: 'Hết chỗ' });
  await d.flush();
  expect(d.getState().error).toBeNull();
  expect((await saved())?.body).toBe('mới');
});
