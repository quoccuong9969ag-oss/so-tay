import { useState } from 'react';
import { Link } from 'react-router';
import { ConfirmDialog } from '../../app/ConfirmDialog';
import { useSession } from '../../app/sessionContext';
import { loadTheme, saveTheme, type Theme } from '../../app/theme';
import { formatDate } from '../../lib/dates';
import { disconnect, unsentCount } from '../connect/connection';
import { OfflineReady } from './OfflineReady';
import { SyncStatus } from './SyncStatus';

const THEMES: [Theme, string][] = [
  ['system', 'Theo máy'],
  ['light', 'Sáng'],
  ['dark', 'Tối'],
];

export function SettingsPage() {
  return (
    <div className="stack">
      <h1>Cài đặt</h1>
      <SyncStatus />
      <OfflineReady />
      <ConnectionCard />
      <ThemeCard />
      <section className="card">
        <Link to="/cai-dat/danh-muc">Danh mục thu chi</Link>
      </section>
      <section className="card">
        <Link to="/cai-dat/ngan-sach">Ngân sách tháng</Link>
      </section>
      <section className="card">
        <Link to="/cai-dat/du-lieu">Xuất và khôi phục</Link>
      </section>
      <section className="card">
        <Link to="/cai-dat/dung-luong">Dung lượng trên máy</Link>
      </section>
      <p className="muted">Sổ Tay {__APP_VERSION__}</p>
    </div>
  );
}

function ConnectionCard() {
  const { db, connection } = useSession();
  const [unsent, setUnsent] = useState<number | null>(null);
  return (
    <section className="card stack">
      <h2>Kết nối GitHub</h2>
      <p>
        {connection.owner}/{connection.repo}
        {connection.expires_on && (
          <span className="muted"> · token hết hạn {formatDate(connection.expires_on)}</span>
        )}
      </p>
      <div className="row">
        <Link className="button" to="/cai-dat/ket-noi">
          Thay token hoặc đổi repo
        </Link>
        <button type="button" onClick={() => void unsentCount(db).then(setUnsent)}>
          Ngắt kết nối
        </button>
      </div>
      {unsent !== null && (
        <ConfirmDialog
          title="Ngắt kết nối?"
          confirmLabel="Ngắt và xóa khỏi máy"
          onConfirm={() => void disconnect(db)}
          onCancel={() => setUnsent(null)}
        >
          <p>Dữ liệu và token sẽ được xóa khỏi máy này. Phần đã gửi vẫn còn trên GitHub.</p>
          {unsent > 0 && <p className="danger-text">{unsent} thay đổi chưa gửi sẽ mất.</p>}
        </ConfirmDialog>
      )}
    </section>
  );
}

function ThemeCard() {
  const [theme, setTheme] = useState(loadTheme);
  return (
    <fieldset className="card row">
      <legend>Giao diện</legend>
      {THEMES.map(([value, label]) => (
        <label key={value} className="choice">
          <input
            type="radio"
            name="theme"
            checked={theme === value}
            onChange={() => {
              setTheme(value);
              saveTheme(value);
            }}
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}
