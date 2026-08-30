import {
  ModelProfileDetailSchema,
  ModelProfileListResponseSchema,
  ModelProfileMutationResponseSchema,
  ModelProfileSummarySchema,
  ModelProfileUpsertSchema,
  ModelRoleConfigInputSchema,
  ModelTaskRoleSchema,
} from '@aipowered-trpg/domain';
import { profileUsageCount, type AppDatabase } from '@aipowered-trpg/database';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';

import { ModelProfileStoreError, type ModelProfileStore } from './model-profile-store.js';

const ProfileParamsSchema = z.object({ profileId: z.string().uuid() });
const ProfileRoleParamsSchema = ProfileParamsSchema.extend({ role: ModelTaskRoleSchema });
const DuplicateBodySchema = z.object({ name: z.string().trim().min(1).max(100).optional() });

export function registerModelProfileRoutes(
  app: FastifyInstance,
  store: ModelProfileStore,
  environmentFallbackConfigured: boolean,
  database?: AppDatabase,
): void {
  app.get('/api/v1/model-profiles', async () => {
    const result = await store.list();
    return ModelProfileListResponseSchema.parse({
      activeProfileId: result.activeProfileId,
      environmentFallbackConfigured,
      profiles: result.profiles.map((profile) => ModelProfileSummarySchema.parse(profile)),
    });
  });

  app.get('/api/v1/model-profiles/:profileId', async (request, reply) => {
    const { profileId } = ProfileParamsSchema.parse(request.params);
    try {
      return ModelProfileDetailSchema.parse(await store.get(profileId));
    } catch (error) {
      return handleStoreError(error, request.url, reply);
    }
  });

  app.post('/api/v1/model-profiles', async (request, reply) => {
    const input = ModelProfileUpsertSchema.parse(request.body);
    try {
      const profile = await store.create(input);
      return reply.status(201).send(
        ModelProfileMutationResponseSchema.parse({
          profile,
          activeProfileId: (await store.list()).activeProfileId,
        }),
      );
    } catch (error) {
      return handleStoreError(error, request.url, reply);
    }
  });

  app.put('/api/v1/model-profiles/:profileId', async (request, reply) => {
    const { profileId } = ProfileParamsSchema.parse(request.params);
    const input = ModelProfileUpsertSchema.parse(request.body);
    try {
      const profile = await store.update(profileId, input);
      return ModelProfileMutationResponseSchema.parse({
        profile,
        activeProfileId: (await store.list()).activeProfileId,
      });
    } catch (error) {
      return handleStoreError(error, request.url, reply);
    }
  });

  app.put('/api/v1/model-profiles/:profileId/roles/:role', async (request, reply) => {
    const { profileId, role } = ProfileRoleParamsSchema.parse(request.params);
    const input = ModelRoleConfigInputSchema.parse(request.body);
    try {
      const profile = await store.updateRole(profileId, role, input);
      return ModelProfileMutationResponseSchema.parse({
        profile,
        activeProfileId: (await store.list()).activeProfileId,
      });
    } catch (error) {
      return handleStoreError(error, request.url, reply);
    }
  });

  app.post('/api/v1/model-profiles/:profileId/activate', async (request, reply) => {
    const { profileId } = ProfileParamsSchema.parse(request.params);
    try {
      const profile = await store.activate(profileId);
      return ModelProfileMutationResponseSchema.parse({ profile, activeProfileId: profile.id });
    } catch (error) {
      return handleStoreError(error, request.url, reply);
    }
  });

  app.post('/api/v1/model-profiles/:profileId/duplicate', async (request, reply) => {
    const { profileId } = ProfileParamsSchema.parse(request.params);
    const body = DuplicateBodySchema.parse(request.body ?? {});
    try {
      const profile = await store.duplicate(profileId, body.name);
      return reply
        .status(201)
        .send(ModelProfileMutationResponseSchema.parse({ profile, activeProfileId: profile.id }));
    } catch (error) {
      return handleStoreError(error, request.url, reply);
    }
  });

  app.delete('/api/v1/model-profiles/:profileId', async (request, reply) => {
    const { profileId } = ProfileParamsSchema.parse(request.params);
    try {
      if (database && profileUsageCount(database, profileId) > 0) {
        return reply.status(409).type('application/problem+json').send({
          type: 'https://aipowered-trpg.local/problems/profile_in_use',
          title: '模型方案正在使用',
          status: 409,
          detail: '至少一个存档仍绑定此方案，请先为这些存档更换方案。',
          instance: request.url,
          code: 'profile_in_use',
        });
      }
      await store.delete(profileId);
      return reply.status(204).send();
    } catch (error) {
      return handleStoreError(error, request.url, reply);
    }
  });
}

function handleStoreError(error: unknown, instance: string, reply: FastifyReply) {
  if (!(error instanceof ModelProfileStoreError)) throw error;
  const status =
    error.code === 'profile_not_found' ? 404 : error.code === 'duplicate_name' ? 409 : 400;
  return reply
    .status(status)
    .type('application/problem+json')
    .send({
      type: `https://aipowered-trpg.local/problems/${error.code}`,
      title: status === 404 ? '资源不存在' : '模型方案无法保存',
      status,
      detail: error.message,
      instance,
      code: error.code,
    });
}
