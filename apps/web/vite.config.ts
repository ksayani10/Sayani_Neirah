import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  // @qi/shared is a CommonJS workspace package; pre-bundle it so named imports work in dev.
  optimizeDeps: { include: ['@qi/shared'] },
  build: { commonjsOptions: { include: [/packages[\/]shared/, /node_modules/] } },
  server: { port: 3000, strictPort: true },
  preview: { port: 3000, strictPort: true },
});
