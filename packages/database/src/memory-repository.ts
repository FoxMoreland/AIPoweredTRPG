import { randomUUID } from 'node:crypto';

import {
  MemoryLinkSchema,
  MemoryListResponseSchema,
  MemoryRecordSchema,
  MemoryViewItemSchema,
  OpenThreadSchema,
  SessionListResponseSchema,
  ThreadResolutionProposalSchema,
  type MemoryLink,
  type MemoryListResponse,
  type MemoryRecord,
  type MemoryViewItem,
  type OpenThread,
  type SessionSummary,
  type ThreadResolutionProposal,
} from '@aipowered-trpg/domain';
import { canViewMemory } from '@aipowered-trpg/memory';

import type { AppDatabase } from './client.js';
import { getGameState } from './repository.js';
import { branchAvailability } from './timeline-repository.js';
import { createNotification } from './gameplay-repository.js';

export class MemoryRepositoryError extends Error {
  constructor(
    public readonly code:
      | 'session_not_found'
      | 'thread_not_found'
      | 'thread_not_open'
      | 'stale_revision'
      | 'invalid_evidence',
    message: string,
  ) {
    super(message);
    this.name = 'MemoryRepositoryError';
  }
}

export interface MemoryListQuery {
  section: 'pending' | 'history' | 'relationship' | 'clue' | 'all';
  view: 'player' | 'author';
  search?: string | undefined;
  entityId?: string | undefined;
  tag?: string | undefined;
  cursor?: string | undefined;
  limit?: number;
}

export function listSessions(database: AppDatabase): SessionSummary[] {
  const rows = database.client
    .prepare(
      `SELECT id, world_id AS worldId, title, status, updated_at AS updatedAt,
              CASE WHEN parent_session_id IS NULL THEN NULL ELSE
                json_object('parentSessionId', parent_session_id,
                            'branchFromSequence', branch_from_sequence) END AS lineageJson
       FROM game_sessions ORDER BY updated_at DESC, id ASC`,
    )
    .all() as Array<Record<string, unknown>>;
  return SessionListResponseSchema.parse({
    sessions: rows.map((row) => ({
      ...row,
      lineage:
        typeof row.lineageJson === 'string' ? (JSON.parse(row.lineageJson) as unknown) : null,
    })),
  }).sessions;
}

