import { z } from 'zod';

import {
  ActionIntentSchema,
  ActionResolutionSchema,
  EntityStateSchema,
  GameStateV4Schema,
  NarrativeFreedomSchema,
  NarrativeDetailSchema,
  NarrativeTurnSchema,
  PlayerInputModeSchema,
  QuestStateSchema,
  RelationshipMetricsSchema,
} from './game.js';
import { MemoryRecordSchema, OpenThreadProposalSchema } from './memory.js';
import { ModelTaskRoleSchema } from './model-profile.js';
import { TelexInitiativeProposalSchema, TurnKnowledgeEventProposalSchema } from './gameplay.js';
import { ApprovedLocationTransitionSchema } from './location.js';
import { BackgroundNpcNeedSchema } from './npc.js';

export const TravelConditionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('flag'),
    flag: z.string().min(1),
    equals: z.union([z.string(), z.number(), z.boolean()]),
  }),
  z.object({ type: z.literal('item'), itemId: z.string().min(1) }),
]);
export const TravelConnectionSchema = z.object({
  toLocationId: z.string().min(1),
  travelTurns: z.number().int().positive().default(1),
  conditions: z.array(TravelConditionSchema).default([]),
  blockedReason: z.string().min(1).optional(),
});
export const CampaignAreaSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  name: z.string().min(1),
  aliases: z.array(z.string().min(1)).default([]),
  initiallyOpen: z.boolean().default(true),
});
export const CampaignLocationSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  name: z.string().min(1),
  aliases: z.array(z.string().min(1)).default([]),
  scale: z
    .enum(['region', 'city', 'district', 'estate', 'building', 'room', 'venue'])
    .default('venue'),
  type: z.string().min(1).default('place'),
  parentLocationId: z.string().min(1).nullable().default(null),
  areaId: z.string().min(1).default('legacy'),
  isGate: z.boolean().default(false),
  ownerCharacterIds: z.array(z.string().min(1)).default([]),
  description: z.string().min(1),
  facilities: z.array(z.string().min(1)).default([]),
  initiallyKnown: z.boolean().default(false),
  connections: z.array(TravelConnectionSchema).default([]),
  defaultParticipantIds: z.array(z.string().min(1)).default([]),
  requiredLoreIds: z.array(z.string().min(1)).default([]),
  telexTerminal: z.boolean().default(false),
});
export const StoryConditionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('node_completed'), nodeId: z.string().min(1) }),
  z.object({ type: z.literal('at_location'), locationId: z.string().min(1) }),
  z.object({ type: z.literal('input_any'), keywords: z.array(z.string().min(1)).min(1) }),
  z.object({ type: z.literal('intent'), intent: ActionIntentSchema }),
  z.object({
    type: z.literal('flag'),
    flag: z.string().min(1),
    equals: z.union([z.string(), z.number(), z.boolean()]),
  }),
]);
export const StoryNodeSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  title: z.string().min(1),
  objective: z.string().min(1),
  locationIds: z.array(z.string().min(1)).min(1),
  participantIds: z.array(z.string().min(1)).default([]),
  requiredLoreIds: z.array(z.string().min(1)).default([]),
  prerequisites: z.array(StoryConditionSchema).default([]),
  completionConditions: z.array(StoryConditionSchema).default([]),
  nonBlocking: z.literal(true).default(true),
  initiativeContactIds: z.array(z.string().min(1)).default([]),
});

export const CampaignPlotTaskSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  track: z.enum(['mainline', 'side']).default('mainline'),
  title: z.string().min(1),
  objective: z.string().min(1),
  summary: z.string().default(''),
  storyNodeId: z.string().min(1),
  prerequisiteTaskIds: z.array(z.string().min(1)).default([]),
  completionConditions: z.array(StoryConditionSchema).default([]),
  requiredLoreIds: z.array(z.string().min(1)).default([]),
});

