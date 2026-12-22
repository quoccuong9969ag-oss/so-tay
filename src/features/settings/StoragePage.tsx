import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useSession } from '../../app/sessionContext';
import { KEEP_DAYS } from '../../sync/cache';

const megabytes = (bytes: number) =>
  `${(bytes / 1024 / 1024).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB`;

export function StoragePage() {
  const { db } = useSession();
  const [usage, setUsage] = useState<number>();
  const [persisted, setPersisted] = useState<boolean>();
  const counts = useLiveQuery(async () => {
    const files = await db.files.toArray();
    const away = (prefix: string) =>
      files.filter((f) => f.path.startsWith(prefix) && f.state === 'none').length;
    const total = (prefix: string) => files.filter((f) => f.path.startsWith(prefix)).length;
    return {
      notes: { total: total('notes/'), away: away('notes/') },
      months: { total: total('transactions/'), away: away('transactions/') },
      history: await db.history.count(),
    };
  }, [db]);

  useEffect(() => {
    const storage = navigator.storage as StorageManager | undefined;
    void storage?.estimate?.().then((e) => setUsage(e.usage));
    void storage?.persisted?.().then(setPersisted);
  }, []);

  return (
    <div className="stack">
      <Link to="/cai-dat">‹ Cài đặt</Link>
      <h1>Dung lượng trên máy</h1>
      <dl className="card facts">
        <dt>Đang dùng</dt>
        <dd>{usage === undefined ? 'Không rõ' : megabytes(usage)}</dd>
        {counts && (
          <>
            <dt>Ghi chú có đủ nội dung</dt>
            <dd>
              {counts.notes.total - counts.notes.away}/{counts.notes.total}
            </dd>
            <dt>Tháng thu chi có đủ khoản</dt>
            <dd>
              {counts.months.total - counts.months.away}/{counts.months.total}
            </dd>
            <dt>Bản cũ trong lịch sử</dt>
            <dd>{counts.history}</dd>
          </>
        )}
        <dt>Trình duyệt hứa không tự xóa</dt>
        <dd>{persisted === undefined ? 'Không rõ' : persisted ? 'Có' : 'Không'}</dd>
      </dl>
      <p className="muted">
        Ghi chú và tháng thu chi không mở trong {KEEP_DAYS} ngày được dọn khỏi máy để app nhẹ. Bản
        đầy đủ vẫn ở GitHub và tự tải về khi bạn mở.
      </p>
    </div>
  );
}
