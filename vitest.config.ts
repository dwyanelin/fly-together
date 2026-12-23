import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    clearMocks: true,
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json-summary'],
      // Track all core modules under src/ (excluding pure type definitions in src/types.ts,
      // one-off setup scripts in scripts/, and Google Apps Script files in apps-script/).
      include: ['src/**/*.ts'],
      exclude: ['src/types.ts'],
      thresholds: {
        perFile: true,
        statements: 100,
        branches: 100,
        functions: 100,
        lines: 100
      }
    }
  }
});
