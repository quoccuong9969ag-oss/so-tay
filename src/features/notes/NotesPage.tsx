import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useSession } from '../../app/sessionContext';
import type { Note, NoteStub } from '../../data/types';
import { newId } from '../../lib/ids';
import { filterNotes } from './filter';
import { NoteCard } from './NoteCard';
import { NoteMenu } from './NoteMenu';
import { QuickNote } from './QuickNote';
import { useNoteActions } from './useNoteActions';
import { useSortable } from './useSortable';

/** Số ghi chú vẽ thêm mỗi lần cuộn gần tới cuối, để hàng nghìn ghi chú vẫn mở nhanh. */
const PAGE_SIZE = 60;
const LAYOUT_KEY = 'so-tay-notes-layout';

export function NotesPage({ view }: { view: 'active' | 'archived' }) {
  const { cache } = useSession();
  const navigate = useNavigate();
  const notes = useLiveQuery(() => cache.listNotes(), [cache]);
  // Giữ trong địa chỉ, để mở một ghi chú rồi quay lại vẫn còn kết quả tìm.
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get('tim') ?? '');
  const [searching, setSearching] = useState(text !== '');
  const actions = useNoteActions();
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const label = params.get('nhan') ?? undefined;
  const [layout, setLayout] = useState(() => localStorage.getItem(LAYOUT_KEY) ?? 'grid');

  const setParam = (key: 'tim' | 'nhan', value: string | undefined) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    void setParams(next, { replace: true });
  };
  const search = (value: string) => {
    setText(value);
    setParam('tim', value);
  };
  const toggleSearch = () => {
    if (searching) search('');
    setSearching(!searching);
  };
  const toggleLayout = () => {
    const next = layout === 'grid' ? 'list' : 'grid';
    localStorage.setItem(LAYOUT_KEY, next);
    setLayout(next);
  };

  const { pinned, others } = filterNotes(notes ?? [], { text, label, view });
  const all = filterNotes(notes ?? [], { text: '', view });
  const labels = [...new Set([...all.pinned, ...all.others].flatMap((n) => n.labels))].sort((a, b) =>
    a.localeCompare(b, 'vi'),
  );
  const groups = [
    { key: 'pinned', title: 'Đã ghim', notes: pinned },
    { key: 'others', title: pinned.length > 0 ? 'Khác' : undefined, notes: others },
  ].filter((g) => g.notes.length > 0);
  const menuNote = menu && notes?.find((n) => n.id === menu.id);
  const isEmpty = notes !== undefined && pinned.length + others.length === 0;

  return (
    <div className="stack">
      {view === 'archived' && <Link to="/ghi-chu">‹ Ghi chú</Link>}
      <div className="row">
        <h1 className="grow">{view === 'active' ? 'Ghi chú' : 'Lưu trữ'}</h1>
        <button
          type="button"
          className="quiet"
          aria-label={searching ? 'Đóng tìm kiếm' : 'Mở tìm kiếm'}
          title={searching ? 'Đóng tìm kiếm' : 'Tìm ghi chú'}
          aria-expanded={searching}
          onClick={toggleSearch}
        >
          <svg className="glyph" viewBox="0 0 24 24" aria-hidden="true">
            <path d={searching ? 'M6 6l12 12M18 6L6 18' : 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5L21 21'} />
          </svg>
        </button>
        <button type="button" onClick={toggleLayout}>
          {layout === 'grid' ? 'Xem danh sách' : 'Xem lưới'}
        </button>
        {view === 'active' && (
          <Link className="button quiet wide-only" to="/cai-dat" aria-label="Cài đặt" title="Cài đặt">
            <svg className="glyph" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4" />
            </svg>
          </Link>
        )}
      </div>
      {searching ? (
        <input
          type="search"
          aria-label="Tìm ghi chú"
          placeholder="Tìm ghi chú"
          autoFocus
          value={text}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && toggleSearch()}
        />
      ) : (
        view === 'active' && <QuickNote label={label} />
      )}
      {(labels.length > 0 || label) && (
        <div className="row" role="group" aria-label="Lọc theo nhãn">
          {[...new Set([...labels, ...(label ? [label] : [])])].map((l) => (
            <button
              key={l}
              type="button"
              className="chip"
              aria-pressed={l === label}
              onClick={() => setParam('nhan', l === label ? undefined : l)}
            >
              {l}
            </button>
          ))}
        </div>
      )}
      {groups.map(({ key, title, notes: group }) => (
        <NoteList
          key={key}
          title={title}
          notes={group}
          layout={layout}
          onMove={(id, to) => actions.move(group, id, to)}
          onMenu={(id, x, y) => setMenu({ id, x, y })}
        />
      ))}
      {menu && menuNote && (
        <NoteMenu
          key={menu.id}
          note={menuNote}
          x={menu.x}
          y={menu.y}
          actions={actions}
          onClose={() => setMenu(null)}
        />
      )}
      {isEmpty && (
        <p className="muted">
          {text.trim() || label
            ? 'Không tìm thấy ghi chú nào.'
            : view === 'active'
              ? 'Chưa có ghi chú nào. Viết vào ô phía trên để thêm ghi chú đầu tiên.'
              : 'Chưa lưu trữ ghi chú nào.'}
        </p>
      )}
      {text.trim() !== '' && notes?.some((n) => 'stub' in n) && <SearchEverything />}
      {view === 'active' && (
        <>
          <p className="row">
            <Link className="button" to="/ghi-chu/luu-tru">
              Lưu trữ
            </Link>
            <Link className="button" to="/ghi-chu/thung-rac">
              Thùng rác
            </Link>
          </p>
          <button
            type="button"
            className="primary add"
            aria-label="Thêm ghi chú"
            onClick={() => void navigate(`/ghi-chu/${newId()}`, { state: { isNew: true } })}
          >
            +
          </button>
        </>
      )}
    </div>
  );
}

