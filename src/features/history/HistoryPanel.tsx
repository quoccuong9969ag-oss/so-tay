import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useSession } from '../../app/sessionContext';
import type { Row, RowMap, TableName } from '../../data/types';
import { formatDate, formatDateTime, todayLocal } from '../../lib/dates';
import { canonicalJson } from '../../lib/json';
import type { OldVersion } from '../../sync/oldVersions';
import { NetworkError, RateLimitError } from '../../sync/remote';
import { DiffView } from './DiffView';

interface Props<K extends TableName> {
  table: K;
  /** Bản hiện tại, để so sánh. */
  row: RowMap[K];
  toText?: (row: RowMap[K]) => string;
  /** Mô tả các chỗ khác nhau; dùng cho dòng không phải là chữ, thay cho `toText`. */
  describe?: (old: RowMap[K], current: RowMap[K]) => string[];
  onRestore: (version: RowMap[K]) => void;
  onBack: () => void;
}

const contentKey = (row: Row) => canonicalJson({ ...row, created_at: 0, updated_at: 0 });

function dayName(ms: number): string {
  const day = todayLocal(new Date(ms));
  const now = new Date();
  if (day === todayLocal(now)) return 'Hôm nay';
  now.setDate(now.getDate() - 1);
  return day === todayLocal(now) ? 'Hôm qua' : formatDate(day);
}

export function HistoryPanel<K extends TableName>(props: Props<K>) {
  const { table, row, toText = String, describe, onRestore, onBack } = props;
  const { repo, oldVersions } = useSession();
  const local = useLiveQuery(() => repo.listHistory(table, row.id), [repo, table, row.id]);
  const [remote, setRemote] = useState<OldVersion[]>([]);
  const [pages, setPages] = useState({ next: 1, more: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function loadMore() {
    setBusy(true);
    setError('');
    try {
      const { versions, more } = await oldVersions.list(table, row, pages.next);
      setRemote([...remote, ...versions]);
      setPages({ next: pages.next + 1, more });
    } catch (e) {
      setError(
        e instanceof NetworkError || e instanceof RateLimitError
          ? 'Cần có mạng để xem bản cũ trên GitHub. Hãy thử lại sau.'
          : `Không xem được bản cũ trên GitHub: ${e instanceof Error ? e.message : 'lỗi không rõ'}`,
      );
    }
    setBusy(false);
  }

  const here = (local ?? []).map((h): OldVersion => ({
    row: h.row,
    conflict: h.reason === 'conflict',
  }));
  const seen = new Set([row, ...here.map((v) => v.row)].map(contentKey));
  const older = remote.filter((v) => {
    const key = contentKey(v.row);
    return !seen.has(key) && seen.add(key);
  });
  const versions = [...here, ...older].sort((a, b) => b.row.updated_at - a.row.updated_at);

  return (
    <div className="stack">
      <button type="button" className="quiet back start" onClick={onBack}>
        ‹ Quay lại
      </button>
      <h1>Lịch sử</h1>
      <p className="muted">
        Mỗi mục là một bản cũ, so với bản hiện tại.
        {!describe && ' Dấu − là phần chỉ có ở bản cũ, dấu + là phần chỉ có ở bản hiện tại.'}
      </p>
      {versions.map(({ row: old, conflict }, i) => {
        const day = dayName(old.updated_at);
        const isNewDay = i === 0 || dayName(versions[i - 1]!.row.updated_at) !== day;
        return (
          <div key={`${old.updated_at}-${i}`} className="stack">
            {isNewDay && <h2>{day}</h2>}
            <article className="card stack">
              <p className="row">
                <strong>{formatDateTime(old.updated_at).slice(0, 5)}</strong>
                {conflict && <span className="tag">Từ thiết bị khác</span>}
              </p>
              {describe ? (
                <Changes lines={describe(old as RowMap[K], row)} />
              ) : (
                <DiffView before={toText(old as RowMap[K])} after={toText(row)} />
              )}
              <button type="button" onClick={() => onRestore(old as RowMap[K])}>
                Khôi phục bản này
              </button>
            </article>
          </div>
        );
      })}
      {local && versions.length === 0 && (
        <p className="muted">Chưa có bản cũ nào trên máy. Lịch sử trên máy được giữ 3 ngày.</p>
      )}
      {error && (
        <p className="notice danger" role="alert">
          {error}
        </p>
      )}
      {pages.more ? (
        <button type="button" disabled={busy} onClick={() => void loadMore()}>
          {busy ? 'Đang tải…' : pages.next === 1 ? 'Xem bản cũ hơn trên GitHub' : 'Xem thêm'}
        </button>
      ) : (
        <p className="muted">Đã hiện hết các bản cũ.</p>
      )}
    </div>
  );
}

function Changes({ lines }: { lines: string[] }) {
  if (lines.length === 0) return <p className="muted">Giống bản hiện tại.</p>;
  return (
    <ul className="plain">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}
