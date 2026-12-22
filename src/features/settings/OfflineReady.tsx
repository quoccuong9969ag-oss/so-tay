import { useEffect, useState } from 'react';

type State = 'waiting' | 'ready' | 'unsupported';

const TEXT: Record<State, string> = {
  waiting: 'Đang lưu app vào máy. Hãy giữ app mở và có mạng thêm một lát.',
  ready: 'App đã lưu vào máy, mở được cả khi mất mạng.',
  unsupported: 'Trình duyệt này không mở được app khi mất mạng.',
};

/** Cho biết giao diện app đã nằm sẵn trên máy chưa. */
export function OfflineReady() {
  const worker = (navigator as Partial<Navigator>).serviceWorker;
  const [state, setState] = useState<State>(worker ? 'waiting' : 'unsupported');

  useEffect(() => {
    let closed = false;
    // Service worker chỉ chạy sau khi đã tải đủ mọi file của giao diện.
    void worker?.ready.then(() => closed || setState('ready'));
    return () => {
      closed = true;
    };
  }, [worker]);

  return (
    <section className="card stack">
      <h2>Dùng khi mất mạng</h2>
      <p role="status">{TEXT[state]}</p>
    </section>
  );
}
