import { liveQuery } from 'dexie';
import type { AppDb } from '../data/db';
import { createRepo, type Repo } from '../data/repo';
import { type Connection, loadConnection } from '../features/connect/connection';
import { type Cache, createCache, startPurging } from '../sync/cache';
import { createSyncEngine, type SyncEngine } from '../sync/engine';
import { createGitHubRemote } from '../sync/github';
import { createOldVersions, type OldVersions } from '../sync/oldVersions';
import type { Remote } from '../sync/remote';
import { startScheduler } from '../sync/scheduler';

/** Mọi thứ màn hình cần khi đã kết nối. Sống từ lúc mở app tới lúc đóng. */
export interface Session {
  db: AppDb;
  connection: Connection;
  repo: Repo;
  engine: SyncEngine;
  cache: Cache;
  oldVersions: OldVersions;
  /** Báo một file đang hiện trên màn hình để không bị dọn. Trả về hàm báo đã đóng. */
  show(path: string): () => void;
  visible(): Set<string>;
  stop(): void;
}

export function startSession(
  db: AppDb,
  connection: Connection,
  remote: Remote = createGitHubRemote(connection),
): Session {
  const repo = createRepo(db);
  const engine = createSyncEngine(db, remote);
  const cache = createCache(db, remote);
  const shown = new Map<symbol, string>();
  const visible = () => new Set(shown.values());

  // Thêm danh mục mặc định sau khi đã có dữ liệu cũ, để không đè lên danh mục đã sửa.
  const offSeed = engine.subscribe(({ state }) => {
    if (state !== 'idle') return;
    offSeed();
    void repo.seedCategories();
  });
  const offPurge = startPurging(engine, cache, visible);
  const offSchedule = startScheduler(engine, (cb) => repo.onLocalWrite(cb));

  return {
    db,
    connection,
    repo,
    engine,
    cache,
    oldVersions: createOldVersions(remote),
    visible,
    show(path) {
      const key = Symbol(path);
      shown.set(key, path);
      return () => void shown.delete(key);
    },
    stop() {
      offSchedule();
      offPurge();
      offSeed();
    },
  };
}

/** Gọi `reload` khi kết nối bị đổi hoặc ngắt, kể cả từ một tab khác. */
export function watchConnection(
  db: AppDb,
  current: Connection | null,
  reload: () => void,
): () => void {
  const key = JSON.stringify(current);
  const sub = liveQuery(() => loadConnection(db)).subscribe((next) => {
    if (JSON.stringify(next) === key) return;
    sub.unsubscribe();
    reload();
  });
  return () => sub.unsubscribe();
}
