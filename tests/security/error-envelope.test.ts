import t from 'node:test';
import Fastify from 'fastify';
import a from 'node:assert/strict';
import { installErrorEnvelope, toEnvelope, errorCodeOf } from '../../server/src/core/errors.js';

/** S2 整改项单测：裸 400/415/校验错统一为 {error:{code,message}} envelope。 */
async function app() {
  const f = Fastify({ logger: false });
  installErrorEnvelope(f);
  f.post('/echo', async (req) => req.body as unknown);
  f.get('/boom', async () => { throw Object.assign(new Error('炸了'), { statusCode: 500 }); });
  await f.ready();
  return f;
}

t('errorCodeOf 映射 Fastify 内部码到项目稳定码', () => {
  a.equal(errorCodeOf('FST_ERR_CTP_INVALID_MEDIA_TYPE', 415), 'UNSUPPORTED_MEDIA_TYPE');
  a.equal(errorCodeOf('FST_ERR_CTP_EMPTY_JSON_BODY', 400), 'INVALID_BODY');
  a.equal(errorCodeOf('FST_ERR_VALIDATION', 400), 'VALIDATION_FAILED');
  a.equal(errorCodeOf(undefined, 404), 'NOT_FOUND');
  a.equal(errorCodeOf(undefined, 500), 'INTERNAL_ERROR');
});

t('无解析器的媒体类型 → 415 envelope（非裸错误）', async () => {
  const f = await app();
  const res = await f.inject({ method: 'POST', url: '/echo', payload: '{"a":1}', headers: { 'content-type': 'image/png' } });
  a.equal(res.statusCode, 415);
  a.deepEqual(Object.keys(res.json()), ['error']);
  a.equal(res.json().error.code, 'UNSUPPORTED_MEDIA_TYPE');
  a.ok(typeof res.json().error.message === 'string' && res.json().error.message.length > 0);
  await f.close();
});

t('带 charset 的非法 JSON → 400 INVALID_BODY envelope', async () => {
  const f = await app();
  const res = await f.inject({ method: 'POST', url: '/echo', payload: '{bad', headers: { 'content-type': 'application/json; charset=utf-8' } });
  a.equal(res.statusCode, 400);
  a.equal(res.json().error.code, 'INVALID_BODY');
  await f.close();
});

t('声明 json 但空 body → 400 INVALID_BODY envelope', async () => {
  const f = await app();
  const res = await f.inject({ method: 'POST', url: '/echo', payload: '', headers: { 'content-type': 'application/json' } });
  a.equal(res.statusCode, 400);
  a.equal(res.json().error.code, 'INVALID_BODY');
  await f.close();
});

t('非法 JSON → 400 INVALID_BODY envelope', async () => {
  const f = await app();
  const res = await f.inject({ method: 'POST', url: '/echo', payload: '{not json', headers: { 'content-type': 'application/json' } });
  a.equal(res.statusCode, 400);
  a.equal(res.json().error.code, 'INVALID_BODY');
  await f.close();
});

t('处理器抛错 → envelope 且状态码保留', async () => {
  const f = await app();
  const res = await f.inject({ method: 'GET', url: '/boom' });
  a.equal(res.statusCode, 500);
  a.equal(res.json().error.code, 'INTERNAL_ERROR');
  a.equal(res.json().error.message, '炸了');
  await f.close();
});

t('toEnvelope 对无状态码错误兜底 500', () => {
  a.equal(toEnvelope({ message: 'x' }).error.code, 'INTERNAL_ERROR');
  a.equal(toEnvelope({ statusCode: 409, code: 'X' }).error.code, 'CONFLICT');
});
