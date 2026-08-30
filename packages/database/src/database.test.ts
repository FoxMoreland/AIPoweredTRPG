import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';
import BetterSqlite3 from 'better-sqlite3';

import {
  createDatabase,
  createActionAttempt,
  createMemoryRecord,
  createOpenThread,
  createGameSession,
  getMemoryDetail,
  getActionAttempt,
  getGameState,
  getMigrationCount,
  migrationCountFromJournal,
  listCampaigns,
  getOpenThreadsForRecall,
  listMemories,
  renamePlayableSession,
  replaceFailedActionAttempt,
  resolveOpenThread,
  saveTurn,
  saveWorldManifest,
  updateActionAttempt,
} from './index.js';

const temporaryPaths: string[] = [];
const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url));

afterEach(async () => {
  await Promise.all(temporaryPaths.splice(0).map((entry) => rm(entry, { recursive: true })));
});

describe('database', () => {
  it('derives migration totals from the journal and backs up committed WAL data consistently', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-db-backup-'));
    temporaryPaths.push(root);
    const customMigrations = path.join(root, 'drizzle');
    await mkdir(path.join(customMigrations, 'meta'), { recursive: true });
    await writeFile(
      path.join(customMigrations, 'meta', '_journal.json'),
      JSON.stringify({
        version: '7',
        dialect: 'sqlite',
        entries: [{ idx: 0, version: '6', when: 1, tag: '0000_probe', breakpoints: true }],
      }),
      'utf8',
    );
    await writeFile(
      path.join(customMigrations, '0000_probe.sql'),
      'CREATE TABLE migrated (id text);',
      'utf8',
    );
    expect(migrationCountFromJournal(customMigrations)).toBe(1);

    const filename = path.join(root, 'wal.sqlite');
    const writer = new BetterSqlite3(filename);
    writer.pragma('journal_mode = WAL');
    writer.exec("CREATE TABLE wal_probe (value text); INSERT INTO wal_probe VALUES ('from-wal');");
    const database = createDatabase({ filename, migrationsFolder: customMigrations });
    database.close();
    writer.close();

    const backups = await readdir(path.join(root, 'backups'));
    expect(backups).toHaveLength(1);
    const backup = backups[0];
    if (!backup) throw new Error('expected migration backup');
    const snapshot = new BetterSqlite3(path.join(root, 'backups', backup), {
      readonly: true,
    });
    expect(snapshot.prepare('SELECT value FROM wal_probe').get()).toEqual({ value: 'from-wal' });
    snapshot.close();
  });

  it('ignores immutable legacy campaign schemas in the current campaign catalogue', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-db-legacy-campaign-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    const now = new Date().toISOString();
    database.client
      .prepare(
        `INSERT INTO world_packages
         (id, version, title, locale, manifest_json, created_at, updated_at)
         VALUES ('legacy', '0.7.0', '旧世界', 'zh-CN', '{}', ?, ?)`,
      )
      .run(now, now);
    database.client
      .prepare(
        `INSERT INTO world_revisions
         (id, world_id, version, checksum, manifest_json, created_at)
         VALUES ('legacy@0.7.0', 'legacy', '0.7.0', 'legacy-checksum', '{}', ?)`,
      )
      .run(now);
    database.client
      .prepare(
        `INSERT INTO campaigns (id, revision_id, campaign_id, title, manifest_json)
         VALUES ('legacy-campaign-row', 'legacy@0.7.0', 'legacy-campaign', '旧战役', ?)`,
      )
      .run(
        JSON.stringify({
          schemaVersion: 1,
          id: 'legacy-campaign',
          title: '旧战役',
          summary: '旧版不可变修订',
        }),
      );

    expect(listCampaigns(database).campaigns).toEqual([]);
    database.close();
  });

  it('migrates and atomically stores canonical state with turn history', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-db-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });

    saveWorldManifest(database, {
      schemaVersion: 1,
      id: 'empty-world',
      version: '0.1.0',
      title: '未命名世界',
      locale: 'zh-CN',
      summary: '',
      entrypoints: [],
      rules: [],
    });
    const initialState = makeState(0);
    createGameSession(database, {
      id: 'session-1',
      worldId: 'empty-world',
      title: '测试存档',
      initialState,
    });

    const nextState = makeState(1);
    saveTurn(database, { turn: makeTurn(1), nextState });

    expect(getMigrationCount(database)).toBeGreaterThan(0);
    expect(getGameState(database, 'session-1')?.worldTime.turn).toBe(1);

    expect(() => saveTurn(database, { turn: makeTurn(1), nextState: makeState(2) })).toThrow();
    expect(getGameState(database, 'session-1')?.worldTime.turn).toBe(1);
    database.close();
  });

  it('persists input mode and both narrative controls on action attempts', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-db-input-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    const sessionId = '11111111-1111-4111-8111-111111111111';
    saveWorldManifest(database, {
      schemaVersion: 1,
      id: 'input-world',
      version: '0.1.0',
      title: '输入测试世界',
      locale: 'zh-CN',
      summary: '',
      entrypoints: [],
      rules: [],
    });
    createGameSession(database, {
      id: sessionId,
      worldId: 'input-world',
      title: '输入测试存档',
      initialState: { ...makeState(0), sessionId, worldId: 'input-world' },
    });
    const storyAttempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'story-mode-1',
      playerText: '夏薇尔下车并接受身份核验。',
      inputMode: 'story',
      freedom: 85,
      detail: 90,
    }).attempt;
    const detailColumn = (
      database.client.prepare('PRAGMA table_info(action_attempts)').all() as Array<{
        name: string;
        dflt_value: string | null;
        notnull: number;
      }>
    ).find((column) => column.name === 'detail');
    expect(detailColumn).toMatchObject({ dflt_value: '65', notnull: 1 });
    expect(getActionAttempt(database, sessionId, storyAttempt.id)).toMatchObject({
      inputMode: 'story',
      freedom: 85,
      detail: 90,
    });
    renamePlayableSession(database, sessionId, '修改后的存档名');
    expect(
      database.client.prepare('SELECT title FROM game_sessions WHERE id = ?').get(sessionId),
    ).toMatchObject({ title: '修改后的存档名' });

    updateActionAttempt(database, storyAttempt.id, {
      status: 'retryable_failed',
      stageLabel: '连续性检查未通过',
      errorCode: 'continuity_failed',
      errorDetail: '叙事存在硬冲突。',
    });
    const replacement = replaceFailedActionAttempt(database, {
      sessionId,
      failedAttemptId: storyAttempt.id,
      idempotencyKey: 'replacement-request',
      playerText: '夏薇尔先询问核验规则。',
      inputMode: 'action',
      freedom: 20,
      detail: 35,
    }).attempt;
    expect(getActionAttempt(database, sessionId, storyAttempt.id)).toMatchObject({
      status: 'cancelled',
      errorCode: 'continuity_failed',
    });
    expect(replacement).toMatchObject({
      playerText: '夏薇尔先询问核验规则。',
      inputMode: 'action',
      freedom: 20,
      detail: 35,
      expectedRevision: 0,
    });
    expect(() =>
      replaceFailedActionAttempt(database, {
        sessionId,
        failedAttemptId: storyAttempt.id,
        idempotencyKey: 'another-replacement-request',
        playerText: '再次替换。',
        inputMode: 'action',
        freedom: 20,
      }),
    ).toThrow('当前不可重新尝试');
    database.close();
  });

  it('allows only one active action across independent SQLite connections', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-db-concurrent-action-'));
    temporaryPaths.push(root);
    const filename = path.join(root, 'game.sqlite');
    const first = createDatabase({ filename, migrationsFolder });
    const sessionId = '22222222-2222-4222-8222-222222222222';
    saveWorldManifest(first, {
      schemaVersion: 1,
      id: 'empty-world',
      version: '0.1.0',
      title: '未命名世界',
      locale: 'zh-CN',
      summary: '',
      entrypoints: [],
      rules: [],
    });
    createGameSession(first, {
      id: sessionId,
      worldId: 'empty-world',
      title: '并发测试存档',
      initialState: { ...makeState(0), sessionId },
    });
    const second = createDatabase({ filename, migrationsFolder });
    createActionAttempt(first, {
      sessionId,
      idempotencyKey: 'connection-one',
      playerText: '观察前庭。',
    });
    expect(() =>
      createActionAttempt(second, {
        sessionId,
        idempotencyKey: 'connection-two',
        playerText: '同时观察门廊。',
      }),
    ).toThrow('已有行动正在处理');
    expect(
      first.client
        .prepare("SELECT COUNT(*) AS count FROM action_attempts WHERE status = 'received'")
        .get(),
    ).toEqual({ count: 1 });
    second.close();
    first.close();
  });

  it('archives an open thread and historical memory in one transaction', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-memory-db-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    seedSession(database);
    saveTurn(database, { turn: makeTurn(1), nextState: makeState(1) });
    const createdAt = '2026-08-08T00:00:00.000Z';
    createOpenThread(database, {
      id: 'thread-1',
      sessionId: 'session-1',
      title: '交付文件',
      summary: '把文件交给角色A。',
      kind: 'promise',
      importance: 4,
      source: 'turn-1',
      entityIds: ['character-a'],
      locationIds: [],
      plotIds: [],
      tags: ['document'],
      visibility: 'protagonist',
      knownBy: ['player-1'],
      activationRules: [{ type: 'keyword', keywords: ['文件'] }],
      completionRules: [{ type: 'evidence', description: '交付完成' }],
      sourceTurnId: 'turn-1',
      sourceTurnSequence: 1,
      stateRevision: 1,
      resolvedTurnId: null,
      resolvedTurnSequence: null,
      historicalMemoryId: null,
      dedupeKey: 'promise:document:a',
      status: 'open',
      createdAt,
      updatedAt: createdAt,
    });

    expect(
      listMemories(database, 'session-1', {
        section: 'pending',
        view: 'player',
        search: 'document',
      }).items,
    ).toHaveLength(1);
    const memory = resolveOpenThread(database, {
      threadId: 'thread-1',
      status: 'resolved',
      expectedStateRevision: 1,
      evidenceTurnIds: ['turn-1'],
      resolvedTurnId: 'turn-1',
      resolvedTurnSequence: 1,
      resultSummary: '已经向角色A交付文件。',
      participants: ['character-a'],
      confidence: 1,
    });
    expect(getOpenThreadsForRecall(database, 'session-1')).toHaveLength(0);
    expect(
      listMemories(database, 'session-1', { section: 'pending', view: 'player' }).items,
    ).toHaveLength(0);
    expect(
      listMemories(database, 'session-1', { section: 'history', view: 'player' }).items[0]?.id,
    ).toBe(memory.id);
    expect(getMemoryDetail(database, 'session-1', memory.id, 'player')?.links).toHaveLength(2);

    expect(() =>
      resolveOpenThread(database, {
        threadId: 'thread-1',
        status: 'resolved',
        expectedStateRevision: 1,
        evidenceTurnIds: ['turn-1'],
        resolvedTurnId: 'turn-1',
        resolvedTurnSequence: 1,
        resultSummary: '重复完成',
        participants: [],
        confidence: 1,
      }),
    ).toThrow('已经归档');
    database.close();
  });

  it('rolls back archival when the state revision or evidence is invalid', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-memory-rollback-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    seedSession(database);
    createOpenThread(database, makeOpenThread('thread-rollback'));
    expect(() =>
      resolveOpenThread(database, {
        threadId: 'thread-rollback',
        status: 'resolved',
        expectedStateRevision: 1,
        evidenceTurnIds: ['missing-turn'],
        resolvedTurnId: 'missing-turn',
        resolvedTurnSequence: 1,
        resultSummary: '不应写入',
        participants: [],
        confidence: 1,
      }),
    ).toThrow('状态修订已变化');
    expect(getOpenThreadsForRecall(database, 'session-1')).toHaveLength(1);
    expect(
      listMemories(database, 'session-1', { section: 'history', view: 'author' }).items,
    ).toHaveLength(0);
    saveTurn(database, { turn: makeTurn(1), nextState: makeState(1) });
    expect(() =>
      resolveOpenThread(database, {
        threadId: 'thread-rollback',
        status: 'resolved',
        expectedStateRevision: 1,
        evidenceTurnIds: ['missing-turn'],
        resolvedTurnId: 'missing-turn',
        resolvedTurnSequence: 1,
        resultSummary: '仍不应写入',
        participants: [],
        confidence: 1,
      }),
    ).toThrow('有效回合');
    expect(getOpenThreadsForRecall(database, 'session-1')).toHaveLength(1);
    expect(
      listMemories(database, 'session-1', { section: 'history', view: 'author' }).items,
    ).toHaveLength(0);
    database.close();
  });

  it('keeps author-only records out of player lists and details', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-memory-visibility-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    seedSession(database);
    const now = '2026-08-08T00:00:00.000Z';
    createMemoryRecord(database, {
      id: 'secret-1',
      sessionId: 'session-1',
      layer: 'director',
      kind: 'clue',
      truthStatus: 'planned',
      visibility: 'author',
      title: '隐藏伏笔',
      summary: '不能剧透',
      content: '作者计划',
      importance: 5,
      entityIds: [],
      locationIds: [],
      plotIds: [],
      tags: [],
      knownBy: [],
      sourceTurnId: null,
      sourceTurnSequence: null,
      stateRevision: 0,
      supersededById: null,
      createdAt: now,
      updatedAt: now,
    });
    expect(
      listMemories(database, 'session-1', { section: 'all', view: 'player' }).items,
    ).toHaveLength(0);
    expect(
      listMemories(database, 'session-1', { section: 'all', view: 'author' }).items,
    ).toHaveLength(1);
    expect(getMemoryDetail(database, 'session-1', 'secret-1', 'player')).toBeNull();
    database.close();
  });
});

