import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/** Vite + React. SPA; production rewrite to index.html is in render.yaml. */
export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) }, // splash "v{version}"; public, non-secret
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://localhost:5000', changeOrigin: true } }, // optional; VITE_API_URL used by axios
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        // Keep heavy, rarely-changing libraries in their own cacheable chunks.
        manualChunks: { charts: ['recharts'], motion: ['framer-motion'], vendor: ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query', 'axios', 'i18next', 'react-i18next'] },
      },
    },
  },
  test: {
    environment: 'node',
    setupFiles: ['./vitest.setup.js'],
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } }, // single worker (8 GB laptop)
  },
});
