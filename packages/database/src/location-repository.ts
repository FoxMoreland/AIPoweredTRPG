import { createHash, randomUUID } from 'node:crypto';

import {
  GameStateSchema,
  LocationConnectionSchema,
  LocationProfileSchema,
  LocationReconciliationCandidateSchema,
  PlayerMapResponseSchema,
  type CampaignLocation,
  type CampaignManifest,
  type LocationConnection,
  type LocationProfile,
  type LocationReconciliationCandidate,
  type PlayerMapResponse,
} from '@aipowered-trpg/domain';

import type { AppDatabase } from './client.js';
import { refreshSessionCheckpoint } from './timeline-repository.js';

interface DynamicLocationRow {
  id: string;
  source: 'world' | 'generated';
  name: string;
  aliasesJson: string;
  scale: LocationProfile['scale'];
  type: string;
  parentLocationId: string | null;
  areaId: string;
  isGate: number;
  ownerCharacterIdsJson: string;
  description: string;
  internalNotes: string;
  facilitiesJson: string;
  accessSummary: string;
  defaultParticipantIdsJson: string;
  requiredLoreIdsJson: string;
  telexTerminal: number;
  visibility: LocationProfile['visibility'];
  knownByJson: string;
  createdTurn: number | null;
}

interface ConnectionRow {
  id: string;
  fromLocationId: string;
  toLocationId: string;
  bidirectional: number;
  travelTurns: number;
  known: number;
  blockedReason: string | null;
  conditionsJson: string;
  source: 'world' | 'generated';
}

interface LocationKnowledgeRow {
  summary: string;
  locationId: string | null;
  fromLocationId: string | null;
  toLocationId: string | null;
  locationPathJson: string;
  knownByJson: string;
  visibility: 'public' | 'scene' | 'protagonist';
}

export function worldLocationProfile(location: CampaignLocation): LocationProfile {
  return LocationProfileSchema.parse({
    id: location.id,
    source: 'world',
    name: location.name,
    aliases: location.aliases,
    scale: location.scale,
    type: location.type,
    parentLocationId: location.parentLocationId,
    areaId: location.areaId,
    isGate: location.isGate,
    ownerCharacterIds: location.ownerCharacterIds,
    description: location.description,
    facilities: location.facilities,
    internalNotes: '',
    accessSummary: '',
    defaultParticipantIds: location.defaultParticipantIds,
    requiredLoreIds: location.requiredLoreIds,
    telexTerminal: location.telexTerminal,
    visibility: 'protagonist',
    knownBy: [],
    createdTurn: null,
  });
}

export function listSessionLocationProfiles(
  database: AppDatabase,
  sessionId: string,
  campaign: CampaignManifest,
): LocationProfile[] {
  const world = campaign.locations.map(worldLocationProfile);
  const rows = database.client
    .prepare(
      `SELECT id, source, name, aliases_json AS aliasesJson, scale, type,
              parent_location_id AS parentLocationId, description,
              area_id AS areaId, is_gate AS isGate,
              owner_character_ids_json AS ownerCharacterIdsJson,
              internal_notes AS internalNotes, facilities_json AS facilitiesJson,
              access_summary AS accessSummary,
              default_participant_ids_json AS defaultParticipantIdsJson,
              required_lore_ids_json AS requiredLoreIdsJson,
              telex_terminal AS telexTerminal, visibility,
              known_by_json AS knownByJson, created_turn AS createdTurn
       FROM session_location_profiles WHERE session_id = ?`,
    )
    .all(sessionId) as DynamicLocationRow[];
  const dynamic = rows.map((row) =>
    LocationProfileSchema.parse({
      ...row,
      aliases: parseStrings(row.aliasesJson),
      facilities: parseStrings(row.facilitiesJson),
      defaultParticipantIds: parseStrings(row.defaultParticipantIdsJson),
      requiredLoreIds: parseStrings(row.requiredLoreIdsJson),
      knownBy: parseStrings(row.knownByJson),
      ownerCharacterIds: parseStrings(row.ownerCharacterIdsJson),
      telexTerminal: Boolean(row.telexTerminal),
      isGate: Boolean(row.isGate),
    }),
  );
  const byId = new Map([...world, ...dynamic].map((location) => [location.id, location]));
  const resolvedArea = new Map<string, string>();
  const resolveArea = (location: LocationProfile, trail = new Set<string>()): string => {
    const cached = resolvedArea.get(location.id);
    if (cached) return cached;
    if (location.areaId !== 'legacy') {
      resolvedArea.set(location.id, location.areaId);
      return location.areaId;
    }
    if (trail.has(location.id) || !location.parentLocationId) return 'legacy';
    const parent = byId.get(location.parentLocationId);
    const area = parent ? resolveArea(parent, new Set([...trail, location.id])) : 'legacy';
    resolvedArea.set(location.id, area);
    return area;
  };
  const normalizedDynamic = dynamic.map((location) => ({
    ...location,
    areaId: resolveArea(location),
    isGate: false,
    ownerCharacterIds: [],
  }));
  return [
    ...world.filter((entry) => !dynamic.some((item) => item.id === entry.id)),
    ...normalizedDynamic,
  ];
}

