import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// base './' so the same build runs on Vercel, inside Electron (app://) and Capacitor (Android WebView)
export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  build: { target: 'es2020', chunkSizeWarningLimit: 1200 },
});
