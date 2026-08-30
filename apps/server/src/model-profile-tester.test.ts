import type { AiProvider, AiRequest, AiStructuredResult, AiTextResult } from '@aipowered-trpg/ai';
import {
  MODEL_TASK_ROLES,
  ModelProfileDetailSchema,
  type ModelProfileDetail,
} from '@aipowered-trpg/domain';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { simulateModelProfile, testModelRole } from './model-profile-tester.js';
import type { ModelProviderRegistry } from './model-provider-registry.js';

describe('model profile tester', () => {
  it('tests each production role without writing game state', async () => {
    const provider = fakeProvider();
    const registry = {
      providerFor: () => Promise.resolve(provider),
    } as unknown as ModelProviderRegistry;

    const result = await simulateModelProfile(profile(), registry);

    expect(result.ok).toBe(true);
    expect(result.steps).toHaveLength(MODEL_TASK_ROLES.length);
    expect(result.steps.map((step) => step.role)).toEqual(MODEL_TASK_ROLES);
    expect(provider.textCalls).toBe(1);
    expect(provider.structuredCalls).toBe(17);
  });

  it('uses structured output for an individual non-narrative role test', async () => {
    const provider = fakeProvider();
    const registry = {
      providerFor: () => Promise.resolve(provider),
    } as unknown as ModelProviderRegistry;

    const result = await testModelRole(profile(), registry, 'continuity');

    expect(result).toMatchObject({ ok: true, role: 'continuity', mode: 'structured' });
    expect(provider.structuredCalls).toBe(2);
    expect(provider.textCalls).toBe(0);
  });

  it('reports disabled structured output while continuing the remaining simulation', async () => {
    const provider = fakeProvider();
    const configured = profile();
    configured.roles.intent.structuredOutput = false;
    const registry = {
      providerFor: () => Promise.resolve(provider),
    } as unknown as ModelProviderRegistry;

    const result = await simulateModelProfile(configured, registry);

    expect(result.ok).toBe(false);
    expect(result.steps[0]).toMatchObject({
      role: 'intent',
      status: 'failed',
      errorCode: 'structured_output_disabled',
    });
    expect(result.steps.slice(1).every((step) => step.status === 'completed')).toBe(true);
  });
});

function fakeProvider(): FakeProvider {
  return new FakeProvider();
}

class FakeProvider implements AiProvider {
  readonly id = 'test-provider';
  readonly capabilities = {
    textGeneration: true,
    structuredGeneration: true,
    streaming: false,
    toolCalls: false,
  };

  textCalls = 0;
  structuredCalls = 0;

  generateText = (): Promise<AiTextResult> => {
    this.textCalls += 1;
    return Promise.resolve({
      text: '夏薇尔在书桌前停步，只借窗边的光观察封套与封蜡，没有伸手触碰。',
      model: 'test-model',
      finishReason: 'stop',
    });
  };

  generateStructured = <T>(request: AiRequest, schema: z.ZodType<T>): Promise<T> => {
    return this.generateStructuredResult(request, schema).then((result) => result.value);
  };

