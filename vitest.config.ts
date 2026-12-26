import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: {
      // 测试源以 node:test 书写；vitest 下重定向到垫片
      'node:test': fileURLToPath(new URL('./tests/node-test-shim.ts', import.meta.url)),
    },
  },
  test: { include: ['tests/**/*.test.ts'] },
});
