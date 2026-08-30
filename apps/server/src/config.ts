import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { APP_VERSION, AppConfigSchema, type AppConfig } from '@aipowered-trpg/domain';
import { z } from 'zod';

const LoopbackHostSchema = z.enum(['127.0.0.1', 'localhost', '::1']);
const SERVER_ROOT = fileURLToPath(new URL('..', import.meta.url));
const WORKSPACE_ROOT = path.resolve(SERVER_ROOT, '..', '..');

const EnvironmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: LoopbackHostSchema.default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  AIPOWERED_TRPG_WEB_PORT: z.coerce.number().int().min(1).max(65535).default(5173),
  DATABASE_PATH: z.string().min(1).default('.data/aipowered-trpg.sqlite'),
  AUTHOR_ACCESS_FILE: z.string().min(1).default('.data/author-access.json'),
  MODEL_PROFILES_FILE: z.string().min(1).default('.data/model-profiles.enc.json'),
  MODEL_PROFILES_KEY_FILE: z.string().min(1).default('.data/model-profiles.key'),
  STORY_ARCHIVE_ROOT: z.string().min(1).default('.data/story-archives'),
  NPC_ARCHIVE_ROOT: z.string().min(1).default('.data/npc-archives'),
  LOCATION_ARCHIVE_ROOT: z.string().min(1).default('.data/location-archives'),
  WORLD_PATH: z.string().min(1).optional(),
  WORLD_ROOT: z.string().min(1).default('content/worlds'),
  AI_BASE_URL: z.string().trim().optional(),
  AI_API_KEY: z.string().trim().optional(),
  AI_MODEL: z.string().trim().optional(),
  AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300000).default(60000),
});

export interface ServerConfig {
  mode: 'development' | 'test' | 'production';
  host: '127.0.0.1' | 'localhost' | '::1';
  port: number;
  webPort: number;
  allowedOrigins: string[];
  databasePath: string;
  authorAccessFile: string;
  modelProfilesFile: string;
  modelProfilesKeyFile: string;
  storyArchiveRoot?: string;
  npcArchiveRoot?: string;
  locationArchiveRoot?: string;
  worldPath: string;
  worldRoot: string;
  canonicalDataRoot: string;
  alternateDataRoot: string;
  alternateDataRootDetected: boolean;
  ai: null | {
    baseUrl: string;
    apiKey: string;
    model: string;
    timeoutMs: number;
  };
}

export function loadServerConfig(environment: NodeJS.ProcessEnv = process.env): ServerConfig {
  const parsed = EnvironmentSchema.parse(environment);
  const aiValues = [parsed.AI_BASE_URL, parsed.AI_API_KEY, parsed.AI_MODEL].map((value) =>
    value?.trim() ? value.trim() : undefined,
  );
  const configuredCount = aiValues.filter(Boolean).length;

  if (configuredCount > 0 && configuredCount < aiValues.length) {
    throw new Error('AI_BASE_URL、AI_API_KEY 与 AI_MODEL 必须同时配置或同时留空。');
  }

  const [baseUrl, apiKey, model] = aiValues;
  if (baseUrl) z.string().url().parse(baseUrl);

  const canonicalDataRoot = path.join(SERVER_ROOT, '.data');
  const alternateDataRoot = path.join(WORKSPACE_ROOT, '.data');
  const allowedOrigins = loopbackOrigins(parsed.AIPOWERED_TRPG_WEB_PORT);
  if (parsed.NODE_ENV === 'production') allowedOrigins.push(...loopbackOrigins(parsed.PORT));

  return {
    mode: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    webPort: parsed.AIPOWERED_TRPG_WEB_PORT,
    allowedOrigins: [...new Set(allowedOrigins)],
    databasePath:
      parsed.DATABASE_PATH === ':memory:' ? ':memory:' : resolveServerPath(parsed.DATABASE_PATH),
    authorAccessFile: resolveServerPath(parsed.AUTHOR_ACCESS_FILE),
    modelProfilesFile: resolveServerPath(parsed.MODEL_PROFILES_FILE),
    modelProfilesKeyFile: resolveServerPath(parsed.MODEL_PROFILES_KEY_FILE),
    storyArchiveRoot: resolveServerPath(parsed.STORY_ARCHIVE_ROOT),
    npcArchiveRoot: resolveServerPath(parsed.NPC_ARCHIVE_ROOT),
    locationArchiveRoot: resolveServerPath(parsed.LOCATION_ARCHIVE_ROOT),
    worldPath: parsed.WORLD_PATH
      ? resolveServerPath(parsed.WORLD_PATH)
      : path.join(WORKSPACE_ROOT, 'content', 'worlds', 'template-demo'),
    worldRoot: resolveServerPath(parsed.WORLD_ROOT),
    canonicalDataRoot,
    alternateDataRoot,
    alternateDataRootDetected:
      path.resolve(alternateDataRoot) !== path.resolve(canonicalDataRoot) &&
      existsSync(alternateDataRoot),
    ai:
      baseUrl && apiKey && model
        ? { baseUrl, apiKey, model, timeoutMs: parsed.AI_TIMEOUT_MS }
        : null,
  };
}

function resolveServerPath(value: string): string {
  return path.isAbsolute(value) ? path.normalize(value) : path.resolve(SERVER_ROOT, value);
}

function loopbackOrigins(port: number): string[] {
  return [`http://127.0.0.1:${port}`, `http://localhost:${port}`, `http://[::1]:${port}`];
}

export function toPublicAppConfig(config: ServerConfig): AppConfig {
  return AppConfigSchema.parse({
    version: APP_VERSION,
    locale: 'zh-CN',
    storage: 'local-sqlite',
    ai: {
      configured: config.ai !== null,
      endpoint: config.ai?.baseUrl ?? null,
      model: config.ai?.model ?? null,
    },
  });
}
