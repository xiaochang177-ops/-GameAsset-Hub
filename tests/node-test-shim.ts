// vitest 运行器垫片：测试源以 `import t from 'node:test'` 书写（默认导出=test），
// vitest 下经别名把默认导出映射为 vitest 的 test，使同一套文件双运行器通用。
import { test } from 'vitest';
export default test;
export { test, describe, it, beforeEach, afterEach } from 'vitest';
export { beforeAll as before, afterAll as after } from 'vitest';
