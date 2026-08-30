import { createHash, randomUUID } from 'node:crypto';

import {
  AiProviderError,
  type AiProvider,
  type AiRequest,
  type AiStructuredResult,
  type AiTextResult,
} from '@aipowered-trpg/ai';
import {
  ContinuityReportSchema,
  StoryCoverageReportSchema,
  DirectorProposalSchema,
  IntentProposalSchema,
  StoryDirectiveProposalSchema,
  StoryNarrationContractSchema,
  MemorySummaryProposalSchema,
  MemoryExtractionResultSchema,
  TodoResolutionResultSchema,
  TodoRecallResultSchema,
  ModelCallSummarySchema,
  RetrievalProposalSchema,
  SocialDynamicsProposalSchema,
  TelexReplyPlanSchema,
  TelexReplySchema,
  PendingCorrespondenceDeliverySchema,
  NpcCreationProposalSchema,
  NpcConsistencyReportSchema,
  NpcTurnPlanSchema,
  NpcVoiceConsistencyReportSchema,
  NpcVoiceCueSchema,
  LocationConsistencyReportSchema,
  LocationCreationProposalSchema,
  LocationProfileSchema,
  LocationConnectionSchema,
  ContextManifestSchema,
  SessionCharacterProfileSchema,
  type ContextManifest,
  type ActionResolution,
  type CorrespondenceContextManifest,
  type GameStateV4,
  type ModelCallSummary,
  type ModelTaskRole,
  type AttemptFailureClass,
  type TurnAttempt,
  type TelexReplyPlan,
  type PendingCorrespondenceDelivery,
  type TelexInitiativeProposal,
  type StoryCorrespondenceEvent,
  type TurnKnowledgeEventProposal,
  type SocialDynamicsProposal,
  type SessionCharacterProfile,
  type NpcCreationNeed,
  type NpcTurnPlan,
  type StoryDirectiveProposal,
  type StoryNarrationContract,
  type CampaignManifest,
  type NarrativeTurn,
  type LocationConsistencyFinding,
  type LocationProfile,
  type LocationConnection,
  type ContinuityReport,
  type BackgroundNpcNeed,
  type EphemeralBackgroundNpc,
  findLocalGateForDestination,
  resolveOwnedLocationReference,
} from '@aipowered-trpg/domain';
import {
  commitActionTurn,
  createMemoryRecord,
  createOpenThread,
  getActionAttempt,
  getActionAttemptForTurn,
  getCampaignForSession,
  getGameState,
  getLatestTurn,
  getTurnById,
  getOpenThreadsForRecall,
  getSessionRow,
  insertModelCallRecord,
  getValidatedAttemptCheckpoint,
  upsertAttemptCheckpoint,
  invalidateAttemptCheckpoint,
  countReusableAttemptCheckpoints,
  recordAttemptFailure,
  getLatestAttemptFailure,
  markAttemptFailureResolved,
  MvpRepositoryError,
  replaceLatestNarration,
  resolveOpenThread,
  listMemories,
  updateActionAttempt,
  syncCharacterProgress,
  refreshAttitude,
  listDueTelexDispatchJobs,
  failTelexDispatch,
  getTelexMessageBody,
  getCharacterDossierManifest,
  getPreferenceRepeatCounts,
  recordPreferenceEvents,
  addKeyImpression,
  acquireTelexContact,
  listUnlockedTelexCharacterIds,
  listStoryCorrespondenceEvents,
  refreshSessionCheckpoint,
  saveBlockedContinuityDraft,
  type AppDatabase,
  listSessionCharacterProfiles,
  listTurns,
  listCharacterRelationships,
  saveGeneratedCharacterProfile,
  newGeneratedCharacterId,
  upsertCharacterRelationship,
  saveCharacterEvent,
  createNotification,
  getSessionCharacterProfile,
  assertCanSendTelex,
  persistGeneratedLocation,
  recordLocationVisit,
} from '@aipowered-trpg/database';
import { evaluateCompletionRules } from '@aipowered-trpg/memory';
import { z } from 'zod';

import { buildNarrativeContext, renderContext } from './context-builder.js';
import {
  buildCorrespondenceContext,
  renderCorrespondenceContext,
} from './correspondence-context.js';
import type { ModelProviderRegistry } from './model-provider-registry.js';
import type { StoryArchiveService } from './story-archive.js';
import type { NpcArchiveService } from './npc-archive.js';
import type { LocationArchiveService } from './location-archive.js';
import {
  applyPreferenceWeightedDeltas,
  applyLocationToState,
  extractStoryLocationMentions,
  findKnownLocationRoute,
  normalizeIntentProposal,
  parseDeterministicIntent,
  resolveAction,
} from './rule-engine.js';
import {
  CONTINUITY_CONTRACT,
  adjudicateContinuityReport,
  formatContinuityFinding,
} from './continuity.js';
import {
  buildNarrativeOutputPolicy,
  freedomPolicy,
  isLikelyTruncated,
  storyContinuationPolicy,
} from './narrative-policy.js';
import {
  adjudicateNpcVoiceReport,
  attachNpcContextEntries,
  attachNpcVoicePlan,
  buildNpcVoiceContext,
  validateNpcVoicePlan,
  type NpcVoiceContext,
} from './npc-voice-context.js';
import {
  buildEphemeralBackgroundNpcs,
  hasExplicitNameForRole,
  isBackgroundCharacterId,
  normalizeBackgroundNpcNeeds,
} from './background-npc.js';
import {
  storyBeatRisk,
  validateStoryCoverage,
  type StoryCoverageValidation,
} from './story-coverage.js';

export {
  buildNarrativeOutputPolicy,
  detailPolicy,
  freedomPolicy,
  storyContinuationPolicy,
} from './narrative-policy.js';

const NpcVoiceRawPlanSchema = z.object({
  cues: z.array(NpcVoiceCueSchema).max(24).default([]),
});

const TextCheckpointSchema = z.object({
  text: z.string(),
  model: z.string(),
  finishReason: z.string().nullable(),
  usage: z
    .object({
      promptTokens: z.number().int().nonnegative().optional(),
      completionTokens: z.number().int().nonnegative().optional(),
    })
    .optional(),
});

type NpcFinding = z.infer<typeof NpcConsistencyReportSchema>['findings'][number];
type NpcVoiceFinding = z.infer<typeof NpcVoiceConsistencyReportSchema>['findings'][number];
type LocationFinding = z.infer<typeof LocationConsistencyReportSchema>['findings'][number];

interface NarrativeValidationResult {
  npcFindings: NpcFinding[];
  locationFindings: LocationFinding[];
  continuity: ContinuityReport;
  continuityFindings: ReturnType<typeof adjudicateContinuityReport>;
  storyCoverage: StoryCoverageValidation;
  voiceFindings: NpcVoiceFinding[];
  hardVoiceFindings: NpcVoiceFinding[];
  advisoryVoiceFindings: NpcVoiceFinding[];
}

const ACTION_WORKFLOW_TIMEOUT_MS = 10 * 60 * 1000;
const REGENERATION_WORKFLOW_TIMEOUT_MS = 10 * 60 * 1000;
const NARRATIVE_REWRITE_RESERVE_MS = 2 * 60 * 1000;

class WorkflowBudget {
  readonly startedAt = Date.now();
  deadlineAt: number;
  readonly controller = new AbortController();

  constructor(readonly timeoutMs: number) {
    this.deadlineAt = this.startedAt + timeoutMs;
  }

  remainingMs(): number {
    return Math.max(0, this.deadlineAt - Date.now());
  }

  assertRemaining(nodeId: string): void {
    if (this.controller.signal.aborted)
      throw new TurnFailure('attempt_cancelled', '本次生成已取消。');
    if (this.remainingMs() <= 0)
      throw new TurnFailure('workflow_timeout', `模型工作流在节点 ${nodeId} 达到总时限。`);
  }

  cancel(): void {
    this.controller.abort();
  }

  extend(extensionMs: number): void {
    this.deadlineAt += extensionMs;
  }
}

export class TurnOrchestrator {
  private readonly recoverySources = new Map<string, Map<ModelTaskRole, 'primary' | 'fallback'>>();
  private readonly checkpointOrdinals = new Map<string, Map<string, number>>();
  private readonly workflowBudgets = new Map<string, WorkflowBudget>();

  constructor(
    private readonly database: AppDatabase,
    private readonly providers: ModelProviderRegistry,
    private readonly storyArchive?: StoryArchiveService,
    private readonly npcArchive?: NpcArchiveService,
    private readonly locationArchive?: LocationArchiveService,
  ) {}

  setRecoverySource(attemptId: string, role: ModelTaskRole, source: 'primary' | 'fallback'): void {
    const roles =
      this.recoverySources.get(attemptId) ?? new Map<ModelTaskRole, 'primary' | 'fallback'>();
    roles.set(role, source);
    this.recoverySources.set(attemptId, roles);
  }

  cancel(attemptId: string): void {
    this.workflowBudgets.get(attemptId)?.cancel();
  }

  extend(attemptId: string, extensionMs = 10 * 60 * 1000): TurnAttempt {
    const row = this.database.client
      .prepare('SELECT session_id AS sessionId FROM action_attempts WHERE id = ?')
      .get(attemptId) as { sessionId: string } | undefined;
    if (!row) throw new MvpRepositoryError('attempt_not_found', '行动尝试不存在。');
    const attempt = getActionAttempt(this.database, row.sessionId, attemptId);
    if (
      !['received', 'parsing', 'resolving', 'retrieving', 'generating', 'validating'].includes(
        attempt.status,
      )
    )
      throw new MvpRepositoryError(
        'workflow_extension_unavailable',
        '当前生成已经结束，无法延长。',
      );
    const workflow = this.workflowBudgets.get(attemptId);
    if (
      !workflow ||
      workflow.deadlineAt > workflow.startedAt + workflow.timeoutMs ||
      workflow.remainingMs() <= 0 ||
      workflow.remainingMs() > 3 * 60 * 1000
    )
      throw new MvpRepositoryError(
        'workflow_extension_unavailable',
        '当前生成只能在首次十分钟时限的最后三分钟内延长一次。',
      );
    const nextDeadline = new Date(workflow.deadlineAt + extensionMs).toISOString();
    const updated = updateActionAttempt(this.database, attemptId, {
      executionDeadlineAt: nextDeadline,
    });
    workflow.extend(extensionMs);
    return updated;
  }

