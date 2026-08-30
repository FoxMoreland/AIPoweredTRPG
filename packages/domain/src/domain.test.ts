import { describe, expect, it } from 'vitest';

import {
  GameStateSchema,
  LoreEntryMetadataSchema,
  MemoryRecordSchema,
  ModelProfileUpsertSchema,
  ModelRoleConfigInputSchema,
  MODEL_TASK_ROLES,
  OpenThreadProposalSchema,
  PlayerActionSchema,
  PlayerRelationshipViewSchema,
  RenameSessionRequestSchema,
  SessionCharacterProfileSchema,
  SubmitActionRequestSchema,
  WorldManifestSchema,
} from './index.js';

describe('domain schemas', () => {
  it('applies safe defaults to a world manifest and lore metadata', () => {
    const manifest = WorldManifestSchema.parse({
      schemaVersion: 1,
      id: 'empty-world',
      version: '0.1.0',
      title: '未命名世界',
    });
    const lore = LoreEntryMetadataSchema.parse({
      id: 'empty-entry',
      type: 'concept',
      title: '未命名条目',
    });

    expect(manifest.locale).toBe('zh-CN');
    expect(lore.priority).toBe(50);
    expect(lore.relations).toEqual([]);
  });

  it('rejects a game state without a player', () => {
    const result = GameStateSchema.safeParse({
      schemaVersion: 1,
      sessionId: 'session-1',
      worldId: 'world-1',
      worldTime: { turn: 0 },
    });

    expect(result.success).toBe(false);
  });

  it('upgrades legacy states and keeps relationship scores private in the player view', () => {
    const state = GameStateSchema.parse({
      schemaVersion: 1,
      sessionId: 'session-1',
      worldId: 'world-1',
      worldTime: { turn: 2 },
      player: { id: 'player-1', type: 'player', name: '夏薇尔' },
      relationships: [
        { sourceId: 'player-1', targetId: 'character-a', kind: 'privateTrust', score: 24 },
      ],
    });
    expect(state.schemaVersion).toBe(4);
    expect(state).toMatchObject({ knownLocationIds: [], focusedStoryNodeId: 'legacy' });
    expect(state.relationships[0]?.metrics.privateTrust).toBe(24);
    const view = PlayerRelationshipViewSchema.parse({
      targetId: 'character-a',
      targetName: '角色A',
      dimensions: {
        affection: '礼貌',
        privateTrust: '信任',
        politicalCompatibility: '礼貌',
        boundaryRespect: '礼貌',
        sharedResponsibility: '礼貌',
      },
      recentFacts: [],
    });
    expect(JSON.stringify(view)).not.toContain('24');
  });

  it('validates memory importance and model proposals', () => {
    const proposal = OpenThreadProposalSchema.parse({
      title: '交付文件',
      summary: '以后把文件交给角色A。',
      kind: 'promise',
      importance: 3,
      source: 'turn-1',
      entityIds: ['character-a'],
      locationIds: [],
      plotIds: [],
      tags: ['document'],
      visibility: 'protagonist',
      knownBy: ['player-1'],
      activationRules: [{ type: 'keyword', keywords: ['文件'] }],
      completionRules: [{ type: 'evidence', description: '文件已经交付。' }],
      dedupeKey: 'promise:document:a',
      confidence: 0.9,
    });
    expect(proposal.kind).toBe('promise');
    expect(
      MemoryRecordSchema.safeParse({ ...proposal, id: 'm', sessionId: 's', importance: 6 }),
    ).toMatchObject({ success: false });
  });

  it('requires every orchestration role in a saved model scheme', () => {
    const role = {
      provider: 'openai-compatible',
      baseUrl: 'https://example.test/v1',
      apiKey: 'secret',
      model: 'model',
      timeoutMs: 60000,
      temperature: 0.5,
      maxOutputTokens: 4096,
      contextWindow: 128000,
      structuredOutput: true,
    };
    const complete = Object.fromEntries(MODEL_TASK_ROLES.map((name) => [name, role]));
    expect(ModelProfileUpsertSchema.safeParse({ name: '完整方案', roles: complete }).success).toBe(
      true,
    );
    expect(
      ModelProfileUpsertSchema.safeParse({ name: '不完整方案', roles: { intent: role } }).success,
    ).toBe(false);
    expect(ModelRoleConfigInputSchema.parse({ ...role, provider: undefined }).provider).toBe(
      'openai-compatible',
    );

    const claudeRole = {
      ...role,
      provider: 'anthropic-compatible',
      baseUrl: 'https://api.anthropic.com/v1',
      model: 'claude-sonnet',
      temperature: 1,
    };
    const claudeComplete = Object.fromEntries(MODEL_TASK_ROLES.map((name) => [name, claudeRole]));
    expect(
      ModelProfileUpsertSchema.safeParse({ name: 'Claude方案', roles: claudeComplete }).success,
    ).toBe(true);
    expect(
      ModelProfileUpsertSchema.safeParse({
        name: 'Claude温度越界',
        roles: {
          ...claudeComplete,
          intent: { ...claudeRole, temperature: 1.1 },
        },
      }).success,
    ).toBe(false);
  });

  it('reads legacy character JSON with an empty performance profile', () => {
    const profile = SessionCharacterProfileSchema.parse({
      characterId: 'legacy-npc',
      sessionId: '00000000-0000-4000-8000-000000000001',
      displayName: '旧人物',
      aliases: [],
      tier: 'supporting',
      profileLevel: 'lightweight',
      status: 'active',
      gender: '女',
      age: null,
      occupation: '抄写员',
      publicSummary: '负责登记文件。',
      source: 'generated',
      createdTurn: 1,
      updatedTurn: 1,
      dedupeKey: 'legacy-npc',
    });
    expect(profile.performance).toEqual({
      speechRegister: '',
      sentenceRhythm: '',
      vocabularyMarkers: [],
      verbalTics: [],
      behaviorAnchors: [],
      motivationAnchors: [],
      forbiddenPatterns: [],
      exampleLines: [],
    });
  });

  it('validates input modes and narrative freedom with legacy-safe defaults', () => {
    expect(RenameSessionRequestSchema.parse({ title: '  晨星庄园调查录  ' })).toEqual({
      title: '晨星庄园调查录',
    });
    expect(RenameSessionRequestSchema.safeParse({ title: '   ' }).success).toBe(false);
    const legacy = PlayerActionSchema.parse({
      id: 'action-1',
      sessionId: 'session-1',
      text: '我观察门廊。',
      submittedAt: '2026-08-10T00:00:00.000Z',
    });
    expect(legacy).toMatchObject({ inputMode: 'action', freedom: 50, detail: 50 });
    expect(
      SubmitActionRequestSchema.parse({
        text: '夏薇尔接受核验，然后进入庄园。',
        inputMode: 'story',
        freedom: 80,
        idempotencyKey: 'story-1',
      }),
    ).toMatchObject({ inputMode: 'story', freedom: 80, detail: 50 });
    expect(
      SubmitActionRequestSchema.safeParse({
        text: '越界细节度',
        inputMode: 'story',
        freedom: 50,
        detail: 101,
        idempotencyKey: 'story-detail-invalid',
      }).success,
    ).toBe(false);
    expect(
      SubmitActionRequestSchema.safeParse({
        text: '越界自由度',
        inputMode: 'story',
        freedom: 101,
        idempotencyKey: 'story-2',
      }).success,
    ).toBe(false);
  });
});
