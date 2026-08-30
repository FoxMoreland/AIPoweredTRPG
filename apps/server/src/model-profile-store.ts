import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  MODEL_TASK_ROLES,
  ModelProfileDetailSchema,
  ModelProfileUpsertSchema,
  ModelRoleConfigInputSchema,
  ModelTaskRoleSchema,
  type ModelProfileDetail,
  type ModelProfileUpsert,
  type ModelRoleConfigInput,
  type ModelTaskRole,
} from '@aipowered-trpg/domain';
import { z } from 'zod';

const StoredRoleConfigSchema = ModelRoleConfigInputSchema.and(
  z.object({ apiKey: z.string().min(1) }),
).superRefine((value, context) => {
  if (value.fallback && !value.fallback.apiKey?.trim()) {
    context.addIssue({
      code: 'custom',
      path: ['fallback', 'apiKey'],
      message: '备用模型已启用时必须配置 API Key。',
    });
  }
});
const StoredProfileSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string(),
  roles: z.record(ModelTaskRoleSchema, StoredRoleConfigSchema),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
const StorePayloadSchema = z.object({
  version: z.literal(1),
  activeProfileId: z.string().uuid().nullable(),
  profiles: z.array(StoredProfileSchema),
});
const LegacyStoredProfileSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string(),
  roles: z.record(z.string(), StoredRoleConfigSchema),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
const LegacyStorePayloadSchema = z.object({
  version: z.literal(1),
  activeProfileId: z.string().uuid().nullable(),
  profiles: z.array(LegacyStoredProfileSchema),
});
const EnvelopeSchema = z.object({
  version: z.literal(1),
  algorithm: z.literal('aes-256-gcm'),
  iv: z.string().regex(/^[a-f0-9]{24}$/u),
  tag: z.string().regex(/^[a-f0-9]{32}$/u),
  ciphertext: z.string().min(1),
});

type StoredProfile = z.infer<typeof StoredProfileSchema>;
type StorePayload = z.infer<typeof StorePayloadSchema>;

export class ModelProfileStoreError extends Error {
  constructor(
    public readonly code:
      'profile_not_found' | 'duplicate_name' | 'api_key_required' | 'profile_store_corrupt',
    message: string,
  ) {
    super(message);
    this.name = 'ModelProfileStoreError';
  }
}

export interface ModelProfileStoreOptions {
  filename: string;
  keyFilename: string;
}

export class ModelProfileStore {
  #statePromise: Promise<StorePayload> | null = null;
  #writeQueue: Promise<void> = Promise.resolve();

  constructor(private readonly options: ModelProfileStoreOptions) {}

