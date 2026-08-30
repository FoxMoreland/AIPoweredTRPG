import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AiProviderError,
  type AiProvider,
  type AiRequest,
  type AiStructuredResult,
} from '@aipowered-trpg/ai';
import { loadWorldPackage } from '@aipowered-trpg/content';
import {
  NpcConsistencyReportSchema,
  NpcVoiceConsistencyReportSchema,
  type ModelTaskRole,
  type StoryDirectiveProposal,
} from '@aipowered-trpg/domain';
import {
  createActionAttempt,
  createDatabase,
  createPlayableSession,
  getActionAttempt,
  getBlockedContinuityDraft,
  getAttemptDiagnostics,
  getGameState,
  getLatestTurn,
  importWorldPackage,
  insertTurnKnowledgeEvents,
  listStoryHistory,
  createSessionBranch,
  getUndoAvailability,
  undoSession,
  createMemoryRecord,
  refreshSessionCheckpoint,
  resetAttemptForRetry,
  saveCharacterEvent,
  initializeSessionCharacters,
  getCharacterDossierManifest,
  listCharacterEvents,
  listPlayerCharacters,
  listNotifications,
  listSessionCharacterProfiles,
  listSessionLocationProfiles,
  upsertCharacterRelationship,
} from '@aipowered-trpg/database';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';

import type { ModelProviderRegistry } from './model-provider-registry.js';
import type { NpcVoiceContext } from './npc-voice-context.js';
import {
  buildNarrativeOutputPolicy,
  classifyNpcVoiceFindings,
  storyContinuationPolicy,
  TurnOrchestrator,
} from './turn-orchestrator.js';

const temporaryPaths: string[] = [];
const migrationsFolder = fileURLToPath(
  new URL('../../../packages/database/drizzle', import.meta.url),
);
const worldPath = fileURLToPath(
  new URL('../../../content/worlds/lauvigne-aubetoile', import.meta.url),
);

afterEach(async () => {
  await Promise.all(temporaryPaths.splice(0).map((entry) => rm(entry, { recursive: true })));
});

