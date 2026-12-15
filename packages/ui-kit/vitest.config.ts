import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./vitest.setup.ts'],
    // Same as the apps' preset: above the 5 s that findBy* / waitFor may take (vitest.setup.ts),
    // so a wait that fails reports its own message instead of the test timing out first.
    testTimeout: 20_000,
  },
})
