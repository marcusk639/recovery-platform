import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@mobile': path.resolve(__dirname, '../mobile/src') } },
  // regroup/mobile/tsconfig.json extends @react-native/typescript-config, which
  // only regroup/mobile's own install provides, and CI installs the portal alone.
  // A string tsconfigRaw stops Vite looking up a tsconfig per file, so mobile code
  // compiles with the portal's options (the bundle also uses the automatic JSX runtime).
  esbuild: {
    tsconfigRaw: JSON.stringify({ compilerOptions: { jsx: 'react-jsx', target: 'ES2022' } }),
  },
  test: { globals: true, environment: 'jsdom', include: ['tests/**/*.test.{ts,tsx}'] },
});
