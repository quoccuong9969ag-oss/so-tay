import type { Note, NoteStub } from '../../data/types';

type AnyNote = Note | NoteStub;

const STEP_MS = 60_000;

/** Số lớn đứng trước. Ghi chú chưa từng kéo thì theo lúc tạo, nên sửa ghi chú không làm nó nhảy chỗ. */
const sortKey = (n: AnyNote): number => n.position ?? n.created_at ?? n.updated_at;

export const byPosition = (a: AnyNote, b: AnyNote): number =>
  sortKey(b) - sortKey(a) || b.updated_at - a.updated_at || (a.id < b.id ? -1 : 1);

/**
 * Các `position` cần ghi để đưa ghi chú `id` tới vị trí `to` trong các ghi chú còn lại.
 * Thường chỉ một; hết chỗ chen thì đẩy thêm vài ghi chú đứng ngay trước.
 */
export function moveNote(notes: AnyNote[], id: string, to: number, now: number): Map<string, number> {
  const from = notes.findIndex((n) => n.id === id);
  if (from < 0 || from === to) return new Map();
  const others = notes.filter((n) => n.id !== id);
  const above = others[to - 1];
  const below = others[to];
  if (!below) return new Map(above && [[id, sortKey(above) - STEP_MS]]);
  if (!above) return new Map([[id, Math.max(now, sortKey(below) + 1)]]);

  const middle = (sortKey(above) + sortKey(below)) / 2;
  if (middle < sortKey(above) && middle > sortKey(below)) return new Map([[id, middle]]);
  let last = sortKey(below) + 1;
  const moved = new Map([[id, last]]);
  for (let i = to - 1; i >= 0 && sortKey(others[i]!) <= last; i--) moved.set(others[i]!.id, ++last);
  return moved;
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Con trỏ đang ở sau bao nhiêu ô, đọc từ trái sang phải, trên xuống dưới. */
export function dropIndex(boxes: Box[], x: number, y: number): number {
  const oneColumn = boxes.every((b) => Math.abs(b.left - boxes[0]!.left) < 1);
  return boxes.filter((b) => {
    if (oneColumn) return b.top + b.height / 2 < y;
    return b.top + b.height <= y || (b.top <= y && b.left + b.width / 2 < x);
  }).length;
}
