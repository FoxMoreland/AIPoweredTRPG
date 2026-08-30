import { randomUUID } from 'node:crypto';

import {
  CharacterDossierManifestSchema,
  NotificationListResponseSchema,
  PlayerCharacterDossierSchema,
  PlayerCharacterListResponseSchema,
  PlayerNotificationSchema,
  StoryHistoryResponseSchema,
  StoryCorrespondenceEventSchema,
  TelexDispatchJobSchema,
  TelexContactListResponseSchema,
  TelexMessageListResponseSchema,
  TelexMessageSchema,
  TurnKnowledgeEventSchema,
  type CharacterDossierManifest,
  type GameStateV4,
  type PlayerNotification,
  type StoryHistoryEntry,
  type StoryCorrespondenceEvent,
  type TelexDispatchJob,
  type TurnKnowledgeEvent,
  type TurnKnowledgeEventProposal,
  type SessionCharacterProfile,
} from '@aipowered-trpg/domain';

import type { AppDatabase } from './client.js';
import { getCampaignForSession, getSessionRow, MvpRepositoryError } from './mvp-repository.js';
import { getGameState } from './repository.js';
import {
  getSessionCharacterProfile,
  initializeSessionCharacterProfiles,
  listCharacterEvents,
  listCharacterRelationships,
  listSessionCharacterProfiles,
} from './npc-repository.js';
import { branchAvailability, refreshSessionCheckpoint } from './timeline-repository.js';

const METRIC_KEYS = [
  'affection',
  'privateTrust',
  'politicalCompatibility',
  'boundaryRespect',
  'sharedResponsibility',
] as const;

export function queueStoryArchiveWrite(
  database: AppDatabase,
  sessionId: string,
  turnId: string | null,
  sequence: number,
): void {
  const now = new Date().toISOString();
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

export function upgradeCompatibleSessions(database: AppDatabase, nextRevisionId: string): string[] {
  // Template starts from a clean schema. Future worlds declare their own upgrade path.
  void database;
  void nextRevisionId;
  return [];
}

export function listPendingStoryArchiveSessions(database: AppDatabase): string[] {
  return (
    database.client
      .prepare(
        "SELECT DISTINCT session_id AS sessionId FROM story_archive_jobs WHERE status != 'completed'",
      )
      .all() as Array<{ sessionId: string }>
  ).map((row) => row.sessionId);
}

export function markStoryArchiveSessionMaterialized(
  database: AppDatabase,
  sessionId: string,
): void {
  database.client
    .prepare(
      `UPDATE story_archive_jobs SET status = 'completed', attempts = attempts + 1,
       last_error = NULL, updated_at = ? WHERE session_id = ?`,
    )
    .run(new Date().toISOString(), sessionId);
}

export function markStoryArchiveSessionFailed(
  database: AppDatabase,
  sessionId: string,
  detail: string,
): void {
  database.client
    .prepare(
      `UPDATE story_archive_jobs SET status = 'failed', attempts = attempts + 1,
       last_error = ?, updated_at = ? WHERE session_id = ?`,
    )
    .run(detail.slice(0, 1000), new Date().toISOString(), sessionId);
}

export function listStoryHistory(
  database: AppDatabase,
  sessionId: string,
  options: { cursor?: string; limit?: number; search?: string } = {},
) {
  const row = getSessionRow(database, sessionId);
  const campaign = getCampaignForSession(database, sessionId);
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);
  const all: StoryHistoryEntry[] = [
    {
      turnId: null,
      sequence: 0,
      title: `序章 · ${campaign.title}`,
      playerText: '',
      inputMode: null,
      freedom: null,
      detail: null,
      narration: campaign.summary,
      accepted: true,
      rejectionReason: null,
      channel: 'adventure',
      targetEntityId: null,
      fromLocationId: null,
      toLocationId: campaign.scenes[0]?.locationId ?? null,
      locationPath: campaign.scenes[0]?.locationId ? [campaign.scenes[0].locationId] : [],
      correspondenceEvents: [],
      createdAt: row.createdAt,
      updatedAt: row.createdAt,
      branchAvailability: branchAvailability(database, sessionId, 0),
    },
    ...(
      database.client
        .prepare(
          `SELECT id, sequence, player_action_json AS playerActionJson,
                resolution_json AS resolutionJson, narration, channel,
                target_entity_id AS targetEntityId, created_at AS createdAt,
                COALESCE(regenerated_at, created_at) AS updatedAt
         FROM turns WHERE session_id = ? ORDER BY sequence ASC`,
        )
        .all(sessionId) as Array<Record<string, unknown>>
    ).map((turn) => {
      const action = JSON.parse(String(turn.playerActionJson)) as Record<string, unknown>;
      const resolution = JSON.parse(String(turn.resolutionJson)) as Record<string, unknown>;
      const correspondenceEvents = listStoryCorrespondenceEvents(
        database,
        sessionId,
        String(turn.id),
      );
      return {
        turnId: String(turn.id),
        sequence: Number(turn.sequence),
        title: `第 ${String(turn.sequence)} 回合`,
        playerText: typeof action.text === 'string' ? action.text : '',
        inputMode: action.inputMode === 'story' ? 'story' : 'action',
        freedom: Number(action.freedom ?? 50),
        detail: Number(action.detail ?? 65),
        narration: String(turn.narration),
        accepted: resolution.accepted === true,
        rejectionReason:
          typeof resolution.rejectionReason === 'string' ? resolution.rejectionReason : null,
        channel: turn.channel === 'telex' ? 'telex' : 'adventure',
        targetEntityId: typeof turn.targetEntityId === 'string' ? turn.targetEntityId : null,
        fromLocationId:
          typeof resolution.fromLocationId === 'string' ? resolution.fromLocationId : null,
        toLocationId: typeof resolution.toLocationId === 'string' ? resolution.toLocationId : null,
        locationPath: Array.isArray(resolution.approvedLocationPath)
          ? resolution.approvedLocationPath.filter(
              (item): item is string => typeof item === 'string',
            )
          : [],
        correspondenceEvents,
        createdAt: String(turn.createdAt),
        updatedAt: String(turn.updatedAt),
        branchAvailability: branchAvailability(database, sessionId, Number(turn.sequence)),
      } satisfies StoryHistoryEntry;
    }),
  ];
  const normalized = options.search?.trim().toLocaleLowerCase('zh-CN');
  const filtered = normalized
    ? all.filter((entry) =>
        `${entry.playerText}\n${entry.narration}\n${entry.correspondenceEvents
          .map((event) => event.body)
          .join('\n')}`
          .toLocaleLowerCase('zh-CN')
          .includes(normalized),
      )
    : all;
  const offset = options.cursor
    ? Number(Buffer.from(options.cursor, 'base64url').toString('utf8')) || 0
    : 0;
  const items = filtered.slice(offset, offset + limit);
  return StoryHistoryResponseSchema.parse({
    items,
    nextCursor:
      offset + limit < filtered.length
        ? Buffer.from(String(offset + limit)).toString('base64url')
        : null,
  });
}

