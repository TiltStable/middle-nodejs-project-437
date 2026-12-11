import { defineConfig } from 'vitest/config';

// PGlite compiles its WASM Postgres on first start, which can exceed the
// default 10s hook timeout on a cold CI runner
export default defineConfig({
  test: {
    hookTimeout: 30000,
  },
});
