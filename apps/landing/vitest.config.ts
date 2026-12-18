import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**/*.{ts,tsx}'],
      // src/components/vendor/** is code synced in from the shared MADFAM
      // ecosystem-banner package, not authored here. Tests written against it
      // in this repo would duplicate the upstream suite and break on every
      // sync, so it is measured upstream rather than counted in this denominator.
      // src/vendor/** (the shared @madfam/scene-tier) is the same case: its
      // suite lives in solarpunk-foundry, and src/lib/tier.test.ts proves the
      // copy unedited (SOURCE.json) and tests the landing's tier through it.
      exclude: ['src/test/**', 'src/components/vendor/**', 'src/vendor/**'],
      thresholds: {
        statements: 60,
        branches: 60,
        functions: 60,
        lines: 60,
      },
    },
  },
})
