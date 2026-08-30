import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadWorldPackage } from '@aipowered-trpg/content';
import {
  createDatabase,
  createPlayableSession,
  getCampaignForSession,
  getGameState,
  getSessionCharacterProfile,
  importWorldPackage,
  initializeSessionCharacterProfiles,
  listCharacterRelationships,
  saveCharacterEvent,
  upgradeCompatibleSessions,
  upsertCharacterRelationship,
} from '@aipowered-trpg/database';
import {
  ActionResolutionSchema,
  NpcVoicePlanSchema,
  SessionCharacterProfileSchema,
} from '@aipowered-trpg/domain';
import { afterEach, describe, expect, it } from 'vitest';

import {
  buildNpcVoiceContext,
  validateNpcVoicePlan,
  type NpcVoiceContext,
} from './npc-voice-context.js';
import { buildEphemeralBackgroundNpcs, normalizeBackgroundNpcNeeds } from './background-npc.js';

const temporaryPaths: string[] = [];
const migrationsFolder = fileURLToPath(
  new URL('../../../packages/database/drizzle', import.meta.url),
);
const worldPath = fileURLToPath(
  new URL('../../../content/worlds/lauvigne-aubetoile', import.meta.url),
);
const claireId = 'character-claire-bellamy';
const rosalineId = 'character-rosaline-vautrin';
const protagonistId = 'character-xavielle-varenne';

afterEach(async () => {
  await Promise.all(temporaryPaths.splice(0).map((entry) => rm(entry, { recursive: true })));
});

