import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildApp } from '../apps/server/src/app.js';
import { TurnOrchestrator } from '../apps/server/src/turn-orchestrator.js';
import { parseDeterministicIntent, resolveAction } from '../apps/server/src/rule-engine.js';
import {
  createActionAttempt,
  createPlayableSession,
  createSessionBranch,
  createMemoryRecord,
  exportSessionArchive,
  getActionAttempt,
  getGameState,
  getLatestTurn,
  getMigrationCount,
  getPlayerSession,
  getSessionRow,
  getUndoAvailability,
  importSessionArchive,
  initializeSessionCharacters,
  listTurns,
  getCampaignForSession,
  refreshSessionCheckpoint,
  undoSession,
  listMemories,
  getMemoryDetail,
  resetAttemptForRetry,
} from '../packages/database/src/index.js';
import { createTestApp, DemoProvider, profileId } from './helpers.js';

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function setup() {
  const context = await createTestApp();
  cleanups.push(context.dispose);
  const provider = new DemoProvider();
  vi.spyOn(context.modelProviders, 'providerFor').mockResolvedValue(provider);
  vi.spyOn(context.modelProviders, 'limitsFor').mockResolvedValue({
    model: provider.id,
    contextWindow: 128000,
    maxOutputTokens: 8192,
    provider: 'openai-compatible',
    baseUrl: 'https://offline.invalid',
    timeoutMs: 1000,
    structuredOutputMode: 'auto',
  });
  const sessionId = createPlayableSession(context.database, {
    title: '单人基线',
    campaignId: 'template-demo-campaign',
    modelProfileId: profileId,
  });
  initializeSessionCharacters(context.database, sessionId);
  refreshSessionCheckpoint(context.database, sessionId, 0, true);
  const orchestrator = new TurnOrchestrator(context.database, context.modelProviders);
  return { ...context, provider, sessionId, orchestrator };
}

async function observe(context: Awaited<ReturnType<typeof setup>>, key: string = randomUUID()) {
  const { attempt } = createActionAttempt(context.database, {
    sessionId: context.sessionId,
    idempotencyKey: key,
    playerText: '观察周围环境',
    freedom: 0,
    detail: 0,
  });
  await context.orchestrator.run(context.sessionId, attempt.id);
  expect(getActionAttempt(context.database, context.sessionId, attempt.id)).toMatchObject({
    status: 'completed',
  });
  return getLatestTurn(context.database, context.sessionId);
}

