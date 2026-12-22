import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

// Đặt trước khi Vitest tạo tiến trình con; viết ở đây để chạy được cả trên Windows.
process.env.TZ = 'Asia/Ho_Chi_Minh';

const CSP = [
  "default-src 'self'",
  "connect-src 'self' https://api.github.com",
  "img-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// Chỉ gắn CSP vào bản build: máy chủ dev của Vite cần script nội tuyến.
const csp: Plugin = {
  name: 'so-tay-csp',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
      injectTo: 'head-prepend',
    },
  ],
};

export default defineConfig({
  base: '/so-tay/',
  plugins: [react(), csp],
  test: { include: ['src/**/*.test.{ts,tsx}'] },
});
