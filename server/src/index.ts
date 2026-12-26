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
import { registerRoutes } from './routes/register.js';

const DATA = process.env.HUB_DATA_DIR ?? path.join(process.cwd(), 'data');
fs.mkdirSync(DATA, { recursive: true });

const log = new Logger(path.join(DATA, 'logs'));
const db = openDatabase(path.join(DATA, 'hub.db'));
const bus = new EventBus();
bus.on(e => log.info('event', { kind: e.kind, ...e.payload }));

const settings = new SettingsService(db, bus);
const libraryRoot = (settings.get<string>('libraryRoot') || path.join(DATA, 'library'));
const store = new FsLibraryStore(libraryRoot);
const ingest = new IngestPipeline(db, store, bus);

const app = Fastify({ logger: false });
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
});
app.get('/api/v1/files/:name', async (req, reply) => {
  const name = (req.params as { name: string }).name;
  const p = path.join(libraryRoot, name.slice(0, 2), name);
  if (!fs.existsSync(p)) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: '文件不存在' } });
  return reply.type(guessMime(name)).send(fs.createReadStream(p));
});

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', glb: 'model/gltf-binary', json: 'application/json' };
function guessMime(name: string): string { return MIME[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream'; }

const recovered = new CollectorService(db, bus).crashRecover();
if (recovered) log.warn('崩溃恢复', { tasks: recovered });

const port = settings.get<number>('port');
await app.listen({ host: '127.0.0.1', port });
log.info('服务启动', { port });