export function createOpenThread(database: AppDatabase, input: OpenThread): OpenThread {
  const thread = OpenThreadSchema.parse(input);
  const sessionEpoch =
    (
      database.client
        .prepare('SELECT todo_tracking_epoch AS epoch FROM game_sessions WHERE id = ?')
        .get(thread.sessionId) as { epoch?: string } | undefined
    )?.epoch ?? 'legacy';
  const existingRaw = database.client
    .prepare(
      `SELECT * FROM open_threads WHERE session_id = ? AND dedupe_key = ? AND status = 'open' AND tracking_epoch = ?`,
    )
    .get(thread.sessionId, thread.dedupeKey, sessionEpoch);
  if (existingRaw) {
    const existing = parseThreadRow(existingRaw);
    const merged = OpenThreadSchema.parse({
      ...existing,
      title: thread.importance >= existing.importance ? thread.title : existing.title,
      summary: thread.importance >= existing.importance ? thread.summary : existing.summary,
      importance: Math.max(existing.importance, thread.importance),
      entityIds: unique([...existing.entityIds, ...thread.entityIds]),
      locationIds: unique([...existing.locationIds, ...thread.locationIds]),
      plotIds: unique([...existing.plotIds, ...thread.plotIds]),
      tags: unique([...existing.tags, ...thread.tags]),
      knownBy: unique([...existing.knownBy, ...thread.knownBy]),
      activationRules: [...existing.activationRules, ...thread.activationRules],
      completionRules: [...existing.completionRules, ...thread.completionRules],
      sourceTurnId: thread.sourceTurnId ?? existing.sourceTurnId,
      sourceTurnSequence: thread.sourceTurnSequence ?? existing.sourceTurnSequence,
      stateRevision: Math.max(existing.stateRevision, thread.stateRevision),
      updatedAt: thread.updatedAt,
    });
    database.client
      .prepare(
        `UPDATE open_threads SET title=@title, summary=@summary, importance=@importance,
      entity_ids_json=@entityIdsJson, location_ids_json=@locationIdsJson, plot_ids_json=@plotIdsJson,
      tags_json=@tagsJson, known_by_json=@knownByJson, activation_rules_json=@activationRulesJson,
      completion_rules_json=@completionRulesJson, source_turn_id=@sourceTurnId,
      source_turn_sequence=@sourceTurnSequence, state_revision=@stateRevision, updated_at=@updatedAt WHERE id=@id`,
      )
      .run({
        ...merged,
        entityIdsJson: JSON.stringify(merged.entityIds),
        locationIdsJson: JSON.stringify(merged.locationIds),
        plotIdsJson: JSON.stringify(merged.plotIds),
        tagsJson: JSON.stringify(merged.tags),
        knownByJson: JSON.stringify(merged.knownBy),
        activationRulesJson: JSON.stringify(merged.activationRules),
        completionRulesJson: JSON.stringify(merged.completionRules),
      });
    if (isUuid(thread.sessionId))
      createNotification(database, {
        sessionId: thread.sessionId,
        type: 'todo_updated',
        title: '待办事项已更新',
        message: merged.title,
        entityId: null,
        createdTurn: thread.sourceTurnSequence ?? 0,
      });
    return merged;
  }
  database.client
    .prepare(
      `INSERT INTO open_threads (
        id, session_id, title, summary, kind, importance, source,
        entity_ids_json, location_ids_json, plot_ids_json, tags_json,
        visibility, known_by_json, activation_rules_json, completion_rules_json,
        source_turn_id, source_turn_sequence, state_revision, resolved_turn_id,
        resolved_turn_sequence, historical_memory_id, dedupe_key, status, created_at, updated_at, tracking_epoch
      ) VALUES (
        @id, @sessionId, @title, @summary, @kind, @importance, @source,
        @entityIdsJson, @locationIdsJson, @plotIdsJson, @tagsJson,
        @visibility, @knownByJson, @activationRulesJson, @completionRulesJson,
        @sourceTurnId, @sourceTurnSequence, @stateRevision, @resolvedTurnId,
        @resolvedTurnSequence, @historicalMemoryId, @dedupeKey, @status, @createdAt, @updatedAt, @trackingEpoch
      )`,
    )
    .run({
      ...thread,
      trackingEpoch: sessionEpoch,
      entityIdsJson: JSON.stringify(thread.entityIds),
      locationIdsJson: JSON.stringify(thread.locationIds),
      plotIdsJson: JSON.stringify(thread.plotIds),
      tagsJson: JSON.stringify(thread.tags),
      knownByJson: JSON.stringify(thread.knownBy),
      activationRulesJson: JSON.stringify(thread.activationRules),
      completionRulesJson: JSON.stringify(thread.completionRules),
    });
  if (isUuid(thread.sessionId))
    createNotification(database, {
      sessionId: thread.sessionId,
      type: 'todo_created',
      title: '新增待办事项',
      message: thread.title,
      entityId: null,
      createdTurn: thread.sourceTurnSequence ?? 0,
    });
  return thread;
}

export function createMemoryRecord(database: AppDatabase, input: MemoryRecord): MemoryRecord {
  const memory = MemoryRecordSchema.parse(input);
  insertMemoryRecord(database, memory);
  return memory;
}

export function getOpenThreadsForRecall(database: AppDatabase, sessionId: string): OpenThread[] {
  return database.client
    .prepare(
      `SELECT t.* FROM open_threads t JOIN game_sessions s ON s.id = t.session_id
      WHERE t.session_id = ? AND t.status = 'open' AND t.tracking_epoch = s.todo_tracking_epoch`,
    )
    .all(sessionId)
    .map(parseThreadRow);
}

