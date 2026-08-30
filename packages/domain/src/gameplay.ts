import { z } from 'zod';

import { NarrativeTurnSchema } from './game.js';

import {
  NarrativeFreedomSchema,
  NarrativeDetailSchema,
  PlayerInputModeSchema,
  RelationshipMetricsSchema,
} from './game.js';

const IdSchema = z.string().trim().min(1).max(200);

export const TelexMessageOriginSchema = z.enum(['player', 'reply', 'initiative']);
export const TelexDeliveryPhaseSchema = z.enum([
  'before_narration',
  'after_action',
  'after_narration',
]);

export const StoryCorrespondenceEventSchema = z.object({
  messageId: z.string().uuid(),
  characterId: IdSchema,
  characterName: z.string().min(1),
  direction: z.enum(['outgoing', 'incoming']),
  origin: TelexMessageOriginSchema,
  body: z.string().min(1).max(2000),
  phase: TelexDeliveryPhaseSchema,
  ordinal: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
});

export const HistoryBranchAvailabilitySchema = z.object({
  available: z.boolean(),
  sequence: z.number().int().nonnegative().nullable(),
  reason: z.string().nullable(),
});

export const UndoAvailabilitySchema = z.object({
  available: z.boolean(),
  kind: z.enum(['formal_turn', 'failed_attempt']).nullable(),
  resultId: z.string().nullable(),
  targetSequence: z.number().int().nonnegative().nullable(),
  reason: z.string().nullable(),
});

export const StoryHistoryEntrySchema = z.object({
  turnId: IdSchema.nullable(),
  sequence: z.number().int().nonnegative(),
  title: z.string().min(1),
  playerText: z.string(),
  inputMode: PlayerInputModeSchema.nullable(),
  freedom: NarrativeFreedomSchema.nullable(),
  detail: NarrativeDetailSchema.nullable(),
  narration: z.string().min(1),
  accepted: z.boolean(),
  rejectionReason: z.string().nullable(),
  channel: z.enum(['adventure', 'telex']),
  targetEntityId: IdSchema.nullable(),
  fromLocationId: IdSchema.nullable().default(null),
  toLocationId: IdSchema.nullable().default(null),
  locationPath: z.array(IdSchema).default([]),
  correspondenceEvents: z.array(StoryCorrespondenceEventSchema).default([]),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  branchAvailability: HistoryBranchAvailabilitySchema.default({
    available: false,
    sequence: null,
    reason: '该节点没有可用检查点。',
  }),
});

export const StoryHistoryResponseSchema = z.object({
  items: z.array(StoryHistoryEntrySchema),
  nextCursor: z.string().nullable(),
});

export const CurrentNarrativeResponseSchema = z.object({
  turn: NarrativeTurnSchema.nullable(),
  correspondenceEvents: z.array(StoryCorrespondenceEventSchema).default([]),
  undoAvailability: UndoAvailabilitySchema.default({
    available: false,
    kind: null,
    resultId: null,
    targetSequence: null,
    reason: '当前没有可撤销结果。',
  }),
});

export const StoryArchiveManifestSchema = z.object({
  schemaVersion: z.literal(1),
  sessionId: z.string().uuid(),
  worldId: IdSchema,
  worldVersion: z.string(),
  turnCount: z.number().int().nonnegative(),
  checksum: z.string().regex(/^[a-f0-9]{64}$/u),
  updatedAt: z.string().datetime(),
});

export const DossierSectionIdSchema = z.enum([
  'basic',
  'personality',
  'preferences',
  'background',
  'story',
]);

export const DossierUnlockRuleSchema = z.object({
  encounterRequired: z.boolean().default(true),
  interactionCount: z.number().int().nonnegative().default(0),
  minimumMetrics: RelationshipMetricsSchema.partial().default({}),
  requiredFactIds: z.array(IdSchema).default([]),
  requiredFlags: z.array(IdSchema).default([]),
});