export function listStoryCorrespondenceEvents(
  database: AppDatabase,
  sessionId: string,
  turnId: string,
): StoryCorrespondenceEvent[] {
  const rows = database.client
    .prepare(
      `SELECT messages.id AS messageId, messages.character_id AS characterId,
              messages.direction, messages.origin, messages.body, messages.phase,
              messages.ordinal, messages.created_at AS createdAt,
              dossiers.manifest_json AS dossierJson
       FROM telex_messages messages
       LEFT JOIN game_sessions sessions ON sessions.id = messages.session_id
       LEFT JOIN character_dossiers dossiers
         ON dossiers.revision_id = sessions.world_revision_id
        AND dossiers.character_id = messages.character_id
       WHERE messages.session_id = ? AND messages.source_turn_id = ?
       ORDER BY messages.ordinal ASC, messages.created_at ASC`,
    )
    .all(sessionId, turnId) as Array<Record<string, unknown>>;
  return rows.map((row) => {
    const dossier =
      typeof row.dossierJson === 'string'
        ? CharacterDossierManifestSchema.parse(parseJson(row.dossierJson))
        : null;
    return StoryCorrespondenceEventSchema.parse({
      messageId: row.messageId,
      characterId: row.characterId,
      characterName: dossier?.displayName ?? String(row.characterId),
      direction: row.direction,
      origin: row.origin,
      body: row.body,
      phase: row.phase,
      ordinal: row.ordinal,
      createdAt: row.createdAt,
    });
  });
}

export function initializeSessionCharacters(database: AppDatabase, sessionId: string): void {
  const row = getSessionRow(database, sessionId);
  if (!row.worldRevisionId) return;
  const now = new Date().toISOString();
  const dossiers = getDossiers(database, row.worldRevisionId);
  const protagonistId = getGameState(database, sessionId)?.player.id;
  initializeSessionCharacterProfiles(database, sessionId);
  const insertProgress = database.client.prepare(
    `INSERT OR IGNORE INTO session_characters
     (session_id, character_id, encountered_at_turn, interaction_count, attitude_band,
      key_impressions_json, updated_at) VALUES (?, ?, ?, 0, ?, '[]', ?)`,
  );
  for (const dossier of dossiers) {
    const initial = dossier.initiallyUnlocked || dossier.characterId === protagonistId;
    insertProgress.run(
      sessionId,
      dossier.characterId,
      initial ? 0 : null,
      initial ? '礼貌' : null,
      now,
    );
    if (initial)
      for (const section of dossier.sections)
        unlockDossierSection(database, sessionId, dossier, section.id, 0, '主角初始档案');
  }
  const profileInsert = database.client.prepare(`INSERT OR IGNORE INTO session_characters
    (session_id, character_id, encountered_at_turn, interaction_count, attitude_band, key_impressions_json, updated_at)
    VALUES (?, ?, NULL, 0, NULL, '[]', ?)`);
  for (const profile of listSessionCharacterProfiles(database, sessionId))
    profileInsert.run(sessionId, profile.characterId, now);
  queueStoryArchiveWrite(database, sessionId, null, 0);
}

export function syncCharacterProgress(
  database: AppDatabase,
  sessionId: string,
  state: GameStateV4,
  targetEntityId: string | null,
): void {
  const protagonistId = state.player.id;
  const campaign = getCampaignForSession(database, sessionId);
  const location = campaign.locations.find((item) => item.id === state.locationId);
  if (!location) return;
  const dossiers = new Map(
    getDossiers(database, state.worldRevisionId).map((dossier) => [dossier.characterId, dossier]),
  );
  const now = new Date().toISOString();
  const presentIds =
    state.activeSceneCharacterIds.length > 0
      ? state.activeSceneCharacterIds
      : location.defaultParticipantIds;
  for (const characterId of presentIds.filter((id) => id !== protagonistId)) {
    const dossier = dossiers.get(characterId);
    let profile: SessionCharacterProfile | null = null;
    try {
      profile = getSessionCharacterProfile(database, sessionId, characterId);
    } catch {
      continue;
    }
    const existing = getProgress(database, sessionId, characterId);
    if (!existing?.encounteredAtTurn && existing?.encounteredAtTurn !== 0) {
      database.client
        .prepare(
          `INSERT INTO session_characters
           (session_id, character_id, encountered_at_turn, interaction_count, attitude_band,
            key_impressions_json, updated_at) VALUES (?, ?, ?, 0, '礼貌', '[]', ?)
           ON CONFLICT(session_id, character_id) DO UPDATE SET
             encountered_at_turn = excluded.encountered_at_turn, attitude_band = '礼貌', updated_at = excluded.updated_at`,
        )
        .run(sessionId, characterId, state.worldTime.turn, now);
      if (dossier)
        unlockDossierSection(
          database,
          sessionId,
          dossier,
          'basic',
          state.worldTime.turn,
          '首次正式相遇',
        );
      createNotification(database, {
        sessionId,
        type: 'dossier_unlocked',
        title: `已解锁 ${profile.displayName} 的角色档案`,
        message: '基础信息现已可以查看。',
        entityId: characterId,
        createdTurn: state.worldTime.turn,
      });
    }
  }
  if (targetEntityId) {
    database.client
      .prepare(
        `UPDATE session_characters SET interaction_count = interaction_count + 1, updated_at = ?
         WHERE session_id = ? AND character_id = ? AND encountered_at_turn IS NOT NULL`,
      )
      .run(now, sessionId, targetEntityId);
  }
  evaluateDossierUnlocks(database, sessionId, state, dossiers);
}

