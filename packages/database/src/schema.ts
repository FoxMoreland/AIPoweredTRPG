import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const worldPackages = sqliteTable('world_packages', {
  id: text('id').primaryKey(),
  version: text('version').notNull(),
  title: text('title').notNull(),
  locale: text('locale').notNull(),
  manifestJson: text('manifest_json').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const loreEntries = sqliteTable(
  'lore_entries',
  {
    id: text('id').primaryKey(),
    worldId: text('world_id')
      .notNull()
      .references(() => worldPackages.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    title: text('title').notNull(),
    metadataJson: text('metadata_json').notNull(),
    content: text('content').notNull(),
    sourcePath: text('source_path').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [uniqueIndex('lore_entries_world_id_source_path').on(table.worldId, table.sourcePath)],
);

export const worldRevisions = sqliteTable(
  'world_revisions',
  {
    id: text('id').primaryKey(),
    worldId: text('world_id')
      .notNull()
      .references(() => worldPackages.id, { onDelete: 'restrict' }),
    version: text('version').notNull(),
    checksum: text('checksum').notNull(),
    manifestJson: text('manifest_json').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [uniqueIndex('world_revisions_world_version').on(table.worldId, table.version)],
);

export const revisionLoreEntries = sqliteTable(
  'revision_lore_entries',
  {
    id: text('id').primaryKey(),
    revisionId: text('revision_id')
      .notNull()
      .references(() => worldRevisions.id, { onDelete: 'cascade' }),
    loreId: text('lore_id').notNull(),
    type: text('type').notNull(),
    title: text('title').notNull(),
    metadataJson: text('metadata_json').notNull(),
    content: text('content').notNull(),
    sourcePath: text('source_path').notNull(),
  },
  (table) => [uniqueIndex('revision_lore_revision_lore').on(table.revisionId, table.loreId)],
);

export const campaigns = sqliteTable(
  'campaigns',
  {
    id: text('id').primaryKey(),
    revisionId: text('revision_id')
      .notNull()
      .references(() => worldRevisions.id, { onDelete: 'cascade' }),
    campaignId: text('campaign_id').notNull(),
    title: text('title').notNull(),
    manifestJson: text('manifest_json').notNull(),
  },
  (table) => [uniqueIndex('campaigns_revision_campaign').on(table.revisionId, table.campaignId)],
);

export const gameSessions = sqliteTable('game_sessions', {
  id: text('id').primaryKey(),
  worldId: text('world_id')
    .notNull()
    .references(() => worldPackages.id, { onDelete: 'restrict' }),
  title: text('title').notNull(),
  worldRevisionId: text('world_revision_id').references(() => worldRevisions.id, {
    onDelete: 'restrict',
  }),
  campaignId: text('campaign_id'),
  modelProfileId: text('model_profile_id'),
  timelineGeneration: integer('timeline_generation').notNull().default(0),
  undoFloorSequence: integer('undo_floor_sequence').notNull().default(0),
  parentSessionId: text('parent_session_id'),
  branchFromSequence: integer('branch_from_sequence'),
  branchAnchorType: text('branch_anchor_type', {
    enum: ['story', 'memory', 'thread'],
  }),
  branchAnchorId: text('branch_anchor_id'),
  status: text('status', { enum: ['active', 'archived', 'setup_required'] })
    .notNull()
    .default('active'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  todoTrackingEpoch: text('todo_tracking_epoch').notNull().default('legacy'),
  todoBaselineTurnId: text('todo_baseline_turn_id'),
});

export const sessionCheckpoints = sqliteTable(
  'session_checkpoints',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    turnId: text('turn_id'),
    schemaVersion: integer('schema_version').notNull().default(1),
    snapshotJson: text('snapshot_json').notNull(),
    checksum: text('checksum').notNull(),
    status: text('status', { enum: ['pending', 'sealed'] })
      .notNull()
      .default('pending'),
    createdAt: text('created_at').notNull(),
    sealedAt: text('sealed_at'),
  },
  (table) => [uniqueIndex('session_checkpoints_sequence').on(table.sessionId, table.sequence)],
);

export const sessionTimelineOperations = sqliteTable(
  'session_timeline_operations',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    idempotencyKey: text('idempotency_key').notNull(),
    kind: text('kind', { enum: ['undo', 'branch'] }).notNull(),
    fromSequence: integer('from_sequence').notNull(),
    toSequence: integer('to_sequence').notNull(),
    targetSessionId: text('target_session_id'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('session_timeline_operations_idempotency').on(
      table.sessionId,
      table.idempotencyKey,
    ),
  ],
);

export const sessionProfileChanges = sqliteTable(
  'session_profile_changes',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    previousProfileId: text('previous_profile_id'),
    nextProfileId: text('next_profile_id').notNull(),
    changedAt: text('changed_at').notNull(),
  },
  (table) => [index('session_profile_changes_session').on(table.sessionId, table.changedAt)],
);

export const modelEndpointConsents = sqliteTable('model_endpoint_consents', {
  profileId: text('profile_id').primaryKey(),
  endpointFingerprint: text('endpoint_fingerprint').notNull(),
  endpointOriginsJson: text('endpoint_origins_json').notNull(),
  consentedAt: text('consented_at').notNull(),
});

export const sessionStates = sqliteTable('session_states', {
  sessionId: text('session_id')
    .primaryKey()
    .references(() => gameSessions.id, { onDelete: 'cascade' }),
  revision: integer('revision').notNull().default(0),
  stateJson: text('state_json').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const turns = sqliteTable(
  'turns',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    playerActionJson: text('player_action_json').notNull(),
    resolutionJson: text('resolution_json').notNull(),
    narration: text('narration').notNull(),
    channel: text('channel', { enum: ['adventure', 'telex'] })
      .notNull()
      .default('adventure'),
    targetEntityId: text('target_entity_id'),
    regenerationCount: integer('regeneration_count').notNull().default(0),
    regeneratedAt: text('regenerated_at'),
    modelMetadataJson: text('model_metadata_json'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [uniqueIndex('turns_session_id_sequence').on(table.sessionId, table.sequence)],
);

export const actionAttempts = sqliteTable(
  'action_attempts',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    idempotencyKey: text('idempotency_key').notNull(),
    playerText: text('player_text').notNull(),
    inputMode: text('input_mode', { enum: ['story', 'action'] })
      .notNull()
      .default('action'),
    freedom: integer('freedom').notNull().default(50),
    detail: integer('detail').notNull().default(65),
    channel: text('channel', { enum: ['adventure', 'telex'] })
      .notNull()
      .default('adventure'),
    targetEntityId: text('target_entity_id'),
    expectedRevision: integer('expected_revision').notNull(),
    status: text('status', {
      enum: [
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
      ],
    }).notNull(),
    stageLabel: text('stage_label').notNull(),
    turnId: text('turn_id').references(() => turns.id, { onDelete: 'set null' }),
    errorCode: text('error_code'),
    errorDetail: text('error_detail'),
    executionStartedAt: text('execution_started_at'),
    executionDeadlineAt: text('execution_deadline_at'),
    activeNodeId: text('active_node_id'),
    activeRole: text('active_role'),
    activeCallStartedAt: text('active_call_started_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('action_attempts_session_idempotency').on(table.sessionId, table.idempotencyKey),
    index('action_attempts_session_status').on(table.sessionId, table.status),
  ],
);

export const blockedContinuityDrafts = sqliteTable('blocked_continuity_drafts', {
  attemptId: text('attempt_id')
    .primaryKey()
    .references(() => actionAttempts.id, { onDelete: 'cascade' }),
  narration: text('narration').notNull(),
  hardConflictsJson: text('hard_conflicts_json').notNull(),
  createdAt: text('created_at').notNull(),
});

export const narrativeVersions = sqliteTable(
  'narrative_versions',
  {
    id: text('id').primaryKey(),
    turnId: text('turn_id')
      .notNull()
      .references(() => turns.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    narration: text('narration').notNull(),
    contextManifestJson: text('context_manifest_json').notNull(),
    inputJson: text('input_json'),
    selected: integer('selected', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
  },
  (table) => [uniqueIndex('narrative_versions_turn_version').on(table.turnId, table.version)],
);

export const modelCallRecords = sqliteTable(
  'model_call_records',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    attemptId: text('attempt_id').references(() => actionAttempts.id, { onDelete: 'cascade' }),
    turnId: text('turn_id').references(() => turns.id, { onDelete: 'set null' }),
    role: text('role').notNull(),
    model: text('model').notNull(),
    durationMs: integer('duration_ms').notNull(),
    promptTokens: integer('prompt_tokens'),
    completionTokens: integer('completion_tokens'),
    finishReason: text('finish_reason'),
    returnedFieldsJson: text('returned_fields_json'),
    status: text('status', { enum: ['completed', 'failed', 'skipped'] }).notNull(),
    errorCode: text('error_code'),
    errorDetail: text('error_detail'),
    checkpointNodeId: text('checkpoint_node_id'),
    retryOrdinal: integer('retry_ordinal').notNull().default(0),
    modelSource: text('model_source', { enum: ['primary', 'fallback', 'checkpoint'] })
      .notNull()
      .default('primary'),
    inputHash: text('input_hash'),
    outputHash: text('output_hash'),
    provider: text('provider'),
    endpoint: text('endpoint'),
    statusCode: integer('status_code'),
    upstreamType: text('upstream_type'),
    upstreamCode: text('upstream_code'),
    upstreamMessage: text('upstream_message'),
    requestId: text('request_id'),
    retryAfterMs: integer('retry_after_ms'),
    inputTokenEstimate: integer('input_token_estimate'),
    outputTokenLimit: integer('output_token_limit'),
    contextWindow: integer('context_window'),
    contextTrimmedEntriesJson: text('context_trimmed_entries_json'),
    failureClass: text('failure_class', {
      enum: [
        'model_transport',
        'model_output',
        'rule_conflict',
        'input_clarification',
        'state_stale',
        'internal',
      ],
    }),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('model_call_records_session').on(table.sessionId, table.createdAt)],
);

export const attemptStageCheckpoints = sqliteTable(
  'attempt_stage_checkpoints',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    attemptId: text('attempt_id')
      .notNull()
      .references(() => actionAttempts.id, { onDelete: 'cascade' }),
    nodeId: text('node_id').notNull(),
    stage: text('stage', {
      enum: ['intent', 'resolution', 'planning', 'narrative', 'validation'],
    }).notNull(),
    role: text('role'),
    status: text('status', { enum: ['validated', 'failed', 'invalidated'] }).notNull(),
    inputHash: text('input_hash').notNull(),
    contextHash: text('context_hash').notNull(),
    upstreamHash: text('upstream_hash').notNull(),
    stateRevision: integer('state_revision').notNull(),
    timelineGeneration: integer('timeline_generation').notNull(),
    schemaVersion: text('schema_version').notNull(),
    artifactJson: text('artifact_json').notNull(),
    artifactHash: text('artifact_hash').notNull(),
    modelConfigSnapshotJson: text('model_config_snapshot_json'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    invalidatedAt: text('invalidated_at'),
  },
  (table) => [
    uniqueIndex('attempt_stage_checkpoints_node').on(
      table.attemptId,
      table.nodeId,
      table.inputHash,
    ),
    index('attempt_stage_checkpoints_attempt').on(table.sessionId, table.attemptId, table.status),
  ],
);

export const attemptFailures = sqliteTable(
  'attempt_failures',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    attemptId: text('attempt_id')
      .notNull()
      .references(() => actionAttempts.id, { onDelete: 'cascade' }),
    checkpointNodeId: text('checkpoint_node_id'),
    failedRole: text('failed_role'),
    failedStage: text('failed_stage'),
    failureClass: text('failure_class', {
      enum: [
        'model_transport',
        'model_output',
        'rule_conflict',
        'input_clarification',
        'state_stale',
        'internal',
      ],
    }).notNull(),
    errorCode: text('error_code').notNull(),
    errorDetail: text('error_detail').notNull(),
    retryableAtCheckpoint: integer('retryable_at_checkpoint', { mode: 'boolean' }).notNull(),
    reusableCheckpointCount: integer('reusable_checkpoint_count').notNull().default(0),
    retryOrdinal: integer('retry_ordinal').notNull().default(0),
    resolvedAt: text('resolved_at'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('attempt_failures_attempt').on(table.sessionId, table.attemptId, table.createdAt),
  ],
);

export const storyArchiveJobs = sqliteTable(
  'story_archive_jobs',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    turnId: text('turn_id').references(() => turns.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    operation: text('operation', { enum: ['write', 'truncate', 'delete_session'] }).notNull(),
    status: text('status', { enum: ['pending', 'completed', 'failed'] }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [uniqueIndex('story_archive_jobs_turn').on(table.sessionId, table.sequence)],
);

export const characterDossiers = sqliteTable(
  'character_dossiers',
  {
    id: text('id').primaryKey(),
    revisionId: text('revision_id')
      .notNull()
      .references(() => worldRevisions.id, { onDelete: 'cascade' }),
    characterId: text('character_id').notNull(),
    manifestJson: text('manifest_json').notNull(),
  },
  (table) => [
    uniqueIndex('character_dossiers_revision_character').on(table.revisionId, table.characterId),
  ],
);

export const worldCharacterCatalog = sqliteTable(
  'world_character_catalog',
  {
    id: text('id').primaryKey(),
    revisionId: text('revision_id')
      .notNull()
      .references(() => worldRevisions.id, { onDelete: 'cascade' }),
    characterId: text('character_id').notNull(),
    manifestJson: text('manifest_json').notNull(),
  },
  (table) => [
    uniqueIndex('world_character_catalog_revision_character').on(
      table.revisionId,
      table.characterId,
    ),
  ],
);

export const sessionCharacterProfiles = sqliteTable(
  'session_character_profiles',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    characterId: text('character_id').notNull(),
    source: text('source', { enum: ['world', 'generated'] }).notNull(),
    tier: text('tier', { enum: ['core', 'important', 'supporting', 'historical'] }).notNull(),
    profileLevel: text('profile_level', { enum: ['full', 'lightweight'] }).notNull(),
    profileJson: text('profile_json').notNull(),
    dedupeKey: text('dedupe_key').notNull(),
    createdTurn: integer('created_turn').notNull(),
    updatedTurn: integer('updated_turn').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.sessionId, table.characterId] }),
    uniqueIndex('session_character_profiles_dedupe').on(table.sessionId, table.dedupeKey),
  ],
);

export const characterRelationships = sqliteTable(
  'character_relationships',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    sourceCharacterId: text('source_character_id').notNull(),
    targetCharacterId: text('target_character_id').notNull(),
    kind: text('kind').notNull(),
    bidirectional: integer('bidirectional', { mode: 'boolean' }).notNull().default(false),
    publicLabel: text('public_label').notNull().default(''),
    closeness: integer('closeness').notNull().default(0),
    trust: integer('trust').notNull().default(0),
    tension: integer('tension').notNull().default(0),
    influence: integer('influence').notNull().default(0),
    responsibility: integer('responsibility').notNull().default(0),
    factsJson: text('facts_json').notNull().default('[]'),
    visibility: text('visibility').notNull(),
    knownByJson: text('known_by_json').notNull().default('[]'),
    evidenceIdsJson: text('evidence_ids_json').notNull().default('[]'),
    startedTurn: integer('started_turn').notNull(),
    endedTurn: integer('ended_turn'),
    lastChangedTurn: integer('last_changed_turn').notNull(),
    lastEventId: text('last_event_id'),
  },
  (table) => [
    uniqueIndex('character_relationships_edge').on(
      table.sessionId,
      table.sourceCharacterId,
      table.targetCharacterId,
      table.kind,
    ),
    index('character_relationships_target').on(table.sessionId, table.targetCharacterId),
  ],
);

export const characterEvents = sqliteTable(
  'character_events',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    turnSequence: integer('turn_sequence').notNull(),
    participantIdsJson: text('participant_ids_json').notNull(),
    locationId: text('location_id'),
    worldTime: text('world_time').notNull(),
    kind: text('kind').notNull(),
    summary: text('summary').notNull(),
    relationshipIdsJson: text('relationship_ids_json').notNull().default('[]'),
    questIdsJson: text('quest_ids_json').notNull().default('[]'),
    plotIdsJson: text('plot_ids_json').notNull().default('[]'),
    factIdsJson: text('fact_ids_json').notNull().default('[]'),
    visibility: text('visibility').notNull(),
    knownByJson: text('known_by_json').notNull().default('[]'),
    evidenceIdsJson: text('evidence_ids_json').notNull().default('[]'),
    dedupeKey: text('dedupe_key').notNull(),
    sourceTurnId: text('source_turn_id').references(() => turns.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('character_events_dedupe').on(table.sessionId, table.dedupeKey),
    index('character_events_turn').on(table.sessionId, table.turnSequence),
  ],
);

export const npcSimulationJobs = sqliteTable(
  'npc_simulation_jobs',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['autonomy', 'profile_materialization'] }).notNull(),
    turnSequence: integer('turn_sequence').notNull(),
    timelineGeneration: integer('timeline_generation').notNull(),
    payloadJson: text('payload_json').notNull(),
    status: text('status', {
      enum: ['pending', 'running', 'completed', 'failed', 'cancelled'],
    }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    lastErrorCode: text('last_error_code'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('npc_simulation_jobs_pending').on(table.sessionId, table.status, table.turnSequence),
  ],
);

export const sessionCharacters = sqliteTable(
  'session_characters',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    characterId: text('character_id').notNull(),
    encounteredAtTurn: integer('encountered_at_turn'),
    interactionCount: integer('interaction_count').notNull().default(0),
    attitudeBand: text('attitude_band'),
    keyImpressionsJson: text('key_impressions_json').notNull().default('[]'),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.sessionId, table.characterId] })],
);

