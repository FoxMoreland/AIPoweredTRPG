import { createHash, randomUUID } from 'node:crypto';

import {
  CreateSessionBranchRequestSchema,
  GameStateSchema,
  UndoSessionRequestSchema,
  UndoSessionResultSchema,
  type HistoryBranchAvailability,
  type UndoAvailability,
} from '@aipowered-trpg/domain';

import type { AppDatabase } from './client.js';

const SNAPSHOT_TABLES = [
  'session_characters',
  'dossier_unlocks',
  'relationship_preference_events',
  'player_notifications',
  'telex_contacts',
  'telex_drafts',
  'telex_messages',
  'turn_knowledge_events',
  'telex_dispatch_jobs',
  'telex_reply_jobs',
  'post_turn_jobs',
  'open_threads',
  'memory_records',
  'memory_links',
  'session_character_profiles',
  'character_relationships',
  'character_events',
  'npc_simulation_jobs',
  'session_location_profiles',
  'session_location_connections',
  'location_visit_events',
  'location_simulation_jobs',
  'location_reconciliation_audits',
] as const;

const DELETE_ORDER = [
  'location_reconciliation_audits',
  'location_simulation_jobs',
  'location_visit_events',
  'session_location_connections',
  'session_location_profiles',
  'npc_simulation_jobs',
  'character_events',
  'character_relationships',
  'session_character_profiles',
  'memory_links',
  'telex_reply_jobs',
  'telex_dispatch_jobs',
  'telex_messages',
  'telex_drafts',
  'telex_contacts',
  'turn_knowledge_events',
  'post_turn_jobs',
  'relationship_preference_events',
  'dossier_unlocks',
  'session_characters',
  'player_notifications',
  'open_threads',
  'memory_records',
] as const;

interface TimelineSnapshot {
  schemaVersion: 1;
  revision: number;
  state: unknown;
  tables: Record<string, Array<Record<string, unknown>>>;
}

export type TimelineIdRemapper = (table: string, id: string) => string;

interface CheckpointRow {
  id: string;
  sequence: number;
  turnId: string | null;
  snapshotJson: string;
  checksum: string;
  status: 'pending' | 'sealed';
  createdAt: string;
  sealedAt: string | null;
}

export class TimelineRepositoryError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'TimelineRepositoryError';
  }
}

export function ensureSessionCheckpointBaselines(database: AppDatabase): void {
  const sessions = database.client
    .prepare(
      `SELECT sessions.id, states.revision
       FROM game_sessions sessions JOIN session_states states ON states.session_id = sessions.id
       WHERE NOT EXISTS (
         SELECT 1 FROM session_checkpoints checkpoints WHERE checkpoints.session_id = sessions.id
       )`,
    )
    .all() as Array<{ id: string; revision: number }>;
  for (const session of sessions) {
    database.client
      .prepare('UPDATE game_sessions SET undo_floor_sequence = ? WHERE id = ?')
      .run(session.revision, session.id);
    refreshSessionCheckpoint(database, session.id, session.revision, true);
  }
}

export function recoverInterruptedTimelineWork(database: AppDatabase): void {
  const affected = new Set<string>();
  const attempts = database.client
    .prepare(
      `SELECT attempts.id, attempts.session_id AS sessionId, attempts.turn_id AS turnId,
              turns.resolution_json AS resolutionJson
       FROM action_attempts attempts
       LEFT JOIN turns ON turns.id = attempts.turn_id
       WHERE attempts.status IN
       ('received','parsing','resolving','retrieving','generating','validating')`,
    )
    .all() as Array<{
    id: string;
    sessionId: string;
    turnId: string | null;
    resolutionJson: string | null;
  }>;
  const now = new Date().toISOString();
  database.client.transaction(() => {
    for (const attempt of attempts) {
      affected.add(attempt.sessionId);
      if (attempt.turnId && attempt.resolutionJson) {
        const resolution = JSON.parse(attempt.resolutionJson) as { accepted?: boolean };
        database.client
          .prepare(
            `UPDATE action_attempts SET status = ?, stage_label = ?, error_code = NULL,
             error_detail = NULL, updated_at = ? WHERE id = ?`,
          )
          .run(
            resolution.accepted === true ? 'completed' : 'rejected',
            resolution.accepted === true ? '回合已从中断中恢复' : '行动未能执行',
            now,
            attempt.id,
          );
      } else {
        database.client
          .prepare(
            `UPDATE action_attempts SET status = 'retryable_failed',
             stage_label = '服务重启，处理已安全暂停', error_code = 'process_interrupted',
             error_detail = '本机服务在模型处理完成前重启，请安全重试或撤销本次失败。',
             updated_at = ? WHERE id = ?`,
          )
          .run(now, attempt.id);
      }
    }
    const jobs = database.client
      .prepare(
        `SELECT DISTINCT session_id AS sessionId FROM post_turn_jobs
         WHERE status IN ('pending','running')`,
      )
      .all() as Array<{ sessionId: string }>;
    for (const job of jobs) affected.add(job.sessionId);
    database.client
      .prepare(
        `UPDATE post_turn_jobs SET status = 'failed', last_error_code = 'process_interrupted',
         updated_at = ? WHERE status IN ('pending','running')`,
      )
      .run(now);
  })();
  for (const sessionId of affected) refreshSessionCheckpoint(database, sessionId, undefined, true);
}

