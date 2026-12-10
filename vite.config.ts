import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import pkg from './package.json';

export default defineConfig({
  plugins: [react()],
  base: './',
  // The detail page must show a version even when the renderer runs in a plain
  // browser (no Electron bridge), so bake package.json's version in at build.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: { outDir: 'dist' },
  server: { port: 5173, strictPort: true },
});
