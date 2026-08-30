import { z } from 'zod';

export const MemoryLayerSchema = z.enum(['authoritative', 'episodic', 'semantic', 'director']);
export const MemoryKindSchema = z.enum(['fact', 'event', 'clue', 'relationship', 'summary']);
export const MemoryTruthStatusSchema = z.enum([
  'established',
  'reported',
  'inferred',
  'planned',
  'superseded',
]);
export const MemoryVisibilitySchema = z.enum(['public', 'protagonist', 'restricted', 'author']);
export const OpenThreadKindSchema = z.enum(['event', 'hook', 'foreshadowing', 'promise', 'plan']);
export const OpenThreadStatusSchema = z.enum(['open', 'resolved', 'cancelled', 'expired']);

const IdSchema = z.string().trim().min(1).max(160);
const StringListSchema = z.array(IdSchema).default([]);

export const ThreadActivationRuleSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('entity'), entityIds: z.array(IdSchema).min(1) }),
  z.object({ type: z.literal('keyword'), keywords: z.array(IdSchema).min(1) }),
  z.object({ type: z.literal('location'), locationIds: z.array(IdSchema).min(1) }),
  z.object({ type: z.literal('worldTime'), atOrAfter: z.string().min(1) }),
  z.object({ type: z.literal('turn'), atOrAfter: z.number().int().nonnegative() }),
  z.object({ type: z.literal('flag'), flag: IdSchema, equals: z.unknown() }),
  z.object({ type: z.literal('quest'), questId: IdSchema, status: z.string().min(1) }),
  z.object({ type: z.literal('plot'), plotId: IdSchema }),
  z.object({ type: z.literal('semantic'), description: z.string().trim().min(1).max(1000) }),
]);

export const ThreadCompletionRuleSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('flag'), flag: IdSchema, equals: z.unknown() }),
  z.object({ type: z.literal('quest'), questId: IdSchema, status: z.string().min(1) }),
  z.object({ type: z.literal('turn'), atOrAfter: z.number().int().nonnegative() }),
  z.object({ type: z.literal('evidence'), description: z.string().trim().min(1).max(1000) }),
  z.object({ type: z.literal('model'), description: z.string().trim().min(1).max(1000) }),
]);

