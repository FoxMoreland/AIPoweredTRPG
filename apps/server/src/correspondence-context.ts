import {
  CorrespondenceContextManifestSchema,
  type ActionResolution,
  type CampaignManifest,
  type CorrespondenceContextManifest,
  type GameStateV4,
  type TurnKnowledgeEventProposal,
} from '@aipowered-trpg/domain';
import {
  getCharacterDossierManifest,
  getSessionCharacterProfile,
  listWorldCharacters,
  listKnowledgeEventsForCharacter,
  listRelevantTelexMessages,
  searchCharacterTelexMessages,
  type AppDatabase,
} from '@aipowered-trpg/database';

type Entry = CorrespondenceContextManifest['entries'][number];

export function buildCorrespondenceContext(
  database: AppDatabase,
  input: {
    state: GameStateV4;
    campaign: CampaignManifest;
    characterId: string;
    currentMessage?: string;
    purpose?: string;
    resolution?: ActionResolution;
    currentKnowledgeEvents?: TurnKnowledgeEventProposal[];
    requiredFactIds?: string[];
    budgetTokens: number;
  },
): CorrespondenceContextManifest {
  const dossier = getCharacterDossierManifest(database, input.state.sessionId, input.characterId);
  const profile = (() => {
    try {
      return getSessionCharacterProfile(database, input.state.sessionId, input.characterId);
    } catch {
      return null;
    }
  })();
  const performance =
    profile?.performance ??
    listWorldCharacters(database, input.state.worldRevisionId).find(
      (character) => character.characterId === input.characterId,
    )?.performance;
  const entries: Entry[] = [];
  const supportedFactIds = new Set<string>();
  const add = (
    id: string,
    source: Entry['source'],
    reason: string,
    content: string,
    mandatory: boolean,
    knownBy: string[] = [input.characterId],
  ) => {
    if (!content.trim() || entries.some((entry) => entry.id === id)) return;
    entries.push({
      id,
      source,
      reason,
      content,
      knownBy,
      mandatory,
      estimatedTokens: estimateTokens(content),
    });
  };

  add(
    `dossier:${input.characterId}`,
    'dossier',
    '角色本人的稳定设定',
    `角色：${dossier.displayName}\n身份：${dossier.roleLabel}\n语言层级：${performance?.speechRegister || profile?.voice || dossier.telex.responseStyle}\n句式节奏：${performance?.sentenceRhythm || profile?.voice || dossier.telex.responseStyle}\n标志词汇：${performance?.vocabularyMarkers.join('、') || '无固定项'}\n可选口癖：${performance?.verbalTics.join('、') || '无；不得临时创造'}\n行为锚点：${performance?.behaviorAnchors.join('；') || profile?.habits || dossier.sections.find((section) => section.id === 'personality')?.content}\n禁用表现：${performance?.forbiddenPatterns.join('；') || profile?.writingBoundaries.join('；') || '不得偏离稳定人格'}\n电报口吻：${dossier.telex.responseStyle}\n忙碌规则：${dossier.telex.busyRule}\n${dossier.sections
      .map((section) => `${section.title}：${section.content}`)
      .join('\n')}`,
    true,
  );
  if (input.currentMessage)
    add('current-message', 'current_message', '本次必须回应的来电', input.currentMessage, true, [
      input.state.player.id,
      input.characterId,
    ]);
  if (input.purpose)
    add('current-purpose', 'current_message', '本次主动通信目的', input.purpose, true);

  const recentMessages = listRelevantTelexMessages(database, input.state.sessionId, [
    input.characterId,
  ]);
  for (const message of recentMessages.slice(0, 8).reverse())
    add(
      `telex:${message.id}`,
      'thread',
      '与该角色的最近直接电报线程',
      `第${message.sentAtTurn}回合${message.direction === 'outgoing' ? '玩家发出' : '角色发来'}：${message.body}`,
      true,
      [input.state.player.id, input.characterId],
    );

  const query = `${input.currentMessage ?? ''} ${input.purpose ?? ''}`.trim();
  const recentIds = new Set(recentMessages.slice(0, 8).map((message) => message.id));
  const olderMatches = searchCharacterTelexMessages(
    database,
    input.state.sessionId,
    input.characterId,
    query,
    8,
  ).filter((message) => !recentIds.has(message.id));
  if (olderMatches.length > 0)
    add(
      `thread-summary:${input.characterId}`,
      'thread',
      '完整历史电报中与当前主题相关的旧消息摘要',
      olderMatches
        .map(
          (message) =>
            `第${message.sentAtTurn}回合${message.direction === 'outgoing' ? '玩家发出' : '角色发来'}：${message.body}`,
        )
        .join('\n'),
      false,
      [input.state.player.id, input.characterId],
    );

  for (const event of listKnowledgeEventsForCharacter(
    database,
    input.state.sessionId,
    input.characterId,
    query,
    20,
  )) {
    event.factIds.forEach((id) => supportedFactIds.add(id));
    add(
      `knowledge:${event.id}`,
      'knowledge_event',
      '该角色知道的已发生正文事件',
      `第${event.turnSequence}回合：${event.summary}${event.factIds.length > 0 ? `\n事实ID：${event.factIds.join('、')}` : ''}`,
      input.requiredFactIds?.some((id) => event.factIds.includes(id)) ?? false,
      event.knownBy,
    );
  }

  const scene = input.campaign.locations.find(
    (candidate) => candidate.id === input.state.locationId,
  );
  const targetCanObserveCurrent =
    (input.state.activeSceneCharacterIds.length > 0
      ? input.state.activeSceneCharacterIds
      : (scene?.defaultParticipantIds ?? [])
    ).includes(input.characterId) ||
    input.resolution?.targetEntityIds.includes(input.characterId) === true;
  for (const [index, proposal] of (input.currentKnowledgeEvents ?? []).entries()) {
    if (
      proposal.visibility !== 'public' &&
      proposal.visibility !== 'scene' &&
      !proposal.entityIds.includes(input.characterId)
    )
      continue;
    if (proposal.visibility === 'scene' && !targetCanObserveCurrent) continue;
    proposal.factIds.forEach((id) => supportedFactIds.add(id));
    add(
      `current-knowledge:${index}`,
      'knowledge_event',
      '本回合已经由程序确认且该角色能够知晓的事件',
      proposal.summary,
      true,
    );
  }

  for (const [index, fact] of (input.state.knowledgeByEntity[input.characterId] ?? []).entries()) {
    supportedFactIds.add(fact);
    add(`state-fact:${index}`, 'state', '该角色的权威已知事实', fact, true);
  }

  const unsupportedFacts = (input.requiredFactIds ?? []).filter((id) => !supportedFactIds.has(id));
  if (unsupportedFacts.length > 0)
    throw new Error(`角色尚不知道主动电报要求引用的事实：${unsupportedFacts.join('、')}`);

  addVisibleMemoryCandidates(database, input, query, add);

  const mandatoryTokens = entries
    .filter((entry) => entry.mandatory)
    .reduce((total, entry) => total + entry.estimatedTokens, 0);
  if (mandatoryTokens > input.budgetTokens) {
    const error = new Error('电报强制上下文超过模型预算。');
    error.name = 'context_budget_exceeded';
    throw error;
  }
  let total = entries.reduce((sum, entry) => sum + entry.estimatedTokens, 0);
  const optional = entries
    .filter((entry) => !entry.mandatory)
    .sort((left, right) => optionalWeight(left.source) - optionalWeight(right.source));
  const removed = new Set<string>();
  for (const entry of optional) {
    if (total <= input.budgetTokens) break;
    removed.add(entry.id);
    total -= entry.estimatedTokens;
  }
  return CorrespondenceContextManifestSchema.parse({
    characterId: input.characterId,
    entries: entries.filter((entry) => !removed.has(entry.id)),
    estimatedTokens: total,
    budgetTokens: input.budgetTokens,
  });
}

