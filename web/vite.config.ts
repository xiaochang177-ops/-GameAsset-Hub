import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 开发模式将 /api 代理到本地后端（默认 3210，见 architecture.md §1.3/§2.2）。
// 后端未就绪时前端走契约 mock（src/api/mock.ts），联调阶段置 VITE_API_BASE 或切 live 模式即可。
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5199,
    proxy: {
      '/api': { target: 'http://127.0.0.1:3210', changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
});