export const CampaignSceneSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  title: z.string().min(1),
  locationId: z.string().min(1),
  objective: z.string().min(1),
  participantIds: z.array(z.string().min(1)).default([]),
  requiredLoreIds: z.array(z.string().min(1)).default([]),
  advanceAtTurn: z.number().int().nonnegative().default(0),
  nextSceneId: z.string().min(1).nullable().default(null),
  telexTerminal: z.boolean().default(false),
  initiativeContactIds: z.array(z.string().min(1)).default([]),
});

export const CampaignManifestSchema = z.object({
  schemaVersion: z.literal(2),
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  title: z.string().min(1),
  summary: z.string().min(1),
  worldId: z.string().min(1),
  entrySceneId: z.string().min(1),
  chapterId: z.string().min(1),
  protagonist: EntityStateSchema,
  entities: z.array(EntityStateSchema),
  initialQuests: z.array(QuestStateSchema).default([]),
  relationshipTargets: z.array(z.string().min(1)).default([]),
  initialFacts: z.array(z.string().min(1)).default([]),
  initialKnowledge: z.array(z.string().min(1)).default([]),
  areas: z.array(CampaignAreaSchema).default([]),
  locations: z.array(CampaignLocationSchema).min(1),
  storyNodes: z.array(StoryNodeSchema).min(1),
  plotTasks: z.array(CampaignPlotTaskSchema).default([]),
  scenes: z.array(CampaignSceneSchema).min(1),
});

export const CampaignSummarySchema = CampaignManifestSchema.pick({
  id: true,
  title: true,
  summary: true,
}).extend({
  worldVersion: z.string(),
  available: z.boolean().default(true),
});
export const CampaignListResponseSchema = z.object({ campaigns: z.array(CampaignSummarySchema) });

export const IntentProposalSchema = z.object({
  intent: ActionIntentSchema,
  targetEntityIds: z.array(z.string()).default([]),
  confidence: z.number().min(0).max(1),
  ambiguity: z.string().nullable().default(null),
  targetLocationId: z.string().min(1).nullable().optional().default(null),
  backgroundNpcNeeds: z.array(BackgroundNpcNeedSchema).max(8).default([]),
});

export const StoryDirectiveDeclarationSchema = z.object({
  kind: z.enum([
    'character_action',
    'movement',
    'public_event',
    'immediate_result',
    'entity_introduction',
    'plot_direction',
  ]),
  description: z.string().min(1),
  targetEntityIds: z.array(z.string().min(1)).default([]),
  targetLocationId: z.string().min(1).nullable().default(null),
  core: z.boolean().default(true),
});
export const StoryDirectiveProposalSchema = z.object({
  primaryIntent: ActionIntentSchema,
  targetEntityIds: z.array(z.string()).default([]),
  targetLocationId: z.string().min(1).nullable().default(null),
  declarations: z.array(StoryDirectiveDeclarationSchema).min(1),
  unresolvedLocationMentions: z.array(z.string().trim().min(1).max(200)).default([]),
  confidence: z.number().min(0).max(1),
  ambiguity: z.string().nullable().default(null),
  backgroundNpcNeeds: z.array(BackgroundNpcNeedSchema).max(8).default([]),
});

export const StoryNarrationBeatSchema = z.object({
  declarationIndex: z.number().int().nonnegative(),
  kind: StoryDirectiveDeclarationSchema.shape.kind,
  description: z.string().trim().min(1).max(4000),
  risk: z.enum(['high', 'medium', 'low']).default('low'),
});
export const StoryNarrationContractSchema = z.object({
  sourceText: z.string().trim().min(1).max(4000),
  requiredBeats: z.array(StoryNarrationBeatSchema).max(20),
  excludedBeats: z.array(StoryNarrationBeatSchema).max(20),
  continuationPolicy: z.string().trim().min(1).max(1000),
});

export const RuleDecisionSchema = z.object({
  resolution: ActionResolutionSchema,
  nextState: GameStateV4Schema,
  requiresSoftRules: z.boolean().default(false),
  forceDirector: z.boolean().default(false),
});

