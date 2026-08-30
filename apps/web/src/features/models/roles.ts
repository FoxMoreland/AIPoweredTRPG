import {
  MODEL_TASK_ROLES,
  type ModelProviderProtocol,
  type ModelRolePublicConfig,
  type ModelTaskRole,
} from '@aipowered-trpg/domain';

/** 页面内可编辑的职责配置：服务端公开字段 + 本地输入中的 API Key。 */
export interface EditableRole extends Omit<
  ModelRolePublicConfig,
  'apiKeyConfigured' | 'apiKeyHint'
> {
  apiKey: string;
  apiKeyConfigured: boolean;
  apiKeyHint: string | null;
  fallback: EditableFallbackRole | null;
}

export interface EditableFallbackRole {
  provider: ModelProviderProtocol;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  temperature: number;
  maxOutputTokens: number;
  contextWindow: number;
  structuredOutput: boolean;
  structuredOutputMode: 'auto' | 'native' | 'prompt';
  apiKey: string;
  apiKeyConfigured: boolean;
  apiKeyHint: string | null;
}

export interface RoleMeta {
  title: string;
  description: string;
}

export const roleLabels: Record<ModelTaskRole, RoleMeta> = {
  intent: { title: '意图解析', description: '识别玩家行动、实体和歧义。' },
  retrieval: { title: '检索重排', description: '筛选与当前场景相关的记忆和资料。' },
  soft_rules: { title: '软规则判定', description: '处理难以完全形式化的社会与叙事判断。' },
  director: { title: '剧情导演', description: '规划场景目标、节奏和伏笔接应。' },
  narrative: { title: '叙事生成', description: '根据已确认结果生成玩家可见正文。' },
  continuity: { title: '连续性检查', description: '检查事实冲突、知识越界和设定漂移。' },
  story_coverage: { title: '剧情覆盖评估', description: '判断玩家剧情节点是否被正文自然呈现。' },
  memory_extraction: { title: '记忆提取', description: '从新回合中提出记忆和待完成事项。' },
  memory_compression: { title: '记忆压缩', description: '把已确认历史压缩为可追溯摘要。' },
  correspondence: { title: '角色电报', description: '规划并生成角色专线电报回复。' },
  npc: { title: 'NPC模拟与关系网络', description: '创建合规人物、维护人物关系并规划NPC自主事件。' },
  npc_voice: {
    title: 'NPC人格与语言连续性',
    description: '逐人物规划表演口吻，并检查人格漂移与多人物同质化。',
  },
  location: {
    title: '地点解析与空间状态',
    description: '解析地点、建立动态地点并检查权威移动与空间一致性。',
  },
  todo_resolution: { title: '待办完成判定', description: '依据当前回合证据判断日常待办是否完成。' },
  todo_recall: { title: '待办召回', description: '在行动开始前识别与本轮输入相关的既有待办。' },
};

export const providerLabels: Record<ModelProviderProtocol, string> = {
  'openai-compatible': 'OpenAI兼容（Chat Completions）',
  'anthropic-compatible': 'Claude兼容（Anthropic Messages）',
};

export const ANTHROPIC_DEFAULT_BASE_URL = 'https://api.anthropic.com/v1';

/** 固定低随机性的判定职责。 */
export const LOW_TEMPERATURE_ROLES: readonly ModelTaskRole[] = [
  'intent',
  'continuity',
  'story_coverage',
  'todo_recall',
];

export const SONNET5_HINT =
  'Claude Sonnet 5 不接受自定义温度。适配器会自动省略采样参数并关闭默认的自适应思考，确保现有输出预算全部用于叙事或结构化结果。';

export const LOW_TEMPERATURE_HINT =
  '该判定职责在正式回合和校准测试中固定使用低随机性（temperature 0.1）；方案中的温度字段仅为配置兼容保留。';

export type RoleFlags = Record<ModelTaskRole, boolean>;

