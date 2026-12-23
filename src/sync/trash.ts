import type { AppDb } from '../data/db';
import type { Note, NoteStub } from '../data/types';
import { attachmentPath, pathOf } from './codec';
import type { Remote } from './remote';

/** Ghi chú nằm trong thùng rác ngần này ngày thì bị xóa hẳn. */
export const TRASH_DAYS = 30;
const DAY_MS = 86_400_000;
/** Phần đầu đường dẫn của những file còn phải xóa trên GitHub. */
const LEFTOVERS = 'trash_leftovers';

/** Đã xóa hẳn, chỉ còn dấu để máy khác biết. */
export const isPurged = (n: Note | NoteStub): boolean => n.purged === true && n.deleted_at !== null;

/**
 * Dấu thay cho ghi chú đã xóa hẳn. Không thể bỏ luôn file: máy lâu ngày không mở sẽ tưởng file bị mất
 * và gửi lại. `updated_at` chỉ tăng 1, để mọi máy ra cùng một dấu, và bản mà máy khác đã sửa hoặc
 * lấy lại lúc mất mạng vẫn thắng.
 */
const tombstone = (n: Note | NoteStub): Note => ({
  id: n.id,
  kind: 'text',
  title: '',
  body: '',
  items: [],
  color: 'none',
  labels: [],
  pinned: false,
  archived: false,
  created_at: n.created_at ?? 0,
  updated_at: n.updated_at + 1,
  deleted_at: n.deleted_at,
  purged: true,
});

export const allNotes = async (db: AppDb): Promise<(Note | NoteStub)[]> => [
  ...(await db.notes.toArray()),
  ...(await db.stubs.toArray()),
];
export const shasOf = (notes: (Note | NoteStub)[]) =>
  new Set(notes.flatMap((n) => (n.attachments ?? []).map((a) => a.sha)));

/** Xóa hẳn ghi chú quá hạn trên máy và chờ gửi. Gọi sau khi đã nhận mọi thay đổi từ GitHub. */
export async function emptyTrash(db: AppDb, now: number): Promise<void> {
  const oldest = now - TRASH_DAYS * DAY_MS;
  const tables = [db.notes, db.stubs, db.files, db.outbox, db.attachments, db.meta];
  await db.transaction('rw', tables, async () => {
    const all = await allNotes(db);
    const kept: (Note | NoteStub)[] = [];
    const expired: (Note | NoteStub)[] = [];
    for (const n of all) {
      const due = n.deleted_at !== null && n.deleted_at <= oldest && !isPurged(n);
      // File không đọc được thì không ghi đè.
      const file = due ? await db.files.get(pathOf('notes', n as Note)) : undefined;
      if (!due || file?.state === 'bad') {
        kept.push(n);
        continue;
      }
      expired.push(n);
      // Dấu là toàn bộ nội dung mới của file, nên không cần tải phần đã dọn về.
      if (file) await db.files.put({ ...file, state: 'full' });
    }
    if (expired.length === 0) return;

    await db.notes.bulkPut(expired.map(tombstone));
    await db.stubs.bulkDelete(expired.map((n) => n.id));
    await db.outbox.bulkPut(expired.map((n) => ({ table: 'notes' as const, id: n.id })));

    const inUse = shasOf(kept);
    const unused = [...shasOf(expired)].filter((sha) => !inUse.has(sha));
    await db.attachments.bulkDelete(unused);
    const old = ((await db.meta.get(LEFTOVERS))?.value ?? []) as string[];
    const value = [
      ...old,
      ...unused.map(attachmentPath),
      ...expired.map((n) => `conflicts/notes/${n.id}-`),
    ];
    await db.meta.put({ key: LEFTOVERS, value });
  });
}

/** Xóa trên GitHub ảnh, file và bản sửa trùng của các ghi chú đã xóa hẳn. */
export async function removeLeftovers(db: AppDb, remote: Remote): Promise<void> {
  const prefixes = ((await db.meta.get(LEFTOVERS))?.value ?? []) as string[];
  if (prefixes.length === 0) return;
  const parent = (await db.meta.get('base_commit'))!.value as string;
  // Ghi chú khác có thể vừa dùng lại cùng một ảnh.
  const inUse = new Set([...shasOf(await allNotes(db))].map(attachmentPath));
  // Chỉ xóa thứ đang có: GitHub báo lỗi khi xóa đường dẫn không tồn tại.
  const paths = [...(await remote.tree(parent)).keys()].filter(
    (path) => !inUse.has(path) && prefixes.some((p) => path.startsWith(p)),
  );
  if (paths.length > 0) {
    const removed = new Map(paths.map((path): [string, null] => [path, null]));
    const commit = await remote.commit(parent, new Map(), `sync: xóa ${paths.length} file`, removed);
    await db.meta.put({ key: 'base_commit', value: commit });
  }
  await db.meta.delete(LEFTOVERS);
}