export const dossierUnlocks = sqliteTable(
  'dossier_unlocks',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    characterId: text('character_id').notNull(),
    sectionId: text('section_id').notNull(),
    unlockedAtTurn: integer('unlocked_at_turn').notNull(),
    reason: text('reason').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('dossier_unlocks_section').on(table.sessionId, table.characterId, table.sectionId),
  ],
);

export const relationshipPreferenceEvents = sqliteTable(
  'relationship_preference_events',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    characterId: text('character_id').notNull(),
    preferenceId: text('preference_id').notNull(),
    polarity: text('polarity', { enum: ['like', 'dislike'] }).notNull(),
    sceneId: text('scene_id').notNull(),
    turnSequence: integer('turn_sequence').notNull(),
    deltasJson: text('deltas_json').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('preference_events_recent').on(table.sessionId, table.characterId, table.preferenceId),
  ],
);

export const playerNotifications = sqliteTable(
  'player_notifications',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    entityId: text('entity_id'),
    createdTurn: integer('created_turn').notNull(),
    readAt: text('read_at'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('player_notifications_unread').on(table.sessionId, table.readAt)],
);

export const telexContacts = sqliteTable(
  'telex_contacts',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    characterId: text('character_id').notNull(),
    number: text('number').notNull(),
    stationName: text('station_name').notNull(),
    acquiredAtTurn: integer('acquired_at_turn').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.sessionId, table.characterId] })],
);