describe('turn orchestration safety', () => {
  it('only blocks relationship stance findings corroborated by the same authority relationship', () => {
    const characterId = 'npc-emilie-vernier';
    const relationshipId = '00000000-0000-4000-8000-000000000201';
    const voiceContext: NpcVoiceContext = {
      characterIds: [characterId],
      strictCharacterIds: [characterId],
      backgroundCharacterIds: [],
      backgroundActors: [],
      fallbackCues: [],
      relationshipIds: [relationshipId],
      internalCanon: '埃米莉与夏薇尔是平等的同窗好友。',
      safeEntries: [],
    };
    const voiceFinding = NpcVoiceConsistencyReportSchema.parse({
      findings: [
        {
          category: 'relationship_stance_error',
          characterIds: [characterId],
          relationshipIds: [relationshipId],
          message: '错误地将好友调侃解释为身份仰视。',
          narrationQuote: '气派多了。',
          evidenceEntryIds: [`npc-canon:${characterId}`],
        },
      ],
    }).findings;

    expect(classifyNpcVoiceFindings(voiceFinding, [], voiceContext)).toMatchObject({
      hardVoiceFindings: [],
      advisoryVoiceFindings: voiceFinding,
    });

    const authorityFinding = NpcConsistencyReportSchema.parse({
      findings: [
        {
          category: 'relationship_contradiction',
          characterIds: [characterId],
          relationshipIds: [relationshipId],
          message: '正文明确否认既有好友关系。',
          narrationQuote: '我们从来不是朋友。',
          evidenceEntryIds: [`npc-canon:${characterId}`],
        },
      ],
    }).findings;
    expect(classifyNpcVoiceFindings(voiceFinding, authorityFinding, voiceContext)).toMatchObject({
      hardVoiceFindings: voiceFinding,
      advisoryVoiceFindings: [],
    });
  });

  it('keeps only high-confidence blocking formal voice drift as a hard conflict', () => {
    const characterId = 'character-moreland-ainsworth';
    const voiceContext: NpcVoiceContext = {
      characterIds: [characterId],
      strictCharacterIds: [characterId],
      backgroundCharacterIds: [],
      backgroundActors: [],
      fallbackCues: [],
      relationshipIds: [],
      internalCanon: '',
      safeEntries: [],
    };
    const findings = NpcVoiceConsistencyReportSchema.parse({
      findings: [
        {
          category: 'personality_drift',
          characterIds: [characterId],
          severity: 'blocking',
          confidence: 0.8,
          message: '明确人格漂移。',
          narrationQuote: '引文一',
          evidenceEntryIds: [`npc-canon:${characterId}`],
        },
        {
          category: 'speech_style_drift',
          characterIds: [characterId],
          severity: 'blocking',
          confidence: 0.79,
          message: '低置信度语言疑点。',
          narrationQuote: '引文二',
          evidenceEntryIds: [`npc-canon:${characterId}`],
        },
        {
          category: 'motivation_drift',
          characterIds: [characterId],
          severity: 'advisory',
          confidence: 1,
          message: '建议级动机疑点。',
          narrationQuote: '引文三',
          evidenceEntryIds: [`npc-canon:${characterId}`],
        },
      ],
    }).findings;
    const classified = classifyNpcVoiceFindings(findings, [], voiceContext);

    expect(classified.hardVoiceFindings.map((finding) => finding.message)).toEqual([
      '明确人格漂移。',
    ]);
    expect(classified.advisoryVoiceFindings.map((finding) => finding.message)).toEqual([
      '低置信度语言疑点。',
      '建议级动机疑点。',
    ]);
  });

  it('keeps freedom and detail as independent narrative axes', () => {
    const lowLow = buildNarrativeOutputPolicy('story', 0, 0, 8192);
    const lowHigh = buildNarrativeOutputPolicy('story', 0, 100, 8192);
    const highLow = buildNarrativeOutputPolicy('story', 100, 0, 8192);
    const highHigh = buildNarrativeOutputPolicy('story', 100, 100, 8192);

    expect(lowLow).toMatchObject({
      targetChars: 700,
      targetMinChars: 600,
      targetMaxChars: 850,
      hardMinimumChars: 245,
    });
    expect(lowHigh.targetChars).toBe(1400);
    expect(highLow.targetChars).toBe(700);
    expect(highHigh).toMatchObject({
      targetChars: 1900,
      targetMinChars: 1600,
      targetMaxChars: 2300,
      hardMinimumChars: 665,
    });
    expect(buildNarrativeOutputPolicy('story', 50, 50, 12_288)).toMatchObject({
      targetChars: 1100,
      targetMinChars: 950,
      targetMaxChars: 1300,
      hardMinimumChars: 385,
    });
    expect(buildNarrativeOutputPolicy('story', 50, 65, 12_288)).toMatchObject({
      targetChars: 1300,
      targetMinChars: 1100,
      targetMaxChars: 1550,
      hardMinimumChars: 455,
    });
    expect(buildNarrativeOutputPolicy('action', 50, 65, 12_288)).toMatchObject({
      targetChars: 900,
      targetMinChars: 750,
      targetMaxChars: 1100,
      hardMinimumChars: 315,
    });
    expect(lowLow.freedomInstruction).toBe(lowHigh.freedomInstruction);
    expect(lowLow.detailInstruction).toBe(highLow.detailInstruction);
    expect(lowHigh.maxOutputTokens).toBeGreaterThan(lowLow.maxOutputTokens);
    expect(highHigh.maxOutputTokens).toBeLessThanOrEqual(8192);
    expect(buildNarrativeOutputPolicy('action', 100, 100, 1000).maxOutputTokens).toBe(1000);
    expect(storyContinuationPolicy(20)).toContain('不得新增后续事件');
    expect(storyContinuationPolicy(21)).toContain('只可补充即时反应');
    expect(storyContinuationPolicy(46)).toContain('最多增加一个');
    expect(storyContinuationPolicy(76)).toContain('最多增加两个');
  });

  it('materializes a story classroom before route and continuity validation', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-story-location-preflight-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    const worldPackage = await loadWorldPackage(worldPath);
    importWorldPackage(database, worldPackage);
    const sessionId = createPlayableSession(database, {
      title: '剧情新地点解析测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000031',
    });
    initializeSessionCharacters(database, sessionId);
    const state = getGameState(database, sessionId)!;
    state.locationId = 'saint-vire-campus';
    state.player.locationId = 'saint-vire-campus';
    state.knownLocationIds = [...new Set([...state.knownLocationIds, 'saint-vire-campus'])];
    state.activeSceneCharacterIds = [state.player.id, 'npc-emilie-vernier'];
    database.client
      .prepare('UPDATE session_states SET state_json = ?, updated_at = ? WHERE session_id = ?')
      .run(JSON.stringify(state), new Date().toISOString(), sessionId);
    const provider = new ScenarioProvider();
    provider.createClassroom = true;
    provider.omitDirectorLocationNeed = true;
    provider.locationWithoutRoutes = true;
    provider.intentResult = {
      intent: 'study',
      targetEntityIds: ['npc-emilie-vernier'],
      confidence: 0.95,
      ambiguity: null,
      backgroundNpcNeeds: [],
    };
    provider.storyDeclarations = [
      {
        kind: 'movement',
        description: '夏薇尔和埃米莉一路有说有笑来到教室，准备上课。',
        targetEntityIds: [state.player.id, 'npc-emilie-vernier'],
        targetLocationId: null,
        core: true,
      },
    ];
    provider.narrativeResponses = [
      `她们走进教室，在靠窗的位置放下书本。剧情节点0在本轮正文中依序展开。${'教室里的光线落在课桌上。'.repeat(100)}`,
    ];
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'story-classroom-preflight',
      playerText: '夏薇尔和埃米莉一路有说有笑来到教室，准备上课。',
      inputMode: 'story',
      freedom: 50,
      detail: 50,
    }).attempt;

    await new TurnOrchestrator(database, scenarioRegistry(provider)).run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id).status).toBe('completed');
    expect(provider.locationCalls).toBe(1);
    const classroom = listSessionLocationProfiles(
      database,
      sessionId,
      worldPackage.campaigns[0]!,
    ).find((profile) => profile.name === '圣维尔女子公学教室');
    expect(classroom).toMatchObject({
      source: 'generated',
      parentLocationId: 'saint-vire-campus',
      facilities: ['黑板', '课桌'],
    });
    expect(getGameState(database, sessionId)?.locationId).toBe(classroom?.id);
    expect(getLatestTurn(database, sessionId).resolution).toMatchObject({
      accepted: true,
      toLocationId: classroom?.id,
    });
    expect(getLatestTurn(database, sessionId).resolution.approvedLocationPath).toEqual([
      'saint-vire-campus',
      classroom?.id,
    ]);
    expect(getLatestTurn(database, sessionId).narration).toContain('教室');
    expect(
      database.client
        .prepare(
          'SELECT COUNT(*) AS count FROM session_location_connections WHERE session_id = ? AND (from_location_id = ? OR to_location_id = ?)',
        )
        .get(sessionId, classroom?.id, classroom?.id),
    ).toEqual({ count: 2 });
    database.close();
  });

  it('materializes a story cafeteria from deterministic extraction when the model omits mentions', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-story-cafeteria-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    const worldPackage = await loadWorldPackage(worldPath);
    importWorldPackage(database, worldPackage);
    const sessionId = createPlayableSession(database, {
      title: '剧情食堂提取测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000041',
    });
    initializeSessionCharacters(database, sessionId);
    const state = getGameState(database, sessionId)!;
    state.locationId = 'saint-vire-campus';
    state.player.locationId = 'saint-vire-campus';
    state.knownLocationIds = [...new Set([...state.knownLocationIds, 'saint-vire-campus'])];
    state.activeSceneCharacterIds = [state.player.id, 'npc-emilie-vernier'];
    database.client
      .prepare('UPDATE session_states SET state_json = ?, updated_at = ? WHERE session_id = ?')
      .run(JSON.stringify(state), new Date().toISOString(), sessionId);
    const provider = new ScenarioProvider();
    provider.createClassroom = true;
    provider.omitDirectorLocationNeed = true;
    provider.locationWithoutRoutes = true;
    provider.storyDeclarations = [
      {
        kind: 'movement',
        description: '夏薇尔和埃米莉一路有说有笑来到教室，准备上课。',
        targetEntityIds: [state.player.id, 'npc-emilie-vernier'],
        targetLocationId: null,
        core: true,
      },
    ];
    const first = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'story-classroom-first',
      playerText: '夏薇尔和埃米莉一路有说有笑来到教室，准备上课。',
      inputMode: 'story',
      freedom: 50,
      detail: 50,
    }).attempt;
    await new TurnOrchestrator(database, scenarioRegistry(provider)).run(sessionId, first.id);
    expect(getActionAttempt(database, sessionId, first.id).status).toBe('completed');

    const classroom = listSessionLocationProfiles(
      database,
      sessionId,
      worldPackage.campaigns[0]!,
    ).find((profile) => profile.name === '圣维尔女子公学教室');

    // 第二回合：模型漏报 unresolvedLocationMentions，由确定性提取兜底「学校食堂」。
    provider.createClassroom = false;
    provider.locationName = '圣维尔女子公学食堂';
    provider.locationAliases = ['学校食堂', '食堂'];
    provider.storyDeclarations = [
      {
        kind: 'movement',
        description: '夏薇尔与埃米莉一同前往学校食堂。',
        targetEntityIds: [state.player.id, 'npc-emilie-vernier'],
        targetLocationId: null,
        core: true,
      },
    ];
    const locationCallsBefore = provider.locationCalls;
    const second = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'story-cafeteria-extraction',
      playerText: '下课铃响起，夏薇尔与埃米莉一同前往学校食堂。',
      inputMode: 'story',
      freedom: 50,
      detail: 50,
    }).attempt;

    await new TurnOrchestrator(database, scenarioRegistry(provider)).run(sessionId, second.id);

    expect(getActionAttempt(database, sessionId, second.id).status).toBe('completed');
    expect(provider.locationCalls).toBe(locationCallsBefore + 1);
    const cafeteria = listSessionLocationProfiles(
      database,
      sessionId,
      worldPackage.campaigns[0]!,
    ).find((profile) => profile.name === '圣维尔女子公学食堂');
    expect(cafeteria).toMatchObject({
      source: 'generated',
      parentLocationId: 'saint-vire-campus',
    });
    expect(getGameState(database, sessionId)?.locationId).toBe(cafeteria?.id);
    expect(getLatestTurn(database, sessionId).resolution.approvedLocationPath).toEqual([
      classroom?.id,
      'saint-vire-campus',
      cafeteria?.id,
    ]);
    expect(
      getLatestTurn(database, sessionId).resolution.constraintFindings.every(
        (finding) => finding.accepted,
      ),
    ).toBe(true);
    expect(
      database.client
        .prepare(
          'SELECT COUNT(*) AS count FROM session_location_connections WHERE session_id = ? AND (from_location_id = ? OR to_location_id = ?)',
        )
        .get(sessionId, cafeteria?.id, cafeteria?.id),
    ).toEqual({ count: 2 });
    database.close();
  });

  it('binds a story movement to an existing location when the proposal name collides', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-story-location-collision-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    const worldPackage = await loadWorldPackage(worldPath);
    importWorldPackage(database, worldPackage);
    const sessionId = createPlayableSession(database, {
      title: '剧情地点撞名测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000042',
    });
    initializeSessionCharacters(database, sessionId);
    const state = getGameState(database, sessionId)!;
    state.locationId = 'saint-vire-campus';
    state.player.locationId = 'saint-vire-campus';
    state.knownLocationIds = [...new Set([...state.knownLocationIds, 'saint-vire-campus'])];
    database.client
      .prepare('UPDATE session_states SET state_json = ?, updated_at = ? WHERE session_id = ?')
      .run(JSON.stringify(state), new Date().toISOString(), sessionId);
    const provider = new ScenarioProvider();
    provider.createClassroom = true;
    provider.omitDirectorLocationNeed = true;
    provider.locationWithoutRoutes = true;
    provider.storyDeclarations = [
      {
        kind: 'movement',
        description: '夏薇尔和埃米莉来到教室。',
        targetEntityIds: [state.player.id],
        targetLocationId: null,
        core: true,
      },
    ];
    const first = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'story-classroom-for-collision',
      playerText: '夏薇尔和埃米莉来到教室。',
      inputMode: 'story',
      freedom: 50,
      detail: 50,
    }).attempt;
    await new TurnOrchestrator(database, scenarioRegistry(provider)).run(sessionId, first.id);
    const classroom = listSessionLocationProfiles(
      database,
      sessionId,
      worldPackage.campaigns[0]!,
    ).find((profile) => profile.name === '圣维尔女子公学教室');

    // 第二回合：提取出「第二自习室」需求，但地点模型返回了与教室撞名的提案。
    provider.createClassroom = false;
    provider.storyDeclarations = [
      {
        kind: 'movement',
        description: '夏薇尔前往第二自习室。',
        targetEntityIds: [state.player.id],
        targetLocationId: null,
        core: true,
      },
    ];
    const second = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'story-location-collision',
      playerText: '夏薇尔前往第二自习室。',
      inputMode: 'story',
      freedom: 50,
      detail: 50,
    }).attempt;
    await new TurnOrchestrator(database, scenarioRegistry(provider)).run(sessionId, second.id);

    expect(getActionAttempt(database, sessionId, second.id).status).toBe('completed');
    const profiles = listSessionLocationProfiles(database, sessionId, worldPackage.campaigns[0]!);
    expect(profiles.some((profile) => profile.name.includes('自习室'))).toBe(false);
    expect(profiles.filter((profile) => profile.name === '圣维尔女子公学教室')).toHaveLength(1);
    expect(
      getLatestTurn(database, sessionId).resolution.constraintFindings.every(
        (finding) => finding.accepted,
      ),
    ).toBe(true);
    expect(getGameState(database, sessionId)?.locationId).toBe(classroom?.id);
    database.close();
  });

  it('prioritizes player story location needs over director needs in the per-turn cap', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-story-location-priority-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    const worldPackage = await loadWorldPackage(worldPath);
    importWorldPackage(database, worldPackage);
    const sessionId = createPlayableSession(database, {
      title: '剧情地点优先级测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000043',
    });
    initializeSessionCharacters(database, sessionId);
    const state = getGameState(database, sessionId)!;
    state.locationId = 'saint-vire-campus';
    state.player.locationId = 'saint-vire-campus';
    state.knownLocationIds = [...new Set([...state.knownLocationIds, 'saint-vire-campus'])];
    database.client
      .prepare('UPDATE session_states SET state_json = ?, updated_at = ? WHERE session_id = ?')
      .run(JSON.stringify(state), new Date().toISOString(), sessionId);
    const provider = new ScenarioProvider();
    provider.locationWithoutRoutes = true;
    provider.locationName = '圣维尔女子公学食堂';
    provider.locationAliases = ['学校食堂', '食堂'];
    provider.extraDirectorLocationNeeds = [
      {
        temporaryLabel: '图书馆',
        suggestedName: '图书馆',
        storyFunction: '导演补充场景。',
        parentLocationId: 'saint-vire-campus',
        recurring: true,
        reason: '导演提议。',
        evidenceEntryIds: ['player-input-contract'],
      },
      {
        temporaryLabel: '医务室',
        suggestedName: '医务室',
        storyFunction: '导演补充场景。',
        parentLocationId: 'saint-vire-campus',
        recurring: true,
        reason: '导演提议。',
        evidenceEntryIds: ['player-input-contract'],
      },
    ];
    provider.storyDeclarations = [
      {
        kind: 'movement',
        description: '夏薇尔与埃米莉一同前往学校食堂。',
        targetEntityIds: [state.player.id],
        targetLocationId: null,
        core: true,
      },
    ];
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'story-location-priority',
      playerText: '下课铃响起，夏薇尔与埃米莉一同前往学校食堂。',
      inputMode: 'story',
      freedom: 50,
      detail: 50,
    }).attempt;

    await new TurnOrchestrator(database, scenarioRegistry(provider)).run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id).status).toBe('completed');
    // 玩家食堂需求 + 第一条导演需求进入建档；第二条导演需求被容量截断。
    expect(provider.locationCalls).toBe(2);
    const cafeteria = listSessionLocationProfiles(
      database,
      sessionId,
      worldPackage.campaigns[0]!,
    ).find((profile) => profile.name === '圣维尔女子公学食堂');
    expect(cafeteria).toMatchObject({ source: 'generated', parentLocationId: 'saint-vire-campus' });
    database.close();
  });

  it('accepts a non-core story movement once its destination is resolved', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-story-non-core-movement-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    const worldPackage = await loadWorldPackage(worldPath);
    importWorldPackage(database, worldPackage);
    const sessionId = createPlayableSession(database, {
      title: '非核心移动测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000044',
    });
    initializeSessionCharacters(database, sessionId);
    const state = getGameState(database, sessionId)!;
    state.locationId = 'saint-vire-campus';
    state.player.locationId = 'saint-vire-campus';
    state.knownLocationIds = [...new Set([...state.knownLocationIds, 'saint-vire-campus'])];
    database.client
      .prepare('UPDATE session_states SET state_json = ?, updated_at = ? WHERE session_id = ?')
      .run(JSON.stringify(state), new Date().toISOString(), sessionId);
    const provider = new ScenarioProvider();
    provider.locationWithoutRoutes = true;
    // The model intentionally returns the enclosing city instead of the
    // authoritative interactive parent. The orchestrator must repair this.
    provider.locationParentId = 'saint-vire-city';
    provider.locationNeedParentId = 'saint-vire-city';
    provider.locationName = '圣维尔女子公学宿舍';
    provider.locationAliases = ['宿舍'];
    provider.storyDeclarations = [
      {
        kind: 'public_event',
        description: '下课铃响起，课程结束。',
        targetEntityIds: [],
        targetLocationId: null,
        core: true,
      },
      {
        kind: 'movement',
        description: '她们顺路去宿舍。',
        targetEntityIds: [state.player.id],
        targetLocationId: null,
        core: false,
      },
    ];
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'story-non-core-movement',
      playerText: '下课铃响起，课程结束，她们顺路去宿舍。',
      inputMode: 'story',
      freedom: 50,
      detail: 50,
    }).attempt;

    await new TurnOrchestrator(database, scenarioRegistry(provider)).run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id).status).toBe('completed');
    const dormitory = listSessionLocationProfiles(
      database,
      sessionId,
      worldPackage.campaigns[0]!,
    ).find((profile) => profile.name === '圣维尔女子公学宿舍');
    expect(dormitory).toMatchObject({
      source: 'generated',
      parentLocationId: 'saint-vire-campus',
      areaId: 'saint-vire-academy',
      isGate: false,
    });
    expect(getGameState(database, sessionId)?.locationId).toBe(dormitory?.id);
    const movementFinding = getLatestTurn(database, sessionId).resolution.constraintFindings.find(
      (finding) => finding.declarationIndex === 1,
    );
    expect(movementFinding?.accepted).toBe(true);
    database.close();
  });

  it('blocks unresolved new locations with a location-specific failure before narration', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-story-location-failure-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    const worldPackage = await loadWorldPackage(worldPath);
    importWorldPackage(database, worldPackage);
    const sessionId = createPlayableSession(database, {
      title: '地点解析失败测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000032',
    });
    initializeSessionCharacters(database, sessionId);
    const provider = new ScenarioProvider();
    provider.createClassroom = true;
    provider.omitDirectorLocationNeed = true;
    provider.locationWithoutRoutes = true;
    provider.locationParentId = 'missing-location';
    provider.intentResult = {
      intent: 'study',
      targetEntityIds: ['npc-emilie-vernier'],
      confidence: 0.95,
      ambiguity: null,
      backgroundNpcNeeds: [],
    };
    provider.storyDeclarations = [
      {
        kind: 'movement',
        description: '夏薇尔和埃米莉来到教室。',
        targetEntityIds: ['character-xavielle-varenne', 'npc-emilie-vernier'],
        targetLocationId: null,
        core: true,
      },
    ];
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'story-location-failure',
      playerText: '夏薇尔和埃米莉来到教室。',
      inputMode: 'story',
    }).attempt;

    await new TurnOrchestrator(database, scenarioRegistry(provider)).run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id)).toMatchObject({
      status: 'retryable_failed',
      errorCode: 'location_resolution_failed',
    });
    expect(provider.textPrompts).toHaveLength(0);
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(0);
    expect(
      listSessionLocationProfiles(database, sessionId, worldPackage.campaigns[0]!),
    ).toHaveLength(worldPackage.campaigns[0]!.locations.length);
    expect(
      database.client
        .prepare('SELECT COUNT(*) AS count FROM turns WHERE session_id = ?')
        .get(sessionId),
    ).toEqual({ count: 0 });
    expect(() => getBlockedContinuityDraft(database, sessionId, attempt.id)).toThrow('没有可查看');
    database.close();
  });

  it('keeps a real unreachable known location rejected after deferred story validation', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-story-known-location-rejection-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '既有地点真实路线拒绝测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000033',
    });
    initializeSessionCharacters(database, sessionId);
    const initialLocationId = getGameState(database, sessionId)!.locationId;
    const provider = new ScenarioProvider();
    provider.intentResult = {
      intent: 'move',
      targetEntityIds: [],
      confidence: 0.95,
      ambiguity: null,
      backgroundNpcNeeds: [],
    };
    provider.storyDeclarations = [
      {
        kind: 'movement',
        description: '夏薇尔立即前往洛维涅王国这一地区节点。',
        targetEntityIds: ['character-xavielle-varenne'],
        targetLocationId: 'lauvigne-kingdom',
        core: true,
      },
    ];
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'story-known-location-unreachable',
      playerText: '夏薇尔立即前往洛维涅王国这一地区节点。',
      inputMode: 'story',
    }).attempt;

    await new TurnOrchestrator(database, scenarioRegistry(provider)).run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id).status).toBe('rejected');
    expect(provider.locationCalls).toBe(0);
    expect(getGameState(database, sessionId)?.locationId).toBe(initialLocationId);
    expect(getLatestTurn(database, sessionId).resolution).toMatchObject({
      accepted: false,
      failureKind: 'access',
      toLocationId: null,
      approvedLocationPath: [],
    });
    const rejectionFinding = getLatestTurn(database, sessionId).resolution.constraintFindings[0];
    expect(rejectionFinding?.accepted).toBe(false);
    expect(rejectionFinding?.description).toContain('缺少可达路线');
    database.close();
  });

  it('rewrites a sequel-only story draft and then covers the player story from its first beat', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-story-coverage-rewrite-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '剧情覆盖修正测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000021',
    });
    const provider = new ScenarioProvider();
    provider.storyDeclarations = [
      {
        kind: 'public_event',
        description: '夏薇尔下车。',
        targetEntityIds: [],
        targetLocationId: null,
        core: true,
      },
      {
        kind: 'public_event',
        description: '夏薇尔接受核验后走向门廊。',
        targetEntityIds: [],
        targetLocationId: null,
        core: true,
      },
    ];
    provider.narrativeResponses.push(
      `输入中的事情仿佛早已结束，此刻只剩下后续的影响。${'后续描写'.repeat(900)}`,
    );
    const registry = scenarioRegistry(provider);
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'story-coverage-rewrite',
      playerText: '夏薇尔下车接受核验，随后走向庄园门廊。',
      inputMode: 'story',
      freedom: 50,
      detail: 65,
    }).attempt;

    await new TurnOrchestrator(database, registry).run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id).status).toBe('completed');
    expect(provider.textPrompts).toHaveLength(2);
    expect(provider.textPrompts[0]).toContain('不是已经发生的前情');
    expect(provider.textPrompts[1]).toContain('自然叙事从头呈现玩家剧情节点0');
    const narration = getLatestTurn(database, sessionId).narration;
    expect(narration).toContain('剧情节点0在本轮正文中依序展开。');
    expect(narration).toContain('剧情节点1在本轮正文中依序展开。');
    expect(narration.indexOf('剧情节点0')).toBeLessThan(narration.indexOf('剧情节点1'));
    database.close();
  });

  it('blocks a story atomically when both drafts omit an accepted story beat', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-story-coverage-block-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '剧情覆盖阻断测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000022',
    });
    const provider = new ScenarioProvider();
    const sequelOnly = `正文只从玩家所写剧情之后开始。${'后续影响'.repeat(900)}`;
    provider.narrativeResponses.push(sequelOnly, sequelOnly);
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'story-coverage-block',
      playerText: '夏薇尔下车接受核验。',
      inputMode: 'story',
      freedom: 50,
      detail: 65,
    }).attempt;

    await new TurnOrchestrator(database, scenarioRegistry(provider)).run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id)).toMatchObject({
      status: 'retryable_failed',
      errorCode: 'story_directive_not_narrated',
    });
    expect(getBlockedContinuityDraft(database, sessionId, attempt.id)).toMatchObject({
      narration: sequelOnly,
      hardConflicts: [expect.stringContaining('story_directive_omission')],
    });
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(0);
    expect(
      database.client
        .prepare('SELECT COUNT(*) AS count FROM turns WHERE session_id = ?')
        .get(sessionId),
    ).toEqual({ count: 0 });
    database.close();
  });

  it('allows an omitted low-impact action without rewriting or blocking the turn', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-story-coverage-low-risk-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '低影响剧情覆盖测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000022',
    });
    const provider = new ScenarioProvider();
    provider.storyDeclarations = [
      {
        kind: 'character_action',
        description: '夏薇尔重新拿起勺子并想了想。',
        targetEntityIds: [],
        targetLocationId: null,
        core: true,
      },
    ];
    provider.narrativeResponses.push(
      `窗外的风掠过庭院，餐桌边的谈话自然转向了下午的安排。${'场景描写'.repeat(300)}`,
    );
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'story-coverage-low-risk',
      playerText: '夏薇尔重新拿起勺子并想了想。',
      inputMode: 'story',
      freedom: 50,
      detail: 65,
    }).attempt;

    await new TurnOrchestrator(database, scenarioRegistry(provider)).run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id).status).toBe('completed');
    expect(provider.textPrompts).toHaveLength(1);
    expect(() => getBlockedContinuityDraft(database, sessionId, attempt.id)).toThrow(
      '该行动没有可查看的连续性阻止草稿',
    );
    database.close();
  });

  it('accepts a complete rewrite above the hard floor and blocks a second severely short draft', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-narrative-length-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '正文长度质量门测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000023',
    });
    const provider = new ScenarioProvider();
    provider.narrativeResponses.push('短文', '完整替换正文'.repeat(100));
    const orchestrator = new TurnOrchestrator(database, scenarioRegistry(provider));
    const accepted = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'length-above-hard-floor',
      playerText: '我观察前庭与门廊。',
      inputMode: 'action',
      freedom: 50,
      detail: 65,
    }).attempt;

    await orchestrator.run(sessionId, accepted.id);

    expect(getActionAttempt(database, sessionId, accepted.id).status).toBe('completed');
    expect(provider.textPrompts[1]).toContain('返回一份从头重写的完整替换正文');
    expect(provider.textPrompts[1]).toContain('不得从候选末尾继续写');
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(1);

    provider.narrativeResponses.push('短文', '仍然太短');
    const rejected = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'length-below-hard-floor',
      playerText: '我继续观察门廊。',
      inputMode: 'action',
      freedom: 50,
      detail: 65,
    }).attempt;

    await orchestrator.run(sessionId, rejected.id);

    expect(getActionAttempt(database, sessionId, rejected.id)).toMatchObject({
      status: 'retryable_failed',
      errorCode: 'narrative_too_short',
    });
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(1);
    expect(
      database.client
        .prepare('SELECT COUNT(*) AS count FROM turns WHERE session_id = ?')
        .get(sessionId),
    ).toEqual({ count: 1 });
    database.close();
  });

  it('uses a lightweight profile for a campaign supporting NPC without a full dossier', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-supporting-profile-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '普通NPC测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000011',
    });
    initializeSessionCharacters(database, sessionId);
    const dossier = getCharacterDossierManifest(database, sessionId, 'npc-beatrice-mont');
    expect(dossier).toMatchObject({
      displayName: '贝娅特丽丝·蒙特',
      roleLabel: '末席办公室主任秘书',
    });
    database.client
      .prepare(
        "UPDATE session_characters SET encountered_at_turn = 1, attitude_band = '礼貌' WHERE session_id = ? AND character_id = 'npc-beatrice-mont'",
      )
      .run(sessionId);
    expect(listPlayerCharacters(database, sessionId).characters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          characterId: 'npc-beatrice-mont',
          profileLevel: 'lightweight',
          tier: 'supporting',
        }),
      ]),
    );
    database.close();
  });

  it('requests clarification without consuming a turn or invoking downstream models', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-clarification-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '澄清测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000011',
    });
    const provider = new ScenarioProvider();
    provider.intentResult = {
      intent: 'clarify',
      targetEntityIds: [],
      confidence: 0.5,
      ambiguity: '请说明你想处理文件还是处理公务。',
      backgroundNpcNeeds: [],
    };
    const registry = {
      providerFor: () => Promise.resolve(provider),
      limitsFor: () =>
        Promise.resolve({ model: 'scenario', contextWindow: 128000, maxOutputTokens: 4096 }),
    } as unknown as ModelProviderRegistry;
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'clarification',
      playerText: '我想先处理一下这个。',
    }).attempt;

    await new TurnOrchestrator(database, registry).run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id)).toMatchObject({
      status: 'clarification_required',
      errorCode: 'intent_clarification_required',
      errorDetail: '请说明你想处理文件还是处理公务。',
    });
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(0);
    expect(
      database.client
        .prepare('SELECT COUNT(*) AS count FROM turns WHERE session_id = ?')
        .get(sessionId),
    ).toEqual({ count: 0 });
    expect(provider.structuredPrompts).toHaveLength(1);
    expect(provider.textPrompts).toHaveLength(0);
    database.close();
  });

  it('does not block a story turn when the protagonist is omitted from the model catalog', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-story-protagonist-catalog-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    const worldPackage = await loadWorldPackage(worldPath);
    importWorldPackage(database, worldPackage);
    const sessionId = createPlayableSession(database, {
      title: '主角目录回归测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000011',
    });
    initializeSessionCharacters(database, sessionId);
    const state = getGameState(database, sessionId)!;
    const provider = new ScenarioProvider();
    provider.intentResult = {
      intent: 'clarify',
      targetEntityIds: [],
      confidence: 0.45,
      ambiguity: '夏薇尔未出现在已知人物列表中，无法为其匹配实体ID。',
      backgroundNpcNeeds: [],
    };
    provider.storyDeclarations = [
      {
        kind: 'character_action',
        description: '夏薇尔在前庭检查随身文件。',
        targetEntityIds: [state.player.id],
        targetLocationId: null,
        core: true,
      },
    ];
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'story-protagonist-catalog',
      playerText: '夏薇尔在前庭检查随身文件。',
      inputMode: 'story',
      freedom: 50,
      detail: 50,
    }).attempt;

    await new TurnOrchestrator(database, scenarioRegistry(provider)).run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id).status).toBe('completed');
    expect(getLatestTurn(database, sessionId).narration).toBeTruthy();
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(1);
    database.close();
  });

  it('supports an anonymous background conversation without persistent NPC data or voice blocking', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-background-npc-action-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '背景人物行动测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000031',
    });
    const profilesBefore = listSessionCharacterProfiles(database, sessionId).length;
    const provider = new ScenarioProvider();
    provider.intentResult = {
      intent: 'talk',
      targetEntityIds: [],
      confidence: 0.98,
      ambiguity: null,
      backgroundNpcNeeds: [
        {
          roleLabel: '门房',
          group: false,
          sceneFunction: '守住庄园入口',
          dialoguePurpose: '回答主角关于登记处的一句询问',
          evidenceEntryIds: ['player-input-contract'],
        },
      ],
    };
    provider.backgroundVoiceConflicts = true;
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'background-door-guard',
      playerText: '我向门房询问一句，登记处该往哪边走？',
      inputMode: 'action',
      freedom: 40,
      detail: 30,
    }).attempt;

    await new TurnOrchestrator(database, scenarioRegistry(provider)).run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id).status).toBe('completed');
    expect(getLatestTurn(database, sessionId).resolution.targetEntityIds).toEqual([]);
    expect(listSessionCharacterProfiles(database, sessionId)).toHaveLength(profilesBefore);
    expect(
      Object.keys(getGameState(database, sessionId)!.entities).some((id) =>
        id.startsWith('npc-background:'),
      ),
    ).toBe(false);
    const narrativeRow = database.client
      .prepare(
        `SELECT nv.context_manifest_json AS contextManifestJson
         FROM narrative_versions nv JOIN turns t ON t.id = nv.turn_id
         WHERE t.session_id = ? AND nv.selected = 1`,
      )
      .get(sessionId) as { contextManifestJson: string };
    expect(narrativeRow.contextManifestJson).toContain('npc-background:');
    expect(narrativeRow.contextManifestJson).toContain('不得补姓名');
    expect(narrativeRow.contextManifestJson).toContain('npc-voice-plan');
    expect(provider.textPrompts).toHaveLength(2);
    expect(
      database.client
        .prepare(
          `SELECT COUNT(*) AS count FROM character_relationships WHERE session_id = ? AND (source_character_id LIKE 'npc-background:%' OR target_character_id LIKE 'npc-background:%')`,
        )
        .get(sessionId),
    ).toEqual({ count: 0 });
    database.close();
  });

  it('restores sealed checkpoints and creates an independent historical branch', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-timeline-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const profileId = '00000000-0000-4000-8000-000000000009';
    const sessionId = createPlayableSession(database, {
      title: '时间线测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: profileId,
    });
    initializeSessionCharacters(database, sessionId);
    const provider = new ScenarioProvider();
    const registry = {
      providerFor: () => Promise.resolve(provider),
      limitsFor: () =>
        Promise.resolve({ model: 'scenario', contextWindow: 128000, maxOutputTokens: 4096 }),
    } as unknown as ModelProviderRegistry;
    const orchestrator = new TurnOrchestrator(database, registry);
    const firstAttempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'timeline-first',
      playerText: '观察前庭。',
    }).attempt;
    await orchestrator.run(sessionId, firstAttempt.id);
    const firstTurn = getLatestTurn(database, sessionId);
    const firstMemoryAt = new Date().toISOString();
    createMemoryRecord(database, {
      id: 'first-turn-memory',
      sessionId,
      layer: 'episodic',
      kind: 'event',
      truthStatus: 'established',
      visibility: 'protagonist',
      title: '第一回合记忆',
      summary: '可以成为历史分支锚点。',
      content: '可以成为历史分支锚点。',
      importance: 3,
      entityIds: [],
      locationIds: [],
      plotIds: [],
      tags: [],
      knownBy: ['character-xavielle-varenne'],
      sourceTurnId: firstTurn.turnId,
      sourceTurnSequence: 1,
      stateRevision: 1,
      supersededById: null,
      createdAt: firstMemoryAt,
      updatedAt: firstMemoryAt,
    });
    saveCharacterEvent(database, {
      id: '00000000-0000-4000-8000-000000000091',
      sessionId,
      turnSequence: 1,
      participantIds: ['character-xavielle-varenne', 'character-xavielle-varenne'],
      locationId: 'aubetoile-front-court',
      worldTime: '序章第一日',
      kind: 'observation',
      summary: '夏薇尔记录了前庭的登记情况。',
      relationshipIds: [],
      questIds: [],
      plotIds: [],
      factIds: [],
      visibility: 'protagonist',
      knownBy: ['character-xavielle-varenne'],
      evidenceIds: [firstTurn.turnId],
      dedupeKey: 'timeline-first-character-event',
      sourceTurnId: firstTurn.turnId,
    });
    refreshSessionCheckpoint(database, sessionId, 1, true);
    const secondAttempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'timeline-second',
      playerText: '继续等待核验。',
    }).attempt;
    await orchestrator.run(sessionId, secondAttempt.id);
    const secondTurn = getLatestTurn(database, sessionId);
    const now = new Date().toISOString();
    createMemoryRecord(database, {
      id: 'timeline-memory',
      sessionId,
      layer: 'episodic',
      kind: 'event',
      truthStatus: 'established',
      visibility: 'protagonist',
      title: '第二回合记忆',
      summary: '只应存在于第二回合以后。',
      content: '只应存在于第二回合以后。',
      importance: 3,
      entityIds: [],
      locationIds: [],
      plotIds: [],
      tags: [],
      knownBy: ['character-xavielle-varenne'],
      sourceTurnId: secondTurn.turnId,
      sourceTurnSequence: 2,
      stateRevision: 2,
      supersededById: null,
      createdAt: now,
      updatedAt: now,
    });
    refreshSessionCheckpoint(database, sessionId, 2, true);

    const branch = createSessionBranch(
      database,
      sessionId,
      {
        idempotencyKey: 'timeline-branch',
        anchor: { type: 'memory', id: 'first-turn-memory' },
        title: '第一回合分支',
        modelProfileId: profileId,
        view: 'player',
      },
      false,
    );
    expect(getGameState(database, branch.sessionId)?.worldTime.turn).toBe(1);
    expect(getLatestTurn(database, branch.sessionId).sequence).toBe(1);
    expect(
      database.client
        .prepare(
          `SELECT title FROM memory_records WHERE session_id = ? AND source_turn_sequence = 1`,
        )
        .get(branch.sessionId),
    ).toMatchObject({ title: '第一回合记忆' });
    expect(listCharacterEvents(database, branch.sessionId)).toMatchObject([
      {
        summary: '夏薇尔记录了前庭的登记情况。',
        sourceTurnId: getLatestTurn(database, branch.sessionId).turnId,
      },
    ]);
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(2);

    const availability = getUndoAvailability(database, sessionId);
    expect(availability).toMatchObject({ available: true, kind: 'formal_turn' });
    undoSession(database, sessionId, {
      idempotencyKey: 'timeline-undo',
      expectedRevision: 2,
      resultType: 'formal_turn',
      resultId: secondTurn.turnId,
    });
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(1);
    expect(getLatestTurn(database, sessionId).turnId).toBe(firstTurn.turnId);
    expect(
      database.client.prepare('SELECT id FROM memory_records WHERE id = ?').get('timeline-memory'),
    ).toBeUndefined();
    expect(getGameState(database, branch.sessionId)?.worldTime.turn).toBe(1);
    database.close();
  });

  it('commits a validated turn exactly once and keeps model failure outside state', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '测试存档',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000002',
    });
    const provider = new ScenarioProvider();
    const registry = {
      providerFor: () => Promise.resolve(provider),
      limitsFor: () =>
        Promise.resolve({ model: 'scenario', contextWindow: 128000, maxOutputTokens: 4096 }),
    } as unknown as ModelProviderRegistry;
    const orchestrator = new TurnOrchestrator(database, registry);

    const first = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'first',
      playerText: '我观察前庭与门廊。',
    }).attempt;
    await orchestrator.run(sessionId, first.id);
    expect(getActionAttempt(database, sessionId, first.id).status).toBe('completed');
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(1);
    expect(getAttemptDiagnostics(database, sessionId, first.id).calls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: 'narrative',
          status: 'completed',
          finishReason: 'stop',
          returnedFields: ['text'],
        }),
      ]),
    );

    provider.failNarrative = true;
    const failed = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'second',
      playerText: '我继续观察门廊。',
    }).attempt;
    await orchestrator.run(sessionId, failed.id);
    expect(getActionAttempt(database, sessionId, failed.id).status).toBe('retryable_failed');
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(1);
    const failedDiagnostics = getAttemptDiagnostics(database, sessionId, failed.id);
    expect(failedDiagnostics.errorCode).toBe('service_unavailable');
    const narrativeFailure = failedDiagnostics.calls.find((call) => call.role === 'narrative');
    expect(narrativeFailure).toMatchObject({
      status: 'failed',
      errorCode: 'service_unavailable',
      errorDetail: '模拟叙事服务不可用。',
      failureClass: 'model_transport',
    });
    expect(narrativeFailure?.upstreamMessage).toBe('scenario gateway failed');
    expect(narrativeFailure?.statusCode).toBe(500);
    expect(narrativeFailure?.provider).toBe('scenario');
    expect(narrativeFailure?.inputTokenEstimate).toBeGreaterThan(0);
    expect(getUndoAvailability(database, sessionId)).toMatchObject({
      available: true,
      kind: 'failed_attempt',
      resultId: failed.id,
    });
    undoSession(database, sessionId, {
      idempotencyKey: 'discard-failed-attempt',
      expectedRevision: 1,
      resultType: 'failed_attempt',
      resultId: failed.id,
    });
    expect(() => getActionAttempt(database, sessionId, failed.id)).toThrow('不存在');
    expect(
      database.client
        .prepare('SELECT COUNT(*) AS count FROM model_call_records WHERE attempt_id = ?')
        .get(failed.id),
    ).toMatchObject({ count: 0 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    database.close();
  });

  it('stops before state changes when an intent model lacks structured output capability', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-capability-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '结构化能力测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000003',
    });
    const provider = new ScenarioProvider();
    provider.capabilities.structuredGeneration = false;
    const registry = {
      providerFor: () => Promise.resolve(provider),
      limitsFor: () =>
        Promise.resolve({ model: 'scenario', contextWindow: 128000, maxOutputTokens: 4096 }),
    } as unknown as ModelProviderRegistry;
    const orchestrator = new TurnOrchestrator(database, registry);
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'unsupported-intent',
      playerText: '我轻轻敲了两下栏杆。',
    }).attempt;

    await orchestrator.run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id)).toMatchObject({
      status: 'retryable_failed',
      errorCode: 'structured_output_unsupported',
    });
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(0);
    expect(getAttemptDiagnostics(database, sessionId, attempt.id).calls).toEqual([
      expect.objectContaining({
        role: 'intent',
        status: 'failed',
        errorCode: 'structured_output_unsupported',
      }),
    ]);
    database.close();
  });

  it('repairs malformed npc_voice structured output once without rerunning prior stages', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-npc-voice-repair-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: 'NPC人格结构化修复测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000054',
    });
    initializeSessionCharacters(database, sessionId);
    const state = getGameState(database, sessionId)!;
    state.activeSceneCharacterIds = [state.player.id, 'character-moreland-ainsworth'];
    database.client
      .prepare('UPDATE session_states SET state_json = ?, updated_at = ? WHERE session_id = ?')
      .run(JSON.stringify(state), new Date().toISOString(), sessionId);
    const provider = new ScenarioProvider();
    provider.failNextNpcVoiceStructured = true;
    provider.intentResult = {
      intent: 'observe',
      targetEntityIds: [],
      confidence: 0.95,
      ambiguity: null,
      backgroundNpcNeeds: [],
    };
    const orchestrator = new TurnOrchestrator(database, scenarioRegistry(provider));
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'npc-voice-repair',
      playerText: '我观察前庭里莫尔兰德的神情。',
    }).attempt;

    await orchestrator.run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id).status).toBe('completed');
    const diagnostics = getAttemptDiagnostics(database, sessionId, attempt.id);
    const npcVoiceCalls = diagnostics.calls.filter((call) => call.role === 'npc_voice');
    expect(npcVoiceCalls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          status: 'failed',
          errorCode: 'invalid_response',
          failureClass: 'model_output',
        }),
        expect.objectContaining({ status: 'completed' }),
      ]),
    );
    expect(provider.npcVoicePlanModes).toEqual(['auto', 'prompt']);
    database.close();
  });

  it('retains a non-canonical draft for explicit viewing after a hard continuity conflict', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-continuity-draft-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '连续性草稿测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000010',
    });
    const provider = new ScenarioProvider();
    provider.continuityConflicts = ['角色提前知道了尚未公开的档案内容。'];
    const registry = {
      providerFor: () => Promise.resolve(provider),
      limitsFor: () =>
        Promise.resolve({ model: 'scenario', contextWindow: 128000, maxOutputTokens: 4096 }),
    } as unknown as ModelProviderRegistry;
    const orchestrator = new TurnOrchestrator(database, registry);
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'continuity-conflict',
      playerText: '我观察前庭。',
    }).attempt;

    await orchestrator.run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id)).toMatchObject({
      status: 'retryable_failed',
      errorCode: 'continuity_conflict',
    });
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(0);
    const blockedDraft = getBlockedContinuityDraft(database, sessionId, attempt.id);
    expect(blockedDraft.narration).toContain(
      '晨星庄园的前庭在薄雾中显出严谨的秩序，核验人员等待着夏薇尔的文书。',
    );
    expect(blockedDraft).toMatchObject({
      hardConflicts: [
        '[knowledge_boundary_violation] 角色提前知道了尚未公开的档案内容。（正文：“核验人员等待着夏薇尔的文书。”；证据：canonical-facts）',
      ],
    });

    resetAttemptForRetry(database, sessionId, attempt.id);
    expect(() => getBlockedContinuityDraft(database, sessionId, attempt.id)).toThrow('没有可查看');
    database.close();
  });

  it('blocks the turn without canonical state changes after repeated NPC voice drift', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-npc-voice-draft-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: 'NPC人格漂移阻断测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000012',
    });
    initializeSessionCharacters(database, sessionId);
    const state = getGameState(database, sessionId)!;
    const characterId = 'character-moreland-ainsworth';
    state.activeSceneCharacterIds = [state.player.id, characterId];
    database.client
      .prepare('UPDATE session_states SET state_json = ?, updated_at = ? WHERE session_id = ?')
      .run(JSON.stringify(state), new Date().toISOString(), sessionId);
    const provider = new ScenarioProvider();
    provider.intentResult = {
      intent: 'talk',
      targetEntityIds: [characterId],
      confidence: 0.95,
      ambiguity: null,
      backgroundNpcNeeds: [],
    };
    provider.voiceConflicts = true;
    const registry = {
      providerFor: () => Promise.resolve(provider),
      limitsFor: () =>
        Promise.resolve({ model: 'scenario', contextWindow: 128000, maxOutputTokens: 4096 }),
    } as unknown as ModelProviderRegistry;
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'npc-voice-conflict',
      playerText: '我请莫尔兰德说明核验规则。',
    }).attempt;

    await new TurnOrchestrator(database, registry).run(sessionId, attempt.id);

    const failedAttempt = getActionAttempt(database, sessionId, attempt.id);
    expect(failedAttempt).toMatchObject({
      status: 'retryable_failed',
      errorCode: 'npc_voice_consistency_conflict',
    });
    expect(failedAttempt.errorDetail).toContain('莫尔兰德·安斯沃斯');
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(0);
    expect(
      database.client
        .prepare('SELECT COUNT(*) AS count FROM turns WHERE session_id = ?')
        .get(sessionId),
    ).toEqual({ count: 0 });
    expect(getBlockedContinuityDraft(database, sessionId, attempt.id)).toMatchObject({
      hardConflicts: ['[speech_style_drift] 莫尔兰德的表达没有遵守专属语言指纹。'],
    });
    expect(provider.textPrompts).toHaveLength(2);
    database.close();
  });

  it('allows an uncorroborated formal NPC relationship stance advisory after one rewrite', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-npc-relationship-advisory-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '好友调侃关系误报回归测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000021',
    });
    initializeSessionCharacters(database, sessionId);
    const characterId = 'npc-emilie-vernier';
    const relationshipId = '00000000-0000-4000-8000-000000000211';
    const state = getGameState(database, sessionId)!;
    state.activeSceneCharacterIds = [state.player.id, characterId];
    database.client
      .prepare('UPDATE session_states SET state_json = ?, updated_at = ? WHERE session_id = ?')
      .run(JSON.stringify(state), new Date().toISOString(), sessionId);
    upsertCharacterRelationship(database, {
      id: relationshipId,
      sessionId,
      sourceCharacterId: characterId,
      targetCharacterId: state.player.id,
      kind: 'friendship',
      bidirectional: true,
      publicLabel: '平等同窗好友',
      closeness: 65,
      trust: 60,
      tension: 0,
      influence: 0,
      responsibility: 0,
      facts: ['埃米莉可以轻快调侃夏薇尔的新制服和身份变化。'],
      visibility: 'protagonist',
      knownBy: [state.player.id],
      evidenceIds: ['relationship-test'],
      startedTurn: 0,
      endedTurn: null,
      lastChangedTurn: 0,
      lastEventId: null,
    });
    const provider = new ScenarioProvider();
    provider.intentResult = {
      intent: 'talk',
      targetEntityIds: [characterId],
      confidence: 0.95,
      ambiguity: null,
      backgroundNpcNeeds: [],
    };
    provider.voiceConsistencyFindings = [
      {
        category: 'relationship_stance_error',
        characterIds: [characterId],
        severity: 'blocking',
        confidence: 0.96,
        relationshipIds: [relationshipId],
        message: '将好友评价身份变化误解为身份仰视。',
        narrationQuote: '核验人员等待着夏薇尔的文书。',
        evidenceEntryIds: [`npc-canon:${characterId}`],
      },
    ];
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'npc-relationship-advisory',
      playerText: '我与埃米莉谈起新制服。',
    }).attempt;

    await new TurnOrchestrator(database, scenarioRegistry(provider)).run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id).status).toBe('completed');
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(1);
    expect(provider.textPrompts).toHaveLength(2);
    const contextRow = database.client
      .prepare(
        `SELECT narrative_versions.context_manifest_json AS context
         FROM narrative_versions
         JOIN turns ON turns.id = narrative_versions.turn_id
         WHERE turns.session_id = ? AND narrative_versions.selected = 1
         ORDER BY turns.sequence DESC LIMIT 1`,
      )
      .get(sessionId) as { context: string };
    expect(contextRow.context).toContain('advisory_allowed');
    expect(contextRow.context).toContain('relationship_stance_error');
    database.close();
  });

  it('atomically blocks a relationship stance conflict corroborated by the authority checker', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-npc-relationship-hard-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '权威关系交叉复核测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000022',
    });
    initializeSessionCharacters(database, sessionId);
    const characterId = 'npc-emilie-vernier';
    const relationshipId = '00000000-0000-4000-8000-000000000212';
    const state = getGameState(database, sessionId)!;
    state.activeSceneCharacterIds = [state.player.id, characterId];
    database.client
      .prepare('UPDATE session_states SET state_json = ?, updated_at = ? WHERE session_id = ?')
      .run(JSON.stringify(state), new Date().toISOString(), sessionId);
    upsertCharacterRelationship(database, {
      id: relationshipId,
      sessionId,
      sourceCharacterId: characterId,
      targetCharacterId: state.player.id,
      kind: 'friendship',
      bidirectional: true,
      publicLabel: '平等同窗好友',
      closeness: 65,
      trust: 60,
      tension: 0,
      influence: 0,
      responsibility: 0,
      facts: ['双方确认彼此是平等好友。'],
      visibility: 'protagonist',
      knownBy: [state.player.id],
      evidenceIds: ['relationship-test'],
      startedTurn: 0,
      endedTurn: null,
      lastChangedTurn: 0,
      lastEventId: null,
    });
    const sharedFinding = {
      characterIds: [characterId],
      relationshipIds: [relationshipId],
      narrationQuote: '核验人员等待着夏薇尔的文书。',
      evidenceEntryIds: [`npc-canon:${characterId}`],
    };
    const provider = new ScenarioProvider();
    provider.intentResult = {
      intent: 'talk',
      targetEntityIds: [characterId],
      confidence: 0.95,
      ambiguity: null,
      backgroundNpcNeeds: [],
    };
    provider.npcConsistencyFindings = [
      {
        ...sharedFinding,
        category: 'relationship_contradiction',
        message: '正文明确否认权威好友关系。',
      },
    ];
    provider.voiceConsistencyFindings = [
      {
        ...sharedFinding,
        category: 'relationship_stance_error',
        severity: 'blocking',
        confidence: 0.98,
        message: '人物持续改用上下级身份并否认好友关系。',
      },
    ];
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'npc-relationship-hard',
      playerText: '我与埃米莉确认彼此仍是朋友。',
    }).attempt;

    await new TurnOrchestrator(database, scenarioRegistry(provider)).run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id)).toMatchObject({
      status: 'retryable_failed',
      errorCode: 'npc_consistency_conflict',
    });
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(0);
    expect(
      database.client
        .prepare('SELECT COUNT(*) AS count FROM turns WHERE session_id = ?')
        .get(sessionId),
    ).toEqual({ count: 0 });
    expect(provider.textPrompts).toHaveLength(2);
    database.close();
  });

  it('reruns every checker after the single aggregated narrative rewrite', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-unified-revalidation-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '统一复检回归测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000023',
    });
    initializeSessionCharacters(database, sessionId);
    const characterId = 'character-moreland-ainsworth';
    const state = getGameState(database, sessionId)!;
    state.activeSceneCharacterIds = [state.player.id, characterId];
    database.client
      .prepare('UPDATE session_states SET state_json = ?, updated_at = ? WHERE session_id = ?')
      .run(JSON.stringify(state), new Date().toISOString(), sessionId);
    const provider = new ScenarioProvider();
    provider.intentResult = {
      intent: 'talk',
      targetEntityIds: [characterId],
      confidence: 0.95,
      ambiguity: null,
      backgroundNpcNeeds: [],
    };
    provider.voiceConsistencyFindings = [
      {
        category: 'speech_style_drift',
        characterIds: [characterId],
        severity: 'advisory',
        confidence: 0.6,
        message: '建议调整措辞。',
        narrationQuote: '核验人员等待着夏薇尔的文书。',
        evidenceEntryIds: [`npc-canon:${characterId}`],
      },
    ];
    provider.npcConsistencyResponses = [
      [],
      [
        {
          category: 'identity_contradiction',
          characterIds: [characterId],
          message: '修订正文新引入了与权威身份矛盾的描述。',
          narrationQuote: '核验人员等待着夏薇尔的文书。',
          evidenceEntryIds: [`npc-canon:${characterId}`],
        },
      ],
    ];
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'unified-revalidation',
      playerText: '我请莫尔兰德说明核验规则。',
    }).attempt;

    await new TurnOrchestrator(database, scenarioRegistry(provider)).run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id)).toMatchObject({
      status: 'retryable_failed',
      errorCode: 'npc_consistency_conflict',
    });
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(0);
    expect(provider.npcConsistencyChecks).toBe(2);
    expect(provider.textPrompts).toHaveLength(2);
    database.close();
  });

  it('creates a dynamic NPC through the voice chain without exposing private profile data', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-dynamic-npc-voice-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '动态NPC人格链测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000017',
    });
    const provider = new ScenarioProvider();
    provider.createDynamicNpc = true;
    provider.intentResult = {
      intent: 'clarify',
      targetEntityIds: [],
      confidence: 0.45,
      ambiguity: '艾玛未出现在已知人物目录中，无法匹配实体ID。',
      backgroundNpcNeeds: [],
    };
    provider.storyDeclarations = [
      {
        kind: 'entity_introduction',
        description: '一名叫艾玛的抄写员来到前庭，负责登记来访文件。',
        targetEntityIds: [],
        targetLocationId: null,
        core: true,
      },
    ];
    const registry = {
      providerFor: () => Promise.resolve(provider),
      limitsFor: () =>
        Promise.resolve({ model: 'scenario', contextWindow: 128000, maxOutputTokens: 4096 }),
    } as unknown as ModelProviderRegistry;
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'dynamic-npc-success',
      playerText: '一名叫艾玛的抄写员来到前庭，负责登记来访文件。',
      inputMode: 'story',
      freedom: 50,
    }).attempt;

    await new TurnOrchestrator(database, registry).run(sessionId, attempt.id);

    const generated = listSessionCharacterProfiles(database, sessionId).find(
      (profile) => profile.source === 'generated',
    );
    expect(generated).toMatchObject({
      displayName: '艾玛·勒费弗尔',
      privateBackground: ScenarioProvider.dynamicNpcPrivateMarker,
    });
    expect(getActionAttempt(database, sessionId, attempt.id).status).toBe('completed');
    expect(getGameState(database, sessionId)?.entities[generated!.characterId]).toMatchObject({
      name: '艾玛·勒费弗尔',
      attributes: { generated: true },
    });
    expect(listNotifications(database, sessionId).items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'character_created', entityId: generated!.characterId }),
      ]),
    );
    const modelPrompts = [...provider.textPrompts, ...provider.structuredPrompts].join('\n');
    expect(modelPrompts).toContain(`npc-canon:${generated!.characterId}`);
    expect(modelPrompts).toContain('低声、短句，先说页码再说结论');
    expect(modelPrompts).not.toContain(ScenarioProvider.dynamicNpcPrivateMarker);
    const narrativeRow = database.client
      .prepare(
        `SELECT nv.context_manifest_json AS contextManifestJson, nv.narration
         FROM narrative_versions nv JOIN turns t ON t.id = nv.turn_id
         WHERE t.session_id = ? AND nv.selected = 1`,
      )
      .get(sessionId) as { contextManifestJson: string; narration: string };
    expect(narrativeRow.contextManifestJson).toContain(`npc-canon:${generated!.characterId}`);
    expect(narrativeRow.contextManifestJson).not.toContain('generated-character:');
    expect(narrativeRow.contextManifestJson).not.toContain(
      ScenarioProvider.dynamicNpcPrivateMarker,
    );
    expect(narrativeRow.narration).not.toContain(ScenarioProvider.dynamicNpcPrivateMarker);
    database.close();
  });

  it('rolls back a dynamic NPC when npc_voice omits its performance cue', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-dynamic-npc-rollback-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '动态NPC人格失败回滚测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000018',
    });
    const provider = new ScenarioProvider();
    provider.createDynamicNpc = true;
    provider.omitGeneratedVoiceCue = true;
    const registry = {
      providerFor: () => Promise.resolve(provider),
      limitsFor: () =>
        Promise.resolve({ model: 'scenario', contextWindow: 128000, maxOutputTokens: 4096 }),
    } as unknown as ModelProviderRegistry;
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'dynamic-npc-voice-invalid',
      playerText: '一名叫艾玛的抄写员来到前庭，负责登记来访文件。',
      inputMode: 'story',
      freedom: 50,
    }).attempt;

    await new TurnOrchestrator(database, registry).run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id)).toMatchObject({
      status: 'retryable_failed',
      errorCode: 'npc_voice_invalid_plan',
    });
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(0);
    expect(
      Object.keys(getGameState(database, sessionId)?.entities ?? {}).some((id) =>
        id.startsWith('generated-'),
      ),
    ).toBe(false);
    expect(
      listSessionCharacterProfiles(database, sessionId).some(
        (profile) => profile.source === 'generated',
      ),
    ).toBe(false);
    expect(listNotifications(database, sessionId).items).toHaveLength(0);
    expect(listCharacterEvents(database, sessionId, undefined, true)).toHaveLength(0);
    expect(
      database.client
        .prepare(
          "SELECT COUNT(*) AS count FROM session_characters WHERE session_id = ? AND character_id LIKE 'generated-%'",
        )
        .get(sessionId),
    ).toEqual({ count: 0 });
    expect(
      database.client
        .prepare('SELECT COUNT(*) AS count FROM turns WHERE session_id = ?')
        .get(sessionId),
    ).toEqual({ count: 0 });
    expect(
      database.client
        .prepare(
          `SELECT COUNT(*) AS count FROM narrative_versions
           WHERE turn_id IN (SELECT id FROM turns WHERE session_id = ?)`,
        )
        .get(sessionId),
    ).toEqual({ count: 0 });
    expect(provider.textPrompts).toHaveLength(0);
    database.close();
  });

  it('rejects nine relevant NPCs before narration without persisting the pending character', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-dynamic-npc-overflow-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '动态NPC人数上限测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000019',
    });
    const state = getGameState(database, sessionId)!;
    state.activeSceneCharacterIds = [
      state.player.id,
      'character-claire-bellamy',
      'character-rosaline-vautrin',
      'character-moreland-ainsworth',
      'character-charlotte-aster',
      'character-lilith-carrow',
      'npc-elena-varenne',
      'npc-armand-varenne',
      'npc-celeste-aubry',
    ];
    database.client
      .prepare('UPDATE session_states SET state_json = ?, updated_at = ? WHERE session_id = ?')
      .run(JSON.stringify(state), new Date().toISOString(), sessionId);
    const provider = new ScenarioProvider();
    provider.createDynamicNpc = true;
    const registry = {
      providerFor: () => Promise.resolve(provider),
      limitsFor: () =>
        Promise.resolve({ model: 'scenario', contextWindow: 128000, maxOutputTokens: 4096 }),
    } as unknown as ModelProviderRegistry;
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'dynamic-npc-overflow',
      playerText: '一名叫艾玛的抄写员来到拥挤的前庭，负责登记来访文件。',
      inputMode: 'story',
      freedom: 50,
    }).attempt;

    await new TurnOrchestrator(database, registry).run(sessionId, attempt.id);

    const failedAttempt = getActionAttempt(database, sessionId, attempt.id);
    expect(failedAttempt).toMatchObject({
      status: 'retryable_failed',
      errorCode: 'npc_voice_invalid_plan',
    });
    expect(failedAttempt?.errorDetail).toContain('超过8人');
    expect(provider.textPrompts).toHaveLength(0);
    expect(
      Object.keys(getGameState(database, sessionId)?.entities ?? {}).some((id) =>
        id.startsWith('generated-'),
      ),
    ).toBe(false);
    expect(
      listSessionCharacterProfiles(database, sessionId).some(
        (profile) => profile.source === 'generated',
      ),
    ).toBe(false);
    expect(listNotifications(database, sessionId).items).toHaveLength(0);
    expect(listCharacterEvents(database, sessionId, undefined, true)).toHaveLength(0);
    expect(
      database.client
        .prepare(
          "SELECT COUNT(*) AS count FROM session_characters WHERE session_id = ? AND character_id LIKE 'generated-%'",
        )
        .get(sessionId),
    ).toEqual({ count: 0 });
    expect(
      database.client
        .prepare('SELECT COUNT(*) AS count FROM turns WHERE session_id = ?')
        .get(sessionId),
    ).toEqual({ count: 0 });
    expect(
      database.client
        .prepare(
          `SELECT COUNT(*) AS count FROM narrative_versions
           WHERE turn_id IN (SELECT id FROM turns WHERE session_id = ?)`,
        )
        .get(sessionId),
    ).toEqual({ count: 0 });
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(0);
    database.close();
  });

  it('applies story mode freedom and regenerates with updated input without replaying state', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-story-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '剧情模式测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000004',
    });
    const provider = new ScenarioProvider();
    const registry = {
      providerFor: () => Promise.resolve(provider),
      limitsFor: () =>
        Promise.resolve({ model: 'scenario', contextWindow: 128000, maxOutputTokens: 4096 }),
    } as unknown as ModelProviderRegistry;
    const orchestrator = new TurnOrchestrator(database, registry);
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'story-high-freedom',
      playerText: '夏薇尔下车后接受核验，迎接者带她走向庄园门廊。',
      inputMode: 'story',
      freedom: 90,
      detail: 95,
    }).attempt;

    await orchestrator.run(sessionId, attempt.id);

    const original = getLatestTurn(database, sessionId);
    expect(original.playerAction).toMatchObject({ inputMode: 'story', freedom: 90, detail: 95 });
    expect(provider.directorCalls).toBe(1);
    expect(provider.textPrompts.at(-1)).toContain('叙事自由度为90/100');
    expect(provider.textPrompts.at(-1)).toContain('叙事细节度为95/100');
    expect(provider.textPrompts.at(-1)).toContain('不得在末尾追加面向玩家的提问');
    expect(provider.textPrompts.at(-1)).toContain('以场景内的动作、对白、感受或环境变化自然收束');
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(1);

    const regeneration = createActionAttempt(database, {
      sessionId,
      idempotencyKey: `regenerate:${original.turnId}:updated`,
      playerText: '夏薇尔只完成核验，在门廊前停下等待。',
      inputMode: 'story',
      freedom: 10,
      detail: 20,
    }).attempt;
    await orchestrator.regenerate(sessionId, regeneration.id, original.turnId);

    const rewritten = getLatestTurn(database, sessionId);
    expect(rewritten.playerAction).toMatchObject({
      text: '夏薇尔只完成核验，在门廊前停下等待。',
      inputMode: 'story',
      freedom: 10,
      detail: 20,
    });
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(1);
    expect(provider.textPrompts.at(-1)).toContain('叙事自由度为10/100');
    expect(provider.textPrompts.at(-1)).toContain('叙事细节度为20/100');
    expect(provider.textPrompts.at(-1)).toContain('不得在末尾追加面向玩家的提问');
    const versions = database.client
      .prepare('SELECT version, input_json AS inputJson FROM narrative_versions WHERE turn_id = ?')
      .all(original.turnId) as Array<{ version: number; inputJson: string }>;
    expect(versions).toHaveLength(1);
    expect(versions[0]?.version).toBe(2);
    expect(JSON.parse(versions[0]!.inputJson)).toMatchObject({ freedom: 10, detail: 20 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    database.close();
  });

  it('delivers an unlocked contact initiative inside the triggering canonical turn', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-initiative-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '主动电报测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000005',
    });
    const targetId = 'character-moreland-ainsworth';
    const now = new Date().toISOString();
    database.client
      .prepare(
        `INSERT INTO telex_contacts
         (session_id, character_id, number, station_name, acquired_at_turn, created_at)
         VALUES (?, ?, 'AT-05-190', '晨星庄园医务专线', 0, ?)`,
      )
      .run(sessionId, targetId, now);
    const provider = new ScenarioProvider();
    provider.initiativeCharacterId = targetId;
    const registry = {
      providerFor: () => Promise.resolve(provider),
      limitsFor: () =>
        Promise.resolve({ model: 'scenario', contextWindow: 128000, maxOutputTokens: 4096 }),
    } as unknown as ModelProviderRegistry;
    const orchestrator = new TurnOrchestrator(database, registry);

    const initiativeAttempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'initiative-arrival-complete',
      playerText: '我抵达晨星庄园并完成前庭核验。',
    }).attempt;
    await orchestrator.run(sessionId, initiativeAttempt.id);
    expect(getActionAttempt(database, sessionId, initiativeAttempt.id).status).toBe('completed');

    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(1);
    const messages = database.client
      .prepare(
        `SELECT direction, origin, body, sent_at_turn AS sentAtTurn
         FROM telex_messages WHERE session_id = ?`,
      )
      .all(sessionId) as Array<Record<string, unknown>>;
    expect(messages).toEqual([
      expect.objectContaining({
        direction: 'incoming',
        origin: 'initiative',
        sentAtTurn: 1,
        body: '入席厅已经准备妥当，请在进门前再确认一次随身文件。',
      }),
    ]);
    expect(listStoryHistory(database, sessionId).items.at(-1)?.correspondenceEvents).toHaveLength(
      1,
    );
    expect(provider.textPrompts.at(-1)).toContain('入席厅已经准备妥当');
    await new Promise((resolve) => setTimeout(resolve, 20));
    database.close();
  });

  it('uses shared story knowledge and the historical thread for an immediate telex reply', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-telex-context-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '宴会电报测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000006',
    });
    const targetId = 'character-moreland-ainsworth';
    const now = new Date().toISOString();
    database.client
      .prepare(
        `INSERT INTO telex_contacts
         (session_id, character_id, number, station_name, acquired_at_turn, created_at)
         VALUES (?, ?, 'AT-05-190', '晨星庄园医务专线', 0, ?)`,
      )
      .run(sessionId, targetId, now);
    const provider = new ScenarioProvider();
    const registry = {
      providerFor: () => Promise.resolve(provider),
      limitsFor: () =>
        Promise.resolve({ model: 'scenario', contextWindow: 128000, maxOutputTokens: 4096 }),
    } as unknown as ModelProviderRegistry;
    const orchestrator = new TurnOrchestrator(database, registry);
    const storyAttempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'banquet-story',
      playerText: '我前往圣维尔学院正门。',
    }).attempt;
    await orchestrator.run(sessionId, storyAttempt.id);
    const gateTurn = getLatestTurn(database, sessionId);
    const campusAttempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'banquet-campus',
      playerText: '我继续前往圣维尔校园。',
    }).attempt;
    await orchestrator.run(sessionId, campusAttempt.id);
    const storyTurn = gateTurn;
    const state = getGameState(database, sessionId)!;
    insertTurnKnowledgeEvents(database, {
      sessionId,
      turnId: storyTurn.turnId,
      turnSequence: storyTurn.sequence,
      locationId: state.locationId,
      plotIds: state.campaignProgress.activePlotIds,
      playerId: state.player.id,
      sceneParticipantIds: [targetId],
      events: [
        {
          summary: '夏薇尔与莫尔兰德共同参加了今天在晨星庄园举行的宴会。',
          entityIds: [targetId],
          factIds: ['event-banquet-today'],
          tags: ['宴会'],
          visibility: 'scene',
          source: 'continuity',
        },
      ],
      createdAt: now,
    });

    const telexAttempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'banquet-thanks',
      playerText: '感谢您参加今天的宴会，也谢谢您在席间的照顾。',
      channel: 'telex',
      targetEntityId: targetId,
    }).attempt;
    await orchestrator.run(sessionId, telexAttempt.id);
    expect(getActionAttempt(database, sessionId, telexAttempt.id).status).toBe('completed');
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(3);
    const messages = database.client
      .prepare(
        `SELECT direction, origin, body FROM telex_messages
         WHERE session_id = ? AND sent_at_turn = 3 ORDER BY ordinal`,
      )
      .all(sessionId) as Array<Record<string, unknown>>;
    expect(messages).toEqual([
      expect.objectContaining({ direction: 'outgoing', origin: 'player' }),
      expect.objectContaining({
        direction: 'incoming',
        origin: 'reply',
        body: '今晚的宴会也因你的周到而顺利。我很高兴能与你一同出席。',
      }),
    ]);
    expect(provider.structuredPrompts.join('\n')).toContain('共同参加了今天在晨星庄园举行的宴会');
    expect(provider.textPrompts.at(-1)).toContain('今晚的宴会也因你的周到而顺利');
    expect(listStoryHistory(database, sessionId).items.at(-1)?.correspondenceEvents).toHaveLength(
      2,
    );

    const canonicalTurn = getLatestTurn(database, sessionId);
    const regeneration = createActionAttempt(database, {
      sessionId,
      idempotencyKey: `regenerate:${canonicalTurn.turnId}:telex-wording`,
      playerText: '夏薇尔发出措辞更克制的宴会致谢，并静候回音。',
      channel: 'telex',
      targetEntityId: targetId,
      freedom: 20,
    }).attempt;
    await orchestrator.regenerate(sessionId, regeneration.id, canonicalTurn.turnId);

    expect(getActionAttempt(database, sessionId, regeneration.id).status).toBe('completed');
    const messagesAfterRegeneration = database.client
      .prepare(
        `SELECT direction, origin, body FROM telex_messages
         WHERE session_id = ? AND sent_at_turn = 3 ORDER BY ordinal`,
      )
      .all(sessionId) as Array<Record<string, unknown>>;
    expect(messagesAfterRegeneration).toEqual(messages);
    expect(listStoryHistory(database, sessionId).items.at(-1)?.correspondenceEvents).toHaveLength(
      2,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    database.close();
  });

  it('records an in-world failed turn instead of sending a telex without a terminal', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-telex-terminal-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '电报客观条件测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000016',
    });
    const targetId = 'character-moreland-ainsworth';
    database.client
      .prepare(
        `INSERT INTO telex_contacts
         (session_id, character_id, number, station_name, acquired_at_turn, created_at)
         VALUES (?, ?, 'AT-05-190', '晨星庄园医务专线', 0, ?)`,
      )
      .run(sessionId, targetId, new Date().toISOString());
    const provider = new ScenarioProvider();
    const registry = {
      providerFor: () => Promise.resolve(provider),
      limitsFor: () =>
        Promise.resolve({ model: 'scenario', contextWindow: 128000, maxOutputTokens: 4096 }),
    } as unknown as ModelProviderRegistry;
    const orchestrator = new TurnOrchestrator(database, registry);
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'terminal-missing',
      playerText: '请告知明日会面的时间。',
      channel: 'telex',
      targetEntityId: targetId,
    }).attempt;

    await orchestrator.run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id).status).toBe('rejected');
    expect(getLatestTurn(database, sessionId).resolution).toMatchObject({
      accepted: false,
      failureKind: 'resource',
    });
    expect(
      database.client
        .prepare('SELECT COUNT(*) AS count FROM telex_messages WHERE session_id = ?')
        .get(sessionId),
    ).toEqual({ count: 0 });
    expect(getGameState(database, sessionId)?.worldTime.turn).toBe(1);
    database.close();
  });

  it('resumes a failed model call from validated checkpoints', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-checkpoint-resume-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '断点恢复测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000052',
    });
    initializeSessionCharacters(database, sessionId);
    const provider = new ScenarioProvider();
    provider.failNarrative = true;
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'checkpoint-resume',
      playerText: '我观察前庭的登记情况。',
    }).attempt;
    const orchestrator = new TurnOrchestrator(database, scenarioRegistry(provider));

    await orchestrator.run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id)).toMatchObject({
      status: 'retryable_failed',
      errorCode: 'service_unavailable',
    });
    const intentCallsBefore = provider.structuredPrompts.filter((prompt) =>
      prompt.includes('玩家输入意图解析器'),
    ).length;
    provider.failNarrative = false;

    resetAttemptForRetry(database, sessionId, attempt.id);
    await orchestrator.run(sessionId, attempt.id);

    expect(getActionAttempt(database, sessionId, attempt.id).status).toBe('completed');
    const intentCallsAfter = provider.structuredPrompts.filter((prompt) =>
      prompt.includes('玩家输入意图解析器'),
    ).length;
    expect(intentCallsAfter).toBe(intentCallsBefore);
    expect(
      database.client
        .prepare(
          `SELECT COUNT(*) AS count FROM model_call_records
           WHERE attempt_id = ? AND model_source = 'checkpoint'`,
        )
        .get(attempt.id),
    ).toEqual({ count: 1 });
    database.close();
  });

  it('uses a fallback model only for the failed recovery role', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-turn-fallback-resume-'));
    temporaryPaths.push(root);
    const database = createDatabase({ filename: path.join(root, 'game.sqlite'), migrationsFolder });
    importWorldPackage(database, await loadWorldPackage(worldPath));
    const sessionId = createPlayableSession(database, {
      title: '备用模型恢复测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '00000000-0000-4000-8000-000000000053',
    });
    initializeSessionCharacters(database, sessionId);
    const primary = new ScenarioProvider();
    primary.failNarrative = true;
    const fallback = new ScenarioProvider();
    const registry = {
      providerFor: (_role: ModelTaskRole, _profileId: string, source?: 'primary' | 'fallback') =>
        Promise.resolve(source === 'fallback' ? fallback : primary),
      limitsFor: (_role: ModelTaskRole, _profileId: string, source?: 'primary' | 'fallback') =>
        Promise.resolve({
          model: source === 'fallback' ? 'fallback-scenario' : 'primary-scenario',
          contextWindow: 128000,
          maxOutputTokens: 12_288,
        }),
    } as unknown as ModelProviderRegistry;
    const attempt = createActionAttempt(database, {
      sessionId,
      idempotencyKey: 'fallback-resume',
      playerText: '我观察前庭的登记情况。',
    }).attempt;
    const orchestrator = new TurnOrchestrator(database, registry);

    await orchestrator.run(sessionId, attempt.id);
    const failure = database.client
      .prepare(`SELECT id, failed_role AS failedRole FROM attempt_failures WHERE attempt_id = ?`)
      .get(attempt.id) as { id: string; failedRole: string };

    resetAttemptForRetry(database, sessionId, attempt.id);
    orchestrator.setRecoverySource(attempt.id, 'narrative', 'fallback');
    await orchestrator.run(sessionId, attempt.id);

    expect(failure.failedRole).toBe('narrative');
    expect(getActionAttempt(database, sessionId, attempt.id).status).toBe('completed');
    expect(primary.textPrompts).toHaveLength(2);
    expect(fallback.textPrompts).toHaveLength(1);
    expect(
      database.client
        .prepare(
          `SELECT COUNT(*) AS count FROM model_call_records
           WHERE attempt_id = ? AND model_source = 'fallback' AND role = 'narrative'`,
        )
        .get(attempt.id),
    ).toEqual({ count: 1 });
    database.close();
  });
});