export function refreshSessionCheckpoint(
  database: AppDatabase,
  sessionId: string,
  sequence?: number,
  forceSeal = false,
): void {
  const session = database.client
    .prepare(
      `SELECT states.revision, states.state_json AS stateJson
       FROM game_sessions sessions JOIN session_states states ON states.session_id = sessions.id
       WHERE sessions.id = ?`,
    )
    .get(sessionId) as { revision: number; stateJson: string } | undefined;
  if (!session) throw new TimelineRepositoryError('session_not_found', '存档不存在。');
  const targetSequence = sequence ?? session.revision;
  if (targetSequence !== session.revision) return;
  const turn = database.client
    .prepare('SELECT id FROM turns WHERE session_id = ? AND sequence = ?')
    .get(sessionId, targetSequence) as { id: string } | undefined;
  const activeJobs = (
    database.client
      .prepare(
        `SELECT COUNT(*) AS count FROM post_turn_jobs
         WHERE session_id = ? AND status IN ('pending', 'running')`,
      )
      .get(sessionId) as { count: number }
  ).count;
  const status = forceSeal || activeJobs === 0 ? 'sealed' : 'pending';
  const snapshot = captureSnapshot(database, sessionId, session.revision, session.stateJson);
  const snapshotJson = JSON.stringify(snapshot);
  const checksum = digest(snapshotJson);
  const now = new Date().toISOString();
  database.client
    .prepare(
      `INSERT INTO session_checkpoints
       (id, session_id, sequence, turn_id, schema_version, snapshot_json, checksum, status,
        created_at, sealed_at)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
       ON CONFLICT(session_id, sequence) DO UPDATE SET
         turn_id = excluded.turn_id, snapshot_json = excluded.snapshot_json,
         checksum = excluded.checksum, status = excluded.status,
         sealed_at = excluded.sealed_at`,
    )
    .run(
      randomUUID(),
      sessionId,
      targetSequence,
      turn?.id ?? null,
      snapshotJson,
      checksum,
      status,
      now,
      status === 'sealed' ? now : null,
    );
}

export function getUndoAvailability(database: AppDatabase, sessionId: string): UndoAvailability {
  const session = getTimelineSession(database, sessionId);
  const active = database.client
    .prepare(
      `SELECT id FROM action_attempts WHERE session_id = ? AND status IN
       ('received','parsing','resolving','retrieving','generating','validating') LIMIT 1`,
    )
    .get(sessionId);
  if (active)
    return {
      available: false,
      kind: null,
      resultId: null,
      targetSequence: null,
      reason: '当前仍有行动正在处理，请等待结束后再撤销。',
    };
  const pendingJob = database.client
    .prepare(
      `SELECT id FROM post_turn_jobs WHERE session_id = ? AND status IN ('pending','running') LIMIT 1`,
    )
    .get(sessionId);
  if (pendingJob)
    return {
      available: false,
      kind: null,
      resultId: null,
      targetSequence: null,
      reason: '本轮记忆仍在整理，请稍后再撤销。',
    };
  const failed = database.client
    .prepare(
      `SELECT id FROM action_attempts
       WHERE session_id = ? AND turn_id IS NULL AND expected_revision = ?
         AND status IN ('clarification_required','retryable_failed','stale')
       ORDER BY updated_at DESC, rowid DESC LIMIT 1`,
    )
    .get(sessionId, session.revision) as { id: string } | undefined;
  if (failed)
    return {
      available: true,
      kind: 'failed_attempt',
      resultId: failed.id,
      targetSequence: session.revision,
      reason: null,
    };
  if (session.revision <= session.undoFloorSequence)
    return {
      available: false,
      kind: null,
      resultId: null,
      targetSequence: null,
      reason:
        session.revision === 0
          ? '已经到达序章，无法继续撤销。'
          : '升级前的旧回合没有完整检查点，无法继续撤销。',
    };
  const turn = database.client
    .prepare('SELECT id FROM turns WHERE session_id = ? AND sequence = ?')
    .get(sessionId, session.revision) as { id: string } | undefined;
  const target = getCheckpoint(database, sessionId, session.revision - 1);
  if (!turn || !target || target.status !== 'sealed')
    return {
      available: false,
      kind: null,
      resultId: null,
      targetSequence: null,
      reason: '上一回合检查点尚未就绪。',
    };
  return {
    available: true,
    kind: 'formal_turn',
    resultId: turn.id,
    targetSequence: session.revision - 1,
    reason: null,
  };
}