export const telexDrafts = sqliteTable(
  'telex_drafts',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    characterId: text('character_id').notNull(),
    body: text('body').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.sessionId, table.characterId] })],
);

export const telexMessages = sqliteTable(
  'telex_messages',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    characterId: text('character_id').notNull(),
    direction: text('direction', { enum: ['outgoing', 'incoming'] }).notNull(),
    body: text('body').notNull(),
    status: text('status', { enum: ['sent', 'delivered'] }).notNull(),
    sourceTurnId: text('source_turn_id').references(() => turns.id, { onDelete: 'set null' }),
    sentAtTurn: integer('sent_at_turn').notNull(),
    replyToId: text('reply_to_id'),
    origin: text('origin', { enum: ['player', 'reply', 'initiative'] })
      .notNull()
      .default('player'),
    phase: text('phase', {
      enum: ['before_narration', 'after_action', 'after_narration'],
    })
      .notNull()
      .default('after_action'),
    ordinal: integer('ordinal').notNull().default(0),
    referencedFactIdsJson: text('referenced_fact_ids_json').notNull().default('[]'),
    dispatchJobId: text('dispatch_job_id'),
    readAt: text('read_at'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('telex_messages_thread').on(table.sessionId, table.characterId, table.sentAtTurn),
  ],
);

