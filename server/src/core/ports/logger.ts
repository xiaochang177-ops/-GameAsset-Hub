// Port：Logger —— 结构化 JSON 行日志（data/logs/app.log 按日轮转，architecture §2.1）。

export interface Logger {
  info(scope: string, msg: string, meta?: Record<string, unknown>): void;
  warn(scope: string, msg: string, meta?: Record<string, unknown>): void;
  error(scope: string, msg: string, meta?: Record<string, unknown>): void;
}

/** 测试/降级用内存 sink */
export function memoryLogger(): Logger & { lines: Array<{ level: string; scope: string; msg: string }> } {
  const lines: Array<{ level: string; scope: string; msg: string }> = [];
  return {
    lines,
    info: (scope, msg) => { lines.push({ level: 'info', scope, msg }); },
    warn: (scope, msg) => { lines.push({ level: 'warn', scope, msg }); },
    error: (scope, msg) => { lines.push({ level: 'error', scope, msg }); },
  };
}
