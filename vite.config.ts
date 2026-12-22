import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';
import pkg from './package.json' with { type: 'json' };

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
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    csp,
    VitePWA({
      registerType: 'prompt',
      // Lưu sẵn toàn bộ giao diện. Không có quy tắc nào cho api.github.com, nên dữ liệu
      // không bao giờ nằm trong bộ nhớ đệm này.
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png}'], cleanupOutdatedCaches: true },
      manifest: {
        name: 'Sổ Tay',
        short_name: 'Sổ Tay',
        description: 'Ghi chú và sổ thu chi cá nhân',
        lang: 'vi',
        display: 'standalone',
        start_url: '/so-tay/',
        scope: '/so-tay/',
        background_color: '#fafaf9',
        theme_color: '#0f766e',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  test: { include: ['src/**/*.test.{ts,tsx}'] },
});
