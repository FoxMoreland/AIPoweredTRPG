import {
  OpenThreadProposalSchema,
  ThreadResolutionProposalSchema,
  type GameState,
  type MemoryRecord,
  type MemoryVisibility,
  type OpenThread,
  type OpenThreadProposal,
  type ThreadActivationRule,
  type ThreadCompletionRule,
  type ThreadResolutionProposal,
} from '@aipowered-trpg/domain';

export interface RecallContext {
  playerText: string;
  entityIds: string[];
  locationId: string | null;
  activePlotIds: string[];
  state: GameState;
}

export type ActivationResult =
  | { kind: 'triggered'; score: number; reasons: string[] }
  | { kind: 'semantic-review'; score: number; reasons: string[] }
  | { kind: 'inactive'; score: 0; reasons: [] };

export function canViewMemory(
  visibility: MemoryVisibility,
  knownBy: readonly string[],
  protagonistId: string,
  view: 'player' | 'author',
): boolean {
  if (view === 'author') return true;
  return (
    visibility === 'public' ||
    visibility === 'protagonist' ||
    (visibility === 'restricted' && knownBy.includes(protagonistId))
  );
}

export function isMemoryRecallable(
  memory: MemoryRecord,
  protagonistId: string,
  view: 'player' | 'author' = 'player',
): boolean {
  return (
    memory.truthStatus !== 'superseded' &&
    canViewMemory(memory.visibility, memory.knownBy, protagonistId, view)
  );
}

export function evaluateThreadActivation(
  thread: OpenThread,
  context: RecallContext,
): ActivationResult {
  if (thread.status !== 'open') return { kind: 'inactive', score: 0, reasons: [] };

  const reasons: string[] = [];
  let score = thread.importance * 2;
  let semanticOnly = false;

  for (const rule of thread.activationRules) {
    const outcome = evaluateActivationRule(rule, context);
    if (outcome === 'matched') {
      reasons.push(describeActivation(rule));
      score += rule.type === 'entity' || rule.type === 'location' ? 5 : 3;
    } else if (outcome === 'semantic') {
      semanticOnly = true;
    }
  }

  const mentionedEntities = thread.entityIds.filter((id) => context.entityIds.includes(id));
  if (mentionedEntities.length > 0) {
    reasons.push(`涉及实体：${mentionedEntities.join('、')}`);
    score += 5 + mentionedEntities.length;
  }
  const normalizedText = context.playerText.toLocaleLowerCase('zh-CN');
  const matchingTags = thread.tags.filter((tag) =>
    normalizedText.includes(tag.toLocaleLowerCase('zh-CN')),
  );
  if (matchingTags.length > 0) {
    reasons.push(`命中标签：${matchingTags.join('、')}`);
    score += 2 + matchingTags.length;
  }
  if (context.locationId && thread.locationIds.includes(context.locationId)) {
    reasons.push(`当前地点：${context.locationId}`);
    score += 5;
  }
  const matchingPlots = thread.plotIds.filter((id) => context.activePlotIds.includes(id));
  if (matchingPlots.length > 0) {
    reasons.push(`剧情线程：${matchingPlots.join('、')}`);
    score += 4;
  }

  if (reasons.length > 0) return { kind: 'triggered', score, reasons };
  if (semanticOnly) return { kind: 'semantic-review', score, reasons: ['需要语义相关性复核'] };
  return { kind: 'inactive', score: 0, reasons: [] };
}

export function evaluateCompletionRules(
  rules: readonly ThreadCompletionRule[],
  state: GameState,
): { deterministic: boolean; requiresReview: boolean } {
  let deterministic = rules.length > 0;
  let requiresReview = false;
  for (const rule of rules) {
    if (rule.type === 'model' || rule.type === 'evidence') {
      requiresReview = true;
      deterministic = false;
      continue;
    }
    if (rule.type === 'turn' && state.worldTime.turn < rule.atOrAfter) deterministic = false;
    if (rule.type === 'flag' && state.flags[rule.flag] !== rule.equals) deterministic = false;
    if (rule.type === 'quest' && state.quests[rule.questId]?.status !== rule.status)
      deterministic = false;
  }
  return { deterministic, requiresReview };
}

