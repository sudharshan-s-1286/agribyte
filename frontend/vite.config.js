import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/** Vite + React. SPA; production rewrite to index.html is in render.yaml. */
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://localhost:5000', changeOrigin: true } }, // optional; VITE_API_URL used by axios
  },
  build: { outDir: 'dist', sourcemap: false },
  test: {
    environment: 'node',
    setupFiles: ['./vitest.setup.js'],
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } }, // single worker (8 GB laptop)
  },
});
