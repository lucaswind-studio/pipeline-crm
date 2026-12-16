import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from './db/connection.ts';
import type { Repositories } from './repos/types.ts';
import { settingsPatchSchema } from '../shared/validation.ts';
import type { AppStatus } from '../shared/types.ts';
import { runDailyBackup, listBackups } from './services/backup.ts';
import { exportAll, importAll } from './services/jsonBackup.ts';
import { loadDemoData } from './services/seed.ts';
import { localDateOf } from '../shared/time.ts';
import { createContactService } from './services/contacts.ts';
import { createComplianceService } from './services/compliance.ts';
import { createCallingService } from './services/calling.ts';
import { createTaskService } from './services/tasks.ts';
import { createCalendarService } from './services/calendar.ts';
import { createDealService } from './services/deals.ts';
import { createDashboardService } from './services/dashboard.ts';
import { registerContactRoutes } from './routes/contacts.ts';
import { commitImport, previewImport, type ImportRequest } from './services/importer.ts';
import { templateCsv } from '../shared/csvImport.ts';

export interface AppDeps {
  db: Db;
  repos: Repositories;
  dbPath: string;
  backupDir: string;
  /** Built front end to serve; omitted in dev (Vite serves it) and tests. */
  staticDir?: string;
  clock?: () => Date;
  /** Code version (git commit) of this server, so the launcher can spot an outdated one. */
  build?: string | null;
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const { db, repos, backupDir } = deps;
  const clock = deps.clock ?? (() => new Date());
  // 50 MB covers a JSON backup of many thousands of contacts.
  const app = Fastify({ logger: false, bodyLimit: 50 * 1024 * 1024 });

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    const status = err.statusCode && err.statusCode >= 400 ? err.statusCode : 400;
    void reply.status(status).send({ error: err.message });
  });

  app.get('/api/health', () => ({ ok: true, app: 'pipeline', build: deps.build ?? null }));

  app.get('/api/status', (): AppStatus => ({
    lastBackupAt: repos.meta.get('lastBackupAt'),
    lastCalendarExportAt: repos.meta.get('lastCalendarExportAt'),
    demoLoaded: repos.contacts.hasDemo(),
    contactCount: repos.contacts.count(),
    dbPath: deps.dbPath,
  }));

  app.get('/api/settings', () => repos.settings.get());
  app.put('/api/settings', (req) => {
    const parsed = settingsPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      throw Object.assign(
        new Error(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')),
        {
          statusCode: 400,
        },
      );
    }
    return repos.settings.update(parsed.data);
  });

  app.post('/api/backup/run', async () => {
    const r = await runDailyBackup(db, repos, backupDir, clock(), { force: true });
    return { file: path.basename(r.file), backups: listBackups(backupDir) };
  });
  app.get('/api/backup/list', () => ({ backups: listBackups(backupDir) }));

  app.get('/api/export', (_req, reply) => {
    const now = clock();
    const date = localDateOf(now, repos.settings.get().timezone);
    void reply.header('Content-Disposition', `attachment; filename="pipeline-export-${date}.json"`);
    return exportAll(repos, now);
  });

  app.post('/api/import', async (req) => {
    // Safety copy of the current database before it is replaced.
    await runDailyBackup(db, repos, backupDir, clock(), { force: true });
    return importAll(repos, req.body);
  });

  registerContactRoutes(
    app,
    repos,
    createContactService(repos, clock),
    createComplianceService(repos, clock),
  );

  const calling = createCallingService(repos, clock);
  app.get('/api/queue', (req) =>
    calling.queue((req.query as { mode?: string }).mode === 'sphere' ? 'sphere' : 'main'),
  );
  app.post('/api/contacts/:id/outcome', (req) =>
    calling.logOutcome((req.params as { id: string }).id, req.body),
  );
  app.get('/api/skip', () => calling.skip());
  app.post('/api/skip', (req, reply) => {
    void reply.status(201);
    return calling.logSkip(req.body);
  });

  const tasks = createTaskService(repos, clock);
  type IdParams = { id: string };
  app.get('/api/tasks', () => tasks.list());
  app.post('/api/tasks', (req, reply) => {
    void reply.status(201);
    return tasks.create(req.body);
  });
  app.patch('/api/tasks/:id', (req) => tasks.update((req.params as IdParams).id, req.body));
  app.post('/api/tasks/:id/complete', (req) => tasks.complete((req.params as IdParams).id));
  app.post('/api/tasks/:id/reopen', (req) => tasks.reopen((req.params as IdParams).id));
  app.delete('/api/tasks/:id', (req, reply) => {
    tasks.remove((req.params as IdParams).id);
    void reply.status(204);
    return null;
  });

  const deals = createDealService(repos, clock);
  app.get('/api/deals', () => deals.list());
  app.post('/api/deals', (req, reply) => {
    void reply.status(201);
    return deals.create(req.body);
  });
  app.patch('/api/deals/:id', (req) => deals.update((req.params as IdParams).id, req.body));

  const dashboard = createDashboardService(repos, clock);
  app.get('/api/dashboard', () => dashboard.get());

  const calendar = createCalendarService(repos, clock);
  const daysParam = (q: unknown) => {
    const n = Number((q as { days?: string }).days);
    return Number.isFinite(n) && n >= 1 && n <= 366 ? Math.floor(n) : undefined;
  };
  app.get('/api/calendar/status', () => calendar.status());
  app.get('/api/calendar/preview', (req) => calendar.preview(daysParam(req.query)));
  app.get('/api/calendar.ics', (req, reply) => {
    const { ics } = calendar.exportIcs(daysParam(req.query));
    void reply
      .header('Content-Type', 'text/calendar; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="pipeline.ics"')
      .header('Cache-Control', 'no-store');
    return ics;
  });

  app.post('/api/intake/preview', (req) =>
    previewImport(repos, req.body as ImportRequest, clock()),
  );
  app.post('/api/intake/commit', (req) => commitImport(repos, req.body as ImportRequest, clock()));
  app.get('/api/intake/template.csv', (_req, reply) => {
    void reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="pipeline-batch-template.csv"');
    return templateCsv();
  });

  app.post('/api/demo/load', () => loadDemoData(repos, clock()));
  app.delete('/api/demo', () => ({ removed: repos.contacts.deleteDemo() }));

  if (deps.staticDir && fs.existsSync(deps.staticDir)) {
    void app.register(fastifyStatic, { root: deps.staticDir });
    // SPA fallback: unknown non-API GETs return index.html so client routes work on reload.
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/')) return reply.sendFile('index.html');
      return reply.status(404).send({ error: 'Not found' });
    });
  }

  return app;
}