export function undoSession(database: AppDatabase, sessionId: string, input: unknown) {
  const request = UndoSessionRequestSchema.parse(input);
  const duplicate = database.client
    .prepare(
      `SELECT from_sequence AS fromSequence, to_sequence AS toSequence
       FROM session_timeline_operations
       WHERE session_id = ? AND idempotency_key = ? AND kind = 'undo'`,
    )
    .get(sessionId, request.idempotencyKey) as
    { fromSequence: number; toSequence: number } | undefined;
  if (duplicate)
    return UndoSessionResultSchema.parse({
      sessionId,
      kind: request.resultType,
      restoredSequence: duplicate.toSequence,
      undoneResultId: request.resultId,
    });
  const session = getTimelineSession(database, sessionId);
  if (session.revision !== request.expectedRevision)
    throw new TimelineRepositoryError('stale_revision', '存档已经变化，请刷新后再撤销。');
  const availability = getUndoAvailability(database, sessionId);
  if (
    !availability.available ||
    availability.kind !== request.resultType ||
    availability.resultId !== request.resultId
  )
    throw new TimelineRepositoryError(
      'undo_not_available',
      availability.reason ?? '当前结果已经变化，无法撤销。',
    );
  const now = new Date().toISOString();
  if (request.resultType === 'failed_attempt') {
    database.client.transaction(() => {
      database.client
        .prepare('DELETE FROM action_attempts WHERE id = ? AND session_id = ? AND turn_id IS NULL')
        .run(request.resultId, sessionId);
      insertOperation(
        database,
        sessionId,
        request.idempotencyKey,
        'undo',
        session.revision,
        session.revision,
        null,
        now,
      );
    })();
    return UndoSessionResultSchema.parse({
      sessionId,
      kind: 'failed_attempt',
      restoredSequence: session.revision,
      undoneResultId: request.resultId,
    });
  }
  const targetSequence = session.revision - 1;
  const checkpoint = requireSealedCheckpoint(database, sessionId, targetSequence);
  const snapshot = parseSnapshot(checkpoint);
  database.client.transaction(() => {
    for (const table of DELETE_ORDER)
      database.client.prepare(`DELETE FROM ${table} WHERE session_id = ?`).run(sessionId);
    database.client
      .prepare('DELETE FROM action_attempts WHERE session_id = ? AND expected_revision >= ?')
      .run(sessionId, targetSequence);
    database.client
      .prepare('DELETE FROM turns WHERE session_id = ? AND sequence > ?')
      .run(sessionId, targetSequence);
    database.client
      .prepare('DELETE FROM session_checkpoints WHERE session_id = ? AND sequence > ?')
      .run(sessionId, targetSequence);
    restoreProjection(database, sessionId, snapshot.tables);
    const restoredState = GameStateSchema.parse({
      ...(snapshot.state as Record<string, unknown>),
      sessionId,
    });
    database.client
      .prepare(
        `UPDATE session_states SET revision = ?, state_json = ?, updated_at = ? WHERE session_id = ?`,
      )
      .run(targetSequence, JSON.stringify(restoredState), now, sessionId);
    database.client
      .prepare(
        `UPDATE game_sessions SET timeline_generation = timeline_generation + 1,
         updated_at = ? WHERE id = ?`,
      )
      .run(now, sessionId);
    database.client.prepare('DELETE FROM story_archive_jobs WHERE session_id = ?').run(sessionId);
    queueAllStoryJobs(database, sessionId, now);
    insertOperation(
      database,
      sessionId,
      request.idempotencyKey,
      'undo',
      session.revision,
      targetSequence,
      null,
      now,
    );
  })();
  return UndoSessionResultSchema.parse({
    sessionId,
    kind: 'formal_turn',
    restoredSequence: targetSequence,
    undoneResultId: request.resultId,
  });
}

