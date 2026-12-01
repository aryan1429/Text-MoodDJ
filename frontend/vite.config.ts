import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { apiDevPlugin } from './dev/apiDevPlugin';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), apiDevPlugin()],
  css: {
    postcss: './postcss.config.js',
  },
  server: {
    port: 5173,
    host: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
