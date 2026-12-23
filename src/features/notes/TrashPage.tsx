import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link } from 'react-router';
import { useSession } from '../../app/sessionContext';
import { TRASH_DAYS } from '../../sync/trash';
import { filterNotes } from './filter';
import { NoteCard } from './NoteCard';

export function TrashPage() {
  const { cache, repo } = useSession();
  const notes = useLiveQuery(() => cache.listNotes(), [cache]);
  const [error, setError] = useState('');
  const { others } = filterNotes(notes ?? [], { text: '', view: 'trash' });

  async function restore(id: string) {
    setError('');
    // Bản rút gọn không đủ nội dung để ghi lại, nên phải có bản đầy đủ trước.
    const loaded = await cache.openNote(id);
    if (loaded.state === 'ready') await repo.undelete('notes', id);
    else if (loaded.state === 'need-network') setError('Cần có mạng để lấy lại ghi chú này.');
    else setError(loaded.state === 'error' ? loaded.message : 'Không còn ghi chú này.');
  }

  return (
    <div className="stack">
      <Link to="/ghi-chu">‹ Ghi chú</Link>
      <h1>Thùng rác</h1>
      <p className="muted">{`Ghi chú ở đây tự bị xóa hẳn sau ${TRASH_DAYS} ngày, cùng ảnh và file đính kèm.`}</p>
      {error && (
        <p className="notice danger" role="alert">
          {error}
        </p>
      )}
      {notes && others.length === 0 && <p className="muted">Thùng rác đang trống.</p>}
      <ul className="notes list">
        {others.map((n) => (
          <NoteCard key={n.id} note={n}>
            <button type="button" onClick={() => void restore(n.id)}>
              Lấy lại
            </button>
          </NoteCard>
        ))}
      </ul>
    </div>
  );
}