  async run(sessionId: string, attemptId: string): Promise<void> {
    const calls: ModelCallSummary[] = [];
    let attempt = getActionAttempt(this.database, sessionId, attemptId);
    this.checkpointOrdinals.delete(attempt.id);
    try {
      const session = getSessionRow(this.database, sessionId);
      if (!session.modelProfileId)
        throw new TurnFailure('model_profile_required', '请先为存档选择模型方案。');
      const state = getGameState(this.database, sessionId);
      if (!state) throw new TurnFailure('session_not_found', '存档不存在。');
      let campaign = getCampaignForSession(this.database, sessionId);

      attempt = this.stage(
        attempt,
        'parsing',
        attempt.inputMode === 'story' ? '正在理解剧情输入' : '正在理解行动',
      );
      let intent =
        attempt.channel === 'telex' && attempt.targetEntityId
          ? IntentProposalSchema.parse({
              intent: 'talk',
              targetEntityIds: [attempt.targetEntityId],
              confidence: 1,
              ambiguity: null,
            })
          : attempt.inputMode === 'action'
            ? parseDeterministicIntent(attempt.playerText, state, campaign)
            : null;
      let storyDirective: ReturnType<typeof StoryDirectiveProposalSchema.parse> | null = null;
      let introducesStoryEntity = false;
      if (attempt.inputMode === 'story') {
        storyDirective = await this.parseStoryDirective(
          session.modelProfileId,
          attempt,
          calls,
          state,
          campaign,
        );
        storyDirective = repairStoryDirectiveCharacterReferences(
          storyDirective,
          attempt.playerText,
          state,
          campaign,
        );
        storyDirective = withDeterministicLocationMentions(
          storyDirective,
          attempt,
          state,
          campaign,
        );
        introducesStoryEntity = storyDirective.declarations.some(
          (declaration) => declaration.kind === 'entity_introduction',
        );
        intent = IntentProposalSchema.parse({
          intent: storyDirective.primaryIntent,
          targetEntityIds: storyDirective.targetEntityIds,
          targetLocationId: storyDirective.targetLocationId,
          confidence: storyDirective.confidence,
          ambiguity: storyDirective.ambiguity,
          backgroundNpcNeeds: storyDirective.backgroundNpcNeeds,
        });
      }
      if (
        !intent ||
        (attempt.inputMode === 'action' &&
          intent.targetEntityIds.length === 0 &&
          ['talk', 'request'].includes(intent.intent))
      ) {
        const proposedIntent = await this.callStructured(
          'intent',
          session.modelProfileId,
          attempt,
          calls,
          IntentProposalSchema,
          [
            {
              role: 'system',
              content: `你是玩家输入意图解析器。当前是${inputModeLabel(attempt.inputMode)}。只返回JSON，不得决定行动成功。
intent定义：talk=与人物交谈；observe=观察人物或环境；investigate=阅读、翻阅、查阅或审阅文件档案，以及调查线索；move=移动地点；request=提出一般请求；use_item=使用物品；handle_duty=签署、批示、审议、表决或处理公务；study=上课、课程、作业、复习等学业行为；wait=等待；clarify=无法安全确定主要行动。任务和剧情机会绝不能用于否定玩家输入。
正例：“阅读克莱尔递来的文件”是investigate，不是study；“批示这份议案”是handle_duty；“在校园复习课程”才是study。反例：不能因为输入包含“读”就判定为study，不能把一般阅读材料判成校园学习。
${attempt.inputMode === 'story' ? '从第三人称剧情指令中提取最主要的可执行发展，不要把文风描写误判为额外行动。' : '解析主控角色明确采取的行动。'}targetEntityIds只能填写下方列出的实体ID。无姓名、只在本轮承担简单互动的职业或群体称谓可放入backgroundNpcNeeds，targetEntityIds保持为空；明确姓名、既有正典身份或需要后续复现的人物绝不能放入backgroundNpcNeeds。无法消除歧义时使用clarify并提出简短问题。只返回JSON。`,
            },
            {
              role: 'user',
              content: `玩家输入（${inputModeLabel(attempt.inputMode)}）：${attempt.playerText}\n当前位置：${state.locationId}\n已知地点：${campaign.locations
                .filter((location) => state.knownLocationIds.includes(location.id))
                .map((location) => `${location.id}:${location.name}`)
                .join('、')}\n当前可见人物（含主角）：${knownCharacterCatalog(state, campaign)
                .map((entity) => `${entity.id}:${entity.name}`)
                .join('、')}`,
            },
          ],
        );
        intent = normalizeIntentProposal(attempt.playerText, state, proposedIntent, campaign);
      }

      if (attempt.inputMode === 'action' && intent?.intent === 'move') {
        const ownedLocationId =
          intent.targetLocationId ??
          resolveOwnedLocationReference(attempt.playerText, state, campaign);
        if (ownedLocationId && ownedLocationId !== intent.targetLocationId)
          intent = IntentProposalSchema.parse({ ...intent, targetLocationId: ownedLocationId });
      }

      if (intent.intent === 'clarify') {
        updateActionAttempt(this.database, attempt.id, {
          status: 'clarification_required',
          stageLabel: '需要补充行动说明',
          errorCode: 'intent_clarification_required',
          errorDetail: intent.ambiguity ?? '请补充说明你希望采取的主要行动及其对象。',
        });
        for (const call of calls)
          insertModelCallRecord(this.database, sessionId, attempt.id, null, call);
        return;
      }

      let recalledThreadIds: string[] = [];
      const recallCandidates = getOpenThreadsForRecall(this.database, sessionId).slice(0, 12);
      if (recallCandidates.length > 0) {
        try {
          const recall = await this.callStructured(
            'todo_recall',
            session.modelProfileId,
            attempt,
            calls,
            TodoRecallResultSchema,
            [
              {
                role: 'system',
                content:
                  '只判断玩家本次输入是否唤醒已有日常待办。不得创建、完成或修改待办，不得处理主线任务。只能返回候选列表中的threadId，最多3条；没有明确关联时返回空数组。只返回JSON。',
              },
              {
                role: 'user',
                content: `玩家输入：${attempt.playerText}\n结构化意图：${JSON.stringify(intent)}\n候选待办：${JSON.stringify(
                  recallCandidates.map((thread) => ({
                    id: thread.id,
                    title: thread.title,
                    summary: thread.summary,
                    entityIds: thread.entityIds,
                    locationIds: thread.locationIds,
                    tags: thread.tags,
                  })),
                )}`,
              },
            ],
          );
          const allowed = new Set(recallCandidates.map((thread) => thread.id));
          recalledThreadIds = recall.matches
            .filter((match) => allowed.has(match.threadId) && match.confidence >= 0.7)
            .sort((a, b) => b.confidence - a.confidence)
            .slice(0, 3)
            .map((match) => match.threadId);
        } catch {
          // 召回失败不阻断正式回合，后续仍可使用确定性激活规则。
        }
      }

      if (attempt.inputMode === 'action' && intent.intent === 'move' && intent.targetLocationId) {
        const localGate = findLocalGateForDestination(
          state,
          campaign,
          state.locationId ?? '',
          intent.targetLocationId,
        );
        if (localGate) {
          updateActionAttempt(this.database, attempt.id, {
            status: 'clarification_required',
            stageLabel: '需要先前往区域门户',
            errorCode: 'movement_gate_required',
            errorDetail: `跨区域移动必须先前往${localGate.name}。`,
          });
          for (const call of calls)
            insertModelCallRecord(this.database, sessionId, attempt.id, null, call);
          return;
        }
      }

      const knownCharacterProfiles = listSessionCharacterProfiles(this.database, sessionId);
      let playerBackgroundNeeds = normalizeBackgroundNpcNeeds({
        playerNeeds: intent.backgroundNpcNeeds,
        knownCharacterNames: knownCharacterProfiles.flatMap((profile) => [
          profile.displayName,
          ...profile.aliases,
        ]),
      }).filter((need) => !hasExplicitNameForRole(attempt.playerText, need.roleLabel));

      if (
        attempt.inputMode === 'action' &&
        intent.targetEntityIds.length === 0 &&
        ['talk', 'request'].includes(intent.intent)
      ) {
        const recoveredTargetId = resolveKnownCharacterReference(
          attempt.playerText,
          knownCharacterProfiles,
          listTurns(this.database, sessionId, undefined, 10).turns,
        );
        if (recoveredTargetId) {
          intent = IntentProposalSchema.parse({ ...intent, targetEntityIds: [recoveredTargetId] });
          playerBackgroundNeeds = [];
        }
      }

      if (
        attempt.inputMode === 'action' &&
        intent.targetEntityIds.length === 0 &&
        ['talk', 'request'].includes(intent.intent) &&
        playerBackgroundNeeds.length === 0
      ) {
        updateActionAttempt(this.database, attempt.id, {
          status: 'clarification_required',
          stageLabel: '需要确认行动对象',
          errorCode: 'unknown_character_reference',
          errorDetail:
            '行动模式只能直接作用于已确认存在的人物。请说明其对应的已知人物，或切换剧情模式正式引入新人物。',
        });
        for (const call of calls)
          insertModelCallRecord(this.database, sessionId, attempt.id, null, call);
        return;
      }

      attempt = this.stage(attempt, 'resolving', '正在判定规则');
      let decision = resolveAction(
        state,
        campaign,
        intent,
        attempt.channel,
        attempt.playerText,
        playerBackgroundNeeds.length + (introducesStoryEntity ? 1 : 0),
        { deferLocationValidation: attempt.inputMode === 'story' },
      );
      if (attempt.channel === 'telex' && attempt.targetEntityId) {
        try {
          assertCanSendTelex(this.database, sessionId, attempt.targetEntityId);
        } catch (error) {
          if (!(error instanceof MvpRepositoryError)) throw error;
          const failureKind =
            error.code === 'telex_terminal_required'
              ? ('resource' as const)
              : ('capability' as const);
          decision = {
            ...decision,
            resolution: {
              ...decision.resolution,
              accepted: false,
              failureKind,
              rejectionReason: error.message,
              checks: [
                ...decision.resolution.checks,
                { name: '电报发送条件', outcome: `未通过：${error.message}` },
              ],
              constraintFindings: [
                {
                  declarationIndex: null,
                  accepted: false,
                  failureKind,
                  description: error.message,
                },
              ],
            },
            requiresSoftRules: false,
          };
        }
      }
      const currentStoryNarrationContract = () =>
        storyDirective
          ? buildStoryNarrationContract(
              attempt.playerText,
              storyDirective,
              decision.resolution,
              attempt.freedom,
            )
          : null;
      let socialOutcome: SocialDynamicsProposal | null = null;
      let appliedPreferenceIds: string[] = [];
      let socialDeltas: Record<string, number> = {};
      if (decision.requiresSoftRules) {
        try {
          const targetId = intent.targetEntityIds[0] ?? null;
          const dossier = targetId
            ? getCharacterDossierManifest(this.database, sessionId, targetId)
            : null;
          const soft = await this.callStructured(
            'soft_rules',
            session.modelProfileId,
            attempt,
            calls,
            SocialDynamicsProposalSchema,
            [
              {
                role: 'system',
                content: `目标角色可用偏好：${dossier?.preferences.map((rule) => `${rule.id}=${rule.label}（${rule.concepts.join('、')}）`).join('；') || '无'}。matchedPreferenceIds只能选择这里列出的ID，并引用玩家输入中的直接证据。`,
              },
              {
                role: 'system',
                content:
                  '你是社会反应建议器，只能提出关系变化建议。每个delta必须在-3至3之间，不得改变资格、物品、任务或事实。只返回JSON。',
              },
              {
                role: 'user',
                content: `行动：${attempt.playerText}\n判定：${JSON.stringify(decision.resolution)}\n可用目标：${intent.targetEntityIds.join('、')}`,
              },
            ],
          );
          const repeatCounts =
            targetId && dossier
              ? getPreferenceRepeatCounts(
                  this.database,
                  sessionId,
                  targetId,
                  decision.nextState.campaignProgress.activeSceneId,
                  soft.matchedPreferenceIds,
                  decision.nextState.worldTime.turn,
                )
              : {};
          const weighted = applyPreferenceWeightedDeltas(
            decision.nextState,
            targetId,
            soft.deltas,
            dossier?.preferences ?? [],
            soft.matchedPreferenceIds,
            repeatCounts,
          );
          socialOutcome = soft;
          appliedPreferenceIds = weighted.appliedPreferenceIds;
          socialDeltas = weighted.totalDeltas;
          decision = { ...decision, nextState: weighted.state };
        } catch (error) {
          if (!(error instanceof TurnFailure)) throw error;
          calls.push(
            ModelCallSummarySchema.parse({
              role: 'soft_rules',
              model: 'deterministic-fallback',
              durationMs: 0,
              promptTokens: null,
              completionTokens: null,
              status: 'skipped',
              errorCode: error.code,
            }),
          );
        }
      }

      attempt = this.stage(attempt, 'retrieving', '正在组织设定与记忆');
      const limits = await this.providers.limitsFor('narrative', session.modelProfileId);
      if (!limits) throw new TurnFailure('model_profile_required', '叙事模型尚未配置。');
      const narrationPolicy = buildNarrativeOutputPolicy(
        attempt.inputMode,
        attempt.freedom,
        attempt.detail,
        limits.maxOutputTokens,
      );
      const budget = Math.max(
        1024,
        Math.min(
          Math.floor(limits.contextWindow * 0.7),
          limits.contextWindow -
            narrationPolicy.maxOutputTokens -
            Math.max(1024, Math.floor(limits.contextWindow * 0.1)),
        ),
      );
      let context = buildNarrativeContext(this.database, {
        state: decision.nextState,
        campaign,
        playerText: attempt.playerText,
        inputMode: attempt.inputMode,
        freedom: attempt.freedom,
        detail: attempt.detail,
        resolution: decision.resolution,
        storyNarrationContract: currentStoryNarrationContract(),
        recalledThreadIds,
        budgetTokens: budget,
      });
      appendLocationPlanContext(context, decision.resolution);
      const optionalEntries = context.entries.filter((entry) => !entry.mandatory);
      if (optionalEntries.length > 12) {
        const reranked = await this.callStructured(
          'retrieval',
          session.modelProfileId,
          attempt,
          calls,
          RetrievalProposalSchema,
          [
            {
              role: 'system',
              content:
                '从候选上下文中选择与当前行动直接相关的条目ID。不得选择列表之外的ID；强制条目会由程序保留。只返回JSON。',
            },
            {
              role: 'user',
              content: `行动：${attempt.playerText}\n候选：${optionalEntries
                .map((entry) => `${entry.id}｜${entry.reason}`)
                .join('\n')}`,
            },
          ],
        );
        const selected = new Set(reranked.selectedIds);
        const entries = context.entries.filter(
          (entry) => entry.mandatory || selected.has(entry.id),
        );
        context = {
          ...context,
          entries,
          estimatedTokens: entries.reduce((sum, entry) => sum + entry.estimatedTokens, 0),
        };
      }

      const nextSequence = attempt.expectedRevision + 1;
      const turnId = randomUUID();
      let ruleKnowledgeEvents = buildRuleKnowledgeEvents(attempt, decision.resolution);
      const significantEvent = isSignificantTurn(state, decision.nextState, decision.resolution);
      const unlockedContactIds = listUnlockedTelexCharacterIds(this.database, sessionId);
      const declaredInitiativeContacts =
        campaign.storyNodes.find((node) => node.id === decision.nextState.focusedStoryNodeId)
          ?.initiativeContactIds ?? [];
      let director = '';
      let directorInitiatives: TelexInitiativeProposal[] = [];
      let npcCreationNeeds: NpcCreationNeed[] = [];
      let directorBackgroundNeeds: BackgroundNpcNeed[] = [];
      let locationCreationNeeds: ReturnType<typeof DirectorProposalSchema.parse>['locationNeeds'] =
        [];
      const pendingLocationProfiles: LocationProfile[] = [];
      const pendingLocationConnections: LocationConnection[] = [];
      const pendingLocationBindings: Array<{
        id: string;
        parentLocationId: string | null;
        labels: string[];
      }> = [];
      let directorMovements: ReturnType<
        typeof DirectorProposalSchema.parse
      >['autonomousMovements'] = [];
      if (
        decision.forceDirector ||
        attempt.inputMode === 'story' ||
        attempt.freedom >= 35 ||
        significantEvent
      ) {
        const direction = await this.callStructured(
          'director',
          session.modelProfileId,
          attempt,
          calls,
          DirectorProposalSchema,
          [
            {
              role: 'system',
              content: `你是剧情导演。当前是${inputModeLabel(attempt.inputMode)}，叙事自由度为${attempt.freedom}/100。${freedomPolicy(attempt.inputMode, attempt.freedom)}导演只依据叙事自由度决定事件跨度；必须忽略上下文中的叙事细节度，细节度不得影响事件数量、NPC决定或剧情节点推进。剧情模式的story-narration-contract是本轮玩家意图蓝本，不是已经发生的前情：优先保证high节点被从头呈现，medium节点自然承接，low节点允许通过自然描写省略；excludedBeats不得写成已发生。玩家输入是本轮最高剧情方向；剧情节点、任务和开放事项只是可选机会，绝不能命令玩家先处理它们，也不能因偏离主线而拒绝或改写输入。你可以提出NPC需要完成的剧情目标，但不得定义、统一或改写NPC的人格、口吻、口癖与关系姿态，这些由npc_voice职责依据正典决定。NPC可以提醒、邀请或自行行动，但不得强迫响应。只有本回合发生重大事件且已解锁联系人确有必要主动商讨时，才可在telexInitiatives中提出至多2项通信契机。剧情模式中若玩家明确引入当前目录没有且需要复现的命名人物，应在npcCreationNeeds提出需求；行动模式不得创建人物。无姓名、只服务本轮且无需复现的职业或群体称谓放入backgroundNpcNeeds，不得给它们命名、设定秘密或未来承诺。既有正典身份和明确姓名不得作为背景人物。玩家或剧情明确提及目录外、需要复现且符合当前父地点的命名地点时，在locationNeeds提出需求，不得直接编造最终地点资料。高自由度下如需与当前行动直接相关的移动，可在autonomousMovements提出，但不得绕过路线、门禁或替主角作关键决定。不得改变权威判定、违反正典、泄露未知秘密。只返回JSON。`,
            },
            {
              role: 'user',
              content: `玩家地点提及：${storyDirective?.unresolvedLocationMentions.join('、') || '无'}\n已知地点：${campaign.locations.map((location) => `${location.id}:${location.name}`).join('、')}\n已解锁联系人：${
                unlockedContactIds
                  .map((id) => `${id}:${decision.nextState.entities[id]?.name ?? id}`)
                  .join('、') || '无'
              }\n场景建议联系人：${declaredInitiativeContacts.join('、') || '无'}\n\n场景上下文：\n${renderContext(context)}`,
            },
          ],
        );
        director = `叙事重点：${direction.focus}\n语气：${direction.tone}\n避免：${direction.avoid.join('、')}`;
        directorInitiatives = significantEvent ? direction.telexInitiatives : [];
        npcCreationNeeds = direction.npcCreationNeeds;
        directorBackgroundNeeds = direction.backgroundNpcNeeds;
        locationCreationNeeds = direction.locationNeeds;
        directorMovements = direction.autonomousMovements;
      }

      locationCreationNeeds = collectStoryLocationNeeds(
        locationCreationNeeds,
        storyDirective,
        campaign,
        decision.nextState.locationId,
      );
      locationCreationNeeds = locationCreationNeeds.map((need) =>
        normalizeLocationCreationNeed(need, campaign, decision.nextState.locationId),
      );
      const requiredLocationLabels = storyDirective?.unresolvedLocationMentions ?? [];
      // 玩家剧情需求优先建档，避免被导演需求挤占每回合容量。
      const playerLocationNeeds = locationCreationNeeds.filter(
        (need) => need.reason === STORY_LOCATION_NEED_REASON,
      );
      const orderedLocationNeeds = [
        ...playerLocationNeeds,
        ...locationCreationNeeds.filter((need) => need.reason !== STORY_LOCATION_NEED_REASON),
      ];

      for (const need of orderedLocationNeeds.slice(0, Math.max(2, playerLocationNeeds.length))) {
        const required = isRequiredStoryLocationNeed(need, requiredLocationLabels);
        if (
          !need.evidenceEntryIds.every((id) => context.entries.some((entry) => entry.id === id))
        ) {
          if (required)
            throw new TurnFailure(
              'location_resolution_failed',
              `新地点“${need.temporaryLabel}”缺少可验证的来源证据。`,
            );
          continue;
        }
        if (!campaign.locations.some((location) => location.id === need.parentLocationId)) {
          if (required)
            throw new TurnFailure(
              'location_resolution_failed',
              `新地点“${need.temporaryLabel}”的父地点不存在。`,
            );
          continue;
        }
        const proposal = await this.callStructured(
          'location',
          session.modelProfileId,
          attempt,
          calls,
          LocationCreationProposalSchema,
          [
            {
              role: 'system',
              content:
                '你是当前世界的地点建档模型。只为当前玩家输入或导演需求中确需复现的地点建档；严格遵守世界包、地点层级和现有门禁。parentLocationId必须等于已确认的父地点，不得擅自改换层级。地点必须继承父地点所属区域，不得创建区域、门户或跨区域路线；isGate、areaId和ownerCharacterIds由程序决定。不得创建受保护正典地点或绕过既有访问条件。路线只能连接到所给已知地点；没有可验证路线时返回空routes。evidenceEntryIds只能引用实际上下文ID。只返回JSON。',
            },
            {
              role: 'user',
              content: `地点需求：${JSON.stringify(need)}\n玩家输入：${attempt.playerText}\n已知地点：${campaign.locations.map((location) => `${location.id}:${location.name}:${location.scale}`).join('、')}\n上下文：\n${renderContext(context)}`,
            },
          ],
        );
        const collisionLocation = campaign.locations.find((location) =>
          [location.name, ...location.aliases].includes(proposal.name),
        );
        if (collisionLocation) {
          // 地点已存在时复用既有地点：登记绑定标签，让剧情移动绑定到它而不是静默丢弃需求。
          pendingLocationBindings.push({
            id: collisionLocation.id,
            parentLocationId: collisionLocation.parentLocationId,
            labels: [
              need.temporaryLabel,
              need.suggestedName ?? '',
              proposal.name,
              ...proposal.aliases,
            ].filter(Boolean),
          });
          continue;
        }
        if (
          !proposal.evidenceEntryIds.every((id) => context.entries.some((entry) => entry.id === id))
        ) {
          if (required)
            throw new TurnFailure(
              'location_resolution_failed',
              `新地点“${need.temporaryLabel}”引用了当前上下文之外的证据。`,
            );
          continue;
        }
        // The parent selected by the deterministic need resolver is authoritative.
        // A location model may confuse an area/container node (for example the
        // city) with the actual interactive parent (for example the campus).
        // Repair that structural field instead of turning an otherwise valid
        // story request into a blocked turn.
        const authoritativeParentLocationId = need.parentLocationId;
        const id = `generated-location-${randomUUID()}`;
        const parentLocation = campaign.locations.find(
          (location) => location.id === authoritativeParentLocationId,
        );
        if (!parentLocation) {
          if (required)
            throw new TurnFailure(
              'location_resolution_failed',
              `新地点“${need.temporaryLabel}”的父地点不存在。`,
            );
          continue;
        }
        const profile = LocationProfileSchema.parse({
          id,
          source: 'generated',
          name: proposal.name,
          aliases: proposal.aliases,
          scale: proposal.scale,
          type: proposal.type,
          parentLocationId: authoritativeParentLocationId,
          areaId: parentLocation.areaId,
          isGate: false,
          ownerCharacterIds: [],
          description: proposal.description,
          internalNotes: proposal.internalNotes,
          facilities: proposal.facilities,
          accessSummary: proposal.accessSummary,
          defaultParticipantIds: proposal.defaultParticipantIds,
          requiredLoreIds: [],
          telexTerminal: proposal.telexTerminal,
          visibility: proposal.visibility,
          knownBy: [...new Set([...proposal.knownBy, decision.nextState.player.id])],
          createdTurn: nextSequence,
        });
        // Routes are advisory model output. Keep only targets that satisfy the
        // authoritative area/routing service; malformed, cross-area, or blocked
        // suggestions are discarded and the parent route is supplied below.
        const reachableRouteTargets = proposal.routes.filter((route) => {
          if (route.blockedReason !== null) return false;
          const target = campaign.locations.find((location) => location.id === route.toLocationId);
          return Boolean(
            target &&
            target.areaId === parentLocation.areaId &&
            findKnownLocationRoute(
              decision.nextState,
              campaign,
              decision.nextState.locationId ?? '',
              target.id,
            ),
          );
        });
        if (reachableRouteTargets.length === 0) {
          const parentRoute = findKnownLocationRoute(
            decision.nextState,
            campaign,
            decision.nextState.locationId ?? '',
            authoritativeParentLocationId,
          );
          if (!parentRoute) {
            if (required)
              throw new TurnFailure(
                'location_resolution_failed',
                `新地点“${need.temporaryLabel}”的父地点当前不可达。`,
              );
            continue;
          }
          reachableRouteTargets.push({
            toLocationId: authoritativeParentLocationId,
            bidirectional: true,
            travelTurns: 1,
            blockedReason: null,
          });
        }
        const connections = [
          ...new Map(reachableRouteTargets.map((route) => [route.toLocationId, route])).values(),
        ]
          .slice(0, 4)
          .map((route) =>
            LocationConnectionSchema.parse({
              id: randomUUID(),
              fromLocationId: id,
              toLocationId: route.toLocationId,
              bidirectional: route.bidirectional,
              travelTurns: route.travelTurns,
              known: true,
              blockedReason: route.blockedReason,
              conditions: [],
              source: 'generated',
            }),
          );
        pendingLocationProfiles.push(profile);
        pendingLocationConnections.push(...connections);
        pendingLocationBindings.push({
          id: profile.id,
          parentLocationId: profile.parentLocationId,
          labels: [
            need.temporaryLabel,
            need.suggestedName ?? '',
            profile.name,
            ...profile.aliases,
          ].filter(Boolean),
        });
        const dynamicLocation: CampaignManifest['locations'][number] = {
          id: profile.id,
          name: profile.name,
          aliases: profile.aliases,
          scale: profile.scale,
          type: profile.type,
          parentLocationId: profile.parentLocationId,
          areaId: profile.areaId,
          isGate: profile.isGate,
          ownerCharacterIds: profile.ownerCharacterIds,
          description: profile.description,
          facilities: profile.facilities,
          initiallyKnown: false,
          connections: connections.map((connection) => ({
            toLocationId: connection.toLocationId,
            travelTurns: connection.travelTurns,
            conditions: [],
            ...(connection.blockedReason ? { blockedReason: connection.blockedReason } : {}),
          })),
          defaultParticipantIds: profile.defaultParticipantIds,
          requiredLoreIds: [],
          telexTerminal: profile.telexTerminal,
        };
        const locations = campaign.locations.map((location) => ({
          ...location,
          connections: [...location.connections],
        }));
        locations.push(dynamicLocation);
        for (const connection of connections.filter((item) => item.bidirectional)) {
          const existing = locations.find((location) => location.id === connection.toLocationId);
          existing?.connections.push({
            toLocationId: id,
            travelTurns: connection.travelTurns,
            conditions: [],
            ...(connection.blockedReason ? { blockedReason: connection.blockedReason } : {}),
          });
        }
        campaign = { ...campaign, locations };
        decision.nextState.knownLocationIds = [
          ...new Set([...decision.nextState.knownLocationIds, id]),
        ];
        context.entries.push({
          id: `generated-location:${id}`,
          source: 'state',
          reason: '本轮获批的动态地点',
          estimatedTokens: estimateTokens(JSON.stringify(profile)),
          mandatory: true,
          content: JSON.stringify(profile),
        });
      }

      if (storyDirective) {
        storyDirective = bindStoryDirectiveLocations(
          storyDirective,
          campaign,
          pendingLocationBindings,
        );
        const unresolvedMovement = storyDirective.declarations.find(
          (declaration) =>
            declaration.kind === 'movement' && declaration.core && !declaration.targetLocationId,
        );
        if (unresolvedMovement)
          throw new TurnFailure(
            'location_resolution_failed',
            `无法唯一确认剧情地点：${unresolvedMovement.description}`,
          );
        decision = applyStoryDirectiveMovements(decision, storyDirective, campaign);
      } else if (
        pendingLocationProfiles.length > 0 &&
        intent.intent === 'move' &&
        decision.resolution.approvedLocationPath.length === 0
      ) {
        const destination = pendingLocationProfiles.find((profile) =>
          [profile.name, ...profile.aliases].some((name) => attempt.playerText.includes(name)),
        );
        const target = destination
          ? campaign.locations.find((location) => location.id === destination.id)
          : null;
        const route = target
          ? findKnownLocationRoute(
              decision.nextState,
              campaign,
              decision.nextState.locationId ?? '',
              target.id,
            )
          : null;
        if (target && route) {
          const from = decision.nextState.locationId;
          applyLocationToState(decision.nextState, target);
          decision.resolution.accepted = true;
          decision.resolution.failureKind = 'none';
          decision.resolution.rejectionReason = undefined;
          decision.resolution.fromLocationId = from;
          decision.resolution.toLocationId = target.id;
          decision.resolution.approvedLocationPath = route.path;
        }
      }
      if (storyDirective || pendingLocationProfiles.length > 0) {
        ruleKnowledgeEvents = buildRuleKnowledgeEvents(attempt, decision.resolution);
        context = buildNarrativeContext(this.database, {
          state: decision.nextState,
          campaign,
          playerText: attempt.playerText,
          inputMode: attempt.inputMode,
          freedom: attempt.freedom,
          detail: attempt.detail,
          resolution: decision.resolution,
          storyNarrationContract: currentStoryNarrationContract(),
          budgetTokens: budget,
        });
        appendLocationPlanContext(context, decision.resolution);
      }

      if (decision.resolution.accepted && attempt.freedom >= 70 && directorMovements.length > 0) {
        const beforeLocation = decision.nextState.locationId;
        for (const proposal of directorMovements.slice(0, 4)) {
          if (proposal.fromLocationId !== decision.nextState.locationId) continue;
          const destination = campaign.locations.find(
            (location) => location.id === proposal.toLocationId,
          );
          const route = destination
            ? findKnownLocationRoute(
                decision.nextState,
                campaign,
                decision.nextState.locationId ?? '',
                destination.id,
              )
            : null;
          if (!destination || !route) continue;
          applyLocationToState(decision.nextState, destination, proposal.companionIds);
          decision.nextState.knownLocationIds = [
            ...new Set([...decision.nextState.knownLocationIds, ...route.path]),
          ];
          decision.resolution.approvedLocationPath.push(
            ...(decision.resolution.approvedLocationPath.length > 0
              ? route.path.slice(1)
              : route.path),
          );
        }
        if (decision.nextState.locationId !== beforeLocation) {
          decision.resolution.fromLocationId ??= beforeLocation;
          decision.resolution.toLocationId = decision.nextState.locationId;
          decision.resolution.stateChanges.push({
            path: 'locationId',
            operation: 'set',
            value: decision.nextState.locationId,
            reason: '采用与本轮行动直接相关、且已通过路线与门禁校验的导演移动。',
          });
          context = buildNarrativeContext(this.database, {
            state: decision.nextState,
            campaign,
            playerText: attempt.playerText,
            inputMode: attempt.inputMode,
            freedom: attempt.freedom,
            detail: attempt.detail,
            resolution: decision.resolution,
            storyNarrationContract: currentStoryNarrationContract(),
            budgetTokens: budget,
          });
          appendLocationPlanContext(context, decision.resolution);
        }
      }

      if (
        decision.resolution.approvedLocationPath.length > 0 &&
        !decision.resolution.stateChanges.some((change) => change.path === 'locationId')
      )
        decision.resolution.stateChanges.push({
          path: 'locationId',
          operation: 'set',
          value: decision.nextState.locationId,
          reason: `应用本轮获批的权威移动路径：${decision.resolution.approvedLocationPath.join(' → ')}`,
        });
      if (decision.resolution.approvedLocationPath.length > 0) {
        refreshResolutionContext(context, decision.resolution);
        appendLocationPlanContext(context, decision.resolution);
      }

      const pendingNpcProfiles: SessionCharacterProfile[] = [];
      if (npcCreationNeeds.length > 0) {
        if (attempt.inputMode !== 'story') npcCreationNeeds = [];
        const demotedNeeds = npcCreationNeeds.filter(
          (need) => !need.recurring && !need.suggestedName?.trim(),
        );
        directorBackgroundNeeds.push(
          ...demotedNeeds.map((need) => ({
            roleLabel: need.temporaryLabel,
            group: false,
            sceneFunction: need.plotFunction,
            dialoguePurpose: need.reason,
            evidenceEntryIds: need.evidenceEntryIds,
          })),
        );
        npcCreationNeeds = npcCreationNeeds.filter(
          (need) => need.recurring || Boolean(need.suggestedName?.trim()),
        );
        for (const need of npcCreationNeeds.slice(0, 2)) {
          if (
            !need.evidenceEntryIds.every((id) => context.entries.some((entry) => entry.id === id))
          )
            continue;
          const proposal = await this.callStructured(
            'npc',
            session.modelProfileId,
            attempt,
            calls,
            NpcCreationProposalSchema,
            [
              {
                role: 'system',
                content:
                  '你是当前世界的人物建档模型。只能为当前已证实剧情需求创建命名人物；遵守世界包、人物知识边界和既有正典。不得创建或冒充核心正典身份或既有正典人物。evidenceEntryIds只能引用所给上下文ID。只返回JSON。',
              },
              {
                role: 'user',
                content: `人物需求：${JSON.stringify(need)}\n既有人物：${listSessionCharacterProfiles(
                  this.database,
                  sessionId,
                )
                  .map((item) => `${item.characterId}:${item.displayName}`)
                  .join('、')}\n上下文：\n${renderContext(context)}`,
              },
            ],
          );
          const profile = buildGeneratedProfile(
            sessionId,
            decision.nextState.worldTime.turn + 1,
            decision.nextState.player.id,
            proposal,
          );
          validateGeneratedProfile(
            profile,
            proposal.evidenceEntryIds,
            context.entries.map((entry) => entry.id),
          );
          pendingNpcProfiles.push(profile);
          decision.nextState.entities[profile.characterId] = {
            id: profile.characterId,
            type: 'character',
            name: profile.displayName,
            locationId: decision.nextState.locationId,
            attributes: { role: profile.occupation, known: true, generated: true },
            conditions: [],
          };
          if (!decision.nextState.activeSceneCharacterIds.includes(profile.characterId))
            decision.nextState.activeSceneCharacterIds.push(profile.characterId);
        }
      }

      playerBackgroundNeeds = normalizeBackgroundNpcNeeds({
        playerNeeds: playerBackgroundNeeds,
        directorNeeds: directorBackgroundNeeds,
        persistentLabels: pendingNpcProfiles.map((profile) => profile.displayName),
        knownCharacterNames: knownCharacterProfiles.flatMap((profile) => [
          profile.displayName,
          ...profile.aliases,
        ]),
      })
        .filter((need) => !hasExplicitNameForRole(attempt.playerText, need.roleLabel))
        .flatMap((need) => {
          if (need.source === 'player')
            return [{ ...need, evidenceEntryIds: ['player-input-contract'] }];
          return need.evidenceEntryIds.every((id) =>
            context.entries.some((entry) => entry.id === id),
          )
            ? [need]
            : [];
        });
      const backgroundActors = buildEphemeralBackgroundNpcs({
        sessionId,
        turnSequence: nextSequence,
        needs: playerBackgroundNeeds,
      });

      const preparedNpcVoice = await this.prepareNpcVoice(
        session.modelProfileId,
        attempt,
        calls,
        context,
        decision.nextState,
        campaign,
        decision.resolution,
        pendingNpcProfiles,
        backgroundActors,
        director,
      );
      context = preparedNpcVoice.context;
      const npcVoiceContext = preparedNpcVoice.voiceContext;

      attempt = this.stage(attempt, 'generating', '正在生成叙事首稿');
      let telexReplyPlan: TelexReplyPlan | undefined;
      const deliveries: PendingCorrespondenceDelivery[] = [];
      const dispatchJobs: Array<{
        id: string;
        characterId: string;
        kind: 'reply' | 'initiative';
        replyToMessageId: string | null;
        triggerTurnId: string;
        purpose: string;
        requiredFactIds: string[];
        dueTurn: number;
        dedupeKey: string;
        status: 'pending' | 'failed';
        lastErrorCode: string | null;
      }> = [];
      const outgoingMessageId =
        attempt.channel === 'telex' && attempt.targetEntityId && decision.resolution.accepted
          ? randomUUID()
          : null;

      deliveries.push(
        ...(await this.prepareDueCorrespondenceDeliveries({
          sessionId,
          currentTurn: nextSequence,
          profileId: session.modelProfileId,
          attempt,
          calls,
          state: decision.nextState,
          campaign,
          resolution: decision.resolution,
          currentKnowledgeEvents: ruleKnowledgeEvents,
        })),
      );
      if (attempt.channel === 'telex' && attempt.targetEntityId && decision.resolution.accepted) {
        try {
          const dossier = getCharacterDossierManifest(
            this.database,
            sessionId,
            attempt.targetEntityId,
          );
          const correspondenceLimits = await this.providers.limitsFor(
            'correspondence',
            session.modelProfileId,
          );
          if (!correspondenceLimits)
            throw new TurnFailure('model_profile_required', '角色电报模型尚未配置。');
          const planningContext = buildCorrespondenceContext(this.database, {
            state: decision.nextState,
            campaign,
            characterId: attempt.targetEntityId,
            currentMessage: attempt.playerText,
            purpose: '判断收到当前来电后的回复时机',
            resolution: decision.resolution,
            currentKnowledgeEvents: ruleKnowledgeEvents,
            budgetTokens: Math.max(
              1024,
              Math.min(
                Math.floor(correspondenceLimits.contextWindow * 0.5),
                correspondenceLimits.contextWindow - correspondenceLimits.maxOutputTokens - 768,
              ),
            ),
          });
          const proposed = await this.callStructured(
            'correspondence',
            session.modelProfileId,
            attempt,
            calls,
            TelexReplyPlanSchema,
            [
              {
                role: 'system',
                content:
                  '你负责判断角色收到私人电报后的回复时机。只能返回JSON，不得替角色泄露未知事实。',
              },
              {
                role: 'user',
                content: `收件人：${dossier.displayName}\n回复风格：${dossier.telex.responseStyle}\n忙碌规则：${dossier.telex.busyRule}\n允许延迟：${dossier.telex.responseDelayMin}-${dossier.telex.responseDelayMax}回合\n只决定回复时机，不撰写回复正文。\n\n知识安全上下文：\n${renderCorrespondenceContext(planningContext)}`,
              },
            ],
          );
          telexReplyPlan = {
            ...proposed,
            delayTurns: Math.max(
              dossier.telex.responseDelayMin,
              Math.min(dossier.telex.responseDelayMax, proposed.delayTurns),
            ),
          };
        } catch {
          telexReplyPlan = { disposition: 'delayed', delayTurns: 1, rationale: '等待后台重试' };
        }
        if (telexReplyPlan.disposition === 'immediate' && outgoingMessageId) {
          try {
            deliveries.push(
              await this.generateCorrespondenceDelivery({
                sessionId,
                characterId: attempt.targetEntityId,
                origin: 'reply',
                replyToId: outgoingMessageId,
                jobId: null,
                currentMessage: attempt.playerText,
                purpose: '回复玩家刚刚发来的私人通信',
                state: decision.nextState,
                campaign,
                resolution: decision.resolution,
                currentKnowledgeEvents: ruleKnowledgeEvents,
                profileId: session.modelProfileId,
                attempt,
                calls,
                ordinal: 30 + deliveries.length,
              }),
            );
          } catch (error) {
            const failure = normalizeTurnFailure(error);
            if (failure.code.startsWith('npc_voice_')) throw failure;
            dispatchJobs.push({
              id: randomUUID(),
              characterId: attempt.targetEntityId,
              kind: 'reply',
              replyToMessageId: outgoingMessageId,
              triggerTurnId: turnId,
              purpose: '回复玩家刚刚发来的私人通信',
              requiredFactIds: [],
              dueTurn: nextSequence + 1,
              dedupeKey: `reply:${outgoingMessageId}`,
              status: 'failed',
              lastErrorCode: failure.code,
            });
          }
        } else if (telexReplyPlan.disposition === 'delayed' && outgoingMessageId) {
          dispatchJobs.push({
            id: randomUUID(),
            characterId: attempt.targetEntityId,
            kind: 'reply',
            replyToMessageId: outgoingMessageId,
            triggerTurnId: turnId,
            purpose: '回复玩家此前发来的私人通信',
            requiredFactIds: [],
            dueTurn: nextSequence + Math.max(1, telexReplyPlan.delayTurns),
            dedupeKey: `reply:${outgoingMessageId}`,
            status: 'pending',
            lastErrorCode: null,
          });
        }
      }

      const unlockedContacts = new Set(unlockedContactIds);
      for (const initiative of directorInitiatives.slice(0, 2)) {
        if (!unlockedContacts.has(initiative.characterId)) continue;
        if (!this.canCreateInitiative(sessionId, initiative, nextSequence)) continue;
        const initiativeJobId = randomUUID();
        const initiativeDedupeKey = `initiative:${initiative.characterId}:${initiative.dedupeKey}`;
        try {
          const delivery = await this.generateCorrespondenceDelivery({
            sessionId,
            characterId: initiative.characterId,
            origin: 'initiative',
            replyToId: null,
            jobId: initiativeJobId,
            purpose: initiative.purpose,
            requiredFactIds: initiative.referencedFactIds,
            state: decision.nextState,
            campaign,
            resolution: decision.resolution,
            currentKnowledgeEvents: ruleKnowledgeEvents,
            profileId: session.modelProfileId,
            attempt,
            calls,
            ordinal: 40 + deliveries.length,
          });
          dispatchJobs.push({
            id: initiativeJobId,
            characterId: initiative.characterId,
            kind: 'initiative',
            replyToMessageId: null,
            triggerTurnId: turnId,
            purpose: initiative.purpose,
            requiredFactIds: initiative.referencedFactIds,
            dueTurn: nextSequence,
            dedupeKey: initiativeDedupeKey,
            status: 'pending',
            lastErrorCode: null,
          });
          deliveries.push(delivery);
        } catch (error) {
          const failure = normalizeTurnFailure(error);
          if (failure.code.startsWith('npc_voice_')) throw failure;
          dispatchJobs.push({
            id: initiativeJobId,
            characterId: initiative.characterId,
            kind: 'initiative',
            replyToMessageId: null,
            triggerTurnId: turnId,
            purpose: initiative.purpose,
            requiredFactIds: initiative.referencedFactIds,
            dueTurn: nextSequence + 1,
            dedupeKey: initiativeDedupeKey,
            status: 'failed',
            lastErrorCode: failure.code,
          });
        }
      }

      context = appendPendingCorrespondence(context, deliveries);

      let narration = await this.generateNarration(
        session.modelProfileId,
        attempt,
        calls,
        context,
        director,
      );

      attempt = this.stage(attempt, 'validating', '正在统一检查叙事');
      let validation = await this.validateNarrationCandidate({
        sessionId,
        profileId: session.modelProfileId,
        attempt,
        calls,
        context,
        narration,
        pendingProfiles: pendingNpcProfiles,
        backgroundActors,
        voiceContext: npcVoiceContext,
        campaign,
        resolution: decision.resolution,
      });
      const initialValidation = validation;
      if (hasNarrativeValidationIssues(validation)) {
        narration = await this.generateNarration(
          session.modelProfileId,
          attempt,
          calls,
          context,
          `${director}\n${formatNarrativeValidationCorrection(validation)}`,
        );
        validation = await this.validateNarrationCandidate({
          sessionId,
          profileId: session.modelProfileId,
          attempt,
          calls,
          context,
          narration,
          pendingProfiles: pendingNpcProfiles,
          backgroundActors,
          voiceContext: npcVoiceContext,
          campaign,
          resolution: decision.resolution,
        });
      }
      const hardConflicts = formatNarrativeValidationHardConflicts(validation);
      if (hardConflicts.length > 0) {
        saveBlockedContinuityDraft(this.database, {
          attemptId: attempt.id,
          narration,
          hardConflicts,
        });
        throw narrativeValidationFailure(
          validation,
          listSessionCharacterProfiles(this.database, sessionId).concat(pendingNpcProfiles),
        );
      }
      context = appendNarrativeValidationDiagnostic(context, initialValidation, validation);
      const continuity = validation.continuity;

      const now = new Date().toISOString();
      const nextState = {
        ...decision.nextState,
        worldTime: { ...decision.nextState.worldTime, turn: nextSequence },
      };
      const knowledgeEvents = [
        ...ruleKnowledgeEvents.map((event) => ({ ...event, source: 'rule' as const })),
        ...sanitizeContinuityKnowledgeEvents(
          continuity.knowledgeEvents,
          attempt,
          decision.resolution,
          nextState,
        ).map((event) => ({ ...event, source: 'continuity' as const })),
      ];
      let npcTurnPlan: NpcTurnPlan = NpcTurnPlanSchema.parse({});
      try {
        npcTurnPlan = await this.callStructured(
          'npc',
          session.modelProfileId,
          attempt,
          calls,
          NpcTurnPlanSchema,
          [
            {
              role: 'system',
              content:
                '根据本轮已确认行动与最终正文提出正式人物关系更新和至多1项NPC人物事件。npc-background人物及其匿名称谓只在本轮有效，必须完全排除，不得为其建立关系、事件、联系人或后续事项。必须有输入、权威判定、正文或历史事实证据。不得为core人物提出离屏婚姻、背叛、辞任、死亡或身份公开。无必要变化返回空数组。只返回JSON。',
            },
            {
              role: 'user',
              content: `本轮输入：${attempt.playerText}\n判定：${JSON.stringify(decision.resolution)}\n最终正文：${narration}\n人物：${listSessionCharacterProfiles(
                this.database,
                sessionId,
              )
                .concat(pendingNpcProfiles)
                .map((p) => `${p.characterId}:${p.displayName}:${p.tier}`)
                .join('、')}\n证据ID：${context.entries.map((e) => e.id).join('、')}`,
            },
          ],
        );
      } catch (error) {
        if (!(error instanceof TurnFailure)) throw error;
        npcTurnPlan = NpcTurnPlanSchema.parse({});
      }
      syncPlotTaskProgress(this.database, sessionId, turnId, nextSequence, nextState);
      commitActionTurn(this.database, {
        attempt,
        turn: {
          turnId,
          sessionId,
          sequence: nextSequence,
          playerAction: {
            id: randomUUID(),
            sessionId,
            text: attempt.playerText,
            inputMode: attempt.inputMode,
            freedom: attempt.freedom,
            detail: attempt.detail,
            channel: attempt.channel,
            targetEntityId: attempt.targetEntityId,
            submittedAt: attempt.createdAt,
          },
          resolution: decision.resolution,
          narration,
          createdAt: now,
        },
        nextState,
        contextManifest: context,
        modelCalls: calls,
        sceneParticipantIds: nextState.activeSceneCharacterIds,
        knowledgeEvents,
        deliveries,
        dispatchJobs,
        ...(attempt.channel === 'telex' &&
        attempt.targetEntityId &&
        outgoingMessageId &&
        decision.resolution.accepted
          ? {
              telex: {
                characterId: attempt.targetEntityId,
                body: attempt.playerText,
                messageId: outgoingMessageId,
              },
            }
          : {}),
        applyDerived: () => {
          for (const profile of pendingLocationProfiles) {
            persistGeneratedLocation(
              this.database,
              sessionId,
              profile,
              pendingLocationConnections.filter(
                (connection) => connection.fromLocationId === profile.id,
              ),
            );
            createNotification(this.database, {
              sessionId,
              type: 'location_discovered',
              title: `发现地点：${profile.name}`,
              message: profile.description,
              entityId: profile.id,
              createdTurn: nextSequence,
            });
          }
          if (
            decision.resolution.toLocationId &&
            decision.resolution.approvedLocationPath.length > 0
          )
            recordLocationVisit(this.database, {
              sessionId,
              turnId,
              turnSequence: nextSequence,
              fromLocationId: decision.resolution.fromLocationId,
              toLocationId: decision.resolution.toLocationId,
              path: decision.resolution.approvedLocationPath,
              discovered: pendingLocationProfiles.some(
                (profile) => profile.id === decision.resolution.toLocationId,
              ),
            });
          if (
            pendingLocationProfiles.length > 0 ||
            decision.resolution.approvedLocationPath.length > 0
          ) {
            const generation = this.database.client
              .prepare('SELECT timeline_generation AS generation FROM game_sessions WHERE id = ?')
              .get(sessionId) as { generation: number };
            this.database.client
              .prepare(
                `INSERT INTO location_simulation_jobs
                 (id, session_id, kind, payload_json, timeline_generation, status,
                  attempts, last_error_code, created_at, updated_at)
                 VALUES (?, ?, 'archive', ?, ?, 'pending', 0, NULL, ?, ?)`,
              )
              .run(
                randomUUID(),
                sessionId,
                JSON.stringify({ turnId, turnSequence: nextSequence }),
                generation.generation,
                now,
                now,
              );
          }
          for (const profile of pendingNpcProfiles) {
            saveGeneratedCharacterProfile(this.database, profile);
            createNotification(this.database, {
              sessionId,
              type: 'character_created',
              title: `遇见新人物：${profile.displayName}`,
              message: profile.publicSummary,
              entityId: profile.characterId,
              createdTurn: nextSequence,
            });
          }
          applyNpcTurnPlan(
            this.database,
            sessionId,
            turnId,
            nextSequence,
            npcTurnPlan,
            context.entries.map((entry) => entry.id),
          );
          syncCharacterProgress(
            this.database,
            sessionId,
            nextState,
            decision.resolution.accepted ? (decision.resolution.targetEntityIds[0] ?? null) : null,
          );
          const changedTarget = decision.resolution.targetEntityIds[0];
          if (changedTarget) refreshAttitude(this.database, sessionId, nextState, changedTarget);
          if (changedTarget && appliedPreferenceIds.length > 0)
            recordPreferenceEvents(this.database, {
              sessionId,
              characterId: changedTarget,
              preferenceIds: appliedPreferenceIds,
              sceneId: nextState.campaignProgress.activeSceneId,
              turnSequence: nextSequence,
              deltas: socialDeltas,
            });
          if (changedTarget && socialOutcome?.keyImpression)
            addKeyImpression(
              this.database,
              sessionId,
              changedTarget,
              socialOutcome.keyImpression,
              nextSequence,
            );
          if (
            changedTarget &&
            decision.resolution.intent === 'request_telex_contact' &&
            socialOutcome?.grantTelexContact
          )
            try {
              acquireTelexContact(this.database, sessionId, changedTarget, nextSequence);
            } catch {
              // 不满足信任或角色渠道条件时，关系回合仍然有效，但不会泄露联系人存在。
            }
        },
      });
      for (const call of calls)
        insertModelCallRecord(this.database, sessionId, attempt.id, turnId, call);
      this.resolveLatestAttemptFailure(sessionId, attempt.id);
      if (this.storyArchive)
        void this.storyArchive.materializeSession(sessionId).catch(() => undefined);
      if (this.npcArchive)
        void this.npcArchive.materializeSession(sessionId).catch(() => undefined);
      if (this.locationArchive)
        void this.locationArchive.materializeSession(sessionId).catch(() => undefined);
      try {
        const recentTokens = context.entries
          .filter((entry) => entry.source === 'recent')
          .reduce((sum, entry) => sum + entry.estimatedTokens, 0);
        const needsCompression =
          decision.resolution.sceneAdvanced || recentTokens > context.budgetTokens * 0.25;
        if (needsCompression && !decision.resolution.sceneAdvanced) {
          this.database.client
            .prepare(
              `INSERT OR IGNORE INTO post_turn_jobs
               (id, session_id, turn_id, kind, status, attempts, role, created_at, updated_at)
               VALUES (?, ?, ?, 'memory_compression', 'pending', 0, 'memory_compression', ?, ?)`,
            )
            .run(randomUUID(), sessionId, turnId, now, now);
        }
        refreshSessionCheckpoint(this.database, sessionId, nextSequence);
        await this.extractMemory(
          sessionId,
          turnId,
          nextSequence,
          nextState,
          context,
          narration,
          knowledgeEvents,
          session.modelProfileId,
          attempt,
        );
        this.resolveDeterministicThreads(sessionId, turnId, nextSequence, nextState);
        await this.resolveTodos(
          sessionId,
          turnId,
          nextSequence,
          attempt.playerText,
          narration,
          session.modelProfileId,
          attempt,
        );
        if (needsCompression)
          await this.compressMemory(
            sessionId,
            turnId,
            nextSequence,
            nextState,
            session.modelProfileId,
            attempt,
          );
        refreshSessionCheckpoint(this.database, sessionId, nextSequence);
      } catch {
        // 回合已经正式提交；后台记忆任务的失败只保留在 post_turn_jobs 中。
      }
    } catch (error) {
      const failure = normalizeTurnFailure(error);
      this.recordAttemptLevelFailure(sessionId, attempt, calls, failure);
      const failureClass = classifyFailure(failure.code);
      updateActionAttempt(this.database, attempt.id, {
        status:
          failure.code === 'attempt_cancelled'
            ? 'cancelled'
            : failureClass === 'state_stale'
              ? 'stale'
              : failureClass === 'input_clarification'
                ? 'clarification_required'
                : 'retryable_failed',
        stageLabel:
          failureClass === 'state_stale'
            ? '状态已经变化'
            : failureClass === 'input_clarification'
              ? '需要补充行动说明'
              : '处理已安全暂停',
        errorCode: failure.code,
        errorDetail: failure.message,
        activeNodeId: null,
        activeRole: null,
        activeCallStartedAt: null,
      });
      for (const call of calls)
        insertModelCallRecord(this.database, sessionId, attempt.id, null, call);
    } finally {
      this.recoverySources.delete(attempt.id);
      this.checkpointOrdinals.delete(attempt.id);
      this.workflowBudgets.delete(attempt.id);
    }
  }