export const turnKnowledgeEvents = sqliteTable(
  'turn_knowledge_events',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    turnId: text('turn_id')
      .notNull()
      .references(() => turns.id, { onDelete: 'cascade' }),
    turnSequence: integer('turn_sequence').notNull(),
    summary: text('summary').notNull(),
    entityIdsJson: text('entity_ids_json').notNull(),
    factIdsJson: text('fact_ids_json').notNull(),
    tagsJson: text('tags_json').notNull(),
    locationId: text('location_id'),
    fromLocationId: text('from_location_id'),
    toLocationId: text('to_location_id'),
    locationPathJson: text('location_path_json').notNull().default('[]'),
    plotIdsJson: text('plot_ids_json').notNull(),
    knownByJson: text('known_by_json').notNull(),
    visibility: text('visibility', { enum: ['public', 'scene', 'protagonist'] }).notNull(),
    source: text('source', { enum: ['rule', 'continuity'] }).notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('turn_knowledge_events_session_turn').on(table.sessionId, table.turnSequence)],
);

export const telexDispatchJobs = sqliteTable(
  'telex_dispatch_jobs',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    characterId: text('character_id').notNull(),
    kind: text('kind', { enum: ['reply', 'initiative'] }).notNull(),
    replyToMessageId: text('reply_to_message_id').references(() => telexMessages.id, {
      onDelete: 'cascade',
    }),
    triggerTurnId: text('trigger_turn_id').references(() => turns.id, { onDelete: 'set null' }),
    purpose: text('purpose').notNull(),
    requiredFactIdsJson: text('required_fact_ids_json').notNull().default('[]'),
    dueTurn: integer('due_turn').notNull(),
    dedupeKey: text('dedupe_key').notNull(),
    status: text('status', { enum: ['pending', 'completed', 'failed', 'cancelled'] }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    lastErrorCode: text('last_error_code'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('telex_dispatch_jobs_dedupe').on(table.sessionId, table.dedupeKey),
    index('telex_dispatch_jobs_due').on(table.sessionId, table.status, table.dueTurn),
  ],
);

export const telexReplyJobs = sqliteTable(
  'telex_reply_jobs',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    characterId: text('character_id').notNull(),
    outgoingMessageId: text('outgoing_message_id')
      .notNull()
      .references(() => telexMessages.id, { onDelete: 'cascade' }),
    dueTurn: integer('due_turn').notNull(),
    status: text('status', { enum: ['pending', 'completed', 'failed'] }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    lastErrorCode: text('last_error_code'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [uniqueIndex('telex_reply_job_message').on(table.outgoingMessageId)],
);

export const sessionWorldUpgrades = sqliteTable('session_world_upgrades', {
  id: text('id').primaryKey(),
  sessionId: text('session_id')
    .notNull()
    .references(() => gameSessions.id, { onDelete: 'cascade' }),
  previousRevisionId: text('previous_revision_id').notNull(),
  nextRevisionId: text('next_revision_id').notNull(),
  upgradedAt: text('upgraded_at').notNull(),
});

export const postTurnJobs = sqliteTable(
  'post_turn_jobs',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    turnId: text('turn_id')
      .notNull()
      .references(() => turns.id, { onDelete: 'cascade' }),
    kind: text('kind', {
      enum: ['memory_extraction', 'memory_compression', 'todo_resolution'],
    }).notNull(),
    status: text('status', { enum: ['pending', 'running', 'completed', 'failed'] }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    lastErrorCode: text('last_error_code'),
    role: text('role'),
    primaryModel: text('primary_model'),
    fallbackModel: text('fallback_model'),
    modelSource: text('model_source', { enum: ['primary', 'fallback', 'checkpoint'] }),
    failureClass: text('failure_class', {
      enum: [
        'model_transport',
        'model_output',
        'rule_conflict',
        'input_clarification',
        'state_stale',
        'internal',
      ],
    }),
    lastErrorDetail: text('last_error_detail'),
    dependencyJobId: text('dependency_job_id'),
    nextRetryAt: text('next_retry_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [uniqueIndex('post_turn_jobs_turn_kind').on(table.turnId, table.kind)],
);

export const sessionLocationProfiles = sqliteTable(
  'session_location_profiles',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    source: text('source', { enum: ['world', 'generated'] }).notNull(),
    name: text('name').notNull(),
    aliasesJson: text('aliases_json').notNull().default('[]'),
    scale: text('scale', {
      enum: ['region', 'city', 'district', 'estate', 'building', 'room', 'venue'],
    }).notNull(),
    type: text('type').notNull(),
    parentLocationId: text('parent_location_id'),
    areaId: text('area_id').notNull().default('legacy'),
    isGate: integer('is_gate', { mode: 'boolean' }).notNull().default(false),
    ownerCharacterIdsJson: text('owner_character_ids_json').notNull().default('[]'),
    description: text('description').notNull(),
    internalNotes: text('internal_notes').notNull().default(''),
    facilitiesJson: text('facilities_json').notNull().default('[]'),
    accessSummary: text('access_summary').notNull().default(''),
    defaultParticipantIdsJson: text('default_participant_ids_json').notNull().default('[]'),
    requiredLoreIdsJson: text('required_lore_ids_json').notNull().default('[]'),
    telexTerminal: integer('telex_terminal', { mode: 'boolean' }).notNull().default(false),
    visibility: text('visibility', {
      enum: ['public', 'protagonist', 'restricted', 'author'],
    }).notNull(),
    knownByJson: text('known_by_json').notNull().default('[]'),
    createdTurn: integer('created_turn'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('session_location_profile_name').on(table.sessionId, table.name),
    index('session_location_profile_parent').on(table.sessionId, table.parentLocationId),
  ],
);

export const sessionLocationConnections = sqliteTable(
  'session_location_connections',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    fromLocationId: text('from_location_id').notNull(),
    toLocationId: text('to_location_id').notNull(),
    bidirectional: integer('bidirectional', { mode: 'boolean' }).notNull().default(true),
    travelTurns: integer('travel_turns').notNull().default(1),
    known: integer('known', { mode: 'boolean' }).notNull().default(true),
    blockedReason: text('blocked_reason'),
    conditionsJson: text('conditions_json').notNull().default('[]'),
    source: text('source', { enum: ['world', 'generated'] }).notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('session_location_connection_pair').on(
      table.sessionId,
      table.fromLocationId,
      table.toLocationId,
    ),
  ],
);

export const locationVisitEvents = sqliteTable(
  'location_visit_events',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    turnId: text('turn_id').references(() => turns.id, { onDelete: 'cascade' }),
    turnSequence: integer('turn_sequence').notNull(),
    fromLocationId: text('from_location_id'),
    toLocationId: text('to_location_id').notNull(),
    pathJson: text('path_json').notNull(),
    discovered: integer('discovered', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('location_visit_session_turn').on(table.sessionId, table.turnSequence)],
);

export const locationSimulationJobs = sqliteTable(
  'location_simulation_jobs',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['creation', 'consistency', 'archive'] }).notNull(),
    payloadJson: text('payload_json').notNull(),
    timelineGeneration: integer('timeline_generation').notNull(),
    status: text('status', { enum: ['pending', 'running', 'completed', 'failed'] }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    lastErrorCode: text('last_error_code'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('location_simulation_jobs_status').on(table.sessionId, table.status)],
);

export const locationReconciliationAudits = sqliteTable(
  'location_reconciliation_audits',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    previousLocationId: text('previous_location_id').notNull(),
    nextLocationId: text('next_location_id').notNull(),
    sourceTurnId: text('source_turn_id').references(() => turns.id, { onDelete: 'set null' }),
    evidenceHash: text('evidence_hash').notNull(),
    confirmedAt: text('confirmed_at').notNull(),
  },
  (table) => [index('location_reconciliation_session').on(table.sessionId, table.confirmedAt)],
);

export const openThreads = sqliteTable(
  'open_threads',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    summary: text('summary').notNull(),
    kind: text('kind', { enum: ['event', 'hook', 'foreshadowing', 'promise', 'plan'] }).notNull(),
    importance: integer('importance').notNull(),
    source: text('source').notNull(),
    entityIdsJson: text('entity_ids_json').notNull(),
    locationIdsJson: text('location_ids_json').notNull(),
    plotIdsJson: text('plot_ids_json').notNull(),
    tagsJson: text('tags_json').notNull(),
    visibility: text('visibility', {
      enum: ['public', 'protagonist', 'restricted', 'author'],
    }).notNull(),
    knownByJson: text('known_by_json').notNull(),
    activationRulesJson: text('activation_rules_json').notNull(),
    completionRulesJson: text('completion_rules_json').notNull(),
    sourceTurnId: text('source_turn_id').references(() => turns.id, { onDelete: 'set null' }),
    sourceTurnSequence: integer('source_turn_sequence'),
    stateRevision: integer('state_revision').notNull(),
    resolvedTurnId: text('resolved_turn_id').references(() => turns.id, { onDelete: 'set null' }),
    resolvedTurnSequence: integer('resolved_turn_sequence'),
    historicalMemoryId: text('historical_memory_id'),
    dedupeKey: text('dedupe_key').notNull(),
    status: text('status', { enum: ['open', 'resolved', 'cancelled', 'expired'] })
      .notNull()
      .default('open'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    trackingEpoch: text('tracking_epoch').notNull().default('legacy'),
  },
  (table) => [
    uniqueIndex('open_threads_session_dedupe_epoch').on(
      table.sessionId,
      table.dedupeKey,
      table.trackingEpoch,
    ),
    index('open_threads_session_status').on(table.sessionId, table.status),
  ],
);

export const memoryRecords = sqliteTable(
  'memory_records',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    layer: text('layer', { enum: ['authoritative', 'episodic', 'semantic', 'director'] }).notNull(),
    kind: text('kind', { enum: ['fact', 'event', 'clue', 'relationship', 'summary'] }).notNull(),
    truthStatus: text('truth_status', {
      enum: ['established', 'reported', 'inferred', 'planned', 'superseded'],
    }).notNull(),
    visibility: text('visibility', {
      enum: ['public', 'protagonist', 'restricted', 'author'],
    }).notNull(),
    title: text('title').notNull(),
    summary: text('summary').notNull(),
    content: text('content').notNull(),
    importance: integer('importance').notNull(),
    entityIdsJson: text('entity_ids_json').notNull(),
    locationIdsJson: text('location_ids_json').notNull(),
    plotIdsJson: text('plot_ids_json').notNull(),
    tagsJson: text('tags_json').notNull(),
    knownByJson: text('known_by_json').notNull(),
    sourceTurnId: text('source_turn_id').references(() => turns.id, { onDelete: 'set null' }),
    sourceTurnSequence: integer('source_turn_sequence'),
    stateRevision: integer('state_revision').notNull(),
    supersededById: text('superseded_by_id'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('memory_records_session_kind').on(table.sessionId, table.kind),
    index('memory_records_session_created').on(table.sessionId, table.createdAt),
  ],
);

export const memoryLinks = sqliteTable(
  'memory_links',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => gameSessions.id, { onDelete: 'cascade' }),
    sourceType: text('source_type', { enum: ['thread', 'memory'] }).notNull(),
    sourceId: text('source_id').notNull(),
    targetType: text('target_type', { enum: ['thread', 'memory', 'turn', 'entity'] }).notNull(),
    targetId: text('target_id').notNull(),
    relation: text('relation', {
      enum: ['resolved_by', 'derived_from', 'supersedes', 'involves'],
    }).notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('memory_links_source').on(table.sessionId, table.sourceType, table.sourceId)],
);