export function addKeyImpression(
  database: AppDatabase,
  sessionId: string,
  characterId: string,
  impression: string,
  turn: number,
): void {
  const progress = getProgress(database, sessionId, characterId);
  if (!progress || !impression.trim()) return;
  const values = parseStringArray(progress.keyImpressionsJson);
  if (values.includes(impression.trim())) return;
  values.push(impression.trim());
  database.client
    .prepare(
      'UPDATE session_characters SET key_impressions_json = ?, updated_at = ? WHERE session_id = ? AND character_id = ?',
    )
    .run(JSON.stringify(values.slice(-8)), new Date().toISOString(), sessionId, characterId);
  createNotification(database, {
    sessionId,
    type: 'attitude_changed',
    title: '角色形成了新的印象',
    message: impression.trim(),
    entityId: characterId,
    createdTurn: turn,
  });
}

export function refreshAttitude(
  database: AppDatabase,
  sessionId: string,
  state: GameStateV4,
  characterId: string,
): void {
  const progress = getProgress(database, sessionId, characterId);
  if (!progress) return;
  const dossier = getDossiers(database, state.worldRevisionId).find(
    (item) => item.characterId === characterId,
  );
  const relation = state.relationships.find((item) => item.targetId === characterId);
  if (!dossier || !relation) return;
  const weights = METRIC_KEYS.map((key) => [key, dossier.attitudeWeights[key] ?? 1] as const);
  const totalWeight = weights.reduce((sum, [, weight]) => sum + Math.max(0, weight), 0) || 5;
  const score = Math.round(
    weights.reduce((sum, [key, weight]) => sum + relation.metrics[key] * Math.max(0, weight), 0) /
      totalWeight,
  );
  const band = relationshipBand(score);
  if (band === progress.attitudeBand) return;
  database.client
    .prepare(
      'UPDATE session_characters SET attitude_band = ?, updated_at = ? WHERE session_id = ? AND character_id = ?',
    )
    .run(band, new Date().toISOString(), sessionId, characterId);
  createNotification(database, {
    sessionId,
    type: 'attitude_changed',
    title: `${dossier.displayName}的态度发生变化`,
    message: `当前态度：${band}`,
    entityId: characterId,
    createdTurn: state.worldTime.turn,
  });
}

export function listPlayerCharacters(database: AppDatabase, sessionId: string) {
  const row = getSessionRow(database, sessionId);
  if (!row.worldRevisionId)
    throw new MvpRepositoryError('world_revision_missing', '存档缺少世界修订。');
  const state = getGameState(database, sessionId);
  const protagonistId = state?.player.id;
  const dossiers = new Map(
    getDossiers(database, row.worldRevisionId).map((dossier) => [dossier.characterId, dossier]),
  );
  const characters = listSessionCharacterProfiles(database, sessionId).flatMap((profile) => {
    const progress = getProgress(database, sessionId, profile.characterId);
    if (!progress || progress.encounteredAtTurn === null) return [];
    const unread = database.client
      .prepare(
        `SELECT COUNT(*) AS count FROM player_notifications WHERE session_id = ? AND entity_id = ?
         AND type IN ('dossier_unlocked','dossier_section_unlocked') AND read_at IS NULL`,
      )
      .get(sessionId, profile.characterId) as { count: number };
    const knownRelationshipCount = listCharacterRelationships(database, sessionId).filter(
      (relation) =>
        relation.sourceCharacterId === profile.characterId ||
        relation.targetCharacterId === profile.characterId,
    ).length;
    return [
      {
        characterId: profile.characterId,
        displayName: profile.displayName,
        roleLabel: profile.occupation,
        newlyUnlockedCount: unread.count,
        source: profile.source,
        tier: profile.tier,
        profileLevel: dossiers.has(profile.characterId) ? 'full' : 'lightweight',
        knownRelationshipCount,
        attitude:
          profile.characterId === protagonistId
            ? null
            : {
                band: relationshipBandName(progress.attitudeBand),
                summary: attitudeSummary(progress.attitudeBand),
                recentImpressions: parseStringArray(progress.keyImpressionsJson).slice(-3),
              },
      },
    ];
  });
  return PlayerCharacterListResponseSchema.parse({ characters });
}

