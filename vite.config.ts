import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // 相对路径加载资源：部署到任意子路径、或直接双击 dist/index.html 都能跑；
  // 构建命令不必再手打 --base=./（忘了打就会产出绝对路径资源，线上白屏）。
  base: './',
  plugins: [react(), tailwindcss()],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
