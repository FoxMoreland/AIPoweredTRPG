import { AiProviderError } from '@aipowered-trpg/ai';
import {
  changeSessionProfile,
  createActionAttempt,
  createPlayableSession,
  deletePlayableSession,
  duplicateSession,
  exportSessionArchive,
  getActionAttempt,
  findActiveRegenerationAttempt,
  getAttemptDiagnostics,
  getAttemptRecovery,
  getBlockedContinuityDraft,
  getEndpointConsent,
  getLatestTurn,
  getPlayerSession,
  getSessionRow,
  importSessionArchive,
  listCampaigns,
  listTurns,
  listStoryHistory,
  listStoryCorrespondenceEvents,
  initializeSessionCharacters,
  listPlayerCharacters,
  getPlayerCharacterDossier,
  getCharacterNetwork,
  listNotifications,
  markNotificationRead,
  listTelexContacts,
  listTelexMessages,
  renamePlayableSession,
  refreshSessionCheckpoint,
  getUndoAvailability,
  undoSession,
  createSessionBranch,
  TimelineRepositoryError,
  replaceFailedActionAttempt,
  saveTelexDraft,
  MvpRepositoryError,
  resetAttemptForRetry,
  updateActionAttempt,
  saveEndpointConsent,
  type AppDatabase,
  getCampaignForSession,
  getPlotTasksForPlayer,
  getPlayerMap,
  scanLocationReconciliationCandidates,
  confirmLocationReconciliation,
} from '@aipowered-trpg/database';
import {
  BlockedContinuityDraftResponseSchema,
  CampaignListResponseSchema,
  ChangeSessionProfileRequestSchema,
  ConfirmModelEndpointConsentSchema,
  CreateSessionRequestSchema,
  DuplicateSessionRequestSchema,
  AttemptRecoverySchema,
  ModelEndpointConsentStatusSchema,
  ModelProfileSimulationResponseSchema,
  ModelRoleTestResponseSchema,
  ModelTaskRoleSchema,
  PlayerSessionStateSchema,
  RenameSessionRequestSchema,
  RegenerateTurnRequestSchema,
  SaveArchiveSchema,
  SaveImportResultSchema,
  SubmitActionRequestSchema,
  TurnAttemptAcceptedSchema,
  TurnAttemptDiagnosticsResponseSchema,
  TurnAttemptSchema,
  TurnListResponseSchema,
  StoryHistoryResponseSchema,
  PlayerCharacterListResponseSchema,
  PlayerCharacterDossierSchema,
  NotificationListResponseSchema,
  PlayerNotificationSchema,
  TelexContactListResponseSchema,
  TelexMessageListResponseSchema,
  TelexDraftRequestSchema,
  TelexSendRequestSchema,
  CurrentNarrativeResponseSchema,
  UndoSessionRequestSchema,
  UndoSessionResultSchema,
  CreateSessionBranchRequestSchema,
  CharacterNetworkResponseSchema,
  PlayerMapResponseSchema,
  PlotTaskListResponseSchema,
  LocationReconciliationCandidateSchema,
} from '@aipowered-trpg/domain';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';

import { endpointDescriptor } from './model-consent.js';
import {
  ModelProfileTestError,
  simulateModelProfile,
  testModelRole,
} from './model-profile-tester.js';
import type { ModelProfileStore } from './model-profile-store.js';
import type { ModelProviderRegistry } from './model-provider-registry.js';
import type { TurnOrchestrator } from './turn-orchestrator.js';
import type { StoryArchiveService } from './story-archive.js';
import type { NpcArchiveService } from './npc-archive.js';
import type { LocationArchiveService } from './location-archive.js';
import type { AuthorAccessService } from './author-access.js';

const AUTHOR_COOKIE = 'trpg_author_session';

const SessionParamsSchema = z.object({ sessionId: z.string().uuid() });
const AttemptParamsSchema = SessionParamsSchema.extend({ attemptId: z.string().uuid() });
const PostTurnJobParamsSchema = SessionParamsSchema.extend({ jobId: z.string().uuid() });
const ResumeAttemptRequestSchema = z.object({
  strategy: z.enum(['primary', 'fallback']),
  expectedFailureId: z.string().uuid(),
});
const TurnParamsSchema = SessionParamsSchema.extend({ turnId: z.string().uuid() });
const CharacterParamsSchema = SessionParamsSchema.extend({
  characterId: z.string().min(1).max(200),
});
const NotificationParamsSchema = SessionParamsSchema.extend({ notificationId: z.string().uuid() });

