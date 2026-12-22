import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useSession } from '../../app/sessionContext';
import type { Transaction } from '../../data/types';
import type { Loaded } from '../../sync/cache';

const NONE: Transaction[] = [];

/** Các khoản của một tháng, luôn theo kịp thay đổi; tải về phần đã dọn khỏi máy. */
export function useMonth(month: string) {
  const session = useSession();
  const { cache } = session;
  const rows = useLiveQuery(() => cache.monthRows(month), [cache, month]);
  const [attempt, setAttempt] = useState(0);
  const key = `${month}/${attempt}`;
  const [result, setResult] = useState<{ key: string; loaded: Loaded<unknown> } | null>(null);

  useEffect(() => {
    let closed = false;
    const hide = session.show(`transactions/${month}.json`);
    void cache.openMonth(month).then((loaded) => closed || setResult({ key, loaded }));
    return () => {
      closed = true;
      hide();
    };
  }, [session, cache, month, key]);

  const status: Loaded<unknown> = result?.key === key ? result.loaded : { state: 'loading' };
  return { rows: rows ?? NONE, status, retry: () => setAttempt(attempt + 1) };
}
