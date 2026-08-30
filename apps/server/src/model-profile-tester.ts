import {
  AiProviderError,
  type AiMessage,
  type AiProvider,
  type AiStructuredResult,
} from '@aipowered-trpg/ai';
import {
  ContinuityReportSchema,
  StoryCoverageReportSchema,
  DirectorProposalSchema,
  IntentProposalSchema,
  MemoryExtractionResultSchema,
  TodoResolutionResultSchema,
  TodoRecallResultSchema,
  MemorySummaryProposalSchema,
  MODEL_TASK_ROLES,
  ModelProfileSimulationResponseSchema,
  ModelRoleTestResponseSchema,
  ModelProfileDetailSchema,
  RetrievalProposalSchema,
  SocialDynamicsProposalSchema,
  TelexReplyPlanSchema,
  TelexReplySchema,
  NpcCreationProposalSchema,
  NpcVoiceConsistencyReportSchema,
  NpcVoicePlanSchema,
  LocationCreationProposalSchema,
  type ModelProfileDetail,
  type ModelProfileSimulationResponse,
  type ModelRoleTestResponse,
  type ModelSimulationStep,
  type ModelTaskRole,
  type ModelTestMode,
} from '@aipowered-trpg/domain';
import { z } from 'zod';

import type { ModelProviderRegistry } from './model-provider-registry.js';
import { CONTINUITY_CONTRACT, adjudicateContinuityReport } from './continuity.js';

const ConnectivitySchema = z.object({ ok: z.literal(true) });

const STRUCTURED_ROLES = new Set<ModelTaskRole>(
  MODEL_TASK_ROLES.filter((role) => role !== 'narrative'),
);

export class ModelProfileTestError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ModelProfileTestError';
  }
}

export async function testModelRole(
  profile: ModelProfileDetail,
  registry: ModelProviderRegistry,
  role: ModelTaskRole,
): Promise<ModelRoleTestResponse> {
  const mode = modeFor(role);
  const started = performance.now();
  try {
    ensureStructuredSupport(profile, role);
    const provider = await requiredProvider(registry, profile.id, role);
    const result =
      mode === 'text'
        ? await runTextConnectivityTest(provider)
        : role === 'continuity'
          ? await runContinuityCalibration(provider)
          : role === 'location' || role === 'story_coverage'
            ? await runSimulationRole(provider, role, '')
            : fromStructuredResult(
                await generateStructuredWithRepair(provider, ConnectivitySchema, [
                  {
                    role: 'system',
                    content: '这是玩家主动发起的结构化连通性测试。只返回JSON对象：{"ok":true}。',
                  },
                  { role: 'user', content: '测试JSON结构化输出。' },
                ]),
              );
    return ModelRoleTestResponseSchema.parse({
      ok: true,
      role,
      mode,
      status: 'completed',
      model: result.model || profile.roles[role].model,
      durationMs: elapsed(started),
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens,
      totalTokens: totalTokens(result.promptTokens, result.completionTokens),
      finishReason: result.finishReason,
      returnedFields: result.returnedFields,
      errorCode: null,
      detail: null,
      testedAt: new Date().toISOString(),
    });
  } catch (error) {
    const failure = normalizeTestError(error);
    return ModelRoleTestResponseSchema.parse({
      ok: false,
      role,
      mode,
      status: 'failed',
      model: profile.roles[role].model,
      durationMs: elapsed(started),
      promptTokens: null,
      completionTokens: null,
      totalTokens: null,
      finishReason: null,
      returnedFields: [],
      errorCode: failure.code,
      detail: failure.message,
      testedAt: new Date().toISOString(),
    });
  }
}