export const ContextEntrySchema = z.object({
  id: z.string().min(1),
  source: z.enum([
    'state',
    'rule',
    'lore',
    'memory',
    'thread',
    'recent',
    'director',
    'npc',
    'correspondence',
  ]),
  reason: z.string().min(1),
  estimatedTokens: z.number().int().nonnegative(),
  mandatory: z.boolean(),
  content: z.string(),
});
export const ContextManifestSchema = z.object({
  entries: z.array(ContextEntrySchema),
  estimatedTokens: z.number().int().nonnegative(),
  budgetTokens: z.number().int().positive(),
});

export const TurnExecutionStatusSchema = z.enum([
  'received',
  'parsing',
  'resolving',
  'retrieving',
  'generating',
  'validating',
  'completed',
  'clarification_required',
  'retryable_failed',
  'rejected',
  'stale',
  'cancelled',
]);
export const TurnAttemptSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  idempotencyKey: z.string().min(1).max(200),
  playerText: z.string().trim().min(1).max(4000),
  inputMode: PlayerInputModeSchema.default('action'),
  freedom: NarrativeFreedomSchema.default(50),
  detail: NarrativeDetailSchema.default(50),
  channel: z.enum(['adventure', 'telex']).default('adventure'),
  targetEntityId: z.string().min(1).nullable().default(null),
  expectedRevision: z.number().int().nonnegative(),
  status: TurnExecutionStatusSchema,
  stageLabel: z.string(),
  turnId: z.string().uuid().nullable(),
  errorCode: z.string().nullable(),
  errorDetail: z.string().nullable(),
  executionStartedAt: z.string().datetime().nullable().default(null),
  executionDeadlineAt: z.string().datetime().nullable().default(null),
  activeNodeId: z.string().nullable().default(null),
  activeRole: ModelTaskRoleSchema.nullable().default(null),
  activeCallStartedAt: z.string().datetime().nullable().default(null),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const ModelCallSummarySchema = z.object({
  role: ModelTaskRoleSchema,
  model: z.string(),
  durationMs: z.number().int().nonnegative(),
  promptTokens: z.number().int().nonnegative().nullable(),
  completionTokens: z.number().int().nonnegative().nullable(),
  finishReason: z.string().nullable().default(null),
  returnedFields: z.array(z.string()).default([]),
  status: z.enum(['completed', 'failed', 'skipped']),
  errorCode: z.string().nullable(),
  errorDetail: z.string().nullable().default(null),
  checkpointNodeId: z.string().nullable().optional(),
  retryOrdinal: z.number().int().nonnegative().optional(),
  modelSource: z.enum(['primary', 'fallback', 'checkpoint']).optional(),
  inputHash: z.string().nullable().optional(),
  outputHash: z.string().nullable().optional(),
  failureClass: z
    .enum([
      'model_transport',
      'model_output',
      'rule_conflict',
      'input_clarification',
      'state_stale',
      'internal',
    ])
    .nullable()
    .optional(),
  provider: z.string().nullable().optional(),
  endpoint: z.string().nullable().optional(),
  statusCode: z.number().int().nullable().optional(),
  upstreamType: z.string().nullable().optional(),
  upstreamCode: z.string().nullable().optional(),
  upstreamMessage: z.string().nullable().optional(),
  requestId: z.string().nullable().optional(),
  retryAfterMs: z.number().int().nonnegative().nullable().optional(),
  inputTokenEstimate: z.number().int().nonnegative().nullable().optional(),
  outputTokenLimit: z.number().int().nonnegative().nullable().optional(),
  contextWindow: z.number().int().nonnegative().nullable().optional(),
  contextTrimmedEntries: z.array(z.string()).optional(),
});

export const AttemptFailureClassSchema = z.enum([
  'model_transport',
  'model_output',
  'rule_conflict',
  'input_clarification',
  'state_stale',
  'internal',
]);