describe('NPC voice context', () => {
  it('refreshes world profiles on a compatible 0.9 to 0.10 upgrade without changing relationships', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-npc-world-upgrade-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    const currentWorld = await loadWorldPackage(worldPath);
    const previousWorld = {
      ...currentWorld,
      manifest: { ...currentWorld.manifest, version: '0.9.0' },
    };
    importWorldPackage(database, previousWorld);
    const sessionId = createPlayableSession(database, {
      title: '人物指纹升级测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000011',
    });
    initializeSessionCharacterProfiles(database, sessionId);
    const stale = getSessionCharacterProfile(database, sessionId, claireId);
    database.client
      .prepare(
        'UPDATE session_character_profiles SET profile_json = ? WHERE session_id = ? AND character_id = ?',
      )
      .run(
        JSON.stringify({
          ...stale,
          performance: { ...stale.performance, speechRegister: '过期的统一模板口吻' },
        }),
        sessionId,
        claireId,
      );
    const relationshipId = randomUUID();
    upsertCharacterRelationship(database, {
      id: relationshipId,
      sessionId,
      sourceCharacterId: claireId,
      targetCharacterId: rosalineId,
      kind: 'professional',
      bidirectional: false,
      publicLabel: '协作同僚',
      closeness: 8,
      trust: 23,
      tension: 17,
      influence: 0,
      responsibility: 12,
      facts: ['已确认协作关系'],
      visibility: 'author',
      knownBy: [],
      evidenceIds: ['canonical-facts'],
      startedTurn: 0,
      endedTurn: null,
      lastChangedTurn: 0,
      lastEventId: null,
    });

    const imported = importWorldPackage(database, currentWorld);
    expect(upgradeCompatibleSessions(database, imported.revisionId)).toEqual([sessionId]);

    expect(getGameState(database, sessionId)?.worldRevisionId).toBe('lauvigne-aubetoile@0.13.0');
    expect(
      getSessionCharacterProfile(database, sessionId, claireId).performance.speechRegister,
    ).not.toBe('过期的统一模板口吻');
    expect(listCharacterRelationships(database, sessionId, true)).toEqual([
      expect.objectContaining({ id: relationshipId, trust: 23, tension: 17 }),
    ]);
    database.close();
  });

  it('recalls only relevant NPCs while keeping private relationship data out of narrative cards', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-npc-voice-context-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: 'NPC语言上下文测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000011',
    });
    initializeSessionCharacterProfiles(database, sessionId);
    const state = getGameState(database, sessionId)!;
    state.activeSceneCharacterIds = [protagonistId, claireId, rosalineId];
    state.knowledgeByEntity[claireId] = ['克莱尔知道核验台的轮值安排。'];
    const relationshipId = randomUUID();
    upsertCharacterRelationship(database, {
      id: relationshipId,
      sessionId,
      sourceCharacterId: claireId,
      targetCharacterId: rosalineId,
      kind: 'professional',
      bidirectional: false,
      publicLabel: '',
      closeness: 12,
      trust: 31,
      tension: 44,
      influence: 3,
      responsibility: 20,
      facts: ['两人私下对核验流程存在分歧。'],
      visibility: 'author',
      knownBy: [],
      evidenceIds: ['canonical-facts'],
      startedTurn: 0,
      endedTurn: null,
      lastChangedTurn: 0,
      lastEventId: null,
    });
    saveCharacterEvent(database, {
      id: randomUUID(),
      sessionId,
      turnSequence: 0,
      participantIds: [claireId, rosalineId],
      locationId: state.locationId,
      worldTime: state.worldTime.display,
      kind: 'private_disagreement',
      summary: '克莱尔与罗莎琳曾私下争论核验优先级。',
      relationshipIds: [relationshipId],
      questIds: [],
      plotIds: [],
      factIds: [],
      visibility: 'author',
      knownBy: [],
      evidenceIds: ['canonical-facts'],
      dedupeKey: 'voice-context-private-disagreement',
      sourceTurnId: null,
    });

    const voiceContext = buildNpcVoiceContext(database, {
      state,
      campaign: getCampaignForSession(database, sessionId),
      resolution: ActionResolutionSchema.parse({
        accepted: true,
        intent: 'talk',
        targetEntityIds: [claireId],
        stateChanges: [],
        checks: [],
        failureKind: 'none',
        constraintFindings: [],
        sceneAdvanced: false,
        approvedLocationPath: [],
        fromLocationId: state.locationId,
        toLocationId: state.locationId,
      }),
    });

    expect(voiceContext.characterIds).toEqual([claireId, rosalineId]);
    expect(voiceContext.safeEntries).toHaveLength(2);
    const safeNarrativeContext = voiceContext.safeEntries.map((entry) => entry.content).join('\n');
    expect(safeNarrativeContext).toContain('克莱尔·贝拉米');
    expect(safeNarrativeContext).toContain('罗莎琳·沃特兰');
    expect(safeNarrativeContext).not.toContain('私下争论核验优先级');
    expect(safeNarrativeContext).not.toContain('信任31');
    expect(voiceContext.internalCanon).toContain('私下争论核验优先级');
    expect(voiceContext.internalCanon).toContain(`${relationshipId}:${claireId}→${rosalineId}`);
    expect(voiceContext.internalCanon).toContain('克莱尔知道核验台的轮值安排');
    database.close();
  });

  it('rejects incomplete, forged-evidence and relationship-escalating performance plans', () => {
    const context: NpcVoiceContext = {
      characterIds: [claireId, rosalineId],
      strictCharacterIds: [claireId, rosalineId],
      backgroundCharacterIds: [],
      backgroundActors: [],
      fallbackCues: [],
      relationshipIds: ['00000000-0000-4000-8000-000000000101'],
      internalCanon: '',
      safeEntries: [],
    };
    const cue = (characterId: string) => ({
      characterId,
      immediateGoal: '完成当前职责。',
      emotionalStance: '克制',
      relationshipStance: '保持职业距离',
      behaviorInstructions: ['先核对事实'],
      speechInstructions: ['使用人物自己的句式'],
      distinctiveContrast: `保持${characterId}的差异`,
      avoid: ['不得镜像其他人物'],
      relationshipIds: ['00000000-0000-4000-8000-000000000101'],
      evidenceEntryIds: [`npc-canon:${characterId}`],
    });
    const evidenceIds = [`npc-canon:${claireId}`, `npc-canon:${rosalineId}`];
    const valid = NpcVoicePlanSchema.parse({ cues: [cue(claireId), cue(rosalineId)] });
    expect(validateNpcVoicePlan(valid, context, evidenceIds)).toEqual(valid);
    expect(() =>
      validateNpcVoicePlan(
        NpcVoicePlanSchema.parse({ cues: [cue(claireId)] }),
        context,
        evidenceIds,
      ),
    ).toThrowError(/没有覆盖全部/);
    expect(() =>
      validateNpcVoicePlan(
        NpcVoicePlanSchema.parse({
          cues: [{ ...cue(claireId), evidenceEntryIds: ['npc-canon:forged'] }, cue(rosalineId)],
        }),
        context,
        evidenceIds,
      ),
    ).toThrowError(/不存在的上下文证据/);
    expect(() =>
      validateNpcVoicePlan(
        NpcVoicePlanSchema.parse({
          cues: [
            {
              ...cue(claireId),
              relationshipIds: ['00000000-0000-4000-8000-000000000999'],
            },
            cue(rosalineId),
          ],
        }),
        context,
        evidenceIds,
      ),
    ).toThrowError(/不存在的关系/);
  });

  it('drops unknown and duplicate cues while falling back only for invalid background cues', () => {
    const backgroundActors = buildEphemeralBackgroundNpcs({
      sessionId: '00000000-0000-4000-8000-000000000001',
      turnSequence: 3,
      needs: normalizeBackgroundNpcNeeds({
        playerNeeds: [
          {
            roleLabel: '门房',
            group: false,
            sceneFunction: '守住入口',
            dialoguePurpose: '回答一句询问',
            evidenceEntryIds: ['player-input-contract'],
          },
        ],
      }),
    });
    const background = backgroundActors[0]!;
    const strictCue = {
      characterId: claireId,
      immediateGoal: '确认来意',
      emotionalStance: '克制',
      relationshipStance: '保持职业距离',
      behaviorInstructions: ['先核对事实'],
      speechInstructions: ['使用自己的句式'],
      distinctiveContrast: '不与门房共享句式',
      avoid: [],
      relationshipIds: [],
      evidenceEntryIds: [`npc-canon:${claireId}`],
    };
    const context: NpcVoiceContext = {
      characterIds: [claireId, background.id],
      strictCharacterIds: [claireId],
      backgroundCharacterIds: [background.id],
      backgroundActors,
      fallbackCues: [],
      relationshipIds: [],
      internalCanon: '',
      safeEntries: [],
    };
    context.fallbackCues = [
      {
        characterId: background.id,
        immediateGoal: background.dialoguePurpose,
        emotionalStance: '自然',
        relationshipStance: '陌生人',
        behaviorInstructions: ['守在门边'],
        speechInstructions: ['短句'],
        distinctiveContrast: '门房使用短句',
        avoid: [],
        relationshipIds: [],
        evidenceEntryIds: [background.id],
      },
    ];
    const raw = NpcVoicePlanSchema.parse({
      cues: [
        strictCue,
        { ...strictCue, distinctiveContrast: '重复项被丢弃' },
        {
          ...strictCue,
          characterId: 'unknown-extra',
          evidenceEntryIds: [`npc-canon:${claireId}`],
        },
        {
          ...strictCue,
          characterId: background.id,
          relationshipIds: ['00000000-0000-4000-8000-000000000999'],
          evidenceEntryIds: ['forged'],
        },
      ],
    });
    const result = validateNpcVoicePlan(raw, context, [`npc-canon:${claireId}`, background.id]);
    expect(result.cues).toEqual([strictCue, context.fallbackCues[0]]);
    expect(() =>
      validateNpcVoicePlan(NpcVoicePlanSchema.parse({ cues: [] }), context, [
        `npc-canon:${claireId}`,
        background.id,
      ]),
    ).toThrowError(/正式NPC/);
  });

  it('prioritizes pending NPCs, supplies legacy-safe voice fallbacks and rejects nine people', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-npc-voice-limit-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: 'NPC表演人数上限测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000011',
    });
    const state = getGameState(database, sessionId)!;
    const pending = SessionCharacterProfileSchema.parse({
      characterId: 'generated-legacy-voice-test',
      sessionId,
      displayName: '临时抄写员',
      aliases: [],
      tier: 'supporting',
      profileLevel: 'lightweight',
      status: 'active',
      gender: '女',
      age: null,
      occupation: '档案抄写员',
      publicSummary: '负责登记本轮来访文件。',
      source: 'generated',
      appearance: '衣着整洁。',
      voice: '句子短而谨慎。',
      habits: '回答前先核对页码。',
      personality: '认真而克制。',
      privateBackground: 'PRIVATE-PENDING-NPC-MARKER',
      plotFunction: '协助登记文件。',
      createdTurn: 1,
      updatedTurn: 1,
      dedupeKey: 'generated:legacy-voice-test',
    });
    const sceneNpcIds = [
      'character-claire-bellamy',
      'character-rosaline-vautrin',
      'character-moreland-ainsworth',
      'character-charlotte-aster',
      'character-lilith-carrow',
      'npc-elena-varenne',
      'npc-armand-varenne',
      'npc-celeste-aubry',
    ];
    state.activeSceneCharacterIds = [state.player.id, ...sceneNpcIds.slice(0, 7)];
    const resolution = ActionResolutionSchema.parse({
      accepted: true,
      intent: 'talk',
      targetEntityIds: [sceneNpcIds[0]],
      stateChanges: [],
      checks: [],
      failureKind: 'none',
      constraintFindings: [],
      sceneAdvanced: false,
      approvedLocationPath: [],
      fromLocationId: state.locationId,
      toLocationId: state.locationId,
    });

    const context = buildNpcVoiceContext(database, {
      state,
      campaign: getCampaignForSession(database, sessionId),
      resolution,
      pendingProfiles: [pending],
    });

    expect(context.characterIds).toHaveLength(8);
    expect(context.characterIds[0]).toBe(pending.characterId);
    const pendingCard = context.safeEntries.find(
      (entry) => entry.id === `npc-canon:${pending.characterId}`,
    )?.content;
    expect(pendingCard).toContain('句子短而谨慎');
    expect(pendingCard).toContain('回答前先核对页码');
    expect(pendingCard).not.toContain('PRIVATE-PENDING-NPC-MARKER');
    const fullPlan = NpcVoicePlanSchema.parse({
      cues: context.characterIds.map((characterId) => ({
        characterId,
        immediateGoal: '完成当前职责。',
        emotionalStance: '克制',
        relationshipStance: '保持当前关系姿态',
        behaviorInstructions: ['遵循独立行为锚点'],
        speechInstructions: ['使用人物自己的句式'],
        distinctiveContrast: `保持${characterId}的差异`,
        avoid: ['不得与其他人物同质化'],
        relationshipIds: [],
        evidenceEntryIds: [`npc-canon:${characterId}`],
      })),
    });
    expect(
      validateNpcVoicePlan(
        fullPlan,
        context,
        context.safeEntries.map((entry) => entry.id),
      ).cues,
    ).toHaveLength(8);

    state.activeSceneCharacterIds = [state.player.id, ...sceneNpcIds];
    expect(() =>
      buildNpcVoiceContext(database, {
        state,
        campaign: getCampaignForSession(database, sessionId),
        resolution,
        pendingProfiles: [pending],
      }),
    ).toThrowError(/超过8人/);
    database.close();
  });
});
