import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'index.html'),
        reactflow: resolve(__dirname, 'reactflow.html'),
        canvas: resolve(__dirname, 'canvas.html'),
      },
    },
  },
});