export function listSessionLocationConnections(
  database: AppDatabase,
  sessionId: string,
  campaign: CampaignManifest,
): LocationConnection[] {
  const world: LocationConnection[] = campaign.locations.flatMap((location) =>
    location.connections.map((connection) =>
      LocationConnectionSchema.parse({
        id: `world:${location.id}:${connection.toLocationId}`,
        fromLocationId: location.id,
        toLocationId: connection.toLocationId,
        bidirectional: false,
        travelTurns: connection.travelTurns,
        known: true,
        blockedReason: connection.blockedReason ?? null,
        conditions: connection.conditions,
        source: 'world',
      }),
    ),
  );
  const rows = database.client
    .prepare(
      `SELECT id, from_location_id AS fromLocationId, to_location_id AS toLocationId,
              bidirectional, travel_turns AS travelTurns, known, blocked_reason AS blockedReason,
              conditions_json AS conditionsJson, source
       FROM session_location_connections WHERE session_id = ?`,
    )
    .all(sessionId) as ConnectionRow[];
  const dynamic = rows.map((row) =>
    LocationConnectionSchema.parse({
      ...row,
      bidirectional: Boolean(row.bidirectional),
      known: Boolean(row.known),
      conditions: JSON.parse(row.conditionsJson) as unknown[],
    }),
  );
  const byPair = new Map(
    world.map((connection) => [
      `${connection.fromLocationId}\u0000${connection.toLocationId}`,
      connection,
    ]),
  );
  for (const connection of dynamic)
    byPair.set(`${connection.fromLocationId}\u0000${connection.toLocationId}`, connection);
  return [...byPair.values()];
}

export function getCampaignWithSessionLocations(
  database: AppDatabase,
  sessionId: string,
  campaign: CampaignManifest,
): CampaignManifest {
  const profiles = listSessionLocationProfiles(database, sessionId, campaign);
  const connections = listSessionLocationConnections(database, sessionId, campaign);
  return {
    ...campaign,
    locations: profiles.map((profile) => ({
      id: profile.id,
      name: profile.name,
      aliases: profile.aliases,
      scale: profile.scale,
      type: profile.type,
      parentLocationId: profile.parentLocationId,
      areaId: profile.areaId,
      isGate: profile.isGate,
      ownerCharacterIds: profile.ownerCharacterIds,
      description: profile.description,
      facilities: profile.facilities,
      initiallyKnown: false,
      connections: connections
        .filter((connection) => connection.fromLocationId === profile.id)
        .map((connection) => ({
          toLocationId: connection.toLocationId,
          travelTurns: connection.travelTurns,
          conditions:
            connection.conditions as CampaignLocation['connections'][number]['conditions'],
          ...(connection.blockedReason ? { blockedReason: connection.blockedReason } : {}),
        })),
      defaultParticipantIds: profile.defaultParticipantIds,
      requiredLoreIds: profile.requiredLoreIds,
      telexTerminal: profile.telexTerminal,
    })),
  };
}

