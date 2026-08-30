import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createActionAttempt,
  createGameSession,
  createPlayableSession,
  createMemoryRecord,
  getActionAttempt,
  insertModelCallRecord,
  saveBlockedContinuityDraft,
  saveWorldManifest,
  updateActionAttempt,
} from '@aipowered-trpg/database';
import {
  CampaignListResponseSchema,
  BlockedContinuityDraftResponseSchema,
  MemoryListResponseSchema,
  ModelEndpointConsentStatusSchema,
  PlayerSessionStateSchema,
  PlayerMapResponseSchema,
  SaveImportResultSchema,
  SessionListResponseSchema,
  TurnAttemptDiagnosticsResponseSchema,
  PlayerCharacterListResponseSchema,
  StoryHistoryResponseSchema,
  TurnAttemptAcceptedSchema,
  CurrentNarrativeResponseSchema,
  UndoSessionResultSchema,
} from '@aipowered-trpg/domain';
import {
  MODEL_TASK_ROLES,
  ModelProfileDetailSchema,
  ModelProfileListResponseSchema,
  ModelProfileMutationResponseSchema,
  ModelProfileSimulationResponseSchema,
  ModelRoleTestResponseSchema,
  type ModelProfileUpsert,
} from '@aipowered-trpg/domain';

import { buildApp } from './app.js';
import type { ServerConfig } from './config.js';

const temporaryPaths: string[] = [];
const migrationsFolder = fileURLToPath(
  new URL('../../../packages/database/drizzle', import.meta.url),
);
type MutableArchive = {
  payload: {
    session: { id: string; stateJson: string };
    characterProfiles: Array<Record<string, unknown>>;
    [key: string]: unknown;
  };
};

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temporaryPaths.splice(0).map((entry) => rm(entry, { recursive: true })));
});

