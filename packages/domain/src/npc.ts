import { z } from 'zod';

const IdSchema = z.string().trim().min(1).max(200);

export const CharacterTierSchema = z.enum(['core', 'important', 'supporting', 'historical']);
export const CharacterSourceSchema = z.enum(['world', 'generated']);
export const CharacterProfileLevelSchema = z.enum(['full', 'lightweight']);

export const CharacterPerformanceProfileSchema = z.object({
  speechRegister: z.string().trim().max(500).default(''),
  sentenceRhythm: z.string().trim().max(500).default(''),
  vocabularyMarkers: z.array(z.string().trim().min(1).max(100)).max(8).default([]),
  verbalTics: z.array(z.string().trim().min(1).max(100)).max(5).default([]),
  behaviorAnchors: z.array(z.string().trim().min(1).max(300)).max(8).default([]),
  motivationAnchors: z.array(z.string().trim().min(1).max(300)).max(8).default([]),
  forbiddenPatterns: z.array(z.string().trim().min(1).max(300)).max(8).default([]),
  exampleLines: z.array(z.string().trim().min(1).max(300)).max(3).default([]),
});

export const WorldCharacterManifestSchema = z.object({
  schemaVersion: z.literal(1),
  characterId: IdSchema,
  displayName: z.string().trim().min(1).max(200),
  aliases: z.array(z.string().trim().min(1).max(200)).default([]),
  tier: CharacterTierSchema,
  profileLevel: CharacterProfileLevelSchema,
  status: z.enum(['active', 'historical', 'deceased', 'missing']).default('active'),
  gender: z.string().trim().min(1).max(50),
  age: z.number().int().min(0).max(150).nullable().default(null),
  ageText: z.string().trim().max(100).nullable().default(null),
  occupation: z.string().trim().min(1).max(300),
  socialClass: z.string().trim().max(200).default(''),
  factionIds: z.array(IdSchema).default([]),
  initialLocationId: IdSchema.nullable().default(null),
  publicSummary: z.string().trim().min(1).max(3000),
  performance: CharacterPerformanceProfileSchema.default({
    speechRegister: '',
    sentenceRhythm: '',
    vocabularyMarkers: [],
    verbalTics: [],
    behaviorAnchors: [],
    motivationAnchors: [],
    forbiddenPatterns: [],
    exampleLines: [],
  }),
  dossierCharacterId: IdSchema.nullable().default(null),
  sourceLoreIds: z.array(IdSchema).default([]),
});

export const WorldCharacterCatalogSchema = z.object({
  schemaVersion: z.literal(1),
  characters: z.array(WorldCharacterManifestSchema).min(1),
});

export const SessionCharacterProfileSchema = WorldCharacterManifestSchema.omit({
  schemaVersion: true,
  initialLocationId: true,
}).extend({
  sessionId: z.string().uuid(),
  source: CharacterSourceSchema,
  appearance: z.string().max(3000).default(''),
  voice: z.string().max(2000).default(''),
  habits: z.string().max(2000).default(''),
  personality: z.string().max(5000).default(''),
  abilities: z.array(z.string().max(500)).default([]),
  flaws: z.array(z.string().max(500)).default([]),
  motivations: z.array(z.string().max(500)).default([]),
  privateBackground: z.string().max(10000).default(''),
  plotFunction: z.string().max(2000).default(''),
  recurrence: z.string().max(2000).default(''),
  writingBoundaries: z.array(z.string().max(1000)).default([]),
  knownBy: z.array(IdSchema).default([]),
  createdTurn: z.number().int().nonnegative(),
  updatedTurn: z.number().int().nonnegative(),
  dedupeKey: z.string().trim().min(1).max(300),
});

export const NpcCreationNeedSchema = z.object({
  temporaryLabel: z.string().trim().min(1).max(200),
  suggestedName: z.string().trim().max(200).nullable().default(null),
  plotFunction: z.string().trim().min(1).max(1000),
  sceneId: IdSchema,
  recurring: z.boolean(),
  identityRequirements: z.array(z.string().trim().min(1).max(500)).default([]),
  reason: z.string().trim().min(1).max(1000),
  evidenceEntryIds: z.array(IdSchema).min(1).max(10),
});

export const BackgroundNpcNeedSchema = z.object({
  roleLabel: z.string().trim().min(1).max(100),
  group: z.boolean().default(false),
  sceneFunction: z.string().trim().min(1).max(1000),
  dialoguePurpose: z.string().trim().min(1).max(1000),
  evidenceEntryIds: z.array(IdSchema).min(1).max(10),
});

export const EphemeralBackgroundNpcSchema = BackgroundNpcNeedSchema.extend({
  id: z.string().regex(/^npc-background:[a-f0-9]{16}$/),
  source: z.enum(['player', 'director']),
  performance: CharacterPerformanceProfileSchema,
});