export function renderCorrespondenceContext(context: CorrespondenceContextManifest): string {
  return context.entries
    .map((entry) => `[${entry.id}｜${entry.reason}]\n${entry.content}`)
    .join('\n\n');
}

function addVisibleMemoryCandidates(
  database: AppDatabase,
  input: {
    state: GameStateV4;
    characterId: string;
  },
  query: string,
  add: (
    id: string,
    source: Entry['source'],
    reason: string,
    content: string,
    mandatory: boolean,
    knownBy?: string[],
  ) => void,
): void {
  const terms = query
    .toLocaleLowerCase('zh-CN')
    .split(/\s+|[，。！？、；：]/u)
    .filter((term) => term.length >= 2);
  const memories = database.client
    .prepare(
      `SELECT id, layer, truth_status AS truthStatus, visibility, summary, content,
              entity_ids_json AS entityIdsJson, tags_json AS tagsJson, known_by_json AS knownByJson
       FROM memory_records WHERE session_id = ? ORDER BY importance DESC, created_at DESC LIMIT 100`,
    )
    .all(input.state.sessionId) as Array<Record<string, unknown>>;
  for (const memory of memories) {
    const knownBy = JSON.parse(String(memory.knownByJson)) as string[];
    if (memory.layer === 'director' || memory.truthStatus === 'planned') continue;
    if (memory.visibility !== 'public' && !knownBy.includes(input.characterId)) continue;
    const entityIds = JSON.parse(String(memory.entityIdsJson)) as string[];
    const tags = JSON.parse(String(memory.tagsJson)) as string[];
    const text = `${String(memory.summary)}\n${String(memory.content)}`;
    if (
      !entityIds.includes(input.characterId) &&
      !tags.some((tag) => terms.some((term) => tag.includes(term))) &&
      !terms.some((term) => text.includes(term))
    )
      continue;
    add(
      `memory:${String(memory.id)}`,
      'memory',
      '该角色已知且与当前主题相关的分层记忆',
      text,
      false,
      knownBy,
    );
  }

  const threads = database.client
    .prepare(
      `SELECT id, summary, visibility, entity_ids_json AS entityIdsJson,
              tags_json AS tagsJson, known_by_json AS knownByJson
       FROM open_threads WHERE session_id = ? AND status = 'open'
       ORDER BY importance DESC, created_at DESC LIMIT 100`,
    )
    .all(input.state.sessionId) as Array<Record<string, unknown>>;
  for (const thread of threads) {
    const knownBy = JSON.parse(String(thread.knownByJson)) as string[];
    if (thread.visibility !== 'public' && !knownBy.includes(input.characterId)) continue;
    const entityIds = JSON.parse(String(thread.entityIdsJson)) as string[];
    const tags = JSON.parse(String(thread.tagsJson)) as string[];
    const summary = String(thread.summary);
    if (
      !entityIds.includes(input.characterId) &&
      !tags.some((tag) => terms.some((term) => tag.includes(term))) &&
      !terms.some((term) => summary.includes(term))
    )
      continue;
    add(
      `thread:${String(thread.id)}`,
      'open_thread',
      '该角色已知的待完成事项或约定',
      summary,
      false,
      knownBy,
    );
  }
}

function estimateTokens(content: string): number {
  return Math.max(1, Math.ceil(content.length / 1.5));
}

function optionalWeight(source: Entry['source']): number {
  if (source === 'thread' || source === 'knowledge_event') return 3;
  if (source === 'memory' || source === 'open_thread') return 2;
  return 1;
}
