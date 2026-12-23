import type { Repo } from '../../data/repo';
import type { Note } from '../../data/types';
import { canonicalJson } from '../../lib/json';
import { asText } from './noteToText';
import { contentOf, createUndoStack } from './undoStack';

const SAVE_AFTER_MS = 500;
const SNAPSHOT_EVERY_MS = 5 * 60_000;

export type NotePatch = Partial<
  Pick<Note, 'title' | 'body' | 'attachments' | 'color' | 'labels' | 'pinned' | 'archived'>
>;

export interface DraftState {
  note: Note;
  /** Bản mới từ máy khác, chờ người dùng chọn. */
  other: Note | null;
  canUndo: boolean;
  canRedo: boolean;
  error: string | null;
}

const isBlank = (n: Note) => !n.title.trim() && !n.body.trim() && !n.attachments?.length;

/** Hai bản hiện ra giống hệt nhau. Chỗ đứng trong danh sách không tính. */
const looksSame = (a: Note, b: Note) => {
  const key = (n: Note) =>
    canonicalJson({ ...n, created_at: 0, updated_at: 0, deleted_at: n.deleted_at !== null, position: 0 });
  return key(a) === key(b);
};

/** Một ghi chú đang mở để soạn: tự lưu, hoàn tác từng bước, và không để mất bản nào. */
export function createNoteDraft(repo: Repo, stored: Note, isNew = false) {
  const initial = asText(stored);
  const listeners = new Set<() => void>();
  let stack = createUndoStack(contentOf(initial));
  let state: DraftState = {
    note: initial,
    other: null,
    canUndo: false,
    canRedo: false,
    error: null,
  };
  let exists = !isNew;
  /** `updated_at` của bản trong kho mà bản đang soạn dựa vào. Khác đi là có máy khác sửa. */
  let base = initial.updated_at;
  let edited = false;
  let dirty = false;
  let lastSnapshot = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Mọi việc đọc ghi kho xếp hàng ở đây, để bản mình vừa lưu không bị tưởng là của máy khác. */
  let queue: Promise<void> = Promise.resolve();

  function set(patch: Partial<DraftState>): void {
    state = { ...state, ...patch, canUndo: stack.canUndo, canRedo: stack.canRedo };
    listeners.forEach((cb) => cb());
  }

  function enqueue(job: () => Promise<void> | void): Promise<void> {
    queue = queue.then(job).catch((e: unknown) => {
      set({ error: e instanceof Error ? e.message : 'Lỗi không rõ' });
    });
    return queue;
  }

  async function save(): Promise<void> {
    const { note } = state;
    if (!dirty || (!exists && isBlank(note))) return;
    dirty = false;
    let foreign: Note | null = null;
    try {
      const row = await repo.putRow('notes', note, {
        snapshot(old) {
          if (old.updated_at !== base) foreign = asText(old);
          const due = foreign !== null || Date.now() - lastSnapshot >= SNAPSHOT_EVERY_MS;
          if (due) lastSnapshot = Date.now();
          return due;
        },
      });
      if (!exists) lastSnapshot = Date.now();
      exists = true;
      base = row.updated_at;
    } catch (e) {
      dirty = true;
      throw e;
    }
    if (foreign || state.error) set({ other: foreign ?? state.other, error: null });
  }

  function flush(): Promise<void> {
    clearTimeout(timer);
    return enqueue(save);
  }

  function touch(note: Note): void {
    edited = dirty = true;
    set({ note });
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), SAVE_AFTER_MS);
  }

  function step(move: 'undo' | 'redo'): void {
    stack.push(contentOf(state.note));
    const content = stack[move]();
    if (content) touch({ ...state.note, ...content });
  }

  return {
    getState: () => state,
    subscribe(cb: () => void) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },

    /** `composing`: bộ gõ đang ghép chữ, chờ `endComposition` mới tính là một bước. */
    edit(patch: NotePatch, opts: { separate?: boolean; composing?: boolean } = {}): void {
      const note = { ...state.note, ...patch };
      if (!opts.composing) stack.push(contentOf(note), opts);
      touch(note);
    },
    endComposition(): void {
      stack.push(contentOf(state.note));
      set({});
    },
    undo: () => step('undo'),
    redo: () => step('redo'),
    flush,

    /** Báo kho vừa có một bản của ghi chú này. */
    receive: (received: Note) =>
      enqueue(() => {
        const row = asText(received);
        if (row.updated_at <= base) return;
        if (edited && !looksSame(row, state.note)) {
          set({ other: row });
          return;
        }
        base = row.updated_at;
        exists = true;
        if (!edited) stack = createUndoStack(contentOf(row));
        set({ note: row });
      }),

    async keepMine(): Promise<void> {
      const { other } = state;
      dirty = true;
      await flush();
      await enqueue(async () => {
        if (dirty) return; // chưa lưu được, để người dùng chọn lại
        if (other && other.deleted_at !== null) {
          base = (await repo.undelete('notes', other.id)).updated_at;
        }
        set({ other: null });
      });
    },

    async takeOther(): Promise<void> {
      const { other } = state;
      if (!other) return;
      dirty = true;
      await flush(); // cất bản kia vào lịch sử, rồi khôi phục nó thì đến lượt bản đang soạn được cất
      await enqueue(async () => {
        if (dirty) return;
        let row = await repo.restoreVersion('notes', other);
        if (other.deleted_at !== null) row = await repo.softDelete('notes', other.id);
        base = row.updated_at;
        dirty = false;
        stack.push(contentOf(other), { separate: true });
        set({ note: row as Note, other: null });
      });
    },

    /** Đưa một bản cũ trở lại, sau khi cất bản đang soạn. Trả về bản vừa bị thay, hoặc null nếu hỏng. */
    async restore(version: Note): Promise<Note | null> {
      await flush();
      let replaced: Note | null = null;
      await enqueue(async () => {
        if (dirty) return;
        const before = state.note;
        const row = await repo.restoreVersion('notes', asText(version));
        base = row.updated_at;
        lastSnapshot = Date.now();
        edited = true;
        stack.push(contentOf(asText(version)), { separate: true });
        set({ note: row as Note });
        replaced = before;
      });
      return replaced;
    },

    /** Đưa vào thùng rác. Trả về false nếu ghi chú chưa từng được lưu. */
    async remove(): Promise<boolean> {
      await flush();
      if (!exists) return false;
      await enqueue(async () => {
        const row = await repo.softDelete('notes', state.note.id);
        base = row.updated_at;
        set({ note: { ...state.note, deleted_at: row.deleted_at } });
      });
      return true;
    },
  };
}
export type NoteDraft = ReturnType<typeof createNoteDraft>;
