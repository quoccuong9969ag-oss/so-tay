import { Link, NavLink, Outlet } from 'react-router';
import { daysUntilExpiry } from '../features/connect/connection';
import { useSession, useSyncStatus } from './sessionContext';
import { Toast } from './Toast';

const REMIND_DAYS = 14;

const TABS = [
  { to: '/thu-chi', label: 'Thu chi', icon: 'M3 7h18v12H3zM3 11h18M16 15h2' },
  { to: '/ghi-chu', label: 'Ghi chú', icon: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3' },
  { to: '/cai-dat', label: 'Cài đặt', icon: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4' },
];

export function Shell() {
  return (
    <div className="shell">
      <main className="content">
        <TokenNotice />
        <Outlet />
      </main>
      <Toast />
      <nav className="tabs" aria-label="Chính">
        {TABS.map(({ to, label, icon }) => (
          <NavLink key={to} to={to}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={icon} />
            </svg>
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

function TokenNotice() {
  const { connection } = useSession();
  const { state } = useSyncStatus();
  const days = daysUntilExpiry(connection);

  let text = '';
  if (state === 'needs-token') {
    text = 'Token không còn dùng được nên app đang ngừng đồng bộ. Dữ liệu trên máy vẫn còn.';
  } else if (days !== null && days <= REMIND_DAYS) {
    text = days < 0 ? 'Token đã quá hạn.' : `Token còn ${days} ngày là hết hạn.`;
  }
  if (!text) return null;
  return (
    <p className="notice danger" role="status">
      {text} <Link to="/cai-dat/ket-noi">Thay token</Link>
    </p>
  );
}
