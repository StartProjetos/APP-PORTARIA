import { defineConfig } from 'vite';
import path from 'node:path';

// FAKE_BACKEND=1 troca o Firebase por um banco em memória (usado só nos testes locais).
export default defineConfig({
  base: './',
  resolve: process.env.FAKE_BACKEND
    ? { alias: [{ find: './firebase.js', replacement: path.resolve('test/fake-firebase.js') }] }
    : {},
  build: { chunkSizeWarningLimit: 1500 },
});