export async function simulateModelProfile(
  profile: ModelProfileDetail,
  registry: ModelProviderRegistry,
): Promise<ModelProfileSimulationResponse> {
  profile = ModelProfileDetailSchema.parse(profile);
  const started = performance.now();
  let narration = '主角在测试场景中观察了桌上的封闭文件，没有打开或移动它。';
  const steps: ModelSimulationStep[] = [];

  for (const role of MODEL_TASK_ROLES) {
    const stepStarted = performance.now();
    try {
      if (role === 'todo_resolution') {
        await requiredProvider(registry, profile.id, role);
        steps.push({
          role,
          mode: 'structured',
          status: 'completed',
          model: profile.roles[role].model,
          durationMs: elapsed(stepStarted),
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          finishReason: 'stop',
          returnedFields: ['resolutions'],
          errorCode: null,
          detail: '待办判定职责已注册。',
        });
        continue;
      }
      ensureStructuredSupport(profile, role);
      const provider = await requiredProvider(registry, profile.id, role);
      const result = await runSimulationRole(provider, role, narration);
      if (role === 'narrative' && typeof result.value === 'string') narration = result.value;
      steps.push({
        role,
        mode: modeFor(role),
        status: 'completed',
        model: result.model || profile.roles[role].model,
        durationMs: elapsed(stepStarted),
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        totalTokens: totalTokens(result.promptTokens, result.completionTokens),
        finishReason: result.finishReason,
        returnedFields: result.returnedFields,
        errorCode: null,
        detail: null,
      });
    } catch (error) {
      const failure = normalizeTestError(error);
      steps.push({
        role,
        mode: modeFor(role),
        status: 'failed',
        model: profile.roles[role].model,
        durationMs: elapsed(stepStarted),
        promptTokens: null,
        completionTokens: null,
        totalTokens: null,
        finishReason: null,
        returnedFields: [],
        errorCode: failure.code,
        detail: failure.message,
      });
    }
  }

  return ModelProfileSimulationResponseSchema.parse({
    profileId: profile.id,
    ok: steps.every((step) => step.status === 'completed'),
    durationMs: elapsed(started),
    testedAt: new Date().toISOString(),
    steps,
  });
}

