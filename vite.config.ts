/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

// base './' so the same build runs on Vercel, inside Electron (app://) and Capacitor (Android WebView)
export default defineConfig({
  base: './',
  plugins: [react()],
  // the version shown in Settings comes from package.json, so it cannot drift from the installer's
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  worker: { format: 'es' },
  build: { target: 'es2020', chunkSizeWarningLimit: 1200 },
  test: {
    // only the test folder: never scan release/, android/ or dist/
    include: ['tests/**/*.test.ts'],
    pool: 'forks',
    testTimeout: 30000,
  },
});