export const DossierSectionSchema = z.object({
  id: DossierSectionIdSchema,
  title: z.string().min(1),
  content: z.string().min(1).max(30000),
  sourceHeadings: z.array(z.string().min(1)).min(1),
  unlock: DossierUnlockRuleSchema,
});

export const CharacterPreferenceRuleSchema = z.object({
  id: IdSchema,
  polarity: z.enum(['like', 'dislike']),
  label: z.string().min(1),
  concepts: z.array(z.string().min(1)).min(1),
  metricModifiers: RelationshipMetricsSchema.partial(),
});

export const TelexCharacterConfigSchema = z.object({
  available: z.boolean().default(false),
  number: z.string().min(1).nullable().default(null),
  stationName: z.string().min(1).nullable().default(null),
  minimumTrust: z.number().int().min(-100).max(100).default(0),
  responseDelayMin: z.number().int().min(0).max(20).default(0),
  responseDelayMax: z.number().int().min(0).max(20).default(3),
  responseStyle: z.string().default(''),
  busyRule: z.string().default('公务、授课、采访、旅行或休息时允许延迟回复。'),
});

export const CharacterDossierManifestSchema = z.object({
  schemaVersion: z.literal(1),
  characterId: IdSchema,
  sourceLoreId: IdSchema,
  displayName: z.string().min(1),
  roleLabel: z.string().min(1),
  initiallyUnlocked: z.boolean().default(false),
  attitudeWeights: RelationshipMetricsSchema.partial().default({}),
  sections: z.array(DossierSectionSchema).length(5),
  preferences: z.array(CharacterPreferenceRuleSchema).default([]),
  telex: TelexCharacterConfigSchema,
});

export const CharacterDossierCollectionSchema = z.object({
  schemaVersion: z.literal(1),
  dossiers: z.array(CharacterDossierManifestSchema).min(1),
});

export const CharacterAttitudeViewSchema = z.object({
  band: z.enum(['敌对', '戒备', '礼貌', '信任', '亲近', '深度信赖']),
  summary: z.string(),
  recentImpressions: z.array(z.string()).max(3),
});

export const PlayerDossierSectionSchema = z.object({
  id: DossierSectionIdSchema,
  title: z.string(),
  unlocked: z.boolean(),
  content: z.string().nullable(),
  hint: z.string().nullable(),
  unlockedAtTurn: z.number().int().nonnegative().nullable(),
});

export const PlayerCharacterSummarySchema = z.object({
  characterId: IdSchema,
  displayName: z.string(),
  roleLabel: z.string(),
  newlyUnlockedCount: z.number().int().nonnegative(),
  attitude: CharacterAttitudeViewSchema.nullable(),
  source: z.enum(['world', 'generated']).default('world'),
  tier: z.enum(['core', 'important', 'supporting', 'historical']).default('important'),
  profileLevel: z.enum(['full', 'lightweight']).default('full'),
  knownRelationshipCount: z.number().int().nonnegative().default(0),
});

export const PlayerCharacterListResponseSchema = z.object({
  characters: z.array(PlayerCharacterSummarySchema),
});

export const PlayerCharacterDossierSchema = PlayerCharacterSummarySchema.extend({
  sections: z.array(PlayerDossierSectionSchema),
  knownRelationships: z
    .array(
      z.object({
        id: z.string().uuid(),
        otherCharacterId: IdSchema,
        otherDisplayName: z.string(),
        kind: z.string(),
        label: z.string(),
        facts: z.array(z.string()),
      }),
    )
    .default([]),
  relatedEvents: z
    .array(
      z.object({
        id: z.string().uuid(),
        summary: z.string(),
        turnSequence: z.number().int().nonnegative(),
      }),
    )
    .default([]),
});

export const PlayerNotificationTypeSchema = z.enum([
  'dossier_unlocked',
  'dossier_section_unlocked',
  'attitude_changed',
  'telex_contact_unlocked',
  'telex_received',
  'character_created',
  'character_relationship_changed',
  'character_event_discovered',
  'location_discovered',
  'todo_created',
  'todo_updated',
  'todo_resolved',
  'todo_cancelled',
  'plot_task_completed',
  'plot_task_activated',
]);

