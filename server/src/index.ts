import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import { openDatabase } from '../adapters/sqlite/db.js';
import { EventBus } from './core/events.js';
import { Logger } from './core/log.js';
import { FsLibraryStore } from './modules/library/store.js';
import { IngestPipeline } from './modules/library/ingest.js';
import { CapacityGovernor } from './modules/library/lru.js';
import { CollectorService } from './modules/collector/service.js';
import { SearchService } from './modules/search/service.js';
import { LicenseService } from './modules/license/service.js';
import { ProjectService, CollectionService } from './modules/projects/service.js';
import { ExportService } from './modules/export/service.js';
import { SettingsService } from './modules/settings/service.js';
import { BackupService } from './modules/backup/service.js';
import { DownloadsService } from './modules/downloads/service.js';
import { CollectorRunner } from './modules/collector/runner.js';
import { registerRoutes } from './routes/register.js';
import { safeJoin } from './core/safe-path.js';
import { installErrorEnvelope } from './core/errors.js';

const DATA = process.env.HUB_DATA_DIR ?? path.join(process.cwd(), 'data');
fs.mkdirSync(DATA, { recursive: true });
// 仓库根（本文件可能位于 server/dist/server/src 或 server/src，向上找含 web/ 的目录）
const ROOT = (() => { let d = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')); for (let i = 0; i < 6; i++) { if (fs.existsSync(path.join(d, 'web'))) return d; d = path.dirname(d); } return process.cwd(); })();

const log = new Logger(path.join(DATA, 'logs'));
const db = openDatabase(path.join(DATA, 'hub.db'));
const bus = new EventBus();
bus.on(e => log.info('event', { kind: e.kind, ...e.payload }));

const settings = new SettingsService(db, bus);
const libraryRoot = (settings.get<string>('libraryRoot') || path.join(DATA, 'library'));
const store = new FsLibraryStore(libraryRoot);
const ingest = new IngestPipeline(db, store, bus);

// D4：事件总线 → events 表落库（管线/下载/入库各阶段主题见 migrations/003 CHECK）
bus.on(e => {
  try { db.prepare('INSERT INTO events (kind, payload) VALUES (?,?)').run(e.kind, JSON.stringify(e.payload ?? {})); }
  catch { /* CHECK 外主题不阻断主流程 */ }
});

const downloads = new DownloadsService(path.join(DATA, 'cache', 'downloads'), bus, settings.get<number>('concurrency'));
const runner = new CollectorRunner({ db, bus, downloads, ingest, cacheDir: path.join(DATA, 'cache', 'downloads') });

const app = Fastify({ logger: false });
installErrorEnvelope(app, (body, status) => log.warn('请求错误', { status, code: body.error.code, message: body.error.message }));
await app.register(registerRoutes, {
  prefix: '/api/v1',
  db, store,
  collector: new CollectorService(db, bus),
  search: new SearchService(db),
  license: new LicenseService(db, path.join(libraryRoot, '_licenses'), bus),
  projects: new ProjectService(db),
  collections: new CollectionService(db),
  exporter: new ExportService(db, store, bus),
  settings,
  backup: new BackupService(db, path.join(DATA, 'hub.db'), path.join(DATA, 'backups')),
  ingest,
  downloads,
  runner,
});
app.get('/api/v1/files/:name', async (req, reply) => {
  const name = (req.params as { name: string }).name;
  let p: string;
  try { p = safeJoin(libraryRoot, name.slice(0, 2), name); }
  catch { return reply.code(404).send({ error: { code: 'NOT_FOUND', message: '路径穿越被拒' } }); }
  if (!fs.existsSync(p)) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: '文件不存在' } });
  return reply.type(guessMime(name)).send(fs.createReadStream(p));
});

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', glb: 'model/gltf-binary', json: 'application/json', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', map: 'application/json', html: 'text/html; charset=utf-8', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', txt: 'text/plain; charset=utf-8' };
function guessMime(name: string): string { return MIME[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream'; }

// 前端同源托管：web/dist 存在则静态服务 + SPA 回退（架构 §2 单进程同源）
const WEB_DIST = settings.get<string>('webDist') || path.join(ROOT, 'web', 'dist');
if (fs.existsSync(WEB_DIST)) {
  app.setNotFoundHandler((req, reply) => {
    if (req.raw.url?.startsWith('/api/')) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: '接口不存在' } });
    const rel = (req.raw.url ?? '/').split('?')[0];
    const file = path.join(WEB_DIST, rel);
    if (rel !== '/' && fs.existsSync(file) && fs.statSync(file).isFile()) return reply.type(guessMime(rel)).send(fs.createReadStream(file));
    return reply.type('text/html; charset=utf-8').send(fs.createReadStream(path.join(WEB_DIST, 'index.html')));
  });
  log.info('前端静态托管已启用', { dir: WEB_DIST });
} else {
  log.warn('未发现 web/dist，仅提供 API（先运行 pnpm --filter @gameasset-hub/web build）');
}

const recovered = new CollectorService(db, bus).crashRecover();
if (recovered) log.warn('崩溃恢复', { tasks: recovered });

const port = settings.get<number>('port');
const lan = settings.get<boolean>('lanEnabled');
const host = lan ? '0.0.0.0' : '127.0.0.1';
await app.listen({ host, port });
log.info('服务启动', { port, host, lan });
console.log(`GameAsset Hub 就绪 → http://${lan ? '<本机IP>' : '127.0.0.1'}:${port}${lan ? '（局域网可访问）' : ''}`);