export function parseOpenThreadProposal(input: unknown): OpenThreadProposal {
  return OpenThreadProposalSchema.parse(input);
}

export function parseThreadResolutionProposal(input: unknown): ThreadResolutionProposal {
  return ThreadResolutionProposalSchema.parse(input);
}

export function mergeThreadProposals(
  existing: OpenThreadProposal,
  incoming: OpenThreadProposal,
): OpenThreadProposal {
  if (existing.dedupeKey !== incoming.dedupeKey) {
    throw new Error('只能合并去重键相同的待完成事项提案。');
  }
  return OpenThreadProposalSchema.parse({
    ...existing,
    summary: incoming.confidence >= existing.confidence ? incoming.summary : existing.summary,
    importance: Math.max(existing.importance, incoming.importance),
    entityIds: unique([...existing.entityIds, ...incoming.entityIds]),
    locationIds: unique([...existing.locationIds, ...incoming.locationIds]),
    plotIds: unique([...existing.plotIds, ...incoming.plotIds]),
    tags: unique([...existing.tags, ...incoming.tags]),
    knownBy: unique([...existing.knownBy, ...incoming.knownBy]),
    activationRules: uniqueObjects([...existing.activationRules, ...incoming.activationRules]),
    completionRules: uniqueObjects([...existing.completionRules, ...incoming.completionRules]),
    confidence: Math.max(existing.confidence, incoming.confidence),
  });
}

function evaluateActivationRule(
  rule: ThreadActivationRule,
  context: RecallContext,
): 'matched' | 'unmatched' | 'semantic' {
  switch (rule.type) {
    case 'entity':
      return rule.entityIds.some((id) => context.entityIds.includes(id)) ? 'matched' : 'unmatched';
    case 'keyword': {
      const text = context.playerText.toLocaleLowerCase('zh-CN');
      return rule.keywords.some((keyword) => text.includes(keyword.toLocaleLowerCase('zh-CN')))
        ? 'matched'
        : 'unmatched';
    }
    case 'location':
      return context.locationId && rule.locationIds.includes(context.locationId)
        ? 'matched'
        : 'unmatched';
    case 'worldTime':
      return context.state.worldTime.display.localeCompare(rule.atOrAfter) >= 0
        ? 'matched'
        : 'unmatched';
    case 'turn':
      return context.state.worldTime.turn >= rule.atOrAfter ? 'matched' : 'unmatched';
    case 'flag':
      return context.state.flags[rule.flag] === rule.equals ? 'matched' : 'unmatched';
    case 'quest':
      return context.state.quests[rule.questId]?.status === rule.status ? 'matched' : 'unmatched';
    case 'plot':
      return context.activePlotIds.includes(rule.plotId) ? 'matched' : 'unmatched';
    case 'semantic':
      return 'semantic';
  }
}

function describeActivation(rule: ThreadActivationRule): string {
  switch (rule.type) {
    case 'entity':
      return `提及实体：${rule.entityIds.join('、')}`;
    case 'keyword':
      return `命中关键词：${rule.keywords.join('、')}`;
    case 'location':
      return `到达地点：${rule.locationIds.join('、')}`;
    case 'worldTime':
      return `世界时间到达 ${rule.atOrAfter}`;
    case 'turn':
      return `回合数到达 ${rule.atOrAfter}`;
    case 'flag':
      return `状态标记 ${rule.flag} 已满足`;
    case 'quest':
      return `任务 ${rule.questId} 状态为 ${rule.status}`;
    case 'plot':
      return `剧情线程 ${rule.plotId} 已激活`;
    case 'semantic':
      return '语义相关';
  }
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function uniqueObjects<T>(values: readonly T[]): T[] {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = JSON.stringify(value);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