  async retryPostTurnJob(sessionId: string, jobId: string): Promise<void> {
    const job = this.database.client
      .prepare(
        `SELECT id, turn_id AS turnId, kind, status
         FROM post_turn_jobs WHERE id = ? AND session_id = ?`,
      )
      .get(jobId, sessionId) as
      { id: string; turnId: string; kind: string; status: string } | undefined;
    if (!job) throw new TurnFailure('post_turn_job_not_found', '后台整理任务不存在。');
    if (job.status !== 'failed')
      throw new TurnFailure('post_turn_job_not_retryable', '该后台整理任务当前不需要重试。');
    const attempt = getActionAttemptForTurn(this.database, sessionId, job.turnId);
    this.checkpointOrdinals.delete(attempt.id);
    const turn = getTurnById(this.database, sessionId, job.turnId);
    const state = getGameState(this.database, sessionId);
    const session = getSessionRow(this.database, sessionId);
    if (!state || !session.modelProfileId)
      throw new TurnFailure('session_not_found', '存档或模型方案不存在。');
    const contextRow = this.database.client
      .prepare(
        `SELECT context_manifest_json AS contextManifest
         FROM narrative_versions WHERE turn_id = ?
         ORDER BY version DESC LIMIT 1`,
      )
      .get(job.turnId) as { contextManifest: string } | undefined;
    const context = contextRow
      ? ContextManifestSchema.parse(JSON.parse(contextRow.contextManifest) as unknown)
      : ContextManifestSchema.parse({ entries: [], budgetTokens: 0, estimatedTokens: 0 });
    const now = new Date().toISOString();
    this.database.client
      .prepare(
        `UPDATE post_turn_jobs
         SET status = 'pending', last_error_code = NULL, failure_class = NULL,
             last_error_detail = NULL, next_retry_at = NULL, updated_at = ?
         WHERE id = ?`,
      )
      .run(now, jobId);
    try {
      if (job.kind === 'memory_extraction') {
        await this.extractMemory(
          sessionId,
          job.turnId,
          turn.sequence,
          state,
          context,
          turn.narration,
          [],
          session.modelProfileId,
          attempt,
        );
      } else if (job.kind === 'todo_resolution') {
        await this.resolveTodos(
          sessionId,
          job.turnId,
          turn.sequence,
          turn.playerAction.text,
          turn.narration,
          session.modelProfileId,
          attempt,
        );
      } else if (job.kind === 'memory_compression') {
        await this.compressMemory(
          sessionId,
          job.turnId,
          turn.sequence,
          state,
          session.modelProfileId,
          attempt,
        );
      } else {
        throw new TurnFailure('post_turn_job_invalid_kind', '后台整理任务类型无效。');
      }
    } finally {
      this.checkpointOrdinals.delete(attempt.id);
    }
  }

  async regenerate(sessionId: string, attemptId: string, turnId: string): Promise<void> {
    const calls: ModelCallSummary[] = [];
    let attempt = getActionAttempt(this.database, sessionId, attemptId);
    this.checkpointOrdinals.delete(attempt.id);
    try {
      const session = getSessionRow(this.database, sessionId);
      if (!session.modelProfileId)
        throw new TurnFailure('model_profile_required', '请先为存档选择模型方案。');
      const latest = getLatestTurn(this.database, sessionId);
      if (latest.turnId !== turnId)
        throw new TurnFailure('latest_turn_only', 'MVP只允许重新生成最新回合。');
      const state = getGameState(this.database, sessionId);
      if (!state) throw new TurnFailure('session_not_found', '存档不存在。');
      const campaign = getCampaignForSession(this.database, sessionId);
      const workflow = this.beginWorkflow(attempt, REGENERATION_WORKFLOW_TIMEOUT_MS);
      const regenerationStoryDirective =
        attempt.inputMode === 'story'
          ? withDeterministicLocationMentions(
              await this.parseStoryDirective(
                session.modelProfileId,
                attempt,
                calls,
                state,
                campaign,
              ),
              attempt,
              state,
              campaign,
            )
          : null;
      const unresolvedRegenerationMentions =
        regenerationStoryDirective?.unresolvedLocationMentions.filter(
          (mention) =>
            !campaign.locations.some((location) =>
              [location.name, ...location.aliases].some((name) => name === mention),
            ),
        ) ?? [];
      if (unresolvedRegenerationMentions.length > 0)
        throw new TurnFailure(
          'location_resolution_failed',
          `重新生成不支持引入新地点“${unresolvedRegenerationMentions[0]}”；请使用“修改后重新尝试”以完整解析该地点。`,
        );
      let regenerationIntent =
        attempt.inputMode === 'action' && attempt.channel === 'adventure'
          ? parseDeterministicIntent(attempt.playerText, state, campaign)
          : null;
      if (
        attempt.inputMode === 'action' &&
        attempt.channel === 'adventure' &&
        (!regenerationIntent ||
          (regenerationIntent.targetEntityIds.length === 0 &&
            ['talk', 'request'].includes(regenerationIntent.intent)))
      ) {
        const proposal = await this.callStructured(
          'intent',
          session.modelProfileId,
          attempt,
          calls,
          IntentProposalSchema,
          [
            {
              role: 'system',
              content:
                '重新解析最新行动文本，只识别行动意图与本轮匿名背景交谈对象。无姓名职业或群体称谓可放入backgroundNpcNeeds，evidenceEntryIds使用player-input-contract；明确姓名和正典身份不得作为背景人物。不得改变已提交回合的权威判定。只返回JSON。',
            },
            {
              role: 'user',
              content: `最新行动：${attempt.playerText}\n当前正式人物：${Object.values(
                state.entities,
              )
                .map((entity) => `${entity.id}:${entity.name}`)
                .join('、')}`,
            },
          ],
        );
        regenerationIntent = normalizeIntentProposal(attempt.playerText, state, proposal, campaign);
      }
      if (
        regenerationStoryDirective?.primaryIntent === 'clarify' ||
        regenerationStoryDirective?.ambiguity
      )
        throw new TurnFailure(
          'intent_clarification_required',
          regenerationStoryDirective.ambiguity ?? '请补充需要重新叙述的剧情节点。',
        );
      const limits = await this.providers.limitsFor('narrative', session.modelProfileId);
      if (!limits) throw new TurnFailure('model_profile_required', '叙事模型尚未配置。');
      const narrationPolicy = buildNarrativeOutputPolicy(
        attempt.inputMode,
        attempt.freedom,
        attempt.detail,
        limits.maxOutputTokens,
      );
      const workflowPrefix = 'regenerate';
      attempt = this.stage(attempt, 'retrieving', '正在重建最新回合上下文');
      let context = buildNarrativeContext(this.database, {
        state,
        campaign,
        playerText: attempt.playerText,
        inputMode: attempt.inputMode,
        freedom: attempt.freedom,
        detail: attempt.detail,
        resolution: latest.resolution,
        storyNarrationContract: regenerationStoryDirective
          ? buildStoryNarrationContract(
              attempt.playerText,
              regenerationStoryDirective,
              latest.resolution,
              attempt.freedom,
            )
          : null,
        excludeTurnId: turnId,
        budgetTokens: Math.max(
          1024,
          Math.min(
            Math.floor(limits.contextWindow * 0.7),
            limits.contextWindow -
              narrationPolicy.maxOutputTokens -
              Math.max(1024, Math.floor(limits.contextWindow * 0.1)),
          ),
        ),
      });
      context = appendCanonicalCorrespondence(
        context,
        listStoryCorrespondenceEvents(this.database, sessionId, turnId),
      );
      const regenerationBackgroundNeeds = normalizeBackgroundNpcNeeds({
        playerNeeds:
          regenerationStoryDirective?.backgroundNpcNeeds ??
          regenerationIntent?.backgroundNpcNeeds ??
          [],
        knownCharacterNames: listSessionCharacterProfiles(this.database, sessionId).flatMap(
          (profile) => [profile.displayName, ...profile.aliases],
        ),
      })
        .filter((need) => !hasExplicitNameForRole(attempt.playerText, need.roleLabel))
        .map((need) => ({ ...need, evidenceEntryIds: ['player-input-contract'] }));
      const regenerationBackgroundActors = buildEphemeralBackgroundNpcs({
        sessionId,
        turnSequence: latest.sequence,
        needs: regenerationBackgroundNeeds,
      });
      const preparedNpcVoice = await this.prepareNpcVoice(
        session.modelProfileId,
        attempt,
        calls,
        context,
        state,
        campaign,
        latest.resolution,
        [],
        regenerationBackgroundActors,
        '这是叙事重生成；人物正典、关系姿态和语言指纹不得改变。',
        workflowPrefix,
      );
      context = preparedNpcVoice.context;
      attempt = this.stage(attempt, 'generating', '正在重新生成叙事');
      workflow.assertRemaining(`${workflowPrefix}.narrative.initial`);
      this.markWorkflowNode(
        attempt,
        `${workflowPrefix}.narrative.initial`,
        'narrative',
        '正在生成叙事首稿',
      );
      let narration = await this.generateNarration(
        session.modelProfileId,
        attempt,
        calls,
        context,
        '这是叙事重生成：使用玩家最新输入模式、文本、自由度和细节度重新组织本轮叙事，但保持原权威判定与全部游戏状态不变。',
        workflowPrefix,
      );
      attempt = this.stage(attempt, 'validating', '正在检查人物与连续性');
      let validation = await this.validateNarrationCandidate({
        sessionId,
        profileId: session.modelProfileId,
        attempt,
        calls,
        context,
        narration,
        pendingProfiles: [],
        backgroundActors: regenerationBackgroundActors,
        voiceContext: preparedNpcVoice.voiceContext,
        campaign,
        resolution: latest.resolution,
        workflowNodePrefix: workflowPrefix,
      });
      const initialValidation = validation;
      if (hasNarrativeValidationIssues(validation)) {
        workflow.assertRemaining(`${workflowPrefix}.narrative.consistency-rewrite`);
        this.markWorkflowNode(
          attempt,
          `${workflowPrefix}.narrative.consistency-rewrite`,
          'narrative',
          '正在根据硬性冲突修正正文',
        );
        narration = await this.generateNarration(
          session.modelProfileId,
          attempt,
          calls,
          context,
          `这是叙事重生成；${formatNarrativeValidationCorrection(validation)}`,
          workflowPrefix,
        );
        validation = await this.validateNarrationCandidate({
          sessionId,
          profileId: session.modelProfileId,
          attempt,
          calls,
          context,
          narration,
          pendingProfiles: [],
          backgroundActors: regenerationBackgroundActors,
          voiceContext: preparedNpcVoice.voiceContext,
          campaign,
          resolution: latest.resolution,
          workflowNodePrefix: workflowPrefix,
        });
      }
      const hardConflicts = formatNarrativeValidationHardConflicts(validation);
      if (hardConflicts.length > 0) {
        saveBlockedContinuityDraft(this.database, {
          attemptId: attempt.id,
          narration,
          hardConflicts,
        });
        throw narrativeValidationFailure(
          validation,
          listSessionCharacterProfiles(this.database, sessionId),
        );
      }
      context = appendNarrativeValidationDiagnostic(context, initialValidation, validation);
      replaceLatestNarration(
        this.database,
        sessionId,
        turnId,
        {
          ...latest.playerAction,
          text: attempt.playerText,
          inputMode: attempt.inputMode,
          freedom: attempt.freedom,
          detail: attempt.detail,
          submittedAt: attempt.createdAt,
        },
        narration,
        context,
      );
      updateActionAttempt(this.database, attempt.id, {
        status: 'completed',
        stageLabel: '叙事已重新生成',
        turnId,
        errorCode: null,
        errorDetail: null,
        activeNodeId: null,
        activeRole: null,
        activeCallStartedAt: null,
      });
      for (const call of calls)
        insertModelCallRecord(this.database, sessionId, attempt.id, turnId, call);
      this.resolveLatestAttemptFailure(sessionId, attempt.id);
      if (this.storyArchive)
        void this.storyArchive.materializeSession(sessionId).catch(() => undefined);
    } catch (error) {
      const failure = normalizeTurnFailure(error);
      this.recordAttemptLevelFailure(sessionId, attempt, calls, failure);
      updateActionAttempt(this.database, attempt.id, {
        status: failure.code === 'attempt_cancelled' ? 'cancelled' : 'retryable_failed',
        stageLabel: failure.code === 'attempt_cancelled' ? '已取消本次生成' : '重新生成已安全暂停',
        errorCode: failure.code,
        errorDetail: failure.message,
        activeNodeId: null,
        activeRole: null,
        activeCallStartedAt: null,
      });
      for (const call of calls)
        insertModelCallRecord(this.database, sessionId, attempt.id, null, call);
    } finally {
      this.recoverySources.delete(attempt.id);
      this.checkpointOrdinals.delete(attempt.id);
      this.workflowBudgets.delete(attempt.id);
    }
  }

