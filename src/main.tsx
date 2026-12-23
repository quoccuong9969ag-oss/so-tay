import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { ErrorBoundary } from './app/ErrorBoundary';
import { startSession, watchConnection } from './app/session';
import { applyTheme, loadTheme } from './app/theme';
import './app/theme.css';
import { db } from './data/db';
import { applyReset, loadConnection } from './features/connect/connection';
import { clearQuickText } from './features/notes/quickText';

const root = document.getElementById('root');
if (!root) throw new Error('Thiếu phần tử #root trong index.html');

async function start(container: HTMLElement): Promise<void> {
  if (await applyReset(db)) clearQuickText();
  const connection = await loadConnection(db);
  watchConnection(db, connection, () => location.reload());
  const session = connection && startSession(db, connection);
  createRoot(container).render(
    <StrictMode>
      <ErrorBoundary>
        <App db={db} session={session} />
      </ErrorBoundary>
    </StrictMode>,
  );
}

applyTheme(loadTheme());
start(root).catch(() => {
  root.textContent =
    'Không mở được kho dữ liệu trên máy. Hãy thử đóng hẳn app rồi mở lại, hoặc tắt chế độ duyệt web riêng tư.';
});
