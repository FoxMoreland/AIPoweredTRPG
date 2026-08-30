import { z } from 'zod';

const JsonScalarSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const EntityStateSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  name: z.string().min(1),
  locationId: z.string().nullable().default(null),
  attributes: z.record(z.string(), JsonScalarSchema).default({}),
  conditions: z.array(z.string()).default([]),
});

export const InventoryItemSchema = z.object({
  id: z.string().min(1),
  itemId: z.string().min(1),
  ownerId: z.string().min(1),
  quantity: z.number().int().nonnegative().default(1),
  equipped: z.boolean().default(false),
  attributes: z.record(z.string(), JsonScalarSchema).default({}),
});

export const QuestStateSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['inactive', 'active', 'completed', 'failed']),
  objectives: z.record(z.string(), z.boolean()).default({}),
});

export const RelationshipMetricsSchema = z.object({
  affection: z.number().int().min(-100).max(100).default(0),
  privateTrust: z.number().int().min(-100).max(100).default(0),
  politicalCompatibility: z.number().int().min(-100).max(100).default(0),
  boundaryRespect: z.number().int().min(-100).max(100).default(0),
  sharedResponsibility: z.number().int().min(-100).max(100).default(0),
});

export const RelationshipStateSchema = z.object({
  sourceId: z.string().min(1),
  targetId: z.string().min(1),
  metrics: RelationshipMetricsSchema,
  facts: z.array(z.string()).default([]),
  lastChangedTurn: z.number().int().nonnegative().default(0),
});

const LegacyRelationshipStateSchema = z.object({
  sourceId: z.string().min(1),
  targetId: z.string().min(1),
  kind: z.string().min(1),
  score: z.number().optional(),
  facts: z.array(z.string()).default([]),
});

export const CampaignProgressSchema = z.object({
  campaignId: z.string().min(1),
  chapterId: z.string().min(1),
  activeSceneId: z.string().min(1),
  activePlotIds: z.array(z.string().min(1)).default([]),
  completedSceneIds: z.array(z.string().min(1)).default([]),
});

export const StoryNodeRuntimeStatusSchema = z.enum(['locked', 'available', 'active', 'completed']);
export const StoryNodeStateSchema = z.object({
  nodeId: z.string().min(1),
  status: StoryNodeRuntimeStatusSchema,
  activatedTurn: z.number().int().nonnegative().nullable().default(null),
  completedTurn: z.number().int().nonnegative().nullable().default(null),
});

const GameStateV1Schema = z.object({
  schemaVersion: z.literal(1),
  sessionId: z.string().min(1),
  worldId: z.string().min(1),
  locationId: z.string().nullable().default(null),
  worldTime: z.object({
    calendar: z.string().default('default'),
    display: z.string().default(''),
    turn: z.number().int().nonnegative().default(0),
  }),
  player: EntityStateSchema,
  entities: z.record(z.string(), EntityStateSchema).default({}),
  inventory: z.array(InventoryItemSchema).default([]),
  quests: z.record(z.string(), QuestStateSchema).default({}),
  relationships: z.array(LegacyRelationshipStateSchema).default([]),
  flags: z.record(z.string(), JsonScalarSchema).default({}),
  facts: z.array(z.string()).default([]),
});

export const GameStateV2Schema = z.object({
  schemaVersion: z.literal(2),
  sessionId: z.string().min(1),
  worldId: z.string().min(1),
  worldRevisionId: z.string().min(1),
  locationId: z.string().nullable().default(null),
  worldTime: z.object({
    calendar: z.string().default('new-covenant'),
    display: z.string().default('新协约历112年'),
    turn: z.number().int().nonnegative().default(0),
  }),
  campaignProgress: CampaignProgressSchema,
  activeSceneCharacterIds: z.array(z.string().min(1)).default([]),
  player: EntityStateSchema,
  entities: z.record(z.string(), EntityStateSchema).default({}),
  inventory: z.array(InventoryItemSchema).default([]),
  quests: z.record(z.string(), QuestStateSchema).default({}),
  relationships: z.array(RelationshipStateSchema).default([]),
  knowledgeByEntity: z.record(z.string(), z.array(z.string().min(1))).default({}),
  flags: z.record(z.string(), JsonScalarSchema).default({}),
  facts: z.array(z.string()).default([]),
});

export const GameStateV3Schema = GameStateV2Schema.omit({ schemaVersion: true }).extend({
  schemaVersion: z.literal(3),
  knownLocationIds: z.array(z.string().min(1)).default([]),
  storyNodeStates: z.record(z.string(), StoryNodeStateSchema).default({}),
  focusedStoryNodeId: z.string().min(1).nullable().default(null),
});

export const PlotTaskRuntimeStateSchema = z.object({
  taskId: z.string().min(1),
  status: z.enum(['locked', 'active', 'completed']),
  activatedTurn: z.number().int().nonnegative().nullable().default(null),
  completedTurn: z.number().int().nonnegative().nullable().default(null),
  completionTurnId: z.string().nullable().default(null),
  completionSummary: z.string().nullable().default(null),
});