export function allRoleFlags(value: boolean): RoleFlags {
  return Object.fromEntries(MODEL_TASK_ROLES.map((role) => [role, value])) as RoleFlags;
}

export function blankRoleFlags(): RoleFlags {
  return allRoleFlags(false);
}

/** 单个职责的连接测试状态。 */
export type RoleTestState = 'idle' | 'testing' | 'passed' | 'failed';
export type RoleTestStates = Record<ModelTaskRole, RoleTestState>;

export function blankRoleTests(): RoleTestStates {
  return Object.fromEntries(MODEL_TASK_ROLES.map((role) => [role, 'idle'])) as RoleTestStates;
}

export function blankRoles(): Record<ModelTaskRole, EditableRole> {
  return Object.fromEntries(
    MODEL_TASK_ROLES.map((role) => [
      role,
      {
        provider: 'openai-compatible' as const,
        baseUrl: '',
        apiKey: '',
        model: '',
        timeoutMs: 60000,
        temperature:
          role === 'narrative'
            ? 0.8
            : role === 'story_coverage'
              ? 0.1
              : role === 'correspondence'
                ? 0.6
                : role === 'npc'
                  ? 0.4
                  : role === 'npc_voice'
                    ? 0.3
                    : 0.2,
        maxOutputTokens:
          role === 'narrative'
            ? 8192
            : role === 'npc'
              ? 8192
              : role === 'correspondence'
                ? 2048
                : 4096,
        contextWindow: 128000,
        structuredOutput: role !== 'narrative',
        structuredOutputMode: 'auto',
        apiKeyConfigured: false,
        apiKeyHint: null,
        fallback: null,
      },
    ]),
  ) as Record<ModelTaskRole, EditableRole>;
}

/** 提交给服务端的职责配置；API Key 仅在填写时携带。 */
export interface ModelRoleConfigRequest {
  provider: ModelProviderProtocol;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  temperature: number;
  maxOutputTokens: number;
  contextWindow: number;
  structuredOutput: boolean;
  structuredOutputMode: 'auto' | 'native' | 'prompt';
  apiKey?: string;
  fallback?:
    | (Omit<EditableFallbackRole, 'apiKeyConfigured' | 'apiKeyHint' | 'apiKey'> & {
        apiKey?: string;
      })
    | null;
}

export function toRequestRole(config: EditableRole): ModelRoleConfigRequest {
  return {
    provider: config.provider,
    baseUrl: config.baseUrl,
    model: config.model,
    timeoutMs: config.timeoutMs,
    temperature: config.temperature,
    maxOutputTokens: config.maxOutputTokens,
    contextWindow: config.contextWindow,
    structuredOutput: config.structuredOutput,
    structuredOutputMode: config.structuredOutputMode ?? 'auto',
    ...(config.apiKey.trim() ? { apiKey: config.apiKey.trim() } : {}),
    ...(config.fallback
      ? {
          fallback: {
            provider: config.fallback.provider,
            baseUrl: config.fallback.baseUrl,
            model: config.fallback.model,
            timeoutMs: config.fallback.timeoutMs,
            temperature: config.fallback.temperature,
            maxOutputTokens: config.fallback.maxOutputTokens,
            contextWindow: config.fallback.contextWindow,
            structuredOutput: config.fallback.structuredOutput,
            structuredOutputMode: config.fallback.structuredOutputMode ?? 'auto',
            ...(config.fallback.apiKey.trim() ? { apiKey: config.fallback.apiKey.trim() } : {}),
          },
        }
      : config.fallback === null
        ? { fallback: null }
        : {}),
  };
}

export function isClaudeSonnet5Config(config: EditableRole): boolean {
  return (
    config.provider === 'anthropic-compatible' &&
    /(?:^|[./:])claude-sonnet-5(?:$|[-:@])/iu.test(config.model.trim())
  );
}

export function formatTokens(value: number | null): string {
  return value === null ? '端点未返回' : `${value} Token`;
}

export function formatTestTime(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(new Date(value));
}
