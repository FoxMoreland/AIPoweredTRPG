import { describe, expect, it } from 'vitest';
import path from 'node:path';

import { loadServerConfig, toPublicAppConfig } from './config.js';

describe('server config', () => {
  it('runs without an AI provider by default', () => {
    const config = loadServerConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:' });
    expect(config.ai).toBeNull();
  });

  it('resolves relative storage paths from the server package regardless of cwd', () => {
    const original = process.cwd();
    try {
      process.chdir(path.parse(original).root);
      const config = loadServerConfig({ NODE_ENV: 'test' });
      expect(
        config.databasePath
          .replaceAll('\\', '/')
          .endsWith('/apps/server/.data/aipowered-trpg.sqlite'),
      ).toBe(true);
      expect(config.canonicalDataRoot.replaceAll('\\', '/').endsWith('/apps/server/.data')).toBe(
        true,
      );
    } finally {
      process.chdir(original);
    }
  });

  it('preserves the special in-memory database name and absolute overrides', () => {
    const absolute = path.resolve('custom', 'profiles.json');
    const config = loadServerConfig({
      NODE_ENV: 'test',
      DATABASE_PATH: ':memory:',
      MODEL_PROFILES_FILE: absolute,
    });
    expect(config.databasePath).toBe(':memory:');
    expect(config.modelProfilesFile).toBe(absolute);
  });

  it('requires complete AI configuration', () => {
    expect(() =>
      loadServerConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:', AI_API_KEY: 'secret' }),
    ).toThrow('必须同时配置');
  });

  it('never exposes the API key in public configuration', () => {
    const config = loadServerConfig({
      NODE_ENV: 'test',
      DATABASE_PATH: ':memory:',
      AI_BASE_URL: 'https://example.test/v1',
      AI_API_KEY: 'secret-value',
      AI_MODEL: 'story-model',
    });

    const publicConfig = toPublicAppConfig(config);
    expect(JSON.stringify(publicConfig)).not.toContain('secret-value');
    expect(publicConfig.ai.configured).toBe(true);
  });
});
