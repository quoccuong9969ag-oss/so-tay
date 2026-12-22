import { repo } from '../data/repo';
import type { SyncEngine } from './engine';

const AFTER_WRITE_MS = 5_000;
const INTERVAL_MS = 60_000;

/** Gọi đồng bộ vào những lúc cần. Trả về hàm dừng. */
export function startScheduler(
  engine: SyncEngine,
  onLocalWrite: (cb: () => void) => () => void = (cb) => repo.onLocalWrite(cb),
): () => void {
  let afterWrite: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const sync = () => void engine.sync();

  const interval = setInterval(() => {
    if (document.visibilityState === 'visible') sync();
  }, INTERVAL_MS);
  const offWrite = onLocalWrite(() => {
    clearTimeout(afterWrite);
    afterWrite = setTimeout(sync, AFTER_WRITE_MS);
  });
  const offStatus = engine.subscribe(({ retryAt }) => {
    clearTimeout(retry);
    if (retryAt !== undefined) retry = setTimeout(sync, Math.max(0, retryAt - Date.now()));
  });
  window.addEventListener('online', sync);
  document.addEventListener('visibilitychange', sync);
  sync();

  return () => {
    clearInterval(interval);
    clearTimeout(afterWrite);
    clearTimeout(retry);
    offWrite();
    offStatus();
    window.removeEventListener('online', sync);
    document.removeEventListener('visibilitychange', sync);
  };
}