  private parseStoryDirective(
    profileId: string,
    attempt: TurnAttempt,
    calls: ModelCallSummary[],
    state: GameStateV4,
    campaign: CampaignManifest,
  ): Promise<StoryDirectiveProposal> {
    return this.callStructured('intent', profileId, attempt, calls, StoryDirectiveProposalSchema, [
      {
        role: 'system',
        content:
          '你解析玩家以第三人称给出的剧情蓝本。玩家描述的是本轮正文必须从头叙述的事件，不是已经发生、只需续写其后的前情。主角及其姓名、代号始终是有效实体，绝不能因为不在NPC目录而请求澄清。未知命名人物不构成澄清原因：若玩家希望其持续复现，保留为entity_introduction并让后续director/npc提出建档；若只是本轮人物，使用backgroundNpcNeeds。按原文先后顺序将所有明确事件拆成declarations，不得合并遗漏，不得因为当前任务、剧情机会、角色偏好或主线顺序拒绝。无姓名、只承担本轮简单互动的职业或群体称谓放入backgroundNpcNeeds，evidenceEntryIds使用player-input-contract；不得为其命名或补写长期背景。明确姓名和正典身份不得作为背景人物。只有真正歧义时填写ambiguity。targetLocationId只能使用提供的地点ID；玩家明确提到但目录中没有的地点必须原样放入unresolvedLocationMentions，对应movement声明的targetLocationId保持null，不能伪造ID。只返回JSON。',
      },
      {
        role: 'user',
        content: `剧情输入：${attempt.playerText}\n地点目录（全量，含未解锁）：${campaign.locations
          .map((location) => `${location.id}:${location.name}`)
          .join(
            '、',
          )}\n已知人物（主角始终是有效实体；未知命名人物请通过entity_introduction/npcCreationNeeds提出，不得因此阻断本轮）：${knownCharacterCatalog(
          state,
          campaign,
        )
          .map((entity) => `${entity.id}:${entity.name}`)
          .join('、')}`,
      },
    ]);
  }

  private stage(
    attempt: TurnAttempt,
    status: TurnAttempt['status'],
    stageLabel: string,
  ): TurnAttempt {
    return updateActionAttempt(this.database, attempt.id, { status, stageLabel });
  }

  private beginWorkflow(attempt: TurnAttempt, timeoutMs: number): WorkflowBudget {
    const workflow = new WorkflowBudget(timeoutMs);
    this.workflowBudgets.set(attempt.id, workflow);
    const next = updateActionAttempt(this.database, attempt.id, {
      executionStartedAt: new Date(workflow.startedAt).toISOString(),
      executionDeadlineAt: new Date(workflow.deadlineAt).toISOString(),
      activeNodeId: null,
      activeRole: null,
      activeCallStartedAt: null,
    });
    Object.assign(attempt, next);
    return workflow;
  }

  private activeWorkflow(attempt: TurnAttempt): WorkflowBudget | undefined {
    return this.workflowBudgets.get(attempt.id);
  }

  private markWorkflowNode(
    attempt: TurnAttempt,
    nodeId: string,
    role: ModelTaskRole | null,
    label: string,
  ): void {
    const startedAt = new Date().toISOString();
    updateActionAttempt(this.database, attempt.id, {
      stageLabel: label,
      activeNodeId: nodeId,
      activeRole: role,
      activeCallStartedAt: role ? startedAt : null,
    });
  }

  private async prepareNpcVoice(
    profileId: string,
    attempt: TurnAttempt,
    calls: ModelCallSummary[],
    context: ContextManifest,
    state: GameStateV4,
    campaign: CampaignManifest,
    resolution: ActionResolution,
    pendingProfiles: SessionCharacterProfile[],
    backgroundActors: EphemeralBackgroundNpc[],
    director: string,
    workflowNodePrefix = 'turn',
  ): Promise<{ context: ContextManifest; voiceContext: NpcVoiceContext | null }> {
    const voiceContext = buildNpcVoiceContext(this.database, {
      state,
      campaign,
      resolution,
      pendingProfiles,
      backgroundActors,
    });
    if (voiceContext.characterIds.length === 0) return { context, voiceContext: null };
    let nextContext = attachNpcContextEntries(context, voiceContext.safeEntries);
    let rawPlan: z.infer<typeof NpcVoiceRawPlanSchema>;
    try {
      rawPlan = await this.callStructured(
        'npc_voice',
        profileId,
        attempt,
        calls,
        NpcVoiceRawPlanSchema,
        [
          {
            role: 'system',
            content:
              '你是NPC人格表演规划模型。为每一名给定人物分别生成一条结构化cue，覆盖全部人物且不得新增人物。strict人物必须忠实保持正典、动机和关系姿态；npc-background人物是仅本轮有效的匿名背景角色，只依据临时卡生成差异化声纹，不得命名、建立关系、补写秘密或未来承诺。不得修改行动判定、关系数值、人物知识或剧情事实。内部关系、近期事件和人物知识只用于推导抽象姿态。口癖只能偶尔自然使用，禁止让不同人物共享句式或镜像玩家措辞。relationshipIds和evidenceEntryIds只能引用提供的ID。只返回JSON。',
          },
          {
            role: 'user',
            content: `剧情导演意图（不得覆盖人物正典）：${director}\n权威判定：${JSON.stringify(resolution)}\n正式人物ID（严格覆盖）：${voiceContext.strictCharacterIds.join('、') || '无'}\n背景人物ID（模型缺失或无效时程序会使用本地声纹）：${voiceContext.backgroundCharacterIds.join('、') || '无'}\n人物内部正典：\n${voiceContext.internalCanon}\n允许关系ID：${voiceContext.relationshipIds.join('、') || '无'}\n允许证据ID：${nextContext.entries.map((entry) => entry.id).join('、')}`,
          },
        ],
        { nodeId: `${workflowNodePrefix}.npc-voice-plan` },
      );
    } catch (error) {
      if (voiceContext.strictCharacterIds.length > 0) throw error;
      rawPlan = NpcVoiceRawPlanSchema.parse({});
    }
    const plan = validateNpcVoicePlan(
      rawPlan,
      voiceContext,
      nextContext.entries.map((entry) => entry.id),
    );
    nextContext = attachNpcVoicePlan(nextContext, plan);
    return { context: nextContext, voiceContext };
  }

  private async checkNpcVoice(
    profileId: string,
    attempt: TurnAttempt,
    calls: ModelCallSummary[],
    voiceContext: NpcVoiceContext,
    context: ContextManifest,
    narration: string,
    nodeId?: string,
  ) {
    try {
      return await this.callStructured(
        'npc_voice',
        profileId,
        attempt,
        calls,
        NpcVoiceConsistencyReportSchema,
        [
          {
            role: 'system',
            content:
              '你是NPC人格与语言连续性检查器。只检查人格漂移、语言风格漂移、动机漂移、关系姿态错误和多人物同质化。不得评价剧情节奏、篇幅或文采。好友间调侃、祝贺、评价制服或身份变化本身不等于仰视、崇拜或关系降格；只有持续敬畏、明确改用上下级身份、否认既有关系或与权威关系事实直接冲突时，才能报告relationship_stance_error。每项必须逐字引用正文并给出severity与confidence；characterIds只能使用当前人物，evidenceEntryIds只能引用实际上下文ID。relationship_stance_error必须填写所依据的实际relationshipIds，其他类别无关系依据时保持空数组。没有可验证问题时返回空findings。只返回JSON。',
          },
          {
            role: 'user',
            content: `当前人物：${voiceContext.characterIds.join('、')}\n允许关系UUID：${voiceContext.relationshipIds.join('、') || '无'}\n仅供审查的内部权威人物与关系正典（不得复述或泄露）：\n${voiceContext.internalCanon}\n人物安全卡与表演计划：\n${renderContext({ ...context, entries: context.entries.filter((entry) => entry.source === 'npc') })}\n候选正文：\n${narration}`,
          },
        ],
        ...(nodeId ? [{ nodeId }] : []),
      );
    } catch (error) {
      if (voiceContext.strictCharacterIds.length > 0) throw error;
      return NpcVoiceConsistencyReportSchema.parse({});
    }
  }

  private async checkNpcConsistency(
    sessionId: string,
    profileId: string,
    attempt: TurnAttempt,
    calls: ModelCallSummary[],
    context: ContextManifest,
    narration: string,
    pendingProfiles: SessionCharacterProfile[],
    voiceContext: NpcVoiceContext | null,
    nodeId?: string,
  ) {
    return this.callStructured(
      'npc',
      profileId,
      attempt,
      calls,
      NpcConsistencyReportSchema,
      [
        {
          role: 'system',
          content:
            '你是人物与关系事实一致性检查器。只检查未登记命名人物、身份矛盾、已确认关系事实矛盾、人物知识/事件引用错误和未授权重大关系变化。语言风格、友人调侃、祝贺、称赞衣着或身份变化不属于本职责，除非正文明确否认、降格或反转权威关系事实。npc-background条目是本轮获批匿名背景称谓，不属于未登记命名人物；但正文若擅自给它们姓名、长期身份或未来承诺仍须报告。每项必须逐字引用正文，characterIds填写涉及人物，relationship_contradiction必须填写实际relationshipIds，evidenceEntryIds只能引用实际上下文ID。正常关系发展不得报错。只返回JSON。',
        },
        {
          role: 'user',
          content: `允许关系UUID：${voiceContext?.relationshipIds.join('、') || '无'}\n仅供审查的内部权威人物与关系正典（不得复述或泄露）：\n${voiceContext?.internalCanon || '无额外内部人物正典'}\n人物资料：${listSessionCharacterProfiles(
            this.database,
            sessionId,
          )
            .concat(pendingProfiles)
            .map((item) => `${item.characterId}:${item.displayName}:${item.occupation}`)
            .join('\n')}\n上下文：${renderContext(context)}\n候选正文：${narration}`,
        },
      ],
      ...(nodeId ? [{ nodeId }] : []),
    );
  }

  private async validateNarrationCandidate(input: {
    sessionId: string;
    profileId: string;
    attempt: TurnAttempt;
    calls: ModelCallSummary[];
    context: ContextManifest;
    narration: string;
    pendingProfiles: SessionCharacterProfile[];
    backgroundActors: EphemeralBackgroundNpc[];
    voiceContext: NpcVoiceContext | null;
    campaign: CampaignManifest;
    resolution: ActionResolution;
    workflowNodePrefix?: string;
  }): Promise<NarrativeValidationResult> {
    const evidenceIds = input.context.entries.map((entry) => entry.id);
    const validRelationshipIds =
      input.voiceContext?.relationshipIds ??
      listCharacterRelationships(this.database, input.sessionId, true).map(
        (relationship) => relationship.id,
      );
    const npcReport = await this.checkNpcConsistency(
      input.sessionId,
      input.profileId,
      input.attempt,
      input.calls,
      input.context,
      input.narration,
      input.pendingProfiles,
      input.voiceContext,
      input.workflowNodePrefix ? `${input.workflowNodePrefix}.validation.npc` : undefined,
    );
    const npcFindings = adjudicateNpcFindings(
      npcReport.findings,
      evidenceIds,
      input.narration,
      input.backgroundActors,
      validRelationshipIds,
    );
    let locationFindings: LocationFinding[] = [];
    if (shouldCheckLocationConsistency(input.campaign, input.resolution, input.narration)) {
      const locationReport = await this.checkLocationConsistency(
        input.profileId,
        input.attempt,
        input.calls,
        input.context,
        input.resolution,
        input.narration,
        input.workflowNodePrefix ? `${input.workflowNodePrefix}.validation.location` : undefined,
      );
      locationFindings = adjudicateLocationFindings(
        locationReport.findings,
        evidenceIds,
        input.narration,
      );
    }
    const continuity = await this.checkContinuity(
      input.profileId,
      input.attempt,
      input.calls,
      input.context,
      input.narration,
      input.workflowNodePrefix ? `${input.workflowNodePrefix}.validation.continuity` : undefined,
    );
    const continuityFindings = adjudicateContinuityReport(
      continuity,
      input.context.entries,
      input.narration,
    );
    const contractEntry = input.context.entries.find(
      (entry) => entry.id === 'story-narration-contract',
    );
    const storyContract = contractEntry
      ? StoryNarrationContractSchema.safeParse(JSON.parse(contractEntry.content) as unknown)
      : null;
    const storyCoverage = await this.checkStoryCoverage(
      input.profileId,
      input.attempt,
      input.calls,
      input.context,
      input.attempt.playerText,
      input.narration,
      storyContract?.success ? storyContract.data : null,
      input.workflowNodePrefix
        ? `${input.workflowNodePrefix}.validation.story-coverage`
        : undefined,
    );
    let voiceFindings: NpcVoiceFinding[] = [];
    if (input.voiceContext) {
      const voiceReport = await this.checkNpcVoice(
        input.profileId,
        input.attempt,
        input.calls,
        input.voiceContext,
        input.context,
        input.narration,
        input.workflowNodePrefix ? `${input.workflowNodePrefix}.validation.npc-voice` : undefined,
      );
      voiceFindings = adjudicateNpcVoiceReport(
        voiceReport,
        input.voiceContext,
        evidenceIds,
        input.narration,
      );
    }
    const classified = classifyNpcVoiceFindings(voiceFindings, npcFindings, input.voiceContext);
    return {
      npcFindings,
      locationFindings,
      continuity,
      continuityFindings,
      storyCoverage,
      voiceFindings,
      ...classified,
    };
  }

  private async generateNarration(
    profileId: string,
    attempt: TurnAttempt,
    calls: ModelCallSummary[],
    context: ContextManifest,
    director: string,
    workflowNodePrefix = 'turn',
  ) {
    const limits = await this.providers.limitsFor('narrative', profileId);
    if (!limits) throw new TurnFailure('model_profile_required', '叙事模型尚未配置。');
    const outputPolicy = buildNarrativeOutputPolicy(
      attempt.inputMode,
      attempt.freedom,
      attempt.detail,
      limits.maxOutputTokens,
    );
    const authoritativeResolution = context.entries.find(
      (entry) => entry.id === 'current-resolution',
    )?.content;
    const rejectedAction = authoritativeResolution?.includes('"accepted":false') === true;
    let narrationMessages: AiRequest['messages'] = [
      ...(attempt.channel === 'telex'
        ? [
            {
              role: 'system' as const,
              content:
                '本轮是通信行动：描写玩家发送通信后的行为、心理和现实影响，不得逐字复述完整消息，也不得替收件人作出尚未生成的回复。',
            },
          ]
        : []),
      {
        role: 'system',
        content: `你是当前世界的文字冒险叙事模型。当前采用${inputModeLabel(attempt.inputMode)}。叙事自由度为${attempt.freedom}/100，只决定剧情可以推进多远：${outputPolicy.freedomInstruction}叙事细节度为${attempt.detail}/100，只决定同一事件写得多细：${outputPolicy.detailInstruction}两轴严格独立：不得用高细节度增加事件、改变NPC决定或推进剧情；不得用高自由度擅自提高细节密度。正文目标约${outputPolicy.targetMinChars}～${outputPolicy.targetMaxChars}个非空白字符，允许为自然收束适度浮动，不得机械凑字。${attempt.inputMode === 'story' ? `玩家输入是本轮需要自然重组的剧情蓝本，不是已经发生的前情。story-narration-contract中的high节点必须从头呈现，medium节点应自然承接，low节点允许同义表达或自然省略；不得机械逐字照抄玩家原文。高风险节点完成后才可遵循continuationPolicy：${storyContinuationPolicy(attempt.freedom)}` : ''}严格遵守提供的权威判定、正典、世界规则和人物知识边界；不得改变判定结果、泄露隐藏秘密或替玩家决定主角下一步。正文必须以场景内的动作、对白、感受或环境变化自然收束；不得在末尾追加面向玩家的提问、选择提示、行动建议、总结展望或“接下来”“现在轮到你”等元叙事引导。所有NPC对白、动作与反应必须逐人遵守npc-canon和npc-voice-plan；不得镜像玩家措辞、让多人共享同一语气、临时创造口癖或机械复读示例句。npc-background人物只能使用卡片中的角色称谓并存在于本轮，不得补姓名、长期动机、秘密背景、关系数值、联系人身份或未来剧情承诺。玩家输入是本轮最高剧情方向；剧情机会、任务和开放事项只能用于召回，绝不能要求玩家先完成它们或用它们否定本轮输入。${rejectedAction ? '本轮权威判定accepted=false：只描写客观障碍、尝试过程和世界内反馈，不得把行动写成成功，也不得借机训导玩家去完成当前任务。' : '本轮行动已被接受，可以描写人物自然回应、即时后果与当前地点内的合理推进。'}上下文中的“本轮已送达通信”是已生成的正典事件，必须自然体现其到达及对现场的直接影响，不得改写消息正文或另造回复。使用世界包要求的语言和时代质感。`,
      },
      {
        role: 'user',
        content: `玩家${attempt.inputMode === 'story' ? '剧情蓝本' : '行动'}：${attempt.playerText}\n\n${director}\n\n已校验上下文：\n${renderContext(context)}`,
      },
    ];
    const narrativeInputBudget = Math.max(
      1024,
      limits.contextWindow -
        outputPolicy.maxOutputTokens -
        Math.max(1024, Math.floor(limits.contextWindow * 0.05)),
    );
    const preflight = trimNarrativeMessages(narrationMessages, context, narrativeInputBudget);
    narrationMessages = preflight.messages;
    if (preflight.estimatedTokens > narrativeInputBudget) {
      const error = new Error(
        `叙事上下文预检超出模型窗口：估算输入 ${preflight.estimatedTokens} Token，可用 ${narrativeInputBudget} Token。`,
      );
      error.name = 'context_budget_exceeded';
      throw error;
    }
    const normalizeNarrative = (result: AiTextResult) => {
      if (!result.text.trim()) throw new TurnFailure('invalid_response', '叙事模型返回了空文本。');
      if (isLikelyTruncated(result.finishReason, result.text, outputPolicy.maxOutputTokens))
        throw new TurnFailure(
          'narrative_truncated',
          `叙事模型 ${result.model} 在目标篇幅 ${outputPolicy.targetMinChars}～${outputPolicy.targetMaxChars} 字、输出上限 ${outputPolicy.maxOutputTokens} Token 时疑似被截断，请降低细节度或提高该模型的最大输出量后重试。`,
        );
      return result.text.trim();
    };
    const workflow = this.activeWorkflow(attempt);
    const narrativeDeadlineAt = workflow?.deadlineAt ?? Date.now() + ACTION_WORKFLOW_TIMEOUT_MS;
    workflow?.assertRemaining(`${workflowNodePrefix}.narrative.initial`);
    this.markWorkflowNode(
      attempt,
      `${workflowNodePrefix}.narrative.initial`,
      'narrative',
      '正在生成叙事首稿',
    );
    let narration = normalizeNarrative(
      await this.callText(
        'narrative',
        profileId,
        attempt,
        calls,
        narrationMessages,
        outputPolicy.maxOutputTokens,
        narrativeDeadlineAt,
        {
          nodeId: `${workflowNodePrefix}.narrative.initial`,
          inputTokenEstimate: preflight.estimatedTokens,
          outputTokenLimit: outputPolicy.maxOutputTokens,
          contextWindow: limits.contextWindow,
          contextTrimmedEntries: preflight.removedEntries,
          validateResult: normalizeNarrative,
          minimumCharacters: outputPolicy.hardMinimumChars,
          allowBelowMinimum: true,
        },
      ),
    );
    const initialCharacters = countNarrativeCharacters(narration);
    if (initialCharacters < outputPolicy.targetMinChars) {
      const remainingMs = workflow?.remainingMs() ?? 0;
      const forceRewrite = initialCharacters < outputPolicy.hardMinimumChars;
      if (!forceRewrite && remainingMs <= NARRATIVE_REWRITE_RESERVE_MS) return narration;
      if (remainingMs <= 0)
        throw new TurnFailure('workflow_timeout', '叙事篇幅修复前已达到工作流总时限。');
      this.markWorkflowNode(
        attempt,
        `${workflowNodePrefix}.narrative.length-rewrite`,
        'narrative',
        '正在扩写篇幅不足的首稿',
      );
      try {
        const expanded = normalizeNarrative(
          await this.callText(
            'narrative',
            profileId,
            attempt,
            calls,
            [
              ...narrationMessages,
              { role: 'assistant', content: narration },
              {
                role: 'user',
                content: `上面的候选正文只有${initialCharacters}个非空白字符，低于${outputPolicy.targetMinChars}字建议下限。请返回一份从头重写的完整替换正文，扩写到约${outputPolicy.targetMinChars}～${outputPolicy.targetMaxChars}字；不得从候选末尾继续写。剧情模式必须重新从第一个玩家剧情节点开始并覆盖全部节点。只增加同一事件内的环境、动作顺序、神态、语气、感官、心理和必要过程，不得新增超出自由度的事件，不得重复句意凑字。不要解释修改过程，只输出完整正文。`,
              },
            ],
            outputPolicy.maxOutputTokens,
            forceRewrite
              ? narrativeDeadlineAt
              : Math.max(Date.now(), narrativeDeadlineAt - NARRATIVE_REWRITE_RESERVE_MS),
            {
              nodeId: `${workflowNodePrefix}.narrative.length-rewrite`,
              inputTokenEstimate: preflight.estimatedTokens,
              outputTokenLimit: outputPolicy.maxOutputTokens,
              contextWindow: limits.contextWindow,
              contextTrimmedEntries: preflight.removedEntries,
              validateResult: normalizeNarrative,
              minimumCharacters: outputPolicy.hardMinimumChars,
              optionalFailure: initialCharacters >= outputPolicy.hardMinimumChars,
            },
          ),
        );
        if (countNarrativeCharacters(expanded) >= initialCharacters) narration = expanded;
      } catch (error) {
        // A valid hard-minimum first draft is still safe to validate and commit.
        const failure = normalizeTurnFailure(error);
        if (
          initialCharacters < outputPolicy.hardMinimumChars ||
          failure.code === 'attempt_cancelled'
        )
          throw failure;
      }
    }
    const actualChars = countNarrativeCharacters(narration);
    if (actualChars < outputPolicy.hardMinimumChars)
      throw new TurnFailure(
        'narrative_too_short',
        `叙事模型扩写后仍只有 ${actualChars} 字，低于本轮 ${outputPolicy.hardMinimumChars} 字安全底线。`,
      );
    return narration;
  }