export function getPlayerCharacterDossier(
  database: AppDatabase,
  sessionId: string,
  characterId: string,
) {
  const summary = listPlayerCharacters(database, sessionId).characters.find(
    (item) => item.characterId === characterId,
  );
  if (!summary) throw new MvpRepositoryError('dossier_not_found', '角色档案尚未解锁。');
  const row = getSessionRow(database, sessionId);
  const dossier = getDossiers(database, row.worldRevisionId!).find(
    (item) => item.characterId === characterId,
  );
  const profile = getSessionCharacterProfile(database, sessionId, characterId);
  const unlocks = new Map(
    (
      database.client
        .prepare(
          'SELECT section_id AS sectionId, unlocked_at_turn AS unlockedAtTurn FROM dossier_unlocks WHERE session_id = ? AND character_id = ?',
        )
        .all(sessionId, characterId) as Array<{ sectionId: string; unlockedAtTurn: number }>
    ).map((item) => [item.sectionId, item.unlockedAtTurn]),
  );
  return PlayerCharacterDossierSchema.parse({
    ...summary,
    sections: dossier
      ? dossier.sections.map((section) => {
          const unlockedAtTurn = unlocks.get(section.id);
          return {
            id: section.id,
            title: section.title,
            unlocked: unlockedAtTurn !== undefined,
            content: unlockedAtTurn !== undefined ? section.content : null,
            hint:
              unlockedAtTurn !== undefined
                ? null
                : section.unlock.requiredFactIds.length > 0 ||
                    section.unlock.requiredFlags.length > 0
                  ? '需要查明相关经历'
                  : '需要更多相处',
            unlockedAtTurn: unlockedAtTurn ?? null,
          };
        })
      : [
          {
            id: 'basic',
            title: '基础信息',
            unlocked: true,
            content: `${profile.displayName}，${profile.gender}${profile.age === null ? '' : `，${profile.age}岁`}。${profile.occupation}。${profile.publicSummary}`,
            hint: null,
            unlockedAtTurn: getProgress(database, sessionId, characterId)?.encounteredAtTurn ?? 0,
          },
        ],
    knownRelationships: listCharacterRelationships(database, sessionId)
      .filter(
        (relation) =>
          relation.sourceCharacterId === characterId || relation.targetCharacterId === characterId,
      )
      .map((relation) => {
        const otherCharacterId =
          relation.sourceCharacterId === characterId
            ? relation.targetCharacterId
            : relation.sourceCharacterId;
        let otherDisplayName = otherCharacterId;
        try {
          otherDisplayName = getSessionCharacterProfile(
            database,
            sessionId,
            otherCharacterId,
          ).displayName;
        } catch {
          // 已知关系可引用当前尚未解锁姓名的另一端，此时保留稳定人物ID。
        }
        return {
          id: relation.id,
          otherCharacterId,
          otherDisplayName,
          kind: relation.kind,
          label: relation.publicLabel,
          facts: relation.facts,
        };
      }),
    relatedEvents: listCharacterEvents(database, sessionId, characterId).map((event) => ({
      id: event.id,
      summary: event.summary,
      turnSequence: event.turnSequence,
    })),
  });
}