export const AttemptStageCheckpointSchema = z.object({
  attemptId: z.string().uuid(),
  nodeId: z.string().min(1),
  stage: z.enum(['intent', 'resolution', 'planning', 'narrative', 'validation']),
  role: ModelTaskRoleSchema.nullable(),
  status: z.enum(['validated', 'failed', 'invalidated']),
  inputHash: z.string().min(1),
  contextHash: z.string().min(1),
  upstreamHash: z.string().min(1),
  stateRevision: z.number().int().nonnegative(),
  timelineGeneration: z.number().int().nonnegative(),
  schemaVersion: z.string().min(1),
  artifactJson: z.unknown(),
  artifactHash: z.string().min(1),
  modelConfigSnapshotId: z.string().nullable(),
});

export const AttemptRecoveryFailureSchema = z.object({
  id: z.string().uuid(),
  attemptId: z.string().uuid(),
  checkpointNodeId: z.string().nullable(),
  failedRole: ModelTaskRoleSchema.nullable(),
  failedStage: z.string().nullable(),
  failureClass: AttemptFailureClassSchema,
  errorCode: z.string(),
  errorDetail: z.string(),
  retryableAtCheckpoint: z.boolean(),
  reusableCheckpointCount: z.number().int().nonnegative(),
  retryOrdinal: z.number().int().nonnegative(),
  resolvedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});

export const ModelCallDiagnosticSchema = ModelCallSummarySchema.extend({
  id: z.string().uuid(),
  totalTokens: z.number().int().nonnegative().nullable(),
  createdAt: z.string().datetime(),
});

export const TurnAttemptDiagnosticsResponseSchema = z.object({
  attemptId: z.string().uuid(),
  status: TurnExecutionStatusSchema,
  stageLabel: z.string(),
  errorCode: z.string().nullable(),
  errorDetail: z.string().nullable(),
  executionStartedAt: z.string().datetime().nullable().default(null),
  executionDeadlineAt: z.string().datetime().nullable().default(null),
  activeNodeId: z.string().nullable().default(null),
  activeRole: ModelTaskRoleSchema.nullable().default(null),
  activeCallStartedAt: z.string().datetime().nullable().default(null),
  calls: z.array(ModelCallDiagnosticSchema),
});

export const AttemptRecoverySchema = z.object({
  attemptId: z.string().uuid(),
  failureId: z.string().uuid().nullable(),
  failureClass: AttemptFailureClassSchema.nullable(),
  failedRole: ModelTaskRoleSchema.nullable(),
  failedStage: z.string().nullable(),
  retryable: z.boolean(),
  reusableCheckpointCount: z.number().int().nonnegative(),
  rerunRoles: z.array(ModelTaskRoleSchema),
  primaryModel: z.string().nullable(),
  fallbackModel: z.string().nullable(),
  failures: z.array(AttemptRecoveryFailureSchema).default([]),
});

export const BlockedContinuityDraftResponseSchema = z.object({
  attemptId: z.string().uuid(),
  narration: z.string().min(1),
  hardConflicts: z.array(z.string().min(1)).min(1),
  createdAt: z.string().datetime(),
});

export const RelationshipBandSchema = z.enum(['敌对', '戒备', '礼貌', '信任', '亲近', '深度信赖']);
export const PlayerRelationshipViewSchema = z.object({
  targetId: z.string(),
  targetName: z.string(),
  dimensions: z.object({
    affection: RelationshipBandSchema,
    privateTrust: RelationshipBandSchema,
    politicalCompatibility: RelationshipBandSchema,
    boundaryRespect: RelationshipBandSchema,
    sharedResponsibility: RelationshipBandSchema,
  }),
  recentFacts: z.array(z.string()),
});

