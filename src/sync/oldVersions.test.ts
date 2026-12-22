import { beforeEach, expect, test } from 'vitest';
import type { Note } from '../data/types';
import { testNote } from '../features/notes/testNote';
import { encodeFile } from './codec';
import { FakeRemote } from './fakeRemote';
import { createOldVersions } from './oldVersions';

const PATH = 'notes/n1.json';
let remote: FakeRemote;
beforeEach(() => { remote = new FakeRemote(); });
const put = (body: string, updated_at: number) => remote.edit(PATH, encodeFile([testNote({ body, updated_at })]));
const list = async (page = 1) => {
  const { versions, more } = await createOldVersions(remote).list('notes', testNote(), page);
  return { bodies: versions.map((v) => (v.row as Note).body), more, versions };
};

test('các bản đã gửi, mới trước', async () => {
  put('một', 1000);
  put('hai', 2000);
  remote.edit('notes/khac.json', encodeFile([testNote({ id: 'khac' })]));
  expect(await list()).toMatchObject({ bodies: ['hai', 'một'], more: false });
});

test('mỗi lần 20 bản', async () => {
  for (let i = 1; i <= 25; i++) put(`${i}`, i);
  const first = await list(1);
  const second = await list(2);
  expect([first.bodies.length, first.more, second.bodies, second.more]).toEqual([
    20, true, ['5', '4', '3', '2', '1'], false,
  ]);
});

test('gộp bản thua xung đột của đúng ghi chú đó, chỉ ở lần đầu', async () => {
  put('một', 1000);
  remote.edit('conflicts/notes/n1-1500.json', encodeFile([testNote({ body: 'thua', updated_at: 1500 })]));
  remote.edit('conflicts/notes/n10-1500.json', encodeFile([testNote({ id: 'n10', body: 'khác' })]));
  put('hai', 2000);
  const { versions } = await list();
  expect(versions.map((v) => [(v.row as Note).body, v.conflict])).toEqual([
    ['hai', false], ['thua', true], ['một', false],
  ]);
  expect((await list(2)).bodies).toEqual([]);
});

test('bản hỏng hoặc lúc file bị xóa thì bỏ qua', async () => {
  put('một', 1000);
  remote.edit(PATH, '{hỏng');
  remote.edit(PATH, null);
  put('hai', 2000);
  expect((await list()).bodies).toEqual(['hai', 'một']);
});
