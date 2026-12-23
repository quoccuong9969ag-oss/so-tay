import { describe, expect, test } from 'vitest';
import { byPosition, dropIndex, moveNote } from './order';
import { testNote } from './testNote';

describe('moveNote', () => {
  const NOW = 1_000_000;
  const make = (...keys: number[]) =>
    keys.map((created_at, i) => testNote({ id: 'abcdef'[i], created_at })).sort(byPosition);
  const names = (notes: { id: string }[]) => notes.map((n) => n.id).join('');
  /** Áp các vị trí mới rồi xếp lại. */
  const after = (notes: ReturnType<typeof make>, id: string, to: number) => {
    const moved = moveNote(notes, id, to, NOW);
    return {
      order: names(notes.map((n) => ({ ...n, position: moved.get(n.id) ?? n.position })).sort(byPosition)),
      writes: moved.size,
    };
  };

  test('lên đầu, vào giữa, xuống cuối: chỉ ghi đúng một ghi chú', () => {
    const notes = make(40, 30, 20, 10);
    expect(after(notes, 'c', 0)).toEqual({ order: 'cabd', writes: 1 });
    expect(after(notes, 'a', 2)).toEqual({ order: 'bcad', writes: 1 });
    expect(after(notes, 'a', 3)).toEqual({ order: 'bcda', writes: 1 });
    expect(after(notes, 'b', 1)).toEqual({ order: 'abcd', writes: 0 });
  });

  test('không còn chỗ chen (cùng lúc tạo) thì vẫn ra đúng thứ tự', () => {
    const notes = make(7, 7, 7, 7);
    for (const id of 'abcd') {
      for (let to = 0; to < 4; to++) {
        const want = names(notes).replace(id, '');
        expect(after(notes, id, to).order).toBe(want.slice(0, to) + id + want.slice(to));
      }
    }
  });

  test('ghi chú tạo sau khi kéo lên đầu vẫn đứng trên nó', () => {
    const position = moveNote(make(40, 30), 'b', 0, NOW).get('b')!;
    const fresh = testNote({ id: 'moi', created_at: NOW + 1 });
    expect(names([testNote({ id: 'b', position }), fresh].sort(byPosition))).toBe('moib');
  });
});

describe('dropIndex', () => {
  const box = (left: number, top: number, height = 100) => ({ left, top, width: 100, height });

  test('một cột: tính theo nửa trên, nửa dưới của thẻ', () => {
    const boxes = [box(0, 0), box(0, 110, 300), box(0, 420)];
    expect([10, 60, 200, 300, 999].map((y) => dropIndex(boxes, 50, y))).toEqual([0, 1, 1, 2, 3]);
  });

  test('lưới: hết hàng trên rồi mới tính trái phải', () => {
    const boxes = [box(0, 0), box(110, 0), box(0, 110), box(110, 110)];
    expect([[10, 50], [90, 50], [200, 50], [10, 150], [200, 150]].map(([x, y]) => dropIndex(boxes, x!, y!))).toEqual([
      0, 1, 2, 2, 4,
    ]);
  });
});
