import { useEffect, useState } from 'react';
import { useSession } from '../../app/sessionContext';
import type { Attachment } from '../../data/types';
import type { Loaded } from '../../sync/cache';

/** Nội dung và địa chỉ tạm của một ảnh. `wanted` = false thì chưa tải. */
export function useAttachment({ sha, name, type }: Attachment, wanted = true) {
  const { cache } = useSession();
  const [loaded, setLoaded] = useState<Loaded<File>>({ state: 'loading' });
  const [url, setUrl] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!wanted) return;
    let closed = false;
    let made: string | undefined;
    void cache.openAttachment(sha).then((result) => {
      if (closed) return;
      if (result.state !== 'ready') return setLoaded(result);
      const file = new File([result.value], name, { type });
      made = URL.createObjectURL(file);
      setUrl(made);
      setLoaded({ state: 'ready', value: file });
    });
    return () => {
      closed = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [cache, sha, name, type, wanted, attempt]);

  return {
    loaded,
    url,
    retry: () => {
      setLoaded({ state: 'loading' });
      setAttempt(attempt + 1);
    },
  };
}
