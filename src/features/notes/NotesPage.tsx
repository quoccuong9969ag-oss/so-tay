import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useSession } from '../../app/sessionContext';
import type { Note, NoteStub } from '../../data/types';
import { newId } from '../../lib/ids';
import { filterNotes } from './filter';
import { NoteCard } from './NoteCard';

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
  const label = params.get('nhan') ?? undefined;
  const [layout, setLayout] = useState(() => localStorage.getItem(LAYOUT_KEY) ?? 'grid');

  const setParam = (key: 'tim' | 'nhan', value: string | undefined) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    void setParams(next, { replace: true });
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
  const isEmpty = notes !== undefined && pinned.length + others.length === 0;

  return (
    <div className="stack">
      {view === 'archived' && <Link to="/ghi-chu">‹ Ghi chú</Link>}
      <div className="row">
        <h1 className="grow">{view === 'active' ? 'Ghi chú' : 'Lưu trữ'}</h1>
        <button type="button" onClick={toggleLayout}>
          {layout === 'grid' ? 'Xem danh sách' : 'Xem lưới'}
        </button>
      </div>
      <input
        type="search"
        aria-label="Tìm ghi chú"
        placeholder="Tìm ghi chú"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setParam('tim', e.target.value);
        }}
      />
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
      <NoteList title={pinned.length > 0 ? 'Đã ghim' : undefined} notes={pinned} layout={layout} />
      <NoteList
        title={pinned.length > 0 && others.length > 0 ? 'Khác' : undefined}
        notes={others}
        layout={layout}
      />
      {isEmpty && (
        <p className="muted">
          {text.trim() || label
            ? 'Không tìm thấy ghi chú nào.'
            : view === 'active'
              ? 'Chưa có ghi chú nào. Bấm + để viết ghi chú đầu tiên.'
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

function NoteList(props: { title?: string; notes: (Note | NoteStub)[]; layout: string }) {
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

  if (props.notes.length === 0) return null;
  return (
    <section className="stack">
      {props.title && <h2 className="muted">{props.title}</h2>}
      <ul className={`notes ${props.layout}`}>
        {props.notes.slice(0, limit).map((n) => (
          <NoteCard key={n.id} note={n} />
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
