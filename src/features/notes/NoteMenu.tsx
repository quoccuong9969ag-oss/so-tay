import { type KeyboardEvent, useLayoutEffect, useRef } from 'react';
import type { Note, NoteStub } from '../../data/types';
import { NOTE_COLORS, noteStyle } from './colors';
import type { NoteActions } from './useNoteActions';

const MARGIN = 8;

interface Props {
  note: Note | NoteStub;
  x: number;
  y: number;
  actions: NoteActions;
  onClose: () => void;
}

/** Menu của một ghi chú trong danh sách, mở tại chỗ con trỏ hoặc ngón tay. */
export function NoteMenu({ note, x, y, actions, onClose }: Props) {
  const menu = useRef<HTMLDivElement>(null);
  /** Cú chạm mở menu có thể sinh thêm một click; chỉ đóng khi có một lần nhấn mới ở ngoài. */
  const pressedOutside = useRef(false);

  useLayoutEffect(() => {
    const el = menu.current!;
    const before = document.activeElement as HTMLElement | null;
    el.style.left = `${Math.max(MARGIN, Math.min(x, window.innerWidth - el.offsetWidth - MARGIN))}px`;
    el.style.top = `${Math.max(MARGIN, Math.min(y, window.innerHeight - el.offsetHeight - MARGIN))}px`;
    el.querySelector('button')!.focus({ preventScroll: true });
    return () => before?.focus({ preventScroll: true });
  }, [x, y]);

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      onClose();
      return;
    }
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const buttons = [...menu.current!.querySelectorAll('button')];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(at + step + buttons.length) % buttons.length]!.focus();
  }

  const item = (label: string, run: () => Promise<void>, className?: string) => (
    <button
      type="button"
      role="menuitem"
      className={className}
      onClick={() => {
        onClose();
        void run();
      }}
    >
      {label}
    </button>
  );

  return (
    <div
      className="menu-backdrop"
      onPointerDown={(e) => (pressedOutside.current = e.target === e.currentTarget)}
      onClick={(e) => e.target === e.currentTarget && pressedOutside.current && onClose()}
      onContextMenu={(e) => {
        e.preventDefault();
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={onKeyDown}
    >
      <div ref={menu} className="menu" role="menu" aria-label="Thao tác với ghi chú">
        {item(note.pinned ? 'Bỏ ghim' : 'Ghim', () => actions.togglePinned(note.id))}
        {item('Chép nội dung', () => actions.copyText(note.id))}
        {item(note.archived ? 'Bỏ lưu trữ' : 'Lưu trữ', () => actions.toggleArchived(note.id))}
        {item('Xóa', () => actions.remove(note.id), 'danger-text')}
        <div className="menu-colors" role="group" aria-label="Màu nền">
          {NOTE_COLORS.map((c) => (
            <button
              key={c.key}
              type="button"
              role="menuitemradio"
              aria-checked={note.color === c.key}
              aria-label={c.name}
              title={c.name}
              style={noteStyle(c.key)}
              onClick={() => {
                onClose();
                void actions.setColor(note.id, c.key);
              }}
            >
              {note.color === c.key && <span aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
