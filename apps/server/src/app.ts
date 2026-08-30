import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { loadWorldPackage } from '@aipowered-trpg/content';
import {
  createDatabase,
  getMigrationCount,
  importWorldPackage,
  ensureSessionCheckpointBaselines,
  recoverInterruptedTimelineWork,
  recoverInterruptedAttempts,
  upgradeCompatibleSessions,
  type AppDatabase,
} from '@aipowered-trpg/database';
import {
  APP_VERSION,
  ArchiveMaintenanceResponseSchema,
  ApiProblemSchema,
  HealthResponseSchema,
  MODEL_TASK_ROLES,
  type ApiProblem,
  type HealthResponse,
} from '@aipowered-trpg/domain';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

import type { ServerConfig } from './config.js';
import { AuthorAccessService } from './author-access.js';
import { registerModelProfileRoutes } from './model-profile-routes.js';
import { handleMvpRouteError, registerMvpRoutes } from './mvp-routes.js';
import { ModelProfileStore } from './model-profile-store.js';
import { ModelProviderRegistry } from './model-provider-registry.js';
import { registerApiRoutes } from './routes.js';
import { TurnOrchestrator } from './turn-orchestrator.js';
import { StoryArchiveService } from './story-archive.js';
import { NpcArchiveService } from './npc-archive.js';
import { LocationArchiveService } from './location-archive.js';

export interface BuildAppOptions {
  config: ServerConfig;
  migrationsFolder?: string;
  worldPath?: string;
}

export interface BuiltApp {
  app: FastifyInstance;
  database: AppDatabase;
  modelProfiles: ModelProfileStore;
  modelProviders: ModelProviderRegistry;
  storyArchive: StoryArchiveService;
  npcArchive: NpcArchiveService;
  locationArchive: LocationArchiveService;
}