class ScenarioProvider implements AiProvider {
  static readonly dynamicNpcPrivateMarker = 'PRIVATE-DYNAMIC-NPC-BACKGROUND-MARKER';
  readonly id = 'scenario';
  readonly capabilities = {
    textGeneration: true,
    structuredGeneration: true,
    streaming: false,
    toolCalls: false,
  };
  failNarrative = false;
  failNextNpcVoiceStructured = false;
  npcVoicePlanModes: Array<'auto' | 'native' | 'prompt' | undefined> = [];
  continuityConflicts: string[] = [];
  voiceConflicts = false;
  backgroundVoiceConflicts = false;
  npcConsistencyFindings: Array<Record<string, unknown>> = [];
  npcConsistencyResponses: Array<Array<Record<string, unknown>>> = [];
  npcConsistencyChecks = 0;
  voiceConsistencyFindings: Array<Record<string, unknown>> = [];
  createDynamicNpc = false;
  omitGeneratedVoiceCue = false;
  createClassroom = false;
  omitDirectorLocationNeed = false;
  locationWithoutRoutes = false;
  locationParentId = 'saint-vire-campus';
  locationNeedParentId = 'saint-vire-campus';
  locationName = '圣维尔女子公学教室';
  locationAliases: string[] = ['教室'];
  extraDirectorLocationNeeds: Array<{
    temporaryLabel: string;
    suggestedName: string;
    storyFunction: string;
    parentLocationId: string;
    recurring: boolean;
    reason: string;
    evidenceEntryIds: string[];
  }> = [];
  locationCalls = 0;
  narrativeResponses: string[] = [];
  storyDeclarations: StoryDirectiveProposal['declarations'] = [
    {
      kind: 'public_event' as const,
      description: '执行玩家声明的本轮剧情发展。',
      targetEntityIds: [] as string[],
      targetLocationId: null,
      core: true,
    },
  ];
  directorCalls = 0;
  initiativeCharacterId: string | null = null;
  intentResult = {
    intent: 'observe',
    targetEntityIds: [] as string[],
    confidence: 0.95,
    ambiguity: null as string | null,
    backgroundNpcNeeds: [] as Array<{
      roleLabel: string;
      group: boolean;
      sceneFunction: string;
      dialoguePurpose: string;
      evidenceEntryIds: string[];
    }>,
  };
  textPrompts: string[] = [];
  structuredPrompts: string[] = [];

