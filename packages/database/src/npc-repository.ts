import { randomUUID } from 'node:crypto';

import {
  CharacterEventSchema,
  CharacterNetworkResponseSchema,
  CharacterRelationshipSchema,
  SessionCharacterProfileSchema,
  WorldCharacterManifestSchema,
  type CharacterEvent,
  type CharacterRelationship,
  type SessionCharacterProfile,
  type WorldCharacterManifest,
} from '@aipowered-trpg/domain';

import type { AppDatabase } from './client.js';
import { getSessionRow, MvpRepositoryError } from './mvp-repository.js';
import { getGameState } from './repository.js';

export function listWorldCharacters(
  database: AppDatabase,
  revisionId: string,
): WorldCharacterManifest[] {
  return (
    database.client
      .prepare(
        'SELECT manifest_json AS manifestJson FROM world_character_catalog WHERE revision_id = ? ORDER BY character_id',
      )
      .all(revisionId) as Array<{ manifestJson: string }>
  ).map((row) => WorldCharacterManifestSchema.parse(JSON.parse(row.manifestJson)));
}

export function initializeSessionCharacterProfiles(database: AppDatabase, sessionId: string): void {
  const session = getSessionRow(database, sessionId);
  if (!session.worldRevisionId) return;
  const now = new Date().toISOString();
  const insert = database.client.prepare(`INSERT OR IGNORE INTO session_character_profiles
    (session_id, character_id, source, tier, profile_level, profile_json, dedupe_key, created_turn, updated_turn, created_at, updated_at)
    VALUES (?, ?, 'world', ?, ?, ?, ?, 0, 0, ?, ?)`);
  for (const manifest of listWorldCharacters(database, session.worldRevisionId)) {
    const profile = buildWorldSessionProfile(sessionId, manifest);
    insert.run(
      sessionId,
      profile.characterId,
      profile.tier,
      profile.profileLevel,
      JSON.stringify(profile),
      profile.dedupeKey,
      now,
      now,
    );
  }
}

export function refreshWorldCharacterProfiles(database: AppDatabase, sessionId: string): void {
  const session = getSessionRow(database, sessionId);
  if (!session.worldRevisionId) return;
  const now = new Date().toISOString();
  const update = database.client.prepare(`UPDATE session_character_profiles
    SET tier = ?, profile_level = ?, profile_json = ?, dedupe_key = ?, updated_at = ?
    WHERE session_id = ? AND character_id = ? AND source = 'world'`);
  const insert = database.client.prepare(`INSERT OR IGNORE INTO session_character_profiles
    (session_id, character_id, source, tier, profile_level, profile_json, dedupe_key, created_turn, updated_turn, created_at, updated_at)
    VALUES (?, ?, 'world', ?, ?, ?, ?, 0, 0, ?, ?)`);
  database.client.transaction(() => {
    for (const manifest of listWorldCharacters(database, session.worldRevisionId!)) {
      const profile = buildWorldSessionProfile(sessionId, manifest);
      const updated = update.run(
        profile.tier,
        profile.profileLevel,
        JSON.stringify(profile),
        profile.dedupeKey,
        now,
        sessionId,
        profile.characterId,
      );
      if (updated.changes === 0)
        insert.run(
          sessionId,
          profile.characterId,
          profile.tier,
          profile.profileLevel,
          JSON.stringify(profile),
          profile.dedupeKey,
          now,
          now,
        );
    }
  })();
}

export function getSessionCharacterProfile(
  database: AppDatabase,
  sessionId: string,
  characterId: string,
): SessionCharacterProfile {
  const row = database.client
    .prepare(
      'SELECT profile_json AS profileJson FROM session_character_profiles WHERE session_id = ? AND character_id = ?',
    )
    .get(sessionId, characterId) as { profileJson: string } | undefined;
  if (!row) throw new MvpRepositoryError('dossier_not_found', '角色资料不存在。');
  return SessionCharacterProfileSchema.parse(JSON.parse(row.profileJson));
}

export function listSessionCharacterProfiles(
  database: AppDatabase,
  sessionId: string,
): SessionCharacterProfile[] {
  getSessionRow(database, sessionId);
  return (
    database.client
      .prepare(
        'SELECT profile_json AS profileJson FROM session_character_profiles WHERE session_id = ? ORDER BY character_id',
      )
      .all(sessionId) as Array<{ profileJson: string }>
  ).map((row) => SessionCharacterProfileSchema.parse(JSON.parse(row.profileJson)));
}