export function createNotification(
  database: AppDatabase,
  input: Omit<PlayerNotification, 'id' | 'readAt' | 'createdAt'>,
): PlayerNotification {
  const notification = PlayerNotificationSchema.parse({
    ...input,
    id: randomUUID(),
    readAt: null,
    createdAt: new Date().toISOString(),
  });
  database.client
    .prepare(
      `INSERT INTO player_notifications
       (id, session_id, type, title, message, entity_id, created_turn, read_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    )
    .run(
      notification.id,
      notification.sessionId,
      notification.type,
      notification.title,
      notification.message,
      notification.entityId,
      notification.createdTurn,
      notification.createdAt,
    );
  return notification;
}

export function listNotifications(database: AppDatabase, sessionId: string) {
  getSessionRow(database, sessionId);
  const rows = database.client
    .prepare(
      `SELECT id, session_id AS sessionId, type, title, message, entity_id AS entityId,
              created_turn AS createdTurn, read_at AS readAt, created_at AS createdAt
       FROM player_notifications WHERE session_id = ? ORDER BY created_at DESC LIMIT 100`,
    )
    .all(sessionId);
  const items = rows.map((item) => PlayerNotificationSchema.parse(item));
  return NotificationListResponseSchema.parse({
    items,
    unreadCount: items.filter((item) => item.readAt === null).length,
  });
}

export function markNotificationRead(
  database: AppDatabase,
  sessionId: string,
  notificationId?: string,
): void {
  getSessionRow(database, sessionId);
  const now = new Date().toISOString();
  if (notificationId) {
    const result = database.client
      .prepare(
        'UPDATE player_notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND session_id = ?',
      )
      .run(now, notificationId, sessionId);
    if (result.changes === 0)
      throw new MvpRepositoryError('notification_not_found', '通知不存在。');
  } else {
    database.client
      .prepare(
        'UPDATE player_notifications SET read_at = ? WHERE session_id = ? AND read_at IS NULL',
      )
      .run(now, sessionId);
  }
  refreshSessionCheckpoint(database, sessionId);
}

export function acquireTelexContact(
  database: AppDatabase,
  sessionId: string,
  characterId: string,
  turn: number,
): void {
  const row = getSessionRow(database, sessionId);
  const dossier = getDossiers(database, row.worldRevisionId!).find(
    (item) => item.characterId === characterId,
  );
  const progress = getProgress(database, sessionId, characterId);
  if (!dossier?.telex.available || !dossier.telex.number || !dossier.telex.stationName || !progress)
    throw new MvpRepositoryError('telex_contact_not_found', '该角色没有可取得的电报专线。');
  const state = getGameState(database, sessionId);
  const trust =
    state?.relationships.find((relation) => relation.targetId === characterId)?.metrics
      .privateTrust ?? -100;
  if (trust < dossier.telex.minimumTrust)
    throw new MvpRepositoryError('telex_contact_not_found', '对方目前还不愿意提供私人电报号码。');
  const now = new Date().toISOString();
  const result = database.client
    .prepare(
      `INSERT OR IGNORE INTO telex_contacts
       (session_id, character_id, number, station_name, acquired_at_turn, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(sessionId, characterId, dossier.telex.number, dossier.telex.stationName, turn, now);
  if (result.changes > 0)
    createNotification(database, {
      sessionId,
      type: 'telex_contact_unlocked',
      title: `已取得 ${dossier.displayName} 的电报号码`,
      message: `${dossier.telex.stationName} · ${dossier.telex.number}`,
      entityId: characterId,
      createdTurn: turn,
    });
}

export function listTelexContacts(database: AppDatabase, sessionId: string) {
  const row = getSessionRow(database, sessionId);
  const state = getGameState(database, sessionId);
  const campaign = getCampaignForSession(database, sessionId);
  const location = campaign.locations.find((item) => item.id === state?.locationId);
  const dossiers = new Map(
    getDossiers(database, row.worldRevisionId!).map((item) => [item.characterId, item]),
  );
  const contacts = (
    database.client
      .prepare(
        `SELECT character_id AS characterId, number, station_name AS stationName,
                acquired_at_turn AS acquiredAtTurn FROM telex_contacts WHERE session_id = ?
         ORDER BY acquired_at_turn ASC`,
      )
      .all(sessionId) as Array<Record<string, unknown>>
  ).map((contact) => {
    const characterId = String(contact.characterId);
    const dossier = dossiers.get(characterId)!;
    const unread = database.client
      .prepare(
        `SELECT COUNT(*) AS count FROM telex_messages WHERE session_id = ? AND character_id = ?
         AND direction = 'incoming' AND read_at IS NULL`,
      )
      .get(sessionId, characterId) as { count: number };
    const draft = database.client
      .prepare('SELECT body FROM telex_drafts WHERE session_id = ? AND character_id = ?')
      .get(sessionId, characterId) as { body: string } | undefined;
    return {
      characterId,
      displayName: dossier.displayName,
      roleLabel: dossier.roleLabel,
      number: contact.number,
      stationName: contact.stationName,
      acquiredAtTurn: contact.acquiredAtTurn,
      unreadCount: unread.count,
      canSendHere: location?.telexTerminal === true,
      draft: draft?.body ?? '',
    };
  });
  return TelexContactListResponseSchema.parse({ contacts });
}

export function saveTelexDraft(
  database: AppDatabase,
  sessionId: string,
  characterId: string,
  body: string,
): void {
  assertTelexContact(database, sessionId, characterId);
  database.client
    .prepare(
      `INSERT INTO telex_drafts (session_id, character_id, body, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(session_id, character_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`,
    )
    .run(sessionId, characterId, body, new Date().toISOString());
  refreshSessionCheckpoint(database, sessionId);
}

export function listTelexMessages(database: AppDatabase, sessionId: string, characterId: string) {
  assertTelexContact(database, sessionId, characterId);
  const rows = database.client
    .prepare(
      `SELECT id, session_id AS sessionId, character_id AS characterId, direction, body, status,
              source_turn_id AS sourceTurnId, sent_at_turn AS sentAtTurn, reply_to_id AS replyToId,
              origin, phase, ordinal, referenced_fact_ids_json AS referencedFactIdsJson,
              dispatch_job_id AS dispatchJobId,
              read_at AS readAt, created_at AS createdAt
       FROM telex_messages WHERE session_id = ? AND character_id = ? ORDER BY sent_at_turn ASC, created_at ASC`,
    )
    .all(sessionId, characterId);
  const messages = (rows as Array<Record<string, unknown>>).map((item) =>
    TelexMessageSchema.parse({
      ...item,
      referencedFactIds: parseJson(
        typeof item.referencedFactIdsJson === 'string' ? item.referencedFactIdsJson : '[]',
      ),
    }),
  );
  const markedRead = database.client
    .prepare(
      `UPDATE telex_messages SET read_at = ? WHERE session_id = ? AND character_id = ?
       AND direction = 'incoming' AND read_at IS NULL`,
    )
    .run(new Date().toISOString(), sessionId, characterId);
  if (markedRead.changes > 0) refreshSessionCheckpoint(database, sessionId);
  return TelexMessageListResponseSchema.parse({ messages });
}

export function listRelevantTelexMessages(
  database: AppDatabase,
  sessionId: string,
  characterIds: string[],
): Array<{ id: string; characterId: string; direction: string; body: string; sentAtTurn: number }> {
  if (characterIds.length === 0) return [];
  const placeholders = characterIds.map(() => '?').join(',');
  return database.client
    .prepare(
      `SELECT id, character_id AS characterId, direction, body, sent_at_turn AS sentAtTurn
       FROM telex_messages WHERE session_id = ? AND character_id IN (${placeholders})
       ORDER BY sent_at_turn DESC, created_at DESC LIMIT 12`,
    )
    .all(sessionId, ...characterIds) as Array<{
    id: string;
    characterId: string;
    direction: string;
    body: string;
    sentAtTurn: number;
  }>;
}

export function searchCharacterTelexMessages(
  database: AppDatabase,
  sessionId: string,
  characterId: string,
  search: string,
  limit = 8,
): Array<{ id: string; direction: string; body: string; sentAtTurn: number }> {
  const query = search
    .trim()
    .split(/\s+/u)
    .filter(Boolean)
    .slice(0, 8)
    .map((term) => `"${term.replaceAll('"', '""')}"*`)
    .join(' OR ');
  if (!query) return [];
  try {
    return database.client
      .prepare(
        `SELECT messages.id, messages.direction, messages.body,
                messages.sent_at_turn AS sentAtTurn
         FROM telex_messages_fts fts
         JOIN telex_messages messages ON messages.id = fts.id
         WHERE fts.session_id = ? AND fts.character_id = ? AND telex_messages_fts MATCH ?
         ORDER BY messages.sent_at_turn DESC, messages.created_at DESC LIMIT ?`,
      )
      .all(sessionId, characterId, query, limit) as Array<{
      id: string;
      direction: string;
      body: string;
      sentAtTurn: number;
    }>;
  } catch {
    return [];
  }
}

export function getCharacterDossierManifest(
  database: AppDatabase,
  sessionId: string,
  characterId: string,
): CharacterDossierManifest {
  const row = getSessionRow(database, sessionId);
  const dossier = getDossiers(database, row.worldRevisionId!).find(
    (item) => item.characterId === characterId,
  );
  if (dossier) return dossier;
  const profile = getSessionCharacterProfile(database, sessionId, characterId);
  const section = (
    id: 'basic' | 'personality' | 'preferences' | 'background' | 'story',
    title: string,
    content: string,
  ) => ({
    id,
    title,
    content: content || '尚无已确认资料。',
    sourceHeadings: ['存档人物正典'],
    unlock: {
      encounterRequired: true,
      interactionCount: 0,
      minimumMetrics: {},
      requiredFactIds: [],
      requiredFlags: [],
    },
  });
  return CharacterDossierManifestSchema.parse({
    schemaVersion: 1,
    characterId: profile.characterId,
    sourceLoreId: profile.sourceLoreIds[0] ?? 'generated-character',
    displayName: profile.displayName,
    roleLabel: profile.occupation,
    initiallyUnlocked: false,
    attitudeWeights: {},
    sections: [
      section(
        'basic',
        '基础信息',
        `${profile.displayName}，${profile.gender}。${profile.occupation}。${profile.publicSummary}`,
      ),
      section('personality', '性格', profile.personality),
      section('preferences', '喜好与厌恶', '尚未形成可确认的偏好记录。'),
      section('background', '身世背景', profile.privateBackground || profile.publicSummary),
      section('story', '角色故事', profile.plotFunction),
    ],
    preferences: [],
    telex: { available: false },
  });
}

export function getCharacterReference(
  database: AppDatabase,
  sessionId: string,
  characterId: string,
): CharacterDossierManifest | SessionCharacterProfile {
  const row = getSessionRow(database, sessionId);
  const dossier = getDossiers(database, row.worldRevisionId!).find(
    (item) => item.characterId === characterId,
  );
  return dossier ?? getSessionCharacterProfile(database, sessionId, characterId);
}

export function assertCanSendTelex(
  database: AppDatabase,
  sessionId: string,
  characterId: string,
): void {
  assertTelexContact(database, sessionId, characterId);
  const state = getGameState(database, sessionId)!;
  const campaign = getCampaignForSession(database, sessionId);
  const location = campaign.locations.find((item) => item.id === state.locationId);
  if (!location?.telexTerminal)
    throw new MvpRepositoryError(
      'telex_terminal_required',
      '当前位置没有可用的电报终端，可以先保存草稿。',
    );
}

export function listDueTelexDispatchJobs(
  database: AppDatabase,
  sessionId: string,
  currentTurn: number,
): TelexDispatchJob[] {
  const rows = database.client
    .prepare(
      `SELECT id, session_id AS sessionId, character_id AS characterId, kind,
              reply_to_message_id AS replyToMessageId, trigger_turn_id AS triggerTurnId,
              purpose, required_fact_ids_json AS requiredFactIdsJson, due_turn AS dueTurn,
              dedupe_key AS dedupeKey, status, attempts, last_error_code AS lastErrorCode
       FROM telex_dispatch_jobs
       WHERE session_id = ? AND status IN ('pending', 'failed') AND due_turn <= ?
       ORDER BY due_turn ASC`,
    )
    .all(sessionId, currentTurn) as Array<Record<string, unknown>>;
  return rows.map((row) =>
    TelexDispatchJobSchema.parse({
      ...row,
      requiredFactIds: parseJson(
        typeof row.requiredFactIdsJson === 'string' ? row.requiredFactIdsJson : '[]',
      ),
    }),
  );
}

export function getTelexMessageBody(
  database: AppDatabase,
  sessionId: string,
  messageId: string,
): string | null {
  const row = database.client
    .prepare('SELECT body FROM telex_messages WHERE id = ? AND session_id = ?')
    .get(messageId, sessionId) as { body: string } | undefined;
  return row?.body ?? null;
}

export function failTelexDispatch(database: AppDatabase, jobId: string, errorCode: string): void {
  database.client
    .prepare(
      `UPDATE telex_dispatch_jobs SET status = 'failed', attempts = attempts + 1,
       last_error_code = ?, updated_at = ? WHERE id = ?`,
    )
    .run(errorCode, new Date().toISOString(), jobId);
}

export function queueTelexInitiative(
  database: AppDatabase,
  input: {
    sessionId: string;
    characterId: string;
    triggerTurnId: string;
    purpose: string;
    requiredFactIds: string[];
    dueTurn: number;
    dedupeKey: string;
  },
): string | null {
  assertTelexContact(database, input.sessionId, input.characterId);
  const recent = database.client
    .prepare(
      `SELECT 1 FROM telex_dispatch_jobs WHERE session_id = ? AND character_id = ?
       AND kind = 'initiative' AND dedupe_key = ? AND due_turn >= ? LIMIT 1`,
    )
    .get(input.sessionId, input.characterId, input.dedupeKey, Math.max(0, input.dueTurn - 5));
  if (recent) return null;
  const id = randomUUID();
  const now = new Date().toISOString();
  database.client
    .prepare(
      `INSERT OR IGNORE INTO telex_dispatch_jobs
       (id, session_id, character_id, kind, reply_to_message_id, trigger_turn_id, purpose,
        required_fact_ids_json, due_turn, dedupe_key, status, attempts, last_error_code,
        created_at, updated_at)
       VALUES (?, ?, ?, 'initiative', NULL, ?, ?, ?, ?, ?, 'pending', 0, NULL, ?, ?)`,
    )
    .run(
      id,
      input.sessionId,
      input.characterId,
      input.triggerTurnId,
      input.purpose,
      JSON.stringify(input.requiredFactIds),
      input.dueTurn,
      input.dedupeKey,
      now,
      now,
    );
  return database.client.prepare('SELECT id FROM telex_dispatch_jobs WHERE id = ?').get(id)
    ? id
    : null;
}

export function listUnlockedTelexCharacterIds(database: AppDatabase, sessionId: string): string[] {
  return (
    database.client
      .prepare('SELECT character_id AS characterId FROM telex_contacts WHERE session_id = ?')
      .all(sessionId) as Array<{ characterId: string }>
  ).map((row) => row.characterId);
}

export function insertTurnKnowledgeEvents(
  database: AppDatabase,
  input: {
    sessionId: string;
    turnId: string;
    turnSequence: number;
    locationId: string | null;
    plotIds: string[];
    playerId: string;
    sceneParticipantIds: string[];
    events: Array<TurnKnowledgeEventProposal & { source: 'rule' | 'continuity' }>;
    createdAt: string;
  },
): TurnKnowledgeEvent[] {
  const insert = database.client.prepare(
    `INSERT INTO turn_knowledge_events
     (id, session_id, turn_id, turn_sequence, summary, entity_ids_json, fact_ids_json,
      tags_json, location_id, plot_ids_json, known_by_json, visibility, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  return input.events.map((proposal) => {
    const knownBy =
      proposal.visibility === 'public'
        ? []
        : proposal.visibility === 'protagonist'
          ? [input.playerId]
          : [...new Set([input.playerId, ...input.sceneParticipantIds, ...proposal.entityIds])];
    const event = TurnKnowledgeEventSchema.parse({
      ...proposal,
      id: randomUUID(),
      sessionId: input.sessionId,
      turnId: input.turnId,
      turnSequence: input.turnSequence,
      locationId: input.locationId,
      plotIds: input.plotIds,
      knownBy,
      createdAt: input.createdAt,
    });
    insert.run(
      event.id,
      event.sessionId,
      event.turnId,
      event.turnSequence,
      event.summary,
      JSON.stringify(event.entityIds),
      JSON.stringify(event.factIds),
      JSON.stringify(event.tags),
      event.locationId,
      JSON.stringify(event.plotIds),
      JSON.stringify(event.knownBy),
      event.visibility,
      event.source,
      event.createdAt,
    );
    return event;
  });
}

export function listKnowledgeEventsForCharacter(
  database: AppDatabase,
  sessionId: string,
  characterId: string,
  search: string,
  limit = 20,
): TurnKnowledgeEvent[] {
  const rows = database.client
    .prepare(
      `SELECT * FROM turn_knowledge_events WHERE session_id = ? ORDER BY turn_sequence DESC LIMIT 100`,
    )
    .all(sessionId) as Array<Record<string, unknown>>;
  const terms = search
    .toLocaleLowerCase('zh-CN')
    .split(/\s+|[，。！？、；：]/u)
    .filter((term) => term.length >= 2);
  return rows
    .map(parseKnowledgeEventRow)
    .filter(
      (event) =>
        event.visibility === 'public' ||
        event.knownBy.includes(characterId) ||
        event.entityIds.includes(characterId),
    )
    .filter(
      (event, index) =>
        index < 8 || terms.length === 0 || terms.some((term) => event.summary.includes(term)),
    )
    .slice(0, limit);
}

function parseKnowledgeEventRow(row: Record<string, unknown>): TurnKnowledgeEvent {
  return TurnKnowledgeEventSchema.parse({
    id: row.id,
    sessionId: row.session_id,
    turnId: row.turn_id,
    turnSequence: row.turn_sequence,
    summary: row.summary,
    entityIds: parseJson(requireJsonText(row.entity_ids_json)),
    factIds: parseJson(requireJsonText(row.fact_ids_json)),
    tags: parseJson(requireJsonText(row.tags_json)),
    locationId: row.location_id,
    plotIds: parseJson(requireJsonText(row.plot_ids_json)),
    knownBy: parseJson(requireJsonText(row.known_by_json)),
    visibility: row.visibility,
    source: row.source,
    createdAt: row.created_at,
  });
}

export function getPreferenceRepeatCounts(
  database: AppDatabase,
  sessionId: string,
  characterId: string,
  sceneId: string,
  preferenceIds: string[],
  currentTurn: number,
): Record<string, number> {
  return Object.fromEntries(
    preferenceIds.map((preferenceId) => {
      const row = database.client
        .prepare(
          `SELECT COUNT(*) AS count FROM relationship_preference_events
           WHERE session_id = ? AND character_id = ? AND preference_id = ?
           AND (scene_id = ? OR turn_sequence >= ?)`,
        )
        .get(sessionId, characterId, preferenceId, sceneId, Math.max(0, currentTurn - 4)) as {
        count: number;
      };
      return [preferenceId, row.count];
    }),
  );
}

export function recordPreferenceEvents(
  database: AppDatabase,
  input: {
    sessionId: string;
    characterId: string;
    preferenceIds: string[];
    sceneId: string;
    turnSequence: number;
    deltas: Record<string, number>;
  },
): void {
  const dossier = getCharacterDossierManifest(database, input.sessionId, input.characterId);
  const rules = new Map(dossier.preferences.map((rule) => [rule.id, rule]));
  const now = new Date().toISOString();
  const insert = database.client.prepare(
    `INSERT INTO relationship_preference_events
     (id, session_id, character_id, preference_id, polarity, scene_id, turn_sequence,
      deltas_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  database.client.transaction(() => {
    for (const preferenceId of input.preferenceIds) {
      const rule = rules.get(preferenceId);
      if (!rule) continue;
      insert.run(
        randomUUID(),
        input.sessionId,
        input.characterId,
        preferenceId,
        rule.polarity,
        input.sceneId,
        input.turnSequence,
        JSON.stringify(input.deltas),
        now,
      );
    }
  })();
}

function getDossiers(database: AppDatabase, revisionId: string): CharacterDossierManifest[] {
  return (
    database.client
      .prepare('SELECT manifest_json AS manifestJson FROM character_dossiers WHERE revision_id = ?')
      .all(revisionId) as Array<{ manifestJson: string }>
  ).map((row) => CharacterDossierManifestSchema.parse(JSON.parse(row.manifestJson) as unknown));
}

function getProgress(database: AppDatabase, sessionId: string, characterId: string) {
  return database.client
    .prepare(
      `SELECT encountered_at_turn AS encounteredAtTurn, interaction_count AS interactionCount,
              attitude_band AS attitudeBand, key_impressions_json AS keyImpressionsJson
       FROM session_characters WHERE session_id = ? AND character_id = ?`,
    )
    .get(sessionId, characterId) as
    | {
        encounteredAtTurn: number | null;
        interactionCount: number;
        attitudeBand: string | null;
        keyImpressionsJson: string;
      }
    | undefined;
}

function evaluateDossierUnlocks(
  database: AppDatabase,
  sessionId: string,
  state: GameStateV4,
  dossiers: Map<string, CharacterDossierManifest>,
): void {
  for (const [characterId, dossier] of dossiers) {
    const progress = getProgress(database, sessionId, characterId);
    if (!progress || progress.encounteredAtTurn === null) continue;
    const relation = state.relationships.find((item) => item.targetId === characterId);
    for (const section of dossier.sections) {
      const exists = database.client
        .prepare(
          'SELECT 1 FROM dossier_unlocks WHERE session_id = ? AND character_id = ? AND section_id = ?',
        )
        .get(sessionId, characterId, section.id);
      if (exists) continue;
      const rule = section.unlock;
      const metricsSatisfied = Object.entries(rule.minimumMetrics).every(
        ([key, value]) =>
          value === undefined ||
          (relation?.metrics[key as keyof typeof relation.metrics] ?? Number.NEGATIVE_INFINITY) >=
            value,
      );
      const facts = new Set(state.knowledgeByEntity[state.player.id] ?? []);
      const factsSatisfied = rule.requiredFactIds.every((fact) => facts.has(fact));
      const flagsSatisfied = rule.requiredFlags.every((flag) => state.flags[flag] === true);
      if (
        progress.interactionCount >= rule.interactionCount &&
        metricsSatisfied &&
        factsSatisfied &&
        flagsSatisfied
      ) {
        unlockDossierSection(
          database,
          sessionId,
          dossier,
          section.id,
          state.worldTime.turn,
          '相处、关系与已知事实满足解锁条件',
        );
        createNotification(database, {
          sessionId,
          type: 'dossier_section_unlocked',
          title: `${dossier.displayName}的档案有新内容`,
          message: `已解锁：${section.title}`,
          entityId: characterId,
          createdTurn: state.worldTime.turn,
        });
      }
    }
  }
}

function unlockDossierSection(
  database: AppDatabase,
  sessionId: string,
  dossier: CharacterDossierManifest,
  sectionId: string,
  turn: number,
  reason: string,
): void {
  database.client
    .prepare(
      `INSERT OR IGNORE INTO dossier_unlocks
       (id, session_id, character_id, section_id, unlocked_at_turn, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      randomUUID(),
      sessionId,
      dossier.characterId,
      sectionId,
      turn,
      reason,
      new Date().toISOString(),
    );
}

function assertTelexContact(database: AppDatabase, sessionId: string, characterId: string): void {
  getSessionRow(database, sessionId);
  const row = database.client
    .prepare('SELECT 1 FROM telex_contacts WHERE session_id = ? AND character_id = ?')
    .get(sessionId, characterId);
  if (!row) throw new MvpRepositoryError('telex_contact_not_found', '尚未取得该角色的电报号码。');
}

function parseJson(value: string): unknown {
  return JSON.parse(value) as unknown;
}

function requireJsonText(value: unknown): string {
  if (typeof value !== 'string') throw new Error('数据库中的JSON字段不是文本。');
  return value;
}

function parseStringArray(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

function relationshipBand(score: number) {
  if (score <= -41) return '敌对';
  if (score <= -11) return '戒备';
  if (score <= 19) return '礼貌';
  if (score <= 49) return '信任';
  if (score <= 74) return '亲近';
  return '深度信赖';
}

function relationshipBandName(value: string | null) {
  return ['敌对', '戒备', '礼貌', '信任', '亲近', '深度信赖'].includes(value ?? '')
    ? (value as '敌对' | '戒备' | '礼貌' | '信任' | '亲近' | '深度信赖')
    : '礼貌';
}

function attitudeSummary(value: string | null): string {
  return (
    {
      敌对: '当前保持直接对抗的立场。',
      戒备: '当前保持明显距离，并谨慎检验对方动机。',
      礼貌: '当前维持正式而克制的合作态度。',
      信任: '当前愿意在重要事务中认真考虑对方判断。',
      亲近: '当前把对方视为可以依靠的私人伙伴。',
      深度信赖: '当前愿意共同承担高风险和长期责任。',
    } as Record<string, string>
  )[value ?? '礼貌']!;
}
