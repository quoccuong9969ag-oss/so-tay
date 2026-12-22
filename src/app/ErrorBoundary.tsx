import { Component, type ReactNode } from 'react';

/** Màn hình bị lỗi thì hiện lời báo và nút mở lại, thay vì trang trắng. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="welcome stack">
        <h1>App gặp lỗi</h1>
        <p>Dữ liệu đã lưu trên máy vẫn còn.</p>
        <button type="button" className="primary" onClick={() => location.reload()}>
          Mở lại
        </button>
      </main>
    );
  }
}