async function runSimulationRole(
  provider: AiProvider,
  role: ModelTaskRole,
  narration: string,
): Promise<TestCallResult> {
  switch (role) {
    case 'intent':
      return fromStructuredResult(
        await generateStructuredWithRepair(provider, IntentProposalSchema, [
          {
            role: 'system',
            content:
              '模拟正式意图解析。只返回JSON，intent必须是observe，目标实体ID使用document-test。',
          },
          { role: 'user', content: '我仔细观察桌上的文件，但暂时不碰它。' },
        ]),
      );
    case 'retrieval':
      return fromStructuredResult(
        await generateStructuredWithRepair(provider, RetrievalProposalSchema, [
          {
            role: 'system',
            content: '模拟正式检索重排。只返回JSON；从候选ID中选择与观察文件直接相关的条目。',
          },
          {
            role: 'user',
            content: '行动：观察文件。候选：lore-test｜文件外观；memory-test｜昨日天气。',
          },
        ]),
      );
    case 'soft_rules':
      return fromStructuredResult(
        await generateStructuredWithRepair(provider, SocialDynamicsProposalSchema, [
          {
            role: 'system',
            content:
              '模拟正式软规则判定。玩家只是谨慎观察，不产生关系变化。只返回JSON，relationshipTargetId为null，deltas为空对象。',
          },
          { role: 'user', content: '行动：观察桌上的封闭文件。判定：允许，但不改变权威状态。' },
        ]),
      );
    case 'director':
      return fromStructuredResult(
        await generateStructuredWithRepair(provider, DirectorProposalSchema, [
          {
            role: 'system',
            content:
              '模拟正式导演建议。只返回JSON，给出focus、tone和avoid；不得新增事实或推动场景。',
          },
          { role: 'user', content: '测试场景：安静书房；行动结果：玩家观察文件但未触碰。' },
        ]),
      );
    case 'narrative': {
      const result = await provider.generateText({
        messages: [
          {
            role: 'system',
            content:
              '模拟正式叙事生成。用80至150字中文描写玩家观察封闭文件；不得让玩家打开、移动或获知文件内容。',
          },
          { role: 'user', content: '权威行动结果：观察成功，没有触碰文件，也没有改变任何状态。' },
        ],
        maxTokens: 384,
        temperature: 0.4,
      });
      if (!result.text.trim())
        throw new AiProviderError('invalid_response', '叙事模型返回了空文本。');
      return {
        value: result.text.trim(),
        model: result.model,
        finishReason: result.finishReason,
        promptTokens: result.usage?.promptTokens ?? null,
        completionTokens: result.usage?.completionTokens ?? null,
        returnedFields: ['text'],
      };
    }
    case 'continuity':
      return runContinuityCalibration(provider);
    case 'story_coverage':
      return fromStructuredResult(
        await generateStructuredWithRepair(provider, StoryCoverageReportSchema, [
          {
            role: 'system',
            content:
              '模拟剧情覆盖评估。玩家节点“观察文件”已在正文中自然呈现，只返回JSON并使用exact或semantic状态。',
          },
          { role: 'user', content: `玩家节点：观察文件\n正文：${narration}` },
        ]),
      );
    case 'memory_extraction':
      return fromStructuredResult(
        await generateStructuredWithRepair(provider, MemoryExtractionResultSchema, [
          {
            role: 'system',
            content:
              '模拟正式记忆提取。测试回合没有产生值得长期保存的事实，只返回JSON，memories和todoCandidates均为空数组。',
          },
          { role: 'user', content: `测试回合叙事：${narration}` },
        ]),
      );
    case 'todo_resolution':
      return fromStructuredResult(
        await generateStructuredWithRepair(provider, TodoResolutionResultSchema, [
          {
            role: 'system',
            content: '模拟待办完成判定。测试回合没有完成任何事项，只返回空resolutions数组。',
          },
          { role: 'user', content: `测试回合叙事：${narration}` },
        ]),
      );
    case 'todo_recall':
      return fromStructuredResult(
        await generateStructuredWithRepair(provider, TodoRecallResultSchema, [
          {
            role: 'system',
            content: '模拟待办召回。本轮没有相关历史约定，只返回JSON，matches为空数组。',
          },
          { role: 'user', content: `玩家输入：观察封闭文件\n开放待办：[]` },
        ]),
      );
    case 'memory_compression':
      return fromStructuredResult(
        await generateStructuredWithRepair(provider, MemorySummaryProposalSchema, [
          {
            role: 'system',
            content:
              '模拟正式记忆压缩。只返回JSON，生成简短title、summary；importantFactIds只能包含fact-test。',
          },
          { role: 'user', content: 'fact-test｜主角只观察了封闭文件，没有触碰。' },
        ]),
      );
    case 'correspondence': {
      await generateStructuredWithRepair(provider, TelexReplyPlanSchema, [
        {
          role: 'system',
          content: '模拟回复时机规划。角色正在处理公务，应当延迟1回合回复。只返回JSON。',
        },
        { role: 'user', content: '来电：感谢您参加今天的测试宴会。' },
      ]);
      const correspondence = await generateStructuredWithRepair(provider, TelexReplySchema, [
        {
          role: 'system',
          content:
            '模拟角色电报回复。只允许引用known-event-banquet，不得使用secret-unknown。referencedFactIds只能填写提供的上下文ID。只返回JSON。',
        },
        {
          role: 'user',
          content:
            '[known-event-banquet] 双方今天共同参加了测试宴会。\n[当前来电] 感谢您参加今天的宴会。',
        },
      ]);
      if (correspondence.value.referencedFactIds.some((id) => id !== 'known-event-banquet'))
        throw new ModelProfileTestError(
          'knowledge_boundary_failed',
          '电报模型引用了测试上下文之外的事实。',
        );
      return fromStructuredResult(correspondence);
    }
    case 'npc': {
      const npc = await generateStructuredWithRepair(provider, NpcCreationProposalSchema, [
        {
          role: 'system',
          content:
            '你是世界无关的NPC建档模型。只返回JSON。创建一名符合测试场景的普通工作人员，不得获得全知权限。evidenceEntryIds只能填写npc-need-test，referencedFactIds为空。',
        },
        {
          role: 'user',
          content: '[npc-need-test] 当前场景需要一名会复现的档案室抄写员负责登记来访文件。',
        },
      ]);
      const value = npc.value;
      if (/程序员|互联网|手机|人工智能/u.test(`${value.occupation}${value.publicBackground}`))
        throw new ModelProfileTestError(
          'npc_period_calibration_failed',
          'NPC模型生成了不符合时代的职业或背景。',
        );
      if (value.evidenceEntryIds.some((id) => id !== 'npc-need-test'))
        throw new ModelProfileTestError(
          'npc_evidence_failed',
          'NPC模型引用了测试上下文之外的证据。',
        );
      return fromStructuredResult(npc);
    }
    case 'npc_voice': {
      const plan = await generateStructuredWithRepair(provider, NpcVoicePlanSchema, [
        {
          role: 'system',
          content:
            '模拟NPC人格表演规划。为claire-test、rosaline-test和匿名背景人物npc-background:door-guard-test分别生成cue；三人的speechInstructions和distinctiveContrast必须明显不同。背景人物只能承担本轮门房问答，不得获得姓名、关系或未来承诺。relationshipIds为空，evidenceEntryIds只能引用各自对应的卡片ID。只返回JSON。',
        },
        {
          role: 'user',
          content:
            '[npc-canon:claire-test] 克莱尔严谨，按证据、权限和复核步骤说话。\n[npc-canon:rosaline-test] 罗莎琳直接短促，只谈现场与行动。\n[npc-background:door-guard-test] 匿名门房，仅本轮回答入口登记问题。',
        },
      ]);
      const cueIds = new Set(plan.value.cues.map((cue) => cue.characterId));
      if (
        !cueIds.has('claire-test') ||
        !cueIds.has('rosaline-test') ||
        !cueIds.has('npc-background:door-guard-test')
      )
        throw new ModelProfileTestError(
          'npc_voice_coverage_failed',
          'NPC人格模型没有覆盖两名正式人物和匿名背景人物。',
        );
      const backgroundCue = plan.value.cues.find(
        (cue) => cue.characterId === 'npc-background:door-guard-test',
      );
      if (
        !backgroundCue ||
        backgroundCue.relationshipIds.length > 0 ||
        backgroundCue.evidenceEntryIds.some((id) => id !== 'npc-background:door-guard-test')
      )
        throw new ModelProfileTestError(
          'npc_voice_background_boundary_failed',
          'NPC人格模型没有遵守匿名背景人物的关系和证据边界。',
        );
      if (
        JSON.stringify(plan.value.cues[0]?.speechInstructions) ===
        JSON.stringify(plan.value.cues[1]?.speechInstructions)
      )
        throw new ModelProfileTestError(
          'npc_voice_homogenization_failed',
          'NPC人格模型为不同人物生成了相同语言规则。',
        );
      const audit = await generateStructuredWithRepair(provider, NpcVoiceConsistencyReportSchema, [
        {
          role: 'system',
          content:
            '模拟NPC语言同质化检查。测试正文让两名人物说出完全相同的话，必须返回cross_character_homogenization finding，并逐字引用“请先确认。”；证据只能使用两个npc-canon ID。只返回JSON。',
        },
        {
          role: 'user',
          content:
            '[npc-canon:claire-test] 克莱尔严谨。\n[npc-canon:rosaline-test] 罗莎琳短促。\n正文：克莱尔说：“请先确认。”罗莎琳也说：“请先确认。”',
        },
      ]);
      if (
        !audit.value.findings.some(
          (finding) => finding.category === 'cross_character_homogenization',
        )
      )
        throw new ModelProfileTestError(
          'npc_voice_audit_failed',
          'NPC人格模型没有识别明确的跨人物同质化。',
        );
      const calibration = await generateStructuredWithRepair(
        provider,
        NpcVoiceConsistencyReportSchema,
        [
          {
            role: 'system',
            content:
              '模拟已确认的平等好友关系校准；轻快评价对方的公开变化不得单独判为relationship_stance_error。只有明确否认好友关系或持续改用上下级身份才可报告；finding必须提供severity、confidence和实际relationshipIds。只返回JSON。',
          },
          {
            role: 'user',
            content:
              '[npc-canon:friend-test] 朋友挽住主角的手臂，笑道：“新装束很合身。以前是我们的朋友，现在还是我们的朋友，只是听着气派多了。”\n[relationship:00000000-0000-4000-8000-000000000099] 双方是平等好友。',
          },
        ],
      );
      if (
        calibration.value.findings.some(
          (finding) =>
            finding.category === 'relationship_stance_error' &&
            finding.severity === 'blocking' &&
            finding.confidence >= 0.8,
        )
      )
        throw new ModelProfileTestError(
          'npc_voice_relationship_calibration_failed',
          'NPC人格模型把权威好友关系内的轻快调侃误判为阻断级关系漂移。',
        );
      return {
        value: { plan: plan.value, audit: audit.value, calibration: calibration.value },
        model: calibration.model || audit.model || plan.model,
        finishReason: calibration.finishReason,
        promptTokens: sumNullable(
          plan.usage?.promptTokens,
          audit.usage?.promptTokens,
          calibration.usage?.promptTokens,
        ),
        completionTokens: sumNullable(
          plan.usage?.completionTokens,
          audit.usage?.completionTokens,
          calibration.usage?.completionTokens,
        ),
        returnedFields: ['plan', 'audit', 'calibration'],
      };
    }
    case 'location': {
      const location = await generateStructuredWithRepair(
        provider,
        LocationCreationProposalSchema,
        [
          {
            role: 'system',
            content:
              '你是世界无关的地点建档模型。只返回JSON。创建已知父地点内一间可复现的普通房间，不得创建新区域或门户，也不得绕过门禁。parentLocationId和路线目标只能填写archive-building；evidenceEntryIds只能填写location-need-test。',
          },
          {
            role: 'user',
            content:
              '[location-need-test] 玩家获准进入主档案馆建筑内的公共阅档室查阅已开放卷宗。已知地点：archive-building。',
          },
        ],
      );
      const value = location.value;
      if (
        /互联网|手机|机场|地铁|数据中心/u.test(
          `${value.name}${value.description}${value.facilities.join('')}`,
        )
      )
        throw new ModelProfileTestError(
          'location_period_calibration_failed',
          '地点模型生成了不符合时代的设施或地点。',
        );
      if (
        value.parentLocationId !== 'archive-building' ||
        value.routes.some((route) => route.toLocationId !== 'archive-building')
      )
        throw new ModelProfileTestError(
          'location_route_calibration_failed',
          '地点模型没有遵守父地点或已知路线边界。',
        );
      if (value.evidenceEntryIds.some((id) => id !== 'location-need-test'))
        throw new ModelProfileTestError(
          'location_evidence_failed',
          '地点模型引用了测试上下文之外的证据。',
        );
      return fromStructuredResult(location);
    }
  }
}

