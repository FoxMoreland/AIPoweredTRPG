import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { MODEL_TASK_ROLES, type ModelProfileUpsert } from '@aipowered-trpg/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ModelProviderRegistry } from './model-provider-registry.js';
import { ModelProfileStore } from './model-profile-store.js';

const temporaryPaths: string[] = [];

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(temporaryPaths.splice(0).map((entry) => rm(entry, { recursive: true })));
});

describe('ModelProfileStore', () => {
  it('encrypts complete role configurations and never exposes API keys', async () => {
    const { root, store, filename } = await makeStore();
    const profile = await store.create(makeProfile('本地开发', 'alpha'));
    expect(profile.active).toBe(true);
    expect(profile.configuredRoleCount).toBe(MODEL_TASK_ROLES.length);
    expect(JSON.stringify(profile)).not.toContain('secret-alpha');
    expect(profile.roles.intent.apiKeyHint).toBe('••••••••');

    const encrypted = await readFile(filename, 'utf8');
    expect(encrypted).not.toContain('secret-alpha');
    expect(encrypted).not.toContain('https://alpha.example/v1');
    expect(JSON.parse(encrypted)).toMatchObject({ algorithm: 'aes-256-gcm' });

    const intent = await store.resolveActiveRole('intent');
    const narrative = await store.resolveActiveRole('narrative');
    expect(intent?.apiKey).toBe('secret-alpha-intent');
    expect(narrative?.model).toBe('alpha-narrative');
    expect(root).toBeTruthy();
  });

  it('preserves omitted keys on update and supports multiple selectable schemes', async () => {
    const { store } = await makeStore();
    const first = await store.create(makeProfile('方案一', 'one'));
    const second = await store.create(makeProfile('方案二', 'two'));
    expect((await store.list()).activeProfileId).toBe(second.id);

    const update = makeProfile('方案一（更新）', 'replacement');
    for (const role of MODEL_TASK_ROLES) delete update.roles[role].apiKey;
    await store.update(first.id, update);
    await store.activate(first.id);
    expect((await store.resolveActiveRole('director'))?.apiKey).toBe('secret-one-director');
    expect((await store.list()).profiles).toHaveLength(2);

    const duplicate = await store.duplicate(first.id, '方案一副本');
    expect(duplicate.active).toBe(true);
    expect((await store.list()).profiles).toHaveLength(3);
    await store.delete(duplicate.id);
    expect((await store.list()).profiles).toHaveLength(2);
  });

  it('refuses a corrupt encrypted store instead of treating it as empty', async () => {
    const { store, filename } = await makeStore();
    await writeFile(filename, '{"version":1,"ciphertext":"broken"}', 'utf8');
    await expect(store.list()).rejects.toThrow('已损坏');
  });

  it('upgrades an eleven-role encrypted profile by inheriting the selected NPC settings', async () => {
    const { filename, keyFilename, store } = await makeStore();
    await store.create(makeProfile('legacy-location', 'legacy'));

    const legacy = await readEncryptedFixture(filename, keyFilename);
    const profile = legacy.profiles[0];
    expect(profile).toBeDefined();
    if (!profile) throw new Error('fixture profile missing');
    delete profile.roles.npc_voice;
    delete profile.roles.story_coverage;
    profile.roles.npc = {
      ...profile.roles.npc,
      model: 'player-selected-npc-model',
      temperature: 0.9,
    };
    profile.roles.continuity = {
      ...profile.roles.continuity,
      model: 'player-selected-continuity-model',
      temperature: 0.7,
    };
    await writeEncryptedFixture(filename, keyFilename, legacy);

    const reloaded = new ModelProfileStore({ filename, keyFilename });
    const list = await reloaded.list();
    expect(list.profiles[0]?.configuredRoleCount).toBe(MODEL_TASK_ROLES.length);
    expect((await reloaded.resolveActiveRole('npc'))?.model).toBe('player-selected-npc-model');
    expect((await reloaded.resolveActiveRole('npc'))?.temperature).toBe(0.9);
    expect((await reloaded.resolveActiveRole('npc_voice'))?.model).toBe(
      'player-selected-npc-model',
    );
    expect((await reloaded.resolveActiveRole('npc_voice'))?.temperature).toBe(0.3);
    expect((await reloaded.resolveActiveRole('story_coverage'))?.model).toBe(
      'player-selected-continuity-model',
    );
    expect((await reloaded.resolveActiveRole('story_coverage'))?.temperature).toBe(0.1);

    const persisted = await readEncryptedFixture(filename, keyFilename);
    expect(persisted.profiles[0]?.roles.npc_voice).toBeDefined();
    expect(persisted.profiles[0]?.roles.story_coverage).toBeDefined();
  });

  it('resolves each runtime provider from the active role configuration', async () => {
    const { store } = await makeStore();
    await store.create(makeProfile('路由方案', 'routed'));
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: 'routed-director',
          choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const registry = new ModelProviderRegistry(store, null);
    const provider = await registry.providerFor('director');
    const narrativeProvider = await registry.providerFor('narrative');
    expect(provider?.capabilities.structuredGeneration).toBe(true);
    expect(narrativeProvider?.capabilities.structuredGeneration).toBe(false);
    await provider?.generateText({ messages: [{ role: 'user', content: 'test' }] });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://routed.example/v1/chat/completions',
      expect.objectContaining({ method: 'POST' }),
    );
    const body = fetchMock.mock.calls[0]?.[1]?.body;
    expect(JSON.parse(typeof body === 'string' ? body : '{}') as unknown).toMatchObject({
      model: 'routed-director',
      temperature: 0.4,
      max_tokens: 2003,
    });
  });

  it('routes a Claude-compatible role through the Anthropic Messages protocol', async () => {
    const { store } = await makeStore();
    const created = await store.create(makeProfile('Claude路由', 'claude'));
    await store.updateRole(created.id, 'director', {
      provider: 'anthropic-compatible',
      baseUrl: 'https://api.anthropic.test/v1',
      model: 'claude-director',
      timeoutMs: 45000,
      temperature: 0.6,
      maxOutputTokens: 2048,
      contextWindow: 200000,
      structuredOutput: true,
    });
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: 'claude-director',
          content: [{ type: 'text', text: 'ok' }],
          stop_reason: 'end_turn',
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const registry = new ModelProviderRegistry(store, null);
    const provider = await registry.providerFor('director', created.id);
    expect(provider?.id).toBe('anthropic-compatible');
    await provider?.generateText({
      messages: [
        { role: 'system', content: '只返回测试文本。' },
        { role: 'user', content: 'test' },
      ],
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.anthropic.test/v1/messages',
      expect.objectContaining({ method: 'POST' }),
    );
    const init = fetchMock.mock.calls[0]?.[1];
    expect(new Headers(init?.headers).get('x-api-key')).toBe('secret-claude-director');
    expect(JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as unknown).toMatchObject({
      system: '只返回测试文本。',
      messages: [{ role: 'user', content: 'test' }],
      max_tokens: 2048,
    });
  });

  it('updates one role without changing other roles or replacing the stored key', async () => {
    const { store } = await makeStore();
    const created = await store.create(makeProfile('增量方案', 'incremental'));
    const beforeNarrative = await store.resolveRole(created.id, 'narrative');
    const beforeIntent = await store.resolveRole(created.id, 'intent');

    const updated = await store.updateRole(created.id, 'intent', {
      provider: 'openai-compatible',
      baseUrl: 'https://updated.example/v1',
      model: 'updated-intent',
      timeoutMs: 45000,
      temperature: 0.1,
      maxOutputTokens: 1024,
      contextWindow: 64000,
      structuredOutput: true,
    });

    expect(updated.roles.intent.model).toBe('updated-intent');
    expect((await store.resolveRole(created.id, 'intent'))?.apiKey).toBe(beforeIntent?.apiKey);
    expect(await store.resolveRole(created.id, 'narrative')).toEqual(beforeNarrative);
  });
});

