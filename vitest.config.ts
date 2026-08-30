import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['template-tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      exclude: ['**/*.config.ts', '**/src/index.ts', '**/src/cli.ts'],
    },
  },
});