export function registerMvpRoutes(
  app: FastifyInstance,
  database: AppDatabase,
  profiles: ModelProfileStore,
  providers: ModelProviderRegistry,
  orchestrator: TurnOrchestrator,
  storyArchive: StoryArchiveService,
  npcArchive: NpcArchiveService,
  locationArchive: LocationArchiveService,
  authorAccess: AuthorAccessService,
): void {
  const activeModelTests = new Set<string>();
  app.get('/api/v1/campaigns', () => CampaignListResponseSchema.parse(listCampaigns(database)));

  app.post('/api/v1/sessions', async (request, reply) => {
    const input = CreateSessionRequestSchema.parse(request.body);
    const profile = await profiles.get(input.modelProfileId);
    if (!hasCurrentConsent(database, profile))
      return problem(
        reply,
        409,
        'model_consent_required',
        '请先确认该模型方案会使用的远程端点。',
        request.url,
      );
    const id = createPlayableSession(database, input);
    initializeSessionCharacters(database, id);
    refreshSessionCheckpoint(database, id, 0, true);
    await storyArchive.materializeSession(id).catch(() => undefined);
    await npcArchive.materializeSession(id).catch(() => undefined);
    await locationArchive.materializeSession(id).catch(() => undefined);
    return reply
      .status(201)
      .send(PlayerSessionStateSchema.parse(getPlayerSession(database, id, profile.name)));
  });

  app.get('/api/v1/sessions/:sessionId', async (request) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    const row = getSessionRow(database, sessionId);
    const profile =
      row.modelProfileId && (await profiles.hasProfile(row.modelProfileId))
        ? await profiles.get(row.modelProfileId)
        : null;
    return PlayerSessionStateSchema.parse(
      getPlayerSession(database, sessionId, profile?.name ?? null),
    );
  });

  app.get('/api/v1/sessions/:sessionId/map', (request) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    return PlayerMapResponseSchema.parse(
      getPlayerMap(database, sessionId, getCampaignForSession(database, sessionId)),
    );
  });

  app.get('/api/v1/sessions/:sessionId/location-reconciliation', (request) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    return {
      candidates: scanLocationReconciliationCandidates(
        database,
        sessionId,
        getCampaignForSession(database, sessionId),
      ),
    };
  });

  app.post('/api/v1/sessions/:sessionId/location-reconciliation/analyze', async (request) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    const candidates = scanLocationReconciliationCandidates(
      database,
      sessionId,
      getCampaignForSession(database, sessionId),
    );
    if (candidates.length === 0) return { candidate: null, rationale: '没有需要校准的候选地点。' };
    const row = getSessionRow(database, sessionId);
    if (!row.modelProfileId)
      throw new MvpRepositoryError('location_model_required', '当前存档尚未配置地点模型。');
    const provider = await providers.providerFor('location', row.modelProfileId);
    if (!provider)
      throw new MvpRepositoryError('location_model_required', '当前方案的地点模型尚未配置。');
    const AnalysisSchema = z.object({
      turnId: z.string().uuid(),
      candidateLocationId: z.string().min(1),
      confidence: z.number().min(0).max(1),
      rationale: z.string().min(1).max(1000),
    });
    const analyzed = await provider.generateStructured(
      {
        messages: [
          {
            role: 'system',
            content:
              '从程序给出的候选中判断最近正文是否明确把主角移动到了候选地点。只能选择候选，不得补造地点；仅在到达语义明确时给高置信度。只返回JSON。',
          },
          { role: 'user', content: JSON.stringify(candidates) },
        ],
      },
      AnalysisSchema,
    );
    const selected = candidates.find(
      (candidate) =>
        candidate.turnId === analyzed.turnId &&
        candidate.candidateLocationId === analyzed.candidateLocationId,
    );
    return {
      candidate: selected ? { ...selected, confidence: analyzed.confidence } : null,
      rationale: analyzed.rationale,
    };
  });

  app.post('/api/v1/sessions/:sessionId/location-reconciliation/confirm', (request) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    const candidate = LocationReconciliationCandidateSchema.parse(request.body);
    const campaign = getCampaignForSession(database, sessionId);
    const valid = scanLocationReconciliationCandidates(database, sessionId, campaign).some(
      (item) =>
        item.turnId === candidate.turnId &&
        item.candidateLocationId === candidate.candidateLocationId &&
        item.currentLocationId === candidate.currentLocationId,
    );
    if (!valid)
      throw new MvpRepositoryError('stale_revision', '地点校准候选已经变化，请刷新后重试。');
    confirmLocationReconciliation(database, sessionId, campaign, candidate);
    return { confirmed: true, locationId: candidate.candidateLocationId };
  });

  app.patch('/api/v1/sessions/:sessionId', async (request) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    const body = RenameSessionRequestSchema.parse(request.body);
    renamePlayableSession(database, sessionId, body.title);
    const row = getSessionRow(database, sessionId);
    const profile =
      row.modelProfileId && (await profiles.hasProfile(row.modelProfileId))
        ? await profiles.get(row.modelProfileId)
        : null;
    return PlayerSessionStateSchema.parse(
      getPlayerSession(database, sessionId, profile?.name ?? null),
    );
  });

  app.delete('/api/v1/sessions/:sessionId', async (request, reply) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    await storyArchive.removeSession(sessionId);
    await npcArchive.deleteSession(sessionId);
    await locationArchive.deleteSession(sessionId);
    deletePlayableSession(database, sessionId);
    return reply.status(204).send();
  });

  app.post('/api/v1/sessions/:sessionId/duplicate', async (request, reply) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    const body = DuplicateSessionRequestSchema.parse(request.body);
    const row = getSessionRow(database, sessionId);
    const profile =
      row.modelProfileId && (await profiles.hasProfile(row.modelProfileId))
        ? await profiles.get(row.modelProfileId)
        : null;
    const descriptor = profile ? endpointDescriptor(profile) : null;
    const result = duplicateSession(
      database,
      sessionId,
      body.title,
      profile && descriptor
        ? {
            id: profile.id,
            name: profile.name,
            endpointFingerprint: descriptor.endpointFingerprint,
          }
        : null,
    );
    initializeSessionCharacters(database, result.sessionId);
    refreshSessionCheckpoint(database, result.sessionId, undefined, true);
    await storyArchive.materializeSession(result.sessionId).catch(() => undefined);
    await npcArchive.materializeSession(result.sessionId).catch(() => undefined);
    await locationArchive.materializeSession(result.sessionId).catch(() => undefined);
    return reply.status(201).send(SaveImportResultSchema.parse(result));
  });

  app.put('/api/v1/sessions/:sessionId/model-profile', async (request) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    const body = ChangeSessionProfileRequestSchema.parse(request.body);
    const profile = await profiles.get(body.modelProfileId);
    if (!hasCurrentConsent(database, profile))
      throw new RouteProblem(409, 'model_consent_required', '请先确认该模型方案会使用的远程端点。');
    changeSessionProfile(database, sessionId, profile.id);
    return PlayerSessionStateSchema.parse(getPlayerSession(database, sessionId, profile.name));
  });

  app.get('/api/v1/sessions/:sessionId/turns', (request) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    const query = z
      .object({
        cursor: z.string().optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50),
      })
      .parse(request.query);
    return TurnListResponseSchema.parse(listTurns(database, sessionId, query.cursor, query.limit));
  });

  app.get('/api/v1/sessions/:sessionId/current-narrative', (request) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    try {
      const turn = getLatestTurn(database, sessionId);
      return CurrentNarrativeResponseSchema.parse({
        turn,
        correspondenceEvents: listStoryCorrespondenceEvents(database, sessionId, turn.turnId),
        undoAvailability: getUndoAvailability(database, sessionId),
      });
    } catch (error) {
      if (error instanceof MvpRepositoryError && error.code === 'turn_not_found')
        return CurrentNarrativeResponseSchema.parse({
          turn: null,
          correspondenceEvents: [],
          undoAvailability: getUndoAvailability(database, sessionId),
        });
      throw error;
    }
  });

  app.post('/api/v1/sessions/:sessionId/undo', async (request) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    const body = UndoSessionRequestSchema.parse(request.body);
    const result = UndoSessionResultSchema.parse(undoSession(database, sessionId, body));
    await storyArchive.materializeSession(sessionId).catch(() => undefined);
    await npcArchive.materializeSession(sessionId).catch(() => undefined);
    await locationArchive.materializeSession(sessionId).catch(() => undefined);
    return result;
  });

  app.post('/api/v1/sessions/:sessionId/branches', async (request, reply) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    const body = CreateSessionBranchRequestSchema.parse(request.body);
    const profile = await profiles.get(body.modelProfileId);
    if (!hasCurrentConsent(database, profile))
      return problem(
        reply,
        409,
        'model_consent_required',
        '请先确认新分支所用模型方案的远程端点。',
        request.url,
      );
    const result = createSessionBranch(
      database,
      sessionId,
      body,
      authorAccess.isUnlocked(request.cookies[AUTHOR_COOKIE]),
    );
    await storyArchive.materializeSession(result.sessionId).catch(() => undefined);
    await npcArchive.materializeSession(result.sessionId).catch(() => undefined);
    await locationArchive.materializeSession(result.sessionId).catch(() => undefined);
    return reply.status(201).send(SaveImportResultSchema.parse(result));
  });

  app.get('/api/v1/sessions/:sessionId/story-history', async (request) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    const query = z
      .object({
        cursor: z.string().optional(),
        limit: z.coerce.number().int().min(1).max(50).default(20),
        search: z.string().max(200).optional(),
      })
      .parse(request.query);
    await storyArchive.verifySession(sessionId);
    return StoryHistoryResponseSchema.parse(
      listStoryHistory(database, sessionId, {
        limit: query.limit,
        ...(query.cursor ? { cursor: query.cursor } : {}),
        ...(query.search ? { search: query.search } : {}),
      }),
    );
  });

  app.get('/api/v1/sessions/:sessionId/plot-tasks', (request) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    return PlotTaskListResponseSchema.parse(getPlotTasksForPlayer(database, sessionId));
  });

  app.get('/api/v1/sessions/:sessionId/story-history/export', async (request, reply) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    return reply
      .header('content-type', 'text/markdown; charset=utf-8')
      .header('content-disposition', `attachment; filename="story-${sessionId}.md"`)
      .send(await storyArchive.combinedMarkdown(sessionId));
  });

  app.get('/api/v1/sessions/:sessionId/characters', (request) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    return PlayerCharacterListResponseSchema.parse(listPlayerCharacters(database, sessionId));
  });

  app.get('/api/v1/sessions/:sessionId/characters/:characterId', (request) => {
    const { sessionId, characterId } = CharacterParamsSchema.parse(request.params);
    return PlayerCharacterDossierSchema.parse(
      getPlayerCharacterDossier(database, sessionId, characterId),
    );
  });

  app.get('/api/v1/sessions/:sessionId/character-network', (request) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    const query = z
      .object({ view: z.enum(['player', 'author']).default('player') })
      .parse(request.query);
    const author =
      query.view === 'author' && authorAccess.isUnlocked(request.cookies[AUTHOR_COOKIE]);
    if (query.view === 'author' && !author)
      throw new MvpRepositoryError('dossier_not_found', '人物关系网络不存在。');
    return CharacterNetworkResponseSchema.parse(getCharacterNetwork(database, sessionId, author));
  });

  app.get('/api/v1/sessions/:sessionId/notifications', (request) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    return NotificationListResponseSchema.parse(listNotifications(database, sessionId));
  });

  app.post('/api/v1/sessions/:sessionId/notifications/:notificationId/read', (request, reply) => {
    const { sessionId, notificationId } = NotificationParamsSchema.parse(request.params);
    markNotificationRead(database, sessionId, notificationId);
    const updated = listNotifications(database, sessionId).items.find(
      (item) => item.id === notificationId,
    );
    return reply.status(200).send(PlayerNotificationSchema.parse(updated));
  });

  app.post('/api/v1/sessions/:sessionId/notifications/read-all', (request, reply) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    markNotificationRead(database, sessionId);
    return reply.status(204).send();
  });

  app.get('/api/v1/sessions/:sessionId/telex/contacts', (request) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    return TelexContactListResponseSchema.parse(listTelexContacts(database, sessionId));
  });

  app.get('/api/v1/sessions/:sessionId/telex/contacts/:characterId/messages', (request) => {
    const { sessionId, characterId } = CharacterParamsSchema.parse(request.params);
    return TelexMessageListResponseSchema.parse(
      listTelexMessages(database, sessionId, characterId),
    );
  });

  app.put('/api/v1/sessions/:sessionId/telex/contacts/:characterId/draft', (request, reply) => {
    const { sessionId, characterId } = CharacterParamsSchema.parse(request.params);
    const body = TelexDraftRequestSchema.parse(request.body);
    saveTelexDraft(database, sessionId, characterId, body.body);
    return reply.status(200).send({ saved: true });
  });

  app.post(
    '/api/v1/sessions/:sessionId/telex/contacts/:characterId/messages',
    async (request, reply) => {
      const { sessionId, characterId } = CharacterParamsSchema.parse(request.params);
      const body = TelexSendRequestSchema.parse(request.body);
      const session = getSessionRow(database, sessionId);
      if (!session.modelProfileId || !(await profiles.hasProfile(session.modelProfileId)))
        return problem(
          reply,
          409,
          'model_profile_required',
          '请先为存档选择可用的模型方案。',
          request.url,
        );
      const profile = await profiles.get(session.modelProfileId);
      if (!hasCurrentConsent(database, profile))
        return problem(
          reply,
          409,
          'model_consent_required',
          '模型端点已经变化，请重新确认。',
          request.url,
        );
      const { attempt, created } = createActionAttempt(database, {
        sessionId,
        idempotencyKey: body.idempotencyKey,
        playerText: body.body,
        inputMode: 'action',
        freedom: body.freedom,
        detail: body.detail,
        channel: 'telex',
        targetEntityId: characterId,
      });
      if (created) queueMicrotask(() => void orchestrator.run(sessionId, attempt.id));
      return reply
        .status(202)
        .send(TurnAttemptAcceptedSchema.parse({ attemptId: attempt.id, status: attempt.status }));
    },
  );

  app.post('/api/v1/sessions/:sessionId/actions', async (request, reply) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    const body = SubmitActionRequestSchema.parse(request.body);
    const session = getSessionRow(database, sessionId);
    if (!session.modelProfileId || !(await profiles.hasProfile(session.modelProfileId)))
      return problem(
        reply,
        409,
        'model_profile_required',
        '请先为存档选择可用的模型方案。',
        request.url,
      );
    const profile = await profiles.get(session.modelProfileId);
    if (!hasCurrentConsent(database, profile))
      return problem(
        reply,
        409,
        'model_consent_required',
        '模型端点已经变化，请重新确认。',
        request.url,
      );
    const { attempt, created } = createActionAttempt(database, {
      sessionId,
      idempotencyKey: body.idempotencyKey,
      playerText: body.text,
      inputMode: body.inputMode,
      freedom: body.freedom,
      detail: body.detail,
    });
    if (created) queueMicrotask(() => void orchestrator.run(sessionId, attempt.id));
    return reply
      .status(202)
      .send(TurnAttemptAcceptedSchema.parse({ attemptId: attempt.id, status: attempt.status }));
  });

  app.get('/api/v1/sessions/:sessionId/action-attempts/:attemptId', (request) => {
    const { sessionId, attemptId } = AttemptParamsSchema.parse(request.params);
    return TurnAttemptSchema.parse(getActionAttempt(database, sessionId, attemptId));
  });

  app.get('/api/v1/sessions/:sessionId/action-attempts/:attemptId/diagnostics', (request) => {
    const { sessionId, attemptId } = AttemptParamsSchema.parse(request.params);
    return TurnAttemptDiagnosticsResponseSchema.parse(
      getAttemptDiagnostics(database, sessionId, attemptId),
    );
  });

  app.get('/api/v1/sessions/:sessionId/action-attempts/:attemptId/continuity-draft', (request) => {
    const { sessionId, attemptId } = AttemptParamsSchema.parse(request.params);
    return BlockedContinuityDraftResponseSchema.parse(
      getBlockedContinuityDraft(database, sessionId, attemptId),
    );
  });

  app.get('/api/v1/sessions/:sessionId/action-attempts/:attemptId/recovery', async (request) => {
    const { sessionId, attemptId } = AttemptParamsSchema.parse(request.params);
    const attempt = getActionAttempt(database, sessionId, attemptId);
    const session = getSessionRow(database, sessionId);
    const failure = getAttemptRecovery(database, {
      sessionId,
      attemptId,
      primaryModel: null,
      fallbackModel: null,
    });
    const failedRole = failure.failedRole;
    let primaryModel: string | null = null;
    let fallbackModel: string | null = null;
    if (
      session.modelProfileId &&
      failedRole &&
      (await profiles.hasProfile(session.modelProfileId))
    ) {
      const profile = await profiles.get(session.modelProfileId);
      primaryModel = profile.roles[failedRole].model;
      fallbackModel = profile.roles[failedRole].fallback?.model ?? null;
    }
    return AttemptRecoverySchema.parse({
      ...failure,
      attemptId: attempt.id,
      primaryModel,
      fallbackModel,
      rerunRoles: failedRole ? [failedRole] : [],
    });
  });

  app.post(
    '/api/v1/sessions/:sessionId/action-attempts/:attemptId/resume',
    async (request, reply) => {
      const { sessionId, attemptId } = AttemptParamsSchema.parse(request.params);
      const body = ResumeAttemptRequestSchema.parse(request.body);
      const session = getSessionRow(database, sessionId);
      if (!session.modelProfileId || !(await profiles.hasProfile(session.modelProfileId)))
        return problem(
          reply,
          409,
          'model_profile_required',
          '请先为存档选择可用的模型方案。',
          request.url,
        );
      const profile = await profiles.get(session.modelProfileId);
      if (!hasCurrentConsent(database, profile))
        return problem(
          reply,
          409,
          'model_consent_required',
          '模型端点已经变化，请重新确认。',
          request.url,
        );
      const recovery = getAttemptRecovery(database, {
        sessionId,
        attemptId,
        primaryModel: null,
        fallbackModel: null,
      });
      if (
        !recovery.retryable ||
        recovery.failureId !== body.expectedFailureId ||
        !recovery.failedRole
      )
        return problem(
          reply,
          409,
          'attempt_not_retryable',
          '该失败已变化或当前不能从断点恢复。',
          request.url,
        );
      if (body.strategy === 'fallback' && !profile.roles[recovery.failedRole].fallback)
        return problem(
          reply,
          409,
          'fallback_model_required',
          '该职责尚未配置备用模型。',
          request.url,
        );
      const attempt = resetAttemptForRetry(database, sessionId, attemptId);
      orchestrator.setRecoverySource(attempt.id, recovery.failedRole, body.strategy);
      const regenerationTurnId = attempt.idempotencyKey.startsWith('regenerate:')
        ? attempt.idempotencyKey.split(':')[1]
        : null;
      queueMicrotask(() =>
        regenerationTurnId
          ? void orchestrator.regenerate(sessionId, attempt.id, regenerationTurnId)
          : void orchestrator.run(sessionId, attempt.id),
      );
      return reply
        .status(202)
        .send(TurnAttemptAcceptedSchema.parse({ attemptId, status: attempt.status }));
    },
  );

  app.post('/api/v1/sessions/:sessionId/action-attempts/:attemptId/retry', (request, reply) => {
    const { sessionId, attemptId } = AttemptParamsSchema.parse(request.params);
    const attempt = resetAttemptForRetry(database, sessionId, attemptId);
    const regenerationTurnId = attempt.idempotencyKey.startsWith('regenerate:')
      ? attempt.idempotencyKey.split(':')[1]
      : null;
    queueMicrotask(() =>
      regenerationTurnId
        ? void orchestrator.regenerate(sessionId, attempt.id, regenerationTurnId)
        : void orchestrator.run(sessionId, attempt.id),
    );
    return reply
      .status(202)
      .send(TurnAttemptAcceptedSchema.parse({ attemptId, status: attempt.status }));
  });

  app.post('/api/v1/sessions/:sessionId/action-attempts/:attemptId/cancel', (request, reply) => {
    const { sessionId, attemptId } = AttemptParamsSchema.parse(request.params);
    const attempt = getActionAttempt(database, sessionId, attemptId);
    if (
      ['received', 'parsing', 'resolving', 'retrieving', 'generating', 'validating'].includes(
        attempt.status,
      )
    ) {
      orchestrator.cancel(attemptId);
      const cancelled = updateActionAttempt(database, attemptId, {
        status: 'cancelled',
        stageLabel: '已取消本次生成',
        errorCode: 'attempt_cancelled',
        errorDetail: '玩家取消了本次生成。',
        activeNodeId: null,
        activeRole: null,
        activeCallStartedAt: null,
      });
      return reply.send(TurnAttemptAcceptedSchema.parse({ attemptId, status: cancelled.status }));
    }
    return reply.send(TurnAttemptAcceptedSchema.parse({ attemptId, status: attempt.status }));
  });

  app.post('/api/v1/sessions/:sessionId/action-attempts/:attemptId/extend', (request, reply) => {
    const { sessionId, attemptId } = AttemptParamsSchema.parse(request.params);
    const attempt = getActionAttempt(database, sessionId, attemptId);
    const extended = orchestrator.extend(attempt.id);
    return reply.send(
      TurnAttemptAcceptedSchema.parse({ attemptId: extended.id, status: extended.status }),
    );
  });

  app.post('/api/v1/sessions/:sessionId/post-turn-jobs/:jobId/retry', (request, reply) => {
    const { sessionId, jobId } = PostTurnJobParamsSchema.parse(request.params);
    queueMicrotask(
      () => void orchestrator.retryPostTurnJob(sessionId, jobId).catch(() => undefined),
    );
    return reply.status(202).send({ jobId, status: 'pending' });
  });

  app.post(
    '/api/v1/sessions/:sessionId/action-attempts/:attemptId/restart',
    async (request, reply) => {
      const { sessionId, attemptId } = AttemptParamsSchema.parse(request.params);
      const body = SubmitActionRequestSchema.parse(request.body);
      const session = getSessionRow(database, sessionId);
      if (!session.modelProfileId || !(await profiles.hasProfile(session.modelProfileId)))
        return problem(
          reply,
          409,
          'model_profile_required',
          '请先为存档选择可用的模型方案。',
          request.url,
        );
      const profile = await profiles.get(session.modelProfileId);
      if (!hasCurrentConsent(database, profile))
        return problem(
          reply,
          409,
          'model_consent_required',
          '模型端点已经变化，请重新确认。',
          request.url,
        );
      const { attempt, created } = replaceFailedActionAttempt(database, {
        sessionId,
        failedAttemptId: attemptId,
        idempotencyKey: body.idempotencyKey,
        playerText: body.text,
        inputMode: body.inputMode,
        freedom: body.freedom,
        detail: body.detail,
      });
      const regenerationTurnId = attempt.idempotencyKey.startsWith('regenerate:')
        ? attempt.idempotencyKey.split(':')[1]
        : null;
      if (created)
        queueMicrotask(() =>
          regenerationTurnId
            ? void orchestrator.regenerate(sessionId, attempt.id, regenerationTurnId)
            : void orchestrator.run(sessionId, attempt.id),
        );
      return reply
        .status(202)
        .send(TurnAttemptAcceptedSchema.parse({ attemptId: attempt.id, status: attempt.status }));
    },
  );

  app.post('/api/v1/sessions/:sessionId/turns/:turnId/regenerate', (request, reply) => {
    const { sessionId, turnId } = TurnParamsSchema.parse(request.params);
    const body = RegenerateTurnRequestSchema.parse(request.body);
    const latest = getLatestTurn(database, sessionId);
    if (latest.turnId !== turnId)
      throw new MvpRepositoryError('latest_turn_only', 'MVP只允许重新生成最新回合。');
    const playerText =
      latest.playerAction.channel === 'telex' ? latest.playerAction.text : body.text;
    const existing = findActiveRegenerationAttempt(database, {
      sessionId,
      turnId,
      playerText,
      inputMode: body.inputMode,
      freedom: body.freedom,
      detail: body.detail,
    });
    if (existing) {
      if (existing.status === 'retryable_failed') {
        const resumed = resetAttemptForRetry(database, sessionId, existing.id);
        queueMicrotask(() => void orchestrator.regenerate(sessionId, resumed.id, turnId));
        return reply
          .status(202)
          .send(TurnAttemptAcceptedSchema.parse({ attemptId: resumed.id, status: resumed.status }));
      }
      return reply
        .status(202)
        .send(TurnAttemptAcceptedSchema.parse({ attemptId: existing.id, status: existing.status }));
    }
    const { attempt } = createActionAttempt(database, {
      sessionId,
      idempotencyKey: `regenerate:${turnId}:${crypto.randomUUID()}`,
      playerText,
      inputMode: body.inputMode,
      freedom: body.freedom,
      detail: body.detail,
      channel: latest.playerAction.channel,
      targetEntityId: latest.playerAction.targetEntityId,
    });
    queueMicrotask(() => void orchestrator.regenerate(sessionId, attempt.id, turnId));
    return reply
      .status(202)
      .send(TurnAttemptAcceptedSchema.parse({ attemptId: attempt.id, status: attempt.status }));
  });

  app.get('/api/v1/sessions/:sessionId/export', async (request, reply) => {
    const { sessionId } = SessionParamsSchema.parse(request.params);
    const row = getSessionRow(database, sessionId);
    const profile =
      row.modelProfileId && (await profiles.hasProfile(row.modelProfileId))
        ? await profiles.get(row.modelProfileId)
        : null;
    const descriptor = profile ? endpointDescriptor(profile) : null;
    const archive = exportSessionArchive(
      database,
      sessionId,
      profile && descriptor
        ? {
            id: profile.id,
            name: profile.name,
            endpointFingerprint: descriptor.endpointFingerprint,
          }
        : null,
    );
    return reply
      .header('content-disposition', `attachment; filename="trpg-save-${sessionId}.json"`)
      .send(archive);
  });

  app.post('/api/v1/sessions/import', { bodyLimit: 25 * 1024 * 1024 }, async (request, reply) => {
    const parsedArchive = SaveArchiveSchema.safeParse(request.body);
    if (!parsedArchive.success)
      throw new RouteProblem(400, 'invalid_archive', '存档外层格式不正确。');
    const archive = parsedArchive.data;
    const preferred = archive.manifest.preferredProfile;
    const hasPreferred = preferred ? await profiles.hasProfile(preferred.id) : false;
    const profile = hasPreferred && preferred ? await profiles.get(preferred.id) : null;
    const availableProfileId = profile && hasCurrentConsent(database, profile) ? profile.id : null;
    const result = importSessionArchive(database, archive, availableProfileId);
    initializeSessionCharacters(database, result.sessionId);
    refreshSessionCheckpoint(database, result.sessionId, undefined, true);
    await storyArchive.materializeSession(result.sessionId).catch(() => undefined);
    await npcArchive.materializeSession(result.sessionId).catch(() => undefined);
    await locationArchive.materializeSession(result.sessionId).catch(() => undefined);
    return reply.status(201).send(SaveImportResultSchema.parse(result));
  });

  app.get('/api/v1/model-profiles/:profileId/consent', async (request) => {
    const { profileId } = z.object({ profileId: z.string().uuid() }).parse(request.params);
    const profile = await profiles.get(profileId);
    return consentStatus(database, profile);
  });

  app.post('/api/v1/model-profiles/:profileId/consent', async (request) => {
    const { profileId } = z.object({ profileId: z.string().uuid() }).parse(request.params);
    const body = ConfirmModelEndpointConsentSchema.parse(request.body);
    const profile = await profiles.get(profileId);
    const descriptor = endpointDescriptor(profile);
    if (body.endpointFingerprint !== descriptor.endpointFingerprint)
      throw new RouteProblem(409, 'endpoint_changed', '模型端点已经变化，请重新查看并确认。');
    saveEndpointConsent(database, profileId, descriptor.endpointFingerprint, descriptor.endpoints);
    return consentStatus(database, profile);
  });

  app.post('/api/v1/model-profiles/:profileId/roles/:role/test', async (request) => {
    const params = z
      .object({ profileId: z.string().uuid(), role: ModelTaskRoleSchema })
      .parse(request.params);
    return withModelTestLock(activeModelTests, params.profileId, async () => {
      const profile = await profiles.get(params.profileId);
      return ModelRoleTestResponseSchema.parse(
        await testModelRole(profile, providers, params.role),
      );
    });
  });

  app.post('/api/v1/model-profiles/:profileId/simulate', async (request) => {
    const { profileId } = z.object({ profileId: z.string().uuid() }).parse(request.params);
    return withModelTestLock(activeModelTests, profileId, async () => {
      const profile = await profiles.get(profileId);
      return ModelProfileSimulationResponseSchema.parse(
        await simulateModelProfile(profile, providers),
      );
    });
  });
}