  async list(): Promise<{ activeProfileId: string | null; profiles: ModelProfileDetail[] }> {
    await this.#writeQueue;
    const state = await this.#state();
    return {
      activeProfileId: state.activeProfileId,
      profiles: state.profiles
        .map((profile) => this.#toDetail(profile, state.activeProfileId))
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
    };
  }

  async get(profileId: string): Promise<ModelProfileDetail> {
    await this.#writeQueue;
    const state = await this.#state();
    const profile = state.profiles.find((entry) => entry.id === profileId);
    if (!profile) throw new ModelProfileStoreError('profile_not_found', '模型方案不存在。');
    return this.#toDetail(profile, state.activeProfileId);
  }

  async create(inputValue: ModelProfileUpsert): Promise<ModelProfileDetail> {
    const input = ModelProfileUpsertSchema.parse(inputValue);
    return this.#mutate((state) => {
      this.#assertUniqueName(state, input.name);
      const now = new Date().toISOString();
      const profile = StoredProfileSchema.parse({
        id: randomUUID(),
        name: input.name,
        description: input.description,
        roles: this.#mergeRoles(input.roles),
        createdAt: now,
        updatedAt: now,
      });
      state.profiles.push(profile);
      if (input.activate || state.activeProfileId === null) state.activeProfileId = profile.id;
      return this.#toDetail(profile, state.activeProfileId);
    });
  }

  async update(profileId: string, inputValue: ModelProfileUpsert): Promise<ModelProfileDetail> {
    const input = ModelProfileUpsertSchema.parse(inputValue);
    return this.#mutate((state) => {
      const index = state.profiles.findIndex((entry) => entry.id === profileId);
      const existing = state.profiles[index];
      if (!existing) throw new ModelProfileStoreError('profile_not_found', '模型方案不存在。');
      this.#assertUniqueName(state, input.name, profileId);
      const profile = StoredProfileSchema.parse({
        ...existing,
        name: input.name,
        description: input.description,
        roles: this.#mergeRoles(input.roles, existing.roles),
        updatedAt: new Date().toISOString(),
      });
      state.profiles[index] = profile;
      if (input.activate) state.activeProfileId = profile.id;
      return this.#toDetail(profile, state.activeProfileId);
    });
  }

  async updateRole(
    profileId: string,
    role: ModelTaskRole,
    inputValue: ModelRoleConfigInput,
  ): Promise<ModelProfileDetail> {
    const input = ModelRoleConfigInputSchema.parse(inputValue);
    return this.#mutate((state) => {
      const index = state.profiles.findIndex((entry) => entry.id === profileId);
      const existing = state.profiles[index];
      if (!existing) throw new ModelProfileStoreError('profile_not_found', '模型方案不存在。');
      const currentRole = existing.roles[role];
      const fallbackInput = input.fallback;
      const existingFallback = currentRole.fallback ?? null;
      const fallback =
        fallbackInput === undefined
          ? existingFallback
          : fallbackInput === null
            ? null
            : {
                ...fallbackInput,
                apiKey: fallbackInput.apiKey?.trim() || existingFallback?.apiKey,
              };
      if (fallbackInput && !fallback?.apiKey)
        throw new ModelProfileStoreError(
          'api_key_required',
          `${role} 职责的备用模型缺少 API Key。`,
        );
      const updatedRole = StoredRoleConfigSchema.parse({
        ...input,
        apiKey: input.apiKey?.trim() || currentRole.apiKey,
        fallback,
      });
      const profile = StoredProfileSchema.parse({
        ...existing,
        roles: { ...existing.roles, [role]: updatedRole },
        updatedAt: new Date().toISOString(),
      });
      state.profiles[index] = profile;
      return this.#toDetail(profile, state.activeProfileId);
    });
  }

  async duplicate(profileId: string, name?: string): Promise<ModelProfileDetail> {
    return this.#mutate((state) => {
      const existing = state.profiles.find((entry) => entry.id === profileId);
      if (!existing) throw new ModelProfileStoreError('profile_not_found', '模型方案不存在。');
      const duplicateName = name?.trim() || this.#nextDuplicateName(state, existing.name);
      this.#assertUniqueName(state, duplicateName);
      const now = new Date().toISOString();
      const duplicate = StoredProfileSchema.parse({
        ...existing,
        id: randomUUID(),
        name: duplicateName,
        roles: structuredClone(existing.roles),
        createdAt: now,
        updatedAt: now,
      });
      state.profiles.push(duplicate);
      state.activeProfileId = duplicate.id;
      return this.#toDetail(duplicate, state.activeProfileId);
    });
  }

  async activate(profileId: string): Promise<ModelProfileDetail> {
    return this.#mutate((state) => {
      const profile = state.profiles.find((entry) => entry.id === profileId);
      if (!profile) throw new ModelProfileStoreError('profile_not_found', '模型方案不存在。');
      state.activeProfileId = profile.id;
      return this.#toDetail(profile, state.activeProfileId);
    });
  }

  async delete(profileId: string): Promise<void> {
    await this.#mutate((state) => {
      const index = state.profiles.findIndex((entry) => entry.id === profileId);
      if (index < 0) throw new ModelProfileStoreError('profile_not_found', '模型方案不存在。');
      state.profiles.splice(index, 1);
      if (state.activeProfileId === profileId)
        state.activeProfileId = state.profiles[0]?.id ?? null;
    });
  }

  async resolveActiveRole(
    role: ModelTaskRole,
    source: 'primary' | 'fallback' = 'primary',
  ): Promise<(ModelRoleConfigInput & { apiKey: string }) | null> {
    await this.#writeQueue;
    const state = await this.#state();
    const profile = state.profiles.find((entry) => entry.id === state.activeProfileId);
    return profile ? resolveStoredRole(profile.roles[role], source) : null;
  }

  async resolveRole(
    profileId: string,
    role: ModelTaskRole,
    source: 'primary' | 'fallback' = 'primary',
  ): Promise<(ModelRoleConfigInput & { apiKey: string }) | null> {
    await this.#writeQueue;
    const state = await this.#state();
    const profile = state.profiles.find((entry) => entry.id === profileId);
    return profile ? resolveStoredRole(profile.roles[role], source) : null;
  }

  async hasProfile(profileId: string): Promise<boolean> {
    await this.#writeQueue;
    const state = await this.#state();
    return state.profiles.some((entry) => entry.id === profileId);
  }

  async activeProfile(): Promise<ModelProfileDetail | null> {
    await this.#writeQueue;
    const state = await this.#state();
    const profile = state.profiles.find((entry) => entry.id === state.activeProfileId);
    return profile ? this.#toDetail(profile, state.activeProfileId) : null;
  }

  async #mutate<T>(mutation: (state: StorePayload) => T): Promise<T> {
    let result!: T;
    let failure: unknown;
    this.#writeQueue = this.#writeQueue.then(async () => {
      try {
        const state = structuredClone(await this.#state());
        result = mutation(state);
        await this.#persist(state);
        this.#statePromise = Promise.resolve(state);
      } catch (error) {
        failure = error;
      }
    });
    await this.#writeQueue;
    if (failure) throw failure instanceof Error ? failure : new Error('模型方案写入失败。');
    return result;
  }

  #mergeRoles(
    roles: ModelProfileUpsert['roles'],
    existing?: StoredProfile['roles'],
  ): StoredProfile['roles'] {
    return Object.fromEntries(
      MODEL_TASK_ROLES.map((role) => {
        const input = roles[role];
        const apiKey = input.apiKey?.trim() || existing?.[role].apiKey;
        if (!apiKey)
          throw new ModelProfileStoreError('api_key_required', `${role} 职责缺少 API Key。`);
        const fallbackInput = input.fallback;
        const existingFallback = existing?.[role].fallback ?? null;
        const fallback =
          fallbackInput === undefined
            ? existingFallback
            : fallbackInput === null
              ? null
              : {
                  ...fallbackInput,
                  apiKey: fallbackInput.apiKey?.trim() || existingFallback?.apiKey,
                };
        if (fallbackInput && !fallback?.apiKey)
          throw new ModelProfileStoreError(
            'api_key_required',
            `${role} 职责的备用模型缺少 API Key。`,
          );
        return [role, StoredRoleConfigSchema.parse({ ...input, apiKey, fallback })];
      }),
    ) as StoredProfile['roles'];
  }

  #assertUniqueName(state: StorePayload, name: string, exceptId?: string): void {
    const normalized = name.trim().toLocaleLowerCase('zh-CN');
    if (
      state.profiles.some(
        (profile) =>
          profile.id !== exceptId && profile.name.trim().toLocaleLowerCase('zh-CN') === normalized,
      )
    )
      throw new ModelProfileStoreError('duplicate_name', '模型方案名称已经存在。');
  }

  #nextDuplicateName(state: StorePayload, sourceName: string): string {
    const names = new Set(
      state.profiles.map((profile) => profile.name.trim().toLocaleLowerCase('zh-CN')),
    );
    let index = 1;
    while (true) {
      const candidate = index === 1 ? `${sourceName} 副本` : `${sourceName} 副本 ${index}`;
      if (!names.has(candidate.toLocaleLowerCase('zh-CN'))) return candidate;
      index += 1;
    }
  }

  #toDetail(profile: StoredProfile, activeProfileId: string | null): ModelProfileDetail {
    const roles = Object.fromEntries(
      MODEL_TASK_ROLES.map((role) => {
        const { apiKey, fallback, ...config } = profile.roles[role];
        void apiKey;
        return [
          role,
          {
            ...config,
            apiKeyConfigured: true,
            apiKeyHint: '••••••••',
            fallback: fallback
              ? {
                  provider: fallback.provider,
                  baseUrl: fallback.baseUrl,
                  model: fallback.model,
                  timeoutMs: fallback.timeoutMs,
                  temperature: fallback.temperature,
                  maxOutputTokens: fallback.maxOutputTokens,
                  contextWindow: fallback.contextWindow,
                  structuredOutput: fallback.structuredOutput,
                  structuredOutputMode: fallback.structuredOutputMode,
                  apiKeyConfigured: true,
                  apiKeyHint: '••••••••',
                }
              : null,
          },
        ];
      }),
    );
    return ModelProfileDetailSchema.parse({
      id: profile.id,
      name: profile.name,
      description: profile.description,
      active: profile.id === activeProfileId,
      configuredRoleCount: MODEL_TASK_ROLES.length,
      totalRoleCount: MODEL_TASK_ROLES.length,
      roles,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    });
  }

  #state(): Promise<StorePayload> {
    this.#statePromise ??= this.#load();
    return this.#statePromise;
  }

  async #load(): Promise<StorePayload> {
    try {
      const envelope = EnvelopeSchema.parse(
        JSON.parse(await readFile(this.options.filename, 'utf8')) as unknown,
      );
      const key = await this.#readKey(false);
      if (!key) throw new Error('missing encryption key');
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'hex'));
      decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'));
      const plaintext = Buffer.concat([
        decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
        decipher.final(),
      ]).toString('utf8');
      const raw = JSON.parse(plaintext) as unknown;
      const current = StorePayloadSchema.safeParse(raw);
      if (current.success) return current.data;
      const legacy = LegacyStorePayloadSchema.parse(raw);
      const upgraded = upgradeLegacyStorePayload(legacy);
      await this.#persist(upgraded);
      return upgraded;
    } catch (error) {
      if (isNodeError(error) && error.code === 'ENOENT')
        return { version: 1, activeProfileId: null, profiles: [] };
      if (error instanceof ModelProfileStoreError) throw error;
      throw new ModelProfileStoreError('profile_store_corrupt', '模型方案文件或密钥已损坏。');
    }
  }

  async #persist(state: StorePayload): Promise<void> {
    const parsed = StorePayloadSchema.parse(state);
    const key = (await this.#readKey(true))!;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(parsed), 'utf8'),
      cipher.final(),
    ]);
    const envelope = EnvelopeSchema.parse({
      version: 1,
      algorithm: 'aes-256-gcm',
      iv: iv.toString('hex'),
      tag: cipher.getAuthTag().toString('hex'),
      ciphertext: ciphertext.toString('base64'),
    });
    await mkdir(path.dirname(this.options.filename), { recursive: true });
    const temporary = `${this.options.filename}.${randomBytes(6).toString('hex')}.tmp`;
    await writeFile(temporary, `${JSON.stringify(envelope, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    await rename(temporary, this.options.filename);
  }

  async #readKey(create: boolean): Promise<Buffer | null> {
    try {
      const value = (await readFile(this.options.keyFilename, 'utf8')).trim();
      if (!/^[a-f0-9]{64}$/u.test(value)) throw new Error('invalid encryption key');
      return Buffer.from(value, 'hex');
    } catch (error) {
      if (!isNodeError(error) || error.code !== 'ENOENT') throw error;
      if (!create) return null;
      const key = randomBytes(32);
      await mkdir(path.dirname(this.options.keyFilename), { recursive: true });
      await writeFile(this.options.keyFilename, `${key.toString('hex')}\n`, {
        encoding: 'utf8',
        mode: 0o600,
      });
      return key;
    }
  }
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}

function upgradeLegacyStorePayload(legacy: z.infer<typeof LegacyStorePayloadSchema>): StorePayload {
  return StorePayloadSchema.parse({
    ...legacy,
    profiles: legacy.profiles.map((profile) => {
      // Keep persisted keys and every role the player configured. The domain
      // schema is the single compatibility boundary for roles introduced by a
      // newer application version (for example correspondence, NPC, location).
      const upgraded = ModelProfileUpsertSchema.parse({
        name: profile.name,
        description: profile.description,
        roles: profile.roles,
        activate: false,
      });
      return {
        ...profile,
        roles: upgraded.roles,
      };
    }),
  });
}

function resolveStoredRole(
  config: z.infer<typeof StoredRoleConfigSchema>,
  source: 'primary' | 'fallback',
): (ModelRoleConfigInput & { apiKey: string }) | null {
  if (source === 'fallback') {
    if (!config.fallback?.apiKey) return null;
    return structuredClone({
      provider: config.fallback.provider,
      baseUrl: config.fallback.baseUrl,
      apiKey: config.fallback.apiKey,
      model: config.fallback.model,
      timeoutMs: config.fallback.timeoutMs,
      temperature: config.fallback.temperature,
      maxOutputTokens: config.fallback.maxOutputTokens,
      contextWindow: config.fallback.contextWindow,
      structuredOutput: config.fallback.structuredOutput,
      structuredOutputMode: config.fallback.structuredOutputMode,
      fallback: null,
    });
  }
  const { fallback, ...primary } = config;
  void fallback;
  return structuredClone(primary);
}
