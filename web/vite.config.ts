import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Never inline files as data: URIs; the Content-Security-Policy only allows fonts from this origin.
  build: { assetsInlineLimit: 0 },
  server: {
    port: 5180,
    fs: { allow: ['..'] },
    proxy: { '/api': process.env.API_URL ?? 'http://localhost:3000' }
  }
});