describe('template-demo single-player baseline', () => {
  it('keeps deterministic movement and NPC presence rules using the neutral world', async () => {
    const context = await setup();
    const initial = getGameState(context.database, context.sessionId)!;
    const campaign = getCampaignForSession(context.database, context.sessionId);
    const move = parseDeterministicIntent('前往资料室', initial, campaign)!;
    expect(move.targetLocationId).toBe('demo-archive');
    const decision = resolveAction(initial, campaign, move);
    expect(decision.resolution.accepted).toBe(true);
    expect(decision.nextState.locationId).toBe('demo-archive');
    expect(decision.nextState.player.locationId).toBe('demo-archive');
    expect(getGameState(context.database, context.sessionId)).toEqual(initial);
    const talk = parseDeterministicIntent('与引导员交谈', initial, campaign)!;
    expect(resolveAction(initial, campaign, talk).resolution.accepted).toBe(true);
    expect(resolveAction(decision.nextState, campaign, talk).resolution).toMatchObject({
      accepted: false,
      failureKind: 'presence',
    });
  });
  it('starts an empty database and serves the original local API without remote model calls', async () => {
    const context = await createTestApp();
    cleanups.push(context.dispose);
    expect(getMigrationCount(context.database)).toBeGreaterThan(0);
    const health = await context.app.inject('/api/v1/health');
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({
      version: '0.7.0',
      database: { status: 'ready' },
      ai: { status: 'unconfigured' },
      world: { id: 'template-demo' },
    });
    const campaigns = await context.app.inject('/api/v1/campaigns');
    expect(campaigns.json().campaigns.map((c: { id: string }) => c.id)).toEqual([
      'template-demo-campaign',
    ]);
    expect(
      (
        await context.app.inject({
          url: '/api/v1/health',
          headers: { origin: 'https://example.com' },
        })
      ).statusCode,
    ).toBe(403);
  });

  it('commits a validated single-player turn once and preserves the save across service restart', async () => {
    const context = await setup();
    const turn = await observe(context, 'same-message');
    const state = getGameState(context.database, context.sessionId);
    expect(state).toMatchObject({
      schemaVersion: 5,
      player: { id: 'protagonist-demo' },
      locationId: 'demo-hub',
      worldTime: { turn: 1 },
    });
    const duplicate = createActionAttempt(context.database, {
      sessionId: context.sessionId,
      idempotencyKey: 'same-message',
      playerText: '观察周围环境',
    });
    expect(duplicate.created).toBe(false);
    expect(duplicate.attempt.turnId).toBe(turn.turnId);
    expect(listTurns(context.database, context.sessionId).turns).toHaveLength(1);
    expect(context.provider.calls).toBeGreaterThan(0);
    await context.app.close();
    const restarted = await buildApp({ config: context.config });
    cleanups.push(() => restarted.app.close());
    expect(getGameState(restarted.database, context.sessionId)).toEqual(state);
    const response = await restarted.app.inject(`/api/v1/sessions/${context.sessionId}`);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(getPlayerSession(restarted.database, context.sessionId, null));
  });

  it('rejects overlapping actions and leaves authority unchanged when the model fails', async () => {
    const context = await setup();
    const initial = getGameState(context.database, context.sessionId);
    const { attempt } = createActionAttempt(context.database, {
      sessionId: context.sessionId,
      idempotencyKey: 'failure',
      playerText: '观察周围环境',
      freedom: 0,
      detail: 0,
    });
    expect(() =>
      createActionAttempt(context.database, {
        sessionId: context.sessionId,
        idempotencyKey: 'overlap',
        playerText: '观察周围环境',
      }),
    ).toThrow('已有行动');
    context.provider.failNarrative = true;
    await context.orchestrator.run(context.sessionId, attempt.id);
    expect(getActionAttempt(context.database, context.sessionId, attempt.id)).toMatchObject({
      status: 'retryable_failed',
    });
    expect(getGameState(context.database, context.sessionId)).toEqual(initial);
    expect(listTurns(context.database, context.sessionId).turns).toHaveLength(0);
    context.provider.failNarrative = false;
    resetAttemptForRetry(context.database, context.sessionId, attempt.id);
    await context.orchestrator.run(context.sessionId, attempt.id);
    expect(getActionAttempt(context.database, context.sessionId, attempt.id).status).toBe(
      'completed',
    );
    expect(listTurns(context.database, context.sessionId).turns).toHaveLength(1);
  });

  it('branches from a sealed turn, undoes only the original, and replays undo idempotently', async () => {
    const context = await setup();
    const initial = getGameState(context.database, context.sessionId);
    const turn = await observe(context);
    const branch = createSessionBranch(
      context.database,
      context.sessionId,
      {
        idempotencyKey: 'branch',
        anchor: { type: 'story', id: turn.turnId },
        title: '独立分支',
        modelProfileId: profileId,
      },
      false,
    );
    expect(branch.sessionId).not.toBe(context.sessionId);
    expect(getSessionRow(context.database, branch.sessionId).revision).toBe(1);
    expect(getLatestTurn(context.database, branch.sessionId).turnId).not.toBe(turn.turnId);
    expect(getUndoAvailability(context.database, context.sessionId).available).toBe(true);
    const request = {
      idempotencyKey: 'undo',
      expectedRevision: 1,
      resultType: 'formal_turn',
      resultId: turn.turnId,
    };
    const result = undoSession(context.database, context.sessionId, request);
    expect(undoSession(context.database, context.sessionId, request)).toEqual(result);
    expect(getGameState(context.database, context.sessionId)).toEqual(initial);
    expect(listTurns(context.database, context.sessionId).turns).toHaveLength(0);
    expect(listTurns(context.database, branch.sessionId).turns).toHaveLength(1);
  });

  it('round-trips a populated archive with new IDs and rejects corruption atomically', async () => {
    const context = await setup();
    const turn = await observe(context);
    const archive = exportSessionArchive(context.database, context.sessionId, null);
    const imported = importSessionArchive(context.database, archive, null);
    expect(imported.status).toBe('setup_required');
    expect(imported.sessionId).not.toBe(context.sessionId);
    const restored = getGameState(context.database, imported.sessionId)!;
    expect(restored.player).toEqual(getGameState(context.database, context.sessionId)!.player);
    expect(restored.worldTime.turn).toBe(1);
    expect(getLatestTurn(context.database, imported.sessionId).turnId).not.toBe(turn.turnId);
    // Baseline import deliberately discards historical checkpoints/todos and seals
    // only the imported head. Do not claim that pre-import undo is supported.
    expect(getUndoAvailability(context.database, imported.sessionId).available).toBe(false);
    const corrupt = structuredClone(archive);
    corrupt.manifest.worldChecksum = 'invalid';
    const before = context.database.client
      .prepare('SELECT COUNT(*) AS count FROM game_sessions')
      .get();
    expect(() => importSessionArchive(context.database, corrupt, null)).toThrow('相同世界修订');
    expect(
      context.database.client.prepare('SELECT COUNT(*) AS count FROM game_sessions').get(),
    ).toEqual(before);
  });

  it('imports the frozen upstream v0.7.0 save and resumes/undoes a new turn', async () => {
    const context = await setup();
    const archive = JSON.parse(
      await readFile(new URL('./fixtures/singleplayer-v0.7.0.json', import.meta.url), 'utf8'),
    );
    const imported = importSessionArchive(context.database, archive, profileId);
    expect(imported.status).toBe('active');
    const source = JSON.parse(archive.payload.session.stateJson);
    const restored = getGameState(context.database, imported.sessionId)!;
    expect(restored).toMatchObject({
      player: source.player,
      inventory: source.inventory,
      relationships: source.relationships,
      knowledgeByEntity: source.knowledgeByEntity,
      worldTime: source.worldTime,
      facts: source.facts,
      worldRevisionId: source.worldRevisionId,
    });
    expect(getUndoAvailability(context.database, imported.sessionId).available).toBe(false);
    const turn = await observe({ ...context, sessionId: imported.sessionId });
    expect(turn.sequence).toBe(2);
    undoSession(context.database, imported.sessionId, {
      idempotencyKey: 'import-undo',
      expectedRevision: 2,
      resultType: 'formal_turn',
      resultId: turn.turnId,
    });
    expect(getGameState(context.database, imported.sessionId)).toEqual(restored);
  });

  it('restores memory projections on undo and keeps author secrets out of the player view', async () => {
    const context = await setup();
    await observe(context);
    const now = new Date().toISOString();
    const seedMemory = (id: string, visibility: 'public' | 'author', sequence: number) =>
      createMemoryRecord(context.database, {
        id,
        sessionId: context.sessionId,
        layer: visibility === 'author' ? 'director' : 'episodic',
        kind: 'event',
        truthStatus: 'established',
        visibility,
        title: id,
        summary: id,
        content: id,
        importance: 3,
        entityIds: [],
        locationIds: ['demo-hub'],
        plotIds: [],
        tags: [],
        knownBy: [],
        sourceTurnId: getLatestTurn(context.database, context.sessionId).turnId,
        sourceTurnSequence: sequence,
        stateRevision: sequence,
        supersededById: null,
        createdAt: now,
        updatedAt: now,
      });
    seedMemory('public-past', 'public', 1);
    seedMemory('author-secret', 'author', 1);
    refreshSessionCheckpoint(context.database, context.sessionId, 1, true);
    expect(
      listMemories(context.database, context.sessionId, {
        section: 'all',
        view: 'player',
      }).items.map((m) => m.id),
    ).toEqual(['public-past']);
    expect(
      getMemoryDetail(context.database, context.sessionId, 'author-secret', 'player'),
    ).toBeNull();
    const second = await observe(context);
    seedMemory('discarded-future', 'public', 2);
    refreshSessionCheckpoint(context.database, context.sessionId, 2, true);
    undoSession(context.database, context.sessionId, {
      idempotencyKey: 'undo-memory',
      expectedRevision: 2,
      resultType: 'formal_turn',
      resultId: second.turnId,
    });
    expect(
      listMemories(context.database, context.sessionId, { section: 'all', view: 'author' })
        .items.map((m) => m.id)
        .sort(),
    ).toEqual(['author-secret', 'public-past']);
  });

  it('refuses stale undo and a tampered checkpoint without changing current authority', async () => {
    const context = await setup();
    const turn = await observe(context);
    const current = getGameState(context.database, context.sessionId);
    const request = {
      idempotencyKey: 'bad-undo',
      expectedRevision: 0,
      resultType: 'formal_turn',
      resultId: turn.turnId,
    };
    expect(() => undoSession(context.database, context.sessionId, request)).toThrow('存档已经变化');
    context.database.client
      .prepare(
        "UPDATE session_checkpoints SET snapshot_json = '{}' WHERE session_id = ? AND sequence = 0",
      )
      .run(context.sessionId);
    expect(() =>
      undoSession(context.database, context.sessionId, { ...request, expectedRevision: 1 }),
    ).toThrow();
    expect(getGameState(context.database, context.sessionId)).toEqual(current);
    expect(listTurns(context.database, context.sessionId).turns).toHaveLength(1);
  });
});