export function branchAvailability(
  database: AppDatabase,
  sessionId: string,
  sequence: number | null,
): HistoryBranchAvailability {
  if (sequence === null)
    return { available: false, sequence: null, reason: '该节点没有可定位的正式回合。' };
  const session = getTimelineSession(database, sessionId);
  if (sequence < session.undoFloorSequence)
    return {
      available: false,
      sequence,
      reason: '该节点早于旧存档检查点基线，无法可靠创建分支。',
    };
  const checkpoint = getCheckpoint(database, sessionId, sequence);
  if (!checkpoint || checkpoint.status !== 'sealed')
    return { available: false, sequence, reason: '该节点的完整检查点不可用。' };
  return { available: true, sequence, reason: null };
}

export function createSessionBranch(
  database: AppDatabase,
  sessionId: string,
  input: unknown,
  authorUnlocked: boolean,
) {
  const request = CreateSessionBranchRequestSchema.parse(input);
  const duplicate = database.client
    .prepare(
      `SELECT target_session_id AS targetSessionId FROM session_timeline_operations
       WHERE session_id = ? AND idempotency_key = ? AND kind = 'branch'`,
    )
    .get(sessionId, request.idempotencyKey) as { targetSessionId: string | null } | undefined;
  if (duplicate?.targetSessionId) return branchResult(database, duplicate.targetSessionId);
  const source = getTimelineSession(database, sessionId);
  assertTimelineIdle(database, sessionId);
  const anchorSequence = resolveAnchorSequence(
    database,
    sessionId,
    request.anchor.type,
    request.anchor.id,
    request.view,
    authorUnlocked,
  );
  const availability = branchAvailability(database, sessionId, anchorSequence);
  if (!availability.available)
    throw new TimelineRepositoryError(
      'branch_not_available',
      availability.reason ?? '该节点无法创建分支。',
    );
  const checkpoint = requireSealedCheckpoint(database, sessionId, anchorSequence);
  const targetId = randomUUID();
  const now = new Date().toISOString();
  const remap = createTimelineIdRemapper(targetId);
  const targetSnapshot = remapSnapshot(parseSnapshot(checkpoint), remap);
  database.client.transaction(() => {
    database.client
      .prepare(
        `INSERT INTO game_sessions
         (id, world_id, world_revision_id, campaign_id, model_profile_id, title, status,
          timeline_generation, undo_floor_sequence, parent_session_id, branch_from_sequence,
          branch_anchor_type, branch_anchor_id, created_at, updated_at)
         SELECT ?, world_id, world_revision_id, campaign_id, ?, ?, 'active', 0,
                undo_floor_sequence, ?, ?, ?, ?, ?, ?
         FROM game_sessions WHERE id = ?`,
      )
      .run(
        targetId,
        request.modelProfileId,
        request.title,
        sessionId,
        anchorSequence,
        request.anchor.type,
        request.anchor.id,
        now,
        now,
        sessionId,
      );
    const state = GameStateSchema.parse({
      ...(targetSnapshot.state as Record<string, unknown>),
      sessionId: targetId,
    });
    database.client
      .prepare(
        `INSERT INTO session_states (session_id, revision, state_json, updated_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(targetId, anchorSequence, JSON.stringify(state), now);
    copyTurns(database, sessionId, targetId, anchorSequence, remap);
    restoreProjection(database, targetId, targetSnapshot.tables);
    copyNarrativeVersions(database, sessionId, targetId, anchorSequence, remap);
    const checkpoints = database.client
      .prepare(
        `SELECT id, sequence, turn_id AS turnId, snapshot_json AS snapshotJson,
                checksum, status, created_at AS createdAt, sealed_at AS sealedAt
         FROM session_checkpoints WHERE session_id = ? AND sequence <= ? ORDER BY sequence ASC`,
      )
      .all(sessionId, anchorSequence) as CheckpointRow[];
    const insertCheckpoint = database.client.prepare(
      `INSERT INTO session_checkpoints
       (id, session_id, sequence, turn_id, schema_version, snapshot_json, checksum, status,
        created_at, sealed_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
    );
    for (const sourceCheckpoint of checkpoints) {
      const snapshot = remapSnapshot(parseSnapshot(sourceCheckpoint), remap);
      const snapshotJson = JSON.stringify(snapshot);
      insertCheckpoint.run(
        randomUUID(),
        targetId,
        sourceCheckpoint.sequence,
        sourceCheckpoint.turnId ? remap('turns', sourceCheckpoint.turnId) : null,
        snapshotJson,
        digest(snapshotJson),
        sourceCheckpoint.status,
        now,
        sourceCheckpoint.status === 'sealed' ? now : null,
      );
    }
    database.client
      .prepare(
        `INSERT INTO session_profile_changes
         (id, session_id, previous_profile_id, next_profile_id, changed_at)
         VALUES (?, ?, NULL, ?, ?)`,
      )
      .run(randomUUID(), targetId, request.modelProfileId, now);
    queueAllStoryJobs(database, targetId, now);
    insertOperation(
      database,
      sessionId,
      request.idempotencyKey,
      'branch',
      source.revision,
      anchorSequence,
      targetId,
      now,
    );
  })();
  return branchResult(database, targetId);
}

function captureSnapshot(
  database: AppDatabase,
  sessionId: string,
  revision: number,
  stateJson: string,
): TimelineSnapshot {
  const tables: TimelineSnapshot['tables'] = {};
  for (const table of SNAPSHOT_TABLES)
    tables[table] = database.client
      .prepare(`SELECT * FROM ${table} WHERE session_id = ?`)
      .all(sessionId) as Array<Record<string, unknown>>;
  return {
    schemaVersion: 1,
    revision,
    state: GameStateSchema.parse(JSON.parse(stateJson) as unknown),
    tables,
  };
}

function restoreProjection(
  database: AppDatabase,
  sessionId: string,
  tables: TimelineSnapshot['tables'],
): void {
  for (const table of SNAPSHOT_TABLES) {
    const rows = tables[table] ?? [];
    for (const source of rows) {
      const row: Record<string, unknown> = { ...source, session_id: sessionId };
      const columns = Object.keys(row);
      database.client
        .prepare(
          `INSERT INTO ${table} (${columns.map(quoteIdentifier).join(',')})
           VALUES (${columns.map(() => '?').join(',')})`,
        )
        .run(...columns.map((column) => row[column] ?? null));
    }
  }
}

function remapSnapshot(snapshot: TimelineSnapshot, remap: TimelineIdRemapper): TimelineSnapshot {
  const remapLocation = (id: unknown): unknown =>
    typeof id === 'string' && id.startsWith('generated-location-')
      ? `generated-location-${remap('locations', id)}`
      : id;
  const tables: TimelineSnapshot['tables'] = {};
  for (const table of SNAPSHOT_TABLES)
    tables[table] = (snapshot.tables[table] ?? []).map((source) => {
      const row = remapRow(table, source, remap);
      if (table === 'session_location_profiles') {
        row.id = remapLocation(source.id);
        row.parent_location_id = remapLocation(source.parent_location_id);
      }
      if (table === 'session_location_connections') {
        row.from_location_id = remapLocation(source.from_location_id);
        row.to_location_id = remapLocation(source.to_location_id);
      }
      if (table === 'location_visit_events') {
        row.from_location_id = remapLocation(source.from_location_id);
        row.to_location_id = remapLocation(source.to_location_id);
        row.path_json = remapLocationJson(source.path_json, remapLocation);
      }
      if (table === 'location_reconciliation_audits') {
        row.previous_location_id = remapLocation(source.previous_location_id);
        row.next_location_id = remapLocation(source.next_location_id);
      }
      if (table === 'turn_knowledge_events') {
        row.location_id = remapLocation(source.location_id);
        row.from_location_id = remapLocation(source.from_location_id);
        row.to_location_id = remapLocation(source.to_location_id);
        row.location_path_json = remapLocationJson(source.location_path_json, remapLocation);
      }
      if (table === 'memory_records' || table === 'open_threads')
        row.location_ids_json = remapLocationJson(source.location_ids_json, remapLocation);
      return row;
    });
  const state = structuredClone(snapshot.state) as Record<string, unknown>;
  state.sessionId = remap('sessions', 'self');
  state.locationId = remapLocation(state.locationId);
  state.knownLocationIds = Array.isArray(state.knownLocationIds)
    ? state.knownLocationIds.map(remapLocation)
    : [];
  if (state.player && typeof state.player === 'object')
    (state.player as Record<string, unknown>).locationId = remapLocation(
      (state.player as Record<string, unknown>).locationId,
    );
  if (state.entities && typeof state.entities === 'object')
    for (const entity of Object.values(state.entities as Record<string, unknown>))
      if (entity && typeof entity === 'object')
        (entity as Record<string, unknown>).locationId = remapLocation(
          (entity as Record<string, unknown>).locationId,
        );
  return {
    ...snapshot,
    state,
    tables,
  };
}

function remapLocationJson(value: unknown, remapLocation: (id: unknown) => unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    const parsed = JSON.parse(value) as unknown;
    return JSON.stringify(Array.isArray(parsed) ? parsed.map(remapLocation) : parsed);
  } catch {
    return value;
  }
}

