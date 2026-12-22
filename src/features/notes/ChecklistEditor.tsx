import { type PointerEvent, useEffect, useRef, useState } from 'react';
import type { ChecklistItem } from '../../data/types';
import { newId } from '../../lib/ids';
import { AutoTextarea, type InputInfo } from './AutoTextarea';

interface Props {
  items: ChecklistItem[];
  onItems: (items: ChecklistItem[], info?: Partial<InputInfo>) => void;
}

const blank = (text = ''): ChecklistItem => ({ id: newId(), text, done: false });

/** Chuyển mục `id` tới vị trí `to` trong các mục chưa xong. */
export function moveItem(items: ChecklistItem[], id: string, to: number): ChecklistItem[] {
  const open = items.filter((i) => !i.done);
  const from = open.findIndex((i) => i.id === id);
  if (from < 0) return items;
  const [moved] = open.splice(from, 1);
  open.splice(Math.max(0, Math.min(to, open.length)), 0, moved!);
  return [...open, ...items.filter((i) => i.done)];
}

export function ChecklistEditor({ items, onItems }: Props) {
  const inputs = useRef(new Map<string, HTMLTextAreaElement>());
  const list = useRef<HTMLUListElement>(null);
  /** Ô cần đặt con trỏ sau khi vẽ xong. */
  const focus = useRef<{ id: string; at: number } | null>(null);
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null);

  useEffect(() => {
    if (!focus.current) return;
    const { id, at } = focus.current;
    const el = inputs.current.get(id);
    focus.current = null;
    el?.focus();
    el?.setSelectionRange(at, at);
  });

  const open = items.filter((i) => !i.done);
  const done = items.filter((i) => i.done);
  // Lúc đang kéo chỉ đổi thứ tự hiển thị (CSS order). Dời phần tử thật trong trang thì trình duyệt
  // ngừng gửi sự kiện kéo cho nó.
  const dragged = drag && moveItem(items, drag.id, drag.to);

  function setText(item: ChecklistItem, value: string, info: InputInfo, caret: number) {
    const lines = value.split(/\r?\n/);
    // Enter và dán nhiều dòng đều đi qua đây: mỗi dòng là một mục.
    const rest = lines.slice(1).map((t) => ({ ...blank(t), done: item.done }));
    const next = items.flatMap((i) => (i.id === item.id ? [{ ...i, text: lines[0]! }, ...rest] : [i]));
    const target = rest.at(-1);
    if (target) focus.current = { id: target.id, at: Math.max(0, caret - value.lastIndexOf('\n') - 1) };
    onItems(next, info);
  }

  function removeEmpty(item: ChecklistItem) {
    const order = [...open, ...done];
    const near = order[order.findIndex((i) => i.id === item.id) - 1];
    if (near) focus.current = { id: near.id, at: near.text.length };
    onItems(items.filter((i) => i.id !== item.id));
  }

  function add() {
    const item = blank();
    focus.current = { id: item.id, at: 0 };
    onItems([...open, item, ...done]);
  }

  function dragTo(e: PointerEvent, id: string) {
    const rows = [...list.current!.children].filter((el) => (el as HTMLElement).dataset.id !== id);
    const to = rows.filter((el) => {
      const { top, height } = el.getBoundingClientRect();
      return e.clientY > top + height / 2;
    }).length;
    setDrag({ id, to });
  }

  const row = (item: ChecklistItem, index: number) => (
    <li
      key={item.id}
      data-id={item.id}
      className={drag?.id === item.id ? 'dragging' : undefined}
      style={dragged ? { order: dragged.findIndex((i) => i.id === item.id) } : undefined}
    >
      {!item.done && (
        <button
          type="button"
          className="handle"
          aria-label={`Kéo để sắp xếp: ${item.text || 'mục trống'}`}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag({ id: item.id, to: index });
          }}
          onPointerMove={(e) => drag && dragTo(e, item.id)}
          onPointerUp={() => {
            if (drag) onItems(moveItem(items, drag.id, drag.to), { separate: true });
            setDrag(null);
          }}
          onPointerCancel={() => setDrag(null)}
          onKeyDown={(e) => {
            const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
            if (!step) return;
            e.preventDefault();
            onItems(moveItem(items, item.id, index + step), { separate: true });
          }}
        >
          ⠿
        </button>
      )}
      <label className="tick">
        <input
          type="checkbox"
          checked={item.done}
          aria-label={item.text || 'Mục trống'}
          onChange={() =>
            onItems(items.map((i) => (i.id === item.id ? { ...i, done: !i.done } : i)))
          }
        />
      </label>
      <AutoTextarea
        inputRef={(el) => {
          if (el) inputs.current.set(item.id, el);
          return () => void inputs.current.delete(item.id);
        }}
        className={item.done ? 'done' : undefined}
        aria-label="Nội dung mục"
        value={item.text}
        onText={(value, info, el) => setText(item, value, info, el.selectionStart)}
        onKeyDown={(e) => {
          if (e.key !== 'Backspace' || item.text !== '' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          removeEmpty(item);
        }}
      />
      <button
        type="button"
        className="quiet"
        aria-label={`Xóa mục: ${item.text || 'mục trống'}`}
        onClick={() => onItems(items.filter((i) => i.id !== item.id))}
      >
        ✕
      </button>
    </li>
  );

  return (
    <div className="checklist">
      <ul ref={list}>{open.map(row)}</ul>
      <button type="button" className="quiet" onClick={add}>
        + Thêm mục
      </button>
      {done.length > 0 && (
        <>
          <h2 className="muted">Đã xong ({done.length})</h2>
          <ul>{done.map(row)}</ul>
        </>
      )}
    </div>
  );
}
