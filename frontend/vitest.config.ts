import { defineConfig } from 'vitest/config';

// Pure-logic tests (shared engine, API helpers and handlers, audio theory). No DOM needed.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
  },
});
