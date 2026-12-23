import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AppDb } from '../data/db';
import { saveConnection } from '../features/connect/connection';
import { FakeRemote } from '../sync/fakeRemote';
import { type Session, startSession, watchConnection } from './session';

const conn = { owner: 'ai-do', repo: 'kho', token: 'github_pat_BIA', expires_on: null };
let db: AppDb;
let remote: FakeRemote;
let session: Session | undefined;
let n = 0;
beforeEach(() => {
  db = new AppDb(`session-${++n}`);
  remote = new FakeRemote();
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  vi.stubGlobal('window', new EventTarget());
});
afterEach(async () => {
  session?.stop();
  vi.unstubAllGlobals();
  await db.delete();
});

test('file đang hiện được ghi nhớ cho tới khi mọi nơi hiện nó đều đóng', () => {
  session = startSession(db, conn, remote);
  const a = session.show('notes/n1.json');
  const b = session.show('notes/n1.json');
  a();
  expect([...session.visible()]).toEqual(['notes/n1.json']);
  b();
  b();
  expect(session.visible().size).toBe(0);
});

test('kết nối đổi (kể cả từ tab khác) thì mở lại app, đúng một lần', async () => {
  await saveConnection(db, conn);
  const reload = vi.fn();
  const off = watchConnection(db, conn, reload);
  await new Promise((r) => setTimeout(r, 30));
  expect(reload).not.toHaveBeenCalled();
  await saveConnection(db, { ...conn, token: 'github_pat_MOI' });
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  off();
});
