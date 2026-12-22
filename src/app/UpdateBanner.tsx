import { useRegisterSW } from 'virtual:pwa-register/react';

/** Báo có bản app mới. Không tự tải lại, để không cắt ngang lúc đang viết. */
export function UpdateBanner() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      // App cài trên iPhone có thể mở nhiều ngày liền, nên phải tự hỏi bản mới khi hiện lại.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') registration?.update().catch(() => {});
      });
    },
  });
  if (!needRefresh) return null;
  return (
    <div className="notice row" role="status">
      <span className="grow">Có bản mới</span>
      <button type="button" onClick={() => void updateServiceWorker()}>
        Tải lại
      </button>
    </div>
  );
}
