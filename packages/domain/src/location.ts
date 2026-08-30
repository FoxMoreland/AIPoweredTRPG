import { z } from 'zod';

const IdSchema = z.string().trim().min(1);

export const LocationSourceSchema = z.enum(['world', 'generated']);
export const LocationScaleSchema = z.enum([
  'region',
  'city',
  'district',
  'estate',
  'building',
  'room',
  'venue',
]);

export const LocationProfileSchema = z.object({
  id: IdSchema,
  source: LocationSourceSchema,
  name: z.string().trim().min(1).max(200),
  aliases: z.array(z.string().trim().min(1).max(200)).default([]),
  scale: LocationScaleSchema,
  type: z.string().trim().min(1).max(100),
  parentLocationId: IdSchema.nullable().default(null),
  areaId: IdSchema.default('legacy'),
  isGate: z.boolean().default(false),
  ownerCharacterIds: z.array(IdSchema).default([]),
  description: z.string().trim().min(1).max(4000),
  internalNotes: z.string().trim().max(4000).default(''),
  facilities: z.array(z.string().trim().min(1).max(100)).default([]),
  accessSummary: z.string().trim().max(1000).default(''),
  defaultParticipantIds: z.array(IdSchema).default([]),
  requiredLoreIds: z.array(IdSchema).default([]),
  telexTerminal: z.boolean().default(false),
  visibility: z.enum(['public', 'protagonist', 'restricted', 'author']).default('protagonist'),
  knownBy: z.array(IdSchema).default([]),
  createdTurn: z.number().int().nonnegative().nullable().default(null),
});

export const LocationConnectionSchema = z.object({
  id: IdSchema,
  fromLocationId: IdSchema,
  toLocationId: IdSchema,
  bidirectional: z.boolean().default(true),
  travelTurns: z.number().int().positive().default(1),
  known: z.boolean().default(true),
  blockedReason: z.string().trim().min(1).nullable().default(null),
  conditions: z.array(z.unknown()).default([]),
  source: LocationSourceSchema,
});

export const LocationMentionSchema = z.object({
  text: z.string().trim().min(1).max(200),
  resolvedLocationId: IdSchema.nullable().default(null),
  confidence: z.number().min(0).max(1).default(0),
  evidence: z.string().trim().max(500).default(''),
});

export const LocationCreationProposalSchema = z.object({
  name: z.string().trim().min(1).max(200),
  aliases: z.array(z.string().trim().min(1).max(200)).default([]),
  scale: LocationScaleSchema,
  type: z.string().trim().min(1).max(100),
  parentLocationId: IdSchema,
  description: z.string().trim().min(1).max(2000),
  internalNotes: z.string().trim().max(2000).default(''),
  storyFunction: z.string().trim().min(1).max(1000),
  facilities: z.array(z.string().trim().min(1).max(100)).default([]),
  accessSummary: z.string().trim().max(1000).default(''),
  defaultParticipantIds: z.array(IdSchema).default([]),
  telexTerminal: z.boolean().default(false),
  visibility: z.enum(['public', 'protagonist', 'restricted', 'author']).default('protagonist'),
  knownBy: z.array(IdSchema).default([]),
  routes: z
    .array(
      z.object({
        toLocationId: IdSchema,
        bidirectional: z.boolean().default(true),
        travelTurns: z.number().int().positive().max(100).default(1),
        blockedReason: z.string().trim().min(1).nullable().default(null),
      }),
    )
    .max(4)
    .default([]),
  creationReason: z.string().trim().min(1).max(1000),
  referencedFactIds: z.array(IdSchema).default([]),
  evidenceEntryIds: z.array(IdSchema).min(1),
});

export const LocationTransitionProposalSchema = z.object({
  fromLocationId: IdSchema,
  toLocationId: IdSchema,
  reason: z.string().trim().min(1).max(1000),
  requestedBy: z.enum(['player', 'director']),
  companionIds: z.array(IdSchema).default([]),
  evidenceEntryIds: z.array(IdSchema).default([]),
});

export const ApprovedLocationTransitionSchema = LocationTransitionProposalSchema.extend({
  path: z.array(IdSchema).min(2).max(5),
  travelTurns: z.number().int().positive(),
  discoveredLocationIds: z.array(IdSchema).default([]),
});

export const LocationTurnPlanSchema = z.object({
  mentions: z.array(LocationMentionSchema).default([]),
  createdLocations: z.array(LocationProfileSchema).max(2).default([]),
  createdConnections: z.array(LocationConnectionSchema).default([]),
  transitions: z.array(ApprovedLocationTransitionSchema).max(4).default([]),
  finalLocationId: IdSchema,
});