describe('health API', () => {
  it('reports database and AI readiness without calling a model', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-server-'));
    temporaryPaths.push(root);
    const { app } = await buildApp({
      config: makeConfig(path.join(root, 'game.sqlite')),
      migrationsFolder,
    });

    const response = await app.inject({ method: 'GET', url: '/api/v1/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: 'ok',
      database: { status: 'ready' },
      ai: { status: 'unconfigured', endpoint: null, model: null },
    });
    await app.close();
  });

  it('rejects non-loopback browser origins with a problem response', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-server-'));
    temporaryPaths.push(root);
    const { app } = await buildApp({
      config: makeConfig(path.join(root, 'game.sqlite')),
      migrationsFolder,
    });

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/health',
      headers: { origin: 'https://example.com' },
    });

    expect(response.statusCode).toBe(403);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.json()).toMatchObject({ code: 'origin_not_allowed', status: 403 });
    await app.close();
  });

  it('enforces exact browser origins while keeping origin-less local scripts compatible', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-server-origin-'));
    temporaryPaths.push(root);
    const { app } = await buildApp({
      config: makeConfig(path.join(root, 'game.sqlite')),
      migrationsFolder,
    });

    for (const headers of [
      { origin: 'null' },
      { origin: 'http://127.0.0.1:9999' },
      { 'sec-fetch-site': 'cross-site' },
    ]) {
      const rejected = await app.inject({
        method: 'POST',
        url: '/api/v1/maintenance/archives/reconcile',
        headers,
      });
      expect(rejected.statusCode).toBe(403);
      expect(rejected.json()).toMatchObject({ code: 'origin_not_allowed' });
    }
    const allowed = await app.inject({
      method: 'POST',
      url: '/api/v1/maintenance/archives/reconcile',
      headers: { origin: 'http://127.0.0.1:5173' },
    });
    expect(allowed.statusCode).toBe(200);
    const script = await app.inject({
      method: 'POST',
      url: '/api/v1/maintenance/archives/reconcile',
    });
    expect(script.statusCode).toBe(200);
    expect(script.headers['x-content-type-options']).toBe('nosniff');
    expect(script.headers['x-frame-options']).toBe('DENY');
    expect(script.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    await app.close();
  });

  it('limits ordinary request bodies to 1 MiB while reserving a larger import allowance', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-server-body-limit-'));
    temporaryPaths.push(root);
    const { app } = await buildApp({
      config: makeConfig(path.join(root, 'game.sqlite')),
      migrationsFolder,
    });
    const payload = { padding: 'x'.repeat(1024 * 1024 + 1) };
    const ordinary = await app.inject({
      method: 'POST',
      url: '/api/v1/maintenance/archives/reconcile',
      payload,
    });
    expect(ordinary.statusCode).toBe(413);
    const archiveImport = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/import',
      payload,
    });
    expect(archiveImport.statusCode).toBe(400);
    expect(archiveImport.json()).toMatchObject({ code: 'invalid_archive' });
    await app.close();
  });

  it('reports archive write failures with stable diagnostics and recovers after retry', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-server-archive-health-'));
    temporaryPaths.push(root);
    const blockedRoot = path.join(root, 'story-archives');
    await writeFile(blockedRoot, 'not a directory', 'utf8');
    const config = { ...makeConfig(path.join(root, 'game.sqlite')), storyArchiveRoot: blockedRoot };
    const { app, database, storyArchive } = await buildApp({ config, migrationsFolder });
    const sessionId = createPlayableSession(database, {
      title: '归档恢复测试',
      campaignId: 'aubetoile-mvp-prologue',
      modelProfileId: '11111111-1111-4111-8111-111111111111',
    });
    const now = new Date().toISOString();
    database.client
      .prepare(
        `INSERT INTO story_archive_jobs
         (id, session_id, turn_id, sequence, operation, status, attempts, created_at, updated_at)
         VALUES (?, ?, NULL, 0, 'write', 'pending', 0, ?, ?)`,
      )
      .run('22222222-2222-4222-8222-222222222222', sessionId, now, now);

    await expect(storyArchive.materializeSession(sessionId)).rejects.toBeDefined();
    expect(
      database.client
        .prepare('SELECT status, last_error FROM story_archive_jobs WHERE session_id = ? LIMIT 1')
        .get(sessionId),
    ).toMatchObject({ status: 'failed', last_error: 'archive_write_failed' });
    const degraded = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(degraded.json()).toMatchObject({
      archives: { status: 'degraded', story: { failed: 1 } },
    });

    await rm(blockedRoot, { force: true });
    await storyArchive.materializeSession(sessionId);
    const recovered = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(recovered.json()).toMatchObject({
      archives: { status: 'ready', story: { failed: 0 } },
    });
    await app.close();
  });

  it('uses the shared problem shape for missing API routes', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-server-'));
    temporaryPaths.push(root);
    const { app } = await buildApp({
      config: makeConfig(path.join(root, 'game.sqlite')),
      migrationsFolder,
    });

    const response = await app.inject({ method: 'GET', url: '/api/v1/missing' });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'not_found', status: 404 });
    await app.close();
  });

  it('lists sessions and protects author-only memory behind the local author session', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-server-memory-'));
    temporaryPaths.push(root);
    const accessFile = path.join(root, 'author-access.json');
    const { app, database } = await buildApp({
      config: { ...makeConfig(path.join(root, 'game.sqlite')), authorAccessFile: accessFile },
      migrationsFolder,
    });
    seedSession(database);
    createMemoryRecord(database, {
      id: 'secret-1',
      sessionId: 'session-1',
      layer: 'director',
      kind: 'clue',
      truthStatus: 'planned',
      visibility: 'author',
      title: '作者伏笔',
      summary: '隐藏内容',
      content: '仅作者可见',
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
      createdAt: '2026-08-08T00:00:00.000Z',
      updatedAt: '2026-08-08T00:00:00.000Z',
    });

    const sessions = SessionListResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/sessions' })).json(),
    );
    expect(sessions.sessions).toHaveLength(1);
    const hidden = await app.inject({
      method: 'GET',
      url: '/api/v1/sessions/session-1/memories/secret-1',
    });
    expect(hidden.statusCode).toBe(404);

    const setup = await app.inject({
      method: 'POST',
      url: '/api/v1/author/setup',
      payload: { password: 'a-secure-local-password', confirmation: 'a-secure-local-password' },
    });
    expect(setup.statusCode).toBe(200);
    const cookie = setup.headers['set-cookie'];
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    const authorList = await app.inject({
      method: 'GET',
      url: '/api/v1/sessions/session-1/memories?view=author',
      headers: { cookie },
    });
    expect(MemoryListResponseSchema.parse(authorList.json()).items).toHaveLength(1);
    const file = await readFile(accessFile, 'utf8');
    expect(file).not.toContain('a-secure-local-password');
    expect(JSON.parse(file)).toMatchObject({ algorithm: 'scrypt' });

    const lock = await app.inject({
      method: 'POST',
      url: '/api/v1/author/lock',
      headers: { cookie },
    });
    expect(lock.json()).toMatchObject({ unlocked: false });
    const locked = await app.inject({
      method: 'GET',
      url: '/api/v1/sessions/session-1/memories?view=author',
      headers: { cookie },
    });
    expect(locked.statusCode).toBe(401);
    await app.close();
  });

  it('rate-limits repeated wrong author passwords', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-server-rate-'));
    temporaryPaths.push(root);
    const { app } = await buildApp({
      config: makeConfig(path.join(root, 'game.sqlite')),
      migrationsFolder,
    });
    await app.inject({
      method: 'POST',
      url: '/api/v1/author/setup',
      payload: { password: 'a-secure-local-password', confirmation: 'a-secure-local-password' },
    });
    for (let index = 0; index < 5; index += 1) {
      const failure = await app.inject({
        method: 'POST',
        url: '/api/v1/author/unlock',
        payload: { password: `wrong-password-${index}` },
      });
      expect(failure.statusCode).toBe(400);
    }
    const limited = await app.inject({
      method: 'POST',
      url: '/api/v1/author/unlock',
      payload: { password: 'still-wrong-password' },
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ code: 'rate_limited' });
    await app.close();
  });

  it('saves multiple complete model schemes without returning their API keys', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-server-models-'));
    temporaryPaths.push(root);
    const { app } = await buildApp({
      config: makeConfig(path.join(root, 'game.sqlite')),
      migrationsFolder,
    });

    const empty = await app.inject({ method: 'GET', url: '/api/v1/model-profiles' });
    expect(ModelProfileListResponseSchema.parse(empty.json()).profiles).toHaveLength(0);
    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/model-profiles',
      payload: makeModelProfile('经济方案', 'cheap'),
    });
    expect(first.statusCode).toBe(201);
    expect(first.body).not.toContain('secret-cheap');
    const firstProfile = ModelProfileMutationResponseSchema.parse(first.json()).profile;

    const second = await app.inject({
      method: 'POST',
      url: '/api/v1/model-profiles',
      payload: makeModelProfile('质量方案', 'quality'),
    });
    const secondProfile = ModelProfileMutationResponseSchema.parse(second.json()).profile;
    expect(secondProfile.active).toBe(true);
    const list = ModelProfileListResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/model-profiles' })).json(),
    );
    expect(list.profiles).toHaveLength(2);
    expect(list.activeProfileId).toBe(secondProfile.id);

    const activate = await app.inject({
      method: 'POST',
      url: `/api/v1/model-profiles/${firstProfile.id}/activate`,
    });
    expect(ModelProfileMutationResponseSchema.parse(activate.json()).activeProfileId).toBe(
      firstProfile.id,
    );
    const detail = ModelProfileDetailSchema.parse(
      (
        await app.inject({ method: 'GET', url: `/api/v1/model-profiles/${firstProfile.id}` })
      ).json(),
    );
    expect(detail.roles.intent.apiKeyConfigured).toBe(true);
    expect(JSON.stringify(detail)).not.toContain('secret-cheap');

    const updatedRoleResponse = await app.inject({
      method: 'PUT',
      url: `/api/v1/model-profiles/${firstProfile.id}/roles/intent`,
      payload: {
        provider: 'anthropic-compatible',
        baseUrl: 'https://api.anthropic.test/v1',
        model: 'claude-intent',
        timeoutMs: 30000,
        temperature: 0.1,
        maxOutputTokens: 1024,
        contextWindow: 64000,
        structuredOutput: true,
      },
    });
    const updatedRole = ModelProfileMutationResponseSchema.parse(updatedRoleResponse.json());
    expect(updatedRole.profile.roles.intent).toMatchObject({
      provider: 'anthropic-compatible',
      baseUrl: 'https://api.anthropic.test/v1',
      model: 'claude-intent',
    });
    expect(updatedRole.profile.roles.narrative.model).toBe('cheap-narrative');
    expect(updatedRoleResponse.body).not.toContain('secret-cheap');

    const health = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(health.json()).toMatchObject({
      ai: {
        source: 'profile',
        activeProfileName: '经济方案',
        configuredRoleCount: MODEL_TASK_ROLES.length,
      },
    });
    await app.close();
  });

  it('exposes safe role tests and a no-state profile simulation report', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-server-model-tests-'));
    temporaryPaths.push(root);
    const { app } = await buildApp({
      config: makeConfig(path.join(root, 'game.sqlite')),
      migrationsFolder,
    });
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/model-profiles',
      payload: makeModelProfile('测试方案', 'testing'),
    });
    const profile = ModelProfileMutationResponseSchema.parse(created.json()).profile;
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockImplementation((_input, init) => {
        const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
          messages: Array<{ content: string }>;
        };
        const prompt = body.messages.map((message) => message.content).join('\n');
        const content = prompt.includes('模拟正式意图解析')
          ? '<think>识别行动。</think>\n```json\n{"intent":"observe","targetEntityIds":["document-test"],"confidence":1,"ambiguity":null}\n```'
          : prompt.includes('模拟正式检索重排')
            ? '{"selectedIds":["lore-test"],"rationale":"直接相关"}'
            : prompt.includes('模拟正式软规则判定')
              ? '{"relationshipTargetId":null,"deltas":{},"rationale":"无变化"}'
              : prompt.includes('模拟正式导演建议')
                ? '建议如下：```json\n{"focus":"文件外观","tone":"克制","avoid":["揭示内容"]}\n```'
                : prompt.includes('模拟正式叙事生成')
                  ? '夏薇尔停在桌边，借着窗光辨认封套与封蜡，没有伸手触碰。'
                  : prompt.includes('校准场景A')
                    ? '{"findings":[],"knowledgeEvents":[]}'
                    : prompt.includes('校准场景B')
                      ? '{"findings":[{"category":"resolution_contradiction","message":"被拒绝行动被写成成功","narrationQuote":"夏薇尔顺利读完了这份不在手边的文件。","evidenceEntryIds":["current-resolution"]}],"knowledgeEvents":[]}'
                      : prompt.includes('模拟正式记忆提取')
                        ? '{"memories":[],"todoCandidates":[]}'
                        : prompt.includes('模拟回复时机规划')
                          ? '{"disposition":"delayed","delayTurns":1,"rationale":"正在处理公务"}'
                          : prompt.includes('模拟角色电报回复')
                            ? '{"body":"宴会致谢已经收悉，稍后再详谈。","tone":"礼貌","referencedFactIds":["known-event-banquet"]}'
                            : prompt.includes('模拟NPC人格表演规划')
                              ? '{"cues":[{"characterId":"claire-test","immediateGoal":"核验证据","emotionalStance":"冷静","relationshipStance":"专业距离","behaviorInstructions":["核对来源"],"speechInstructions":["分层表达"],"distinctiveContrast":"完整且重视复核","avoid":[],"relationshipIds":[],"evidenceEntryIds":["npc-canon:claire-test"]},{"characterId":"rosaline-test","immediateGoal":"确认现场","emotionalStance":"警觉","relationshipStance":"直接合作","behaviorInstructions":["观察出口"],"speechInstructions":["短促行动句"],"distinctiveContrast":"短促且关注现场","avoid":[],"relationshipIds":[],"evidenceEntryIds":["npc-canon:rosaline-test"]},{"characterId":"npc-background:door-guard-test","immediateGoal":"回答入口登记问题","emotionalStance":"谨慎","relationshipStance":"本轮临时接触","behaviorInstructions":["守在门边"],"speechInstructions":["简短礼貌的门房口吻"],"distinctiveContrast":"入口职责和短答","avoid":["不得获得姓名"],"relationshipIds":[],"evidenceEntryIds":["npc-background:door-guard-test"]}]}'
                              : prompt.includes('模拟好友调侃关系校准')
                                ? '{"findings":[]}'
                                : prompt.includes('模拟NPC语言同质化检查')
                                  ? '{"findings":[{"category":"cross_character_homogenization","characterIds":["claire-test","rosaline-test"],"message":"两名人物措辞相同","narrationQuote":"请先确认。","evidenceEntryIds":["npc-canon:claire-test","npc-canon:rosaline-test"]}]}'
                                  : prompt.includes('NPC建档模型')
                                    ? '{"displayName":"伊莎贝尔·马丹","aliases":[],"gender":"女性","age":29,"occupation":"庄园档案室抄写员","socialClass":"城市职员","factionIds":["aubetoile-secretariat"],"appearance":"衣着整洁","voice":"语速平稳","habits":"核对页码","personality":"谨慎耐心","abilities":["档案编目"],"flaws":["拘泥格式"],"motivations":["维持记录准确"],"publicBackground":"受过书记员训练的常设职员","privateBackground":"","knownFactIds":[],"initialRelationships":[],"plotFunction":"登记来访文件","recurrence":"档案室复现","writingBoundaries":["不得掌握封存秘密"],"telexCapable":false,"referencedFactIds":[],"evidenceEntryIds":["npc-need-test"]}'
                                    : prompt.includes('地点建档模型')
                                      ? '{"name":"公共阅档室","aliases":["阅档室"],"scale":"room","type":"reading-room","parentLocationId":"archive-building","description":"主档案馆内供获准访客查阅开放卷宗的房间。","internalNotes":"不得接触封存索引。","storyFunction":"查阅开放卷宗","facilities":["阅档桌","目录柜"],"accessSummary":"需登记后进入","defaultParticipantIds":[],"telexTerminal":false,"visibility":"protagonist","knownBy":[],"routes":[{"toLocationId":"archive-building","bidirectional":true,"travelTurns":1,"blockedReason":null}],"creationReason":"当前调查需要","referencedFactIds":[],"evidenceEntryIds":["location-need-test"]}'
                                      : '{"title":"观察文件","summary":"夏薇尔只进行了观察。","importantFactIds":["fact-test"]}';
        return Promise.resolve(
          new Response(
            JSON.stringify({
              model: 'testing-model',
              choices: [{ message: { content }, finish_reason: 'stop' }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        );
      }),
    );

    const successfulSimulation = await app.inject({
      method: 'POST',
      url: `/api/v1/model-profiles/${profile.id}/simulate`,
    });
    expect(successfulSimulation.statusCode).toBe(200);
    const successfulReport = ModelProfileSimulationResponseSchema.parse(
      successfulSimulation.json(),
    );
    expect(successfulReport.ok).toBe(true);
    expect(successfulReport.steps.find((step) => step.role === 'intent')?.status).toBe('completed');
    expect(successfulReport.steps.find((step) => step.role === 'director')?.status).toBe(
      'completed',
    );

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('{}', {
          status: 503,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );

    const roleTest = await app.inject({
      method: 'POST',
      url: `/api/v1/model-profiles/${profile.id}/roles/intent/test`,
    });
    expect(roleTest.statusCode).toBe(200);
    expect(ModelRoleTestResponseSchema.parse(roleTest.json())).toMatchObject({
      ok: false,
      status: 'failed',
      errorCode: 'service_unavailable',
    });

    const simulation = await app.inject({
      method: 'POST',
      url: `/api/v1/model-profiles/${profile.id}/simulate`,
    });
    expect(simulation.statusCode).toBe(200);
    const report = ModelProfileSimulationResponseSchema.parse(simulation.json());
    expect(report.ok).toBe(false);
    expect(report.steps).toHaveLength(MODEL_TASK_ROLES.length);
    expect(
      report.steps.every(
        (step) => step.errorCode === 'service_unavailable' || step.role === 'todo_resolution',
      ),
    ).toBe(true);

    const sessions = SessionListResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/sessions' })).json(),
    );
    expect(sessions.sessions).toHaveLength(0);
    await app.close();
  });

  it('creates, exports, imports, and branches a playable save without exporting secrets', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-server-mvp-'));
    temporaryPaths.push(root);
    const { app, database } = await buildApp({
      config: makeConfig(path.join(root, 'game.sqlite')),
      migrationsFolder,
    });
    const profileResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/model-profiles',
      payload: makeModelProfile('MVP方案', 'mvp'),
    });
    const profile = ModelProfileMutationResponseSchema.parse(profileResponse.json()).profile;
    const consentStatus = ModelEndpointConsentStatusSchema.parse(
      (
        await app.inject({ method: 'GET', url: `/api/v1/model-profiles/${profile.id}/consent` })
      ).json(),
    );
    expect(consentStatus.required).toBe(true);
    const consent = await app.inject({
      method: 'POST',
      url: `/api/v1/model-profiles/${profile.id}/consent`,
      payload: { endpointFingerprint: consentStatus.endpointFingerprint, accepted: true },
    });
    expect(ModelEndpointConsentStatusSchema.parse(consent.json()).required).toBe(false);

    const campaigns = CampaignListResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/campaigns' })).json(),
    );
    expect(campaigns.campaigns[0]?.id).toBe('aubetoile-mvp-prologue');
    const createdResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      payload: {
        title: '玫瑰的第一天',
        campaignId: 'aubetoile-mvp-prologue',
        modelProfileId: profile.id,
      },
    });
    expect(createdResponse.statusCode).toBe(201);
    const created = PlayerSessionStateSchema.parse(createdResponse.json());
    expect(created.currentScene.id).toBe('arrival-at-aubetoile');
    expect(JSON.stringify(created.state.relationships)).not.toContain('privateTrust":0');
    const map = PlayerMapResponseSchema.parse(
      (await app.inject({ method: 'GET', url: `/api/v1/sessions/${created.id}/map` })).json(),
    );
    expect(map.currentLocationId).toBe('aubetoile-front-court');
    expect(map.nodes.some((node) => node.id === 'saint-vire-campus')).toBe(true);
    expect(map.nodes.every((node) => node.description.length > 0)).toBe(true);
    expect(
      new Set(map.edges.map((edge) => [edge.fromLocationId, edge.toLocationId].sort().join('::')))
        .size,
    ).toBe(map.edges.length);
    const characters = PlayerCharacterListResponseSchema.parse(
      (
        await app.inject({ method: 'GET', url: `/api/v1/sessions/${created.id}/characters` })
      ).json(),
    );
    expect(characters.characters.map((character) => character.characterId)).toEqual([
      'character-xavielle-varenne',
    ]);
    const story = StoryHistoryResponseSchema.parse(
      (
        await app.inject({ method: 'GET', url: `/api/v1/sessions/${created.id}/story-history` })
      ).json(),
    );
    expect(story.items).toHaveLength(1);
    expect(story.items[0]).toMatchObject({ sequence: 0, turnId: null });
    expect(
      await readFile(
        path.join(root, 'story-archives', created.id, 'turns', '000000-opening.md'),
        'utf8',
      ),
    ).toContain('## 剧情正文');

    const historicalBranchResponse = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${created.id}/branches`,
      payload: {
        idempotencyKey: 'opening-branch-api',
        anchor: { type: 'story', id: 'opening' },
        title: '序章独立分支',
        modelProfileId: profile.id,
        view: 'player',
      },
    });
    expect(historicalBranchResponse.statusCode).toBe(201);
    const historicalBranch = SaveImportResultSchema.parse(historicalBranchResponse.json());
    const branchState = PlayerSessionStateSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/sessions/${historicalBranch.sessionId}`,
        })
      ).json(),
    );
    expect(branchState).toMatchObject({
      revision: 0,
      lineage: { parentSessionId: created.id, branchFromSequence: 0 },
    });
    const discardedAttempt = createActionAttempt(database, {
      sessionId: historicalBranch.sessionId,
      idempotencyKey: 'discard-via-api',
      playerText: '这次调用会失败。',
    }).attempt;
    updateActionAttempt(database, discardedAttempt.id, {
      status: 'retryable_failed',
      stageLabel: '处理已安全暂停',
      errorCode: 'timeout',
      errorDetail: '测试失败。',
    });
    const currentNarrative = CurrentNarrativeResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/sessions/${historicalBranch.sessionId}/current-narrative`,
        })
      ).json(),
    );
    expect(currentNarrative.undoAvailability).toMatchObject({
      available: true,
      kind: 'failed_attempt',
      resultId: discardedAttempt.id,
    });
    const discarded = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${historicalBranch.sessionId}/undo`,
      payload: {
        idempotencyKey: 'discard-via-api-operation',
        expectedRevision: 0,
        resultType: 'failed_attempt',
        resultId: discardedAttempt.id,
      },
    });
    expect(UndoSessionResultSchema.parse(discarded.json())).toMatchObject({
      kind: 'failed_attempt',
      restoredSequence: 0,
    });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/sessions/${historicalBranch.sessionId}/action-attempts/${discardedAttempt.id}/diagnostics`,
        })
      ).statusCode,
    ).toBe(404);

    const renamedResponse = await app.inject({
      method: 'PATCH',
      url: `/api/v1/sessions/${created.id}`,
      payload: { title: '晨星庄园调查录' },
    });
    expect(renamedResponse.statusCode).toBe(200);
    expect(PlayerSessionStateSchema.parse(renamedResponse.json()).title).toBe('晨星庄园调查录');
    const renamedSessions = SessionListResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/sessions' })).json(),
    );
    expect(renamedSessions.sessions.find((session) => session.id === created.id)?.title).toBe(
      '晨星庄园调查录',
    );

    const failedAttempt = createActionAttempt(database, {
      sessionId: created.id,
      idempotencyKey: 'diagnostic-attempt',
      playerText: '我观察门廊。',
    }).attempt;
    updateActionAttempt(database, failedAttempt.id, {
      status: 'retryable_failed',
      stageLabel: '处理已安全暂停',
      errorCode: 'timeout',
      errorDetail: '叙事模型请求超时。',
    });
    insertModelCallRecord(database, created.id, failedAttempt.id, null, {
      role: 'narrative',
      model: 'mvp-narrative',
      durationMs: 60000,
      promptTokens: 120,
      completionTokens: 0,
      finishReason: null,
      returnedFields: [],
      status: 'failed',
      errorCode: 'timeout',
      errorDetail: '叙事模型请求超时。',
    });
    const diagnostics = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${created.id}/action-attempts/${failedAttempt.id}/diagnostics`,
    });
    expect(TurnAttemptDiagnosticsResponseSchema.parse(diagnostics.json())).toMatchObject({
      errorCode: 'timeout',
      calls: [
        {
          role: 'narrative',
          model: 'mvp-narrative',
          totalTokens: 120,
          errorDetail: '叙事模型请求超时。',
        },
      ],
    });

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response('{}', { status: 503, headers: { 'content-type': 'application/json' } }),
        ),
    );
    const restarted = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${created.id}/action-attempts/${failedAttempt.id}/restart`,
      payload: {
        text: '夏薇尔请核验人员先解释文书要求。',
        inputMode: 'story',
        freedom: 25,
        idempotencyKey: 'editable-retry-api-test',
      },
    });
    expect(restarted.statusCode).toBe(202);
    const replacement = TurnAttemptAcceptedSchema.parse(restarted.json());
    expect(replacement.attemptId).not.toBe(failedAttempt.id);
    expect(getActionAttempt(database, created.id, failedAttempt.id)).toMatchObject({
      status: 'cancelled',
      errorCode: 'timeout',
    });
    expect(getActionAttempt(database, created.id, replacement.attemptId)).toMatchObject({
      playerText: '夏薇尔请核验人员先解释文书要求。',
      inputMode: 'story',
      freedom: 25,
      expectedRevision: failedAttempt.expectedRevision,
    });
    await vi.waitFor(() =>
      expect(getActionAttempt(database, created.id, replacement.attemptId).status).toBe(
        'retryable_failed',
      ),
    );
    updateActionAttempt(database, replacement.attemptId, {
      status: 'retryable_failed',
      stageLabel: '连续性检查未通过',
      errorCode: 'continuity_conflict',
      errorDetail: '叙事连续性检查仍发现硬冲突。',
    });
    saveBlockedContinuityDraft(database, {
      attemptId: replacement.attemptId,
      narration: '这是一份未进入正式时间线的候选剧情。',
      hardConflicts: ['角色得知了尚未公开的秘密。'],
    });
    const blockedDraft = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${created.id}/action-attempts/${replacement.attemptId}/continuity-draft`,
    });
    expect(blockedDraft.statusCode).toBe(200);
    expect(BlockedContinuityDraftResponseSchema.parse(blockedDraft.json())).toMatchObject({
      narration: '这是一份未进入正式时间线的候选剧情。',
      hardConflicts: ['角色得知了尚未公开的秘密。'],
    });

    const blockedDelete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/model-profiles/${profile.id}`,
    });
    expect(blockedDelete.statusCode).toBe(409);
    expect(blockedDelete.json()).toMatchObject({ code: 'profile_in_use' });

    const exported = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${created.id}/export`,
    });
    expect(exported.statusCode).toBe(200);
    expect(exported.body).not.toContain('secret-mvp');
    const sessionCountBeforeInvalidImports = (
      database.client.prepare('SELECT COUNT(*) AS count FROM game_sessions').get() as {
        count: number;
      }
    ).count;
    const exportedArchive: unknown = exported.json();
    for (const mutate of [
      (value: MutableArchive) => {
        value.payload.session.stateJson = '{broken';
      },
      (value: MutableArchive) => {
        const profiles = value.payload.characterProfiles;
        const profile = profiles[0];
        if (profile) profile.character_id = '../../outside';
        else value.payload.session.id = '../../outside';
      },
      (value: MutableArchive) => {
        value.payload.unknownTable = [];
      },
      (value: MutableArchive) => {
        value.payload.postTurnJobs = [
          {
            id: '33333333-3333-4333-8333-333333333333',
            session_id: value.payload.session.id,
            turn_id: 'missing-turn',
          },
        ];
      },
      (value: MutableArchive) => {
        const checkpoints = value.payload.checkpoints as Array<Record<string, unknown>>;
        if (checkpoints[0]) checkpoints[0].checksum = '0'.repeat(64);
        else value.payload.turns = Array.from({ length: 50_001 }, () => ({}));
      },
      (value: MutableArchive) => {
        value.payload.notifications = Array.from({ length: 50_001 }, () => ({}));
      },
    ]) {
      const malicious = structuredClone(exportedArchive) as MutableArchive;
      mutate(malicious);
      const rejected = await app.inject({
        method: 'POST',
        url: '/api/v1/sessions/import',
        payload: malicious,
      });
      expect(rejected.statusCode).toBe(400);
      expect(rejected.json()).toMatchObject({ code: 'invalid_archive' });
      expect(
        (
          database.client.prepare('SELECT COUNT(*) AS count FROM game_sessions').get() as {
            count: number;
          }
        ).count,
      ).toBe(sessionCountBeforeInvalidImports);
    }
    let imported: ReturnType<typeof SaveImportResultSchema.parse> | null = null;
    for (const version of [1, 2, 3, 4, 5, 6, 7] as const) {
      const compatible = structuredClone(exportedArchive) as MutableArchive & {
        manifest: { version: number };
      };
      compatible.manifest.version = version;
      if (version < 3) {
        delete compatible.payload.checkpoints;
        delete (compatible.payload.session as Partial<Record<string, unknown>>).undoFloorSequence;
        delete (compatible.payload.session as Partial<Record<string, unknown>>).parentSessionId;
        delete (compatible.payload.session as Partial<Record<string, unknown>>).branchFromSequence;
        delete (compatible.payload.session as Partial<Record<string, unknown>>).branchAnchorType;
        delete (compatible.payload.session as Partial<Record<string, unknown>>).branchAnchorId;
      }
      const importedResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/sessions/import',
        payload: compatible,
      });
      expect(importedResponse.statusCode).toBe(201);
      imported = SaveImportResultSchema.parse(importedResponse.json());
      expect(imported.status).toBe('active');
      expect(imported.sessionId).not.toBe(created.id);
    }
    if (!imported) throw new Error('expected a compatible import');

    const duplicate = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${created.id}/duplicate`,
      payload: { title: '调查分支' },
    });
    const duplicateResult = SaveImportResultSchema.parse(duplicate.json());
    expect(duplicateResult.title).toBe('调查分支');
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/v1/sessions/${duplicateResult.sessionId}`,
    });
    expect(deleted.statusCode).toBe(204);
    expect(
      (await app.inject({ method: 'GET', url: `/api/v1/sessions/${duplicateResult.sessionId}` }))
        .statusCode,
    ).toBe(404);
    await app.close();
  });
});