export const NpcCreationProposalSchema = z.object({
  displayName: z.string().trim().min(1).max(200),
  aliases: z.array(z.string().trim().min(1).max(200)).default([]),
  gender: z.string().trim().min(1).max(50),
  age: z.number().int().min(0).max(120).nullable(),
  occupation: z.string().trim().min(1).max(300),
  socialClass: z.string().trim().max(200).default(''),
  factionIds: z.array(IdSchema).default([]),
  appearance: z.string().trim().min(1).max(3000),
  voice: z.string().trim().min(1).max(2000),
  habits: z.string().trim().min(1).max(2000),
  personality: z.string().trim().min(1).max(5000),
  abilities: z.array(z.string().trim().min(1).max(500)).default([]),
  flaws: z.array(z.string().trim().min(1).max(500)).default([]),
  motivations: z.array(z.string().trim().min(1).max(500)).default([]),
  publicBackground: z.string().trim().min(1).max(5000),
  privateBackground: z.string().trim().max(10000).default(''),
  knownFactIds: z.array(IdSchema).default([]),
  initialRelationships: z
    .array(z.object({ characterId: IdSchema, kind: z.string().min(1), summary: z.string().min(1) }))
    .default([]),
  plotFunction: z.string().trim().min(1).max(2000),
  recurrence: z.string().trim().min(1).max(2000),
  writingBoundaries: z.array(z.string().trim().min(1).max(1000)).default([]),
  telexCapable: z.boolean().default(false),
  referencedFactIds: z.array(IdSchema).default([]),
  evidenceEntryIds: z.array(IdSchema).min(1).max(10),
});

export const CharacterRelationshipKindSchema = z.enum([
  'family',
  'friendship',
  'professional',
  'political',
  'romantic',
  'rivalry',
  'dependency',
  'acquaintance',
]);
export const CharacterRelationshipSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  sourceCharacterId: IdSchema,
  targetCharacterId: IdSchema,
  kind: CharacterRelationshipKindSchema,
  bidirectional: z.boolean().default(false),
  publicLabel: z.string().max(300).default(''),
  closeness: z.number().int().min(-100).max(100).default(0),
  trust: z.number().int().min(-100).max(100).default(0),
  tension: z.number().int().min(-100).max(100).default(0),
  influence: z.number().int().min(-100).max(100).default(0),
  responsibility: z.number().int().min(-100).max(100).default(0),
  facts: z.array(z.string().max(1000)).default([]),
  visibility: z.enum(['public', 'protagonist', 'restricted', 'author']),
  knownBy: z.array(IdSchema).default([]),
  evidenceIds: z.array(IdSchema).min(1),
  startedTurn: z.number().int().nonnegative(),
  endedTurn: z.number().int().nonnegative().nullable().default(null),
  lastChangedTurn: z.number().int().nonnegative(),
  lastEventId: z.string().uuid().nullable().default(null),
});
export const CharacterRelationshipUpdateProposalSchema = z.object({
  relationshipId: z.string().uuid().nullable().default(null),
  sourceCharacterId: IdSchema,
  targetCharacterId: IdSchema,
  kind: CharacterRelationshipKindSchema,
  publicLabel: z.string().max(300).default(''),
  deltas: z
    .object({
      closeness: z.number().int().min(-5).max(5).optional(),
      trust: z.number().int().min(-5).max(5).optional(),
      tension: z.number().int().min(-5).max(5).optional(),
      influence: z.number().int().min(-5).max(5).optional(),
      responsibility: z.number().int().min(-5).max(5).optional(),
    })
    .default({}),
  fact: z.string().trim().min(1).max(1000),
  visibility: z.enum(['public', 'protagonist', 'restricted', 'author']),
  knownBy: z.array(IdSchema).default([]),
  evidenceIds: z.array(IdSchema).min(1).max(10),
  majorChange: z.boolean().default(false),
});

export const CharacterEventSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  turnSequence: z.number().int().nonnegative(),
  participantIds: z.array(IdSchema).min(2),
  locationId: IdSchema.nullable(),
  worldTime: z.string().min(1),
  kind: z.string().trim().min(1).max(100),
  summary: z.string().trim().min(1).max(3000),
  relationshipIds: z.array(z.string().uuid()).default([]),
  questIds: z.array(IdSchema).default([]),
  plotIds: z.array(IdSchema).default([]),
  factIds: z.array(IdSchema).default([]),
  visibility: z.enum(['public', 'protagonist', 'restricted', 'author']),
  knownBy: z.array(IdSchema).default([]),
  evidenceIds: z.array(IdSchema).min(1),
  dedupeKey: z.string().trim().min(1).max(300),
  sourceTurnId: z.string().uuid().nullable(),
});