export const LocationConsistencyFindingSchema = z.object({
  category: z.enum([
    'unapproved_movement',
    'wrong_final_location',
    'invalid_route',
    'companion_location_conflict',
  ]),
  message: z.string().trim().min(1).max(1000),
  narrationQuote: z.string().trim().min(1).max(500),
  evidenceEntryIds: z.array(IdSchema).min(1).max(8),
});
export const LocationConsistencyReportSchema = z.object({
  findings: z.array(LocationConsistencyFindingSchema).max(20).default([]),
});

export const LocationVisitEventSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  turnId: z.string().uuid().nullable(),
  turnSequence: z.number().int().nonnegative(),
  fromLocationId: IdSchema.nullable(),
  toLocationId: IdSchema,
  path: z.array(IdSchema).min(1),
  discovered: z.boolean().default(false),
  createdAt: z.string().datetime(),
});

export const PlayerKnownLocationConnectionSchema = z.object({
  id: IdSchema,
  fromLocationId: IdSchema,
  toLocationId: IdSchema,
  bidirectional: z.boolean(),
  travelTurns: z.number().int().positive(),
  accessible: z.boolean(),
  blockedReason: z.string().nullable(),
});

export const PlayerKnownLocationSchema = z.object({
  id: IdSchema,
  source: LocationSourceSchema,
  name: z.string(),
  aliases: z.array(z.string()),
  areaId: IdSchema.default('legacy'),
  isGate: z.boolean().default(false),
  scale: LocationScaleSchema,
  type: z.string(),
  parentLocationId: IdSchema.nullable(),
  description: z.string(),
  facilities: z.array(z.string()),
  telexTerminal: z.boolean(),
  current: z.boolean(),
  visited: z.boolean(),
  firstDiscoveredTurn: z.number().int().nonnegative().nullable(),
  lastVisitedTurn: z.number().int().nonnegative().nullable(),
  relatedEvents: z.array(z.string()).default([]),
});

export const PlayerMapNodeSchema = PlayerKnownLocationSchema;
export const PlayerMapEdgeSchema = PlayerKnownLocationConnectionSchema;
export const PlayerMapResponseSchema = z.object({
  sessionId: z.string().uuid(),
  revision: z.number().int().nonnegative(),
  currentLocationId: IdSchema.nullable(),
  nodes: z.array(PlayerMapNodeSchema),
  edges: z.array(PlayerMapEdgeSchema),
});

export const LocationReconciliationCandidateSchema = z.object({
  turnId: z.string().uuid(),
  turnSequence: z.number().int().nonnegative(),
  currentLocationId: IdSchema,
  candidateLocationId: IdSchema,
  candidateLocationName: z.string().min(1),
  supportingText: z.string().min(1).max(1000),
  confidence: z.number().min(0).max(1),
});

export const LocationReconciliationListResponseSchema = z.object({
  candidates: z.array(LocationReconciliationCandidateSchema),
});

export const LocationReconciliationAnalysisResponseSchema = z.object({
  candidate: LocationReconciliationCandidateSchema.nullable(),
  rationale: z.string().min(1),
});

export type LocationSource = z.infer<typeof LocationSourceSchema>;
export type LocationScale = z.infer<typeof LocationScaleSchema>;
export type LocationProfile = z.infer<typeof LocationProfileSchema>;
export type LocationConnection = z.infer<typeof LocationConnectionSchema>;
export type LocationMention = z.infer<typeof LocationMentionSchema>;
export type LocationCreationProposal = z.infer<typeof LocationCreationProposalSchema>;
export type LocationTransitionProposal = z.infer<typeof LocationTransitionProposalSchema>;
export type ApprovedLocationTransition = z.infer<typeof ApprovedLocationTransitionSchema>;
export type LocationTurnPlan = z.infer<typeof LocationTurnPlanSchema>;
export type LocationConsistencyFinding = z.infer<typeof LocationConsistencyFindingSchema>;
export type LocationConsistencyReport = z.infer<typeof LocationConsistencyReportSchema>;
export type LocationVisitEvent = z.infer<typeof LocationVisitEventSchema>;
export type PlayerKnownLocation = z.infer<typeof PlayerKnownLocationSchema>;
export type PlayerKnownLocationConnection = z.infer<typeof PlayerKnownLocationConnectionSchema>;
export type PlayerMapNode = z.infer<typeof PlayerMapNodeSchema>;
export type PlayerMapEdge = z.infer<typeof PlayerMapEdgeSchema>;
export type PlayerMapResponse = z.infer<typeof PlayerMapResponseSchema>;
export type LocationReconciliationCandidate = z.infer<typeof LocationReconciliationCandidateSchema>;
export type LocationReconciliationListResponse = z.infer<
  typeof LocationReconciliationListResponseSchema
>;
export type LocationReconciliationAnalysisResponse = z.infer<
  typeof LocationReconciliationAnalysisResponseSchema
>;