export const PlayerSessionStateSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  status: z.enum(['active', 'archived', 'setup_required']),
  worldId: z.string(),
  worldVersion: z.string(),
  campaignId: z.string(),
  modelProfileId: z.string().uuid().nullable(),
  modelProfileName: z.string().nullable(),
  revision: z.number().int().nonnegative(),
  currentScene: CampaignSceneSchema,
  state: z.object({
    locationId: z.string().nullable(),
    locationName: z.string(),
    worldTime: GameStateV4Schema.shape.worldTime,
    player: EntityStateSchema,
    presentCharacters: z.array(EntityStateSchema),
    inventory: GameStateV4Schema.shape.inventory,
    reachableLocations: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          areaId: z.string().default('legacy'),
          areaName: z.string().default(''),
          isGate: z.boolean().default(false),
          travelTurns: z.number().int().positive(),
          source: z.enum(['world', 'generated']).default('world'),
          parentLocationId: z.string().nullable().default(null),
          path: z.array(z.string()).default([]),
          accessible: z.boolean().default(true),
          blockedReason: z.string().nullable().default(null),
        }),
      )
      .default([]),
    storyOpportunities: z
      .array(
        z.object({
          id: z.string(),
          title: z.string(),
          objective: z.string(),
          status: z.enum(['available', 'active']),
          nonBlocking: z.literal(true),
        }),
      )
      .default([]),
    quests: z.array(QuestStateSchema),
    relationships: z.array(PlayerRelationshipViewSchema),
    knownFacts: z.array(z.string()),
  }),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  lineage: z
    .object({
      parentSessionId: z.string().uuid(),
      branchFromSequence: z.number().int().nonnegative(),
      branchAnchorType: z.enum(['story', 'memory', 'thread']),
      branchAnchorId: z.string(),
    })
    .nullable()
    .default(null),
});

export const CreateSessionRequestSchema = z.object({
  title: z.string().trim().min(1).max(100),
  campaignId: z.string().min(1),
  modelProfileId: z.string().uuid(),
});
export const RenameSessionRequestSchema = z.object({ title: z.string().trim().min(1).max(100) });
export const DuplicateSessionRequestSchema = z.object({ title: z.string().trim().min(1).max(100) });
export const UndoSessionRequestSchema = z.object({
  idempotencyKey: z.string().trim().min(1).max(200),
  expectedRevision: z.number().int().nonnegative(),
  resultType: z.enum(['formal_turn', 'failed_attempt']),
  resultId: z.string().min(1),
});
export const UndoSessionResultSchema = z.object({
  sessionId: z.string().uuid(),
  kind: z.enum(['formal_turn', 'failed_attempt']),
  restoredSequence: z.number().int().nonnegative(),
  undoneResultId: z.string(),
});
export const BranchAnchorSchema = z.object({
  type: z.enum(['story', 'memory', 'thread']),
  id: z.string().min(1),
});
export const CreateSessionBranchRequestSchema = z.object({
  idempotencyKey: z.string().trim().min(1).max(200),
  anchor: BranchAnchorSchema,
  title: z.string().trim().min(1).max(100),
  modelProfileId: z.string().uuid(),
  view: z.enum(['player', 'author']).default('player'),
});
export const SessionCheckpointSchema = z.object({
  sequence: z.number().int().nonnegative(),
  turnId: z.string().uuid().nullable(),
  schemaVersion: z.literal(1),
  checksum: z.string().regex(/^[a-f0-9]{64}$/u),
  status: z.enum(['pending', 'sealed']),
});
export const ChangeSessionProfileRequestSchema = z.object({ modelProfileId: z.string().uuid() });
export const SubmitActionRequestSchema = z.object({
  text: z.string().trim().min(1).max(4000),
  inputMode: PlayerInputModeSchema.default('action'),
  freedom: NarrativeFreedomSchema.default(50),
  detail: NarrativeDetailSchema.default(50),
  idempotencyKey: z.string().trim().min(1).max(200),
});
export const RegenerateTurnRequestSchema = SubmitActionRequestSchema.omit({
  idempotencyKey: true,
});
export const TurnAttemptAcceptedSchema = z.object({
  attemptId: z.string().uuid(),
  status: TurnExecutionStatusSchema,
});
export const TurnListResponseSchema = z.object({
  turns: z.array(NarrativeTurnSchema),
  nextCursor: z.string().nullable(),
});

