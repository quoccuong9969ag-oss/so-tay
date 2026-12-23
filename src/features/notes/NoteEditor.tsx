import { liveQuery } from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { type KeyboardEvent, useEffect, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useSession } from '../../app/sessionContext';
import { showMessage, showUndo } from '../../app/Toast';
import type { Note } from '../../data/types';
import { findLinks } from '../../lib/text';
import type { Loaded } from '../../sync/cache';
import { addFiles, mergeAttachments, pastedFiles } from '../attachments/addFiles';
import { AttachmentList } from '../attachments/AttachmentList';
import { FileButton } from '../attachments/FileButton';
import { HistoryPanel } from '../history/HistoryPanel';
import { AutoTextarea } from './AutoTextarea';
import { NOTE_COLORS, noteStyle } from './colors';
import { emptyNote } from './emptyNote';
import { createNoteDraft, type NoteDraft } from './noteDraft';
import { noteToText } from './noteToText';

/** Mở ghi chú, tải về nếu đã dọn khỏi máy. */
export function NoteEditor() {
  const { id = '' } = useParams();
  return <OpenNote key={id} id={id} />;
}

function OpenNote({ id }: { id: string }) {
  const session = useSession();
  const isNew = (useLocation().state as { isNew?: boolean } | null)?.isNew ?? false;
  const [result, setResult] = useState<Exclude<Loaded<unknown>, { state: 'ready' }> | null>(null);
  const [draft, setDraft] = useState<NoteDraft | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let closed = false;
    let opened: NoteDraft | undefined;
    let stopWatching = () => {};
    const { db, cache, repo } = session;
    const hide = session.show(`notes/${id}.json`);
    const flush = () => void opened?.flush();
    const onVisibility = () => document.visibilityState === 'hidden' && flush();

    void cache.openNote(id).then((loaded) => {
      if (closed) return;
      if (loaded.state === 'ready') opened = createNoteDraft(repo, loaded.value);
      else if (loaded.state === 'missing' && isNew) {
        opened = createNoteDraft(repo, emptyNote(id), true);
      } else {
        setResult(loaded);
        return;
      }
      setDraft(opened);
      const live = liveQuery(() => db.notes.get(id)).subscribe((row) => {
        if (row) void opened!.receive(row);
      });
      stopWatching = () => live.unsubscribe();
    });

    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      closed = true;
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      stopWatching();
      // Còn hiện trong danh sách đang xem cho tới khi lưu xong, để không bị dọn giữa chừng.
      void (opened?.flush() ?? Promise.resolve()).then(hide);
    };
  }, [id, isNew, attempt, session]);

  if (draft) return <Editor draft={draft} autoFocus={isNew} />;
  return (
    <div className="stack">
      <BackButton />
      {result === null && <p role="status">Đang mở ghi chú…</p>}
      {result?.state === 'missing' && <p>Không có ghi chú này.</p>}
      {result?.state === 'error' && <p role="alert">Không mở được: {result.message}</p>}
      {result?.state === 'need-network' && (
        <div className="stack" role="alert">
          <p>Cần có mạng để mở ghi chú này, vì lâu rồi bạn không mở nó trên máy này.</p>
          <button
            type="button"
            onClick={() => {
              setResult(null);
              setAttempt(attempt + 1);
            }}
          >
            Thử lại
          </button>
        </div>
      )}
    </div>
  );
}

function useBack() {
  const navigate = useNavigate();
  const { key } = useLocation();
  // Mở thẳng từ một địa chỉ thì không có trang trước để quay lại.
  return () => void (key === 'default' ? navigate('/ghi-chu', { replace: true }) : navigate(-1));
}

function BackButton() {
  return (
    <button type="button" className="quiet back" onClick={useBack()}>
      ‹ Xong
    </button>
  );
}

