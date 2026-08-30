import { createHash } from 'node:crypto';

import {
  ActionResolutionSchema,
  GameStateSchema,
  PlayerActionSchema,
  SaveArchiveSchema,
} from '@aipowered-trpg/domain';

const MAX_ROWS_PER_TABLE = 50_000;
const MAX_TOTAL_ROWS = 100_000;
const MAX_ID_LENGTH = 200;
const MAX_STRING_LENGTH = 4 * 1024 * 1024;

const PAYLOAD_TABLES = [
  'turns',
  'openThreads',
  'memoryRecords',
  'memoryLinks',
  'sessionCharacters',
  'dossierUnlocks',
  'preferenceEvents',
  'notifications',
  'telexContacts',
  'telexDrafts',
  'telexMessages',
  'telexReplyJobs',
  'telexDispatchJobs',
  'turnKnowledgeEvents',
  'postTurnJobs',
  'checkpoints',
  'characterProfiles',
  'characterRelationships',
  'characterEvents',
  'npcSimulationJobs',
  'locationProfiles',
  'locationConnections',
  'locationVisits',
  'locationSimulationJobs',
  'locationReconciliationAudits',
] as const;

const PAYLOAD_KEYS = new Set<string>(['session', ...PAYLOAD_TABLES]);

const REQUIRED_FIELDS: Partial<Record<(typeof PAYLOAD_TABLES)[number], readonly string[]>> = {
  turns: ['id', 'sequence', 'player_action_json', 'resolution_json', 'narration', 'created_at'],
  checkpoints: ['sequence', 'snapshot_json', 'checksum', 'status'],
  characterProfiles: ['character_id', 'profile_json', 'created_turn', 'updated_turn'],
  characterRelationships: ['id', 'source_character_id', 'target_character_id', 'kind'],
  characterEvents: ['id', 'turn_sequence', 'participant_ids_json', 'summary'],
  locationProfiles: ['id', 'name', 'description'],
  locationConnections: ['from_location_id', 'to_location_id', 'travel_turns'],
  locationVisits: ['id', 'turn_sequence', 'to_location_id', 'path_json'],
};

const ID_FIELDS = new Set([
  'id',
  'session_id',
  'turn_id',
  'source_turn_id',
  'resolved_turn_id',
  'trigger_turn_id',
  'character_id',
  'source_character_id',
  'target_character_id',
  'last_event_id',
  'location_id',
  'from_location_id',
  'to_location_id',
  'parent_location_id',
  'reply_to_id',
  'reply_to_message_id',
  'outgoing_message_id',
  'dispatch_job_id',
  'historical_memory_id',
  'superseded_by_id',
  'source_id',
  'target_id',
]);

export class ArchiveValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArchiveValidationError';
  }
}

export function validateSaveArchive(input: unknown): ReturnType<typeof SaveArchiveSchema.parse> {
  const parsed = SaveArchiveSchema.safeParse(input);
  if (!parsed.success) invalid('存档外层格式不正确。');
  const archive = parsed.data;
  const payload = archive.payload;
  for (const key of Object.keys(payload))
    if (!PAYLOAD_KEYS.has(key)) invalid(`存档包含未知数据表：${key}。`);

  const session = record(payload.session, 'session');
  requireString(session, 'id');
  requireString(session, 'title', 200);
  requireString(session, 'stateJson');
  requireInteger(session, 'revision', 0, 10_000_000);
  requireInteger(session, 'undoFloorSequence', 0, 10_000_000, true);
  validateId(String(session.id), 'session.id');
  parseJson(String(session.stateJson), 'session.stateJson', (value) =>
    GameStateSchema.parse(value),
  );
  if (session.worldId !== archive.manifest.worldId) invalid('会话世界与存档清单不一致。');
  if (session.campaignId !== archive.manifest.campaignId) invalid('会话战役与存档清单不一致。');

  let totalRows = 0;
  const rowsByTable = new Map<string, Array<Record<string, unknown>>>();
  for (const table of PAYLOAD_TABLES) {
    const raw = payload[table];
    if (raw === undefined) {
      rowsByTable.set(table, []);
      continue;
    }
    if (!Array.isArray(raw)) invalid(`${table} 必须是数组。`);
    if (raw.length > MAX_ROWS_PER_TABLE) invalid(`${table} 记录数量超过上限。`);
    totalRows += raw.length;
    if (totalRows > MAX_TOTAL_ROWS) invalid('存档记录总数超过上限。');
    const rows = raw.map((value, index) => record(value, `${table}[${index}]`));
    rowsByTable.set(table, rows);
    validateRows(table, rows, String(session.id));
  }

  validateTurns(rowsByTable.get('turns') ?? [], Number(session.revision));
  validateReferences(rowsByTable);
  validateCheckpoints(
    rowsByTable.get('checkpoints') ?? [],
    rowsByTable.get('turns') ?? [],
    Number(session.revision),
    Number(session.undoFloorSequence ?? session.revision),
  );
  return archive;
}

