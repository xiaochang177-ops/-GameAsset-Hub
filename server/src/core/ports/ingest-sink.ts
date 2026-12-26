// Port：IngestSink —— 采集管线「下载落盘对接后端入库」的交接面（downloads/library 模块实现）。

import type { CandidateAnalysis } from '../types.ts';

export interface IngestContext { taskId: string; signal?: AbortSignal }

export interface IngestSink {
  /** 一批候选分析结果交给下游（下载→解包→分类→入库状态机由下游推进） */
  ingest(batch: CandidateAnalysis[], ctx: IngestContext): Promise<void>;
}

/** 默认 sink：仅登记（v1 联调前 / library 未就绪时的降级出口，R5） */
export const LoggingIngestSink: IngestSink = {
  async ingest(batch, ctx) {
    // 由调用方注入 logger 时替换；此处保持零依赖 no-op + 计数语义
    void batch.length; void ctx.taskId;
  },
};
