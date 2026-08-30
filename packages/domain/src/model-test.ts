import { z } from 'zod';

import { MODEL_TASK_ROLES, ModelTaskRoleSchema } from './model-profile.js';

export const ModelTestModeSchema = z.enum(['text', 'structured']);

export const ModelRoleTestResponseSchema = z.object({
  ok: z.boolean(),
  role: ModelTaskRoleSchema,
  mode: ModelTestModeSchema,
  status: z.enum(['completed', 'failed']),
  model: z.string().min(1),
  durationMs: z.number().int().nonnegative(),
  promptTokens: z.number().int().nonnegative().nullable(),
  completionTokens: z.number().int().nonnegative().nullable(),
  totalTokens: z.number().int().nonnegative().nullable(),
  finishReason: z.string().nullable(),
  returnedFields: z.array(z.string()),
  errorCode: z.string().nullable(),
  detail: z.string().nullable(),
  testedAt: z.string().datetime(),
});

export const ModelSimulationStepSchema = z.object({
  role: ModelTaskRoleSchema,
  mode: ModelTestModeSchema,
  status: z.enum(['completed', 'failed']),
  model: z.string().min(1),
  durationMs: z.number().int().nonnegative(),
  promptTokens: z.number().int().nonnegative().nullable(),
  completionTokens: z.number().int().nonnegative().nullable(),
  totalTokens: z.number().int().nonnegative().nullable(),
  finishReason: z.string().nullable(),
  returnedFields: z.array(z.string()),
  errorCode: z.string().nullable(),
  detail: z.string().nullable(),
});

export const ModelProfileSimulationResponseSchema = z.object({
  profileId: z.string().uuid(),
  ok: z.boolean(),
  durationMs: z.number().int().nonnegative(),
  testedAt: z.string().datetime(),
  steps: z.array(ModelSimulationStepSchema).length(MODEL_TASK_ROLES.length),
});

export type ModelTestMode = z.infer<typeof ModelTestModeSchema>;
export type ModelRoleTestResponse = z.infer<typeof ModelRoleTestResponseSchema>;
export type ModelSimulationStep = z.infer<typeof ModelSimulationStepSchema>;
export type ModelProfileSimulationResponse = z.infer<typeof ModelProfileSimulationResponseSchema>;