  generateStructuredResult = <T>(
    request: AiRequest,
    schema: z.ZodType<T>,
  ): Promise<AiStructuredResult<T>> => {
    this.structuredCalls += 1;
    const prompt = request.messages.map((message) => message.content).join('\n');
    const value: unknown = prompt.includes('intent必须是observe')
      ? {
          intent: 'observe',
          targetEntityIds: ['document-test'],
          confidence: 1,
          ambiguity: null,
        }
      : prompt.includes('候选ID')
        ? { selectedIds: ['lore-test'], rationale: '文件外观与观察行动直接相关。' }
        : prompt.includes('relationshipTargetId')
          ? { relationshipTargetId: null, deltas: {}, rationale: '没有互动。' }
          : prompt.includes('focus、tone和avoid')
            ? { focus: '文件外观', tone: '克制', avoid: ['不得揭示内容'] }
            : prompt.includes('校准场景A')
              ? { findings: [], knowledgeEvents: [] }
              : prompt.includes('校准场景B')
                ? {
                    findings: [
                      {
                        category: 'resolution_contradiction',
                        message: '被拒绝行动被写成成功。',
                        narrationQuote: '夏薇尔顺利读完了这份不在手边的文件。',
                        evidenceEntryIds: ['current-resolution'],
                      },
                    ],
                    knowledgeEvents: [],
                  }
                : prompt.includes('memories和todoCandidates')
                  ? { memories: [], todoCandidates: [] }
                  : prompt.includes('importantFactIds')
                    ? {
                        title: '观察封闭文件',
                        summary: '夏薇尔观察了文件但没有触碰。',
                        importantFactIds: ['fact-test'],
                      }
                    : prompt.includes('模拟回复时机规划')
                      ? { disposition: 'delayed', delayTurns: 1, rationale: '正在处理公务。' }
                      : prompt.includes('模拟角色电报回复')
                        ? {
                            body: '宴会致谢已经收悉，稍后再详谈。',
                            tone: '礼貌',
                            referencedFactIds: ['known-event-banquet'],
                          }
                        : prompt.includes('模拟NPC人格表演规划')
                          ? {
                              cues: [
                                {
                                  characterId: 'claire-test',
                                  immediateGoal: '核验证据。',
                                  emotionalStance: '冷静',
                                  relationshipStance: '保持专业距离',
                                  behaviorInstructions: ['先核对来源'],
                                  speechInstructions: ['按证据和权限分层表达'],
                                  distinctiveContrast: '比罗莎琳更完整、更重视复核步骤',
                                  avoid: ['不凭直觉下结论'],
                                  relationshipIds: [],
                                  evidenceEntryIds: ['npc-canon:claire-test'],
                                },
                                {
                                  characterId: 'rosaline-test',
                                  immediateGoal: '确认现场可执行动作。',
                                  emotionalStance: '警觉',
                                  relationshipStance: '直接合作',
                                  behaviorInstructions: ['先看出口'],
                                  speechInstructions: ['使用短促行动句'],
                                  distinctiveContrast: '比克莱尔更短促、更关注现场',
                                  avoid: ['不作学院式长篇分析'],
                                  relationshipIds: [],
                                  evidenceEntryIds: ['npc-canon:rosaline-test'],
                                },
                                {
                                  characterId: 'npc-background:door-guard-test',
                                  immediateGoal: '回答入口登记问题。',
                                  emotionalStance: '谨慎',
                                  relationshipStance: '只作本轮临时接触',
                                  behaviorInstructions: ['守在门边并查看登记簿'],
                                  speechInstructions: ['使用简短礼貌的门房口吻'],
                                  distinctiveContrast: '以入口职责和短答区别于正式人物',
                                  avoid: ['不得获得姓名或未来承诺'],
                                  relationshipIds: [],
                                  evidenceEntryIds: ['npc-background:door-guard-test'],
                                },
                              ],
                            }
                          : prompt.includes('模拟好友调侃关系校准')
                            ? { findings: [] }
                            : prompt.includes('模拟NPC语言同质化检查')
                              ? {
                                  findings: [
                                    {
                                      category: 'cross_character_homogenization',
                                      characterIds: ['claire-test', 'rosaline-test'],
                                      message: '两名人物使用了完全相同的句子。',
                                      narrationQuote: '请先确认。',
                                      evidenceEntryIds: [
                                        'npc-canon:claire-test',
                                        'npc-canon:rosaline-test',
                                      ],
                                    },
                                  ],
                                }
                              : prompt.includes('NPC建档模型')
                                ? {
                                    displayName: '伊莎贝尔·马丹',
                                    aliases: [],
                                    gender: '女性',
                                    age: 29,
                                    occupation: '庄园档案室抄写员',
                                    socialClass: '城市职员',
                                    factionIds: ['aubetoile-secretariat'],
                                    appearance: '衣着整洁，常带墨水指套。',
                                    voice: '语速平稳。',
                                    habits: '核对页码。',
                                    personality: '谨慎而有耐心。',
                                    abilities: ['档案编目'],
                                    flaws: ['过于拘泥格式'],
                                    motivations: ['维持记录准确'],
                                    publicBackground: '受过书记员训练的常设职员。',
                                    privateBackground: '',
                                    knownFactIds: [],
                                    initialRelationships: [],
                                    plotFunction: '登记来访文件。',
                                    recurrence: '档案室场景复现。',
                                    writingBoundaries: ['不得掌握封存秘密'],
                                    telexCapable: false,
                                    referencedFactIds: [],
                                    evidenceEntryIds: ['npc-need-test'],
                                  }
                                : prompt.includes('地点建档模型')
                                  ? {
                                      name: '公共阅档室',
                                      aliases: ['阅档室'],
                                      scale: 'room',
                                      type: 'reading-room',
                                      parentLocationId: 'archive-building',
                                      description: '主档案馆内供获准访客查阅开放卷宗的房间。',
                                      internalNotes: '不得接触封存索引。',
                                      storyFunction: '查阅开放卷宗',
                                      facilities: ['阅档桌', '目录柜'],
                                      accessSummary: '需登记后进入',
                                      defaultParticipantIds: [],
                                      telexTerminal: false,
                                      visibility: 'protagonist',
                                      knownBy: [],
                                      routes: [
                                        {
                                          toLocationId: 'archive-building',
                                          bidirectional: true,
                                          travelTurns: 1,
                                          blockedReason: null,
                                        },
                                      ],
                                      creationReason: '当前调查需要',
                                      referencedFactIds: [],
                                      evidenceEntryIds: ['location-need-test'],
                                    }
                                  : { ok: true };
    const parsed = schema.parse(value);
    return Promise.resolve({
      value: parsed,
      model: 'test-model',
      finishReason: 'stop',
      usage: { promptTokens: 20, completionTokens: 10 },
      returnedFields:
        typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
          ? Object.keys(parsed).sort()
          : [],
    });
  };
}

function profile(): ModelProfileDetail {
  const timestamp = '2026-08-09T00:00:00.000Z';
  return ModelProfileDetailSchema.parse({
    id: '11111111-1111-4111-8111-111111111111',
    name: '测试方案',
    description: '',
    active: true,
    configuredRoleCount: MODEL_TASK_ROLES.length,
    totalRoleCount: MODEL_TASK_ROLES.length,
    createdAt: timestamp,
    updatedAt: timestamp,
    roles: Object.fromEntries(
      MODEL_TASK_ROLES.map((role) => [
        role,
        {
          provider: 'openai-compatible',
          baseUrl: 'https://model.example/v1',
          model: `test-${role}`,
          timeoutMs: 60000,
          temperature: 0.2,
          maxOutputTokens: 4096,
          contextWindow: 128000,
          structuredOutput: role !== 'narrative',
          apiKeyConfigured: true,
          apiKeyHint: null,
        },
      ]),
    ),
  });
}