function validateRows(
  table: (typeof PAYLOAD_TABLES)[number],
  rows: Array<Record<string, unknown>>,
  sessionId: string,
): void {
  const ids = new Set<string>();
  for (const [index, row] of rows.entries()) {
    for (const field of REQUIRED_FIELDS[table] ?? [])
      if (row[field] === undefined || row[field] === null)
        invalid(`${table}[${index}] 缺少字段 ${field}。`);
    if (row.session_id !== undefined && row.session_id !== sessionId)
      invalid(`${table}[${index}] 的 session_id 不一致。`);
    for (const [key, value] of Object.entries(row)) {
      if (typeof value === 'string' && value.length > MAX_STRING_LENGTH)
        invalid(`${table}[${index}].${key} 超过长度上限。`);
      if (typeof value === 'string' && ID_FIELDS.has(key))
        validateId(value, `${table}[${index}].${key}`);
      if (key.endsWith('_json') && value !== null && value !== undefined) {
        if (typeof value !== 'string') invalid(`${table}[${index}].${key} 必须是 JSON 字符串。`);
        parseJson(value, `${table}[${index}].${key}`);
      }
      if ((key.endsWith('_at') || key.endsWith('At')) && value !== null && value !== undefined)
        validateDate(value, `${table}[${index}].${key}`);
    }
    if (typeof row.id === 'string') {
      if (ids.has(row.id)) invalid(`${table} 存在重复 ID。`);
      ids.add(row.id);
    }
  }
}

function validateTurns(rows: Array<Record<string, unknown>>, revision: number): void {
  const sequences = new Set<number>();
  for (const [index, row] of rows.entries()) {
    requireInteger(row, 'sequence', 1, 10_000_000);
    const sequence = Number(row.sequence);
    if (sequence > revision) invalid(`turns[${index}] 超出会话修订。`);
    if (sequences.has(sequence)) invalid('turns 存在重复 sequence。');
    sequences.add(sequence);
    const action = parseJson(String(row.player_action_json), `turns[${index}].player_action_json`);
    const resolution = parseJson(String(row.resolution_json), `turns[${index}].resolution_json`);
    try {
      PlayerActionSchema.parse(action);
      ActionResolutionSchema.parse(resolution);
    } catch {
      invalid(`turns[${index}] 的领域数据不正确。`);
    }
  }
}