function Editor({ draft, autoFocus }: { draft: NoteDraft; autoFocus: boolean }) {
  const { repo } = useSession();
  const back = useBack();
  const [showHistory, setShowHistory] = useState(false);
  const [adding, setAdding] = useState(false);
  const { note, other, canUndo, canRedo, error } = useSyncExternalStore(
    (cb) => draft.subscribe(cb),
    () => draft.getState(),
  );

  if (note.deleted_at !== null) {
    return (
      <div className="stack">
        <BackButton />
        <p>Ghi chú này đang ở trong thùng rác.</p>
        <button type="button" onClick={() => void repo.undelete('notes', note.id)}>
          Lấy lại
        </button>
      </div>
    );
  }

  async function restore(version: Note) {
    const replaced = await draft.restore(version);
    if (!replaced) return;
    setShowHistory(false);
    showUndo('Đã khôi phục bản cũ', async () => void (await draft.restore(replaced)));
  }

  if (showHistory) {
    return (
      <HistoryPanel
        table="notes"
        row={note}
        toText={noteToText}
        onRestore={(version) => void restore(version)}
        onBack={() => setShowHistory(false)}
      />
    );
  }

  async function remove() {
    const { id } = note;
    const removed = await draft.remove();
    if (draft.getState().error) return;
    back();
    if (removed) showUndo('Đã xóa ghi chú', async () => void (await repo.undelete('notes', id)));
  }

  async function toggleArchived() {
    const archived = !note.archived;
    draft.edit({ archived });
    await draft.flush();
    if (draft.getState().error) return;
    back();
    const latest = draft.getState().note;
    showUndo(archived ? 'Đã lưu trữ ghi chú' : 'Đã bỏ lưu trữ', async () => {
      await repo.putRow('notes', { ...latest, archived: !archived });
    });
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    e.preventDefault();
    if (key === 'y' || e.shiftKey) draft.redo();
    else draft.undo();
  }

  async function attach(files: File[]) {
    setAdding(true);
    const { added, problems } = await addFiles(repo, files);
    setAdding(false);
    if (added.length > 0) {
      const attachments = mergeAttachments(draft.getState().note.attachments, added);
      draft.edit({ attachments }, { separate: true });
    }
    if (problems.length > 0) showMessage(`Chưa chèn được: ${problems.join('; ')}`);
  }

  const attachments = note.attachments ?? [];
  const links = findLinks(`${note.title}\n${note.body}`);
  // Bấm nút trên thanh mà không làm mất con trỏ, để bàn phím điện thoại không đóng lại.
  const keepFocus = { onMouseDown: (e: { preventDefault(): void }) => e.preventDefault() };

  return (
    <div
      className="editor"
      onKeyDown={onKeyDown}
      onCompositionEnd={() => draft.endComposition()}
      onPaste={(e) => {
        const files = pastedFiles(e.clipboardData);
        if (files.length === 0) return;
        e.preventDefault();
        void attach(files);
      }}
      onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDrop={(e) => {
        if (e.dataTransfer.files.length === 0) return;
        e.preventDefault();
        void attach([...e.dataTransfer.files]);
      }}
    >
      <div className="editor-bar row">
        <BackButton />
        <span className="grow" />
        <button type="button" className="quiet" aria-label="Hoàn tác" title="Hoàn tác (Ctrl+Z)"
          disabled={!canUndo} onClick={() => draft.undo()} {...keepFocus}>
          ↶
        </button>
        <button type="button" className="quiet" aria-label="Làm lại" title="Làm lại (Ctrl+Y)"
          disabled={!canRedo} onClick={() => draft.redo()} {...keepFocus}>
          ↷
        </button>
        <FileButton busy={adding} onFiles={(files) => void attach(files)} />
        <button type="button" className="quiet"
          onClick={() => void draft.flush().then(() => setShowHistory(true))}>
          Lịch sử
        </button>
        <button type="button" className="quiet" aria-pressed={note.pinned}
          onClick={() => draft.edit({ pinned: !note.pinned })}>
          {note.pinned ? 'Bỏ ghim' : 'Ghim'}
        </button>
      </div>

      {other && (
        <div className="notice stack" role="alert">
          <p>
            {other.deleted_at === null
              ? 'Ghi chú này vừa được sửa ở thiết bị khác.'
              : 'Ghi chú này vừa bị xóa ở thiết bị khác.'}{' '}
            Bản bạn không chọn vẫn nằm trong lịch sử.
          </p>
          <div className="row">
            <button type="button" className="primary" onClick={() => void draft.keepMine()}>
              Giữ bản này
            </button>
            <button type="button" onClick={() => void draft.takeOther()}>
              Lấy bản kia
            </button>
          </div>
        </div>
      )}
      {error && (
        <div className="notice danger row" role="alert">
          <span className="grow">Chưa lưu được: {error}</span>
          <button type="button" onClick={() => void draft.flush()}>
            Thử lại
          </button>
        </div>
      )}

      <div className="paper" style={noteStyle(note.color)}>
        <AutoTextarea
          className="title"
          aria-label="Tiêu đề"
          placeholder="Tiêu đề"
          value={note.title}
          onText={(title, info) => draft.edit({ title: title.replace(/\n/g, ' ') }, info)}
        />
        <AutoTextarea
          className="body"
          aria-label="Nội dung"
          placeholder="Ghi chú"
          autoFocus={autoFocus}
          value={note.body}
          onText={(body, info) => draft.edit({ body }, info)}
        />
        <AttachmentList
          attachments={attachments}
          onRemove={(sha) =>
            draft.edit({ attachments: attachments.filter((a) => a.sha !== sha) }, { separate: true })
          }
        />
        {adding && <p className="muted">Đang chèn…</p>}
        {links.length > 0 && (
          <ul className="links" aria-label="Liên kết trong ghi chú">
            {links.map((url) => (
              <li key={url}>
                <a href={url} target="_blank" rel="noopener noreferrer">
                  {url}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Labels labels={note.labels} onLabels={(labels) => draft.edit({ labels })} />
      <fieldset className="swatches">
        <legend>Màu nền</legend>
        {NOTE_COLORS.map((c) => (
          <label key={c.key} title={c.name} style={noteStyle(c.key)}>
            <input
              type="radio"
              name="color"
              aria-label={c.name}
              checked={note.color === c.key}
              onChange={() => draft.edit({ color: c.key })}
            />
            {note.color === c.key && <span aria-hidden="true">✓</span>}
          </label>
        ))}
      </fieldset>
      <div className="row">
        <button type="button" onClick={() => void toggleArchived()}>
          {note.archived ? 'Bỏ lưu trữ' : 'Lưu trữ'}
        </button>
        <button type="button" className="danger" onClick={() => void remove()}>
          Xóa
        </button>
      </div>
    </div>
  );
}

function Labels({ labels, onLabels }: { labels: string[]; onLabels: (labels: string[]) => void }) {
  const { cache } = useSession();
  const [text, setText] = useState('');
  const known = useLiveQuery(
    async () => [...new Set((await cache.listNotes()).flatMap((n) => n.labels))],
    [cache],
  );

  function add() {
    const label = text.trim().replace(/\s+/g, ' ');
    setText('');
    if (label && !labels.includes(label)) onLabels([...labels, label]);
  }

  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      {labels.map((l) => (
        <button
          key={l}
          type="button"
          className="chip"
          aria-label={`Bỏ nhãn ${l}`}
          onClick={() => onLabels(labels.filter((x) => x !== l))}
        >
          {l} ✕
        </button>
      ))}
      <input
        className="grow"
        aria-label="Thêm nhãn"
        placeholder="Thêm nhãn"
        list="known-labels"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={add}
      />
      <datalist id="known-labels">
        {known?.filter((l) => !labels.includes(l)).map((l) => <option key={l} value={l} />)}
      </datalist>
    </form>
  );
}
