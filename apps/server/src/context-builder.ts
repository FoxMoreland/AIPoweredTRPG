import {
  ContextManifestSchema,
  type ActionResolution,
  type CampaignManifest,
  type ContextManifest,
  type GameStateV4,
  type PlayerInputMode,
  type StoryNarrationContract,
} from '@aipowered-trpg/domain';
import {
  getLoreForContext,
  getOpenThreadsForRecall,
  listMemories,
  listTurns,
  listRelevantTelexMessages,
  type AppDatabase,
} from '@aipowered-trpg/database';
import { evaluateThreadActivation } from '@aipowered-trpg/memory';

export function buildNarrativeContext(
  database: AppDatabase,
  input: {
    state: GameStateV4;
    campaign: CampaignManifest;
    playerText: string;
    inputMode: PlayerInputMode;
    freedom: number;
    detail: number;
    resolution: ActionResolution;
    storyNarrationContract?: StoryNarrationContract | null;
    recalledThreadIds?: string[];
    budgetTokens: number;
    excludeTurnId?: string;
  },
): ContextManifest {
  const location = input.campaign.locations.find(
    (candidate) => candidate.id === input.state.locationId,
  );
  if (!location) throw new Error('当前位置不存在。');
  const focusedNode = input.state.focusedStoryNodeId
    ? input.campaign.storyNodes.find((candidate) => candidate.id === input.state.focusedStoryNodeId)
    : null;
  const entries: ContextManifest['entries'] = [];
  const add = (
    id: string,
    source: ContextManifest['entries'][number]['source'],
    reason: string,
    content: string,
    mandatory: boolean,
  ) =>
    entries.push({
      id,
      source,
      reason,
      content,
      mandatory,
      estimatedTokens: estimateTokens(content),
    });

  add('current-resolution', 'state', '当前行动的权威判定', JSON.stringify(input.resolution), true);
  add(
    'player-input-contract',
    'rule',
    '玩家输入模式与叙事自由度',
    `输入模式：${input.inputMode === 'story' ? '剧情模式' : '行动模式'}。自由度：${input.freedom}/100；细节度：${input.detail}/100。玩家输入：${input.playerText}`,
    true,
  );
  if (input.storyNarrationContract)
    add(
      'story-narration-contract',
      'rule',
      '剧情模式必须从玩家输入起完整叙述的覆盖契约',
      JSON.stringify(input.storyNarrationContract),
      true,
    );
  add(
    'current-scene',
    'state',
    '当前场景与参与者',
    `${location.name}。${location.description}在场人物：${(input.state.activeSceneCharacterIds
      .length > 0
      ? input.state.activeSceneCharacterIds
      : location.defaultParticipantIds
    )
      .map((id) =>
        id === input.state.player.id
          ? input.state.player.name
          : (input.state.entities[id]?.name ?? id),
      )
      .join('、')}。`,
    true,
  );
  add('canonical-facts', 'rule', '已确认且不可追溯改写的事实', input.state.facts.join('\n'), true);
  const opportunities = input.campaign.storyNodes.filter((node) =>
    ['available', 'active'].includes(input.state.storyNodeStates[node.id]?.status ?? ''),
  );
  if (opportunities.length > 0)
    add(
      'story-opportunities',
      'director',
      '可稍后处理的非阻断剧情机会',
      opportunities.map((node) => `${node.title}：${node.objective}`).join('\n'),
      false,
    );
  add(
    'protagonist',
    'state',
    '主角当前公开状态',
    `${input.state.player.name}，当前位置 ${location.name}，当前时间 ${input.state.worldTime.display}。`,
    true,
  );

  for (const lore of getLoreForContext(
    database,
    input.state.worldRevisionId,
    [...location.requiredLoreIds, ...(focusedNode?.requiredLoreIds ?? [])],
    input.playerText,
  )) {
    add(
      `lore:${lore.loreId}`,
      'lore',
      location.requiredLoreIds.includes(lore.loreId) ? '地点背景资料' : '关键词或别名命中',
      `${lore.title}\n${lore.content}`,
      lore.metadata.alwaysInclude === true,
    );
  }

  const entityIds = input.resolution.targetEntityIds;
  const recallContext = {
    playerText: input.playerText,
    entityIds,
    locationId: input.state.locationId,
    activePlotIds: input.state.campaignProgress.activePlotIds,
    state: input.state,
  };
  const recalled = new Set(input.recalledThreadIds ?? []);
  for (const thread of getOpenThreadsForRecall(database, input.state.sessionId)) {
    const activation = evaluateThreadActivation(thread, recallContext);
    if (activation.kind !== 'triggered' && !recalled.has(thread.id)) continue;
    const reason =
      activation.kind === 'triggered'
        ? activation.reasons.join('；')
        : '待办召回模型判断与本轮输入相关';
    add(
      `thread:${thread.id}`,
      'thread',
      reason,
      `${thread.title}\n${thread.summary}\n仅作为历史约定参考，不代表本轮已经完成。`,
      false,
    );
  }
  const memories = listMemories(database, input.state.sessionId, {
    section: 'all',
    view: 'player',
    limit: 50,
  }).items.filter(
    (item) =>
      item.entityIds.some((id) => entityIds.includes(id)) ||
      (input.state.locationId !== null && item.locationIds.includes(input.state.locationId)) ||
      item.tags.some((tag) => input.playerText.includes(tag)),
  );
  for (const memory of memories)
    add(
      `memory:${memory.id}`,
      'memory',
      '实体、地点或标签相关',
      memory.content ?? memory.summary,
      false,
    );

  for (const message of listRelevantTelexMessages(database, input.state.sessionId, entityIds))
    add(
      `telex:${message.id}`,
      'correspondence',
      '当前人物的近期必要电报',
      `第${message.sentAtTurn}回合${message.direction === 'outgoing' ? '发给对方' : '收到对方回复'}：${message.body}`,
      false,
    );

  const recent = listTurns(database, input.state.sessionId, undefined, 100)
    .turns.filter((turn) => turn.turnId !== input.excludeTurnId)
    .slice(-10);
  for (const turn of recent) {
    add(
      `turn:${turn.turnId}`,
      'recent',
      '最近回合',
      `玩家（${turn.playerAction.inputMode === 'story' ? '剧情模式' : '行动模式'}，自由度${turn.playerAction.freedom}，细节度${turn.playerAction.detail}）：${turn.playerAction.text}\n叙事：${turn.narration}`,
      false,
    );
  }

  const mandatoryTokens = entries
    .filter((entry) => entry.mandatory)
    .reduce((sum, entry) => sum + entry.estimatedTokens, 0);
  if (mandatoryTokens > input.budgetTokens) {
    const error = new Error('强制上下文超过模型预算。');
    error.name = 'context_budget_exceeded';
    throw error;
  }
  let total = entries.reduce((sum, entry) => sum + entry.estimatedTokens, 0);
  const optional = entries
    .filter((entry) => !entry.mandatory)
    .sort((a, b) => {
      const weight = (entry: typeof a) =>
        entry.source === 'recent'
          ? 3
          : entry.source === 'correspondence'
            ? 3
            : entry.source === 'memory'
              ? 2
              : 1;
      return weight(a) - weight(b);
    });
  const removed = new Set<string>();
  for (const entry of optional) {
    if (total <= input.budgetTokens) break;
    removed.add(entry.id);
    total -= entry.estimatedTokens;
  }
  return ContextManifestSchema.parse({
    entries: entries.filter((entry) => !removed.has(entry.id)),
    estimatedTokens: total,
    budgetTokens: input.budgetTokens,
  });
}

export function renderContext(context: ContextManifest): string {
  return context.entries
    .map((entry) => `[${entry.id}｜${entry.reason}]\n${entry.content}`)
    .join('\n\n');
}

function estimateTokens(content: string): number {
  return Math.max(1, Math.ceil(content.length / 1.5));
}