function remapRow(
  table: string,
  source: Record<string, unknown>,
  remap: (table: string, id: string) => string,
): Record<string, unknown> {
  const row: Record<string, unknown> = {
    ...source,
    session_id: remap('sessions', 'self'),
  };
  if (typeof row.id === 'string') row.id = remap(table, row.id);
  for (const column of ['turn_id', 'source_turn_id', 'resolved_turn_id', 'trigger_turn_id'])
    if (typeof row[column] === 'string') row[column] = remap('turns', row[column]);
  if (typeof row.reply_to_id === 'string')
    row.reply_to_id = remap('telex_messages', row.reply_to_id);
  if (typeof row.reply_to_message_id === 'string')
    row.reply_to_message_id = remap('telex_messages', row.reply_to_message_id);
  if (typeof row.outgoing_message_id === 'string')
    row.outgoing_message_id = remap('telex_messages', row.outgoing_message_id);
  if (typeof row.dispatch_job_id === 'string')
    row.dispatch_job_id = remap('telex_dispatch_jobs', row.dispatch_job_id);
  if (typeof row.historical_memory_id === 'string')
    row.historical_memory_id = remap('memory_records', row.historical_memory_id);
  if (typeof row.superseded_by_id === 'string')
    row.superseded_by_id = remap('memory_records', row.superseded_by_id);
  if (table === 'session_character_profiles' && typeof row.profile_json === 'string') {
    const profile = JSON.parse(row.profile_json) as Record<string, unknown>;
    profile.sessionId = remap('sessions', 'self');
    row.profile_json = JSON.stringify(profile);
  }
  if (table === 'character_relationships' && typeof row.last_event_id === 'string')
    row.last_event_id = remap('character_events', row.last_event_id);
  if (table === 'memory_links') {
    if (typeof row.source_id === 'string')
      row.source_id = remap(
        row.source_type === 'thread' ? 'open_threads' : 'memory_records',
        row.source_id,
      );
    if (typeof row.target_id === 'string') {
      const targetTable =
        row.target_type === 'thread'
          ? 'open_threads'
          : row.target_type === 'memory'
            ? 'memory_records'
            : row.target_type === 'turn'
              ? 'turns'
              : row.target_type === 'telex_message'
                ? 'telex_messages'
                : null;
      if (targetTable) row.target_id = remap(targetTable, row.target_id);
    }
  }
  return row;
}