export async function withModelTestLock<T>(
  active: Set<string>,
  profileId: string,
  work: () => Promise<T>,
): Promise<T> {
  if (active.has(profileId))
    throw new RouteProblem(409, 'model_test_in_progress', '该方案已有模型测试正在运行。');
  active.add(profileId);
  try {
    return await work();
  } finally {
    active.delete(profileId);
  }
}

function hasCurrentConsent(
  database: AppDatabase,
  profile: Awaited<ReturnType<ModelProfileStore['get']>>,
) {
  const descriptor = endpointDescriptor(profile);
  return (
    getEndpointConsent(database, profile.id)?.endpointFingerprint === descriptor.endpointFingerprint
  );
}

function consentStatus(
  database: AppDatabase,
  profile: Awaited<ReturnType<ModelProfileStore['get']>>,
) {
  const descriptor = endpointDescriptor(profile);
  const consent = getEndpointConsent(database, profile.id);
  const valid = consent?.endpointFingerprint === descriptor.endpointFingerprint;
  return ModelEndpointConsentStatusSchema.parse({
    profileId: profile.id,
    ...descriptor,
    required: !valid,
    consentedAt: valid ? consent.consentedAt : null,
  });
}

class RouteProblem extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function handleMvpRouteError(error: unknown, instance: string, reply: FastifyReply) {
  if (error instanceof RouteProblem)
    return problem(reply, error.status, error.code, error.message, instance);
  if (error instanceof MvpRepositoryError) {
    const status =
      error.code === 'invalid_archive'
        ? 400
        : [
              'session_not_found',
              'campaign_not_found',
              'attempt_not_found',
              'continuity_draft_not_available',
              'turn_not_found',
              'dossier_not_found',
              'notification_not_found',
              'telex_contact_not_found',
            ].includes(error.code)
          ? 404
          : 409;
    return problem(reply, status, error.code, error.message, instance);
  }
  if (error instanceof TimelineRepositoryError) {
    const status =
      error.code === 'author_locked'
        ? 401
        : ['session_not_found', 'branch_anchor_not_found'].includes(error.code)
          ? 404
          : 409;
    return problem(reply, status, error.code, error.message, instance);
  }
  if (error instanceof ModelProfileTestError) {
    return problem(reply, 409, error.code, error.message, instance);
  }
  if (error instanceof AiProviderError) {
    const status =
      error.code === 'rate_limit'
        ? 429
        : error.code === 'timeout'
          ? 504
          : error.code === 'service_unavailable'
            ? 503
            : 502;
    return problem(reply, status, `model_${error.code}`, error.message, instance);
  }
  return null;
}

function problem(
  reply: FastifyReply,
  status: number,
  code: string,
  detail: string,
  instance: string,
) {
  return reply
    .status(status)
    .type('application/problem+json')
    .send({
      type: `https://aipowered-trpg.local/problems/${code}`,
      title: status === 404 ? '资源不存在' : '请求无法完成',
      status,
      detail,
      instance,
      code,
    });
}
