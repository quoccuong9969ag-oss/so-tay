import { Link } from 'react-router';
import { useSession } from '../../app/sessionContext';
import { ConnectPage } from '../connect/ConnectPage';

export function ConnectionPage() {
  const { db, connection } = useSession();
  return (
    <div className="stack">
      <Link to="/cai-dat">‹ Cài đặt</Link>
      <h1>Kết nối GitHub</h1>
      <p className="muted">Thay token mà giữ nguyên repo thì dữ liệu trên máy không đổi.</p>
      <ConnectPage db={db} initial={connection} />
    </div>
  );
}