function copyTurns(
  database: AppDatabase,
  sourceId: string,
  targetId: string,
  sequence: number,
  remap: (table: string, id: string) => string,
): void {
  const rows = database.client
    .prepare('SELECT * FROM turns WHERE session_id = ? AND sequence <= ? ORDER BY sequence ASC')
    .all(sourceId, sequence) as Array<Record<string, unknown>>;
  for (const source of rows) {
    const action = JSON.parse(String(source.player_action_json)) as Record<string, unknown>;
    action.sessionId = targetId;
    database.client
      .prepare(
        `INSERT INTO turns
         (id, session_id, sequence, player_action_json, resolution_json, narration, channel,
          target_entity_id, regeneration_count, regenerated_at, model_metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        remap('turns', String(source.id)),
        targetId,
        source.sequence,
        JSON.stringify(action),
        source.resolution_json,
        source.narration,
        source.channel,
        source.target_entity_id ?? null,
        source.regeneration_count ?? 0,
        source.regenerated_at ?? null,
        source.model_metadata_json ?? null,
        source.created_at,
      );
  }
}

function copyNarrativeVersions(
  database: AppDatabase,
  sourceId: string,
  targetId: string,
  sequence: number,
  remap: (table: string, id: string) => string,
): void {
  const rows = database.client
    .prepare(
      `SELECT versions.* FROM narrative_versions versions
       JOIN turns ON turns.id = versions.turn_id
       WHERE turns.session_id = ? AND turns.sequence <= ? AND versions.selected = 1`,
    )
    .all(sourceId, sequence) as Array<Record<string, unknown>>;
  for (const row of rows)
    database.client
      .prepare(
        `INSERT INTO narrative_versions
         (id, turn_id, version, narration, context_manifest_json, input_json, selected, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
      )
      .run(
        randomUUID(),
        remap('turns', String(row.turn_id)),
        row.version,
        row.narration,
        row.context_manifest_json,
        row.input_json ?? null,
        row.created_at,
      );
}

function resolveAnchorSequence(
  database: AppDatabase,
  sessionId: string,
  type: 'story' | 'memory' | 'thread',
  id: string,
  view: 'player' | 'author',
  authorUnlocked: boolean,
): number {
  if (view === 'author' && !authorUnlocked)
    throw new TimelineRepositoryError('author_locked', '作者视角尚未解锁。');
  if (type === 'story') {
    if (id === 'opening') return 0;
    const row = database.client
      .prepare('SELECT sequence FROM turns WHERE id = ? AND session_id = ?')
      .get(id, sessionId) as { sequence: number } | undefined;
    if (!row) throw new TimelineRepositoryError('branch_anchor_not_found', '历史剧情节点不存在。');
    return row.sequence;
  }
  const table = type === 'memory' ? 'memory_records' : 'open_threads';
  const row = database.client
    .prepare(
      `SELECT source_turn_sequence AS sequence, visibility, known_by_json AS knownByJson
       FROM ${table} WHERE id = ? AND session_id = ?`,
    )
    .get(id, sessionId) as
    { sequence: number | null; visibility: string; knownByJson: string } | undefined;
  if (!row) throw new TimelineRepositoryError('branch_anchor_not_found', '记忆节点不存在。');
  if (view === 'player' && !isPlayerVisible(row.visibility, row.knownByJson))
    throw new TimelineRepositoryError('branch_anchor_not_found', '记忆节点不存在。');
  if (row.sequence === null)
    throw new TimelineRepositoryError('branch_not_available', '该节点没有可定位的正式回合。');
  return row.sequence;
}

function isPlayerVisible(visibility: string, knownByJson: string): boolean {
  if (visibility === 'public' || visibility === 'protagonist') return true;
  if (visibility !== 'restricted') return false;
  // This helper lacks session state. Restricted player visibility is enforced by
  // session-aware callers, so it must never rely on a fixed protagonist ID.
  void knownByJson;
  return false;
}

function getTimelineSession(database: AppDatabase, sessionId: string) {
  const row = database.client
    .prepare(
      `SELECT states.revision, sessions.undo_floor_sequence AS undoFloorSequence,
              sessions.timeline_generation AS timelineGeneration
       FROM game_sessions sessions JOIN session_states states ON states.session_id = sessions.id
       WHERE sessions.id = ?`,
    )
    .get(sessionId) as
    { revision: number; undoFloorSequence: number; timelineGeneration: number } | undefined;
  if (!row) throw new TimelineRepositoryError('session_not_found', '存档不存在。');
  return row;
}

function assertTimelineIdle(database: AppDatabase, sessionId: string): void {
  const active = database.client
    .prepare(
      `SELECT 1 FROM action_attempts WHERE session_id = ? AND status IN
       ('received','parsing','resolving','retrieving','generating','validating')
       UNION ALL
       SELECT 1 FROM post_turn_jobs WHERE session_id = ? AND status IN ('pending','running')
       LIMIT 1`,
    )
    .get(sessionId, sessionId);
  if (active)
    throw new TimelineRepositoryError(
      'timeline_busy',
      '存档仍有回合或记忆任务正在处理，请完成后再创建分支。',
    );
}

function getCheckpoint(
  database: AppDatabase,
  sessionId: string,
  sequence: number,
): CheckpointRow | undefined {
  return database.client
    .prepare(
      `SELECT id, sequence, turn_id AS turnId, snapshot_json AS snapshotJson, checksum,
              status, created_at AS createdAt, sealed_at AS sealedAt
       FROM session_checkpoints WHERE session_id = ? AND sequence = ?`,
    )
    .get(sessionId, sequence) as CheckpointRow | undefined;
}

function requireSealedCheckpoint(
  database: AppDatabase,
  sessionId: string,
  sequence: number,
): CheckpointRow {
  const checkpoint = getCheckpoint(database, sessionId, sequence);
  if (!checkpoint || checkpoint.status !== 'sealed')
    throw new TimelineRepositoryError('checkpoint_not_ready', '存档检查点尚未就绪。');
  if (digest(checkpoint.snapshotJson) !== checkpoint.checksum)
    throw new TimelineRepositoryError(
      'checkpoint_corrupt',
      '存档检查点校验失败，已拒绝修改时间线。',
    );
  return checkpoint;
}

function parseSnapshot(checkpoint: CheckpointRow): TimelineSnapshot {
  if (digest(checkpoint.snapshotJson) !== checkpoint.checksum)
    throw new TimelineRepositoryError('checkpoint_corrupt', '存档检查点校验失败。');
  const snapshot = JSON.parse(checkpoint.snapshotJson) as TimelineSnapshot;
  if (snapshot.schemaVersion !== 1 || !snapshot.tables)
    throw new TimelineRepositoryError('checkpoint_corrupt', '存档检查点格式无效。');
  return snapshot;
}

function queueAllStoryJobs(database: AppDatabase, sessionId: string, now: string): void {
  database.client
    .prepare(
      `INSERT INTO story_archive_jobs
       (id, session_id, turn_id, sequence, operation, status, attempts, created_at, updated_at)
       VALUES (?, ?, NULL, 0, 'truncate', 'pending', 0, ?, ?)`,
    )
    .run(randomUUID(), sessionId, now, now);
  const turns = database.client
    .prepare('SELECT id, sequence FROM turns WHERE session_id = ? ORDER BY sequence ASC')
    .all(sessionId) as Array<{ id: string; sequence: number }>;
  const insert = database.client.prepare(
    `INSERT INTO story_archive_jobs
     (id, session_id, turn_id, sequence, operation, status, attempts, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'write', 'pending', 0, ?, ?)
     ON CONFLICT(session_id, sequence) DO UPDATE SET turn_id = excluded.turn_id,
       operation = excluded.operation, status = 'pending', last_error = NULL,
       updated_at = excluded.updated_at`,
  );
  for (const turn of turns) insert.run(randomUUID(), sessionId, turn.id, turn.sequence, now, now);
}

function insertOperation(
  database: AppDatabase,
  sessionId: string,
  idempotencyKey: string,
  kind: 'undo' | 'branch',
  fromSequence: number,
  toSequence: number,
  targetSessionId: string | null,
  createdAt: string,
): void {
  database.client
    .prepare(
      `INSERT INTO session_timeline_operations
       (id, session_id, idempotency_key, kind, from_sequence, to_sequence,
        target_session_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      randomUUID(),
      sessionId,
      idempotencyKey,
      kind,
      fromSequence,
      toSequence,
      targetSessionId,
      createdAt,
    );
}

export function createTimelineIdRemapper(targetSessionId: string): TimelineIdRemapper {
  const ids = new Map<string, string>([['sessions:self', targetSessionId]]);
  return (table: string, id: string) => {
    const key = `${table}:${id}`;
    const current = ids.get(key);
    if (current) return current;
    const next = randomUUID();
    ids.set(key, next);
    return next;
  };
}

export function remapCheckpointSnapshotJson(
  snapshotJson: string,
  checksum: string,
  remap: TimelineIdRemapper,
): { snapshotJson: string; checksum: string } {
  const row: CheckpointRow = {
    id: '',
    sequence: 0,
    turnId: null,
    snapshotJson,
    checksum,
    status: 'sealed',
    createdAt: '',
    sealedAt: null,
  };
  const mapped = remapSnapshot(parseSnapshot(row), remap);
  const nextJson = JSON.stringify(mapped);
  return { snapshotJson: nextJson, checksum: digest(nextJson) };
}

function branchResult(database: AppDatabase, sessionId: string) {
  const row = database.client
    .prepare('SELECT title, status FROM game_sessions WHERE id = ?')
    .get(sessionId) as { title: string; status: string } | undefined;
  if (!row) throw new TimelineRepositoryError('session_not_found', '分支存档不存在。');
  return { sessionId, title: row.title, status: row.status };
}

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}
