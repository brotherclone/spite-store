import { defineConfig } from 'vitest/config';

// The creator end to end, in a real browser against the dev server: part of `pnpm test:browser`.
// Needs the River's stems in .stems/. Kept out of `pnpm test`.
export default defineConfig({
  root: import.meta.dirname,
  test: {
    include: ['test-browser/**/*.test.ts'],
    testTimeout: 120_000,
    hookTimeout: 60_000,
  },
});
