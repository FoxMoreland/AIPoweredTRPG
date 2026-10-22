import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['template-tests/**/*.test.ts', 'packages/ai/src/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      exclude: ['**/*.config.ts', '**/src/index.ts', '**/src/cli.ts'],
    },
  },
});