export const NpcTurnPlanSchema = z.object({
  creations: z.array(NpcCreationProposalSchema).max(2).default([]),
  relationshipUpdates: z.array(CharacterRelationshipUpdateProposalSchema).max(20).default([]),
  events: z
    .array(
      CharacterEventSchema.omit({
        id: true,
        sessionId: true,
        sourceTurnId: true,
        turnSequence: true,
      }),
    )
    .max(1)
    .default([]),
});

export const NpcConsistencyFindingSchema = z.object({
  category: z.enum([
    'unregistered_named_character',
    'identity_contradiction',
    'relationship_contradiction',
    'knowledge_or_event_error',
    'unauthorized_major_change',
  ]),
  message: z.string().trim().min(1).max(1000),
  narrationQuote: z.string().trim().min(1).max(500),
  characterIds: z.array(IdSchema).max(12).default([]),
  relationshipIds: z.array(z.string().uuid()).max(10).default([]),
  evidenceEntryIds: z.array(IdSchema).min(1).max(8),
});
export const NpcConsistencyReportSchema = z.object({
  findings: z.array(NpcConsistencyFindingSchema).max(20).default([]),
});

export const NpcVoiceCueSchema = z.object({
  characterId: IdSchema,
  immediateGoal: z.string().trim().min(1).max(500),
  emotionalStance: z.string().trim().min(1).max(300),
  relationshipStance: z.string().trim().min(1).max(500),
  behaviorInstructions: z.array(z.string().trim().min(1).max(300)).min(1).max(5),
  speechInstructions: z.array(z.string().trim().min(1).max(300)).min(1).max(5),
  distinctiveContrast: z.string().trim().min(1).max(500),
  avoid: z.array(z.string().trim().min(1).max(300)).max(5).default([]),
  relationshipIds: z.array(z.string().uuid()).max(10).default([]),
  evidenceEntryIds: z.array(IdSchema).min(1).max(10),
});

export const NpcVoicePlanSchema = z.object({
  cues: z.array(NpcVoiceCueSchema).max(12).default([]),
});

export const NpcVoiceConsistencyFindingSchema = z.object({
  category: z.enum([
    'personality_drift',
    'speech_style_drift',
    'motivation_drift',
    'relationship_stance_error',
    'cross_character_homogenization',
  ]),
  characterIds: z.array(IdSchema).min(1).max(12),
  severity: z.enum(['advisory', 'blocking']).default('blocking'),
  confidence: z.number().min(0).max(1).default(1),
  relationshipIds: z.array(z.string().uuid()).max(10).default([]),
  message: z.string().trim().min(1).max(1000),
  narrationQuote: z.string().trim().min(1).max(500),
  evidenceEntryIds: z.array(IdSchema).min(1).max(10),
});

export const NpcVoiceConsistencyReportSchema = z.object({
  findings: z.array(NpcVoiceConsistencyFindingSchema).max(20).default([]),
});

export const PlayerKnownRelationshipSchema = CharacterRelationshipSchema.pick({
  id: true,
  sourceCharacterId: true,
  targetCharacterId: true,
  kind: true,
  bidirectional: true,
  publicLabel: true,
  facts: true,
  lastChangedTurn: true,
});
export const CharacterNetworkResponseSchema = z.object({
  characters: z.array(
    z.object({
      characterId: IdSchema,
      displayName: z.string(),
      tier: CharacterTierSchema,
      source: CharacterSourceSchema,
    }),
  ),
  relationships: z.array(PlayerKnownRelationshipSchema),
});

export type WorldCharacterManifest = z.infer<typeof WorldCharacterManifestSchema>;
export type CharacterPerformanceProfile = z.infer<typeof CharacterPerformanceProfileSchema>;
export type SessionCharacterProfile = z.infer<typeof SessionCharacterProfileSchema>;
export type NpcCreationNeed = z.infer<typeof NpcCreationNeedSchema>;
export type BackgroundNpcNeed = z.infer<typeof BackgroundNpcNeedSchema>;
export type EphemeralBackgroundNpc = z.infer<typeof EphemeralBackgroundNpcSchema>;
export type NpcCreationProposal = z.infer<typeof NpcCreationProposalSchema>;
export type CharacterRelationship = z.infer<typeof CharacterRelationshipSchema>;
export type CharacterRelationshipUpdateProposal = z.infer<
  typeof CharacterRelationshipUpdateProposalSchema
>;
export type CharacterEvent = z.infer<typeof CharacterEventSchema>;
export type NpcTurnPlan = z.infer<typeof NpcTurnPlanSchema>;
export type NpcConsistencyReport = z.infer<typeof NpcConsistencyReportSchema>;
export type NpcVoiceCue = z.infer<typeof NpcVoiceCueSchema>;
export type NpcVoicePlan = z.infer<typeof NpcVoicePlanSchema>;
export type NpcVoiceConsistencyReport = z.infer<typeof NpcVoiceConsistencyReportSchema>;