function seedSession(database: ReturnType<typeof createDatabase>) {
  saveWorldManifest(database, {
    schemaVersion: 1,
    id: 'empty-world',
    version: '0.1.0',
    title: '未命名世界',
    locale: 'zh-CN',
    summary: '',
    entrypoints: [],
    rules: [],
  });
  createGameSession(database, {
    id: 'session-1',
    worldId: 'empty-world',
    title: '测试存档',
    initialState: makeState(0),
  });
}

function makeOpenThread(id: string) {
  const timestamp = '2026-08-08T00:00:00.000Z';
  return {
    id,
    sessionId: 'session-1',
    title: '待验证事项',
    summary: '必须保持开放。',
    kind: 'event' as const,
    importance: 3,
    source: 'test',
    entityIds: [],
    locationIds: [],
    plotIds: [],
    tags: [],
    visibility: 'author' as const,
    knownBy: [],
    activationRules: [],
    completionRules: [],
    sourceTurnId: null,
    sourceTurnSequence: null,
    stateRevision: 0,
    resolvedTurnId: null,
    resolvedTurnSequence: null,
    historicalMemoryId: null,
    dedupeKey: `test:${id}`,
    status: 'open' as const,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function makeState(turn: number) {
  return {
    schemaVersion: 1 as const,
    sessionId: 'session-1',
    worldId: 'empty-world',
    locationId: null,
    worldTime: { calendar: 'default', display: '', turn },
    player: {
      id: 'player-1',
      type: 'player',
      name: '玩家',
      locationId: null,
      attributes: {},
      conditions: [],
    },
    entities: {},
    inventory: [],
    quests: {},
    relationships: [],
    flags: {},
    facts: [],
  };
}

function makeTurn(sequence: number) {
  const createdAt = '2026-08-08T00:00:00.000Z';
  return {
    turnId: `turn-${sequence}`,
    sessionId: 'session-1',
    sequence,
    playerAction: {
      id: `action-${sequence}`,
      sessionId: 'session-1',
      text: '等待。',
      submittedAt: createdAt,
    },
    resolution: { accepted: true, intent: 'wait', stateChanges: [], checks: [] },
    narration: '',
    createdAt,
  };
}
