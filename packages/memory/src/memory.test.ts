import { describe, expect, it } from 'vitest';
import { GameStateSchema } from '@aipowered-trpg/domain';

import {
  canViewMemory,
  evaluateCompletionRules,
  evaluateThreadActivation,
  mergeThreadProposals,
} from './index.js';

const state = GameStateSchema.parse({
  schemaVersion: 1 as const,
  sessionId: 'session-1',
  worldId: 'world-1',
  locationId: 'station',
  worldTime: { calendar: 'default', display: '112-04-01', turn: 8 },
  player: {
    id: 'player-1',
    type: 'player',
    name: '夏薇尔',
    locationId: 'station',
    attributes: {},
    conditions: [],
  },
  entities: {},
  inventory: [],
  quests: { delivery: { id: 'delivery', status: 'active' as const, objectives: {} } },
  relationships: [],
  flags: { hasDocument: true },
  facts: [],
});

const thread = {
  id: 'thread-1',
  sessionId: 'session-1',
  title: '交付文件',
  summary: '把文件交给A。',
  kind: 'promise' as const,
  importance: 3,
  source: 'turn-1',
  entityIds: ['character-a'],
  locationIds: [],
  plotIds: [],
  tags: ['文件'],
  visibility: 'protagonist' as const,
  knownBy: ['player-1'],
  activationRules: [
    { type: 'entity' as const, entityIds: ['character-a'] },
    { type: 'semantic' as const, description: '与此前承诺相关' },
  ],
  completionRules: [{ type: 'evidence' as const, description: '交付获得确认' }],
  sourceTurnId: 'turn-1',
  sourceTurnSequence: 1,
  stateRevision: 1,
  resolvedTurnId: null,
  resolvedTurnSequence: null,
  historicalMemoryId: null,
  dedupeKey: 'promise:document:a',
  status: 'open' as const,
  createdAt: '2026-08-08T00:00:00.000Z',
  updatedAt: '2026-08-08T00:00:00.000Z',
};

describe('memory logic', () => {
  it('recalls an open thread on deterministic entity context', () => {
    expect(
      evaluateThreadActivation(thread, {
        playerText: '我和她谈谈',
        entityIds: ['character-a'],
        locationId: 'station',
        activePlotIds: [],
        state,
      }),
    ).toMatchObject({ kind: 'triggered' });
  });

  it('keeps semantic-only rules as review candidates', () => {
    const result = evaluateThreadActivation(
      { ...thread, entityIds: [], tags: [], activationRules: [thread.activationRules[1]!] },
      { playerText: '继续', entityIds: [], locationId: null, activePlotIds: [], state },
    );
    expect(result.kind).toBe('semantic-review');
    expect(evaluateCompletionRules(thread.completionRules, state)).toEqual({
      deterministic: false,
      requiresReview: true,
    });
  });

  it('enforces visibility and merges duplicate proposals', () => {
    expect(canViewMemory('author', [], 'player-1', 'player')).toBe(false);
    expect(canViewMemory('restricted', ['player-1'], 'player-1', 'player')).toBe(true);
    const base = {
      title: thread.title,
      summary: thread.summary,
      kind: thread.kind,
      importance: thread.importance,
      source: thread.source,
      entityIds: thread.entityIds,
      locationIds: thread.locationIds,
      plotIds: thread.plotIds,
      tags: thread.tags,
      visibility: thread.visibility,
      knownBy: thread.knownBy,
      activationRules: thread.activationRules,
      completionRules: thread.completionRules,
      dedupeKey: thread.dedupeKey,
      confidence: 0.7,
    };
    expect(mergeThreadProposals(base, { ...base, importance: 5, confidence: 0.9 }).importance).toBe(
      5,
    );
  });
});