  private async checkContinuity(
    profileId: string,
    attempt: TurnAttempt,
    calls: ModelCallSummary[],
    context: ContextManifest,
    narration: string,
    nodeId?: string,
  ) {
    return this.callStructured(
      'continuity',
      profileId,
      attempt,
      calls,
      ContinuityReportSchema,
      [
        {
          role: 'system',
          content: `${CONTINUITY_CONTRACT}\n当前输入是${inputModeLabel(attempt.inputMode)}，自由度${attempt.freedom}/100，细节度${attempt.detail}/100。两者只指导叙事生成，不是连续性硬规则；不得检查篇幅、详略、节奏或玩家剧情声明是否逐项覆盖。剧情覆盖由独立story_coverage职责检查；本职责的storyCoverage字段仅为旧客户端兼容，返回空数组。`,
        },
        {
          role: 'user',
          content: `上下文：\n${renderContext(context)}\n\n待检查叙事：\n${narration}`,
        },
      ],
      ...(nodeId ? [{ nodeId }] : []),
    );
  }

  private async checkStoryCoverage(
    profileId: string,
    attempt: TurnAttempt,
    calls: ModelCallSummary[],
    context: ContextManifest,
    playerText: string,
    narration: string,
    contract: StoryNarrationContract | null,
    nodeId?: string,
  ): Promise<StoryCoverageValidation> {
    if (!contract || contract.requiredBeats.length === 0)
      return { assessments: [], hardMissing: [], advisoryMissing: [] };
    const report = await this.callStructured(
      'story_coverage',
      profileId,
      attempt,
      calls,
      StoryCoverageReportSchema,
      [
        {
          role: 'system',
          content:
            '你是剧情意图覆盖评估器，只判断玩家剧情节点是否被候选正文自然呈现。允许同义表达、主语省略和叙事重组；不要要求逐字复述玩家输入。不得检查文风、篇幅、节奏或主线推进，不得修改任何权威状态。对低影响动作缺失只标记low，不得建议阻断。每项引用必须逐字来自正文或玩家输入；无法确认时返回uncertain。只返回JSON。',
        },
        {
          role: 'user',
          content: `玩家剧情输入：${playerText}\n剧情节点契约：${JSON.stringify(contract)}\n上下文：${renderContext(context)}\n候选正文：${narration}`,
        },
      ],
      ...(nodeId ? [{ nodeId }] : []),
    );
    return validateStoryCoverage(report, contract, playerText, narration);
  }

  private async checkLocationConsistency(
    profileId: string,
    attempt: TurnAttempt,
    calls: ModelCallSummary[],
    context: ContextManifest,
    resolution: ActionResolution,
    narration: string,
    nodeId?: string,
  ) {
    return this.callStructured(
      'location',
      profileId,
      attempt,
      calls,
      LocationConsistencyReportSchema,
      [
        {
          role: 'system',
          content:
            '你是空间一致性检查器。只检查正文是否写出了未批准移动、错误终点、无效路线或同行人物位置冲突。批准路径是唯一权威；不得评价剧情节奏、人物关系或写作细节。每项必须逐字引用正文，并引用实际上下文ID。没有可验证冲突时返回空findings。只返回JSON。',
        },
        {
          role: 'user',
          content: `权威空间判定：${JSON.stringify({
            path: resolution.approvedLocationPath,
            from: resolution.fromLocationId,
            to: resolution.toLocationId,
          })}\n上下文：\n${renderContext(context)}\n\n待检查正文：\n${narration}`,
        },
      ],
      ...(nodeId ? [{ nodeId }] : []),
    );
  }

  private async callText(
    role: ModelTaskRole,
    profileId: string,
    attempt: TurnAttempt,
    calls: ModelCallSummary[],
    messages: Parameters<AiProvider['generateText']>[0]['messages'],
    maxTokensOverride?: number,
    deadlineAt?: number,
    diagnostics?: {
      nodeId?: string;
      inputTokenEstimate?: number;
      outputTokenLimit?: number;
      contextWindow?: number;
      contextTrimmedEntries?: string[];
      validateResult?: (result: AiTextResult) => void;
      optionalFailure?: boolean;
      minimumCharacters?: number;
      allowBelowMinimum?: boolean;
    },
  ): Promise<AiTextResult> {
    const workflow = this.activeWorkflow(attempt);
    const effectiveDeadlineAt = deadlineAt ?? workflow?.deadlineAt;
    workflow?.assertRemaining(`model.${role}`);
    if (workflow)
      this.markWorkflowNode(
        attempt,
        diagnostics?.nodeId ?? `model.${role}`,
        role,
        attempt.stageLabel,
      );
    const source = this.recoverySources.get(attempt.id)?.get(role) ?? 'primary';
    const limits = await this.providers.limitsFor(role, profileId, source);
    const provider = await this.providers.providerFor(role, profileId, source);
    if (!provider || !limits) {
      const failure = new TurnFailure('model_profile_required', `模型职责 ${role} 尚未配置。`);
      calls.push(failedModelCall(role, limits?.model ?? 'unconfigured', failure, source));
      throw failure;
    }
    const identity = this.checkpointIdentity(
      attempt,
      role,
      messages,
      `text:v1:${maxTokensOverride ?? limits.maxOutputTokens}`,
    );
    const cached = getValidatedAttemptCheckpoint(this.database, identity);
    if (cached) {
      const cachedResult = TextCheckpointSchema.parse(cached);
      calls.push(
        ModelCallSummarySchema.parse({
          role,
          model: cachedResult.model,
          durationMs: 0,
          promptTokens: null,
          completionTokens: null,
          finishReason: cachedResult.finishReason,
          returnedFields: ['text'],
          status: 'skipped',
          errorCode: null,
          errorDetail: null,
          checkpointNodeId: identity.nodeId,
          modelSource: 'checkpoint',
          inputHash: identity.inputHash,
          outputHash: hashValue(cachedResult),
          inputTokenEstimate: diagnostics?.inputTokenEstimate ?? estimateAiMessagesTokens(messages),
          outputTokenLimit:
            diagnostics?.outputTokenLimit ?? maxTokensOverride ?? limits.maxOutputTokens,
          contextWindow: diagnostics?.contextWindow ?? limits.contextWindow,
          contextTrimmedEntries: diagnostics?.contextTrimmedEntries ?? [],
        }),
      );
      const usage =
        cachedResult.usage &&
        (cachedResult.usage.promptTokens !== undefined ||
          cachedResult.usage.completionTokens !== undefined)
          ? {
              ...(cachedResult.usage.promptTokens === undefined
                ? {}
                : { promptTokens: cachedResult.usage.promptTokens }),
              ...(cachedResult.usage.completionTokens === undefined
                ? {}
                : { completionTokens: cachedResult.usage.completionTokens }),
            }
          : undefined;
      return {
        text: cachedResult.text,
        model: cachedResult.model,
        finishReason: cachedResult.finishReason,
        ...(usage ? { usage } : {}),
      };
    }
    const started = performance.now();
    try {
      const result = await withTransportRetry(
        (remainingTimeoutMs, signal) =>
          provider.generateText({
            messages,
            maxTokens: Math.min(
              limits.maxOutputTokens,
              maxTokensOverride ?? limits.maxOutputTokens,
            ),
            ...(remainingTimeoutMs === undefined ? {} : { remainingTimeoutMs }),
            ...(signal === undefined ? {} : { signal }),
          }),
        effectiveDeadlineAt === undefined
          ? undefined
          : {
              deadlineAt: effectiveDeadlineAt,
              ...(workflow?.controller.signal ? { signal: workflow.controller.signal } : {}),
            },
      );
      if (!result.text.trim())
        throw new AiProviderError('invalid_response', '模型响应中缺少文本内容。');
      diagnostics?.validateResult?.(result);
      if (
        diagnostics?.minimumCharacters !== undefined &&
        countNarrativeCharacters(result.text) < diagnostics.minimumCharacters &&
        !diagnostics.allowBelowMinimum
      )
        throw new TurnFailure(
          'narrative_too_short',
          `叙事模型候选低于本轮 ${diagnostics.minimumCharacters} 字安全底线。`,
        );
      const artifact = TextCheckpointSchema.parse(result);
      const belowMinimum =
        diagnostics?.minimumCharacters !== undefined &&
        countNarrativeCharacters(result.text) < diagnostics.minimumCharacters;
      if (!belowMinimum || !diagnostics?.allowBelowMinimum)
        upsertAttemptCheckpoint(this.database, {
          ...identity,
          role,
          stage: 'narrative',
          artifactJson: artifact,
          artifactHash: hashValue(artifact),
          modelConfigSnapshot: { source, model: limits.model },
        });
      calls.push(
        ModelCallSummarySchema.parse({
          role,
          model: result.model,
          durationMs: Math.round(performance.now() - started),
          promptTokens: result.usage?.promptTokens ?? null,
          completionTokens: result.usage?.completionTokens ?? null,
          finishReason: result.finishReason,
          returnedFields: ['text'],
          status: 'completed',
          errorCode: null,
          errorDetail: null,
          checkpointNodeId: identity.nodeId,
          modelSource: source,
          inputHash: identity.inputHash,
          outputHash: hashValue(artifact),
          provider: limits.provider,
          endpoint: limits.baseUrl,
          outputTokenLimit: maxTokensOverride ?? limits.maxOutputTokens,
          contextWindow: limits.contextWindow,
          inputTokenEstimate: diagnostics?.inputTokenEstimate ?? estimateAiMessagesTokens(messages),
          contextTrimmedEntries: diagnostics?.contextTrimmedEntries ?? [],
        }),
      );
      return result;
    } catch (error) {
      const failure = workflow?.controller.signal.aborted
        ? new TurnFailure('attempt_cancelled', '本次生成已取消。')
        : normalizeTurnFailure(error);
      if (failure.code !== 'attempt_cancelled' && !diagnostics?.optionalFailure)
        this.recordModelFailure(attempt, role, identity, failure);
      calls.push(
        ModelCallSummarySchema.parse({
          role,
          model: limits.model,
          durationMs: Math.round(performance.now() - started),
          promptTokens: null,
          completionTokens: null,
          finishReason: null,
          returnedFields: [],
          status: 'failed',
          errorCode: failure.code,
          errorDetail: failure.message,
          checkpointNodeId: identity.nodeId,
          modelSource: source,
          inputHash: identity.inputHash,
          failureClass: classifyFailure(failure.code),
          ...providerMetadataFields(failure),
          provider: failure.providerMetadata?.provider ?? limits.provider,
          endpoint: failure.providerMetadata?.endpoint ?? limits.baseUrl,
          outputTokenLimit: maxTokensOverride ?? limits.maxOutputTokens,
          contextWindow: limits.contextWindow,
          inputTokenEstimate: diagnostics?.inputTokenEstimate ?? estimateAiMessagesTokens(messages),
          contextTrimmedEntries: diagnostics?.contextTrimmedEntries ?? [],
        }),
      );
      throw failure;
    }
  }

  private async callStructured<T>(
    role: ModelTaskRole,
    profileId: string,
    attempt: TurnAttempt,
    calls: ModelCallSummary[],
    schema: z.ZodType<T>,
    messages: Parameters<AiProvider['generateStructured']>[0]['messages'],
    options?: { nodeId?: string },
  ): Promise<T> {
    const workflow = this.activeWorkflow(attempt);
    workflow?.assertRemaining(`model.${role}`);
    if (workflow)
      this.markWorkflowNode(attempt, options?.nodeId ?? `model.${role}`, role, attempt.stageLabel);
    const source = this.recoverySources.get(attempt.id)?.get(role) ?? 'primary';
    const limits = await this.providers.limitsFor(role, profileId, source);
    const provider = await this.providers.providerFor(role, profileId, source);
    if (!provider || !limits) {
      const failure = new TurnFailure('model_profile_required', `模型职责 ${role} 尚未配置。`);
      calls.push(failedModelCall(role, limits?.model ?? 'unconfigured', failure, source));
      throw failure;
    }
    if (!provider.capabilities.structuredGeneration) {
      const failure = new TurnFailure(
        'structured_output_unsupported',
        `模型职责 ${role} 未启用正式回合所需的结构化输出。`,
      );
      calls.push(failedModelCall(role, limits.model, failure, source));
      throw failure;
    }
    const identity = this.checkpointIdentity(attempt, role, messages, `structured:v1:${role}`);
    const cached = getValidatedAttemptCheckpoint(this.database, identity);
    if (cached) {
      const value = schema.parse(cached);
      calls.push(
        ModelCallSummarySchema.parse({
          role,
          model: limits.model,
          durationMs: 0,
          promptTokens: null,
          completionTokens: null,
          finishReason: null,
          returnedFields: Object.keys(value as object),
          status: 'skipped',
          errorCode: null,
          errorDetail: null,
          checkpointNodeId: identity.nodeId,
          modelSource: 'checkpoint',
          inputHash: identity.inputHash,
          outputHash: hashValue(value),
          inputTokenEstimate: estimateAiMessagesTokens(messages),
          outputTokenLimit: limits.maxOutputTokens,
          contextWindow: limits.contextWindow,
          contextTrimmedEntries: [],
        }),
      );
      return value;
    }
    const started = performance.now();
    const invoke = (mode: 'auto' | 'native' | 'prompt') =>
      withTransportRetry<AiStructuredResult<T>>(
        (remainingTimeoutMs, signal) =>
          provider.generateStructuredResult(
            {
              messages,
              maxTokens: limits.maxOutputTokens,
              structuredOutputMode: mode,
              ...(remainingTimeoutMs === undefined ? {} : { remainingTimeoutMs }),
              ...(signal === undefined ? {} : { signal }),
              ...(['intent', 'continuity', 'story_coverage', 'location'].includes(role)
                ? { temperature: role === 'location' ? 0.2 : 0.1 }
                : {}),
            },
            schema,
          ),
        workflow?.deadlineAt === undefined
          ? undefined
          : { deadlineAt: workflow.deadlineAt, signal: workflow.controller.signal },
      );
    try {
      let result: AiStructuredResult<T>;
      const configuredMode = limits.structuredOutputMode ?? 'auto';
      try {
        result = await invoke(configuredMode);
      } catch (firstError) {
        // Only malformed/unsupported structured output is eligible for the
        // one-shot prompt-only repair. Transport failures are preserved as
        // transport failures and must go through checkpoint recovery.
        if (!isStructuredOutputRepairable(firstError) || configuredMode === 'prompt')
          throw firstError;
        const firstFailure = normalizeTurnFailure(firstError);
        calls.push(
          ModelCallSummarySchema.parse({
            role,
            model: limits.model,
            durationMs: Math.round(performance.now() - started),
            promptTokens: null,
            completionTokens: null,
            finishReason: null,
            returnedFields: [],
            status: 'failed',
            errorCode: firstFailure.code,
            errorDetail: firstFailure.message,
            checkpointNodeId: identity.nodeId,
            modelSource: source,
            inputHash: identity.inputHash,
            failureClass: 'model_output',
            ...providerMetadataFields(firstFailure),
            provider: firstFailure.providerMetadata?.provider ?? limits.provider,
            endpoint: firstFailure.providerMetadata?.endpoint ?? limits.baseUrl,
            outputTokenLimit: limits.maxOutputTokens,
            contextWindow: limits.contextWindow,
            inputTokenEstimate: estimateAiMessagesTokens(messages),
            contextTrimmedEntries: [],
          }),
        );
        if (firstFailure.code !== 'attempt_cancelled')
          this.recordModelFailure(attempt, role, identity, firstFailure);
        result = await invoke('prompt');
      }
      const value = schema.parse(result.value);
      upsertAttemptCheckpoint(this.database, {
        ...identity,
        role,
        stage: role === 'continuity' || role === 'story_coverage' ? 'validation' : 'planning',
        artifactJson: value,
        artifactHash: hashValue(value),
        modelConfigSnapshot: { source, model: limits.model },
      });
      calls.push(
        ModelCallSummarySchema.parse({
          role,
          model: result.model || limits.model,
          durationMs: Math.round(performance.now() - started),
          promptTokens: result.usage?.promptTokens ?? null,
          completionTokens: result.usage?.completionTokens ?? null,
          finishReason: result.finishReason,
          returnedFields: result.returnedFields,
          status: 'completed',
          errorCode: null,
          errorDetail: null,
          checkpointNodeId: identity.nodeId,
          modelSource: source,
          inputHash: identity.inputHash,
          outputHash: hashValue(value),
          provider: limits.provider,
          endpoint: limits.baseUrl,
          outputTokenLimit: limits.maxOutputTokens,
          contextWindow: limits.contextWindow,
          inputTokenEstimate: estimateAiMessagesTokens(messages),
          contextTrimmedEntries: [],
        }),
      );
      return value;
    } catch (error) {
      const failure = workflow?.controller.signal.aborted
        ? new TurnFailure('attempt_cancelled', '本次生成已取消。')
        : normalizeTurnFailure(error);
      if (failure.code !== 'attempt_cancelled')
        this.recordModelFailure(attempt, role, identity, failure);
      calls.push(
        ModelCallSummarySchema.parse({
          role,
          model: limits.model,
          durationMs: Math.round(performance.now() - started),
          promptTokens: null,
          completionTokens: null,
          finishReason: null,
          returnedFields: [],
          status: 'failed',
          errorCode: failure.code,
          errorDetail: failure.message,
          checkpointNodeId: identity.nodeId,
          modelSource: source,
          inputHash: identity.inputHash,
          failureClass: classifyFailure(failure.code),
          ...providerMetadataFields(failure),
          provider: failure.providerMetadata?.provider ?? limits.provider,
          endpoint: failure.providerMetadata?.endpoint ?? limits.baseUrl,
          outputTokenLimit: limits.maxOutputTokens,
          contextWindow: limits.contextWindow,
          inputTokenEstimate: estimateAiMessagesTokens(messages),
          contextTrimmedEntries: [],
        }),
      );
      throw failure;
    }
  }

  private checkpointIdentity(
    attempt: TurnAttempt,
    role: ModelTaskRole,
    messages: Parameters<AiProvider['generateStructured']>[0]['messages'],
    schemaVersion: string,
  ) {
    const session = getSessionRow(this.database, attempt.sessionId);
    const ordinal = this.nextCheckpointOrdinal(attempt.id, role, schemaVersion);
    const serialized = JSON.stringify({ role, ordinal, messages, schemaVersion });
    const inputHash = hashValue(serialized);
    return {
      sessionId: attempt.sessionId,
      attemptId: attempt.id,
      nodeId: `${role}:${ordinal}:${inputHash.slice(0, 24)}`,
      inputHash,
      contextHash: hashValue(messages),
      upstreamHash: hashValue(messages.slice(0, -1)),
      stateRevision: attempt.expectedRevision,
      timelineGeneration: session.timelineGeneration,
      schemaVersion,
      role,
      stage: stageForRole(role),
    };
  }

  private nextCheckpointOrdinal(
    attemptId: string,
    role: ModelTaskRole,
    schemaVersion: string,
  ): number {
    const ordinals = this.checkpointOrdinals.get(attemptId) ?? new Map<string, number>();
    const key = `${role}:${schemaVersion}`;
    const next = (ordinals.get(key) ?? 0) + 1;
    ordinals.set(key, next);
    this.checkpointOrdinals.set(attemptId, ordinals);
    return next;
  }

  private recordModelFailure(
    attempt: TurnAttempt,
    role: ModelTaskRole,
    identity: Awaited<ReturnType<TurnOrchestrator['checkpointIdentity']>>,
    failure: TurnFailure,
  ): void {
    const existing = getLatestAttemptFailure(this.database, attempt.sessionId, attempt.id);
    if (existing && existing.resolvedAt === null && existing.errorCode === failure.code) return;
    recordAttemptFailure(this.database, {
      sessionId: attempt.sessionId,
      attemptId: attempt.id,
      checkpointNodeId: identity.nodeId,
      failedRole: role,
      failedStage: identity.stage,
      failureClass: classifyFailure(failure.code),
      errorCode: failure.code,
      errorDetail: failure.message,
      retryableAtCheckpoint: ['model_transport', 'model_output'].includes(
        classifyFailure(failure.code),
      ),
      reusableCheckpointCount: countReusableAttemptCheckpoints(
        this.database,
        attempt.sessionId,
        attempt.id,
      ),
      retryOrdinal: existing ? existing.retryOrdinal + 1 : 0,
    });
  }

  private recordAttemptLevelFailure(
    sessionId: string,
    attempt: TurnAttempt,
    calls: ModelCallSummary[],
    failure: TurnFailure,
  ): void {
    const existing = getLatestAttemptFailure(this.database, sessionId, attempt.id);
    if (existing && existing.resolvedAt === null && existing.errorCode === failure.code) return;
    const latestFailedCall = [...calls].reverse().find((call) => call.status === 'failed');
    const latestModelCall =
      latestFailedCall ?? [...calls].reverse().find((call) => call.status === 'completed');
    const failureClass = latestFailedCall?.failureClass ?? classifyFailure(failure.code);
    if (failureClass === 'model_output' && !latestFailedCall)
      invalidateAttemptCheckpoint(
        this.database,
        sessionId,
        attempt.id,
        latestModelCall?.checkpointNodeId,
      );
    recordAttemptFailure(this.database, {
      sessionId,
      attemptId: attempt.id,
      checkpointNodeId: latestModelCall?.checkpointNodeId ?? null,
      failedRole: latestModelCall?.role ?? null,
      failedStage: latestModelCall?.role ? stageForRole(latestModelCall.role) : null,
      failureClass,
      errorCode: failure.code,
      errorDetail: failure.message,
      retryableAtCheckpoint: ['model_transport', 'model_output'].includes(failureClass),
      reusableCheckpointCount: countReusableAttemptCheckpoints(
        this.database,
        sessionId,
        attempt.id,
      ),
      retryOrdinal: existing ? existing.retryOrdinal + 1 : 0,
    });
  }

  private resolveLatestAttemptFailure(sessionId: string, attemptId: string): void {
    const latest = getLatestAttemptFailure(this.database, sessionId, attemptId);
    if (latest && latest.resolvedAt === null)
      markAttemptFailureResolved(this.database, sessionId, attemptId, latest.id);
  }

  private async prepareDueCorrespondenceDeliveries(input: {
    sessionId: string;
    currentTurn: number;
    profileId: string;
    attempt: TurnAttempt;
    calls: ModelCallSummary[];
    state: GameStateV4;
    campaign: ReturnType<typeof getCampaignForSession>;
    resolution: ReturnType<typeof resolveAction>['resolution'];
    currentKnowledgeEvents: TurnKnowledgeEventProposal[];
  }): Promise<PendingCorrespondenceDelivery[]> {
    const deliveries: PendingCorrespondenceDelivery[] = [];
    for (const job of listDueTelexDispatchJobs(this.database, input.sessionId, input.currentTurn)) {
      try {
        const currentMessage = job.replyToMessageId
          ? getTelexMessageBody(this.database, input.sessionId, job.replyToMessageId)
          : undefined;
        deliveries.push(
          await this.generateCorrespondenceDelivery({
            sessionId: input.sessionId,
            characterId: job.characterId,
            origin: job.kind === 'reply' ? 'reply' : 'initiative',
            replyToId: job.replyToMessageId,
            jobId: job.id,
            ...(currentMessage ? { currentMessage } : {}),
            purpose: job.purpose,
            requiredFactIds: job.requiredFactIds,
            state: input.state,
            campaign: input.campaign,
            resolution: input.resolution,
            currentKnowledgeEvents: input.currentKnowledgeEvents,
            profileId: input.profileId,
            attempt: input.attempt,
            calls: input.calls,
            ordinal: 30 + deliveries.length,
          }),
        );
      } catch (error) {
        const failure = normalizeTurnFailure(error);
        if (failure.code.startsWith('npc_voice_')) throw failure;
        failTelexDispatch(this.database, job.id, failure.code);
      }
    }
    return deliveries;
  }

