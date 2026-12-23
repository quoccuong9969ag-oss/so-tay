import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Attachment, Note, NoteStub } from '../../data/types';
import { isImage } from '../attachments/addFiles';
import { useAttachment } from '../attachments/useAttachment';
import { noteStyle } from './colors';
import { asText } from './noteToText';

interface Props extends ComponentProps<'li'> {
  note: Note | NoteStub;
  /** Các nút thao tác. Có nút thì cả thẻ không phải là link. */
  children?: ReactNode;
}

export function NoteCard({ note, children, className = '', style, ...rest }: Props) {
  const { attachments = [] } = note;
  const picture = attachments.find(isImage);
  const text = 'stub' in note ? note.snippet : asText(note).body;
  const isEmpty = !note.title && !text && attachments.length === 0;
  const body = (
    <>
      {picture && <CardImage attachment={picture} />}
      {note.title && <strong>{note.title}</strong>}
      {(text || isEmpty) && <span className="preview">{text || 'Ghi chú trống'}</span>}
      {attachments.length > (picture ? 1 : 0) && (
        <span className="muted">📎 {attachments.length} ảnh, file</span>
      )}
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
    <li {...rest} className={`note-card ${className}`} style={{ ...noteStyle(note.color), ...style }}>
      {children ? (
        <div>
          {body}
          <div className="row">{children}</div>
        </div>
      ) : (
        <Link to={`/ghi-chu/${note.id}`} draggable={false}>
          {body}
        </Link>
      )}
    </li>
  );
}

/** Ảnh đầu tiên của ghi chú, chỉ tải khi thẻ sắp hiện trên màn hình. */
function CardImage({ attachment }: { attachment: Attachment }) {
  const box = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  const { url } = useAttachment(attachment, near);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => entry?.isIntersecting && setNear(true),
      { rootMargin: '300px' },
    );
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  return (
    <span ref={box} className="card-image">
      {url && <img src={url} alt={attachment.name} draggable={false} />}
    </span>
  );
}