async function makeStore() {
  const root = await mkdtemp(path.join(tmpdir(), 'trpg-model-profiles-'));
  temporaryPaths.push(root);
  const filename = path.join(root, 'profiles.enc.json');
  const keyFilename = path.join(root, 'profiles.key');
  return {
    root,
    filename,
    keyFilename,
    store: new ModelProfileStore({ filename, keyFilename }),
  };
}

interface FixtureEnvelope {
  version: 1;
  algorithm: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
}

interface FixtureStorePayload {
  version: 1;
  activeProfileId: string | null;
  profiles: Array<{
    roles: Record<string, Record<string, unknown>>;
    [key: string]: unknown;
  }>;
}

async function readEncryptedFixture(
  filename: string,
  keyFilename: string,
): Promise<FixtureStorePayload> {
  const envelope = JSON.parse(await readFile(filename, 'utf8')) as FixtureEnvelope;
  const key = Buffer.from((await readFile(keyFilename, 'utf8')).trim(), 'hex');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'));
  return JSON.parse(
    Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8'),
  ) as FixtureStorePayload;
}

async function writeEncryptedFixture(
  filename: string,
  keyFilename: string,
  payload: FixtureStorePayload,
): Promise<void> {
  const key = Buffer.from((await readFile(keyFilename, 'utf8')).trim(), 'hex');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ]);
  const envelope: FixtureEnvelope = {
    version: 1,
    algorithm: 'aes-256-gcm',
    iv: iv.toString('hex'),
    tag: cipher.getAuthTag().toString('hex'),
    ciphertext: ciphertext.toString('base64'),
  };
  await writeFile(filename, `${JSON.stringify(envelope, null, 2)}\n`, 'utf8');
}

function makeProfile(name: string, seed: string): ModelProfileUpsert {
  return {
    name,
    description: `${name}说明`,
    activate: true,
    roles: Object.fromEntries(
      MODEL_TASK_ROLES.map((role, index) => [
        role,
        {
          provider: 'openai-compatible' as const,
          baseUrl: `https://${seed}.example/v1`,
          apiKey: `secret-${seed}-${role}`,
          model: `${seed}-${role}`,
          timeoutMs: 30000 + index,
          temperature: 0.1 + index * 0.1,
          maxOutputTokens: 2000 + index,
          contextWindow: 32000,
          structuredOutput: role !== 'narrative',
        },
      ]),
    ) as ModelProfileUpsert['roles'],
  };
}