export const ModelEndpointConsentStatusSchema = z.object({
  profileId: z.string().uuid(),
  endpointFingerprint: z.string(),
  endpoints: z.array(z.string().url()),
  required: z.boolean(),
  consentedAt: z.string().datetime().nullable(),
});
export const ConfirmModelEndpointConsentSchema = z.object({
  endpointFingerprint: z.string().min(1),
  accepted: z.literal(true),
});

export const ContinuityFindingCategorySchema = z.enum([
  'resolution_contradiction',
  'canonical_contradiction',
  'knowledge_boundary_violation',
  'presence_or_location_contradiction',
  'player_agency_violation',
  'persistent_state_contradiction',
]);
export const ContinuityFindingSchema = z.object({
  category: ContinuityFindingCategorySchema,
  message: z.string().trim().min(1).max(1000),
  narrationQuote: z.string().trim().min(1).max(500),
  evidenceEntryIds: z.array(z.string().trim().min(1).max(300)).min(1).max(8),
});
export const ContinuityReportSchema = z.object({
  findings: z.array(ContinuityFindingSchema).max(20).default([]),
  storyCoverage: z
    .array(
      z.object({
        declarationIndex: z.number().int().nonnegative(),
        narrationQuote: z.string().trim().min(1).max(500),
      }),
    )
    .max(20)
    .default([]),
  knowledgeEvents: z.array(TurnKnowledgeEventProposalSchema).default([]),
});
export const StoryCoverageAssessmentSchema = z.object({
  declarationIndex: z.number().int().nonnegative(),
  status: z.enum(['exact', 'semantic', 'missing', 'uncertain']),
  risk: z.enum(['high', 'medium', 'low']).default('low'),
  narrationQuote: z.string().trim().max(500).nullable().default(null),
  evidenceQuotes: z.array(z.string().trim().max(500)).max(8).default([]),
  confidence: z.number().min(0).max(1).default(0),
  rationale: z.string().trim().max(1000).default(''),
});
export const StoryCoverageReportSchema = z.object({
  assessments: z.array(StoryCoverageAssessmentSchema).max(20).default([]),
});
export const SoftRuleProposalSchema = z.object({
  relationshipTargetId: z.string().nullable().default(null),
  deltas: RelationshipMetricsSchema.partial().default({}),
  rationale: z.string().default(''),
});
export const DirectorProposalSchema = z.object({
  focus: z.string(),
  tone: z.string(),
  avoid: z.array(z.string()).default([]),
  telexInitiatives: z.array(TelexInitiativeProposalSchema).max(2).default([]),
  npcCreationNeeds: z
    .array(
      z.object({
        temporaryLabel: z.string().min(1),
        suggestedName: z.string().nullable().default(null),
        plotFunction: z.string().min(1),
        sceneId: z.string().min(1),
        recurring: z.boolean(),
        identityRequirements: z.array(z.string()).default([]),
        reason: z.string().min(1),
        evidenceEntryIds: z.array(z.string().min(1)).min(1),
      }),
    )
    .max(2)
    .default([]),
  backgroundNpcNeeds: z.array(BackgroundNpcNeedSchema).max(8).default([]),
  locationNeeds: z
    .array(
      z.object({
        temporaryLabel: z.string().min(1),
        suggestedName: z.string().nullable().default(null),
        storyFunction: z.string().min(1),
        parentLocationId: z.string().min(1),
        recurring: z.boolean(),
        reason: z.string().min(1),
        evidenceEntryIds: z.array(z.string().min(1)).min(1),
      }),
    )
    .max(2)
    .default([]),
  autonomousMovements: z.array(ApprovedLocationTransitionSchema).max(4).default([]),
});
export const RetrievalProposalSchema = z.object({
  selectedIds: z.array(z.string()).default([]),
  rationale: z.string().default(''),
});
export const MemorySummaryProposalSchema = z.object({
  title: z.string().min(1).max(200),
  summary: z.string().min(1).max(4000),
  importantFactIds: z.array(z.string()).default([]),
});
export const MemoryExtractionResultSchema = z.object({
  memories: z
    .array(
      MemoryRecordSchema.omit({
        id: true,
        sessionId: true,
        sourceTurnId: true,
        sourceTurnSequence: true,
        stateRevision: true,
        createdAt: true,
        updatedAt: true,
      }),
    )
    .default([]),
  todoCandidates: z.array(OpenThreadProposalSchema).default([]),
});

