// QA only: builds the web app wired to the local Firebase emulators.
//   QA_OUT=/tmp/qa-new npx vite build --config scripts/qa/vite.emulator.config.mjs
// Used by scripts/testPedidosParity.mjs. Never publish this output.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');

export default defineConfig({
  root,
  base: '/',
  plugins: [react()],
  resolve: {
    alias: [
      { find: '@app-entry', replacement: resolve(root, 'src/App.jsx') },
      { find: /^(\.{1,2}\/)+firebase(\.js)?$/, replacement: resolve(root, 'scripts/qa/firebaseEmulator.js') },
    ],
  },
  build: {
    outDir: process.env.QA_OUT || resolve(root, 'tmp/qa-emulator-dist'),
    emptyOutDir: true,
  },
});