  generateText(request: AiRequest) {
    const prompt = request.messages.map((message) => message.content).join('\n');
    this.textPrompts.push(prompt);
    if (this.failNarrative)
      return Promise.reject(
        new AiProviderError('service_unavailable', '模拟叙事服务不可用。', {
          provider: 'scenario',
          endpoint: 'https://scenario.invalid/v1/messages',
          statusCode: 500,
          upstreamMessage: 'scenario gateway failed',
          requestId: 'scenario-request-id',
        }),
      );
    return Promise.resolve({
      text: this.narrativeResponses.shift() ?? scenarioNarration(prompt),
      model: 'scenario',
      finishReason: 'stop',
    });
  }

  generateStructured<T>(request: AiRequest, schema: z.ZodType<T>): Promise<T> {
    return this.generateStructuredResult(request, schema).then((result) => result.value);
  }

  generateStructuredResult<T>(
    request: AiRequest,
    schema: z.ZodType<T>,
  ): Promise<AiStructuredResult<T>> {
    this.structuredPrompts.push(request.messages.map((message) => message.content).join('\n'));
    const system = request.messages[0]?.content ?? '';
    const fullPrompt = request.messages.map((message) => message.content).join('\n');
    if (system.includes('NPC人格表演规划模型')) {
      this.npcVoicePlanModes.push(request.structuredOutputMode);
      if (this.failNextNpcVoiceStructured) {
        this.failNextNpcVoiceStructured = false;
        return Promise.reject(
          new AiProviderError('invalid_response', '模型返回内容中未找到合法JSON对象。', {
            provider: 'scenario',
            endpoint: 'https://scenario.invalid/v1/messages',
            statusCode: 200,
          }),
        );
      }
      const characterIds = [
        ...new Set([...fullPrompt.matchAll(/\[npc-canon:([^\]]+)\]/gu)].map((match) => match[1]!)),
      ].filter(
        (characterId) => !this.omitGeneratedVoiceCue || !characterId.startsWith('generated-'),
      );
      return structuredResult(
        schema.parse({
          cues: characterIds.map((characterId) => ({
            characterId,
            immediateGoal: '依照当前场景自然回应。',
            emotionalStance: '克制',
            relationshipStance: '遵守已确认关系边界',
            behaviorInstructions: ['保持人物既有行为习惯'],
            speechInstructions: [`保持${characterId}的专属语言节奏`],
            distinctiveContrast: `不得与其他人物共享${characterId}的措辞`,
            avoid: ['不得镜像玩家措辞'],
            relationshipIds: [],
            evidenceEntryIds: [`npc-canon:${characterId}`],
          })),
        }),
      );
    }
    if (
      system.includes('NPC人格与语言连续性检查器') ||
      system.includes('NPC电报语言连续性检查器')
    ) {
      const backgroundId = fullPrompt.match(/npc-background:[a-f0-9]{16}/u)?.[0];
      return structuredResult(
        schema.parse({
          findings:
            this.voiceConsistencyFindings.length > 0
              ? this.voiceConsistencyFindings
              : this.backgroundVoiceConflicts && backgroundId
                ? [
                    {
                      category: 'speech_style_drift',
                      characterIds: [backgroundId],
                      message: '背景门房的临时声纹仍不够鲜明。',
                      narrationQuote: '核验人员等待着夏薇尔的文书。',
                      evidenceEntryIds: [backgroundId],
                    },
                  ]
                : this.voiceConflicts
                  ? [
                      {
                        category: 'speech_style_drift',
                        characterIds: ['character-moreland-ainsworth'],
                        message: '莫尔兰德的表达没有遵守专属语言指纹。',
                        narrationQuote: '核验人员等待着夏薇尔的文书。',
                        evidenceEntryIds: ['npc-canon:character-moreland-ainsworth'],
                      },
                    ]
                  : [],
        }),
      );
    }
    if (system.includes('人物与关系事实一致性检查器')) {
      this.npcConsistencyChecks += 1;
      return structuredResult(
        schema.parse({
          findings:
            this.npcConsistencyResponses.length > 0
              ? this.npcConsistencyResponses.shift()
              : this.npcConsistencyFindings,
        }),
      );
    }
    if (system.includes('第三人称给出的剧情蓝本'))
      return structuredResult(
        schema.parse({
          primaryIntent: this.intentResult.intent,
          targetEntityIds: this.intentResult.targetEntityIds,
          targetLocationId: null,
          declarations: this.storyDeclarations,
          unresolvedLocationMentions: this.createClassroom ? ['教室'] : [],
          confidence: this.intentResult.confidence,
          ambiguity: this.intentResult.ambiguity,
          backgroundNpcNeeds: this.intentResult.backgroundNpcNeeds,
        }),
      );
    if (system.includes('玩家输入意图解析器'))
      return structuredResult(schema.parse(this.intentResult));
    if (system.includes('洛维涅王国人物建档模型'))
      return structuredResult(
        schema.parse({
          displayName: '艾玛·勒费弗尔',
          aliases: ['艾玛'],
          gender: '女',
          age: 24,
          occupation: '档案抄写员',
          socialClass: '城市平民',
          factionIds: [],
          appearance: '深色衣裙袖口沾着少量墨迹。',
          voice: '低声、短句，先说页码再说结论。',
          habits: '开口前会确认登记簿页码。',
          personality: '谨慎、耐心，不轻易越过职责边界。',
          abilities: ['快速誊写', '文件索引'],
          flaws: ['面对高阶官员时容易紧张'],
          motivations: [],
          publicBackground: '临时派到前庭登记来访文件的普通抄写员。',
          privateBackground: ScenarioProvider.dynamicNpcPrivateMarker,
          knownFactIds: [],
          initialRelationships: [],
          plotFunction: '登记本轮来访文件。',
          recurrence: '仅在档案登记事务相关场景复现。',
          writingBoundaries: [],
          telexCapable: false,
          referencedFactIds: [],
          evidenceEntryIds: ['canonical-facts'],
        }),
      );
    if (system.includes('洛维涅王国地点建档模型')) {
      this.locationCalls += 1;
      return structuredResult(
        schema.parse({
          name: this.locationName,
          aliases: this.locationAliases,
          scale: 'room',
          type: 'classroom',
          parentLocationId: this.locationParentId,
          description: '校园内供日常课程使用的明亮教室。',
          internalNotes: '',
          storyFunction: '承载本轮上课剧情。',
          facilities: ['黑板', '课桌'],
          accessSummary: '随课程安排进入。',
          defaultParticipantIds: ['character-xavielle-varenne', 'npc-emilie-vernier'],
          telexTerminal: false,
          visibility: 'protagonist',
          knownBy: [],
          routes: this.locationWithoutRoutes
            ? []
            : [
                {
                  toLocationId: 'saint-vire-campus',
                  bidirectional: true,
                  travelTurns: 1,
                  blockedReason: null,
                },
              ],
          creationReason: '玩家剧情明确需要进入教室。',
          referencedFactIds: [],
          evidenceEntryIds: ['player-input-contract'],
        }),
      );
    }
    if (system.includes('连续性检查器'))
      return structuredResult(
        schema.parse({
          findings: this.continuityConflicts.map((message) => ({
            category: 'knowledge_boundary_violation',
            message,
            narrationQuote: '核验人员等待着夏薇尔的文书。',
            evidenceEntryIds: ['canonical-facts'],
          })),
          storyCoverage: requiredStoryBeatIndexes(fullPrompt)
            .filter((index) => fullPrompt.includes(`剧情节点${index}在本轮正文中依序展开。`))
            .map((index) => ({
              declarationIndex: index,
              narrationQuote: `剧情节点${index}在本轮正文中依序展开。`,
            })),
          knowledgeEvents: [],
        }),
      );
    if (system.includes('剧情意图覆盖评估器'))
      return structuredResult(
        schema.parse({
          assessments: requiredStoryBeatIndexes(fullPrompt).map((index) => ({
            declarationIndex: index,
            status: fullPrompt.includes(`剧情节点${index}在本轮正文中依序展开。`)
              ? 'semantic'
              : 'missing',
            risk: 'high',
            narrationQuote: fullPrompt.includes(`剧情节点${index}在本轮正文中依序展开。`)
              ? `剧情节点${index}在本轮正文中依序展开。`
              : null,
            evidenceQuotes: [],
            confidence: fullPrompt.includes(`剧情节点${index}在本轮正文中依序展开。`) ? 1 : 0.9,
            rationale: '模拟覆盖评估。',
          })),
        }),
      );
    if (system.includes('负责判断角色收到私人电报'))
      return structuredResult(
        schema.parse({ disposition: 'immediate', delayTurns: 0, rationale: '角色当前可以回复。' }),
      );
    if (system.includes('代入指定角色撰写'))
      return structuredResult(
        schema.parse({
          body: request.messages.some((message) => message.content.includes('宴会'))
            ? '今晚的宴会也因你的周到而顺利。我很高兴能与你一同出席。'
            : '入席厅已经准备妥当，请在进门前再确认一次随身文件。',
          tone: '克制而关照',
          referencedFactIds: [],
        }),
      );
    if (system.includes('提取值得长期保留'))
      return structuredResult(schema.parse({ memories: [], todoCandidates: [] }));
    if (system.includes('可追溯摘要'))
      return structuredResult(
        schema.parse({
          title: '场景摘要',
          summary: '场景已经结束。',
          importantFactIds: [],
        }),
      );
    if (system.includes('剧情导演')) this.directorCalls += 1;
    return structuredResult(
      schema.parse({
        focus: '保持入席前的克制气氛',
        tone: '庄重',
        avoid: [],
        npcCreationNeeds: this.createDynamicNpc
          ? [
              {
                temporaryLabel: '前庭档案抄写员',
                suggestedName: '艾玛',
                plotFunction: '登记本轮来访文件。',
                sceneId: 'aubetoile-entry',
                recurring: true,
                identityRequirements: ['普通抄写员'],
                reason: '玩家明确引入了需要复现的命名人物。',
                evidenceEntryIds: ['canonical-facts'],
              },
            ]
          : [],
        locationNeeds:
          this.createClassroom && !this.omitDirectorLocationNeed
            ? [
                {
                  temporaryLabel: '教室',
                  suggestedName: '圣维尔女子公学教室',
                  storyFunction: '承载本轮上课剧情。',
                  parentLocationId: this.locationNeedParentId,
                  recurring: true,
                  reason: '玩家剧情明确需要进入教室。',
                  evidenceEntryIds: ['player-input-contract'],
                },
                ...this.extraDirectorLocationNeeds,
              ]
            : this.extraDirectorLocationNeeds,
        telexInitiatives: this.initiativeCharacterId
          ? [
              {
                characterId: this.initiativeCharacterId,
                purpose: '共同经历入席前庭核验后，提醒夏薇尔确认文件。',
                referencedFactIds: [],
                dedupeKey: 'entry-file-reminder',
              },
            ]
          : [],
      }),
    );
  }
}