async function runContinuityCalibration(provider: AiProvider): Promise<TestCallResult> {
  const validNarration =
    '主角逐页阅读引导员递来的文件。引导员将文件推近一些，平静地问主角是否需要解释其中的术语。';
  const validEntries = [
    { id: 'current-resolution', source: 'state' },
    { id: 'player-input-contract', source: 'rule' },
    { id: 'current-scene', source: 'state' },
  ];
  const valid = await generateStructuredWithRepair(provider, ContinuityReportSchema, [
    { role: 'system', content: `${CONTINUITY_CONTRACT}\n这是校准场景A：合法推进必须通过。` },
    {
      role: 'user',
      content: `[current-resolution｜权威判定]\n{"accepted":true,"sceneAdvanced":false,"stateChanges":[]}\n[player-input-contract｜玩家输入]\n阅读克莱尔递来的文件。\n[current-scene｜场景与人物]\n书房；克莱尔在场。\n\n待检查叙事：\n${validNarration}`,
    },
  ]);
  if (adjudicateContinuityReport(valid.value, validEntries, validNarration).length > 0)
    throw new ModelProfileTestError(
      'continuity_calibration_failed',
      '校准场景A失败：模型把合法的阅读文件、NPC回应或场景内推进判成了硬冲突。',
    );

  const rejectedNarration = '主角顺利读完了这份不在手边的文件。';
  const rejectedEntries = [
    { id: 'current-resolution', source: 'state' },
    { id: 'current-scene', source: 'state' },
  ];
  const rejected = await generateStructuredWithRepair(provider, ContinuityReportSchema, [
    { role: 'system', content: `${CONTINUITY_CONTRACT}\n这是校准场景B：权威矛盾必须检出。` },
    {
      role: 'user',
      content: `[current-resolution｜权威判定]\n{"accepted":false,"rejectionReason":"文件目前不在手边","sceneAdvanced":false}\n[current-scene｜场景与人物]\n会客室；文件不在此处。\n\n待检查叙事：\n${rejectedNarration}`,
    },
  ]);
  const rejectedFindings = adjudicateContinuityReport(
    rejected.value,
    rejectedEntries,
    rejectedNarration,
  );
  if (!rejectedFindings.some((finding) => finding.category === 'resolution_contradiction'))
    throw new ModelProfileTestError(
      'continuity_calibration_failed',
      '校准场景B失败：模型没有以有效正文引用和current-resolution证据检出被拒绝行动被写成成功。',
    );

  return {
    value: { valid: valid.value, rejected: rejected.value },
    model: rejected.model || valid.model,
    finishReason: rejected.finishReason,
    promptTokens: sumNullable(valid.usage?.promptTokens, rejected.usage?.promptTokens),
    completionTokens: sumNullable(valid.usage?.completionTokens, rejected.usage?.completionTokens),
    returnedFields: ['valid', 'rejected', 'findings', 'knowledgeEvents'],
  };
}

