import { useSession, useSyncStatus } from '../../app/sessionContext';
import { formatDateTime } from '../../lib/dates';
import type { SyncStatus as Status } from '../../sync/engine';

const HEADLINE: Record<Status['state'], string> = {
  idle: 'Đã đồng bộ',
  syncing: 'Đang đồng bộ…',
  offline: 'Đang mất mạng',
  waiting: 'Đang chờ để thử lại',
  error: 'Đồng bộ gặp lỗi',
  'needs-token': 'Cần token mới',
  'needs-update': 'Cần cập nhật app',
};

export function SyncStatus() {
  const { engine } = useSession();
  const { state, pending, lastSyncedAt, progress, message } = useSyncStatus();
  return (
    <section className="card stack">
      <h2>Đồng bộ</h2>
      <div role="status">
        <p>
          {state === 'idle' && lastSyncedAt !== null
            ? `Đã đồng bộ lúc ${formatDateTime(lastSyncedAt)}`
            : HEADLINE[state]}
        </p>
        {progress && (
          <p>
            Đang tải {progress.done}/{progress.total} file{' '}
            <progress value={progress.done} max={progress.total} />
          </p>
        )}
        {message && <p className="muted">{message}</p>}
        <p className="muted">
          {pending > 0 ? `${pending} thay đổi chờ gửi` : 'Không có gì chờ gửi'}
          {state !== 'idle' &&
            lastSyncedAt !== null &&
            `. Lần gần nhất: ${formatDateTime(lastSyncedAt)}`}
        </p>
      </div>
      <button type="button" disabled={state === 'syncing'} onClick={() => void engine.sync()}>
        Đồng bộ ngay
      </button>
    </section>
  );
}
