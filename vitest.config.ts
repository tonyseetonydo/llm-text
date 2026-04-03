import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/**/*.test.ts', 'scripts/**/*.test.ts'],
    setupFiles: [],
    testTimeout: 30000,
  },
  resolve: {
    alias: {
      '@': '/Users/tonyhuang/sandbox/llm_txt',
    },
  },
})