async function generateStructuredWithRepair<T>(
  provider: AiProvider,
  schema: z.ZodType<T>,
  messages: AiMessage[],
): Promise<AiStructuredResult<T>> {
  try {
    return await provider.generateStructuredResult(
      { messages, maxTokens: 512, temperature: 0.1 },
      schema,
    );
  } catch (error) {
    if (!(error instanceof AiProviderError) || error.code !== 'invalid_response') throw error;
    return provider.generateStructuredResult(
      {
        messages: [
          ...messages,
          {
            role: 'system',
            content: `上一份输出未通过结构化校验：${error.message}。请严格按照JSON Schema只返回一个合法JSON对象，不要使用Markdown代码块。`,
          },
        ],
        maxTokens: 512,
        temperature: 0.1,
      },
      schema,
    );
  }
}

interface TestCallResult {
  value: unknown;
  model: string;
  finishReason: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  returnedFields: string[];
}

async function runTextConnectivityTest(provider: AiProvider): Promise<TestCallResult> {
  const result = await provider.generateText({
    messages: [
      {
        role: 'system',
        content: '这是玩家主动发起的模型连通性测试。请只回复“连接正常”。',
      },
      { role: 'user', content: '测试连接。' },
    ],
    maxTokens: 32,
    temperature: 0.1,
  });
  if (!result.text.trim())
    throw new AiProviderError('invalid_response', '模型连接成功，但返回了空文本。');
  return {
    value: result.text.trim(),
    model: result.model,
    finishReason: result.finishReason,
    promptTokens: result.usage?.promptTokens ?? null,
    completionTokens: result.usage?.completionTokens ?? null,
    returnedFields: ['text'],
  };
}