export const SaveArchiveManifestSchema = z.object({
  format: z.literal('aipowered-trpg-save'),
  version: z.union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(5),
    z.literal(6),
    z.literal(7),
  ]),
  exportedAt: z.string().datetime(),
  worldId: z.string(),
  worldVersion: z.string(),
  worldChecksum: z.string(),
  campaignId: z.string(),
  preferredProfile: z
    .object({ id: z.string().uuid(), name: z.string(), endpointFingerprint: z.string() })
    .nullable(),
});
export const SaveArchiveSchema = z.object({
  manifest: SaveArchiveManifestSchema,
  payload: z.record(z.string(), z.unknown()),
});
export const SaveImportResultSchema = z.object({
  sessionId: z.string().uuid(),
  title: z.string(),
  status: z.enum(['active', 'setup_required']),
});

export type CampaignManifest = z.infer<typeof CampaignManifestSchema>;
export type CampaignArea = z.infer<typeof CampaignAreaSchema>;
export type CampaignScene = z.infer<typeof CampaignSceneSchema>;
export type CampaignLocation = z.infer<typeof CampaignLocationSchema>;
export type StoryNode = z.infer<typeof StoryNodeSchema>;
export type CampaignPlotTask = z.infer<typeof CampaignPlotTaskSchema>;
export type IntentProposal = z.infer<typeof IntentProposalSchema>;
export type StoryDirectiveProposal = z.infer<typeof StoryDirectiveProposalSchema>;
export type StoryNarrationContract = z.infer<typeof StoryNarrationContractSchema>;
export type StoryCoverageAssessment = z.infer<typeof StoryCoverageAssessmentSchema>;
export type StoryCoverageReport = z.infer<typeof StoryCoverageReportSchema>;
export type ContextManifest = z.infer<typeof ContextManifestSchema>;
export type TurnAttempt = z.infer<typeof TurnAttemptSchema>;
export type PlayerSessionState = z.infer<typeof PlayerSessionStateSchema>;
export type ModelCallSummary = z.infer<typeof ModelCallSummarySchema>;
export type ModelCallDiagnostic = z.infer<typeof ModelCallDiagnosticSchema>;
export type TurnAttemptDiagnosticsResponse = z.infer<typeof TurnAttemptDiagnosticsResponseSchema>;
export type AttemptFailureClass = z.infer<typeof AttemptFailureClassSchema>;
export type AttemptStageCheckpoint = z.infer<typeof AttemptStageCheckpointSchema>;
export type AttemptRecoveryFailure = z.infer<typeof AttemptRecoveryFailureSchema>;
export type AttemptRecovery = z.infer<typeof AttemptRecoverySchema>;
export type ContinuityFindingCategory = z.infer<typeof ContinuityFindingCategorySchema>;
export type ContinuityFinding = z.infer<typeof ContinuityFindingSchema>;
export type ContinuityReport = z.infer<typeof ContinuityReportSchema>;
export type BlockedContinuityDraftResponse = z.infer<typeof BlockedContinuityDraftResponseSchema>;
export type SaveImportResult = z.infer<typeof SaveImportResultSchema>;
export type UndoSessionResult = z.infer<typeof UndoSessionResultSchema>;
export type BranchAnchor = z.infer<typeof BranchAnchorSchema>;