function makeConfig(databasePath: string): ServerConfig {
  return {
    mode: 'test',
    host: '127.0.0.1',
    port: 3001,
    webPort: 5173,
    allowedOrigins: ['http://127.0.0.1:5173'],
    databasePath,
    authorAccessFile: path.join(path.dirname(databasePath), 'author-access.json'),
    modelProfilesFile: path.join(path.dirname(databasePath), 'model-profiles.enc.json'),
    modelProfilesKeyFile: path.join(path.dirname(databasePath), 'model-profiles.key'),
    canonicalDataRoot: path.dirname(databasePath),
    alternateDataRoot: path.join(path.dirname(databasePath), 'alternate-data'),
    alternateDataRootDetected: false,
    ai: null,
  };
}

function seedSession(database: Awaited<ReturnType<typeof buildApp>>['database']) {
  saveWorldManifest(database, {
    schemaVersion: 1,
    id: 'world-1',
    version: '0.1.0',
    title: '测试世界',
    locale: 'zh-CN',
    summary: '',
    entrypoints: [],
    rules: [],
  });
  createGameSession(database, {
    id: 'session-1',
    worldId: 'world-1',
    title: '测试存档',
    initialState: {
      schemaVersion: 1,
      sessionId: 'session-1',
      worldId: 'world-1',
      locationId: null,
      worldTime: { calendar: 'default', display: '', turn: 0 },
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
    },
  });
}

function makeModelProfile(name: string, seed: string): ModelProfileUpsert {
  return {
    name,
    description: '',
    activate: true,
    roles: Object.fromEntries(
      MODEL_TASK_ROLES.map((role) => [
        role,
        {
          provider: 'openai-compatible' as const,
          baseUrl: `https://${seed}.example/v1`,
          apiKey: `secret-${seed}-${role}`,
          model: `${seed}-${role}`,
          timeoutMs: 60000,
          temperature: 0.5,
          maxOutputTokens: 4096,
          contextWindow: 128000,
          structuredOutput: true,
        },
      ]),
    ) as ModelProfileUpsert['roles'],
  };
}