export const PlayerNotificationSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  type: PlayerNotificationTypeSchema,
  title: z.string(),
  message: z.string(),
  entityId: IdSchema.nullable(),
  createdTurn: z.number().int().nonnegative(),
  readAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});

export const NotificationListResponseSchema = z.object({
  items: z.array(PlayerNotificationSchema),
  unreadCount: z.number().int().nonnegative(),
});

export const TelexContactSchema = z.object({
  characterId: IdSchema,
  displayName: z.string(),
  roleLabel: z.string(),
  number: z.string(),
  stationName: z.string(),
  acquiredAtTurn: z.number().int().nonnegative(),
  unreadCount: z.number().int().nonnegative(),
  canSendHere: z.boolean(),
  draft: z.string(),
});

export const TelexContactListResponseSchema = z.object({ contacts: z.array(TelexContactSchema) });

export const TelexMessageSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  characterId: IdSchema,
  direction: z.enum(['outgoing', 'incoming']),
  body: z.string().min(1).max(2000),
  status: z.enum(['sent', 'delivered']),
  sourceTurnId: z.string().uuid().nullable(),
  sentAtTurn: z.number().int().nonnegative(),
  replyToId: z.string().uuid().nullable(),
  origin: TelexMessageOriginSchema,
  phase: TelexDeliveryPhaseSchema,
  ordinal: z.number().int().nonnegative(),
  referencedFactIds: z.array(IdSchema).default([]),
  dispatchJobId: z.string().uuid().nullable(),
  readAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});

export const TelexMessageListResponseSchema = z.object({ messages: z.array(TelexMessageSchema) });
export const TelexDraftRequestSchema = z.object({ body: z.string().max(2000) });
export const TelexDraftSavedResponseSchema = z.object({ saved: z.literal(true) });
export const TelexSendRequestSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  freedom: NarrativeFreedomSchema.default(50),
  detail: NarrativeDetailSchema.default(65),
  idempotencyKey: z.string().trim().min(1).max(200),
});

export const TelexReplyPlanSchema = z.object({
  disposition: z.enum(['immediate', 'delayed', 'none']),
  delayTurns: z.number().int().min(0).max(20),
  rationale: z.string(),
});

export const TelexReplySchema = z.object({
  body: z.string().trim().min(1).max(2000),
  tone: z.string(),
  referencedFactIds: z.array(IdSchema).default([]),
});

export const CorrespondenceContextEntrySchema = z.object({
  id: IdSchema,
  source: z.enum([
    'dossier',
    'current_message',
    'thread',
    'knowledge_event',
    'memory',
    'open_thread',
    'state',
  ]),
  reason: z.string().min(1),
  content: z.string(),
  knownBy: z.array(IdSchema).default([]),
  mandatory: z.boolean(),
  estimatedTokens: z.number().int().nonnegative(),
});

export const CorrespondenceContextManifestSchema = z.object({
  characterId: IdSchema,
  entries: z.array(CorrespondenceContextEntrySchema),
  estimatedTokens: z.number().int().nonnegative(),
  budgetTokens: z.number().int().positive(),
});

export const TurnKnowledgeEventProposalSchema = z.object({
  summary: z.string().trim().min(1).max(2000),
  entityIds: z.array(IdSchema).default([]),
  factIds: z.array(IdSchema).default([]),
  tags: z.array(z.string().trim().min(1).max(100)).default([]),
  visibility: z.enum(['public', 'scene', 'protagonist']).default('scene'),
  fromLocationId: IdSchema.nullable().optional(),
  toLocationId: IdSchema.nullable().optional(),
  locationPath: z.array(IdSchema).optional(),
});

export const TurnKnowledgeEventSchema = TurnKnowledgeEventProposalSchema.extend({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  turnId: z.string().uuid(),
  turnSequence: z.number().int().nonnegative(),
  locationId: IdSchema.nullable(),
  plotIds: z.array(IdSchema).default([]),
  knownBy: z.array(IdSchema).default([]),
  source: z.enum(['rule', 'continuity']),
  createdAt: z.string().datetime(),
});

