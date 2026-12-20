import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/sana-seed-map/',
  plugins: [react()],
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    exclude: ['seedmaps-engine-wasm'],
  },
  build: {
    target: 'esnext',
  },
});