export const PlotTaskProgressSchema = z.object({
  activeMainlineTaskId: z.string().nullable().default(null),
  tasks: z.record(z.string(), PlotTaskRuntimeStateSchema).default({}),
});

export const GameStateV4Schema = GameStateV3Schema.omit({ schemaVersion: true }).extend({
  schemaVersion: z.union([z.literal(4), z.literal(5)]),
  plotTaskProgress: PlotTaskProgressSchema.default({ activeMainlineTaskId: null, tasks: {} }),
});

export const GameStateV5Schema = GameStateV4Schema.omit({ schemaVersion: true }).extend({
  schemaVersion: z.literal(5),
});

export function upgradeGameStateV4(input: z.infer<typeof GameStateV4Schema>) {
  return GameStateV5Schema.parse({
    ...input,
    schemaVersion: 5,
    plotTaskProgress: { activeMainlineTaskId: null, tasks: {} },
  });
}

export function upgradeGameStateV3(input: z.infer<typeof GameStateV3Schema>) {
  return GameStateV4Schema.parse({ ...input, schemaVersion: 4 });
}

export function upgradeGameStateV2(input: z.infer<typeof GameStateV2Schema>) {
  const completed = new Set(input.campaignProgress.completedSceneIds);
  const storyNodeStates: Record<string, z.infer<typeof StoryNodeStateSchema>> = {};
  for (const id of completed)
    storyNodeStates[id] = {
      nodeId: id,
      status: 'completed',
      activatedTurn: null,
      completedTurn: input.worldTime.turn,
    };
  storyNodeStates[input.campaignProgress.activeSceneId] = {
    nodeId: input.campaignProgress.activeSceneId,
    status: 'active',
    activatedTurn: input.worldTime.turn,
    completedTurn: null,
  };
  const { flags: oldFlags, ...rest } = input;
  const flags = { ...oldFlags };
  delete flags.acceptedActions;
  return GameStateV4Schema.parse({
    ...rest,
    schemaVersion: 4,
    flags,
    knownLocationIds: input.locationId ? [input.locationId] : [],
    storyNodeStates,
    focusedStoryNodeId: input.campaignProgress.activeSceneId,
  });
}

export function upgradeGameStateV1(input: z.infer<typeof GameStateV1Schema>) {
  const relationships = new Map<string, z.infer<typeof RelationshipStateSchema>>();
  for (const relation of input.relationships) {
    const key = `${relation.sourceId}\u0000${relation.targetId}`;
    const existing = relationships.get(key) ?? {
      sourceId: relation.sourceId,
      targetId: relation.targetId,
      metrics: RelationshipMetricsSchema.parse({}),
      facts: [],
      lastChangedTurn: input.worldTime.turn,
    };
    if (relation.kind in existing.metrics && relation.score !== undefined) {
      existing.metrics[relation.kind as keyof typeof existing.metrics] = Math.max(
        -100,
        Math.min(100, Math.round(relation.score)),
      );
    }
    existing.facts.push(...relation.facts);
    relationships.set(key, existing);
  }
  return upgradeGameStateV2(
    GameStateV2Schema.parse({
      ...input,
      schemaVersion: 2,
      worldRevisionId: `${input.worldId}@legacy`,
      campaignProgress: {
        campaignId: 'legacy-freeform',
        chapterId: 'legacy',
        activeSceneId: 'legacy',
        activePlotIds: [],
        completedSceneIds: [],
      },
      activeSceneCharacterIds: [input.player.id],
      relationships: [...relationships.values()],
      knowledgeByEntity: { [input.player.id]: input.facts },
    }),
  );
}

export const GameStateSchema = z
  .union([
    GameStateV5Schema,
    GameStateV4Schema,
    GameStateV3Schema,
    GameStateV2Schema,
    GameStateV1Schema,
  ])
  .transform((state) =>
    state.schemaVersion === 1
      ? upgradeGameStateV1(state)
      : state.schemaVersion === 2
        ? upgradeGameStateV2(state)
        : state.schemaVersion === 3
          ? upgradeGameStateV3(state)
          : state.schemaVersion === 4
            ? upgradeGameStateV4(state)
            : state,
  );

export const PlayerInputModeSchema = z.enum(['story', 'action']);
export const NarrativeFreedomSchema = z.number().int().min(0).max(100);
export const NarrativeDetailSchema = z.number().int().min(0).max(100);

export const NarrativeOutputPolicySchema = z.object({
  freedom: NarrativeFreedomSchema,
  detail: NarrativeDetailSchema,
  targetChars: z.number().int().min(250).max(6000),
  targetMinChars: z.number().int().positive(),
  targetMaxChars: z.number().int().positive(),
  hardMinimumChars: z.number().int().positive(),
  maxOutputTokens: z.number().int().positive(),
  freedomInstruction: z.string().min(1),
  detailInstruction: z.string().min(1),
});

