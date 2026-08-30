import path from 'node:path';

import { defineConfig } from '@playwright/test';

const dataRoot = process.env.AIPOWERED_TRPG_E2E_DATA_ROOT;
if (!dataRoot) throw new Error('AIPOWERED_TRPG_E2E_DATA_ROOT is required');
const modelPort = environmentPort('AIPOWERED_TRPG_E2E_MODEL_PORT', 4010);
const serverPort = environmentPort('AIPOWERED_TRPG_E2E_SERVER_PORT', 3101);
const webPort = environmentPort('AIPOWERED_TRPG_E2E_WEB_PORT', 5183);

const serviceEnvironment = {
  NODE_ENV: 'test',
  PORT: String(serverPort),
  AIPOWERED_TRPG_SERVER_PORT: String(serverPort),
  AIPOWERED_TRPG_WEB_PORT: String(webPort),
  AIPOWERED_TRPG_E2E_MODEL_PORT: String(modelPort),
  DATABASE_PATH: path.join(dataRoot, 'game.sqlite'),
  AUTHOR_ACCESS_FILE: path.join(dataRoot, 'author-access.json'),
  MODEL_PROFILES_FILE: path.join(dataRoot, 'model-profiles.enc.json'),
  MODEL_PROFILES_KEY_FILE: path.join(dataRoot, 'model-profiles.key'),
  STORY_ARCHIVE_ROOT: path.join(dataRoot, 'story-archives'),
  NPC_ARCHIVE_ROOT: path.join(dataRoot, 'npc-archives'),
  LOCATION_ARCHIVE_ROOT: path.join(dataRoot, 'location-archives'),
};

export default defineConfig({
  testDir: './template-e2e',
  testMatch: '**/*.spec.ts',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'pnpm exec tsx e2e/mock-model-server.ts',
      url: `http://127.0.0.1:${modelPort}/health`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: 'pnpm exec tsx apps/server/src/index.ts',
      url: `http://127.0.0.1:${serverPort}/api/v1/health`,
      env: serviceEnvironment,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @aipowered-trpg/web dev',
      url: `http://127.0.0.1:${webPort}`,
      env: serviceEnvironment,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});

function environmentPort(name: string, fallback: number): number {
  const port = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error(`${name} must be a valid port`);
  return port;
}
