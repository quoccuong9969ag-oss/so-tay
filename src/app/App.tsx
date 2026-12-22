import { HashRouter, Navigate, Route, Routes } from 'react-router';
import { ConnectPage } from '../features/connect/ConnectPage';
import { BudgetsPage } from '../features/settings/BudgetsPage';
import { CategoriesPage } from '../features/settings/CategoriesPage';
import { ConnectionPage } from '../features/settings/ConnectionPage';
import { DataPage } from '../features/settings/DataPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { StoragePage } from '../features/settings/StoragePage';
import type { AppDb } from '../data/db';
import { MoneyPage } from '../features/money/MoneyPage';
import { NoteEditor } from '../features/notes/NoteEditor';
import { NotesPage } from '../features/notes/NotesPage';
import { TrashPage } from '../features/notes/TrashPage';
import { Shell } from './Shell';
import type { Session } from './session';
import { SessionContext } from './sessionContext';
import { UpdateBanner } from './UpdateBanner';

export function App({ db, session }: { db: AppDb; session: Session | null }) {
  return (
    <>
      <UpdateBanner />
      {session ? <Main session={session} /> : <Welcome db={db} />}
    </>
  );
}

function Welcome({ db }: { db: AppDb }) {
  return (
    <main className="welcome">
      <h1>Sổ Tay</h1>
      <p className="muted">
        Ghi chú và thu chi của riêng bạn. Dữ liệu nằm trong repo GitHub private của bạn.
      </p>
      <ConnectPage db={db} />
    </main>
  );
}

function Main({ session }: { session: Session }) {
  return (
    <SessionContext value={session}>
      <HashRouter>
        <Routes>
          <Route element={<Shell />}>
            <Route path="/thu-chi" element={<MoneyPage />} />
            <Route path="/ghi-chu" element={<NotesPage key="active" view="active" />} />
            <Route path="/ghi-chu/luu-tru" element={<NotesPage key="archived" view="archived" />} />
            <Route path="/ghi-chu/thung-rac" element={<TrashPage />} />
            <Route path="/ghi-chu/:id" element={<NoteEditor />} />
            <Route path="/cai-dat" element={<SettingsPage />} />
            <Route path="/cai-dat/danh-muc" element={<CategoriesPage />} />
            <Route path="/cai-dat/ngan-sach" element={<BudgetsPage />} />
            <Route path="/cai-dat/ket-noi" element={<ConnectionPage />} />
            <Route path="/cai-dat/du-lieu" element={<DataPage />} />
            <Route path="/cai-dat/dung-luong" element={<StoragePage />} />
            <Route path="*" element={<Navigate to="/ghi-chu" replace />} />
          </Route>
        </Routes>
      </HashRouter>
    </SessionContext>
  );
}
