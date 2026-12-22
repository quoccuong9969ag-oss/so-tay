import type { Note } from '../../data/types';
import { canonicalJson } from '../../lib/json';

export type Content = Pick<Note, 'kind' | 'title' | 'body' | 'items'>;

export const contentOf = ({ kind, title, body, items }: Content): Content => ({
  kind,
  title,
  body,
  items,
});

const PAUSE_MS = 500;
/** Có bàn phím tiếng Việt bỏ dấu bằng cách xóa vài chữ rồi chèn lại ngay lập tức. */
const KEYBOARD_REWRITE_MS = 40;
const LONGEST_SYLLABLE = 8;

type Edit = { field: string; type: 'insert' | 'delete'; newLine: boolean };

/** Đổi đúng một ô chữ theo kiểu gõ phím thì trả về ô nào, thêm hay xóa. Còn lại là null. */
function typingEdit(a: Content, b: Content): Edit | null {
  if (a.kind !== b.kind || a.items.length !== b.items.length) return null;
  if (a.items.some((x, i) => x.id !== b.items[i]!.id || x.done !== b.items[i]!.done)) return null;

  const fields = (c: Content): [string, string][] => [
    ['title', c.title],
    ['body', c.body],
    ...c.items.map((i): [string, string] => [i.id, i.text]),
  ];
  const after = fields(b);
  const changed = fields(a)
    .map(([field, old], i) => ({ field, old, now: after[i]![1] }))
    .filter((f) => f.old !== f.now);
  if (changed.length !== 1) return null;

  const { field, old, now } = changed[0]!;
  let start = 0;
  while (start < old.length && start < now.length && old[start] === now[start]) start++;
  let end = 0;
  const room = Math.min(old.length, now.length) - start;
  while (end < room && old.at(-1 - end) === now.at(-1 - end)) end++;
  const removed = old.slice(start, old.length - end);
  const inserted = now.slice(start, now.length - end);

  const isBig = (s: string) => /\s/.test(s.trim()) || s.trim().length > LONGEST_SYLLABLE;
  if (isBig(removed) || isBig(inserted)) return null;
  return { field, type: inserted ? 'insert' : 'delete', newLine: inserted.includes('\n') };
}

/** Các bước ↶ ↷ trong lúc mở một ghi chú. Gõ liền một mạch được gộp thành một bước. */
export function createUndoStack(initial: Content, max = 200) {
  const steps = [initial];
  let index = 0;
  let last: (Edit & { at: number }) | null = null;
  /** Lúc vừa chuyển từ gõ sang xóa, bước đang gõ dở là gì. */
  let switched: { at: number; from: Edit } | null = null;

  function move(delta: 1 | -1): Content | null {
    const next = steps[index + delta];
    if (!next) return null;
    index += delta;
    last = switched = null;
    return next;
  }

  return {
    /** `separate`: luôn là một bước riêng, như khi dán. */
    push(content: Content, { separate = false } = {}): void {
      const current = steps[index]!;
      if (canonicalJson(current) === canonicalJson(content)) return;
      const now = Date.now();
      const edit = separate ? null : typingEdit(current, content);

      if (
        switched &&
        edit?.type === 'insert' &&
        edit.field === switched.from.field &&
        now - switched.at < KEYBOARD_REWRITE_MS
      ) {
        // Phần "xóa" vừa rồi chỉ là bàn phím đang bỏ dấu: bỏ bước đó, coi như gõ tiếp.
        steps.splice(index--, 1);
        last = { ...switched.from, at: now };
        switched = null;
      }

      const continues =
        edit !== null &&
        !edit.newLine &&
        last !== null &&
        edit.field === last.field &&
        edit.type === last.type &&
        now - last.at < PAUSE_MS;
      if (continues) {
        steps[index] = content;
      } else {
        steps.splice(index + 1, Infinity, content);
        index++;
        if (steps.length > max + 1) {
          steps.shift();
          index--;
        }
        const wasTyping =
          last?.type === 'insert' && last.field === edit?.field && now - last.at < PAUSE_MS;
        switched = edit?.type === 'delete' && wasTyping ? { at: now, from: last! } : null;
      }
      last = edit && { ...edit, at: now };
    },
    undo: () => move(-1),
    redo: () => move(1),
    get canUndo() {
      return index > 0;
    },
    get canRedo() {
      return index < steps.length - 1;
    },
  };
}