export function resolveOpenThread(
  database: AppDatabase,
  proposalInput: ThreadResolutionProposal,
): MemoryRecord {
  const proposal = ThreadResolutionProposalSchema.parse(proposalInput);
  const transaction = database.client.transaction(() => {
    const rawThread = database.client
      .prepare('SELECT * FROM open_threads WHERE id = ?')
      .get(proposal.threadId);
    if (!rawThread) throw new MemoryRepositoryError('thread_not_found', '待完成事项不存在。');
    const thread = parseThreadRow(rawThread);
    if (thread.status !== 'open')
      throw new MemoryRepositoryError('thread_not_open', '待完成事项已经归档。');

    const stateRow = database.client
      .prepare('SELECT revision FROM session_states WHERE session_id = ?')
      .get(thread.sessionId) as { revision: number } | undefined;
    if (!stateRow)
      throw new MemoryRepositoryError('session_not_found', '待完成事项所属存档不存在。');
    if (stateRow.revision !== proposal.expectedStateRevision)
      throw new MemoryRepositoryError('stale_revision', '状态修订已变化，请重新评估事项。');

    const placeholders = proposal.evidenceTurnIds.map(() => '?').join(',');
    const evidence = database.client
      .prepare(`SELECT id, session_id AS sessionId FROM turns WHERE id IN (${placeholders})`)
      .all(...proposal.evidenceTurnIds) as Array<{ id: string; sessionId: string }>;
    if (
      evidence.length !== new Set(proposal.evidenceTurnIds).size ||
      evidence.some((entry) => entry.sessionId !== thread.sessionId) ||
      !proposal.evidenceTurnIds.includes(proposal.resolvedTurnId)
    ) {
      throw new MemoryRepositoryError('invalid_evidence', '解决证据必须来自同一存档的有效回合。');
    }
    const turnRows = database.client
      .prepare(
        `SELECT id, player_action_json AS action, narration FROM turns WHERE id IN (${placeholders})`,
      )
      .all(...proposal.evidenceTurnIds) as Array<{ id: string; action: string; narration: string }>;
    for (const quote of proposal.evidenceQuotes ?? []) {
      const turn = turnRows.find((item) => item.id === quote.turnId);
      if (!turn) throw new MemoryRepositoryError('invalid_evidence', '完成证据回合不存在。');
      const action = JSON.parse(turn.action) as { text?: string };
      if (!(
        turn.narration.includes(quote.quote) || String(action.text ?? '').includes(quote.quote)
      ))
        throw new MemoryRepositoryError('invalid_evidence', '完成引文必须逐字出现在输入或正文中。');
    }

    const now = new Date().toISOString();
    const memoryId = randomUUID();
    const memory = MemoryRecordSchema.parse({
      id: memoryId,
      sessionId: thread.sessionId,
      layer: 'episodic',
      kind: 'event',
      truthStatus: proposal.status === 'resolved' ? 'established' : 'reported',
      visibility: thread.visibility,
      title: thread.title,
      summary: proposal.resultSummary,
      content: proposal.resultSummary,
      importance: thread.importance,
      entityIds: unique([...thread.entityIds, ...proposal.participants]),
      locationIds: thread.locationIds,
      plotIds: thread.plotIds,
      tags: unique([...thread.tags, proposal.status]),
      knownBy: thread.knownBy,
      sourceTurnId: proposal.resolvedTurnId,
      sourceTurnSequence: proposal.resolvedTurnSequence,
      stateRevision: proposal.expectedStateRevision,
      supersededById: null,
      createdAt: now,
      updatedAt: now,
    });
    insertMemoryRecord(database, memory);

    const update = database.client
      .prepare(
        `UPDATE open_threads SET status = ?, resolved_turn_id = ?, resolved_turn_sequence = ?,
         historical_memory_id = ?, updated_at = ? WHERE id = ? AND status = 'open'`,
      )
      .run(
        proposal.status,
        proposal.resolvedTurnId,
        proposal.resolvedTurnSequence,
        memoryId,
        now,
        thread.id,
      );
    if (update.changes !== 1)
      throw new MemoryRepositoryError('thread_not_open', '待完成事项已被其他操作归档。');

    const links: MemoryLink[] = [
      {
        id: randomUUID(),
        sessionId: thread.sessionId,
        sourceType: 'thread',
        sourceId: thread.id,
        targetType: 'memory',
        targetId: memoryId,
        relation: 'resolved_by',
        createdAt: now,
      },
      ...proposal.evidenceTurnIds.map((turnId) => ({
        id: randomUUID(),
        sessionId: thread.sessionId,
        sourceType: 'memory' as const,
        sourceId: memoryId,
        targetType: 'turn' as const,
        targetId: turnId,
        relation: 'derived_from' as const,
        createdAt: now,
      })),
    ];
    for (const link of links) insertMemoryLink(database, MemoryLinkSchema.parse(link));
    return memory;
  });
  return transaction();
}