  private async generateCorrespondenceDelivery(input: {
    sessionId: string;
    characterId: string;
    origin: 'reply' | 'initiative';
    replyToId: string | null;
    jobId: string | null;
    currentMessage?: string;
    purpose: string;
    requiredFactIds?: string[];
    state: GameStateV4;
    campaign: ReturnType<typeof getCampaignForSession>;
    resolution: ReturnType<typeof resolveAction>['resolution'];
    currentKnowledgeEvents: TurnKnowledgeEventProposal[];
    profileId: string;
    attempt: TurnAttempt;
    calls: ModelCallSummary[];
    ordinal: number;
  }): Promise<PendingCorrespondenceDelivery> {
    const limits = await this.providers.limitsFor('correspondence', input.profileId);
    if (!limits) throw new TurnFailure('model_profile_required', '角色电报模型尚未配置。');
    let context = buildCorrespondenceContext(this.database, {
      state: input.state,
      campaign: input.campaign,
      characterId: input.characterId,
      ...(input.currentMessage ? { currentMessage: input.currentMessage } : {}),
      purpose: input.purpose,
      resolution: input.resolution,
      currentKnowledgeEvents: input.currentKnowledgeEvents,
      requiredFactIds: input.requiredFactIds ?? [],
      budgetTokens: Math.max(
        1024,
        Math.min(
          Math.floor(limits.contextWindow * 0.65),
          limits.contextWindow - limits.maxOutputTokens - 768,
        ),
      ),
    });
    const optional = context.entries.filter((entry) => !entry.mandatory);
    if (optional.length > 12) {
      const reranked = await this.callStructured(
        'retrieval',
        input.profileId,
        input.attempt,
        input.calls,
        RetrievalProposalSchema,
        [
          {
            role: 'system',
            content:
              '为角色电报选择与当前来电或通信目的直接相关的上下文ID。不得选择列表之外的ID；强制条目由程序保留。只返回JSON。',
          },
          {
            role: 'user',
            content: `通信目的：${input.purpose}\n候选：\n${optional
              .map((entry) => `${entry.id}｜${entry.reason}`)
              .join('\n')}`,
          },
        ],
      );
      const selected = new Set(reranked.selectedIds);
      const entries = context.entries.filter((entry) => entry.mandatory || selected.has(entry.id));
      context = {
        ...context,
        entries,
        estimatedTokens: entries.reduce((sum, entry) => sum + entry.estimatedTokens, 0),
      };
    }

    let reply = await this.composeCorrespondence(input, context, '');
    let continuity = await this.checkCorrespondenceContinuity(input, context, reply.body);
    let continuityFindings = adjudicateContinuityReport(continuity, context.entries, reply.body);
    if (continuityFindings.length > 0) {
      reply = await this.composeCorrespondence(
        input,
        context,
        `必须修正：${continuityFindings.map(formatContinuityFinding).join('；')}`,
      );
      continuity = await this.checkCorrespondenceContinuity(input, context, reply.body);
      continuityFindings = adjudicateContinuityReport(continuity, context.entries, reply.body);
    }
    if (continuityFindings.length > 0)
      throw new TurnFailure('continuity_conflict', '角色电报未通过知识与连续性检查。');
    const voiceContext = buildNpcVoiceContext(this.database, {
      state: { ...input.state, activeSceneCharacterIds: [input.characterId] },
      campaign: input.campaign,
      resolution: { ...input.resolution, targetEntityIds: [input.characterId] },
    });
    if (voiceContext.characterIds.length === 0)
      throw new TurnFailure('npc_voice_invalid_plan', '角色电报缺少可验证的人物语言正典。');
    let voiceReport = await this.checkCorrespondenceVoice(input, context, voiceContext, reply.body);
    let voiceFindings = adjudicateNpcVoiceReport(
      voiceReport,
      voiceContext,
      context.entries.map((entry) => entry.id),
      reply.body,
    );
    if (voiceFindings.length > 0) {
      reply = await this.composeCorrespondence(
        input,
        context,
        `必须修正人物口吻：${voiceFindings.map((finding) => finding.message).join('；')}`,
      );
      voiceReport = await this.checkCorrespondenceVoice(input, context, voiceContext, reply.body);
      voiceFindings = adjudicateNpcVoiceReport(
        voiceReport,
        voiceContext,
        context.entries.map((entry) => entry.id),
        reply.body,
      );
      const finalContinuity = await this.checkCorrespondenceContinuity(input, context, reply.body);
      if (adjudicateContinuityReport(finalContinuity, context.entries, reply.body).length > 0)
        throw new TurnFailure('continuity_conflict', '人物口吻修正后的电报未通过连续性复核。');
    }
    if (voiceFindings.length > 0)
      throw new TurnFailure(
        'npc_voice_consistency_conflict',
        '角色电报未通过NPC人格与语言连续性复核。',
      );
    const allowedReferences = new Set(context.entries.map((entry) => entry.id));
    if (reply.referencedFactIds.some((id) => !allowedReferences.has(id)))
      throw new TurnFailure('invalid_response', '角色电报引用了本次上下文之外的事实。');
    return PendingCorrespondenceDeliverySchema.parse({
      jobId: input.jobId,
      messageId: randomUUID(),
      characterId: input.characterId,
      direction: 'incoming',
      origin: input.origin,
      body: reply.body,
      replyToId: input.replyToId,
      phase: 'before_narration',
      ordinal: input.ordinal,
      referencedFactIds: reply.referencedFactIds,
    });
  }

  private composeCorrespondence(
    input: {
      origin: 'reply' | 'initiative';
      purpose: string;
      profileId: string;
      attempt: TurnAttempt;
      calls: ModelCallSummary[];
    },
    context: CorrespondenceContextManifest,
    correction: string,
  ) {
    return this.callStructured(
      'correspondence',
      input.profileId,
      input.attempt,
      input.calls,
      TelexReplySchema,
      [
        {
          role: 'system',
          content: `你代入指定角色撰写${input.origin === 'reply' ? '私人通信回复' : '主动发给玩家的私人通信'}。只能使用上下文中该角色知道的事实，不得引用其他角色秘密或旁白中的私人心理。referencedFactIds只能填写方括号中的上下文条目ID。只返回JSON。${correction}`,
        },
        {
          role: 'user',
          content: `通信目的：${input.purpose}\n\n知识安全上下文：\n${renderCorrespondenceContext(context)}`,
        },
      ],
    );
  }

  private checkCorrespondenceVoice(
    input: {
      profileId: string;
      attempt: TurnAttempt;
      calls: ModelCallSummary[];
    },
    context: CorrespondenceContextManifest,
    voiceContext: NpcVoiceContext,
    body: string,
  ) {
    return this.callStructured(
      'npc_voice',
      input.profileId,
      input.attempt,
      input.calls,
      NpcVoiceConsistencyReportSchema,
      [
        {
          role: 'system',
          content:
            '你是NPC电报语言连续性检查器。只检查指定角色的语言层级、句式、稳定人格、动机与关系姿态是否漂移；不得评价内容是否精彩。每项必须逐字引用电报，characterIds和evidenceEntryIds只能引用提供的值。没有问题返回空findings。只返回JSON。',
        },
        {
          role: 'user',
          content: `人物内部正典：\n${voiceContext.internalCanon}\n允许证据ID：${context.entries.map((entry) => entry.id).join('、')}\n电报上下文：\n${renderCorrespondenceContext(context)}\n待检查电报：${body}`,
        },
      ],
    );
  }

  private checkCorrespondenceContinuity(
    input: {
      profileId: string;
      attempt: TurnAttempt;
      calls: ModelCallSummary[];
    },
    context: CorrespondenceContextManifest,
    body: string,
  ) {
    return this.callStructured(
      'continuity',
      input.profileId,
      input.attempt,
      input.calls,
      ContinuityReportSchema,
      [
        {
          role: 'system',
          content: `${CONTINUITY_CONTRACT}\n本次检查对象是角色电报。重点检查knowledge_boundary_violation与canonical_contradiction；角色依据已知事实自然回应、提出问题或安排后续行动不构成冲突。`,
        },
        {
          role: 'user',
          content: `知识安全上下文：\n${renderCorrespondenceContext(context)}\n\n待检查电报：\n${body}`,
        },
      ],
    );
  }

  private canCreateInitiative(
    sessionId: string,
    initiative: TelexInitiativeProposal,
    currentTurn: number,
  ): boolean {
    const dedupeKey = `initiative:${initiative.characterId}:${initiative.dedupeKey}`;
    return !this.database.client
      .prepare(
        `SELECT 1 FROM telex_dispatch_jobs WHERE session_id = ? AND character_id = ?
         AND dedupe_key = ? AND due_turn >= ? LIMIT 1`,
      )
      .get(sessionId, initiative.characterId, dedupeKey, Math.max(0, currentTurn - 5));
  }

  private resolveDeterministicThreads(
    sessionId: string,
    turnId: string,
    sequence: number,
    state: GameStateV4,
  ): void {
    for (const thread of getOpenThreadsForRecall(this.database, sessionId)) {
      if (!evaluateCompletionRules(thread.completionRules, state).deterministic) continue;
      try {
        resolveOpenThread(this.database, {
          threadId: thread.id,
          status: 'resolved',
          expectedStateRevision: sequence,
          evidenceTurnIds: [turnId],
          resolvedTurnId: turnId,
          resolvedTurnSequence: sequence,
          resultSummary: `${thread.title}已经在本回合得到确认和完成。`,
          participants: thread.entityIds,
          confidence: 1,
        });
      } catch {
        // 事项可能已由另一条确定性路径解决；回合本身不受影响。
      }
    }
  }

  private async extractMemory(
    sessionId: string,
    turnId: string,
    sequence: number,
    state: GameStateV4,
    context: ContextManifest,
    narration: string,
    knowledgeEvents: Array<TurnKnowledgeEventProposal & { source: 'rule' | 'continuity' }>,
    profileId: string,
    attempt: TurnAttempt,
  ): Promise<void> {
    const job = this.database.client
      .prepare(`SELECT id FROM post_turn_jobs WHERE turn_id = ? AND kind = 'memory_extraction'`)
      .get(turnId) as { id: string } | undefined;
    if (!job) return;
    const now = new Date().toISOString();
    const calls: ModelCallSummary[] = [];
    const primary = await this.providers.limitsFor('memory_extraction', profileId);
    const fallback = await this.providers.limitsFor('memory_extraction', profileId, 'fallback');
    this.database.client
      .prepare(
        `UPDATE post_turn_jobs
         SET status = 'running', attempts = attempts + 1, role = 'memory_extraction',
             primary_model = ?, fallback_model = ?, model_source = 'primary', updated_at = ?
         WHERE id = ?`,
      )
      .run(primary?.model ?? null, fallback?.model ?? null, now, job.id);
    try {
      const correspondenceEvents = listStoryCorrespondenceEvents(this.database, sessionId, turnId);
      const completedTurn = [
        `玩家输入：${getLatestTurn(this.database, sessionId).playerAction.text}`,
        `最终正文：${narration}`,
        `权威知识事件：\n${knowledgeEvents.map((event) => `- ${event.summary}`).join('\n')}`,
        `本轮电报：\n${correspondenceEvents
          .map(
            (event) =>
              `- [${event.messageId}] ${event.direction === 'outgoing' ? '玩家发出' : `${event.characterName}发来`}：${event.body}`,
          )
          .join('\n')}`,
      ].join('\n\n');
      const parsed = await this.callStructured(
        'memory_extraction',
        profileId,
        attempt,
        calls,
        MemoryExtractionResultSchema,
        [
          {
            role: 'system',
            content:
              '从已完成且已校验的回合中提取值得长期保留的事实、事件、关系、线索和日常待办候选。主线任务、story-opportunities、quests和作者内部规划不得转化为待办；只有正文直接产生的约定、承诺、待处理事项或待核实事件才可进入todoCandidates。npc-background条目及其匿名称谓必须排除。只提出玩家或对应正式角色确实知晓的内容，不得补造隐藏事实。只返回JSON。',
          },
          {
            role: 'user',
            content: `生成前上下文：\n${renderContext(context)}\n\n已正式提交的完整回合：\n${completedTurn}`,
          },
        ],
      );
      const backgroundMarkers = backgroundMarkersFromContext(context);
      const mentionsBackground = (value: unknown) => {
        const serialized = JSON.stringify(value);
        return backgroundMarkers.some((marker) => serialized.includes(marker));
      };
      this.database.client.transaction(() => {
        for (const memory of parsed.memories.filter((item) => !mentionsBackground(item))) {
          const created = createMemoryRecord(this.database, {
            ...memory,
            id: randomUUID(),
            sessionId,
            sourceTurnId: turnId,
            sourceTurnSequence: sequence,
            stateRevision: sequence,
            supersededById: memory.supersededById ?? null,
            createdAt: now,
            updatedAt: now,
          });
          linkMemoryToTelexMessages(
            this.database,
            sessionId,
            'memory',
            created.id,
            correspondenceEvents.map((event) => event.messageId),
            now,
          );
        }
        for (const proposal of parsed.todoCandidates.filter((item) => !mentionsBackground(item))) {
          try {
            const created = createOpenThread(this.database, {
              ...proposal,
              id: randomUUID(),
              sessionId,
              sourceTurnId: turnId,
              sourceTurnSequence: sequence,
              stateRevision: sequence,
              resolvedTurnId: null,
              resolvedTurnSequence: null,
              historicalMemoryId: null,
              status: 'open',
              createdAt: now,
              updatedAt: now,
            });
            linkMemoryToTelexMessages(
              this.database,
              sessionId,
              'thread',
              created.id,
              correspondenceEvents.map((event) => event.messageId),
              now,
            );
          } catch {
            // 去重键重复时保留已经存在的事项。
          }
        }
        this.database.client
          .prepare(
            `UPDATE post_turn_jobs SET status = 'completed', last_error_code = NULL, updated_at = ? WHERE id = ?`,
          )
          .run(new Date().toISOString(), job.id);
      })();
    } catch (error) {
      const failure = normalizeTurnFailure(error);
      this.database.client
        .prepare(
          `UPDATE post_turn_jobs SET status = 'failed', last_error_code = ?, failure_class = ?,
           last_error_detail = ?, updated_at = ? WHERE id = ?`,
        )
        .run(
          failure.code,
          classifyFailure(failure.code),
          failure.message,
          new Date().toISOString(),
          job.id,
        );
    } finally {
      for (const call of calls)
        insertModelCallRecord(this.database, sessionId, attempt.id, turnId, call);
      refreshSessionCheckpoint(this.database, sessionId, sequence);
    }
  }

  private async resolveTodos(
    sessionId: string,
    turnId: string,
    sequence: number,
    playerText: string,
    narration: string,
    profileId: string,
    attempt: TurnAttempt,
  ): Promise<void> {
    const job = this.database.client
      .prepare(`SELECT id FROM post_turn_jobs WHERE turn_id = ? AND kind = 'todo_resolution'`)
      .get(turnId) as { id: string } | undefined;
    if (!job) return;
    const extraction = this.database.client
      .prepare(`SELECT status FROM post_turn_jobs WHERE turn_id = ? AND kind = 'memory_extraction'`)
      .get(turnId) as { status?: string } | undefined;
    if (extraction?.status !== 'completed') return;
    const now = new Date().toISOString();
    const calls: ModelCallSummary[] = [];
    const primary = await this.providers.limitsFor('todo_resolution', profileId);
    const fallback = await this.providers.limitsFor('todo_resolution', profileId, 'fallback');
    this.database.client
      .prepare(
        `UPDATE post_turn_jobs
         SET status='running', attempts=attempts+1, role='todo_resolution',
             primary_model=?, fallback_model=?, model_source='primary', updated_at=?
         WHERE id=?`,
      )
      .run(primary?.model ?? null, fallback?.model ?? null, now, job.id);
    try {
      const threads = getOpenThreadsForRecall(this.database, sessionId);
      if (threads.length === 0) {
        this.database.client
          .prepare(`UPDATE post_turn_jobs SET status='completed', updated_at=? WHERE id=?`)
          .run(now, job.id);
        return;
      }
      const parsed = await this.callStructured(
        'todo_resolution',
        profileId,
        attempt,
        calls,
        TodoResolutionResultSchema,
        [
          {
            role: 'system',
            content:
              '只判断已有日常待办是否在当前正文中完成、取消或失效。不得创建事项，不得处理主线任务。证据引文必须逐字来自输入或正文。无充分证据返回空数组。只返回JSON。',
          },
          {
            role: 'user',
            content: `玩家输入：${playerText}\n正文：${narration}\n最近可用证据回合：${JSON.stringify(
              listTurns(this.database, sessionId, undefined, 20)
                .turns.filter((turn) => turn.sequence >= Math.max(0, sequence - 5))
                .map((turn) => ({
                  turnId: turn.turnId,
                  sequence: turn.sequence,
                  input: turn.playerAction.text,
                  narration: turn.narration,
                })),
            )}\n当前开放待办：${JSON.stringify(threads.map((thread) => ({ id: thread.id, title: thread.title, summary: thread.summary, completionRules: thread.completionRules, sourceTurnId: thread.sourceTurnId })))}`,
          },
        ],
      );
      for (const resolution of parsed.resolutions) {
        const thread = threads.find((item) => item.id === resolution.threadId);
        if (!thread || resolution.confidence < 0.7) continue;
        const recentTurns = listTurns(this.database, sessionId, undefined, 20).turns.filter(
          (turn) => turn.sequence >= Math.max(0, sequence - 5),
        );
        const evidenceById = new Map(recentTurns.map((turn) => [turn.turnId, turn]));
        const evidenceTurnIds = [...new Set(resolution.evidenceTurnIds)].filter((id) =>
          evidenceById.has(id),
        );
        if (evidenceTurnIds.length === 0) continue;
        const quotesValid = resolution.evidenceQuotes.every((item) => {
          const evidenceTurn = evidenceById.get(item.turnId);
          return Boolean(
            evidenceTurn &&
            (evidenceTurn.narration.includes(item.quote) ||
              evidenceTurn.playerAction.text.includes(item.quote)),
          );
        });
        if (!quotesValid) continue;
        try {
          resolveOpenThread(this.database, {
            threadId: thread.id,
            status: resolution.status,
            expectedStateRevision: sequence,
            evidenceTurnIds,
            evidenceQuotes: resolution.evidenceQuotes,
            resolvedTurnId: turnId,
            resolvedTurnSequence: sequence,
            resultSummary: resolution.resultSummary,
            participants: resolution.participants,
            confidence: resolution.confidence,
          });
          createNotification(this.database, {
            sessionId,
            type: resolution.status === 'resolved' ? 'todo_resolved' : 'todo_cancelled',
            title: resolution.status === 'resolved' ? '待办事项已完成' : '待办事项已取消',
            message: thread.title,
            entityId: null,
            createdTurn: sequence,
          });
        } catch {
          // 无效证据不得影响正式回合。
        }
      }
      this.database.client
        .prepare(
          `UPDATE post_turn_jobs SET status='completed', last_error_code=NULL, updated_at=? WHERE id=?`,
        )
        .run(new Date().toISOString(), job.id);
    } catch (error) {
      const failure = normalizeTurnFailure(error);
      this.database.client
        .prepare(
          `UPDATE post_turn_jobs SET status='failed', last_error_code=?, failure_class=?,
           last_error_detail=?, updated_at=? WHERE id=?`,
        )
        .run(
          failure.code,
          classifyFailure(failure.code),
          failure.message,
          new Date().toISOString(),
          job.id,
        );
    } finally {
      for (const call of calls)
        insertModelCallRecord(this.database, sessionId, attempt.id, turnId, call);
    }
  }

  private async compressMemory(
    sessionId: string,
    turnId: string,
    sequence: number,
    state: GameStateV4,
    profileId: string,
    attempt: TurnAttempt,
  ): Promise<void> {
    const job = this.database.client
      .prepare(`SELECT id FROM post_turn_jobs WHERE turn_id = ? AND kind = 'memory_compression'`)
      .get(turnId) as { id: string } | undefined;
    if (!job) return;
    const now = new Date().toISOString();
    const calls: ModelCallSummary[] = [];
    const primary = await this.providers.limitsFor('memory_compression', profileId);
    const fallback = await this.providers.limitsFor('memory_compression', profileId, 'fallback');
    this.database.client
      .prepare(
        `UPDATE post_turn_jobs
         SET status = 'running', attempts = attempts + 1, role = 'memory_compression',
             primary_model = ?, fallback_model = ?, model_source = 'primary', updated_at = ?
         WHERE id = ?`,
      )
      .run(primary?.model ?? null, fallback?.model ?? null, now, job.id);
    try {
      const memories = listMemories(this.database, sessionId, {
        section: 'all',
        view: 'player',
        limit: 50,
      }).items;
      const parsed = await this.callStructured(
        'memory_compression',
        profileId,
        attempt,
        calls,
        MemorySummaryProposalSchema,
        [
          {
            role: 'system',
            content:
              '为刚结束的场景生成可追溯摘要。只总结提供的已确认事实，不得推断隐藏秘密。只返回JSON。',
          },
          {
            role: 'user',
            content: memories
              .map((memory) => `${memory.id}｜${memory.title}｜${memory.summary}`)
              .join('\n'),
          },
        ],
      );
      this.database.client.transaction(() => {
        createMemoryRecord(this.database, {
          id: randomUUID(),
          sessionId,
          layer: 'semantic',
          kind: 'summary',
          truthStatus: 'established',
          visibility: 'protagonist',
          title: parsed.title,
          summary: parsed.summary,
          content: parsed.summary,
          importance: 4,
          entityIds: [],
          locationIds: state.locationId ? [state.locationId] : [],
          plotIds: state.campaignProgress.activePlotIds,
          tags: ['场景摘要'],
          knownBy: [state.player.id],
          sourceTurnId: turnId,
          sourceTurnSequence: sequence,
          stateRevision: sequence,
          supersededById: null,
          createdAt: now,
          updatedAt: now,
        });
        this.database.client
          .prepare(
            `UPDATE post_turn_jobs SET status = 'completed', last_error_code = NULL, updated_at = ? WHERE id = ?`,
          )
          .run(new Date().toISOString(), job.id);
      })();
    } catch (error) {
      const failure = normalizeTurnFailure(error);
      this.database.client
        .prepare(
          `UPDATE post_turn_jobs SET status = 'failed', last_error_code = ?, failure_class = ?,
           last_error_detail = ?, updated_at = ? WHERE id = ?`,
        )
        .run(
          failure.code,
          classifyFailure(failure.code),
          failure.message,
          new Date().toISOString(),
          job.id,
        );
    } finally {
      for (const call of calls)
        insertModelCallRecord(this.database, sessionId, attempt.id, turnId, call);
      refreshSessionCheckpoint(this.database, sessionId, sequence);
    }
  }
}

function buildGeneratedProfile(
  sessionId: string,
  turn: number,
  protagonistId: string,
  proposal: z.infer<typeof NpcCreationProposalSchema>,
): SessionCharacterProfile {
  const characterId = newGeneratedCharacterId(proposal.displayName);
  return SessionCharacterProfileSchema.parse({
    characterId,
    sessionId,
    displayName: proposal.displayName,
    aliases: proposal.aliases,
    tier: 'supporting',
    profileLevel: 'lightweight',
    status: 'active',
    gender: proposal.gender,
    age: proposal.age,
    ageText: null,
    occupation: proposal.occupation,
    socialClass: proposal.socialClass,
    factionIds: proposal.factionIds,
    publicSummary: proposal.publicBackground,
    performance: {
      speechRegister: proposal.voice || `${proposal.occupation}的稳定自然口吻`,
      sentenceRhythm: proposal.voice || '保持自身节奏，不镜像其他人物措辞',
      vocabularyMarkers: [],
      verbalTics: [],
      behaviorAnchors: [proposal.habits, proposal.personality].filter(Boolean),
      motivationAnchors:
        proposal.motivations.length > 0 ? proposal.motivations : [proposal.plotFunction],
      forbiddenPatterns:
        proposal.writingBoundaries.length > 0
          ? proposal.writingBoundaries
          : ['不得偏离已确认身份和人物知识边界'],
      exampleLines: [],
    },
    dossierCharacterId: null,
    sourceLoreIds: [],
    source: 'generated',
    appearance: proposal.appearance,
    voice: proposal.voice,
    habits: proposal.habits,
    personality: proposal.personality,
    abilities: proposal.abilities,
    flaws: proposal.flaws,
    motivations: proposal.motivations,
    privateBackground: proposal.privateBackground,
    plotFunction: proposal.plotFunction,
    recurrence: proposal.recurrence,
    writingBoundaries: proposal.writingBoundaries,
    knownBy: [protagonistId],
    createdTurn: turn,
    updatedTurn: turn,
    dedupeKey: `generated:${proposal.displayName.trim().toLocaleLowerCase('zh-CN')}`,
  });
}

