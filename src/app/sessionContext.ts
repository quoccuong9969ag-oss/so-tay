import { useLiveQuery } from 'dexie-react-hooks';
import { createContext, useContext, useSyncExternalStore } from 'react';
import { unsentCount } from '../features/connect/connection';
import type { SyncStatus } from '../sync/engine';
import type { Session } from './session';

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('Thiếu SessionContext');
  return session;
}

/** Trạng thái đồng bộ, với số thay đổi chờ gửi luôn đúng ở thời điểm hiện tại. */
export function useSyncStatus(): SyncStatus {
  const { db, engine } = useSession();
  const status = useSyncExternalStore(engine.subscribe, engine.getStatus);
  const pending = useLiveQuery(() => unsentCount(db), [db]);
  return { ...status, pending: pending ?? status.pending };
}