export function calculateNarrativeLengthTargets(
  mode: z.infer<typeof PlayerInputModeSchema>,
  freedom: number,
  detail: number,
) {
  const freedomRatio = NarrativeFreedomSchema.parse(freedom) / 100;
  const detailRatio = NarrativeDetailSchema.parse(detail) / 100;
  const rawTarget =
    mode === 'story'
      ? (550 + 1000 * detailRatio) * (0.9 + 0.3 * freedomRatio)
      : (420 + 720 * detailRatio) * (0.9 + 0.3 * freedomRatio);
  const targetChars = clampNarrativeLength(
    Math.round(rawTarget / 100) * 100,
    mode === 'story' ? 700 : 500,
    mode === 'story' ? 2400 : 1800,
  );
  return {
    targetChars,
    targetMinChars: Math.round((targetChars * 0.85) / 50) * 50,
    targetMaxChars: Math.round((targetChars * 1.2) / 50) * 50,
    hardMinimumChars: Math.max(1, Math.ceil(targetChars * 0.35)),
  };
}

function clampNarrativeLength(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

export const PlayerActionSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  text: z.string().trim().min(1).max(4000),
  inputMode: PlayerInputModeSchema.default('action'),
  freedom: NarrativeFreedomSchema.default(50),
  detail: NarrativeDetailSchema.default(50),
  channel: z.enum(['adventure', 'telex']).default('adventure'),
  targetEntityId: z.string().min(1).nullable().default(null),
  submittedAt: z.string().datetime(),
});

export const ActionIntentSchema = z.enum([
  'talk',
  'observe',
  'investigate',
  'move',
  'request',
  'use_item',
  'handle_duty',
  'study',
  'wait',
  'clarify',
  'request_telex_contact',
]);

export const StateChangeSchema = z.object({
  path: z.string().min(1),
  operation: z.enum(['set', 'add', 'remove', 'increment']),
  value: z.unknown().optional(),
  reason: z.string().min(1),
});

export const ActionConstraintFindingSchema = z.object({
  declarationIndex: z.number().int().nonnegative().nullable().default(null),
  accepted: z.boolean(),
  failureKind: z.enum(['none', 'capability', 'access', 'presence', 'resource', 'canonical']),
  description: z.string().min(1),
});

export const ActionResolutionSchema = z.object({
  accepted: z.boolean(),
  intent: ActionIntentSchema,
  targetEntityIds: z.array(z.string()).default([]),
  stateChanges: z.array(StateChangeSchema).default([]),
  checks: z.array(z.object({ name: z.string(), outcome: z.string() })).default([]),
  rejectionReason: z.string().optional(),
  failureKind: z
    .enum(['none', 'capability', 'access', 'presence', 'resource', 'canonical'])
    .default('none'),
  constraintFindings: z.array(ActionConstraintFindingSchema).default([]),
  sceneAdvanced: z.boolean().default(false),
  approvedLocationPath: z.array(z.string().min(1)).default([]),
  fromLocationId: z.string().min(1).nullable().default(null),
  toLocationId: z.string().min(1).nullable().default(null),
});

export const NarrativeTurnSchema = z.object({
  turnId: z.string().min(1),
  sessionId: z.string().min(1),
  sequence: z.number().int().positive(),
  playerAction: PlayerActionSchema,
  resolution: ActionResolutionSchema,
  narration: z.string(),
  createdAt: z.string().datetime(),
});

export type EntityState = z.infer<typeof EntityStateSchema>;
export type GameState = z.output<typeof GameStateSchema>;
/** @deprecated 名称为兼容既有包；运行时会自动升级到最新状态。 */
export type GameStateV2 = z.infer<typeof GameStateV4Schema>;
export type GameStateV3 = z.infer<typeof GameStateV3Schema>;
export type GameStateV4 = z.infer<typeof GameStateV4Schema>;
export type GameStateV5 = z.infer<typeof GameStateV5Schema>;
export type PlotTaskRuntimeState = z.infer<typeof PlotTaskRuntimeStateSchema>;
export type PlotTaskProgress = z.infer<typeof PlotTaskProgressSchema>;
export type PlayerAction = z.infer<typeof PlayerActionSchema>;
export type PlayerInputMode = z.infer<typeof PlayerInputModeSchema>;
export type NarrativeDetail = z.infer<typeof NarrativeDetailSchema>;
export type NarrativeOutputPolicy = z.infer<typeof NarrativeOutputPolicySchema>;
export type ActionIntent = z.infer<typeof ActionIntentSchema>;
export type ActionResolution = z.infer<typeof ActionResolutionSchema>;
export type NarrativeTurn = z.infer<typeof NarrativeTurnSchema>;
export type RelationshipMetrics = z.infer<typeof RelationshipMetricsSchema>;
