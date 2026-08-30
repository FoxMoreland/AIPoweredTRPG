import { createHash, randomUUID } from 'node:crypto';

import {
  BlockedContinuityDraftResponseSchema,
  CampaignListResponseSchema,
  CampaignManifestSchema,
  CampaignSummarySchema,
  CharacterDossierManifestSchema,
  WorldCharacterManifestSchema,
  ContextManifestSchema,
  GameStateSchema,
  GameStateV4Schema,
  GameStateV5Schema,
  NarrativeTurnSchema,
  PlayerSessionStateSchema,
  PlotTaskListResponseSchema,
  RelationshipMetricsSchema,
  SaveArchiveSchema,
  SaveImportResultSchema,
  AttemptFailureClassSchema,
  AttemptRecoveryFailureSchema,
  AttemptRecoverySchema,
  TurnAttemptSchema,
  TurnAttemptDiagnosticsResponseSchema,
  TurnListResponseSchema,
  listAreaLocationDestinations,
  type AttemptFailureClass,
  type AttemptRecovery,
  type AttemptRecoveryFailure,
  type CampaignManifest,
  type CharacterDossierManifest,
  type WorldCharacterManifest,
  type ContextManifest,
  type GameStateV4,
  type ModelCallSummary,
  type ModelTaskRole,
  type NarrativeTurn,
  type PlayerAction,
  type PlayerSessionState,
  type PendingCorrespondenceDelivery,
  type SaveImportResult,
  type TurnKnowledgeEventProposal,
  type TurnAttempt,
  type WorldManifest,
} from '@aipowered-trpg/domain';

import type { AppDatabase } from './client.js';
import { ArchiveValidationError, validateSaveArchive } from './archive-validation.js';
import { getCampaignWithSessionLocations } from './location-repository.js';
import { getGameState } from './repository.js';
import {
  createTimelineIdRemapper,
  refreshSessionCheckpoint,
  type TimelineIdRemapper,
} from './timeline-repository.js';

export interface ImportedLoreEntry {
  metadata: { id: string; type: string; title: string; [key: string]: unknown };
  content: string;
  sourcePath: string;
}

export interface ImportedWorldPackage {
  manifest: WorldManifest;
  entries: ImportedLoreEntry[];
  campaigns: CampaignManifest[];
  dossiers?: CharacterDossierManifest[];
  characters?: WorldCharacterManifest[];
}

export type AttemptCheckpointStage =
  'intent' | 'resolution' | 'planning' | 'narrative' | 'validation';

export interface AttemptCheckpointInput {
  sessionId: string;
  attemptId: string;
  nodeId: string;
  stage: AttemptCheckpointStage;
  role: ModelTaskRole | null;
  inputHash: string;
  contextHash: string;
  upstreamHash: string;
  stateRevision: number;
  timelineGeneration: number;
  schemaVersion: string;
  artifactJson: unknown;
  artifactHash: string;
  modelConfigSnapshot?: unknown;
}

export interface AttemptCheckpointLookup {
  sessionId: string;
  attemptId: string;
  nodeId: string;
  inputHash: string;
  stateRevision: number;
  timelineGeneration: number;
  schemaVersion: string;
}

export interface AttemptFailureInput {
  sessionId: string;
  attemptId: string;
  checkpointNodeId: string | null;
  failedRole: ModelTaskRole | null;
  failedStage: string | null;
  failureClass: AttemptFailureClass;
  errorCode: string;
  errorDetail: string;
  retryableAtCheckpoint: boolean;
  reusableCheckpointCount: number;
  retryOrdinal: number;
}

export function getPlotTasksForPlayer(database: AppDatabase, sessionId: string) {
  const baseCampaign = getCampaignForSession(database, sessionId);
  const campaign = getCampaignWithSessionLocations(database, sessionId, baseCampaign);
  const state = getGameState(database, sessionId);
  if (!state) throw new MvpRepositoryError('session_not_found', '存档不存在。');
  const progress = GameStateV5Schema.parse(state).plotTaskProgress;
  const tasks = campaign.plotTasks.filter((task) => task.track === 'mainline');
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const toView = (runtime: (typeof progress.tasks)[string]) => {
    const task = byId.get(runtime.taskId);
    if (!task || runtime.status === 'locked') return null;
    return {
      id: task.id,
      title: task.title,
      objective: task.objective,
      summary: task.summary,
      status: runtime.status === 'completed' ? 'completed' : 'active',
      completedTurn: runtime.completedTurn,
      completionTurnId: runtime.completionTurnId,
      completionSummary: runtime.completionSummary,
    };
  };
  const activeRuntime = progress.activeMainlineTaskId
    ? progress.tasks[progress.activeMainlineTaskId]
    : undefined;
  return PlotTaskListResponseSchema.parse({
    active: activeRuntime ? toView(activeRuntime) : null,
    completed: Object.values(progress.tasks)
      .filter((runtime) => runtime.status === 'completed')
      .map(toView)
      .filter((item): item is NonNullable<ReturnType<typeof toView>> => Boolean(item)),
  });
}

export class MvpRepositoryError extends Error {
  constructor(
    public readonly code:
      | 'campaign_not_found'
      | 'session_not_found'
      | 'profile_in_use'
      | 'active_attempt_exists'
      | 'attempt_not_found'
      | 'continuity_draft_not_available'
      | 'attempt_not_retryable'
      | 'stale_revision'
      | 'turn_not_found'
      | 'latest_turn_only'
      | 'invalid_archive'
      | 'world_revision_missing'
      | 'dossier_not_found'
      | 'notification_not_found'
      | 'telex_contact_not_found'
      | 'telex_terminal_required'
      | 'npc_consistency_conflict'
      | 'location_model_required'
      | 'workflow_extension_unavailable',
    message: string,
  ) {
    super(message);
    this.name = 'MvpRepositoryError';
  }
}

export function importWorldPackage(
  database: AppDatabase,
  input: ImportedWorldPackage,
): { revisionId: string; checksum: string } {
  const canonical = JSON.stringify({
    manifest: input.manifest,
    entries: input.entries.map((entry) => ({ metadata: entry.metadata, content: entry.content })),
    campaigns: input.campaigns,
    dossiers: input.dossiers ?? [],
    characters: input.characters ?? [],
  });
  const checksum = createHash('sha256').update(canonical).digest('hex');
  const revisionId = `${input.manifest.id}@${input.manifest.version}`;
  const now = new Date().toISOString();
  database.client.transaction(() => {
    database.client
      .prepare(
        `INSERT INTO world_packages (id, version, title, locale, manifest_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET version = excluded.version, title = excluded.title,
           locale = excluded.locale, manifest_json = excluded.manifest_json, updated_at = excluded.updated_at`,
      )
      .run(
        input.manifest.id,
        input.manifest.version,
        input.manifest.title,
        input.manifest.locale,
        JSON.stringify(input.manifest),
        now,
        now,
      );
    const existing = database.client
      .prepare('SELECT checksum FROM world_revisions WHERE id = ?')
      .get(revisionId) as { checksum: string } | undefined;
    if (existing && existing.checksum !== checksum)
      throw new Error(`世界修订 ${revisionId} 的内容已改变，请先提升版本号。`);
    database.client
      .prepare(
        `INSERT OR IGNORE INTO world_revisions
         (id, world_id, version, checksum, manifest_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        revisionId,
        input.manifest.id,
        input.manifest.version,
        checksum,
        JSON.stringify(input.manifest),
        now,
      );
    if (!existing) {
      const insertLore = database.client.prepare(
        `INSERT INTO revision_lore_entries
         (id, revision_id, lore_id, type, title, metadata_json, content, source_path)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const entry of input.entries) {
        insertLore.run(
          randomUUID(),
          revisionId,
          entry.metadata.id,
          entry.metadata.type,
          entry.metadata.title,
          JSON.stringify(entry.metadata),
          entry.content,
          entry.sourcePath,
        );
      }
      const insertCampaign = database.client.prepare(
        `INSERT INTO campaigns (id, revision_id, campaign_id, title, manifest_json)
         VALUES (?, ?, ?, ?, ?)`,
      );
      for (const campaign of input.campaigns) {
        insertCampaign.run(
          randomUUID(),
          revisionId,
          campaign.id,
          campaign.title,
          JSON.stringify(campaign),
        );
      }
    }
    for (const dossier of input.dossiers ?? []) {
      database.client
        .prepare(
          `INSERT INTO character_dossiers (id, revision_id, character_id, manifest_json)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(revision_id, character_id) DO UPDATE SET manifest_json = excluded.manifest_json`,
        )
        .run(
          randomUUID(),
          revisionId,
          dossier.characterId,
          JSON.stringify(CharacterDossierManifestSchema.parse(dossier)),
        );
    }
    for (const character of input.characters ?? []) {
      database.client
        .prepare(
          `INSERT INTO world_character_catalog (id, revision_id, character_id, manifest_json)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(revision_id, character_id) DO UPDATE SET manifest_json = excluded.manifest_json`,
        )
        .run(
          randomUUID(),
          revisionId,
          character.characterId,
          JSON.stringify(WorldCharacterManifestSchema.parse(character)),
        );
    }
  })();
  return { revisionId, checksum };
}

export function listCampaigns(database: AppDatabase) {
  const rows = database.client
    .prepare(
      `SELECT c.manifest_json AS manifestJson, r.version AS worldVersion
       FROM campaigns c JOIN world_revisions r ON r.id = c.revision_id
       ORDER BY r.version DESC, r.created_at DESC, c.title ASC`,
    )
    .all() as Array<{ manifestJson: string; worldVersion: string }>;
  const seen = new Set<string>();
  const campaigns = rows.flatMap((row) => {
    const parsed = CampaignManifestSchema.safeParse(JSON.parse(row.manifestJson) as unknown);
    // Older immutable revisions remain in the local database for existing saves.
    // They must not break the current campaign catalogue when their manifest uses
    // an earlier schema; a compatible session is upgraded separately at startup.
    if (!parsed.success) return [];
    const campaign = parsed.data;
    if (seen.has(campaign.id)) return [];
    seen.add(campaign.id);
    return [
      CampaignSummarySchema.parse({
        id: campaign.id,
        title: campaign.title,
        summary: campaign.summary,
        worldVersion: row.worldVersion,
        available: true,
      }),
    ];
  });
  return CampaignListResponseSchema.parse({ campaigns });
}

export function getLatestCampaign(database: AppDatabase, campaignId: string) {
  const row = database.client
    .prepare(
      `SELECT c.manifest_json AS manifestJson, c.revision_id AS revisionId,
              r.version AS worldVersion, r.checksum
       FROM campaigns c JOIN world_revisions r ON r.id = c.revision_id
       WHERE c.campaign_id = ? ORDER BY r.version DESC, r.created_at DESC LIMIT 1`,
    )
    .get(campaignId) as
    | { manifestJson: string; revisionId: string; worldVersion: string; checksum: string }
    | undefined;
  if (!row) throw new MvpRepositoryError('campaign_not_found', '可玩战役不存在。');
  return {
    ...row,
    campaign: CampaignManifestSchema.parse(JSON.parse(row.manifestJson) as unknown),
  };
}

