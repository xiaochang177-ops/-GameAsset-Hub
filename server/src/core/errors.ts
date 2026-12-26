import type { FastifyInstance } from 'fastify';

/** 统一错误 envelope：{error:{code,message}}（架构 §5 错误契约）。S2 整改项。 */
export interface ErrorBody { error: { code: string; message: string } }

const CODE_BY_STATUS: Record<number, string> = {
  400: 'BAD_REQUEST', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED', 409: 'CONFLICT', 413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE', 422: 'VALIDATION_FAILED', 429: 'RATE_LIMITED',
};

/** Fastify 内部码 → 项目稳定码；未知则按状态码兜底。 */
export function errorCodeOf(code: string | undefined, status: number): string {
  switch (code) {
    case 'FST_ERR_CTP_INVALID_MEDIA_TYPE': return 'UNSUPPORTED_MEDIA_TYPE';
    case 'FST_ERR_CTP_EMPTY_JSON_BODY':
    case 'FST_ERR_CTP_INVALID_JSON_BODY':
    case 'FST_ERR_CTP_INVALID_CHUNKED_ENCODING': return 'INVALID_BODY';
    case 'FST_ERR_CTP_AS_STRING': return 'INVALID_BODY';
    case 'FST_ERR_VALIDATION': return 'VALIDATION_FAILED';
    case 'FST_ERR_BODY_LIMIT': return 'PAYLOAD_TOO_LARGE';
    default: return CODE_BY_STATUS[status] ?? 'INTERNAL_ERROR';
  }
}

export function toEnvelope(err: { code?: string; statusCode?: number; message?: string }): ErrorBody {
  const status = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
  return { error: { code: errorCodeOf(err.code, status), message: err.message || '请求处理失败' } };
}

/** 安装全局错误处理器：把裸 400/415/校验错统一为项目 envelope，5xx 仅记栈不泄漏细节。 */
type Shaped = { code?: string; statusCode?: number; message?: string };

export function installErrorEnvelope(app: FastifyInstance, onError?: (body: ErrorBody, status: number) => void): void {
  app.setErrorHandler((err: unknown, _req, reply) => {
    const e = (err ?? {}) as Shaped;
    const status = e.statusCode && e.statusCode >= 400 ? Math.min(e.statusCode, 599) : 500;
    const body = toEnvelope(e);
    if (status >= 500 && onError) onError(body, status);
    return reply.code(status).type('application/json; charset=utf-8').send(body);
  });
}