function validateGeneratedProfile(
  profile: SessionCharacterProfile,
  evidenceIds: string[],
  validEvidenceIds: string[],
): void {
  if (!evidenceIds.every((id) => validEvidenceIds.includes(id)))
    throw new TurnFailure('npc_invalid_evidence', 'NPC建档引用了当前上下文之外的证据。');
  const protectedIdentity = /核心正典|既有正典身份/u;
  if (
    protectedIdentity.test(
      `${profile.occupation}\n${profile.publicSummary}\n${profile.plotFunction}`,
    )
  )
    throw new TurnFailure('npc_protected_identity', '动态人物不得占用受保护的正典身份。');
  if (
    /程序员|互联网|手机|人工智能|社交媒体|宇航/u.test(
      `${profile.occupation}\n${profile.publicSummary}\n${profile.privateBackground}`,
    )
  )
    throw new TurnFailure('npc_period_violation', '动态人物资料不符合当前时代设定。');
}

function adjudicateNpcFindings<
  T extends {
    narrationQuote: string;
    evidenceEntryIds: string[];
    category?: string;
    characterIds: string[];
    relationshipIds: string[];
  },
>(
  findings: T[],
  validEvidenceIds: string[],
  narration: string,
  backgroundActors: EphemeralBackgroundNpc[] = [],
  validRelationshipIds: string[] = [],
): T[] {
  const relationships = new Set(validRelationshipIds);
  return findings.filter((finding) => {
    const approvedAnonymousFinding =
      finding.category === 'unregistered_named_character' &&
      backgroundActors.some(
        (actor) =>
          finding.narrationQuote.includes(actor.roleLabel) &&
          finding.evidenceEntryIds.includes(
            `npc-background:${actor.id.replace('npc-background:', '')}`,
          ),
      );
    return (
      !approvedAnonymousFinding &&
      finding.narrationQuote.length > 0 &&
      narration.includes(finding.narrationQuote) &&
      finding.evidenceEntryIds.every((id) => validEvidenceIds.includes(id)) &&
      finding.relationshipIds.every((id) => relationships.has(id)) &&
      (finding.category !== 'relationship_contradiction' ||
        (finding.characterIds.length > 0 && finding.relationshipIds.length > 0))
    );
  });
}

export function classifyNpcVoiceFindings(
  findings: NpcVoiceFinding[],
  npcFindings: NpcFinding[],
  voiceContext: NpcVoiceContext | null,
): { hardVoiceFindings: NpcVoiceFinding[]; advisoryVoiceFindings: NpcVoiceFinding[] } {
  const strict = new Set(voiceContext?.strictCharacterIds ?? []);
  const hardVoiceFindings: NpcVoiceFinding[] = [];
  const advisoryVoiceFindings: NpcVoiceFinding[] = [];
  for (const finding of findings) {
    const strictOnly =
      finding.characterIds.every((id) => strict.has(id)) &&
      !finding.characterIds.some(isBackgroundCharacterId);
    if (!strictOnly || finding.severity === 'advisory' || finding.confidence < 0.8) {
      advisoryVoiceFindings.push(finding);
      continue;
    }
    if (finding.category === 'relationship_stance_error') {
      const corroborated = npcFindings.some(
        (npcFinding) =>
          npcFinding.category === 'relationship_contradiction' &&
          npcFinding.characterIds.some((id) => finding.characterIds.includes(id)) &&
          npcFinding.relationshipIds.some((id) => finding.relationshipIds.includes(id)),
      );
      (corroborated ? hardVoiceFindings : advisoryVoiceFindings).push(finding);
      continue;
    }
    hardVoiceFindings.push(finding);
  }
  return { hardVoiceFindings, advisoryVoiceFindings };
}

function hasNarrativeValidationIssues(validation: NarrativeValidationResult): boolean {
  return (
    validation.npcFindings.length > 0 ||
    validation.locationFindings.length > 0 ||
    validation.continuityFindings.length > 0 ||
    validation.storyCoverage.hardMissing.length > 0 ||
    validation.storyCoverage.advisoryMissing.some((beat) => beat.risk !== 'low') ||
    validation.hardVoiceFindings.length > 0 ||
    validation.advisoryVoiceFindings.length > 0
  );
}

function formatNarrativeValidationCorrection(validation: NarrativeValidationResult): string {
  const corrections = [
    ...validation.npcFindings.map(
      (finding) =>
        `[${finding.category}] 修正人物事实一致性；正文原句：“${finding.narrationQuote}”`,
    ),
    ...validation.locationFindings.map(
      (finding) => `[${finding.category}] 修正空间事实；正文原句：“${finding.narrationQuote}”`,
    ),
    ...validation.continuityFindings.map(formatContinuityFinding),
    ...[
      ...validation.storyCoverage.hardMissing,
      ...validation.storyCoverage.advisoryMissing.filter((beat) => beat.risk !== 'low'),
    ].map(
      (beat) =>
        `请用自然叙事从头呈现玩家剧情节点${beat.declarationIndex}：${beat.description}；允许同义表达，不要机械照抄原句`,
    ),
    ...validation.voiceFindings.map(
      (finding) =>
        `[${finding.category}] 调整${finding.characterIds.join('、')}的本轮表演；正文原句：“${finding.narrationQuote}”`,
    ),
  ];
  return `请从头返回一份完整替换正文，并一次性修正以下问题：${corrections.join('；')}`;
}

function formatNarrativeValidationHardConflicts(validation: NarrativeValidationResult): string[] {
  return [
    ...validation.npcFindings.map((finding) => `[${finding.category}] ${finding.message}`),
    ...validation.locationFindings.map((finding) => `[${finding.category}] ${finding.message}`),
    ...validation.continuityFindings.map(formatContinuityFinding),
    ...validation.storyCoverage.hardMissing.map((beat) => {
      const assessment = validation.storyCoverage.assessments.find(
        (item) => item.declarationIndex === beat.declarationIndex,
      );
      return `[story_directive_omission][risk=${beat.risk}][confidence=${assessment?.confidence ?? 0}] 未覆盖玩家剧情节点${beat.declarationIndex}：${beat.description}${assessment?.rationale ? `（${assessment.rationale}）` : ''}`;
    }),
    ...validation.hardVoiceFindings.map((finding) => `[${finding.category}] ${finding.message}`),
  ];
}

function narrativeValidationFailure(
  validation: NarrativeValidationResult,
  profiles: SessionCharacterProfile[],
): TurnFailure {
  if (validation.storyCoverage.hardMissing.length > 0)
    return new TurnFailure(
      'story_directive_not_narrated',
      '聚合修订后的正文仍未完整叙述玩家提供的剧情节点。',
    );
  if (validation.npcFindings.length > 0)
    return new TurnFailure(
      'npc_consistency_conflict',
      '聚合修订后的正文仍存在有权威证据的人物事实冲突。',
    );
  if (validation.locationFindings.length > 0)
    return new TurnFailure(
      'location_consistency_conflict',
      '聚合修订后的正文仍存在有证据的空间冲突。',
    );
  if (validation.continuityFindings.length > 0)
    return new TurnFailure('continuity_conflict', '聚合修订后的正文仍存在连续性硬冲突。');
  const profileNames = new Map(
    profiles.map((profile) => [profile.characterId, profile.displayName]),
  );
  const characters = [
    ...new Set(
      validation.hardVoiceFindings.flatMap((finding) =>
        finding.characterIds.map((id) => profileNames.get(id) ?? '已登记人物'),
      ),
    ),
  ];
  const categories = [...new Set(validation.hardVoiceFindings.map((finding) => finding.category))];
  return new TurnFailure(
    'npc_voice_consistency_conflict',
    `${characters.join('、') || '正式NPC'}的人格与语言复核仍存在${categories.join('、') || '硬冲突'}。`,
  );
}

function appendNarrativeValidationDiagnostic(
  context: ContextManifest,
  initial: NarrativeValidationResult,
  final: NarrativeValidationResult,
): ContextManifest {
  const initialCategories = validationCategories(initial);
  const finalAdvisories = [
    ...new Set(final.advisoryVoiceFindings.map((finding) => finding.category)),
    ...(final.storyCoverage.advisoryMissing.length > 0 ? ['story_coverage_advisory'] : []),
  ];
  const content = JSON.stringify({
    status:
      initialCategories.length === 0
        ? 'validated'
        : finalAdvisories.length > 0
          ? 'advisory_allowed'
          : 'corrected',
    correctedCategories: initialCategories.filter(
      (category) => !validationCategories(final).includes(category),
    ),
    advisoryCategories: finalAdvisories,
  });
  const entry = {
    id: 'narrative-validation-diagnostic',
    source: 'npc' as const,
    reason: '本轮正文统一人物与连续性复核结果',
    estimatedTokens: estimateTokens(content),
    mandatory: false,
    content,
  };
  return {
    ...context,
    entries: [...context.entries.filter((item) => item.id !== entry.id), entry],
    estimatedTokens: context.estimatedTokens + entry.estimatedTokens,
  };
}

function validationCategories(validation: NarrativeValidationResult): string[] {
  return [
    ...new Set([
      ...validation.npcFindings.map((finding) => finding.category),
      ...validation.locationFindings.map((finding) => finding.category),
      ...validation.continuityFindings.map((finding) => finding.category),
      ...validation.storyCoverage.hardMissing.map(() => 'story_directive_omission'),
      ...validation.storyCoverage.advisoryMissing.map(() => 'story_coverage_advisory'),
      ...validation.hardVoiceFindings.map((finding) => finding.category),
      ...validation.advisoryVoiceFindings.map((finding) => finding.category),
    ]),
  ];
}

function backgroundMarkersFromContext(context: ContextManifest): string[] {
  return context.entries
    .filter((entry) => entry.id.startsWith('npc-background:'))
    .flatMap((entry) => {
      const label = /^匿名背景人物：([^（\n]+)/u.exec(entry.content)?.[1]?.trim();
      return [entry.id, ...(label ? [label] : [])];
    });
}

function applyNpcTurnPlan(
  database: AppDatabase,
  sessionId: string,
  turnId: string,
  sequence: number,
  plan: NpcTurnPlan,
  validEvidenceIds: string[],
): void {
  const protagonistId = getGameState(database, sessionId)?.player.id;
  for (const proposal of plan.relationshipUpdates) {
    if (!proposal.evidenceIds.every((id) => validEvidenceIds.includes(id))) continue;
    let source: SessionCharacterProfile;
    let target: SessionCharacterProfile;
    try {
      source = getSessionCharacterProfile(database, sessionId, proposal.sourceCharacterId);
      target = getSessionCharacterProfile(database, sessionId, proposal.targetCharacterId);
    } catch {
      continue;
    }
    if (proposal.majorChange && (source.tier !== 'supporting' || target.tier !== 'supporting'))
      continue;
    if (
      proposal.majorChange &&
      (proposal.evidenceIds.length < 2 ||
        sequence - Math.max(source.createdTurn, target.createdTurn) < 3)
    )
      continue;
    const existing = listCharacterRelationships(database, sessionId, true).find(
      (relationship) =>
        relationship.sourceCharacterId === proposal.sourceCharacterId &&
        relationship.targetCharacterId === proposal.targetCharacterId &&
        relationship.kind === proposal.kind &&
        !relationship.endedTurn,
    );
    const id = existing?.id ?? proposal.relationshipId ?? randomUUID();
    const delta = (key: keyof typeof proposal.deltas) => proposal.deltas[key] ?? 0;
    const adjusted = (current: number | undefined, key: keyof typeof proposal.deltas) =>
      Math.max(-100, Math.min(100, (current ?? 0) + delta(key)));
    upsertCharacterRelationship(database, {
      id,
      sessionId,
      sourceCharacterId: proposal.sourceCharacterId,
      targetCharacterId: proposal.targetCharacterId,
      kind: proposal.kind,
      bidirectional: existing?.bidirectional ?? false,
      publicLabel: proposal.publicLabel,
      closeness: adjusted(existing?.closeness, 'closeness'),
      trust: adjusted(existing?.trust, 'trust'),
      tension: adjusted(existing?.tension, 'tension'),
      influence: adjusted(existing?.influence, 'influence'),
      responsibility: adjusted(existing?.responsibility, 'responsibility'),
      facts: [...new Set([...(existing?.facts ?? []), proposal.fact])],
      visibility: proposal.visibility,
      knownBy: proposal.knownBy,
      evidenceIds: proposal.evidenceIds,
      startedTurn: existing?.startedTurn ?? sequence,
      endedTurn: null,
      lastChangedTurn: sequence,
      lastEventId: null,
    });
    if (
      proposal.visibility === 'public' ||
      proposal.visibility === 'protagonist' ||
      (protagonistId !== undefined && proposal.knownBy.includes(protagonistId))
    )
      createNotification(database, {
        sessionId,
        type: 'character_relationship_changed',
        title: '人物关系发生变化',
        message: `${source.displayName}与${target.displayName}：${proposal.publicLabel || proposal.fact}`,
        entityId: source.characterId,
        createdTurn: sequence,
      });
  }
  for (const eventProposal of plan.events.slice(0, 1)) {
    if (!eventProposal.evidenceIds.every((id) => validEvidenceIds.includes(id))) continue;
    const profiles = eventProposal.participantIds.flatMap((id) => {
      try {
        return [getSessionCharacterProfile(database, sessionId, id)];
      } catch {
        return [];
      }
    });
    if (profiles.length !== eventProposal.participantIds.length) continue;
    if (
      profiles.some((profile) => profile.tier === 'core') &&
      /婚|背叛|辞任|死亡|身份公开/u.test(eventProposal.summary)
    )
      continue;
    const event = saveCharacterEvent(database, {
      ...eventProposal,
      id: randomUUID(),
      sessionId,
      turnSequence: sequence,
      sourceTurnId: turnId,
    });
    if (
      event.visibility === 'public' ||
      event.visibility === 'protagonist' ||
      (protagonistId !== undefined && event.knownBy.includes(protagonistId))
    )
      createNotification(database, {
        sessionId,
        type: 'character_event_discovered',
        title: '获知人物事件',
        message: event.summary,
        entityId: event.participantIds[0] ?? null,
        createdTurn: sequence,
      });
  }
}

function estimateTokens(content: string): number {
  return Math.max(1, Math.ceil(content.length / 1.5));
}

function syncPlotTaskProgress(
  database: AppDatabase,
  sessionId: string,
  turnId: string,
  sequence: number,
  state: GameStateV4,
): void {
  const campaign = getCampaignForSession(database, sessionId);
  const tasks = campaign.plotTasks.filter((task) => task.track === 'mainline');
  if (tasks.length === 0) return;
  const progress = state.plotTaskProgress;
  if (Object.keys(progress.tasks).length === 0) {
    const first = tasks.find((task) => task.prerequisiteTaskIds.length === 0) ?? tasks[0];
    if (!first) return;
    progress.activeMainlineTaskId = first.id;
    for (const task of tasks)
      progress.tasks[task.id] = {
        taskId: task.id,
        status: task.id === first.id ? 'active' : 'locked',
        activatedTurn: task.id === first.id ? sequence : null,
        completedTurn: null,
        completionTurnId: null,
        completionSummary: null,
      };
  }
  const activeId = progress.activeMainlineTaskId;
  if (!activeId) return;
  const activeTask = tasks.find((task) => task.id === activeId);
  const activeRuntime = progress.tasks[activeId];
  if (!activeTask || !activeRuntime || activeRuntime.status !== 'active') return;
  if (state.storyNodeStates[activeTask.storyNodeId]?.status !== 'completed') return;
  activeRuntime.status = 'completed';
  activeRuntime.completedTurn = sequence;
  activeRuntime.completionTurnId = turnId;
  activeRuntime.completionSummary = activeTask.summary || activeTask.objective;
  createNotification(database, {
    sessionId,
    type: 'plot_task_completed',
    title: '主线任务已完成',
    message: activeTask.title,
    entityId: null,
    createdTurn: sequence,
  });
  const next = tasks.find(
    (task) =>
      task.prerequisiteTaskIds.includes(activeTask.id) &&
      task.prerequisiteTaskIds.every((id) => progress.tasks[id]?.status === 'completed'),
  );
  if (!next) {
    progress.activeMainlineTaskId = null;
    return;
  }
  const runtime = progress.tasks[next.id] ?? {
    taskId: next.id,
    status: 'locked' as const,
    activatedTurn: null,
    completedTurn: null,
    completionTurnId: null,
    completionSummary: null,
  };
  runtime.status = 'active';
  runtime.activatedTurn = sequence;
  progress.tasks[next.id] = runtime;
  progress.activeMainlineTaskId = next.id;
  createNotification(database, {
    sessionId,
    type: 'plot_task_activated',
    title: '新主线任务已激活',
    message: next.title,
    entityId: null,
    createdTurn: sequence,
  });
}

function buildStoryNarrationContract(
  sourceText: string,
  directive: StoryDirectiveProposal,
  resolution: ActionResolution,
  freedom: number,
): StoryNarrationContract {
  const requiredBeats: StoryNarrationContract['requiredBeats'] = [];
  const excludedBeats: StoryNarrationContract['excludedBeats'] = [];
  directive.declarations.forEach((declaration, declarationIndex) => {
    const matchingFinding = resolution.constraintFindings.find(
      (finding) =>
        finding.declarationIndex === declarationIndex &&
        finding.description.includes(declaration.description),
    );
    const accepted =
      matchingFinding?.accepted ??
      (resolution.accepted &&
        (declaration.kind !== 'movement' ||
          (Boolean(declaration.targetLocationId) &&
            declaration.targetLocationId === resolution.toLocationId)));
    const beat = {
      declarationIndex,
      kind: declaration.kind,
      description: declaration.description,
      risk: storyBeatRisk(declaration.kind, declaration.description),
    };
    if (accepted) requiredBeats.push(beat);
    else excludedBeats.push(beat);
  });
  return StoryNarrationContractSchema.parse({
    sourceText,
    requiredBeats,
    excludedBeats,
    continuationPolicy: storyContinuationPolicy(freedom),
  });
}

function countNarrativeCharacters(text: string): number {
  return Array.from(text.replaceAll(/\s/gu, '')).length;
}

function buildRuleKnowledgeEvents(
  attempt: TurnAttempt,
  resolution: ActionResolution,
): TurnKnowledgeEventProposal[] {
  if (!resolution.accepted) return [];
  const resultParts = [
    `已确认行动类型：${resolution.intent}`,
    resolution.targetEntityIds.length > 0
      ? `涉及人物：${resolution.targetEntityIds.join('、')}`
      : '',
    ...resolution.stateChanges.map((change) => change.reason),
    ...resolution.checks.map((check) => `${check.name}：${check.outcome}`),
  ].filter(Boolean);
  const events: TurnKnowledgeEventProposal[] = [
    {
      summary: resultParts.join('；'),
      entityIds: resolution.targetEntityIds,
      factIds: [],
      tags: [resolution.intent],
      visibility: 'scene',
      fromLocationId: resolution.fromLocationId,
      toLocationId: resolution.toLocationId,
      locationPath: resolution.approvedLocationPath,
    },
  ];
  if (attempt.inputMode === 'story')
    events.push({
      summary: `玩家确认的剧情输入：${attempt.playerText}`,
      entityIds: resolution.targetEntityIds,
      factIds: [],
      tags: ['剧情输入', resolution.intent],
      visibility: 'protagonist',
      fromLocationId: resolution.fromLocationId,
      toLocationId: resolution.toLocationId,
      locationPath: resolution.approvedLocationPath,
    });
  return events;
}

function sanitizeContinuityKnowledgeEvents(
  proposals: TurnKnowledgeEventProposal[],
  attempt: TurnAttempt,
  resolution: ActionResolution,
  state: GameStateV4,
): TurnKnowledgeEventProposal[] {
  const evidence = [
    attempt.playerText,
    resolution.intent,
    ...resolution.stateChanges.map((change) => change.reason),
    ...resolution.checks.flatMap((check) => [check.name, check.outcome]),
    ...state.facts,
  ].join('\n');
  const validEntityIds = new Set([state.player.id, ...Object.keys(state.entities)]);
  const validFacts = new Set(state.facts);
  return proposals
    .filter(
      (proposal) =>
        proposal.visibility === 'protagonist' || sharesEvidence(proposal.summary, evidence),
    )
    .slice(0, 5)
    .map((proposal) => ({
      ...proposal,
      entityIds: proposal.entityIds.filter((id) => validEntityIds.has(id)),
      factIds: proposal.factIds.filter((id) => validFacts.has(id)),
      tags: [...new Set(proposal.tags)].slice(0, 10),
    }));
}

function sharesEvidence(summary: string, evidence: string): boolean {
  const normalizedSummary = summary.replaceAll(/\s+/gu, '');
  const normalizedEvidence = evidence.replaceAll(/\s+/gu, '');
  if (!normalizedSummary || !normalizedEvidence) return false;
  for (let index = 0; index < normalizedSummary.length - 1; index += 1) {
    const pair = normalizedSummary.slice(index, index + 2);
    if (normalizedEvidence.includes(pair)) return true;
  }
  return false;
}

function isSignificantTurn(
  previous: GameStateV4,
  next: GameStateV4,
  resolution: ActionResolution,
): boolean {
  if (!resolution.accepted) return false;
  return (
    resolution.sceneAdvanced ||
    resolution.stateChanges.some((change) => change.path !== 'worldTime.turn') ||
    previous.campaignProgress.activeSceneId !== next.campaignProgress.activeSceneId ||
    JSON.stringify(previous.campaignProgress.activePlotIds) !==
      JSON.stringify(next.campaignProgress.activePlotIds) ||
    JSON.stringify(previous.quests) !== JSON.stringify(next.quests) ||
    JSON.stringify(previous.facts) !== JSON.stringify(next.facts)
  );
}

function appendPendingCorrespondence(
  context: ContextManifest,
  deliveries: PendingCorrespondenceDelivery[],
): ContextManifest {
  if (deliveries.length === 0) return context;
  const entries = [
    ...context.entries,
    ...deliveries.map((delivery) => {
      const content = `${delivery.origin === 'initiative' ? '角色主动来电' : '角色回复'}（${delivery.characterId}）：${delivery.body}`;
      return {
        id: `pending-correspondence:${delivery.messageId}`,
        source: 'correspondence' as const,
        reason: '本回合已经生成并将在提交时送达的正典电报',
        content,
        mandatory: true,
        estimatedTokens: Math.max(1, Math.ceil(content.length / 1.5)),
      };
    }),
  ];
  const estimatedTokens = entries.reduce((sum, entry) => sum + entry.estimatedTokens, 0);
  if (estimatedTokens > context.budgetTokens) {
    const error = new Error('包含待送达电报后的强制上下文超过模型预算。');
    error.name = 'context_budget_exceeded';
    throw error;
  }
  return { ...context, entries, estimatedTokens };
}

function appendCanonicalCorrespondence(
  context: ContextManifest,
  events: StoryCorrespondenceEvent[],
): ContextManifest {
  if (events.length === 0) return context;
  const entries = [
    ...context.entries.filter(
      (entry) => !events.some((event) => entry.id === `telex:${event.messageId}`),
    ),
    ...events.map((event) => {
      const content = `${event.direction === 'outgoing' ? `玩家发给${event.characterName}` : `${event.characterName}发来`}：${event.body}`;
      return {
        id: `canonical-correspondence:${event.messageId}`,
        source: 'correspondence' as const,
        reason: '重新生成时不得改变的本轮正典电报',
        content,
        mandatory: true,
        estimatedTokens: Math.max(1, Math.ceil(content.length / 1.5)),
      };
    }),
  ];
  const estimatedTokens = entries.reduce((sum, entry) => sum + entry.estimatedTokens, 0);
  if (estimatedTokens > context.budgetTokens) {
    const error = new Error('包含本轮正典电报后的强制上下文超过模型预算。');
    error.name = 'context_budget_exceeded';
    throw error;
  }
  return { ...context, entries, estimatedTokens };
}

