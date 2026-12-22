import { type FormEvent, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ConfirmDialog } from '../../app/ConfirmDialog';
import { useSession } from '../../app/sessionContext';
import { formatDateTime, todayLocal } from '../../lib/dates';
import { NetworkError, RateLimitError } from '../../sync/remote';
import { type BackupFile, createBackup, readBackup } from './backup';
import { saveFile } from './saveFile';

function explain(e: unknown): string {
  if (e instanceof NetworkError || e instanceof RateLimitError) {
    return 'Máy chưa có đủ dữ liệu và chưa tải được từ GitHub. Hãy thử lại khi có mạng.';
  }
  return e instanceof Error ? e.message : 'Lỗi không rõ';
}

export function DataPage() {
  const { db, repo, cache } = useSession();
  const backup = useMemo(() => createBackup({ db, repo, cache }), [db, repo, cache]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [ready, setReady] = useState<File | null>(null);
  const [from, setFrom] = useState(() => `${todayLocal().slice(0, 4)}-01-01`);
  const [to, setTo] = useState(() => todayLocal());
  const [picked, setPicked] = useState<BackupFile | null>(null);

  const onProgress = (done: number, total: number) =>
    setStatus(`Đang tải dữ liệu còn thiếu ${done}/${total}`);

  async function run(work: () => Promise<string>) {
    setBusy(true);
    setError('');
    setReady(null);
    setStatus('Đang chuẩn bị');
    try {
      setStatus(await work());
    } catch (e) {
      setStatus('');
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }

  const makeJson = () =>
    run(async () => {
      const text = JSON.stringify(await backup.exportJson(onProgress));
      setReady(new File([text], `so-tay-${todayLocal()}.json`, { type: 'application/json' }));
      return 'Bản sao lưu đã sẵn sàng.';
    });

  const makeCsv = (e: FormEvent) => {
    e.preventDefault();
    if (!from || !to || from > to) return setError('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
    void run(async () => {
      const blob = await backup.exportCsv(from, to, onProgress);
      setReady(new File([blob], `thu-chi-${from}-${to}.csv`, { type: 'text/csv' }));
      return 'File CSV đã sẵn sàng.';
    });
  };

  async function pick(file: File) {
    setError('');
    setStatus('');
    try {
      const text = await file.text();
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error('Đây không phải file sao lưu của Sổ Tay.');
      }
      setPicked(readBackup(json));
    } catch (e) {
      setError(explain(e));
    }
  }

  const restore = (file: BackupFile) => {
    setPicked(null);
    void run(async () => {
      const { restored } = await backup.restoreJson(file, onProgress);
      return restored > 0 ? `Đã khôi phục ${restored} mục.` : 'Dữ liệu đã giống file, không cần đổi gì.';
    });
  };

  return (
    <div className="stack">
      <Link to="/cai-dat">‹ Cài đặt</Link>
      <h1>Xuất và khôi phục</h1>

      <section className="card stack">
        <h2>Sao lưu tất cả</h2>
        <p className="muted">Một file gồm mọi ghi chú và khoản thu chi, không có token.</p>
        <button type="button" disabled={busy} onClick={() => void makeJson()}>
          Tạo bản sao lưu
        </button>
      </section>

      <form className="card stack" onSubmit={makeCsv}>
        <h2>Thu chi ra Excel (CSV)</h2>
        <label className="field">
          Từ ngày
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="field">
          Đến ngày
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <button type="submit" disabled={busy}>
          Tạo file CSV
        </button>
      </form>

      <section className="card stack">
        <h2>Khôi phục</h2>
        <label className="field">
          Chọn file sao lưu
          <input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = ''; // để chọn lại đúng file này vẫn được
              if (file) void pick(file);
            }}
          />
        </label>
      </section>

      {status && <p role="status">{status}</p>}
      {error && (
        <p className="danger-text" role="alert">
          {error}
        </p>
      )}
      {ready && (
        <button
          type="button"
          className="primary"
          onClick={() => void saveFile(ready).catch((e: unknown) => setError(explain(e)))}
        >
          Lưu file {ready.name}
        </button>
      )}

      {picked && (
        <ConfirmDialog
          title="Khôi phục từ file này?"
          confirmLabel="Khôi phục"
          onConfirm={() => restore(picked)}
          onCancel={() => setPicked(null)}
        >
          <p>
            File tạo lúc {formatDateTime(Date.parse(picked.exported_at))}, có {picked.data.notes.length}{' '}
            ghi chú và {picked.data.transactions.length} khoản thu chi.
          </p>
          <p>
            Mục nào khác với file sẽ được đưa về như trong file, bản đang có nằm trong lịch sử. Mục
            không có trong file thì giữ nguyên.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