export const TelexInitiativeProposalSchema = z.object({
  characterId: IdSchema,
  purpose: z.string().trim().min(1).max(500),
  referencedFactIds: z.array(IdSchema).default([]),
  dedupeKey: z.string().trim().min(1).max(200),
});

export const TelexDispatchJobSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  characterId: IdSchema,
  kind: z.enum(['reply', 'initiative']),
  replyToMessageId: z.string().uuid().nullable(),
  triggerTurnId: z.string().uuid().nullable(),
  purpose: z.string().min(1),
  requiredFactIds: z.array(IdSchema).default([]),
  dueTurn: z.number().int().nonnegative(),
  dedupeKey: z.string().min(1),
  status: z.enum(['pending', 'completed', 'failed', 'cancelled']),
  attempts: z.number().int().nonnegative(),
  lastErrorCode: z.string().nullable(),
});

export const PendingCorrespondenceDeliverySchema = z.object({
  jobId: z.string().uuid().nullable(),
  messageId: z.string().uuid(),
  characterId: IdSchema,
  direction: z.literal('incoming'),
  origin: z.enum(['reply', 'initiative']),
  body: z.string().min(1).max(2000),
  replyToId: z.string().uuid().nullable(),
  phase: TelexDeliveryPhaseSchema.default('before_narration'),
  ordinal: z.number().int().nonnegative(),
  referencedFactIds: z.array(IdSchema).default([]),
});

export const SocialDynamicsProposalSchema = z.object({
  relationshipTargetId: IdSchema.nullable().default(null),
  deltas: RelationshipMetricsSchema.partial().default({}),
  matchedPreferenceIds: z.array(IdSchema).default([]),
  keyImpression: z.string().trim().max(300).nullable().default(null),
  grantTelexContact: z.boolean().default(false),
  rationale: z.string().default(''),
});

export type StoryHistoryEntry = z.infer<typeof StoryHistoryEntrySchema>;
export type StoryCorrespondenceEvent = z.infer<typeof StoryCorrespondenceEventSchema>;
export type HistoryBranchAvailability = z.infer<typeof HistoryBranchAvailabilitySchema>;
export type UndoAvailability = z.infer<typeof UndoAvailabilitySchema>;
export type StoryArchiveManifest = z.infer<typeof StoryArchiveManifestSchema>;
export type CharacterDossierManifest = z.infer<typeof CharacterDossierManifestSchema>;
export type PlayerCharacterDossier = z.infer<typeof PlayerCharacterDossierSchema>;
export type PlayerCharacterSummary = z.infer<typeof PlayerCharacterSummarySchema>;
export type CharacterPreferenceRule = z.infer<typeof CharacterPreferenceRuleSchema>;
export type CharacterAttitudeView = z.infer<typeof CharacterAttitudeViewSchema>;
export type PlayerNotification = z.infer<typeof PlayerNotificationSchema>;
export type TelexContact = z.infer<typeof TelexContactSchema>;
export type TelexMessage = z.infer<typeof TelexMessageSchema>;
export type TelexReplyPlan = z.infer<typeof TelexReplyPlanSchema>;
export type CorrespondenceContextManifest = z.infer<typeof CorrespondenceContextManifestSchema>;
export type TurnKnowledgeEvent = z.infer<typeof TurnKnowledgeEventSchema>;
export type TurnKnowledgeEventProposal = z.infer<typeof TurnKnowledgeEventProposalSchema>;
export type TelexInitiativeProposal = z.infer<typeof TelexInitiativeProposalSchema>;
export type TelexDispatchJob = z.infer<typeof TelexDispatchJobSchema>;
export type PendingCorrespondenceDelivery = z.infer<typeof PendingCorrespondenceDeliverySchema>;
export type SocialDynamicsProposal = z.infer<typeof SocialDynamicsProposalSchema>;
