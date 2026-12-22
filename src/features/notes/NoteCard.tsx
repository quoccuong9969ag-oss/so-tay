import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { Note, NoteStub } from '../../data/types';
import { noteStyle } from './colors';

const MAX_ITEMS = 8;

/** `children`: các nút thao tác. Có nút thì cả thẻ không phải là link. */
export function NoteCard({ note, children }: { note: Note | NoteStub; children?: ReactNode }) {
  const body = (
    <>
      {note.title && <strong>{note.title}</strong>}
      <Preview note={note} />
      {note.labels.length > 0 && (
        <span className="labels">
          {note.labels.map((l) => (
            <span key={l}>{l}</span>
          ))}
        </span>
      )}
    </>
  );
  return (
    <li className="note-card" style={noteStyle(note.color)}>
      {children ? (
        <div>
          {body}
          <div className="row">{children}</div>
        </div>
      ) : (
        <Link to={`/ghi-chu/${note.id}`}>{body}</Link>
      )}
    </li>
  );
}

function Preview({ note }: { note: Note | NoteStub }) {
  if ('stub' in note) {
    return <span className="preview">{note.snippet || (note.title ? '' : 'Ghi chú trống')}</span>;
  }
  if (note.kind === 'text') {
    return <span className="preview">{note.body || (note.title ? '' : 'Ghi chú trống')}</span>;
  }
  const items = [...note.items].sort((a, b) => Number(a.done) - Number(b.done));
  return (
    <span className="preview">
      {items.slice(0, MAX_ITEMS).map((i) => (
        <span key={i.id} className={i.done ? 'item done' : 'item'}>
          {i.done ? '☑' : '☐'} {i.text}
        </span>
      ))}
      {items.length > MAX_ITEMS && <span className="muted">+ {items.length - MAX_ITEMS} mục</span>}
    </span>
  );
}