export function listMemories(
  database: AppDatabase,
  sessionId: string,
  query: MemoryListQuery,
): MemoryListResponse {
  const state = getGameState(database, sessionId);
  if (!state) throw new MemoryRepositoryError('session_not_found', '存档不存在。');
  const limit = Math.min(Math.max(query.limit ?? 20, 1), 50);
  const offset = decodeCursor(query.cursor);
  const items: MemoryViewItem[] = [];

  if (query.section === 'pending' || query.section === 'all') {
    for (const row of selectThreadRows(database, sessionId, query.search)) {
      const thread = parseThreadRow(row);
      if (thread.status !== 'open') continue;
      if (!canViewMemory(thread.visibility, thread.knownBy, state.player.id, query.view)) continue;
      if (!matchesFilters(thread.entityIds, thread.tags, query)) continue;
      items.push(threadToViewItem(database, thread, query.view));
    }
  }

  if (query.section !== 'pending') {
    for (const row of selectMemoryRows(database, sessionId, query.search)) {
      const memory = parseMemoryRow(row);
      if (!matchesSection(memory, query.section)) continue;
      if (!canViewMemory(memory.visibility, memory.knownBy, state.player.id, query.view)) continue;
      if (memory.truthStatus === 'superseded' && query.view !== 'author') continue;
      if (!matchesFilters(memory.entityIds, memory.tags, query)) continue;
      items.push(memoryToViewItem(database, memory));
    }
  }

  items.sort((a, b) => b.importance - a.importance || b.createdAt.localeCompare(a.createdAt));
  const page = items.slice(offset, offset + limit);
  return MemoryListResponseSchema.parse({
    items: page,
    nextCursor: offset + limit < items.length ? encodeCursor(offset + limit) : null,
  });
}

export function getMemoryDetail(
  database: AppDatabase,
  sessionId: string,
  itemId: string,
  view: 'player' | 'author',
): MemoryViewItem | null {
  const state = getGameState(database, sessionId);
  if (!state) throw new MemoryRepositoryError('session_not_found', '存档不存在。');
  const threadRow = database.client
    .prepare('SELECT * FROM open_threads WHERE id = ? AND session_id = ?')
    .get(itemId, sessionId);
  let item: MemoryViewItem | null = null;
  let visible = false;
  if (threadRow) {
    const thread = parseThreadRow(threadRow);
    visible = canViewMemory(thread.visibility, thread.knownBy, state.player.id, view);
    item = threadToViewItem(database, thread, view);
  } else {
    const memoryRow = database.client
      .prepare('SELECT * FROM memory_records WHERE id = ? AND session_id = ?')
      .get(itemId, sessionId);
    if (memoryRow) {
      const memory = parseMemoryRow(memoryRow);
      visible =
        canViewMemory(memory.visibility, memory.knownBy, state.player.id, view) &&
        (memory.truthStatus !== 'superseded' || view === 'author');
      item = memoryToViewItem(database, memory);
    }
  }
  if (!item || !visible) return null;
  const links = database.client
    .prepare('SELECT * FROM memory_links WHERE session_id = ? AND (source_id = ? OR target_id = ?)')
    .all(sessionId, itemId, itemId)
    .map(parseLinkRow);
  return MemoryViewItemSchema.parse({ ...item, links });
}