export const OpenThreadSchema = z.object({
  id: IdSchema,
  sessionId: IdSchema,
  title: z.string().trim().min(1).max(200),
  summary: z.string().trim().min(1).max(4000),
  kind: OpenThreadKindSchema,
  importance: z.number().int().min(1).max(5),
  source: z.string().trim().min(1).max(300),
  entityIds: StringListSchema,
  locationIds: StringListSchema,
  plotIds: StringListSchema,
  tags: StringListSchema,
  visibility: MemoryVisibilitySchema,
  knownBy: StringListSchema,
  activationRules: z.array(ThreadActivationRuleSchema).default([]),
  completionRules: z.array(ThreadCompletionRuleSchema).default([]),
  sourceTurnId: IdSchema.nullable().default(null),
  sourceTurnSequence: z.number().int().nonnegative().nullable().default(null),
  stateRevision: z.number().int().nonnegative(),
  resolvedTurnId: IdSchema.nullable().default(null),
  resolvedTurnSequence: z.number().int().nonnegative().nullable().default(null),
  historicalMemoryId: IdSchema.nullable().default(null),
  dedupeKey: z.string().trim().min(1).max(300),
  status: OpenThreadStatusSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const MemoryRecordSchema = z.object({
  id: IdSchema,
  sessionId: IdSchema,
  layer: MemoryLayerSchema,
  kind: MemoryKindSchema,
  truthStatus: MemoryTruthStatusSchema,
  visibility: MemoryVisibilitySchema,
  title: z.string().trim().min(1).max(200),
  summary: z.string().trim().min(1).max(4000),
  content: z.string().trim().min(1).max(20000),
  importance: z.number().int().min(1).max(5),
  entityIds: StringListSchema,
  locationIds: StringListSchema,
  plotIds: StringListSchema,
  tags: StringListSchema,
  knownBy: StringListSchema,
  sourceTurnId: IdSchema.nullable().default(null),
  sourceTurnSequence: z.number().int().nonnegative().nullable().default(null),
  stateRevision: z.number().int().nonnegative(),
  supersededById: IdSchema.nullable().default(null),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const MemoryLinkSchema = z.object({
  id: IdSchema,
  sessionId: IdSchema,
  sourceType: z.enum(['thread', 'memory']),
  sourceId: IdSchema,
  targetType: z.enum(['thread', 'memory', 'turn', 'entity', 'telex_message']),
  targetId: IdSchema,
  relation: z.enum(['resolved_by', 'derived_from', 'supersedes', 'involves']),
  createdAt: z.string().datetime(),
});

export const OpenThreadProposalSchema = OpenThreadSchema.pick({
  title: true,
  summary: true,
  kind: true,
  importance: true,
  source: true,
  entityIds: true,
  locationIds: true,
  plotIds: true,
  tags: true,
  visibility: true,
  knownBy: true,
  activationRules: true,
  completionRules: true,
  dedupeKey: true,
}).extend({ confidence: z.number().min(0).max(1) });

export const ThreadResolutionProposalSchema = z.object({
  threadId: IdSchema,
  status: z.enum(['resolved', 'cancelled', 'expired']),
  expectedStateRevision: z.number().int().nonnegative(),
  evidenceTurnIds: z.array(IdSchema).min(1),
  resolvedTurnId: IdSchema,
  resolvedTurnSequence: z.number().int().nonnegative(),
  resultSummary: z.string().trim().min(1).max(4000),
  participants: StringListSchema,
  confidence: z.number().min(0).max(1),
  evidenceQuotes: z
    .array(z.object({ turnId: IdSchema, quote: z.string().trim().min(1).max(2000) }))
    .optional(),
});

export const TodoResolutionResultSchema = z.object({
  resolutions: z.array(
    z.object({
      threadId: IdSchema,
      status: z.enum(['resolved', 'cancelled', 'expired']),
      evidenceTurnIds: z.array(IdSchema).min(1),
      evidenceQuotes: z
        .array(z.object({ turnId: IdSchema, quote: z.string().trim().min(1) }))
        .default([]),
      resultSummary: z.string().trim().min(1).max(4000),
      participants: StringListSchema,
      confidence: z.number().min(0).max(1),
    }),
  ),
});

export const TodoRecallResultSchema = z.object({
  matches: z
    .array(
      z.object({
        threadId: IdSchema,
        confidence: z.number().min(0).max(1),
        reason: z.string().trim().min(1).max(1000),
      }),
    )
    .default([]),
});

export const MemorySectionSchema = z.enum(['pending', 'history', 'relationship', 'clue', 'all']);
export const MemoryViewSchema = z.enum(['player', 'author']);

export const MemoryViewItemSchema = z.object({
  id: IdSchema,
  itemType: z.enum(['thread', 'memory']),
  section: MemorySectionSchema,
  title: z.string(),
  summary: z.string(),
  content: z.string().nullable().default(null),
  kind: z.string(),
  layer: MemoryLayerSchema.nullable().default(null),
  truthStatus: MemoryTruthStatusSchema.nullable().default(null),
  status: OpenThreadStatusSchema.nullable().default(null),
  visibility: MemoryVisibilitySchema,
  importance: z.number().int().min(1).max(5),
  entityIds: z.array(z.string()),
  locationIds: z.array(z.string()).default([]),
  tags: z.array(z.string()),
  sourceTurnId: z.string().nullable(),
  sourceTurnSequence: z.number().int().nonnegative().nullable(),
  activationHints: z.array(z.string()).default([]),
  links: z.array(MemoryLinkSchema).default([]),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  branchAvailability: z
    .object({
      available: z.boolean(),
      sequence: z.number().int().nonnegative().nullable(),
      reason: z.string().nullable(),
    })
    .default({ available: false, sequence: null, reason: '该节点没有可用检查点。' }),
});

export const MemoryListResponseSchema = z.object({
  items: z.array(MemoryViewItemSchema),
  nextCursor: z.string().nullable(),
});

export const SessionSummarySchema = z.object({
  id: IdSchema,
  worldId: IdSchema,
  title: z.string(),
  status: z.enum(['active', 'archived', 'setup_required']),
  updatedAt: z.string().datetime(),
  lineage: z
    .object({
      parentSessionId: IdSchema,
      branchFromSequence: z.number().int().nonnegative(),
    })
    .nullable()
    .default(null),
});

export const SessionListResponseSchema = z.object({ sessions: z.array(SessionSummarySchema) });

export const AuthorStatusResponseSchema = z.object({
  configured: z.boolean(),
  unlocked: z.boolean(),
  available: z.boolean(),
  expiresAt: z.string().datetime().nullable(),
});

export type MemoryLayer = z.infer<typeof MemoryLayerSchema>;
export type MemoryKind = z.infer<typeof MemoryKindSchema>;
export type MemoryTruthStatus = z.infer<typeof MemoryTruthStatusSchema>;
export type MemoryVisibility = z.infer<typeof MemoryVisibilitySchema>;
export type OpenThreadKind = z.infer<typeof OpenThreadKindSchema>;
export type OpenThreadStatus = z.infer<typeof OpenThreadStatusSchema>;
export type ThreadActivationRule = z.infer<typeof ThreadActivationRuleSchema>;
export type ThreadCompletionRule = z.infer<typeof ThreadCompletionRuleSchema>;
export type OpenThread = z.infer<typeof OpenThreadSchema>;
export type MemoryRecord = z.infer<typeof MemoryRecordSchema>;
export type MemoryLink = z.infer<typeof MemoryLinkSchema>;
export type OpenThreadProposal = z.infer<typeof OpenThreadProposalSchema>;
export type ThreadResolutionProposal = z.infer<typeof ThreadResolutionProposalSchema>;
export type TodoResolutionResult = z.infer<typeof TodoResolutionResultSchema>;
export type TodoRecallResult = z.infer<typeof TodoRecallResultSchema>;
export type MemoryViewItem = z.infer<typeof MemoryViewItemSchema>;
export type MemoryListResponse = z.infer<typeof MemoryListResponseSchema>;
export type SessionSummary = z.infer<typeof SessionSummarySchema>;