export function persistGeneratedLocation(
  database: AppDatabase,
  sessionId: string,
  profile: LocationProfile,
  connections: LocationConnection[],
): void {
  const now = new Date().toISOString();
  database.client
    .prepare(
      `INSERT INTO session_location_profiles
       (id, session_id, source, name, aliases_json, scale, type, parent_location_id,
        area_id, is_gate, owner_character_ids_json,
        description, internal_notes, facilities_json, access_summary,
        default_participant_ids_json, required_lore_ids_json, telex_terminal,
        visibility, known_by_json, created_turn, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET aliases_json = excluded.aliases_json,
         description = excluded.description, facilities_json = excluded.facilities_json,
         updated_at = excluded.updated_at`,
    )
    .run(
      profile.id,
      sessionId,
      profile.source,
      profile.name,
      JSON.stringify(profile.aliases),
      profile.scale,
      profile.type,
      profile.parentLocationId,
      profile.areaId,
      profile.isGate ? 1 : 0,
      JSON.stringify(profile.ownerCharacterIds),
      profile.description,
      profile.internalNotes,
      JSON.stringify(profile.facilities),
      profile.accessSummary,
      JSON.stringify(profile.defaultParticipantIds),
      JSON.stringify(profile.requiredLoreIds),
      profile.telexTerminal ? 1 : 0,
      profile.visibility,
      JSON.stringify(profile.knownBy),
      profile.createdTurn,
      now,
      now,
    );
  database.client
    .prepare(
      `INSERT INTO session_location_profiles_fts(location_id, session_id, name, aliases, description)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(profile.id, sessionId, profile.name, profile.aliases.join(' '), profile.description);
  for (const connection of connections) persistLocationConnection(database, sessionId, connection);
}

export function persistLocationConnection(
  database: AppDatabase,
  sessionId: string,
  connection: LocationConnection,
): void {
  const now = new Date().toISOString();
  const insert = database.client.prepare(
    `INSERT INTO session_location_connections
     (id, session_id, from_location_id, to_location_id, bidirectional, travel_turns,
      known, blocked_reason, conditions_json, source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(session_id, from_location_id, to_location_id) DO UPDATE SET
       travel_turns = excluded.travel_turns, known = excluded.known,
       blocked_reason = excluded.blocked_reason, updated_at = excluded.updated_at`,
  );
  insert.run(
    connection.id,
    sessionId,
    connection.fromLocationId,
    connection.toLocationId,
    connection.bidirectional ? 1 : 0,
    connection.travelTurns,
    connection.known ? 1 : 0,
    connection.blockedReason,
    JSON.stringify(connection.conditions),
    connection.source,
    now,
    now,
  );
  if (connection.bidirectional) {
    insert.run(
      `${connection.id}:reverse`,
      sessionId,
      connection.toLocationId,
      connection.fromLocationId,
      1,
      connection.travelTurns,
      connection.known ? 1 : 0,
      connection.blockedReason,
      JSON.stringify(connection.conditions),
      connection.source,
      now,
      now,
    );
  }
}

export function recordLocationVisit(
  database: AppDatabase,
  input: {
    sessionId: string;
    turnId: string | null;
    turnSequence: number;
    fromLocationId: string | null;
    toLocationId: string;
    path: string[];
    discovered: boolean;
  },
): string {
  const id = randomUUID();
  database.client
    .prepare(
      `INSERT INTO location_visit_events
       (id, session_id, turn_id, turn_sequence, from_location_id, to_location_id,
        path_json, discovered, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.sessionId,
      input.turnId,
      input.turnSequence,
      input.fromLocationId,
      input.toLocationId,
      JSON.stringify(input.path),
      input.discovered ? 1 : 0,
      new Date().toISOString(),
    );
  return id;
}

export function getPlayerMap(
  database: AppDatabase,
  sessionId: string,
  campaign: CampaignManifest,
): PlayerMapResponse {
  const session = database.client
    .prepare('SELECT state_json AS stateJson, revision FROM session_states WHERE session_id = ?')
    .get(sessionId) as { stateJson: string; revision: number } | undefined;
  if (!session) throw new Error('session_not_found');
  const state = GameStateSchema.parse(JSON.parse(session.stateJson) as unknown);
  const known = new Set(state.knownLocationIds);
  if (state.locationId) known.add(state.locationId);
  const profiles = listSessionLocationProfiles(database, sessionId, campaign).filter((profile) =>
    known.has(profile.id),
  );
  const visits = database.client
    .prepare(
      `SELECT to_location_id AS locationId, MIN(turn_sequence) AS firstTurn,
              MAX(turn_sequence) AS lastTurn FROM location_visit_events
       WHERE session_id = ? GROUP BY to_location_id`,
    )
    .all(sessionId) as Array<{ locationId: string; firstTurn: number; lastTurn: number }>;
  const visitsById = new Map(visits.map((visit) => [visit.locationId, visit]));
  const knowledgeRows = database.client
    .prepare(
      `SELECT summary, location_id AS locationId, from_location_id AS fromLocationId,
              to_location_id AS toLocationId, location_path_json AS locationPathJson,
              known_by_json AS knownByJson, visibility
       FROM turn_knowledge_events WHERE session_id = ? ORDER BY turn_sequence DESC`,
    )
    .all(sessionId) as LocationKnowledgeRow[];
  const visibleConnections = listSessionLocationConnections(database, sessionId, campaign).filter(
    (connection) =>
      connection.known &&
      known.has(connection.fromLocationId) &&
      known.has(connection.toLocationId),
  );
  const pairedDirections = new Set(
    visibleConnections.map(
      (connection) => `${connection.fromLocationId}\u0000${connection.toLocationId}`,
    ),
  );
  const edgesByKey = new Map<
    string,
    ReturnType<typeof PlayerMapResponseSchema.parse>['edges'][number]
  >();
  for (const connection of visibleConnections) {
    const reverseExists = pairedDirections.has(
      `${connection.toLocationId}\u0000${connection.fromLocationId}`,
    );
    const pairIds = [connection.fromLocationId, connection.toLocationId].sort();
    const pairKey = reverseExists
      ? pairIds.join('\u0000')
      : `${connection.fromLocationId}\u0000${connection.toLocationId}`;
    if (edgesByKey.has(pairKey)) continue;
    edgesByKey.set(pairKey, {
      id: reverseExists ? `pair:${pairIds.join(':')}` : connection.id,
      fromLocationId: connection.fromLocationId,
      toLocationId: connection.toLocationId,
      bidirectional: connection.bidirectional || reverseExists,
      travelTurns: connection.travelTurns,
      accessible: !connection.blockedReason,
      blockedReason: connection.blockedReason,
    });
  }
  const edges = [...edgesByKey.values()];
  return PlayerMapResponseSchema.parse({
    sessionId,
    revision: session.revision,
    currentLocationId: state.locationId,
    nodes: profiles.map((profile) => {
      const visit = visitsById.get(profile.id);
      return {
        id: profile.id,
        source: profile.source,
        name: profile.name,
        aliases: profile.aliases,
        areaId: profile.areaId,
        isGate: profile.isGate,
        scale: profile.scale,
        type: profile.type,
        parentLocationId: profile.parentLocationId,
        description: profile.description,
        facilities: profile.facilities,
        telexTerminal: profile.telexTerminal,
        current: profile.id === state.locationId,
        visited: Boolean(visit) || profile.id === state.locationId,
        firstDiscoveredTurn: visit?.firstTurn ?? (known.has(profile.id) ? 0 : null),
        lastVisitedTurn:
          visit?.lastTurn ?? (profile.id === state.locationId ? state.worldTime.turn : null),
        relatedEvents: knowledgeRows
          .filter((event) => {
            const visible =
              event.visibility === 'public' ||
              event.visibility === 'protagonist' ||
              parseStrings(event.knownByJson).includes(state.player.id);
            if (!visible) return false;
            return [
              event.locationId,
              event.fromLocationId,
              event.toLocationId,
              ...parseStrings(event.locationPathJson),
            ].includes(profile.id);
          })
          .slice(0, 5)
          .map((event) => event.summary),
      };
    }),
    edges,
  });
}

export function scanLocationReconciliationCandidates(
  database: AppDatabase,
  sessionId: string,
  campaign: CampaignManifest,
): LocationReconciliationCandidate[] {
  const row = database.client
    .prepare('SELECT state_json AS stateJson FROM session_states WHERE session_id = ?')
    .get(sessionId) as { stateJson: string } | undefined;
  if (!row) return [];
  const state = GameStateSchema.parse(JSON.parse(row.stateJson) as unknown);
  if (!state.locationId) return [];
  const known = new Set(state.knownLocationIds);
  const turns = database.client
    .prepare(
      `SELECT id, sequence, narration FROM turns WHERE session_id = ?
       ORDER BY sequence DESC LIMIT 3`,
    )
    .all(sessionId) as Array<{ id: string; sequence: number; narration: string }>;
  const results: LocationReconciliationCandidate[] = [];
  for (const turn of turns) {
    for (const location of listSessionLocationProfiles(database, sessionId, campaign)) {
      if (location.id === state.locationId || !known.has(location.id)) continue;
      const names = [location.name, ...location.aliases];
      const matched = names.find((name) => turn.narration.slice(-1200).includes(name));
      if (!matched) continue;
      const index = turn.narration.lastIndexOf(matched);
      const supportingText = turn.narration.slice(
        Math.max(0, index - 120),
        index + matched.length + 160,
      );
      results.push(
        LocationReconciliationCandidateSchema.parse({
          turnId: turn.id,
          turnSequence: turn.sequence,
          currentLocationId: state.locationId,
          candidateLocationId: location.id,
          candidateLocationName: location.name,
          supportingText,
          confidence: /(?:到达|来到|进入|回到|抵达)/u.test(supportingText) ? 0.9 : 0.55,
        }),
      );
    }
  }
  return results.sort((a, b) => b.turnSequence - a.turnSequence || b.confidence - a.confidence);
}

export function confirmLocationReconciliation(
  database: AppDatabase,
  sessionId: string,
  campaign: CampaignManifest,
  candidate: LocationReconciliationCandidate,
): void {
  const profiles = listSessionLocationProfiles(database, sessionId, campaign);
  const destination = profiles.find((profile) => profile.id === candidate.candidateLocationId);
  if (!destination) throw new Error('location_not_found');
  database.client.transaction(() => {
    const row = database.client
      .prepare('SELECT state_json AS stateJson, revision FROM session_states WHERE session_id = ?')
      .get(sessionId) as { stateJson: string; revision: number };
    const state = GameStateSchema.parse(JSON.parse(row.stateJson) as unknown);
    const previous = state.locationId;
    state.locationId = destination.id;
    state.player.locationId = destination.id;
    state.activeSceneCharacterIds = [
      ...new Set([state.player.id, ...destination.defaultParticipantIds]),
    ];
    state.knownLocationIds = [...new Set([...state.knownLocationIds, destination.id])];
    for (const entity of Object.values(state.entities)) {
      if (state.activeSceneCharacterIds.includes(entity.id)) entity.locationId = destination.id;
    }
    const now = new Date().toISOString();
    database.client
      .prepare(
        'UPDATE session_states SET state_json = ?, revision = revision + 1, updated_at = ? WHERE session_id = ?',
      )
      .run(JSON.stringify(state), now, sessionId);
    database.client
      .prepare(
        `INSERT INTO location_reconciliation_audits
         (id, session_id, previous_location_id, next_location_id, source_turn_id,
          evidence_hash, confirmed_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        sessionId,
        previous,
        destination.id,
        candidate.turnId,
        createHash('sha256').update(candidate.supportingText).digest('hex'),
        now,
      );
    refreshSessionCheckpoint(database, sessionId);
  })();
}

function parseStrings(value: string): string[] {
  const parsed = JSON.parse(value) as unknown;
  return Array.isArray(parsed)
    ? parsed.filter((item): item is string => typeof item === 'string')
    : [];
}