export function createPlayableSession(
  database: AppDatabase,
  input: { id?: string; title: string; campaignId: string; modelProfileId: string },
): string {
  const { campaign, revisionId } = getLatestCampaign(database, input.campaignId);
  const id = input.id ?? randomUUID();
  const entryScene = campaign.scenes.find((scene) => scene.id === campaign.entrySceneId);
  const entryNode = campaign.storyNodes.find((node) => node.id === campaign.entrySceneId);
  const entryLocation = entryNode
    ? campaign.locations.find((location) => entryNode.locationIds.includes(location.id))
    : null;
  if (!entryScene || !entryLocation)
    throw new MvpRepositoryError('campaign_not_found', '战役入口节点或地点不存在。');
  const entityMap = Object.fromEntries(campaign.entities.map((entity) => [entity.id, entity]));
  const relationships = campaign.relationshipTargets.map((targetId) => ({
    sourceId: campaign.protagonist.id,
    targetId,
    metrics: RelationshipMetricsSchema.parse({}),
    facts: ['尚未形成稳定的私人判断。'],
    lastChangedTurn: 0,
  }));
  const mainlineTasks = campaign.plotTasks.filter((task) => task.track === 'mainline');
  const firstMainline =
    mainlineTasks.find((task) => task.prerequisiteTaskIds.length === 0) ?? mainlineTasks[0];
  const state = GameStateV5Schema.parse({
    schemaVersion: 5,
    sessionId: id,
    worldId: campaign.worldId,
    worldRevisionId: revisionId,
    locationId: entryLocation.id,
    worldTime: { calendar: 'new-covenant', display: '新协约历112年·入席日·上午', turn: 0 },
    campaignProgress: {
      campaignId: campaign.id,
      chapterId: campaign.chapterId,
      activeSceneId: entryScene.id,
      activePlotIds: ['sixth-seat-establishment'],
      completedSceneIds: [],
    },
    knownLocationIds: campaign.locations
      .filter((location) => location.initiallyKnown)
      .map((location) => location.id),
    storyNodeStates: Object.fromEntries(
      campaign.storyNodes.map((node) => [
        node.id,
        {
          nodeId: node.id,
          status: node.id === campaign.entrySceneId ? 'active' : 'locked',
          activatedTurn: node.id === campaign.entrySceneId ? 0 : null,
          completedTurn: null,
        },
      ]),
    ),
    focusedStoryNodeId: campaign.entrySceneId,
    plotTaskProgress: {
      activeMainlineTaskId: firstMainline?.id ?? null,
      tasks: Object.fromEntries(
        mainlineTasks.map((task) => [
          task.id,
          {
            taskId: task.id,
            status: task.id === firstMainline?.id ? 'active' : 'locked',
            activatedTurn: task.id === firstMainline?.id ? 0 : null,
            completedTurn: null,
            completionTurnId: null,
            completionSummary: null,
          },
        ]),
      ),
    },
    activeSceneCharacterIds: entryLocation.defaultParticipantIds,
    player: campaign.protagonist,
    entities: entityMap,
    inventory: [
      {
        id: randomUUID(),
        itemId: 'sixth-seat-key',
        ownerId: campaign.protagonist.id,
        quantity: 1,
        equipped: false,
        attributes: { sealed: true },
      },
    ],
    quests: Object.fromEntries(campaign.initialQuests.map((quest) => [quest.id, quest])),
    relationships,
    knowledgeByEntity: { [campaign.protagonist.id]: campaign.initialKnowledge },
    flags: { sceneEntryTurn: 0, petitionDirection: null },
    facts: campaign.initialFacts,
  });
  const now = new Date().toISOString();
  database.client.transaction(() => {
    database.client
      .prepare(
        `INSERT INTO game_sessions
         (id, world_id, world_revision_id, campaign_id, model_profile_id, title, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      )
      .run(
        id,
        campaign.worldId,
        revisionId,
        campaign.id,
        input.modelProfileId,
        input.title,
        now,
        now,
      );
    database.client
      .prepare(
        `INSERT INTO session_states (session_id, revision, state_json, updated_at) VALUES (?, 0, ?, ?)`,
      )
      .run(id, JSON.stringify(state), now);
    database.client
      .prepare(
        `INSERT INTO session_profile_changes
         (id, session_id, previous_profile_id, next_profile_id, changed_at) VALUES (?, ?, NULL, ?, ?)`,
      )
      .run(randomUUID(), id, input.modelProfileId, now);
    /* Legacy mainline todos are intentionally not seeded; V2 todos begin from validated turns. */
  })();
  refreshSessionCheckpoint(database, id, 0, true);
  return id;
}

export function deletePlayableSession(database: AppDatabase, sessionId: string): void {
  database.client.transaction(() => {
    const session = database.client
      .prepare('SELECT id FROM game_sessions WHERE id = ?')
      .get(sessionId) as { id: string } | undefined;
    if (!session) throw new MvpRepositoryError('session_not_found', '冒险存档不存在。');
    const activeAttempt = database.client
      .prepare(
        `SELECT id FROM action_attempts
         WHERE session_id = ? AND status IN ('received', 'parsing', 'resolving', 'retrieving', 'generating', 'validating')
         LIMIT 1`,
      )
      .get(sessionId) as { id: string } | undefined;
    const runningJob = database.client
      .prepare(`SELECT id FROM post_turn_jobs WHERE session_id = ? AND status = 'running' LIMIT 1`)
      .get(sessionId) as { id: string } | undefined;
    if (activeAttempt || runningJob)
      throw new MvpRepositoryError(
        'active_attempt_exists',
        '存档仍有模型任务正在运行，请等待任务结束后再删除。',
      );
    database.client.prepare('DELETE FROM game_sessions WHERE id = ?').run(sessionId);
  })();
}

interface SessionRow {
  id: string;
  worldId: string;
  worldRevisionId: string | null;
  campaignId: string | null;
  modelProfileId: string | null;
  title: string;
  status: 'active' | 'archived' | 'setup_required';
  createdAt: string;
  updatedAt: string;
  revision: number;
  stateJson: string;
  worldVersion: string | null;
  timelineGeneration: number;
  undoFloorSequence: number;
  parentSessionId: string | null;
  branchFromSequence: number | null;
  branchAnchorType: 'story' | 'memory' | 'thread' | null;
  branchAnchorId: string | null;
}

export function getSessionRow(database: AppDatabase, sessionId: string): SessionRow {
  const row = database.client
    .prepare(
      `SELECT s.id, s.world_id AS worldId, s.world_revision_id AS worldRevisionId,
              s.campaign_id AS campaignId, s.model_profile_id AS modelProfileId,
              s.title, s.status, s.created_at AS createdAt, s.updated_at AS updatedAt,
              s.timeline_generation AS timelineGeneration,
              s.undo_floor_sequence AS undoFloorSequence,
              s.parent_session_id AS parentSessionId,
              s.branch_from_sequence AS branchFromSequence,
              s.branch_anchor_type AS branchAnchorType,
              s.branch_anchor_id AS branchAnchorId,
              st.revision, st.state_json AS stateJson, r.version AS worldVersion
       FROM game_sessions s JOIN session_states st ON st.session_id = s.id
       LEFT JOIN world_revisions r ON r.id = s.world_revision_id WHERE s.id = ?`,
    )
    .get(sessionId) as SessionRow | undefined;
  if (!row) throw new MvpRepositoryError('session_not_found', '存档不存在。');
  return row;
}

export function renamePlayableSession(
  database: AppDatabase,
  sessionId: string,
  title: string,
): void {
  const result = database.client
    .prepare('UPDATE game_sessions SET title = ?, updated_at = ? WHERE id = ?')
    .run(title, new Date().toISOString(), sessionId);
  if (result.changes === 0) throw new MvpRepositoryError('session_not_found', '冒险存档不存在。');
}

export function getCampaignForSession(database: AppDatabase, sessionId: string) {
  const row = getSessionRow(database, sessionId);
  if (!row.worldRevisionId || !row.campaignId)
    throw new MvpRepositoryError('world_revision_missing', '旧存档尚未绑定可玩战役。');
  const campaignRow = database.client
    .prepare(
      'SELECT manifest_json AS manifestJson FROM campaigns WHERE revision_id = ? AND campaign_id = ?',
    )
    .get(row.worldRevisionId, row.campaignId) as { manifestJson: string } | undefined;
  if (!campaignRow) throw new MvpRepositoryError('campaign_not_found', '存档战役资料不存在。');
  const campaign = CampaignManifestSchema.parse(JSON.parse(campaignRow.manifestJson) as unknown);
  return getCampaignWithSessionLocations(database, sessionId, campaign);
}

export function getPlayerSession(
  database: AppDatabase,
  sessionId: string,
  profileName: string | null,
): PlayerSessionState {
  const row = getSessionRow(database, sessionId);
  const state = GameStateSchema.parse(JSON.parse(row.stateJson) as unknown);
  const campaign = getCampaignForSession(database, sessionId);
  const scene = campaign.scenes.find(
    (candidate) => candidate.id === state.campaignProgress.activeSceneId,
  );
  if (!scene) throw new MvpRepositoryError('campaign_not_found', '当前场景不存在。');
  const location = campaign.locations.find((candidate) => candidate.id === state.locationId);
  if (!location) throw new MvpRepositoryError('campaign_not_found', '当前位置不存在。');
  const presentIds =
    state.activeSceneCharacterIds.length > 0 ? state.activeSceneCharacterIds : scene.participantIds;
  const presentCharacters = [state.player, ...Object.values(state.entities)].filter(
    (entity) => presentIds.includes(entity.id) && entity.id !== state.player.id,
  );
  return PlayerSessionStateSchema.parse({
    id: row.id,
    title: row.title,
    status: row.status,
    worldId: row.worldId,
    worldVersion: row.worldVersion ?? 'legacy',
    campaignId: campaign.id,
    modelProfileId: row.modelProfileId,
    modelProfileName: profileName,
    revision: row.revision,
    currentScene: scene,
    state: {
      locationId: state.locationId,
      locationName: location.name,
      worldTime: state.worldTime,
      player: state.player,
      presentCharacters,
      inventory: state.inventory,
      reachableLocations: listAreaLocationDestinations(state, campaign, location.id).map(
        (destination) => ({
          ...destination,
          source: campaign.locations.some(
            (candidate) => candidate.id === destination.id && candidate.initiallyKnown,
          )
            ? 'world'
            : 'generated',
          parentLocationId:
            campaign.locations.find((candidate) => candidate.id === destination.id)
              ?.parentLocationId ?? null,
        }),
      ),
      storyOpportunities: campaign.storyNodes.flatMap((node) => {
        const status = state.storyNodeStates[node.id]?.status;
        return status === 'available' || status === 'active'
          ? [
              {
                id: node.id,
                title: node.title,
                objective: node.objective,
                status,
                nonBlocking: true as const,
              },
            ]
          : [];
      }),
      quests: Object.values(state.quests),
      relationships: state.relationships.map((relation) => ({
        targetId: relation.targetId,
        targetName: state.entities[relation.targetId]?.name ?? relation.targetId,
        dimensions: Object.fromEntries(
          Object.entries(relation.metrics).map(([key, score]) => [key, relationshipBand(score)]),
        ),
        recentFacts: relation.facts.slice(-3),
      })),
      knownFacts: state.knowledgeByEntity[state.player.id] ?? [],
    },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    lineage:
      row.parentSessionId &&
      row.branchFromSequence !== null &&
      row.branchAnchorType &&
      row.branchAnchorId
        ? {
            parentSessionId: row.parentSessionId,
            branchFromSequence: row.branchFromSequence,
            branchAnchorType: row.branchAnchorType,
            branchAnchorId: row.branchAnchorId,
          }
        : null,
  });
}

export function changeSessionProfile(
  database: AppDatabase,
  sessionId: string,
  profileId: string,
): void {
  const row = getSessionRow(database, sessionId);
  const now = new Date().toISOString();
  database.client.transaction(() => {
    database.client
      .prepare(
        `UPDATE game_sessions SET model_profile_id = ?, status = 'active', updated_at = ? WHERE id = ?`,
      )
      .run(profileId, now, sessionId);
    database.client
      .prepare(
        `INSERT INTO session_profile_changes
         (id, session_id, previous_profile_id, next_profile_id, changed_at) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(randomUUID(), sessionId, row.modelProfileId, profileId, now);
  })();
}

export function profileUsageCount(database: AppDatabase, profileId: string): number {
  return (
    database.client
      .prepare('SELECT COUNT(*) AS count FROM game_sessions WHERE model_profile_id = ?')
      .get(profileId) as { count: number }
  ).count;
}

export function saveEndpointConsent(
  database: AppDatabase,
  profileId: string,
  fingerprint: string,
  origins: string[],
): void {
  database.client
    .prepare(
      `INSERT INTO model_endpoint_consents
       (profile_id, endpoint_fingerprint, endpoint_origins_json, consented_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(profile_id) DO UPDATE SET endpoint_fingerprint = excluded.endpoint_fingerprint,
         endpoint_origins_json = excluded.endpoint_origins_json, consented_at = excluded.consented_at`,
    )
    .run(profileId, fingerprint, JSON.stringify(origins), new Date().toISOString());
}

export function getEndpointConsent(database: AppDatabase, profileId: string) {
  return database.client
    .prepare(
      `SELECT endpoint_fingerprint AS endpointFingerprint, endpoint_origins_json AS originsJson,
              consented_at AS consentedAt FROM model_endpoint_consents WHERE profile_id = ?`,
    )
    .get(profileId) as
    { endpointFingerprint: string; originsJson: string; consentedAt: string } | undefined;
}

export function createActionAttempt(
  database: AppDatabase,
  input: {
    sessionId: string;
    idempotencyKey: string;
    playerText: string;
    inputMode?: TurnAttempt['inputMode'];
    freedom?: number;
    detail?: number;
    channel?: TurnAttempt['channel'];
    targetEntityId?: string | null;
  },
): { attempt: TurnAttempt; created: boolean } {
  return database.client
    .transaction(() => {
      const row = getSessionRow(database, input.sessionId);
      const duplicate = database.client
        .prepare('SELECT * FROM action_attempts WHERE session_id = ? AND idempotency_key = ?')
        .get(input.sessionId, input.idempotencyKey);
      if (duplicate) return { attempt: parseAttempt(duplicate), created: false };
      const active = database.client
        .prepare(
          `SELECT id FROM action_attempts WHERE session_id = ? AND status IN
         ('received','parsing','resolving','retrieving','generating','validating') LIMIT 1`,
        )
        .get(input.sessionId);
      if (active) throw new MvpRepositoryError('active_attempt_exists', '该存档已有行动正在处理。');
      const pendingPostTurnJob = database.client
        .prepare(
          `SELECT id FROM post_turn_jobs
         WHERE session_id = ? AND status IN ('pending','running') LIMIT 1`,
        )
        .get(input.sessionId);
      if (pendingPostTurnJob)
        throw new MvpRepositoryError(
          'active_attempt_exists',
          '上一回合的记忆仍在整理，请稍后再继续行动。',
        );
      const now = new Date().toISOString();
      const attempt = TurnAttemptSchema.parse({
        id: randomUUID(),
        sessionId: input.sessionId,
        idempotencyKey: input.idempotencyKey,
        playerText: input.playerText,
        inputMode: input.inputMode ?? 'action',
        freedom: input.freedom ?? 50,
        detail: input.detail ?? 65,
        channel: input.channel ?? 'adventure',
        targetEntityId: input.targetEntityId ?? null,
        expectedRevision: row.revision,
        status: 'received',
        stageLabel: '已收到行动',
        turnId: null,
        errorCode: null,
        errorDetail: null,
        executionStartedAt: null,
        executionDeadlineAt: null,
        activeNodeId: null,
        activeRole: null,
        activeCallStartedAt: null,
        createdAt: now,
        updatedAt: now,
      });
      insertAttempt(database, attempt);
      return { attempt, created: true };
    })
    .immediate();
}

export function getActionAttempt(
  database: AppDatabase,
  sessionId: string,
  attemptId: string,
): TurnAttempt {
  const row = database.client
    .prepare('SELECT * FROM action_attempts WHERE id = ? AND session_id = ?')
    .get(attemptId, sessionId);
  if (!row) throw new MvpRepositoryError('attempt_not_found', '行动尝试不存在。');
  return parseAttempt(row);
}

export function getActionAttemptForTurn(
  database: AppDatabase,
  sessionId: string,
  turnId: string,
): TurnAttempt {
  const row = database.client
    .prepare(
      `SELECT * FROM action_attempts
       WHERE session_id = ? AND turn_id = ?
       ORDER BY updated_at DESC, rowid DESC
       LIMIT 1`,
    )
    .get(sessionId, turnId);
  if (!row) throw new MvpRepositoryError('attempt_not_found', '该回合没有可恢复的行动尝试记录。');
  return parseAttempt(row);
}

export function findActiveRegenerationAttempt(
  database: AppDatabase,
  input: {
    sessionId: string;
    turnId: string;
    playerText: string;
    inputMode: TurnAttempt['inputMode'];
    freedom: number;
    detail: number;
  },
): TurnAttempt | null {
  const row = database.client
    .prepare(
      `SELECT * FROM action_attempts
       WHERE session_id = ? AND idempotency_key LIKE ? AND player_text = ?
         AND input_mode = ? AND freedom = ? AND detail = ?
         AND status IN ('received','parsing','resolving','retrieving','generating','validating','retryable_failed')
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(
      input.sessionId,
      `regenerate:${input.turnId}:%`,
      input.playerText,
      input.inputMode,
      input.freedom,
      input.detail,
    );
  return row ? parseAttempt(row) : null;
}

export function recoverInterruptedAttempts(database: AppDatabase): number {
  const now = new Date();
  const rows = database.client
    .prepare(
      `SELECT id,
              session_id AS sessionId,
              execution_deadline_at AS deadline,
              active_node_id AS activeNodeId,
              active_role AS activeRole
       FROM action_attempts
       WHERE status IN ('received','parsing','resolving','retrieving','generating','validating')`,
    )
    .all() as Array<{
    id: string;
    deadline: string | null;
    sessionId: string;
    activeNodeId: string | null;
    activeRole: string | null;
  }>;
  for (const row of rows) {
    const deadline = row.deadline ? Date.parse(row.deadline) : 0;
    const timedOut = deadline > 0 && deadline <= now.getTime();
    recordAttemptFailure(database, {
      sessionId: row.sessionId,
      attemptId: row.id,
      checkpointNodeId: row.activeNodeId,
      failedRole: row.activeRole as ModelTaskRole | null,
      failedStage: row.activeNodeId,
      failureClass: 'model_transport',
      errorCode: timedOut ? 'workflow_timeout' : 'service_restart_interrupted',
      errorDetail: timedOut
        ? '服务重启时该工作流已超过总时限。'
        : '服务重启中断了正在运行的模型请求，之前通过校验的断点仍可复用。',
      retryableAtCheckpoint: true,
      reusableCheckpointCount: countReusableAttemptCheckpoints(database, row.sessionId, row.id),
      retryOrdinal: 0,
    });
    updateActionAttempt(database, row.id, {
      status: 'retryable_failed',
      stageLabel: timedOut ? '工作流已达到总时限' : '服务重启中断，可从断点恢复',
      errorCode: timedOut ? 'workflow_timeout' : 'service_restart_interrupted',
      errorDetail: timedOut
        ? '服务重启时该工作流已超过总时限。'
        : '服务重启中断了正在运行的模型请求，之前通过校验的断点仍可复用。',
      activeNodeId: null,
      activeRole: null,
      activeCallStartedAt: null,
    });
  }
  return rows.length;
}

export function saveBlockedContinuityDraft(
  database: AppDatabase,
  input: { attemptId: string; narration: string; hardConflicts: string[] },
) {
  const parsed = BlockedContinuityDraftResponseSchema.parse({
    ...input,
    createdAt: new Date().toISOString(),
  });
  database.client
    .prepare(
      `INSERT INTO blocked_continuity_drafts
       (attempt_id, narration, hard_conflicts_json, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(attempt_id) DO UPDATE SET
         narration = excluded.narration,
         hard_conflicts_json = excluded.hard_conflicts_json,
         created_at = excluded.created_at`,
    )
    .run(
      parsed.attemptId,
      parsed.narration,
      JSON.stringify(parsed.hardConflicts),
      parsed.createdAt,
    );
  return parsed;
}

export function getBlockedContinuityDraft(
  database: AppDatabase,
  sessionId: string,
  attemptId: string,
) {
  const attempt = getActionAttempt(database, sessionId, attemptId);
  if (
    attempt.status !== 'retryable_failed' ||
    ![
      'continuity_conflict',
      'npc_voice_consistency_conflict',
      'story_directive_not_narrated',
    ].includes(attempt.errorCode ?? '')
  )
    throw new MvpRepositoryError(
      'continuity_draft_not_available',
      '该行动没有可查看的连续性阻止草稿。',
    );
  const row = database.client
    .prepare(
      `SELECT attempt_id AS attemptId, narration, hard_conflicts_json AS hardConflictsJson,
              created_at AS createdAt
       FROM blocked_continuity_drafts WHERE attempt_id = ?`,
    )
    .get(attemptId) as Record<string, unknown> | undefined;
  if (!row)
    throw new MvpRepositoryError(
      'continuity_draft_not_available',
      '该行动没有可查看的连续性阻止草稿。',
    );
  return BlockedContinuityDraftResponseSchema.parse({
    attemptId: row.attemptId,
    narration: row.narration,
    hardConflicts: JSON.parse(String(row.hardConflictsJson)) as unknown,
    createdAt: row.createdAt,
  });
}

function deleteBlockedContinuityDraft(database: AppDatabase, attemptId: string) {
  database.client
    .prepare('DELETE FROM blocked_continuity_drafts WHERE attempt_id = ?')
    .run(attemptId);
}

export function updateActionAttempt(
  database: AppDatabase,
  attemptId: string,
  patch: Partial<
    Pick<
      TurnAttempt,
      | 'status'
      | 'stageLabel'
      | 'turnId'
      | 'errorCode'
      | 'errorDetail'
      | 'executionStartedAt'
      | 'executionDeadlineAt'
      | 'activeNodeId'
      | 'activeRole'
      | 'activeCallStartedAt'
    >
  >,
): TurnAttempt {
  const row = database.client.prepare('SELECT * FROM action_attempts WHERE id = ?').get(attemptId);
  if (!row) throw new MvpRepositoryError('attempt_not_found', '行动尝试不存在。');
  const current = parseAttempt(row);
  const next = TurnAttemptSchema.parse({
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  });
  database.client
    .prepare(
      `UPDATE action_attempts SET status = ?, stage_label = ?, turn_id = ?, error_code = ?,
       error_detail = ?, execution_started_at = ?, execution_deadline_at = ?, active_node_id = ?,
       active_role = ?, active_call_started_at = ?, updated_at = ? WHERE id = ?`,
    )
    .run(
      next.status,
      next.stageLabel,
      next.turnId,
      next.errorCode,
      next.errorDetail,
      next.executionStartedAt,
      next.executionDeadlineAt,
      next.activeNodeId,
      next.activeRole,
      next.activeCallStartedAt,
      next.updatedAt,
      attemptId,
    );
  return next;
}

export function resetAttemptForRetry(database: AppDatabase, sessionId: string, attemptId: string) {
  return database.client.transaction(() => {
    const attempt = getActionAttempt(database, sessionId, attemptId);
    if (attempt.status !== 'retryable_failed')
      throw new MvpRepositoryError('attempt_not_retryable', '该行动当前不可重试。');
    if (getSessionRow(database, sessionId).revision !== attempt.expectedRevision)
      throw new MvpRepositoryError('stale_revision', '存档已经变化，不能重试旧行动。');
    deleteBlockedContinuityDraft(database, attemptId);
    return updateActionAttempt(database, attemptId, {
      status: 'received',
      stageLabel: '等待重新处理',
      errorCode: null,
      errorDetail: null,
      executionStartedAt: null,
      executionDeadlineAt: null,
      activeNodeId: null,
      activeRole: null,
      activeCallStartedAt: null,
    });
  })();
}

export function getValidatedAttemptCheckpoint(
  database: AppDatabase,
  input: AttemptCheckpointLookup,
): unknown {
  const row = database.client
    .prepare(
      `SELECT artifact_json AS artifactJson
       FROM attempt_stage_checkpoints
       WHERE session_id = ?
         AND attempt_id = ?
         AND node_id = ?
         AND input_hash = ?
         AND state_revision = ?
         AND timeline_generation = ?
         AND schema_version = ?
         AND status = 'validated'
       ORDER BY updated_at DESC
       LIMIT 1`,
    )
    .get(
      input.sessionId,
      input.attemptId,
      input.nodeId,
      input.inputHash,
      input.stateRevision,
      input.timelineGeneration,
      input.schemaVersion,
    ) as { artifactJson: string } | undefined;
  return row ? (JSON.parse(row.artifactJson) as unknown) : null;
}

export function upsertAttemptCheckpoint(
  database: AppDatabase,
  input: AttemptCheckpointInput,
): void {
  const now = new Date().toISOString();
  database.client
    .prepare(
      `INSERT INTO attempt_stage_checkpoints
       (id, session_id, attempt_id, node_id, stage, role, status, input_hash, context_hash,
        upstream_hash, state_revision, timeline_generation, schema_version, artifact_json,
        artifact_hash, model_config_snapshot_json, created_at, updated_at, invalidated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'validated', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
       ON CONFLICT(attempt_id, node_id, input_hash) DO UPDATE SET
         status = 'validated',
         stage = excluded.stage,
         role = excluded.role,
         context_hash = excluded.context_hash,
         upstream_hash = excluded.upstream_hash,
         state_revision = excluded.state_revision,
         timeline_generation = excluded.timeline_generation,
         schema_version = excluded.schema_version,
         artifact_json = excluded.artifact_json,
         artifact_hash = excluded.artifact_hash,
         model_config_snapshot_json = excluded.model_config_snapshot_json,
         updated_at = excluded.updated_at,
         invalidated_at = NULL`,
    )
    .run(
      randomUUID(),
      input.sessionId,
      input.attemptId,
      input.nodeId,
      input.stage,
      input.role,
      input.inputHash,
      input.contextHash,
      input.upstreamHash,
      input.stateRevision,
      input.timelineGeneration,
      input.schemaVersion,
      JSON.stringify(input.artifactJson),
      input.artifactHash,
      input.modelConfigSnapshot === undefined ? null : JSON.stringify(input.modelConfigSnapshot),
      now,
      now,
    );
}

export function countReusableAttemptCheckpoints(
  database: AppDatabase,
  sessionId: string,
  attemptId: string,
): number {
  return (
    database.client
      .prepare(
        `SELECT COUNT(*) AS count
         FROM attempt_stage_checkpoints
         WHERE session_id = ? AND attempt_id = ? AND status = 'validated'`,
      )
      .get(sessionId, attemptId) as { count: number }
  ).count;
}

export function invalidateAttemptCheckpoint(
  database: AppDatabase,
  sessionId: string,
  attemptId: string,
  nodeId: string | null | undefined,
): void {
  if (!nodeId) return;
  database.client
    .prepare(
      `UPDATE attempt_stage_checkpoints
       SET status = 'invalidated', invalidated_at = ?, updated_at = ?
       WHERE session_id = ? AND attempt_id = ? AND node_id = ? AND status = 'validated'`,
    )
    .run(new Date().toISOString(), new Date().toISOString(), sessionId, attemptId, nodeId);
}

export function recordAttemptFailure(
  database: AppDatabase,
  input: AttemptFailureInput,
): AttemptRecoveryFailure {
  const now = new Date().toISOString();
  const failure = AttemptRecoveryFailureSchema.parse({
    id: randomUUID(),
    attemptId: input.attemptId,
    checkpointNodeId: input.checkpointNodeId,
    failedRole: input.failedRole,
    failedStage: input.failedStage,
    failureClass: AttemptFailureClassSchema.parse(input.failureClass),
    errorCode: input.errorCode,
    errorDetail: input.errorDetail,
    retryableAtCheckpoint: input.retryableAtCheckpoint,
    reusableCheckpointCount: input.reusableCheckpointCount,
    retryOrdinal: input.retryOrdinal,
    resolvedAt: null,
    createdAt: now,
  });
  database.client
    .prepare(
      `INSERT INTO attempt_failures
       (id, session_id, attempt_id, checkpoint_node_id, failed_role, failed_stage,
        failure_class, error_code, error_detail, retryable_at_checkpoint,
        reusable_checkpoint_count, retry_ordinal, resolved_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    )
    .run(
      failure.id,
      input.sessionId,
      input.attemptId,
      input.checkpointNodeId,
      input.failedRole,
      input.failedStage,
      input.failureClass,
      input.errorCode,
      input.errorDetail,
      input.retryableAtCheckpoint ? 1 : 0,
      input.reusableCheckpointCount,
      input.retryOrdinal,
      now,
    );
  return failure;
}

export function markAttemptFailureResolved(
  database: AppDatabase,
  sessionId: string,
  attemptId: string,
  failureId: string,
): void {
  database.client
    .prepare(
      `UPDATE attempt_failures
       SET resolved_at = COALESCE(resolved_at, ?)
       WHERE id = ? AND session_id = ? AND attempt_id = ?`,
    )
    .run(new Date().toISOString(), failureId, sessionId, attemptId);
}

export function getLatestAttemptFailure(
  database: AppDatabase,
  sessionId: string,
  attemptId: string,
): AttemptRecoveryFailure | null {
  const row = database.client
    .prepare(
      `SELECT id, attempt_id AS attemptId, checkpoint_node_id AS checkpointNodeId,
              failed_role AS failedRole, failed_stage AS failedStage,
              failure_class AS failureClass, error_code AS errorCode, error_detail AS errorDetail,
              retryable_at_checkpoint AS retryableAtCheckpoint,
              reusable_checkpoint_count AS reusableCheckpointCount, retry_ordinal AS retryOrdinal,
              resolved_at AS resolvedAt, created_at AS createdAt
       FROM attempt_failures
       WHERE session_id = ? AND attempt_id = ?
       ORDER BY created_at DESC, rowid DESC
       LIMIT 1`,
    )
    .get(sessionId, attemptId) as Record<string, unknown> | undefined;
  if (!row) return null;
  return parseAttemptFailureRow(row);
}

export function getAttemptRecovery(
  database: AppDatabase,
  input: {
    sessionId: string;
    attemptId: string;
    primaryModel: string | null;
    fallbackModel: string | null;
    rerunRoles?: ModelTaskRole[];
  },
): AttemptRecovery {
  const attempt = getActionAttempt(database, input.sessionId, input.attemptId);
  const failures = (
    database.client
      .prepare(
        `SELECT id, attempt_id AS attemptId, checkpoint_node_id AS checkpointNodeId,
                failed_role AS failedRole, failed_stage AS failedStage,
                failure_class AS failureClass, error_code AS errorCode, error_detail AS errorDetail,
                retryable_at_checkpoint AS retryableAtCheckpoint,
                reusable_checkpoint_count AS reusableCheckpointCount, retry_ordinal AS retryOrdinal,
                resolved_at AS resolvedAt, created_at AS createdAt
         FROM attempt_failures
         WHERE session_id = ? AND attempt_id = ?
         ORDER BY created_at ASC, rowid ASC`,
      )
      .all(input.sessionId, input.attemptId) as Array<Record<string, unknown>>
  ).map(parseAttemptFailureRow);
  const unresolved = failures.filter((failure) => failure.resolvedAt === null);
  const latest = unresolved[unresolved.length - 1] ?? failures[failures.length - 1];
  return AttemptRecoverySchema.parse({
    attemptId: attempt.id,
    failureId: latest?.resolvedAt === null ? latest.id : null,
    failureClass: latest?.resolvedAt === null ? latest.failureClass : null,
    failedRole: latest?.resolvedAt === null ? latest.failedRole : null,
    failedStage: latest?.resolvedAt === null ? latest.failedStage : null,
    retryable:
      attempt.status === 'retryable_failed' &&
      latest?.resolvedAt === null &&
      latest.retryableAtCheckpoint,
    reusableCheckpointCount: countReusableAttemptCheckpoints(
      database,
      input.sessionId,
      input.attemptId,
    ),
    rerunRoles: input.rerunRoles ?? (latest?.failedRole ? [latest.failedRole] : []),
    primaryModel: input.primaryModel,
    fallbackModel: input.fallbackModel,
    failures,
  });
}

export function replaceFailedActionAttempt(
  database: AppDatabase,
  input: {
    sessionId: string;
    failedAttemptId: string;
    idempotencyKey: string;
    playerText: string;
    inputMode: TurnAttempt['inputMode'];
    freedom: number;
    detail?: number;
  },
): { attempt: TurnAttempt; created: boolean } {
  return database.client.transaction(() => {
    const previous = getActionAttempt(database, input.sessionId, input.failedAttemptId);
    const retryToken = createHash('sha256').update(input.idempotencyKey).digest('hex');
    const regenerationTurnId = previous.idempotencyKey.startsWith('regenerate:')
      ? previous.idempotencyKey.split(':')[1]
      : null;
    const replacementKey = regenerationTurnId
      ? `regenerate:${regenerationTurnId}:restart:${previous.id}:${retryToken}`
      : `restart:${previous.id}:${retryToken}`;
    const duplicate = database.client
      .prepare('SELECT * FROM action_attempts WHERE session_id = ? AND idempotency_key = ?')
      .get(input.sessionId, replacementKey);
    if (duplicate) return { attempt: parseAttempt(duplicate), created: false };
    if (!['retryable_failed', 'clarification_required'].includes(previous.status))
      throw new MvpRepositoryError('attempt_not_retryable', '该未完成回合当前不可重新尝试。');
    if (getSessionRow(database, input.sessionId).revision !== previous.expectedRevision)
      throw new MvpRepositoryError('stale_revision', '存档已经变化，不能重新开始旧回合。');

    const replacement = createActionAttempt(database, {
      sessionId: input.sessionId,
      idempotencyKey: replacementKey,
      playerText: input.playerText,
      inputMode: input.inputMode,
      freedom: input.freedom,
      detail: input.detail ?? 65,
      channel: previous.channel,
      targetEntityId: previous.targetEntityId,
    });
    updateActionAttempt(database, previous.id, {
      status: 'cancelled',
      stageLabel: '已放弃并由修改后的本回合替代',
    });
    deleteBlockedContinuityDraft(database, previous.id);
    return replacement;
  })();
}

export function commitActionTurn(
  database: AppDatabase,
  input: {
    attempt: TurnAttempt;
    turn: NarrativeTurn;
    nextState: GameStateV4;
    contextManifest: ContextManifest;
    modelCalls: ModelCallSummary[];
    sceneParticipantIds: string[];
    knowledgeEvents: Array<TurnKnowledgeEventProposal & { source: 'rule' | 'continuity' }>;
    deliveries: PendingCorrespondenceDelivery[];
    dispatchJobs: Array<{
      id: string;
      characterId: string;
      kind: 'reply' | 'initiative';
      replyToMessageId: string | null;
      triggerTurnId: string;
      purpose: string;
      requiredFactIds: string[];
      dueTurn: number;
      dedupeKey: string;
      status: 'pending' | 'failed';
      lastErrorCode: string | null;
    }>;
    telex?: {
      characterId: string;
      body: string;
      messageId: string;
    };
    applyDerived?: () => void;
  },
): void {
  const turn = NarrativeTurnSchema.parse(input.turn);
  const nextState = GameStateV4Schema.parse(input.nextState);
  const context = ContextManifestSchema.parse(input.contextManifest);
  const now = new Date().toISOString();
  database.client.transaction(() => {
    const stateRow = database.client
      .prepare('SELECT revision FROM session_states WHERE session_id = ?')
      .get(input.attempt.sessionId) as { revision: number } | undefined;
    if (!stateRow) throw new MvpRepositoryError('session_not_found', '存档不存在。');
    if (stateRow.revision !== input.attempt.expectedRevision)
      throw new MvpRepositoryError('stale_revision', '状态修订已变化，行动结果已作废。');
    database.client
      .prepare(
        `INSERT INTO turns
         (id, session_id, sequence, player_action_json, resolution_json, narration, channel,
          target_entity_id, model_metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        turn.turnId,
        turn.sessionId,
        turn.sequence,
        JSON.stringify(turn.playerAction),
        JSON.stringify(turn.resolution),
        turn.narration,
        turn.playerAction.channel,
        turn.playerAction.targetEntityId,
        JSON.stringify({ calls: input.modelCalls }),
        turn.createdAt,
      );
    database.client
      .prepare(
        `INSERT INTO narrative_versions
         (id, turn_id, version, narration, context_manifest_json, input_json, selected, created_at)
         VALUES (?, ?, 1, ?, ?, ?, 1, ?)`,
      )
      .run(
        randomUUID(),
        turn.turnId,
        turn.narration,
        JSON.stringify(context),
        JSON.stringify({
          text: turn.playerAction.text,
          inputMode: turn.playerAction.inputMode,
          freedom: turn.playerAction.freedom,
          detail: turn.playerAction.detail,
        }),
        turn.createdAt,
      );
    database.client
      .prepare(
        'UPDATE session_states SET revision = ?, state_json = ?, updated_at = ? WHERE session_id = ?',
      )
      .run(turn.sequence, JSON.stringify(nextState), turn.createdAt, turn.sessionId);
    database.client
      .prepare('UPDATE game_sessions SET updated_at = ? WHERE id = ?')
      .run(turn.createdAt, turn.sessionId);
    database.client
      .prepare(
        `UPDATE action_attempts SET status = ?, stage_label = ?, turn_id = ?, error_code = NULL,
         error_detail = NULL, execution_started_at = NULL, execution_deadline_at = NULL,
         active_node_id = NULL, active_role = NULL, active_call_started_at = NULL, updated_at = ? WHERE id = ?`,
      )
      .run(
        turn.resolution.accepted ? 'completed' : 'rejected',
        turn.resolution.accepted ? '回合完成' : '行动未能执行',
        turn.turnId,
        now,
        input.attempt.id,
      );
    database.client
      .prepare(
        `INSERT INTO post_turn_jobs
         (id, session_id, turn_id, kind, status, attempts, role, created_at, updated_at)
         VALUES (?, ?, ?, 'memory_extraction', 'pending', 0, 'memory_extraction', ?, ?)`,
      )
      .run(randomUUID(), turn.sessionId, turn.turnId, now, now);
    database.client
      .prepare(
        `INSERT INTO post_turn_jobs
         (id, session_id, turn_id, kind, status, attempts, role, created_at, updated_at)
         VALUES (?, ?, ?, 'todo_resolution', 'pending', 0, 'todo_resolution', ?, ?)`,
      )
      .run(randomUUID(), turn.sessionId, turn.turnId, now, now);
    if (turn.resolution.sceneAdvanced) {
      database.client
        .prepare(
          `INSERT INTO post_turn_jobs
           (id, session_id, turn_id, kind, status, attempts, role, created_at, updated_at)
           VALUES (?, ?, ?, 'memory_compression', 'pending', 0, 'memory_compression', ?, ?)`,
        )
        .run(randomUUID(), turn.sessionId, turn.turnId, now, now);
    }
    if (input.telex) {
      database.client
        .prepare(
          `INSERT INTO telex_messages
           (id, session_id, character_id, direction, body, status, source_turn_id,
            sent_at_turn, reply_to_id, origin, phase, ordinal, referenced_fact_ids_json,
            dispatch_job_id, read_at, created_at)
           VALUES (?, ?, ?, 'outgoing', ?, 'sent', ?, ?, NULL, 'player', 'after_action', 10,
                   '[]', NULL, ?, ?)`,
        )
        .run(
          input.telex.messageId,
          turn.sessionId,
          input.telex.characterId,
          input.telex.body,
          turn.turnId,
          turn.sequence,
          now,
          now,
        );
      database.client
        .prepare('DELETE FROM telex_drafts WHERE session_id = ? AND character_id = ?')
        .run(turn.sessionId, input.telex.characterId);
    }

    const insertDispatch = database.client.prepare(
      `INSERT OR IGNORE INTO telex_dispatch_jobs
       (id, session_id, character_id, kind, reply_to_message_id, trigger_turn_id, purpose,
        required_fact_ids_json, due_turn, dedupe_key, status, attempts, last_error_code,
        created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const job of input.dispatchJobs)
      insertDispatch.run(
        job.id,
        turn.sessionId,
        job.characterId,
        job.kind,
        job.replyToMessageId,
        job.triggerTurnId,
        job.purpose,
        JSON.stringify(job.requiredFactIds),
        job.dueTurn,
        job.dedupeKey,
        job.status,
        job.status === 'failed' ? 1 : 0,
        job.lastErrorCode,
        now,
        now,
      );

    const insertDelivery = database.client.prepare(
      `INSERT INTO telex_messages
       (id, session_id, character_id, direction, body, status, source_turn_id, sent_at_turn,
        reply_to_id, origin, phase, ordinal, referenced_fact_ids_json, dispatch_job_id,
        read_at, created_at)
       VALUES (?, ?, ?, 'incoming', ?, 'delivered', ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    );
    for (const delivery of input.deliveries) {
      insertDelivery.run(
        delivery.messageId,
        turn.sessionId,
        delivery.characterId,
        delivery.body,
        turn.turnId,
        turn.sequence,
        delivery.replyToId,
        delivery.origin,
        delivery.phase,
        delivery.ordinal,
        JSON.stringify(delivery.referencedFactIds),
        delivery.jobId,
        now,
      );
      if (delivery.jobId)
        database.client
          .prepare(
            `UPDATE telex_dispatch_jobs SET status = 'completed', last_error_code = NULL,
             updated_at = ? WHERE id = ?`,
          )
          .run(now, delivery.jobId);
      const dossierRow = database.client
        .prepare(
          `SELECT dossiers.manifest_json AS manifestJson
           FROM game_sessions sessions JOIN character_dossiers dossiers
             ON dossiers.revision_id = sessions.world_revision_id
            AND dossiers.character_id = ?
           WHERE sessions.id = ?`,
        )
        .get(delivery.characterId, turn.sessionId) as { manifestJson: string } | undefined;
      const displayName = dossierRow
        ? CharacterDossierManifestSchema.parse(JSON.parse(dossierRow.manifestJson)).displayName
        : delivery.characterId;
      database.client
        .prepare(
          `INSERT INTO player_notifications
           (id, session_id, type, title, message, entity_id, created_turn, read_at, created_at)
           VALUES (?, ?, 'telex_received', ?, ?, ?, ?, NULL, ?)`,
        )
        .run(
          randomUUID(),
          turn.sessionId,
          `收到 ${displayName} 的电报`,
          delivery.origin === 'initiative'
            ? '对方主动发来一份私人电报。'
            : '一份新的私人电报已经送达。',
          delivery.characterId,
          turn.sequence,
          now,
        );
    }

    const insertKnowledge = database.client.prepare(
      `INSERT INTO turn_knowledge_events
       (id, session_id, turn_id, turn_sequence, summary, entity_ids_json, fact_ids_json,
        tags_json, location_id, from_location_id, to_location_id, location_path_json,
        plot_ids_json, known_by_json, visibility, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const event of input.knowledgeEvents) {
      const knownBy =
        event.visibility === 'public'
          ? []
          : event.visibility === 'protagonist'
            ? [nextState.player.id]
            : [...new Set([nextState.player.id, ...input.sceneParticipantIds, ...event.entityIds])];
      insertKnowledge.run(
        randomUUID(),
        turn.sessionId,
        turn.turnId,
        turn.sequence,
        event.summary,
        JSON.stringify(event.entityIds),
        JSON.stringify(event.factIds),
        JSON.stringify(event.tags),
        nextState.locationId,
        event.fromLocationId ?? null,
        event.toLocationId ?? null,
        JSON.stringify(event.locationPath ?? []),
        JSON.stringify(nextState.campaignProgress.activePlotIds),
        JSON.stringify(knownBy),
        event.visibility,
        event.source,
        now,
      );
    }
    input.applyDerived?.();
    queueStoryJob(database, turn.sessionId, turn.turnId, turn.sequence, now);
  })();
  refreshSessionCheckpoint(database, turn.sessionId, turn.sequence);
}

export function listTurns(database: AppDatabase, sessionId: string, cursor?: string, limit = 50) {
  getSessionRow(database, sessionId);
  const offset = cursor ? Number(Buffer.from(cursor, 'base64url').toString('utf8')) || 0 : 0;
  const rows = database.client
    .prepare(`SELECT * FROM turns WHERE session_id = ? ORDER BY sequence ASC LIMIT ? OFFSET ?`)
    .all(sessionId, Math.min(Math.max(limit, 1), 100) + 1, offset) as Array<
    Record<string, unknown>
  >;
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit).map(parseTurnRow);
  return TurnListResponseSchema.parse({
    turns: page,
    nextCursor: hasMore ? Buffer.from(String(offset + limit)).toString('base64url') : null,
  });
}

export function getLatestTurn(database: AppDatabase, sessionId: string): NarrativeTurn {
  const row = database.client
    .prepare('SELECT * FROM turns WHERE session_id = ? ORDER BY sequence DESC LIMIT 1')
    .get(sessionId);
  if (!row) throw new MvpRepositoryError('turn_not_found', '存档还没有可重新生成的回合。');
  return parseTurnRow(row as Record<string, unknown>);
}

export function getTurnById(
  database: AppDatabase,
  sessionId: string,
  turnId: string,
): NarrativeTurn {
  const row = database.client
    .prepare('SELECT * FROM turns WHERE session_id = ? AND id = ?')
    .get(sessionId, turnId);
  if (!row) throw new MvpRepositoryError('turn_not_found', '指定回合不存在。');
  return parseTurnRow(row as Record<string, unknown>);
}

export function replaceLatestNarration(
  database: AppDatabase,
  sessionId: string,
  turnId: string,
  playerAction: PlayerAction,
  narration: string,
  context: ContextManifest,
): void {
  const latest = getLatestTurn(database, sessionId);
  if (latest.turnId !== turnId)
    throw new MvpRepositoryError('latest_turn_only', 'MVP只允许重新生成最新回合。');
  const turnMeta = database.client
    .prepare('SELECT regeneration_count AS regenerationCount FROM turns WHERE id = ?')
    .get(turnId) as { regenerationCount: number };
  const now = new Date().toISOString();
  database.client.transaction(() => {
    database.client.prepare('DELETE FROM narrative_versions WHERE turn_id = ?').run(turnId);
    database.client
      .prepare(
        `INSERT INTO narrative_versions
         (id, turn_id, version, narration, context_manifest_json, input_json, selected, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
      )
      .run(
        randomUUID(),
        turnId,
        turnMeta.regenerationCount + 2,
        narration,
        JSON.stringify(context),
        JSON.stringify({
          text: playerAction.text,
          inputMode: playerAction.inputMode,
          freedom: playerAction.freedom,
          detail: playerAction.detail,
        }),
        now,
      );
    database.client
      .prepare(
        `UPDATE turns SET player_action_json = ?, narration = ?, channel = ?, target_entity_id = ?,
         regeneration_count = regeneration_count + 1, regenerated_at = ? WHERE id = ?`,
      )
      .run(
        JSON.stringify(playerAction),
        narration,
        playerAction.channel,
        playerAction.targetEntityId,
        now,
        turnId,
      );
    queueStoryJob(database, sessionId, turnId, latest.sequence, now);
  })();
  refreshSessionCheckpoint(database, sessionId, latest.sequence);
}

export function insertModelCallRecord(
  database: AppDatabase,
  sessionId: string,
  attemptId: string | null,
  turnId: string | null,
  call: ModelCallSummary,
): void {
  database.client
    .prepare(
      `INSERT INTO model_call_records
       (id, session_id, attempt_id, turn_id, role, model, duration_ms, prompt_tokens,
        completion_tokens, finish_reason, returned_fields_json, status, error_code, error_detail,
        checkpoint_node_id, retry_ordinal, model_source, input_hash, output_hash, provider,
        endpoint, status_code, upstream_type, upstream_code, upstream_message, request_id,
        retry_after_ms, input_token_estimate, output_token_limit, context_window,
        context_trimmed_entries_json, failure_class, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      randomUUID(),
      sessionId,
      attemptId,
      turnId,
      call.role,
      call.model,
      call.durationMs,
      call.promptTokens,
      call.completionTokens,
      call.finishReason,
      JSON.stringify(call.returnedFields),
      call.status,
      call.errorCode,
      call.errorDetail,
      call.checkpointNodeId ?? null,
      call.retryOrdinal ?? 0,
      call.modelSource ?? 'primary',
      call.inputHash ?? null,
      call.outputHash ?? null,
      call.provider ?? null,
      call.endpoint ?? null,
      call.statusCode ?? null,
      call.upstreamType ?? null,
      call.upstreamCode ?? null,
      call.upstreamMessage ?? null,
      call.requestId ?? null,
      call.retryAfterMs ?? null,
      call.inputTokenEstimate ?? null,
      call.outputTokenLimit ?? null,
      call.contextWindow ?? null,
      call.contextTrimmedEntries ? JSON.stringify(call.contextTrimmedEntries) : null,
      call.failureClass ?? null,
      new Date().toISOString(),
    );
}

export function getAttemptDiagnostics(database: AppDatabase, sessionId: string, attemptId: string) {
  const attempt = getActionAttempt(database, sessionId, attemptId);
  const rows = database.client
    .prepare(
      `SELECT id, role, model, duration_ms AS durationMs, prompt_tokens AS promptTokens,
              completion_tokens AS completionTokens, finish_reason AS finishReason,
              returned_fields_json AS returnedFieldsJson, status, error_code AS errorCode,
              error_detail AS errorDetail, checkpoint_node_id AS checkpointNodeId,
              retry_ordinal AS retryOrdinal, model_source AS modelSource,
              input_hash AS inputHash, output_hash AS outputHash,
              provider, endpoint, status_code AS statusCode,
              upstream_type AS upstreamType, upstream_code AS upstreamCode,
              upstream_message AS upstreamMessage, request_id AS requestId,
              retry_after_ms AS retryAfterMs, input_token_estimate AS inputTokenEstimate,
              output_token_limit AS outputTokenLimit, context_window AS contextWindow,
              context_trimmed_entries_json AS contextTrimmedEntriesJson,
              failure_class AS failureClass, created_at AS createdAt
       FROM model_call_records
       WHERE session_id = ? AND attempt_id = ?
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(sessionId, attemptId) as Array<Record<string, unknown>>;
  return TurnAttemptDiagnosticsResponseSchema.parse({
    attemptId,
    status: attempt.status,
    stageLabel: attempt.stageLabel,
    errorCode: attempt.errorCode,
    errorDetail: attempt.errorDetail,
    executionStartedAt: attempt.executionStartedAt,
    executionDeadlineAt: attempt.executionDeadlineAt,
    activeNodeId: attempt.activeNodeId,
    activeRole: attempt.activeRole,
    activeCallStartedAt: attempt.activeCallStartedAt,
    calls: rows.map((row) => {
      const promptTokens = typeof row.promptTokens === 'number' ? row.promptTokens : null;
      const completionTokens =
        typeof row.completionTokens === 'number' ? row.completionTokens : null;
      return {
        id: row.id,
        role: row.role,
        model: row.model,
        durationMs: row.durationMs,
        promptTokens,
        completionTokens,
        totalTokens:
          promptTokens === null && completionTokens === null
            ? null
            : (promptTokens ?? 0) + (completionTokens ?? 0),
        finishReason: row.finishReason ?? null,
        returnedFields:
          typeof row.returnedFieldsJson === 'string'
            ? (JSON.parse(row.returnedFieldsJson) as unknown)
            : [],
        status: row.status,
        errorCode: row.errorCode ?? null,
        errorDetail: row.errorDetail ?? null,
        checkpointNodeId: row.checkpointNodeId ?? null,
        retryOrdinal: row.retryOrdinal ?? 0,
        modelSource: row.modelSource ?? 'primary',
        inputHash: row.inputHash ?? null,
        outputHash: row.outputHash ?? null,
        failureClass: row.failureClass ?? null,
        provider: row.provider ?? null,
        endpoint: row.endpoint ?? null,
        statusCode: row.statusCode ?? null,
        upstreamType: row.upstreamType ?? null,
        upstreamCode: row.upstreamCode ?? null,
        upstreamMessage: row.upstreamMessage ?? null,
        requestId: row.requestId ?? null,
        retryAfterMs: row.retryAfterMs ?? null,
        inputTokenEstimate: row.inputTokenEstimate ?? null,
        outputTokenLimit: row.outputTokenLimit ?? null,
        contextWindow: row.contextWindow ?? null,
        contextTrimmedEntries:
          typeof row.contextTrimmedEntriesJson === 'string'
            ? (JSON.parse(row.contextTrimmedEntriesJson) as unknown)
            : [],
        createdAt: row.createdAt,
      };
    }),
  });
}

export function getLoreForContext(
  database: AppDatabase,
  revisionId: string,
  requiredIds: string[],
  playerText: string,
) {
  const rows = database.client
    .prepare(
      'SELECT lore_id AS loreId, title, metadata_json AS metadataJson, content FROM revision_lore_entries WHERE revision_id = ?',
    )
    .all(revisionId) as Array<{
    loreId: string;
    title: string;
    metadataJson: string;
    content: string;
  }>;
  const normalized = playerText.toLocaleLowerCase('zh-CN');
  return rows
    .map((row) => ({
      ...row,
      metadata: JSON.parse(row.metadataJson) as {
        triggers?: string[];
        aliases?: string[];
        priority?: number;
        alwaysInclude?: boolean;
      },
    }))
    .filter(
      (row) =>
        requiredIds.includes(row.loreId) ||
        row.metadata.alwaysInclude ||
        [...(row.metadata.triggers ?? []), ...(row.metadata.aliases ?? [])].some((term) =>
          normalized.includes(term.toLocaleLowerCase('zh-CN')),
        ),
    )
    .sort((a, b) => (b.metadata.priority ?? 50) - (a.metadata.priority ?? 50));
}

export function exportSessionArchive(
  database: AppDatabase,
  sessionId: string,
  profile: { id: string; name: string; endpointFingerprint: string } | null,
) {
  const row = getSessionRow(database, sessionId);
  const activeTimelineWork = database.client
    .prepare(
      `SELECT 1 FROM action_attempts WHERE session_id = ? AND status IN
       ('received','parsing','resolving','retrieving','generating','validating')
       UNION ALL
       SELECT 1 FROM post_turn_jobs WHERE session_id = ? AND status IN ('pending','running')
       LIMIT 1`,
    )
    .get(sessionId, sessionId);
  if (activeTimelineWork)
    throw new MvpRepositoryError('active_attempt_exists', '存档仍在整理当前回合，请完成后再导出。');
  if (!row.worldRevisionId || !row.campaignId || !row.worldVersion)
    throw new MvpRepositoryError('world_revision_missing', '旧存档暂不支持导出。');
  const revision = database.client
    .prepare('SELECT checksum FROM world_revisions WHERE id = ?')
    .get(row.worldRevisionId) as { checksum: string } | undefined;
  if (!revision) throw new MvpRepositoryError('world_revision_missing', '世界修订不存在。');
  const tableRows = (table: string) =>
    database.client.prepare(`SELECT * FROM ${table} WHERE session_id = ?`).all(sessionId);
  return SaveArchiveSchema.parse({
    manifest: {
      format: 'aipowered-trpg-save',
      version: 7,
      exportedAt: new Date().toISOString(),
      worldId: row.worldId,
      worldVersion: row.worldVersion,
      worldChecksum: revision.checksum,
      campaignId: row.campaignId,
      preferredProfile: profile,
    },
    payload: {
      session: row,
      turns: tableRows('turns'),
      openThreads: tableRows('open_threads'),
      memoryRecords: tableRows('memory_records'),
      memoryLinks: tableRows('memory_links'),
      sessionCharacters: tableRows('session_characters'),
      dossierUnlocks: tableRows('dossier_unlocks'),
      preferenceEvents: tableRows('relationship_preference_events'),
      notifications: tableRows('player_notifications'),
      telexContacts: tableRows('telex_contacts'),
      telexDrafts: tableRows('telex_drafts'),
      telexMessages: tableRows('telex_messages'),
      telexReplyJobs: tableRows('telex_reply_jobs'),
      telexDispatchJobs: tableRows('telex_dispatch_jobs'),
      turnKnowledgeEvents: tableRows('turn_knowledge_events'),
      postTurnJobs: tableRows('post_turn_jobs'),
      checkpoints: tableRows('session_checkpoints'),
      characterProfiles: tableRows('session_character_profiles'),
      characterRelationships: tableRows('character_relationships'),
      characterEvents: tableRows('character_events'),
      npcSimulationJobs: tableRows('npc_simulation_jobs'),
      locationProfiles: tableRows('session_location_profiles'),
      locationConnections: tableRows('session_location_connections'),
      locationVisits: tableRows('location_visit_events'),
      locationSimulationJobs: tableRows('location_simulation_jobs'),
      locationReconciliationAudits: tableRows('location_reconciliation_audits'),
    },
  });
}

export function importSessionArchive(
  database: AppDatabase,
  archiveInput: unknown,
  availableProfileId: string | null,
): SaveImportResult {
  let archive: ReturnType<typeof validateSaveArchive>;
  try {
    archive = validateSaveArchive(archiveInput);
  } catch (error) {
    if (error instanceof ArchiveValidationError)
      throw new MvpRepositoryError('invalid_archive', error.message);
    throw error;
  }
  const revisionId = `${archive.manifest.worldId}@${archive.manifest.worldVersion}`;
  const revision = database.client
    .prepare('SELECT checksum FROM world_revisions WHERE id = ?')
    .get(revisionId) as { checksum: string } | undefined;
  if (!revision || revision.checksum !== archive.manifest.worldChecksum)
    throw new MvpRepositoryError('invalid_archive', '本机缺少存档所需的相同世界修订。');
  const payload = archive.payload;
  const source = payload.session as SessionRow | undefined;
  if (!source) throw new MvpRepositoryError('invalid_archive', '存档文件缺少会话数据。');
  const sourceState = GameStateSchema.parse(JSON.parse(source.stateJson) as unknown);
  const id = randomUUID();
  const now = new Date().toISOString();
  const remap = createTimelineIdRemapper(id);
  const state = GameStateV4Schema.parse(
    remapImportedLocationState({ ...sourceState, sessionId: id }, remap),
  );
  const title = `${source.title}（导入）`;
  const importedUndoFloor =
    archive.manifest.version >= 3 && typeof source.undoFloorSequence === 'number'
      ? source.undoFloorSequence
      : source.revision;
  const importedLineage =
    archive.manifest.version >= 3 &&
    source.parentSessionId &&
    source.branchFromSequence !== null &&
    source.branchAnchorType &&
    source.branchAnchorId &&
    source.branchAnchorType !== 'thread'
      ? {
          parentSessionId: source.parentSessionId,
          sequence: source.branchFromSequence,
          type: source.branchAnchorType,
          id:
            source.branchAnchorId === 'opening'
              ? 'opening'
              : remap(
                  source.branchAnchorType === 'story'
                    ? 'turns'
                    : source.branchAnchorType === 'memory'
                      ? 'memory_records'
                      : 'open_threads',
                  source.branchAnchorId,
                ),
        }
      : null;
  database.client.transaction(() => {
    database.client
      .prepare(
        `INSERT INTO game_sessions
         (id, world_id, world_revision_id, campaign_id, model_profile_id, title, status,
          undo_floor_sequence, parent_session_id, branch_from_sequence, branch_anchor_type,
          branch_anchor_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        archive.manifest.worldId,
        revisionId,
        archive.manifest.campaignId,
        availableProfileId,
        title,
        availableProfileId ? 'active' : 'setup_required',
        importedUndoFloor,
        importedLineage?.parentSessionId ?? null,
        importedLineage?.sequence ?? null,
        importedLineage?.type ?? null,
        importedLineage?.id ?? null,
        now,
        now,
      );
    database.client
      .prepare(
        'INSERT INTO session_states (session_id, revision, state_json, updated_at) VALUES (?, ?, ?, ?)',
      )
      .run(id, source.revision, JSON.stringify(state), now);
    if (availableProfileId)
      database.client
        .prepare(
          `INSERT INTO session_profile_changes
           (id, session_id, previous_profile_id, next_profile_id, changed_at)
           VALUES (?, ?, NULL, ?, ?)`,
        )
        .run(randomUUID(), id, availableProfileId, now);
    const turnIds = importArchiveTurns(database, id, payload.turns, remap);
    const memoryIds = importArchiveMemory(database, id, payload, turnIds, remap);
    importArchiveGameplay(database, id, payload, turnIds, memoryIds, remap);
    // 旧归档中的待办属于旧世代：不导入，避免与 V2 待办规则混合。
    database.client
      .prepare(
        'UPDATE game_sessions SET todo_tracking_epoch = lower(hex(randomblob(16))), todo_baseline_turn_id = (SELECT id FROM turns WHERE session_id = ? ORDER BY sequence DESC LIMIT 1) WHERE id = ?',
      )
      .run(id, id);
    database.client
      .prepare(
        "DELETE FROM memory_links WHERE session_id = ? AND (source_type = 'thread' OR target_type = 'thread')",
      )
      .run(id);
    database.client.prepare('DELETE FROM open_threads WHERE session_id = ?').run(id);
    database.client.prepare('DELETE FROM post_turn_jobs WHERE session_id = ?').run(id);
    database.client
      .prepare(
        "DELETE FROM player_notifications WHERE session_id = ? AND type IN ('todo_created','todo_updated','todo_resolved','todo_cancelled')",
      )
      .run(id);
    database.client.prepare('DELETE FROM session_checkpoints WHERE session_id = ?').run(id);
    // 检查点不从旧归档导入：旧快照可能携带已废弃的待办投影。
    queueStoryJob(database, id, null, 0, now);
    const importedTurns = database.client
      .prepare('SELECT id, sequence FROM turns WHERE session_id = ?')
      .all(id) as Array<{ id: string; sequence: number }>;
    for (const turn of importedTurns) queueStoryJob(database, id, turn.id, turn.sequence, now);
  })();
  if (
    !database.client
      .prepare('SELECT 1 FROM session_checkpoints WHERE session_id = ? LIMIT 1')
      .get(id)
  )
    refreshSessionCheckpoint(database, id, source.revision, true);
  return SaveImportResultSchema.parse({
    sessionId: id,
    title,
    status: availableProfileId ? 'active' : 'setup_required',
  });
}

export function duplicateSession(
  database: AppDatabase,
  sessionId: string,
  title: string,
  profile: { id: string; name: string; endpointFingerprint: string } | null,
) {
  const archive = exportSessionArchive(database, sessionId, profile);
  const result = importSessionArchive(database, archive, profile?.id ?? null);
  database.client
    .prepare('UPDATE game_sessions SET title = ? WHERE id = ?')
    .run(title, result.sessionId);
  return { ...result, title };
}

function importArchiveTurns(
  database: AppDatabase,
  sessionId: string,
  input: unknown,
  remap: TimelineIdRemapper,
): Map<string, string> {
  const rows = Array.isArray(input) ? (input as Array<Record<string, unknown>>) : [];
  const ids = new Map<string, string>();
  const insert = database.client.prepare(
    `INSERT INTO turns
     (id, session_id, sequence, player_action_json, resolution_json, narration, channel,
      target_entity_id, regeneration_count, regenerated_at, model_metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const row of rows) {
    const id = typeof row.id === 'string' ? remap('turns', row.id) : remap('turns', randomUUID());
    if (typeof row.id === 'string') ids.set(row.id, id);
    const action = JSON.parse(String(row.player_action_json)) as Record<string, unknown>;
    action.sessionId = sessionId;
    insert.run(
      id,
      sessionId,
      row.sequence,
      JSON.stringify(action),
      row.resolution_json,
      row.narration,
      row.channel ?? 'adventure',
      row.target_entity_id ?? null,
      row.regeneration_count ?? 0,
      row.regenerated_at ?? null,
      row.model_metadata_json ?? null,
      row.created_at,
    );
  }
  return ids;
}

function importArchiveMemory(
  database: AppDatabase,
  sessionId: string,
  payload: Record<string, unknown>,
  turnIds: Map<string, string>,
  remap: TimelineIdRemapper,
): { memoryIds: Map<string, string>; threadIds: Map<string, string> } {
  const memoryIds = new Map<string, string>();
  const threadIds = new Map<string, string>();
  const copy = (table: string, rows: unknown, columns: string[], ids: Map<string, string>) => {
    if (!Array.isArray(rows)) return;
    const insert = database.client.prepare(
      `INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`,
    );
    for (const raw of rows as Array<Record<string, unknown>>) {
      const id = typeof raw.id === 'string' ? remap(table, raw.id) : remap(table, randomUUID());
      if (typeof raw.id === 'string') ids.set(raw.id, id);
      const row: Record<string, unknown> = { ...raw, id, session_id: sessionId };
      if (typeof row.source_turn_id === 'string')
        row.source_turn_id = turnIds.get(row.source_turn_id) ?? null;
      if (typeof row.resolved_turn_id === 'string')
        row.resolved_turn_id = turnIds.get(row.resolved_turn_id) ?? null;
      if (typeof row.historical_memory_id === 'string')
        row.historical_memory_id = remap('memory_records', row.historical_memory_id);
      if (typeof row.superseded_by_id === 'string')
        row.superseded_by_id = remap('memory_records', row.superseded_by_id);
      insert.run(...columns.map((column) => row[column] ?? null));
    }
  };
  copy(
    'open_threads',
    payload.openThreads,
    [
      'id',
      'session_id',
      'title',
      'summary',
      'kind',
      'importance',
      'source',
      'entity_ids_json',
      'location_ids_json',
      'plot_ids_json',
      'tags_json',
      'visibility',
      'known_by_json',
      'activation_rules_json',
      'completion_rules_json',
      'source_turn_id',
      'source_turn_sequence',
      'state_revision',
      'resolved_turn_id',
      'resolved_turn_sequence',
      'historical_memory_id',
      'dedupe_key',
      'status',
      'created_at',
      'updated_at',
    ],
    threadIds,
  );
  copy(
    'memory_records',
    payload.memoryRecords,
    [
      'id',
      'session_id',
      'layer',
      'kind',
      'truth_status',
      'visibility',
      'title',
      'summary',
      'content',
      'importance',
      'entity_ids_json',
      'location_ids_json',
      'plot_ids_json',
      'tags_json',
      'known_by_json',
      'source_turn_id',
      'source_turn_sequence',
      'state_revision',
      'superseded_by_id',
      'created_at',
      'updated_at',
    ],
    memoryIds,
  );
  return { memoryIds, threadIds };
}

function importArchiveGameplay(
  database: AppDatabase,
  sessionId: string,
  payload: Record<string, unknown>,
  turnIds: Map<string, string>,
  memoryIds: { memoryIds: Map<string, string>; threadIds: Map<string, string> },
  remap: TimelineIdRemapper,
): void {
  const copyRows = (table: string, input: unknown, columns: string[]) => {
    if (!Array.isArray(input)) return;
    const insert = database.client.prepare(
      `INSERT OR IGNORE INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`,
    );
    for (const source of input as Array<Record<string, unknown>>) {
      const row: Record<string, unknown> = { ...source, session_id: sessionId };
      if (columns.includes('id'))
        row.id =
          typeof source.id === 'string' ? remap(table, source.id) : remap(table, randomUUID());
      if (table === 'session_location_profiles' && typeof source.id === 'string') {
        row.id = remapLocationId(source.id, remap);
        row.parent_location_id = remapLocationId(source.parent_location_id, remap);
        row.area_id = typeof source.area_id === 'string' ? source.area_id : 'legacy';
        row.is_gate = source.is_gate === true || source.is_gate === 1 ? 1 : 0;
        row.owner_character_ids_json =
          typeof source.owner_character_ids_json === 'string'
            ? source.owner_character_ids_json
            : '[]';
      }
      if (table === 'session_location_connections') {
        row.from_location_id = remapLocationId(source.from_location_id, remap);
        row.to_location_id = remapLocationId(source.to_location_id, remap);
      }
      if (table === 'location_visit_events') {
        row.from_location_id = remapLocationId(source.from_location_id, remap);
        row.to_location_id = remapLocationId(source.to_location_id, remap);
        row.path_json = remapLocationArrayJson(source.path_json, remap);
      }
      if (table === 'location_reconciliation_audits') {
        row.previous_location_id = remapLocationId(source.previous_location_id, remap);
        row.next_location_id = remapLocationId(source.next_location_id, remap);
      }
      insert.run(...columns.map((column) => row[column] ?? null));
    }
  };
  copyRows('session_characters', payload.sessionCharacters, [
    'session_id',
    'character_id',
    'encountered_at_turn',
    'interaction_count',
    'attitude_band',
    'key_impressions_json',
    'updated_at',
  ]);
  copyRows('session_character_profiles', payload.characterProfiles, [
    'session_id',
    'character_id',
    'source',
    'tier',
    'profile_level',
    'profile_json',
    'dedupe_key',
    'created_turn',
    'updated_turn',
    'created_at',
    'updated_at',
  ]);
  copyRows('character_relationships', payload.characterRelationships, [
    'id',
    'session_id',
    'source_character_id',
    'target_character_id',
    'kind',
    'bidirectional',
    'public_label',
    'closeness',
    'trust',
    'tension',
    'influence',
    'responsibility',
    'facts_json',
    'visibility',
    'known_by_json',
    'evidence_ids_json',
    'started_turn',
    'ended_turn',
    'last_changed_turn',
    'last_event_id',
  ]);
  copyRows('character_events', payload.characterEvents, [
    'id',
    'session_id',
    'turn_sequence',
    'participant_ids_json',
    'location_id',
    'world_time',
    'kind',
    'summary',
    'relationship_ids_json',
    'quest_ids_json',
    'plot_ids_json',
    'fact_ids_json',
    'visibility',
    'known_by_json',
    'evidence_ids_json',
    'dedupe_key',
    'source_turn_id',
    'created_at',
  ]);
  copyRows('npc_simulation_jobs', payload.npcSimulationJobs, [
    'id',
    'session_id',
    'kind',
    'turn_sequence',
    'timeline_generation',
    'payload_json',
    'status',
    'attempts',
    'last_error_code',
    'created_at',
    'updated_at',
  ]);
  copyRows('session_location_profiles', payload.locationProfiles, [
    'id',
    'session_id',
    'source',
    'name',
    'aliases_json',
    'scale',
    'type',
    'parent_location_id',
    'area_id',
    'is_gate',
    'owner_character_ids_json',
    'description',
    'internal_notes',
    'facilities_json',
    'access_summary',
    'default_participant_ids_json',
    'required_lore_ids_json',
    'telex_terminal',
    'visibility',
    'known_by_json',
    'created_turn',
    'created_at',
    'updated_at',
  ]);
  copyRows('session_location_connections', payload.locationConnections, [
    'id',
    'session_id',
    'from_location_id',
    'to_location_id',
    'bidirectional',
    'travel_turns',
    'known',
    'blocked_reason',
    'conditions_json',
    'source',
    'created_at',
    'updated_at',
  ]);
  copyRows('location_visit_events', payload.locationVisits, [
    'id',
    'session_id',
    'turn_id',
    'turn_sequence',
    'from_location_id',
    'to_location_id',
    'path_json',
    'discovered',
    'created_at',
  ]);
  copyRows('location_simulation_jobs', payload.locationSimulationJobs, [
    'id',
    'session_id',
    'kind',
    'payload_json',
    'timeline_generation',
    'status',
    'attempts',
    'last_error_code',
    'created_at',
    'updated_at',
  ]);
  copyRows('location_reconciliation_audits', payload.locationReconciliationAudits, [
    'id',
    'session_id',
    'previous_location_id',
    'next_location_id',
    'source_turn_id',
    'evidence_hash',
    'confirmed_at',
  ]);
  copyRows('dossier_unlocks', payload.dossierUnlocks, [
    'id',
    'session_id',
    'character_id',
    'section_id',
    'unlocked_at_turn',
    'reason',
    'created_at',
  ]);
  copyRows('relationship_preference_events', payload.preferenceEvents, [
    'id',
    'session_id',
    'character_id',
    'preference_id',
    'polarity',
    'scene_id',
    'turn_sequence',
    'deltas_json',
    'created_at',
  ]);
  copyRows('player_notifications', payload.notifications, [
    'id',
    'session_id',
    'type',
    'title',
    'message',
    'entity_id',
    'created_turn',
    'read_at',
    'created_at',
  ]);
  copyRows('telex_contacts', payload.telexContacts, [
    'session_id',
    'character_id',
    'number',
    'station_name',
    'acquired_at_turn',
    'created_at',
  ]);
  copyRows('telex_drafts', payload.telexDrafts, [
    'session_id',
    'character_id',
    'body',
    'updated_at',
  ]);
  const telexMessageIds = new Map<string, string>();
  if (Array.isArray(payload.telexMessages)) {
    const insert = database.client.prepare(
      `INSERT INTO telex_messages
       (id, session_id, character_id, direction, body, status, source_turn_id, sent_at_turn,
        reply_to_id, origin, phase, ordinal, referenced_fact_ids_json, dispatch_job_id,
        read_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const source of payload.telexMessages as Array<Record<string, unknown>>) {
      const id =
        typeof source.id === 'string'
          ? remap('telex_messages', source.id)
          : remap('telex_messages', randomUUID());
      if (typeof source.id === 'string') telexMessageIds.set(source.id, id);
      insert.run(
        id,
        sessionId,
        source.character_id,
        source.direction,
        source.body,
        source.status,
        typeof source.source_turn_id === 'string'
          ? (turnIds.get(source.source_turn_id) ?? null)
          : null,
        source.sent_at_turn,
        source.origin ?? (source.direction === 'incoming' ? 'reply' : 'player'),
        source.phase ?? (source.direction === 'incoming' ? 'after_narration' : 'after_action'),
        source.ordinal ?? (source.direction === 'incoming' ? 30 : 10),
        source.referenced_fact_ids_json ?? '[]',
        typeof source.dispatch_job_id === 'string'
          ? remap('telex_dispatch_jobs', source.dispatch_job_id)
          : null,
        source.read_at ?? null,
        source.created_at,
      );
    }
    for (const source of payload.telexMessages as Array<Record<string, unknown>>) {
      if (typeof source.id !== 'string' || typeof source.reply_to_id !== 'string') continue;
      const id = telexMessageIds.get(source.id);
      const replyTo = telexMessageIds.get(source.reply_to_id);
      if (id && replyTo)
        database.client
          .prepare('UPDATE telex_messages SET reply_to_id = ? WHERE id = ?')
          .run(replyTo, id);
    }
  }
  if (Array.isArray(payload.telexDispatchJobs)) {
    const insert = database.client.prepare(
      `INSERT OR IGNORE INTO telex_dispatch_jobs
       (id, session_id, character_id, kind, reply_to_message_id, trigger_turn_id, purpose,
        required_fact_ids_json, due_turn, dedupe_key, status, attempts, last_error_code,
        created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const source of payload.telexDispatchJobs as Array<Record<string, unknown>>) {
      const replyTo =
        typeof source.reply_to_message_id === 'string'
          ? (telexMessageIds.get(source.reply_to_message_id) ?? null)
          : null;
      const triggerTurn =
        typeof source.trigger_turn_id === 'string'
          ? (turnIds.get(source.trigger_turn_id) ?? null)
          : null;
      insert.run(
        typeof source.id === 'string'
          ? remap('telex_dispatch_jobs', source.id)
          : remap('telex_dispatch_jobs', randomUUID()),
        sessionId,
        source.character_id,
        source.kind,
        replyTo,
        triggerTurn,
        source.purpose,
        source.required_fact_ids_json ?? '[]',
        source.due_turn,
        `${String(source.dedupe_key)}:import:${sessionId}`,
        source.status,
        source.attempts,
        source.last_error_code ?? null,
        source.created_at,
        source.updated_at,
      );
    }
  } else if (Array.isArray(payload.telexReplyJobs)) {
    const insert = database.client.prepare(
      `INSERT INTO telex_dispatch_jobs
       (id, session_id, character_id, kind, reply_to_message_id, trigger_turn_id, purpose,
        required_fact_ids_json, due_turn, dedupe_key, status, attempts, last_error_code,
        created_at, updated_at)
       VALUES (?, ?, ?, 'reply', ?, NULL, '回复玩家来电', '[]', ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const source of payload.telexReplyJobs as Array<Record<string, unknown>>) {
      const outgoing =
        typeof source.outgoing_message_id === 'string'
          ? telexMessageIds.get(source.outgoing_message_id)
          : undefined;
      if (!outgoing) continue;
      insert.run(
        typeof source.id === 'string'
          ? remap('telex_dispatch_jobs', source.id)
          : remap('telex_dispatch_jobs', randomUUID()),
        sessionId,
        source.character_id,
        outgoing,
        source.due_turn,
        `reply:${outgoing}`,
        source.status,
        source.attempts,
        source.last_error_code ?? null,
        source.created_at,
        source.updated_at,
      );
    }
  }
  if (Array.isArray(payload.turnKnowledgeEvents)) {
    const insert = database.client.prepare(
      `INSERT INTO turn_knowledge_events
       (id, session_id, turn_id, turn_sequence, summary, entity_ids_json, fact_ids_json,
        tags_json, location_id, plot_ids_json, known_by_json, visibility, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const source of payload.turnKnowledgeEvents as Array<Record<string, unknown>>) {
      const turnId = typeof source.turn_id === 'string' ? turnIds.get(source.turn_id) : undefined;
      if (!turnId) continue;
      insert.run(
        typeof source.id === 'string'
          ? remap('turn_knowledge_events', source.id)
          : remap('turn_knowledge_events', randomUUID()),
        sessionId,
        turnId,
        source.turn_sequence,
        source.summary,
        source.entity_ids_json,
        source.fact_ids_json,
        source.tags_json,
        source.location_id ?? null,
        source.plot_ids_json,
        source.known_by_json,
        source.visibility,
        source.source,
        source.created_at,
      );
    }
  }
  if (Array.isArray(payload.postTurnJobs)) {
    const insert = database.client.prepare(
      `INSERT INTO post_turn_jobs
       (id, session_id, turn_id, kind, status, attempts, last_error_code, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const source of payload.postTurnJobs as Array<Record<string, unknown>>) {
      const turnId = typeof source.turn_id === 'string' ? turnIds.get(source.turn_id) : undefined;
      if (!turnId) continue;
      insert.run(
        typeof source.id === 'string'
          ? remap('post_turn_jobs', source.id)
          : remap('post_turn_jobs', randomUUID()),
        sessionId,
        turnId,
        source.kind,
        source.status,
        source.attempts,
        source.last_error_code ?? null,
        source.created_at,
        source.updated_at,
      );
    }
  }
  if (Array.isArray(payload.memoryLinks)) {
    const insert = database.client.prepare(
      `INSERT OR IGNORE INTO memory_links
       (id, session_id, source_type, source_id, target_type, target_id, relation, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const source of payload.memoryLinks as Array<Record<string, unknown>>) {
      const sourceId =
        source.source_type === 'memory'
          ? memoryIds.memoryIds.get(String(source.source_id))
          : memoryIds.threadIds.get(String(source.source_id));
      let targetId: string | undefined;
      if (source.target_type === 'memory')
        targetId = memoryIds.memoryIds.get(String(source.target_id));
      else if (source.target_type === 'thread')
        targetId = memoryIds.threadIds.get(String(source.target_id));
      else if (source.target_type === 'turn') targetId = turnIds.get(String(source.target_id));
      else if (source.target_type === 'telex_message')
        targetId = telexMessageIds.get(String(source.target_id));
      else if (source.target_type === 'entity') targetId = String(source.target_id);
      if (!sourceId || !targetId) continue;
      insert.run(
        typeof source.id === 'string'
          ? remap('memory_links', source.id)
          : remap('memory_links', randomUUID()),
        sessionId,
        source.source_type,
        sourceId,
        source.target_type,
        targetId,
        source.relation,
        source.created_at,
      );
    }
  }
}

function remapLocationId(value: unknown, remap: TimelineIdRemapper): unknown {
  return typeof value === 'string' && value.startsWith('generated-location-')
    ? `generated-location-${remap('locations', value)}`
    : value;
}

function remapLocationArrayJson(value: unknown, remap: TimelineIdRemapper): unknown {
  if (typeof value !== 'string') return value;
  try {
    const parsed = JSON.parse(value) as unknown;
    return JSON.stringify(
      Array.isArray(parsed) ? parsed.map((item) => remapLocationId(item, remap)) : parsed,
    );
  } catch {
    return value;
  }
}

function remapImportedLocationState(
  input: Record<string, unknown>,
  remap: TimelineIdRemapper,
): Record<string, unknown> {
  const state = structuredClone(input);
  state.locationId = remapLocationId(state.locationId, remap);
  if (Array.isArray(state.knownLocationIds))
    state.knownLocationIds = state.knownLocationIds.map((item) => remapLocationId(item, remap));
  if (state.player && typeof state.player === 'object')
    (state.player as Record<string, unknown>).locationId = remapLocationId(
      (state.player as Record<string, unknown>).locationId,
      remap,
    );
  if (state.entities && typeof state.entities === 'object')
    for (const entity of Object.values(state.entities as Record<string, unknown>))
      if (entity && typeof entity === 'object')
        (entity as Record<string, unknown>).locationId = remapLocationId(
          (entity as Record<string, unknown>).locationId,
          remap,
        );
  return state;
}

function insertAttempt(database: AppDatabase, attempt: TurnAttempt): void {
  database.client
    .prepare(
      `INSERT INTO action_attempts
       (id, session_id, idempotency_key, player_text, input_mode, freedom, detail, channel, target_entity_id, expected_revision,
        status, stage_label, turn_id, error_code, error_detail, execution_started_at, execution_deadline_at,
        active_node_id, active_role, active_call_started_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      attempt.id,
      attempt.sessionId,
      attempt.idempotencyKey,
      attempt.playerText,
      attempt.inputMode,
      attempt.freedom,
      attempt.detail,
      attempt.channel,
      attempt.targetEntityId,
      attempt.expectedRevision,
      attempt.status,
      attempt.stageLabel,
      attempt.turnId,
      attempt.errorCode,
      attempt.errorDetail,
      attempt.executionStartedAt,
      attempt.executionDeadlineAt,
      attempt.activeNodeId,
      attempt.activeRole,
      attempt.activeCallStartedAt,
      attempt.createdAt,
      attempt.updatedAt,
    );
}

function parseAttempt(input: unknown): TurnAttempt {
  const row = input as Record<string, unknown>;
  return TurnAttemptSchema.parse({
    id: row.id,
    sessionId: row.session_id,
    idempotencyKey: row.idempotency_key,
    playerText: row.player_text,
    inputMode: row.input_mode ?? 'action',
    freedom: row.freedom ?? 50,
    detail: row.detail ?? 65,
    channel: row.channel ?? 'adventure',
    targetEntityId: row.target_entity_id ?? null,
    expectedRevision: row.expected_revision,
    status: row.status,
    stageLabel: row.stage_label,
    turnId: row.turn_id,
    errorCode: row.error_code,
    errorDetail: row.error_detail,
    executionStartedAt: row.execution_started_at ?? null,
    executionDeadlineAt: row.execution_deadline_at ?? null,
    activeNodeId: row.active_node_id ?? null,
    activeRole: row.active_role ?? null,
    activeCallStartedAt: row.active_call_started_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function parseAttemptFailureRow(row: Record<string, unknown>): AttemptRecoveryFailure {
  return AttemptRecoveryFailureSchema.parse({
    id: row.id,
    attemptId: row.attemptId,
    checkpointNodeId: row.checkpointNodeId ?? null,
    failedRole: row.failedRole ?? null,
    failedStage: row.failedStage ?? null,
    failureClass: row.failureClass,
    errorCode: row.errorCode,
    errorDetail: row.errorDetail,
    retryableAtCheckpoint: Boolean(row.retryableAtCheckpoint),
    reusableCheckpointCount: row.reusableCheckpointCount ?? 0,
    retryOrdinal: row.retryOrdinal ?? 0,
    resolvedAt: row.resolvedAt ?? null,
    createdAt: row.createdAt,
  });
}

function parseTurnRow(row: Record<string, unknown>): NarrativeTurn {
  return NarrativeTurnSchema.parse({
    turnId: row.id,
    sessionId: row.session_id,
    sequence: row.sequence,
    playerAction: JSON.parse(String(row.player_action_json)) as unknown,
    resolution: JSON.parse(String(row.resolution_json)) as unknown,
    narration: row.narration,
    createdAt: row.created_at,
  });
}

function relationshipBand(score: number) {
  if (score <= -41) return '敌对';
  if (score <= -11) return '戒备';
  if (score <= 19) return '礼貌';
  if (score <= 49) return '信任';
  if (score <= 74) return '亲近';
  return '深度信赖';
}

function queueStoryJob(
  database: AppDatabase,
  sessionId: string,
  turnId: string | null,
  sequence: number,
  now: string,
): void {
  database.client
    .prepare(
      `INSERT INTO story_archive_jobs
       (id, session_id, turn_id, sequence, operation, status, attempts, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'write', 'pending', 0, ?, ?)
       ON CONFLICT(session_id, sequence) DO UPDATE SET turn_id = excluded.turn_id,
       operation = 'write', status = 'pending', last_error = NULL, updated_at = excluded.updated_at`,
    )
    .run(randomUUID(), sessionId, turnId, sequence, now, now);
}