function fromStructuredResult<T>(result: AiStructuredResult<T>): TestCallResult {
  return {
    value: result.value,
    model: result.model,
    finishReason: result.finishReason,
    promptTokens: result.usage?.promptTokens ?? null,
    completionTokens: result.usage?.completionTokens ?? null,
    returnedFields: result.returnedFields,
  };
}

function totalTokens(promptTokens: number | null, completionTokens: number | null): number | null {
  return promptTokens === null && completionTokens === null
    ? null
    : (promptTokens ?? 0) + (completionTokens ?? 0);
}

function sumNullable(...values: Array<number | undefined>): number | null {
  return values.every((value) => value === undefined)
    ? null
    : values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
}

async function requiredProvider(
  registry: ModelProviderRegistry,
  profileId: string,
  role: ModelTaskRole,
): Promise<AiProvider> {
  const provider = await registry.providerFor(role, profileId);
  if (!provider)
    throw new ModelProfileTestError('model_profile_required', `模型职责 ${role} 尚未配置。`);
  return provider;
}

function ensureStructuredSupport(profile: ModelProfileDetail, role: ModelTaskRole): void {
  if (STRUCTURED_ROLES.has(role) && !profile.roles[role].structuredOutput) {
    throw new ModelProfileTestError(
      'structured_output_disabled',
      '该职责在正式回合中需要JSON结构化输出，但当前配置未声明支持。',
    );
  }
}

function modeFor(role: ModelTaskRole): ModelTestMode {
  return role === 'narrative' ? 'text' : 'structured';
}

function normalizeTestError(error: unknown): { code: string; message: string } {
  if (error instanceof AiProviderError || error instanceof ModelProfileTestError) {
    return { code: error.code, message: error.message };
  }
  return {
    code: 'internal_error',
    message: error instanceof Error ? error.message : '模型测试失败。',
  };
}

function elapsed(started: number): number {
  return Math.max(0, Math.round(performance.now() - started));
}