interface NoteListProps {
  title?: string;
  notes: (Note | NoteStub)[];
  layout: string;
  onMove: (id: string, to: number) => Promise<void>;
  onMenu: (id: string, x: number, y: number) => void;
}

function NoteList(props: NoteListProps) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const end = useRef<HTMLDivElement>(null);
  const hasMore = props.notes.length > limit;

  useEffect(() => {
    if (!hasMore || !end.current) return;
    // Tạo lại sau mỗi lần thêm: nếu điểm cuối vẫn ở gần màn hình thì thêm tiếp.
    const observer = new IntersectionObserver(
      ([entry]) => entry?.isIntersecting && setLimit(limit + PAGE_SIZE),
      { rootMargin: '1500px' },
    );
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [hasMore, limit]);

  const shown = props.notes.slice(0, limit);
  const { listProps, itemProps } = useSortable({
    ids: shown.map((n) => n.id),
    onMove: props.onMove,
    onMenu: props.onMenu,
  });

  return (
    <section className="stack">
      {props.title && <h2 className="muted">{props.title}</h2>}
      <ul className={`notes sortable ${props.layout}`} {...listProps}>
        {shown.map((n) => (
          <NoteCard key={n.id} note={n} {...itemProps(n.id)} />
        ))}
      </ul>
      {hasMore && <div ref={end} />}
    </section>
  );
}

/** Ghi chú lâu không mở chỉ còn đoạn đầu trên máy, nên phải tải về mới tìm được hết. */
function SearchEverything() {
  const { cache } = useSession();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    setStatus('');
    try {
      await cache.loadAll((done, total) => setStatus(`Đang tải ${done}/${total}`), 'notes/');
    } catch (e) {
      setStatus(`Chưa tải được hết: ${e instanceof Error ? e.message : 'lỗi không rõ'}`);
    }
    setBusy(false);
  }

  return (
    <div className="row">
      <button type="button" disabled={busy} onClick={() => void run()}>
        Tìm trong toàn bộ nội dung
      </button>
      <span className="muted" role="status">
        {status}
      </span>
    </div>
  );
}