function insertMemoryRecord(database: AppDatabase, memory: MemoryRecord): void {
  database.client
    .prepare(
      `INSERT INTO memory_records (
        id, session_id, layer, kind, truth_status, visibility, title, summary, content,
        importance, entity_ids_json, location_ids_json, plot_ids_json, tags_json, known_by_json,
        source_turn_id, source_turn_sequence, state_revision, superseded_by_id, created_at, updated_at
      ) VALUES (
        @id, @sessionId, @layer, @kind, @truthStatus, @visibility, @title, @summary, @content,
        @importance, @entityIdsJson, @locationIdsJson, @plotIdsJson, @tagsJson, @knownByJson,
        @sourceTurnId, @sourceTurnSequence, @stateRevision, @supersededById, @createdAt, @updatedAt
      )`,
    )
    .run({
      ...memory,
      entityIdsJson: JSON.stringify(memory.entityIds),
      locationIdsJson: JSON.stringify(memory.locationIds),
      plotIdsJson: JSON.stringify(memory.plotIds),
      tagsJson: JSON.stringify(memory.tags),
      knownByJson: JSON.stringify(memory.knownBy),
    });
}

function insertMemoryLink(database: AppDatabase, link: MemoryLink): void {
  database.client
    .prepare(
      `INSERT INTO memory_links
       (id, session_id, source_type, source_id, target_type, target_id, relation, created_at)
       VALUES (@id, @sessionId, @sourceType, @sourceId, @targetType, @targetId, @relation, @createdAt)`,
    )
    .run(link);
}

function selectThreadRows(database: AppDatabase, sessionId: string, search?: string): unknown[] {
  if (!search?.trim())
    return database.client
      .prepare('SELECT * FROM open_threads WHERE session_id = ?')
      .all(sessionId);
  return database.client
    .prepare(
      `SELECT t.* FROM open_threads t JOIN open_threads_fts f ON f.id = t.id
       WHERE t.session_id = ? AND open_threads_fts MATCH ?`,
    )
    .all(sessionId, makeFtsQuery(search));
}

function selectMemoryRows(database: AppDatabase, sessionId: string, search?: string): unknown[] {
  if (!search?.trim())
    return database.client
      .prepare('SELECT * FROM memory_records WHERE session_id = ?')
      .all(sessionId);
  return database.client
    .prepare(
      `SELECT m.* FROM memory_records m JOIN memory_records_fts f ON f.id = m.id
       WHERE m.session_id = ? AND memory_records_fts MATCH ?`,
    )
    .all(sessionId, makeFtsQuery(search));
}