function linkMemoryToTelexMessages(
  database: AppDatabase,
  sessionId: string,
  sourceType: 'memory' | 'thread',
  sourceId: string,
  messageIds: string[],
  createdAt: string,
): void {
  const insert = database.client.prepare(
    `INSERT OR IGNORE INTO memory_links
     (id, session_id, source_type, source_id, target_type, target_id, relation, created_at)
     VALUES (?, ?, ?, ?, 'telex_message', ?, 'derived_from', ?)`,
  );
  for (const messageId of messageIds)
    insert.run(randomUUID(), sessionId, sourceType, sourceId, messageId, createdAt);
}

function inputModeLabel(mode: TurnAttempt['inputMode']): string {
  return mode === 'story' ? '剧情模式' : '行动模式';
}

type LocationCreationNeed = ReturnType<
  typeof DirectorProposalSchema.parse
>['locationNeeds'][number];

/** 玩家剧情需求在 collectStoryLocationNeeds 中使用的固定 reason，用于优先级排序。 */
const STORY_LOCATION_NEED_REASON = '玩家剧情蓝本明确提及目录外地点。';

/**
 * 模型漏报 unresolvedLocationMentions 时的确定性兜底：
 * 从玩家原文提取移动目的地短语，与模型上报结果归一化合并去重。
 */
function withDeterministicLocationMentions<T extends StoryDirectiveProposal>(
  directive: T,
  attempt: TurnAttempt,
  state: GameStateV4,
  campaign: CampaignManifest,
): T {
  // 只有当模型确实解析出移动声明时才做确定性兜底，避免把场景描写误判为新地点需求。
  if (!directive.declarations.some((declaration) => declaration.kind === 'movement'))
    return directive;
  const knownLabels = campaign.locations.flatMap((location) => [
    location.name,
    ...location.aliases,
  ]);
  const personNames = Object.values(state.entities).map((entity) => entity.name);
  const extracted = extractStoryLocationMentions(attempt.playerText, knownLabels, personNames);
  if (extracted.length === 0) return directive;
  const normalize = (value: string) => value.trim().toLocaleLowerCase('zh-CN');
  const merged = [...directive.unresolvedLocationMentions];
  for (const mention of extracted) {
    if (!merged.some((existing) => normalize(existing) === normalize(mention)))
      merged.push(mention);
  }
  return { ...directive, unresolvedLocationMentions: merged };
}

function collectStoryLocationNeeds(
  existing: LocationCreationNeed[],
  directive: StoryDirectiveProposal | null,
  campaign: CampaignManifest,
  currentLocationId: string | null,
): LocationCreationNeed[] {
  if (!directive || directive.unresolvedLocationMentions.length === 0) return existing;
  const needs = [...existing];
  for (const mention of directive.unresolvedLocationMentions) {
    const alreadyKnown = campaign.locations.some((location) =>
      [location.name, ...location.aliases].some((name) => name === mention),
    );
    const alreadyRequested = needs.some((need) =>
      [need.temporaryLabel, need.suggestedName ?? ''].some((label) => label === mention),
    );
    if (alreadyKnown || alreadyRequested) continue;
    needs.push({
      temporaryLabel: mention,
      suggestedName: mention,
      storyFunction: '本轮剧情需要进入并复现该地点。',
      parentLocationId: inferLocationParentId(mention, campaign, currentLocationId),
      recurring: true,
      reason: STORY_LOCATION_NEED_REASON,
      evidenceEntryIds: ['player-input-contract'],
    });
  }
  return needs;
}

function inferLocationParentId(
  mention: string,
  campaign: CampaignManifest,
  currentLocationId: string | null,
): string {
  const facilityMatch = campaign.locations.find((location) =>
    location.facilities.some(
      (facility) =>
        facility.length >= 2 &&
        (facility === mention || mention.includes(facility) || facility.includes(mention)),
    ),
  );
  if (facilityMatch) return facilityMatch.id;
  // 当前地点是房间/场所时沿父链爬升到可容纳新设施的容器，避免「房间挂房间」。
  const smallScales = new Set(['room', 'venue']);
  let node = campaign.locations.find((location) => location.id === currentLocationId);
  while (node && smallScales.has(node.scale)) {
    const parentId = node.parentLocationId;
    if (!parentId) break;
    const parent = campaign.locations.find((location) => location.id === parentId);
    if (!parent) break;
    node = parent;
  }
  return node?.id ?? currentLocationId ?? campaign.locations[0]!.id;
}

function normalizeLocationCreationNeed(
  need: LocationCreationNeed,
  campaign: CampaignManifest,
  currentLocationId: string | null,
): LocationCreationNeed {
  const labels = [need.temporaryLabel, need.suggestedName ?? ''].filter(Boolean);
  const facilityMatches = campaign.locations.filter((location) =>
    location.facilities.some(
      (facility) =>
        facility.length >= 2 &&
        labels.some(
          (label) => facility === label || label.includes(facility) || facility.includes(label),
        ),
    ),
  );
  const areaIds = new Set(campaign.areas.map((area) => area.id));
  const validAreaParent = (location: CampaignManifest['locations'][number]) =>
    areaIds.has(location.areaId) && !['region', 'city'].includes(location.scale);
  const preferredFacilityParent = facilityMatches.find(validAreaParent);
  if (preferredFacilityParent) {
    return { ...need, parentLocationId: preferredFacilityParent.id };
  }

  const declaredParent = campaign.locations.find(
    (location) => location.id === need.parentLocationId,
  );
  if (declaredParent && validAreaParent(declaredParent)) return need;

  const current = campaign.locations.find((location) => location.id === currentLocationId);
  const currentAreaId = current?.areaId;
  const areaContainer = currentAreaId
    ? campaign.locations.find(
        (location) =>
          location.areaId === currentAreaId &&
          ['estate', 'building'].includes(location.scale) &&
          validAreaParent(location),
      )
    : undefined;
  if (areaContainer) return { ...need, parentLocationId: areaContainer.id };
  return need;
}

function isRequiredStoryLocationNeed(
  need: LocationCreationNeed,
  unresolvedMentions: string[],
): boolean {
  const labels = [need.temporaryLabel, need.suggestedName ?? ''].map(normalizeLocationLabel);
  return unresolvedMentions.some((mention) => labels.includes(normalizeLocationLabel(mention)));
}

function normalizeLocationLabel(value: string): string {
  return value.trim().toLocaleLowerCase('zh-CN');
}

function bindStoryDirectiveLocations(
  directive: StoryDirectiveProposal,
  campaign: CampaignManifest,
  pendingBindings: Array<{ id: string; parentLocationId: string | null; labels: string[] }>,
): StoryDirectiveProposal {
  const locationNames = campaign.locations.map((location) => ({
    id: location.id,
    labels: [location.name, ...location.aliases],
  }));
  const pendingNeedLabels = pendingBindings.map(({ id, labels }) => ({
    id,
    labels,
  }));
  const parentFacilityBindings = pendingBindings.map(({ id, parentLocationId }) => ({
    id,
    labels:
      campaign.locations.find((location) => location.id === parentLocationId)?.facilities ?? [],
  }));
  const uniqueCandidate = (
    candidates: Array<{ id: string; labels: string[] }>,
    matchesLabel: (label: string) => boolean,
  ): string | null | undefined => {
    const matches = [
      ...new Set(candidates.filter(({ labels }) => labels.some(matchesLabel)).map(({ id }) => id)),
    ];
    if (matches.length === 1) return matches[0]!;
    if (matches.length > 1) return null;
    return undefined;
  };
  const matchUnique = (description: string): string | null => {
    const mentionedLabels = directive.unresolvedLocationMentions
      .filter((mention) => description.includes(mention))
      .map(normalizeLocationLabel);
    if (mentionedLabels.length > 0) {
      const exactMentionMatch = uniqueCandidate(locationNames, (label) =>
        mentionedLabels.includes(normalizeLocationLabel(label)),
      );
      if (exactMentionMatch !== undefined) return exactMentionMatch;
    }
    const groups = [pendingNeedLabels, locationNames, parentFacilityBindings];
    for (const candidates of groups) {
      const match = uniqueCandidate(
        candidates,
        (label) => label.length > 0 && description.includes(label),
      );
      if (match !== undefined) return match;
    }
    return null;
  };
  return {
    ...directive,
    declarations: directive.declarations.map((declaration) => {
      if (declaration.kind !== 'movement' || declaration.targetLocationId) return declaration;
      const targetLocationId = matchUnique(declaration.description);
      return targetLocationId ? { ...declaration, targetLocationId } : declaration;
    }),
  };
}

function applyStoryDirectiveMovements<
  T extends { resolution: ActionResolution; nextState: GameStateV4 },
>(decision: T, directive: StoryDirectiveProposal, campaign: CampaignManifest): T {
  const nextState = structuredClone(decision.nextState);
  const movementPath: string[] = [...decision.resolution.approvedLocationPath];
  const initialLocationId =
    movementPath[0] ?? decision.resolution.fromLocationId ?? nextState.locationId;
  const findings = directive.declarations.map((declaration, index) => {
    let accepted = declaration.kind !== 'movement' || Boolean(declaration.targetLocationId);
    if (declaration.kind === 'movement' && declaration.targetLocationId) {
      if (nextState.locationId === declaration.targetLocationId) {
        accepted = true;
      } else {
        const destination = campaign.locations.find(
          (location) => location.id === declaration.targetLocationId,
        );
        const route = destination
          ? findKnownLocationRoute(
              nextState,
              campaign,
              nextState.locationId ?? '',
              declaration.targetLocationId,
            )
          : null;
        if (!destination || !route) accepted = false;
        else {
          applyLocationToState(nextState, destination, declaration.targetEntityIds);
          nextState.knownLocationIds = [...new Set([...nextState.knownLocationIds, ...route.path])];
          movementPath.push(...(movementPath.length > 0 ? route.path.slice(1) : route.path));
        }
      }
    }
    return {
      declarationIndex: index,
      accepted,
      failureKind: accepted ? ('none' as const) : ('access' as const),
      description: accepted
        ? `接受玩家声明：${declaration.description}`
        : declaration.targetLocationId
          ? `排除缺少可达路线的声明：${declaration.description}`
          : `排除未能解析目标地点的声明：${declaration.description}`,
    };
  });
  const coreDeclarations = directive.declarations.filter((declaration) => declaration.core);
  const acceptedCore = findings.filter(
    (finding) => finding.accepted && directive.declarations[finding.declarationIndex]?.core,
  );
  const accepted = coreDeclarations.length === 0 || acceptedCore.length > 0;
  return {
    ...decision,
    nextState,
    resolution: {
      ...decision.resolution,
      accepted,
      failureKind: accepted ? 'none' : 'access',
      rejectionReason: accepted ? undefined : '剧情输入中的核心声明均缺少成立所需的客观条件。',
      constraintFindings: findings,
      approvedLocationPath: movementPath,
      fromLocationId: movementPath.length > 0 ? initialLocationId : null,
      toLocationId: movementPath.length > 0 ? nextState.locationId : null,
      stateChanges: [
        ...decision.resolution.stateChanges,
        ...(movementPath.length > 0
          ? [
              {
                path: 'locationId',
                operation: 'set' as const,
                value: nextState.locationId,
                reason: `按玩家剧情声明应用权威移动：${movementPath.join(' → ')}`,
              },
            ]
          : []),
      ],
    },
  };
}

function appendLocationPlanContext(context: ContextManifest, resolution: ActionResolution): void {
  if (resolution.approvedLocationPath.length === 0) return;
  const content = JSON.stringify({
    fromLocationId: resolution.fromLocationId,
    toLocationId: resolution.toLocationId,
    approvedPath: resolution.approvedLocationPath,
  });
  const entry = {
    id: 'authoritative-location-plan',
    source: 'state' as const,
    reason: '本轮发布前已校验的权威空间计划',
    estimatedTokens: estimateTokens(content),
    mandatory: true,
    content,
  };
  const existing = context.entries.findIndex((item) => item.id === entry.id);
  if (existing >= 0) context.entries[existing] = entry;
  else context.entries.push(entry);
  context.estimatedTokens = context.entries.reduce((sum, item) => sum + item.estimatedTokens, 0);
}

function refreshResolutionContext(context: ContextManifest, resolution: ActionResolution): void {
  const entry = context.entries.find((item) => item.id === 'current-resolution');
  if (!entry) return;
  entry.content = JSON.stringify(resolution);
  entry.estimatedTokens = estimateTokens(entry.content);
  context.estimatedTokens = context.entries.reduce((sum, item) => sum + item.estimatedTokens, 0);
}

function shouldCheckLocationConsistency(
  campaign: CampaignManifest,
  resolution: ActionResolution,
  narration: string,
): boolean {
  if (resolution.approvedLocationPath.length > 0) return true;
  if (!/(?:前往|到达|进入|离开|抵达|来到|返回)/u.test(narration)) return false;
  return campaign.locations.some(
    (location) =>
      location.id !== resolution.toLocationId &&
      [location.name, ...location.aliases].some((name) => narration.includes(name)),
  );
}

function adjudicateLocationFindings(
  findings: LocationConsistencyFinding[],
  evidenceEntryIds: string[],
  narration: string,
): LocationConsistencyFinding[] {
  const evidence = new Set(evidenceEntryIds);
  return findings.filter(
    (finding) =>
      narration.includes(finding.narrationQuote) &&
      finding.evidenceEntryIds.every((id) => evidence.has(id)),
  );
}

function resolveKnownCharacterReference(
  playerText: string,
  profiles: SessionCharacterProfile[],
  recentTurns: NarrativeTurn[],
): string | null {
  const mentioned = profiles.filter((profile) => {
    const names = [profile.displayName, ...profile.aliases];
    return names.some(
      (name) => playerText.includes(name) || playerText.includes(name.split('·').at(-1) ?? name),
    );
  });
  if (mentioned.length === 1) return mentioned[0]!.characterId;
  const relevant = profiles.filter((profile) =>
    recentTurns.some(
      (turn) =>
        turn.narration.includes(profile.displayName) &&
        [...profile.aliases, profile.displayName].some((name) => playerText.includes(name)),
    ),
  );
  return relevant.length === 1 ? relevant[0]!.characterId : null;
}

function knownCharacterCatalog(
  state: GameStateV4,
  campaign: CampaignManifest,
): Array<{ id: string; name: string }> {
  const entities = [
    state.player,
    ...Object.values(state.entities).filter((entity) => entity.attributes.known === true),
    campaign.protagonist,
  ];
  return [
    ...new Map(
      entities.map((entity) => [entity.id, { id: entity.id, name: entity.name }]),
    ).values(),
  ];
}

function repairStoryDirectiveCharacterReferences(
  directive: ReturnType<typeof StoryDirectiveProposalSchema.parse>,
  playerText: string,
  state: GameStateV4,
  campaign: CampaignManifest,
): ReturnType<typeof StoryDirectiveProposalSchema.parse> {
  const protagonist = campaign.protagonist;
  const protagonistLabels = [
    protagonist.name,
    ...protagonist.name.split('·'),
    String(protagonist.attributes.codename ?? ''),
    String(protagonist.attributes.seat ?? ''),
  ].filter(Boolean);
  const mentionsProtagonist = protagonistLabels.some((label) => playerText.includes(label));
  const validIds = new Set(knownCharacterCatalog(state, campaign).map((entity) => entity.id));
  const normalizeIds = (ids: string[]) =>
    ids.flatMap((id) => {
      if (validIds.has(id)) return [id];
      if (mentionsProtagonist && protagonistLabels.some((label) => id.includes(label)))
        return [protagonist.id];
      return [];
    });
  const declarations = directive.declarations.map((declaration) => ({
    ...declaration,
    targetEntityIds: normalizeIds(declaration.targetEntityIds),
  }));
  const characterCatalogAmbiguity =
    directive.ambiguity && /(已知人物|人物目录|匹配|实体ID|登记|未知)/u.test(directive.ambiguity);
  let primaryIntent = directive.primaryIntent;
  if (characterCatalogAmbiguity && primaryIntent === 'clarify') {
    // A catalog miss must never turn a valid story blueprint into a blocked turn.
    // Keep movement executable; other declarations can be narrated without a
    // target entity and will still flow through the normal NPC/location stages.
    primaryIntent = declarations.some((declaration) => declaration.kind === 'movement')
      ? 'move'
      : 'observe';
  }
  return StoryDirectiveProposalSchema.parse({
    ...directive,
    primaryIntent,
    targetEntityIds: normalizeIds(directive.targetEntityIds),
    declarations,
    ambiguity: characterCatalogAmbiguity ? null : directive.ambiguity,
    confidence: characterCatalogAmbiguity
      ? Math.max(directive.confidence, 0.8)
      : directive.confidence,
  });
}

function failedModelCall(
  role: ModelTaskRole,
  model: string,
  failure: TurnFailure,
  source: 'primary' | 'fallback' = 'primary',
): ModelCallSummary {
  return ModelCallSummarySchema.parse({
    role,
    model,
    durationMs: 0,
    promptTokens: null,
    completionTokens: null,
    finishReason: null,
    returnedFields: [],
    status: 'failed',
    errorCode: failure.code,
    errorDetail: failure.message,
    modelSource: source,
    failureClass: classifyFailure(failure.code),
  });
}

class TurnFailure extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly providerMetadata?: {
      provider?: string | undefined;
      endpoint?: string | undefined;
      statusCode?: number | undefined;
      upstreamType?: string | undefined;
      upstreamCode?: string | undefined;
      upstreamMessage?: string | undefined;
      requestId?: string | undefined;
      retryAfterMs?: number | undefined;
    },
  ) {
    super(message);
    this.name = 'TurnFailure';
  }
}

function normalizeTurnFailure(error: unknown): TurnFailure {
  if (error instanceof TurnFailure) return error;
  if (error instanceof AiProviderError)
    return new TurnFailure(error.code, error.message, {
      provider: error.provider,
      endpoint: error.endpoint,
      statusCode: error.statusCode,
      upstreamType: error.upstreamType,
      upstreamCode: error.upstreamCode,
      upstreamMessage: error.upstreamMessage,
      requestId: error.requestId,
      retryAfterMs: error.retryAfterMs,
    });
  if (error instanceof MvpRepositoryError) return new TurnFailure(error.code, error.message);
  if (error instanceof Error && error.name === 'context_budget_exceeded')
    return new TurnFailure('context_budget_exceeded', error.message);
  if (error instanceof Error && error.name === 'npc_voice_invalid_plan')
    return new TurnFailure('npc_voice_invalid_plan', error.message);
  return new TurnFailure(
    'internal_error',
    error instanceof Error ? error.message : '回合处理失败。',
  );
}

function classifyFailure(code: string): AttemptFailureClass {
  if (
    [
      'timeout',
      'rate_limit',
      'service_unavailable',
      'workflow_timeout',
      'service_restart_interrupted',
    ].includes(code)
  )
    return 'model_transport';
  if (
    [
      'invalid_response',
      'structured_output_unsupported',
      'narrative_truncated',
      'narrative_too_short',
      'npc_voice_invalid_plan',
    ].includes(code)
  )
    return 'model_output';
  if (code === 'stale_revision' || code === 'timeline_stale') return 'state_stale';
  if (code.includes('clarification')) return 'input_clarification';
  if (
    code.includes('conflict') ||
    code.includes('required') ||
    code.includes('denied') ||
    code.includes('forbidden') ||
    code.startsWith('movement_') ||
    code.startsWith('access_')
  )
    return 'rule_conflict';
  return 'internal';
}

function stageForRole(
  role: ModelTaskRole,
): 'intent' | 'resolution' | 'planning' | 'narrative' | 'validation' {
  if (role === 'intent' || role === 'todo_recall') return 'intent';
  if (role === 'retrieval' || role === 'soft_rules') return 'resolution';
  if (role === 'narrative') return 'narrative';
  if (role === 'continuity' || role === 'story_coverage') return 'validation';
  return 'planning';
}

async function withTransportRetry<T>(
  operation: (remainingTimeoutMs?: number, signal?: AbortSignal) => Promise<T>,
  options?: { deadlineAt?: number; signal?: AbortSignal },
): Promise<T> {
  const remaining = () =>
    options?.deadlineAt === undefined ? undefined : Math.max(0, options.deadlineAt - Date.now());
  const ensureBudget = () => {
    const budget = remaining();
    if (budget !== undefined && budget <= 0)
      throw new AiProviderError('timeout', '模型请求已超过本次调用总时限。');
    return budget;
  };
  try {
    return await operation(ensureBudget(), options?.signal);
  } catch (error) {
    if (
      error instanceof AiProviderError &&
      ['timeout', 'rate_limit', 'service_unavailable'].includes(error.code)
    ) {
      if (options?.signal?.aborted) throw error;
      const retryDelay = Math.min(350, error.retryAfterMs ?? 350);
      const budget = ensureBudget();
      if (budget !== undefined && budget <= retryDelay)
        throw new AiProviderError('timeout', '模型请求重试前已超过本次调用总时限.', {
          cause: error,
          provider: error.provider,
          endpoint: error.endpoint,
          statusCode: 408,
        });
      await delay(retryDelay);
      return operation(ensureBudget(), options?.signal);
    }
    throw error;
  }
}

function isStructuredOutputRepairable(error: unknown): boolean {
  if (!(error instanceof AiProviderError) || error.code !== 'invalid_response') return false;
  // A native JSON parameter rejected by a compatibility gateway and a valid
  // HTTP response containing malformed JSON are both safe to retry in prompt
  // mode. Authentication, quota, timeout and server failures are not.
  return true;
}

function providerMetadataFields(failure: TurnFailure): Record<string, unknown> {
  const metadata = failure.providerMetadata;
  return {
    ...(metadata?.statusCode === undefined ? {} : { statusCode: metadata.statusCode }),
    ...(metadata?.upstreamType === undefined ? {} : { upstreamType: metadata.upstreamType }),
    ...(metadata?.upstreamCode === undefined ? {} : { upstreamCode: metadata.upstreamCode }),
    ...(metadata?.upstreamMessage === undefined
      ? {}
      : { upstreamMessage: metadata.upstreamMessage }),
    ...(metadata?.requestId === undefined ? {} : { requestId: metadata.requestId }),
    ...(metadata?.retryAfterMs === undefined ? {} : { retryAfterMs: metadata.retryAfterMs }),
  };
}

function trimNarrativeMessages(
  messages: AiRequest['messages'],
  context: ContextManifest,
  budgetTokens: number,
): { messages: AiRequest['messages']; estimatedTokens: number; removedEntries: string[] } {
  let entries = [...context.entries];
  const optional = () =>
    entries
      .filter((entry) => !entry.mandatory)
      .sort((left, right) => {
        const weight = (source: ContextManifest['entries'][number]['source']) =>
          source === 'recent' ? 4 : source === 'correspondence' ? 3 : source === 'memory' ? 2 : 1;
        return weight(left.source) - weight(right.source);
      });
  const render = () => {
    const rendered = renderContext({
      ...context,
      entries,
      estimatedTokens: entries.reduce((sum, entry) => sum + entry.estimatedTokens, 0),
    });
    const last = messages.at(-1);
    if (!last || last.role !== 'user') return messages;
    const marker = '已校验上下文：';
    const markerIndex = last.content.indexOf(marker);
    if (markerIndex < 0) return messages;
    return [
      ...messages.slice(0, -1),
      { ...last, content: `${last.content.slice(0, markerIndex + marker.length)}\n${rendered}` },
    ];
  };
  let renderedMessages = render();
  let estimatedTokens = estimateAiMessagesTokens(renderedMessages);
  while (estimatedTokens > budgetTokens) {
    const candidate = optional()[0];
    if (!candidate) break;
    entries = entries.filter((entry) => entry.id !== candidate.id);
    renderedMessages = render();
    estimatedTokens = estimateAiMessagesTokens(renderedMessages);
  }
  return {
    messages: renderedMessages,
    estimatedTokens,
    removedEntries: context.entries
      .filter((entry) => !entries.some((remaining) => remaining.id === entry.id))
      .map((entry) => entry.id),
  };
}

function estimateAiMessagesTokens(messages: AiRequest['messages']): number {
  return Math.max(
    1,
    Math.ceil(messages.reduce((sum, message) => sum + message.content.length + 16, 0) / 1.5),
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hashValue(value: unknown): string {
  return createHash('sha256').update(stableStringify(value)).digest('hex');
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(',')}}`;
}
