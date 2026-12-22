import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.ts',
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL: 'http://localhost:4173/so-tay/',
    timezoneId: 'Asia/Ho_Chi_Minh',
    locale: 'vi-VN',
    launchOptions: { executablePath: process.env.PW_CHROMIUM },
  },
  projects: [{ name: 'iphone', use: { ...devices['iPhone 15'], defaultBrowserType: 'chromium' } }],
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173/so-tay/',
    reuseExistingServer: false,
  },
});