export async function buildApp(options: BuildAppOptions): Promise<BuiltApp> {
  const { config } = options;
  const migrationsFolder =
    options.migrationsFolder ??
    fileURLToPath(new URL('../../../packages/database/drizzle-template', import.meta.url));
  const database = createDatabase({ filename: config.databasePath, migrationsFolder });
  const worldPath = options.worldPath ?? config.worldPath;
  const world = await loadWorldPackage(worldPath);
  const importedWorld = importWorldPackage(database, world);
  upgradeCompatibleSessions(database, importedWorld.revisionId);
  ensureSessionCheckpointBaselines(database);
  recoverInterruptedTimelineWork(database);
  recoverInterruptedAttempts(database);
  const logger =
    config.mode === 'test'
      ? false
      : {
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.x-api-key',
              'req.headers.cookie',
              'req.body.password',
              'req.body.confirmation',
              'req.body.roles.*.apiKey',
              'apiKey',
              '*.apiKey',
              '*.salt',
              '*.hash',
            ],
            censor: '[REDACTED]',
          },
        };
  const app = Fastify({ logger, bodyLimit: 1024 * 1024 });
  const authorAccess = new AuthorAccessService(config.authorAccessFile);
  const modelProfiles = new ModelProfileStore({
    filename: config.modelProfilesFile,
    keyFilename: config.modelProfilesKeyFile,
  });
  const modelProviders = new ModelProviderRegistry(modelProfiles, config.ai);
  const storyArchive = new StoryArchiveService(
    database,
    config.storyArchiveRoot ?? path.join(path.dirname(config.databasePath), 'story-archives'),
  );
  const npcArchive = new NpcArchiveService(
    database,
    config.npcArchiveRoot ?? path.join(path.dirname(config.databasePath), 'npc-archives'),
  );
  const locationArchive = new LocationArchiveService(
    database,
    config.locationArchiveRoot ?? path.join(path.dirname(config.databasePath), 'location-archives'),
  );
  const turnOrchestrator = new TurnOrchestrator(
    database,
    modelProviders,
    storyArchive,
    npcArchive,
    locationArchive,
  );
  await storyArchive.reconcilePending();
  await npcArchive.reconcilePending();
  await locationArchive.reconcilePending();

  if (config.alternateDataRootDetected)
    app.log.warn('检测到仓库根目录的备用 .data；服务继续使用 apps/server/.data，未移动任何数据。');

  app.addHook('onClose', () => {
    database.close();
  });

  app.addHook('onRequest', (request, reply, done) => {
    const origin = request.headers.origin;
    const fetchSite = request.headers['sec-fetch-site'];
    if (
      (origin !== undefined && !isAllowedOrigin(origin, config.allowedOrigins)) ||
      (origin === undefined && fetchSite === 'cross-site')
    ) {
      const problem = makeProblem(
        403,
        'origin_not_allowed',
        '仅允许已配置的本机页面访问此服务。',
        request.url,
      );
      void reply.status(403).type('application/problem+json').send(problem);
      return;
    }
    done();
  });

  app.addHook('onSend', (_request, reply, payload, done) => {
    reply
      .header('x-content-type-options', 'nosniff')
      .header('x-frame-options', 'DENY')
      .header('referrer-policy', 'no-referrer')
      .header('permissions-policy', 'camera=(), microphone=(), geolocation=()')
      .header('content-security-policy', "frame-ancestors 'none'; base-uri 'none'");
    done(null, payload);
  });

  await app.register(cors, {
    origin(origin, callback) {
      if (!origin || isAllowedOrigin(origin, config.allowedOrigins)) {
        callback(null, true);
        return;
      }
      callback(new Error('origin_not_allowed'), false);
    },
  });
  await app.register(cookie);

  app.get('/api/v1/health', async (): Promise<HealthResponse> => {
    const activeProfile = await modelProfiles.activeProfile();
    const narrative = activeProfile?.roles.narrative;
    return HealthResponseSchema.parse({
      status: 'ok',
      version: APP_VERSION,
      database: {
        status: 'ready',
        migrationCount: getMigrationCount(database),
      },
      storage: {
        status: config.alternateDataRootDetected ? 'multiple_roots_detected' : 'ready',
        canonicalRoot: 'apps/server/.data',
        alternateDataRootDetected: config.alternateDataRootDetected,
      },
      archives: archiveHealth(database),
      ai: {
        status: activeProfile || config.ai ? 'configured' : 'unconfigured',
        endpoint: narrative?.baseUrl ?? config.ai?.baseUrl ?? null,
        model: narrative?.model ?? config.ai?.model ?? null,
        source: activeProfile ? 'profile' : config.ai ? 'environment' : 'none',
        activeProfileName: activeProfile?.name ?? null,
        configuredRoleCount: activeProfile?.configuredRoleCount ?? (config.ai ? 1 : 0),
        totalRoleCount: MODEL_TASK_ROLES.length,
      },
      world: {
        id: world.manifest.id,
        title: world.manifest.title,
        presentation: world.manifest.presentation,
      },
    });
  });

  app.post('/api/v1/maintenance/archives/reconcile', async () => {
    await storyArchive.reconcilePending();
    await npcArchive.reconcilePending();
    await locationArchive.reconcilePending();
    return ArchiveMaintenanceResponseSchema.parse(archiveHealth(database));
  });

  registerApiRoutes(app, database, authorAccess);
  registerModelProfileRoutes(app, modelProfiles, config.ai !== null, database);
  registerMvpRoutes(
    app,
    database,
    modelProfiles,
    modelProviders,
    turnOrchestrator,
    storyArchive,
    npcArchive,
    locationArchive,
    authorAccess,
  );

  if (config.mode === 'production') {
    await app.register(fastifyStatic, {
      root: fileURLToPath(new URL('../../web/dist', import.meta.url)),
      wildcard: false,
    });
  }

  app.setNotFoundHandler((request, reply) => {
    if (config.mode === 'production' && !request.url.startsWith('/api/')) {
      return reply.sendFile('index.html');
    }
    const problem = makeProblem(404, 'not_found', '未找到请求的资源。', request.url);
    return reply.status(404).type('application/problem+json').send(problem);
  });

  app.setErrorHandler((error, request, reply) => {
    const handled = handleMvpRouteError(error, request.url, reply);
    if (handled) return handled;
    const isOriginError = error instanceof Error && error.message === 'origin_not_allowed';
    const isValidationError = error instanceof ZodError;
    const statusCode =
      typeof error === 'object' && error !== null && 'statusCode' in error
        ? Number(error.statusCode)
        : 500;
    const status = isOriginError ? 403 : isValidationError ? 400 : statusCode;
    const problem = makeProblem(
      status,
      isOriginError
        ? 'origin_not_allowed'
        : isValidationError
          ? 'invalid_request'
          : 'internal_error',
      isOriginError
        ? '仅允许本机页面访问此服务。'
        : isValidationError
          ? '请求参数或正文格式无效。'
          : '本机服务处理请求时发生错误。',
      request.url,
    );
    if (status >= 500) request.log.error({ err: error }, 'request failed');
    return reply.status(status).type('application/problem+json').send(problem);
  });

  return {
    app,
    database,
    modelProfiles,
    modelProviders,
    storyArchive,
    npcArchive,
    locationArchive,
  };
}

function archiveHealth(database: AppDatabase) {
  const counts = (table: string, kind?: string) => {
    const where = kind ? ' WHERE kind = ?' : '';
    const rows = database.client
      .prepare(`SELECT status, COUNT(*) AS count FROM ${table}${where} GROUP BY status`)
      .all(...(kind ? [kind] : [])) as Array<{ status: string; count: number }>;
    const count = (statuses: string[]) =>
      rows.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + row.count, 0);
    return { pending: count(['pending', 'running']), failed: count(['failed']) };
  };
  const result = {
    story: counts('story_archive_jobs'),
    npc: counts('npc_simulation_jobs', 'profile_materialization'),
    location: counts('location_simulation_jobs', 'archive'),
  };
  return {
    status:
      result.story.failed + result.npc.failed + result.location.failed > 0 ? 'degraded' : 'ready',
    ...result,
  } as const;
}

function isAllowedOrigin(origin: string, allowedOrigins: string[]): boolean {
  try {
    return allowedOrigins.includes(new URL(origin).origin);
  } catch {
    return false;
  }
}

function makeProblem(status: number, code: string, detail: string, instance: string): ApiProblem {
  return ApiProblemSchema.parse({
    type: `https://aipowered-trpg.local/problems/${code}`,
    title:
      status === 404
        ? '资源不存在'
        : status === 403
          ? '拒绝访问'
          : status === 400
            ? '请求无效'
            : '服务错误',
    status,
    detail,
    instance,
    code,
  });
}