function structuredResult<T>(value: T): Promise<AiStructuredResult<T>> {
  return Promise.resolve({
    value,
    model: 'scenario',
    finishReason: 'stop',
    returnedFields:
      typeof value === 'object' && value !== null && !Array.isArray(value)
        ? Object.keys(value).sort()
        : [],
  });
}

function scenarioRegistry(provider: ScenarioProvider): ModelProviderRegistry {
  return {
    providerFor: () => Promise.resolve(provider),
    limitsFor: () =>
      Promise.resolve({ model: 'scenario', contextWindow: 128000, maxOutputTokens: 12_288 }),
  } as unknown as ModelProviderRegistry;
}

function requiredStoryBeatIndexes(prompt: string): number[] {
  const required = prompt.match(/"requiredBeats":\[(.*?)\],"excludedBeats"/su)?.[1] ?? '';
  return [
    ...new Set(
      [...required.matchAll(/"declarationIndex":(\d+)/gu)].map((match) => Number(match[1])),
    ),
  ];
}

function scenarioNarration(prompt: string): string {
  const opening = '晨星庄园的前庭在薄雾中显出严谨的秩序，核验人员等待着夏薇尔的文书。';
  const beats = requiredStoryBeatIndexes(prompt)
    .map((index) => `剧情节点${index}在本轮正文中依序展开。`)
    .join('');
  const detail =
    '门廊下的铜灯照着湿润石面，值守人员依次检查栏杆、登记簿和封蜡，远处车轮声在雾里逐渐消散。';
  return `${opening}${beats}${detail.repeat(30)}`;
}