function parseThreadRow(input: unknown): OpenThread {
  const row = input as Record<string, unknown>;
  return OpenThreadSchema.parse({
    id: row.id,
    sessionId: row.session_id,
    title: row.title,
    summary: row.summary,
    kind: row.kind,
    importance: row.importance,
    source: row.source,
    entityIds: parseJson(row.entity_ids_json),
    locationIds: parseJson(row.location_ids_json),
    plotIds: parseJson(row.plot_ids_json),
    tags: parseJson(row.tags_json),
    visibility: row.visibility,
    knownBy: parseJson(row.known_by_json),
    activationRules: parseJson(row.activation_rules_json),
    completionRules: parseJson(row.completion_rules_json),
    sourceTurnId: row.source_turn_id,
    sourceTurnSequence: row.source_turn_sequence,
    stateRevision: row.state_revision,
    resolvedTurnId: row.resolved_turn_id,
    resolvedTurnSequence: row.resolved_turn_sequence,
    historicalMemoryId: row.historical_memory_id,
    dedupeKey: row.dedupe_key,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function parseMemoryRow(input: unknown): MemoryRecord {
  const row = input as Record<string, unknown>;
  return MemoryRecordSchema.parse({
    id: row.id,
    sessionId: row.session_id,
    layer: row.layer,
    kind: row.kind,
    truthStatus: row.truth_status,
    visibility: row.visibility,
    title: row.title,
    summary: row.summary,
    content: row.content,
    importance: row.importance,
    entityIds: parseJson(row.entity_ids_json),
    locationIds: parseJson(row.location_ids_json),
    plotIds: parseJson(row.plot_ids_json),
    tags: parseJson(row.tags_json),
    knownBy: parseJson(row.known_by_json),
    sourceTurnId: row.source_turn_id,
    sourceTurnSequence: row.source_turn_sequence,
    stateRevision: row.state_revision,
    supersededById: row.superseded_by_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function parseLinkRow(input: unknown): MemoryLink {
  const row = input as Record<string, unknown>;
  return MemoryLinkSchema.parse({
    id: row.id,
    sessionId: row.session_id,
    sourceType: row.source_type,
    sourceId: row.source_id,
    targetType: row.target_type,
    targetId: row.target_id,
    relation: row.relation,
    createdAt: row.created_at,
  });
}

function threadToViewItem(
  database: AppDatabase,
  thread: OpenThread,
  view: 'player' | 'author',
): MemoryViewItem {
  const hints = thread.activationRules.flatMap((rule) => {
    if (rule.type === 'semantic') return [];
    if (rule.type === 'keyword') return ['相关话题再次出现'];
    if (rule.type === 'entity') return ['与相关人物互动'];
    if (rule.type === 'location') return ['到达相关地点'];
    if (rule.type === 'worldTime' || rule.type === 'turn') return ['约定时机到达'];
    if (rule.type === 'quest' || rule.type === 'plot') return ['相关剧情推进'];
    return ['相关状态发生变化'];
  });
  return MemoryViewItemSchema.parse({
    id: thread.id,
    itemType: 'thread',
    section: 'pending',
    title: thread.title,
    summary: thread.summary,
    content: view === 'author' ? `创建来源：${thread.source}` : thread.summary,
    kind: thread.kind,
    layer: null,
    truthStatus: null,
    status: thread.status,
    visibility: thread.visibility,
    importance: thread.importance,
    entityIds: thread.entityIds,
    locationIds: thread.locationIds,
    tags: thread.tags,
    sourceTurnId: thread.sourceTurnId,
    sourceTurnSequence: thread.sourceTurnSequence,
    activationHints: unique(hints),
    links: [],
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    branchAvailability: branchAvailability(database, thread.sessionId, thread.sourceTurnSequence),
  });
}

function memoryToViewItem(database: AppDatabase, memory: MemoryRecord): MemoryViewItem {
  return MemoryViewItemSchema.parse({
    id: memory.id,
    itemType: 'memory',
    section:
      memory.kind === 'relationship' ? 'relationship' : memory.kind === 'clue' ? 'clue' : 'history',
    title: memory.title,
    summary: memory.summary,
    content: memory.content,
    kind: memory.kind,
    layer: memory.layer,
    truthStatus: memory.truthStatus,
    status: null,
    visibility: memory.visibility,
    importance: memory.importance,
    entityIds: memory.entityIds,
    locationIds: memory.locationIds,
    tags: memory.tags,
    sourceTurnId: memory.sourceTurnId,
    sourceTurnSequence: memory.sourceTurnSequence,
    activationHints: [],
    links: [],
    createdAt: memory.createdAt,
    updatedAt: memory.updatedAt,
    branchAvailability: branchAvailability(database, memory.sessionId, memory.sourceTurnSequence),
  });
}

function matchesSection(memory: MemoryRecord, section: MemoryListQuery['section']): boolean {
  if (section === 'all') return true;
  if (section === 'history') return memory.kind !== 'relationship' && memory.kind !== 'clue';
  return memory.kind === section;
}

function matchesFilters(
  entityIds: readonly string[],
  tags: readonly string[],
  query: Pick<MemoryListQuery, 'entityId' | 'tag'>,
): boolean {
  return (
    (!query.entityId || entityIds.includes(query.entityId)) &&
    (!query.tag || tags.includes(query.tag))
  );
}

function parseJson(input: unknown): unknown {
  return JSON.parse(String(input));
}

function makeFtsQuery(search: string): string {
  const terms = search
    .trim()
    .split(/\s+/u)
    .filter(Boolean)
    .map((term) => `"${term.replaceAll('"', '""')}"`);
  return terms.join(' AND ');
}

function encodeCursor(offset: number): string {
  return Buffer.from(String(offset), 'utf8').toString('base64url');
}

function decodeCursor(cursor?: string): number {
  if (!cursor) return 0;
  const value = Number(Buffer.from(cursor, 'base64url').toString('utf8'));
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value);
}
