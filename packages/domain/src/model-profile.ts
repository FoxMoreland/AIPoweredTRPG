import { z } from 'zod';

export const ModelTaskRoleSchema = z.enum([
  'intent',
  'retrieval',
  'soft_rules',
  'director',
  'narrative',
  'continuity',
  'story_coverage',
  'memory_extraction',
  'memory_compression',
  'correspondence',
  'npc',
  'npc_voice',
  'location',
  'todo_resolution',
  'todo_recall',
]);

export const MODEL_TASK_ROLES = ModelTaskRoleSchema.options;

export const ModelProviderProtocolSchema = z.enum(['openai-compatible', 'anthropic-compatible']);
export const StructuredOutputModeSchema = z.enum(['auto', 'native', 'prompt']).default('auto');

const ModelRoleConfigBaseSchema = z.object({
  provider: ModelProviderProtocolSchema.default('openai-compatible'),
  baseUrl: z.string().trim().url().max(2000),
  apiKey: z.string().trim().min(1).max(4096).optional(),
  model: z.string().trim().min(1).max(300),
  timeoutMs: z.number().int().min(1000).max(300000).default(60000),
  temperature: z.number().min(0).max(2).default(0.7),
  maxOutputTokens: z.number().int().min(1).max(131072).default(4096),
  contextWindow: z.number().int().min(1024).max(4_000_000).default(128000),
  structuredOutput: z.boolean().default(true),
  structuredOutputMode: StructuredOutputModeSchema.optional(),
});

const ModelRoleFallbackConfigSchema = ModelRoleConfigBaseSchema.extend({
  apiKey: z.string().trim().min(1).max(4096).optional(),
});

function validateProviderLimits(
  value: { provider: z.infer<typeof ModelProviderProtocolSchema>; temperature: number },
  context: z.RefinementCtx,
): void {
  if (value.provider === 'anthropic-compatible' && value.temperature > 1) {
    context.addIssue({
      code: 'custom',
      path: ['temperature'],
      message: 'Claude兼容接口的温度不能高于1。',
    });
  }
}

export const ModelRoleConfigInputSchema = ModelRoleConfigBaseSchema.extend({
  fallback: ModelRoleFallbackConfigSchema.nullable().optional(),
}).superRefine((value, context) => {
  validateProviderLimits(value, context);
  if (value.fallback) validateProviderLimits(value.fallback, context);
});

export const ModelRolePublicConfigSchema = ModelRoleConfigBaseSchema.omit({ apiKey: true })
  .extend({
    apiKeyConfigured: z.boolean(),
    apiKeyHint: z.string().nullable(),
    fallback: ModelRoleFallbackConfigSchema.omit({ apiKey: true })
      .extend({ apiKeyConfigured: z.boolean(), apiKeyHint: z.string().nullable() })
      .nullable()
      .optional()
      .default(null),
  })
  .superRefine((value, context) => {
    validateProviderLimits(value, context);
    if (value.fallback) validateProviderLimits(value.fallback, context);
  });

function inheritAddedRoles(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const roles = value as Record<string, unknown>;
  const narrative = roles.narrative;
  const director = roles.director;
  if (!narrative || typeof narrative !== 'object' || Array.isArray(narrative)) return value;
  return {
    ...roles,
    correspondence: roles.correspondence ?? {
      ...narrative,
      temperature: 0.6,
      maxOutputTokens: Math.min(
        Number((narrative as Record<string, unknown>).maxOutputTokens ?? 2048),
        4096,
      ),
      structuredOutput: true,
      structuredOutputMode: 'auto',
    },
    npc: roles.npc ?? {
      ...(director && typeof director === 'object' && !Array.isArray(director)
        ? director
        : narrative),
      temperature: 0.4,
      maxOutputTokens: 8192,
      structuredOutput: true,
      structuredOutputMode: 'auto',
    },
    npc_voice: roles.npc_voice ?? {
      ...(roles.npc && typeof roles.npc === 'object' && !Array.isArray(roles.npc)
        ? roles.npc
        : director && typeof director === 'object' && !Array.isArray(director)
          ? director
          : narrative),
      temperature: 0.3,
      maxOutputTokens: 4096,
      structuredOutput: true,
      structuredOutputMode: 'auto',
    },
    location: roles.location ?? {
      ...(director && typeof director === 'object' && !Array.isArray(director)
        ? director
        : narrative),
      temperature: 0.2,
      maxOutputTokens: 4096,
      structuredOutput: true,
      structuredOutputMode: 'auto',
    },
    todo_resolution: roles.todo_resolution ?? {
      ...(roles.memory_extraction &&
      typeof roles.memory_extraction === 'object' &&
      !Array.isArray(roles.memory_extraction)
        ? roles.memory_extraction
        : narrative),
      temperature: 0.1,
      maxOutputTokens: 4096,
      structuredOutput: true,
      structuredOutputMode: 'auto',
    },
    todo_recall: roles.todo_recall ?? {
      ...(roles.intent && typeof roles.intent === 'object' && !Array.isArray(roles.intent)
        ? roles.intent
        : narrative),
      temperature: 0.1,
      maxOutputTokens: 2048,
      structuredOutput: true,
      structuredOutputMode: 'auto',
    },
    story_coverage: roles.story_coverage ?? {
      ...(roles.continuity &&
      typeof roles.continuity === 'object' &&
      !Array.isArray(roles.continuity)
        ? roles.continuity
        : narrative),
      temperature: 0.1,
      maxOutputTokens: 4096,
      structuredOutput: true,
      structuredOutputMode: 'auto',
    },
  };
}

export const ModelProfileUpsertSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).default(''),
  roles: z.preprocess(inheritAddedRoles, z.record(ModelTaskRoleSchema, ModelRoleConfigInputSchema)),
  activate: z.boolean().default(true),
});

export const ModelProfileSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string(),
  active: z.boolean(),
  configuredRoleCount: z.number().int().min(0).max(MODEL_TASK_ROLES.length),
  totalRoleCount: z
    .number()
    .int()
    .min(8)
    .max(MODEL_TASK_ROLES.length)
    .transform(() => MODEL_TASK_ROLES.length),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const ModelProfileDetailSchema = ModelProfileSummarySchema.extend({
  roles: z.preprocess(
    inheritAddedRoles,
    z.record(ModelTaskRoleSchema, ModelRolePublicConfigSchema),
  ),
});

export const ModelProfileListResponseSchema = z.object({
  activeProfileId: z.string().uuid().nullable(),
  environmentFallbackConfigured: z.boolean(),
  profiles: z.array(ModelProfileSummarySchema),
});

export const ModelProfileMutationResponseSchema = z.object({
  profile: ModelProfileDetailSchema,
  activeProfileId: z.string().uuid().nullable(),
});

export type ModelTaskRole = z.infer<typeof ModelTaskRoleSchema>;
export type ModelProviderProtocol = z.infer<typeof ModelProviderProtocolSchema>;
export type ModelRoleConfigInput = z.infer<typeof ModelRoleConfigInputSchema>;
export type ModelRolePublicConfig = z.infer<typeof ModelRolePublicConfigSchema>;
export type ModelProfileUpsert = z.infer<typeof ModelProfileUpsertSchema>;
export type ModelProfileSummary = z.infer<typeof ModelProfileSummarySchema>;
export type ModelProfileDetail = z.infer<typeof ModelProfileDetailSchema>;