function validateReferences(rowsByTable: Map<string, Array<Record<string, unknown>>>): void {
  const turnIds = ids(rowsByTable.get('turns'));
  const messageIds = ids(rowsByTable.get('telexMessages'));
  const eventIds = ids(rowsByTable.get('characterEvents'));
  for (const table of PAYLOAD_TABLES) {
    for (const [index, row] of (rowsByTable.get(table) ?? []).entries()) {
      for (const field of ['turn_id', 'source_turn_id', 'resolved_turn_id', 'trigger_turn_id'])
        if (typeof row[field] === 'string') {
          const reference = row[field];
          if (!turnIds.has(reference)) invalid(`${table}[${index}].${field} 引用了不存在的回合。`);
        }
      for (const field of ['reply_to_id', 'reply_to_message_id', 'outgoing_message_id'])
        if (typeof row[field] === 'string') {
          const reference = row[field];
          if (!messageIds.has(reference))
            invalid(`${table}[${index}].${field} 引用了不存在的电报。`);
        }
      if (typeof row.last_event_id === 'string' && !eventIds.has(row.last_event_id))
        invalid(`${table}[${index}].last_event_id 引用了不存在的人物事件。`);
    }
  }
}

function validateCheckpoints(
  rows: Array<Record<string, unknown>>,
  turns: Array<Record<string, unknown>>,
  revision: number,
  undoFloor: number,
): void {
  if (undoFloor > revision) invalid('撤销下限不能超过当前修订。');
  const turnBySequence = new Map(turns.map((row) => [Number(row.sequence), String(row.id)]));
  const sequences = new Set<number>();
  for (const [index, row] of rows.entries()) {
    requireInteger(row, 'sequence', 0, revision);
    const sequence = Number(row.sequence);
    if (sequences.has(sequence)) invalid('checkpoints 存在重复 sequence。');
    sequences.add(sequence);
    if (!['pending', 'sealed'].includes(String(row.status)))
      invalid(`checkpoints[${index}] 状态非法。`);
    const snapshotJson = String(row.snapshot_json);
    parseJson(snapshotJson, `checkpoints[${index}].snapshot_json`);
    const checksum = createHash('sha256').update(snapshotJson).digest('hex');
    if (checksum !== row.checksum) invalid(`checkpoints[${index}] 校验和不一致。`);
    const expectedTurn = turnBySequence.get(sequence);
    if (sequence === 0 && row.turn_id !== null) invalid('初始检查点不得引用回合。');
    if (sequence > 0 && row.turn_id !== expectedTurn)
      invalid(`checkpoints[${index}] 与回合 sequence 不一致。`);
  }
}

function ids(rows: Array<Record<string, unknown>> | undefined): Set<string> {
  return new Set((rows ?? []).flatMap((row) => (typeof row.id === 'string' ? [row.id] : [])));
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(`${label} 必须是对象。`);
  return value as Record<string, unknown>;
}

function requireString(row: Record<string, unknown>, key: string, max = MAX_STRING_LENGTH): void {
  if (typeof row[key] !== 'string' || row[key].length === 0 || row[key].length > max)
    invalid(`${key} 必须是有效字符串。`);
}

function requireInteger(
  row: Record<string, unknown>,
  key: string,
  minimum: number,
  maximum: number,
  optional = false,
): void {
  if (optional && row[key] === undefined) return;
  if (!Number.isInteger(row[key]) || Number(row[key]) < minimum || Number(row[key]) > maximum)
    invalid(`${key} 必须是 ${minimum} 到 ${maximum} 之间的整数。`);
}

function validateId(value: string, label: string): void {
  if (
    value.length === 0 ||
    value.length > MAX_ID_LENGTH ||
    value === '.' ||
    value === '..' ||
    value.includes('..') ||
    /[\\/]/u.test(value) ||
    [...value].some((character) => (character.codePointAt(0) ?? 0) <= 31) ||
    /^[a-z]:/iu.test(value) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(value)
  )
    invalid(`${label} 不是安全的标识符。`);
}

function validateDate(value: unknown, label: string): void {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value)))
    invalid(`${label} 不是有效时间。`);
}

function parseJson(value: string, label: string, validate?: (parsed: unknown) => unknown): unknown {
  try {
    const parsed = JSON.parse(value) as unknown;
    validate?.(parsed);
    return parsed;
  } catch {
    invalid(`${label} 不是有效 JSON 或不符合领域结构。`);
  }
}

function invalid(message: string): never {
  throw new ArchiveValidationError(message);
}