export function saveGeneratedCharacterProfile(
  database: AppDatabase,
  profileInput: SessionCharacterProfile,
): SessionCharacterProfile {
  const profile = SessionCharacterProfileSchema.parse(profileInput);
  if (profile.source !== 'generated') throw new Error('动态人物必须标记为 generated。');
  const existingNames = listSessionCharacterProfiles(database, profile.sessionId)
    .flatMap((entry) => [entry.displayName, ...entry.aliases])
    .map((name) => name.toLocaleLowerCase('zh-CN'));
  if (
    [profile.displayName, ...profile.aliases].some((name) =>
      existingNames.includes(name.toLocaleLowerCase('zh-CN')),
    )
  )
    throw new Error('人物姓名或别名与现有角色冲突。');
  const now = new Date().toISOString();
  database.client
    .prepare(
      `INSERT INTO session_character_profiles
    (session_id, character_id, source, tier, profile_level, profile_json, dedupe_key, created_turn, updated_turn, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      profile.sessionId,
      profile.characterId,
      profile.source,
      profile.tier,
      profile.profileLevel,
      JSON.stringify(profile),
      profile.dedupeKey,
      profile.createdTurn,
      profile.updatedTurn,
      now,
      now,
    );
  const generation =
    (
      database.client
        .prepare('SELECT timeline_generation AS generation FROM game_sessions WHERE id = ?')
        .get(profile.sessionId) as { generation: number } | undefined
    )?.generation ?? 0;
  database.client
    .prepare(
      `INSERT INTO npc_simulation_jobs (id, session_id, kind, turn_sequence, timeline_generation, payload_json, status, attempts, created_at, updated_at)
    VALUES (?, ?, 'profile_materialization', ?, ?, ?, 'pending', 0, ?, ?)`,
    )
    .run(
      randomUUID(),
      profile.sessionId,
      profile.createdTurn,
      generation,
      JSON.stringify({ characterId: profile.characterId }),
      now,
      now,
    );
  return profile;
}

export function listCharacterRelationships(
  database: AppDatabase,
  sessionId: string,
  author = false,
): CharacterRelationship[] {
  const protagonistId = getGameState(database, sessionId)?.player.id;
  const rows = database.client
    .prepare(
      'SELECT * FROM character_relationships WHERE session_id = ? AND ended_turn IS NULL ORDER BY last_changed_turn DESC',
    )
    .all(sessionId) as Array<Record<string, unknown>>;
  return rows
    .map(parseRelationship)
    .filter(
      (relation) =>
        author ||
        relation.visibility === 'public' ||
        relation.visibility === 'protagonist' ||
        (protagonistId !== undefined && relation.knownBy.includes(protagonistId)),
    );
}

export function upsertCharacterRelationship(
  database: AppDatabase,
  relationshipInput: CharacterRelationship,
): CharacterRelationship {
  const relationship = CharacterRelationshipSchema.parse(relationshipInput);
  getSessionCharacterProfile(database, relationship.sessionId, relationship.sourceCharacterId);
  getSessionCharacterProfile(database, relationship.sessionId, relationship.targetCharacterId);
  database.client
    .prepare(
      `INSERT INTO character_relationships
    (id, session_id, source_character_id, target_character_id, kind, bidirectional, public_label, closeness, trust, tension, influence, responsibility,
     facts_json, visibility, known_by_json, evidence_ids_json, started_turn, ended_turn, last_changed_turn, last_event_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(session_id, source_character_id, target_character_id, kind) DO UPDATE SET
      public_label=excluded.public_label, closeness=excluded.closeness, trust=excluded.trust, tension=excluded.tension,
      influence=excluded.influence, responsibility=excluded.responsibility, facts_json=excluded.facts_json,
      visibility=excluded.visibility, known_by_json=excluded.known_by_json, evidence_ids_json=excluded.evidence_ids_json,
      ended_turn=excluded.ended_turn, last_changed_turn=excluded.last_changed_turn, last_event_id=excluded.last_event_id`,
    )
    .run(
      relationship.id,
      relationship.sessionId,
      relationship.sourceCharacterId,
      relationship.targetCharacterId,
      relationship.kind,
      relationship.bidirectional ? 1 : 0,
      relationship.publicLabel,
      relationship.closeness,
      relationship.trust,
      relationship.tension,
      relationship.influence,
      relationship.responsibility,
      JSON.stringify(relationship.facts),
      relationship.visibility,
      JSON.stringify(relationship.knownBy),
      JSON.stringify(relationship.evidenceIds),
      relationship.startedTurn,
      relationship.endedTurn,
      relationship.lastChangedTurn,
      relationship.lastEventId,
    );
  return relationship;
}

export function saveCharacterEvent(
  database: AppDatabase,
  eventInput: CharacterEvent,
): CharacterEvent {
  const event = CharacterEventSchema.parse(eventInput);
  for (const id of event.participantIds) getSessionCharacterProfile(database, event.sessionId, id);
  database.client
    .prepare(
      `INSERT INTO character_events
    (id, session_id, turn_sequence, participant_ids_json, location_id, world_time, kind, summary, relationship_ids_json, quest_ids_json, plot_ids_json,
     fact_ids_json, visibility, known_by_json, evidence_ids_json, dedupe_key, source_turn_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      event.id,
      event.sessionId,
      event.turnSequence,
      JSON.stringify(event.participantIds),
      event.locationId,
      event.worldTime,
      event.kind,
      event.summary,
      JSON.stringify(event.relationshipIds),
      JSON.stringify(event.questIds),
      JSON.stringify(event.plotIds),
      JSON.stringify(event.factIds),
      event.visibility,
      JSON.stringify(event.knownBy),
      JSON.stringify(event.evidenceIds),
      event.dedupeKey,
      event.sourceTurnId,
      new Date().toISOString(),
    );
  return event;
}

export function listCharacterEvents(
  database: AppDatabase,
  sessionId: string,
  characterId?: string,
  author = false,
): CharacterEvent[] {
  const protagonistId = getGameState(database, sessionId)?.player.id;
  const rows = database.client
    .prepare('SELECT * FROM character_events WHERE session_id = ? ORDER BY turn_sequence DESC')
    .all(sessionId) as Array<Record<string, unknown>>;
  return rows
    .map(parseEvent)
    .filter(
      (event) =>
        (!characterId || event.participantIds.includes(characterId)) &&
        (author ||
          event.visibility === 'public' ||
          event.visibility === 'protagonist' ||
          (protagonistId !== undefined && event.knownBy.includes(protagonistId))),
    );
}

export function getCharacterNetwork(database: AppDatabase, sessionId: string, author = false) {
  const relations = listCharacterRelationships(database, sessionId, author);
  const visibleIds = new Set(
    relations.flatMap((relation) => [relation.sourceCharacterId, relation.targetCharacterId]),
  );
  const encountered = new Set(
    (
      database.client
        .prepare(
          'SELECT character_id AS characterId FROM session_characters WHERE session_id = ? AND encountered_at_turn IS NOT NULL',
        )
        .all(sessionId) as Array<{ characterId: string }>
    ).map((row) => row.characterId),
  );
  const characters = listSessionCharacterProfiles(database, sessionId)
    .filter(
      (profile) =>
        author || encountered.has(profile.characterId) || visibleIds.has(profile.characterId),
    )
    .map((profile) => ({
      characterId: profile.characterId,
      displayName: profile.displayName,
      tier: profile.tier,
      source: profile.source,
    }));
  return CharacterNetworkResponseSchema.parse({ characters, relationships: relations });
}

export function newGeneratedCharacterId(displayName: string): string {
  const slug =
    displayName
      .normalize('NFKD')
      .replace(/[^a-zA-Z0-9]+/gu, '-')
      .replace(/^-|-$/gu, '')
      .toLowerCase() || 'character';
  return `generated-${slug}-${randomUUID().slice(0, 8)}`;
}

function buildWorldSessionProfile(
  sessionId: string,
  manifest: WorldCharacterManifest,
): SessionCharacterProfile {
  return SessionCharacterProfileSchema.parse({
    ...manifest,
    sessionId,
    source: 'world',
    appearance: '',
    voice: '',
    habits: '',
    personality: '',
    abilities: [],
    flaws: [],
    motivations: [],
    privateBackground: '',
    plotFunction: manifest.publicSummary,
    recurrence: '',
    writingBoundaries: [],
    knownBy: [],
    createdTurn: 0,
    updatedTurn: 0,
    dedupeKey: `world:${manifest.characterId}`,
  });
}

function parseRelationship(row: Record<string, unknown>): CharacterRelationship {
  return CharacterRelationshipSchema.parse({
    id: String(row.id),
    sessionId: String(row.session_id),
    sourceCharacterId: String(row.source_character_id),
    targetCharacterId: String(row.target_character_id),
    kind: String(row.kind),
    bidirectional: Boolean(row.bidirectional),
    publicLabel: String(row.public_label),
    closeness: Number(row.closeness),
    trust: Number(row.trust),
    tension: Number(row.tension),
    influence: Number(row.influence),
    responsibility: Number(row.responsibility),
    facts: parseUnknownJson(row.facts_json),
    visibility: String(row.visibility),
    knownBy: parseUnknownJson(row.known_by_json),
    evidenceIds: parseUnknownJson(row.evidence_ids_json),
    startedTurn: Number(row.started_turn),
    endedTurn: row.ended_turn === null ? null : Number(row.ended_turn),
    lastChangedTurn: Number(row.last_changed_turn),
    lastEventId: nullableText(row.last_event_id),
  });
}
function parseEvent(row: Record<string, unknown>): CharacterEvent {
  return CharacterEventSchema.parse({
    id: String(row.id),
    sessionId: String(row.session_id),
    turnSequence: Number(row.turn_sequence),
    participantIds: parseUnknownJson(row.participant_ids_json),
    locationId: nullableText(row.location_id),
    worldTime: String(row.world_time),
    kind: String(row.kind),
    summary: String(row.summary),
    relationshipIds: parseUnknownJson(row.relationship_ids_json),
    questIds: parseUnknownJson(row.quest_ids_json),
    plotIds: parseUnknownJson(row.plot_ids_json),
    factIds: parseUnknownJson(row.fact_ids_json),
    visibility: String(row.visibility),
    knownBy: parseUnknownJson(row.known_by_json),
    evidenceIds: parseUnknownJson(row.evidence_ids_json),
    dedupeKey: String(row.dedupe_key),
    sourceTurnId: nullableText(row.source_turn_id),
  });
}

function parseUnknownJson(value: unknown): unknown {
  if (typeof value !== 'string') throw new Error('NPC数据库JSON字段不是文本。');
  return JSON.parse(value) as unknown;
}

function nullableText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new Error('NPC数据库文本字段格式无效。');
  return value;
}
