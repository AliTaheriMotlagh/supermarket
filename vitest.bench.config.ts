import { defineConfig } from 'vitest/config';

// Performance budgets: `npm run bench`. Each benchmark runs inside a test and asserts its budget,
// so a regression fails like any other test. Kept out of `npm test` because it takes longer.
export default defineConfig({
  test: {
    benchmark: { include: ['bench/**/*.bench.ts'] },
    environment: 'node',
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
