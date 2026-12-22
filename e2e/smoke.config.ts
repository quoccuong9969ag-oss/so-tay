import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['e2e/smoke.ts'], testTimeout: 120_000, bail: 1 },
});
