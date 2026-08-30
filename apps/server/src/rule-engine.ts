import {
  GameStateV4Schema,
  IntentProposalSchema,
  RuleDecisionSchema,
  type CampaignManifest,
  type GameStateV4,
  type IntentProposal,
  type RelationshipMetrics,
  type CharacterPreferenceRule,
  findAreaLocationRoute,
  resolveOwnedLocationReference,
} from '@aipowered-trpg/domain';

const INTENT_PATTERNS: Array<[IntentProposal['intent'], RegExp]> = [
  ['request_telex_contact', /(?:索要|询问|取得|交换).{0,12}(?:电报|号码|专线)/u],
  [
    'investigate',
    /(?:阅读|翻阅|查阅|审阅|查看|检视).{0,16}(?:文件|档案|卷宗|报告|信件|公文|议案|请愿|条款)/u,
  ],
  [
    'handle_duty',
    /(?:签署|批示|表决|审议|处理|核准|否决).{0,16}(?:公文|公务|议案|请愿|预算|政令|报告)/u,
  ],
  ['study', /上课|课程|作业|复习|备课|学业|课业|读书/u],
  ['wait', /等待|休息|稍等|等一会/u],
  ['move', /前往|去往|离开|回到|走进|进入/u],
  ['talk', /交谈|询问|问问|告诉|回应|打招呼|对话|谈谈/u],
  ['observe', /观察|看看|打量|环顾|留意/u],
  ['investigate', /调查|搜索|寻找|核实|追查/u],
  ['request', /请求|请愿|要求|申请|提议/u],
  ['use_item', /使用|拿出|打开|交给|递给/u],
  ['handle_duty', /公文|公务|批示|表决|副印|议案/u],
];

const ACADEMIC_INTENT_PATTERN = /上课|课程|作业|复习|备课|学业|课业|读书/u;

const MOVEMENT_DESTINATION_PATTERN =
  /(?:前往|去往|赶往|奔向|走向|来到|回到|返回|进入|抵达|到达|去)([一-龥]{2,12})/gu;

/** 识别地点后的动作动词、助词与连接词：候选短语在此截断（取最后一次出现，避免误伤含这些字的地点名）。 */
const DESTINATION_CUT_PATTERN =
  /见|找|问|买|吃|拿|取|办|谈|借|查|看|听|休息|商量|讨论|的|了|一下|一趟|和|与|并|跟|一起|一同|随后|然后|途中|路上/gu;

/** 常见活动/方位词不是可建档地点。 */
const NON_LOCATION_STOP_PATTERN =
  /^(?:散步|吃饭|休息|上课|下课|睡觉|聊天|谈话|帮忙|工作|学习|汇报|报到|参观|游览|那里|这里|远处|外面|里面|楼上|楼下|前方|后方|哪儿|哪里)$/u;

/** 方位指示词开头的短语不可能是指名目的地。 */
const NON_LOCATION_PREFIX_PATTERN = /^(?:那里|这里|哪儿|哪里|外面|里面|楼上|楼下|远处|前方|后方)/u;

function cutDestinationCandidate(raw: string, personNames: string[]): string {
  const cuts = [...raw.matchAll(DESTINATION_CUT_PATTERN)];
  const last = cuts.at(-1);
  const head = last ? raw.slice(0, last.index) : raw;
  const tail = last ? raw.slice(last.index + last[0].length) : '';
  let base: string;
  if (last && (last[0] === '的' || last[0] === '了')) {
    // 「X的Y」「X了Y」结构：中心语 Y 才是目的地（埃米莉的宿舍→宿舍、拥挤的前庭→前庭）。
    base = tail;
  } else {
    const isPersonHead =
      head.length === 0 ||
      (head.length <= 12 && personNames.some((name) => name === head || head.includes(name)));
    base = isPersonHead ? tail : head;
  }
  return base.replace(/^[的了]+/u, '').replace(/[里中]$/u, '');
}

/**
 * 从剧情/行动文本中确定性地提取「移动目的地」短语，用于在模型漏报
 * unresolvedLocationMentions 时兜底发现新地点。
 * knownLocationLabels 应传入全量地点名与别名；personNames 用于排除人物名误报。
 */
export function extractStoryLocationMentions(
  text: string,
  knownLocationLabels: string[],
  personNames: string[] = [],
): string[] {
  const known = knownLocationLabels.map((label) => label.trim()).filter(Boolean);
  const persons = personNames.map((name) => name.trim()).filter(Boolean);
  const mentions: string[] = [];
  for (const match of text.matchAll(MOVEMENT_DESTINATION_PATTERN)) {
    const raw = match[1] ?? '';
    const candidate = cutDestinationCandidate(raw, personNames);
    if (candidate.length < 2 || candidate.length > 12) continue;
    if (NON_LOCATION_STOP_PATTERN.test(candidate)) continue;
    if (NON_LOCATION_PREFIX_PATTERN.test(candidate)) continue;
    if (persons.some((name) => name === candidate || name.includes(candidate))) continue;
    const isKnown = known.some(
      (label) => label === candidate || candidate.includes(label) || label.includes(candidate),
    );
    if (isKnown) continue;
    const redundant = mentions.some(
      (mention) =>
        mention === candidate || mention.includes(candidate) || candidate.includes(mention),
    );
    if (!redundant) mentions.push(candidate);
  }
  return mentions;
}

export function parseDeterministicIntent(
  text: string,
  state: GameStateV4,
  campaign?: CampaignManifest,
): IntentProposal | null {
  const intent = INTENT_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0];
  if (!intent) return null;
  const targets = [state.player, ...Object.values(state.entities)]
    .filter((entity) => {
      const nameParts = entity.name.split('·').filter((part) => part.length >= 2);
      return nameParts.some((part) => text.includes(part));
    })
    .map((entity) => entity.id);
  const targetLocationId =
    intent === 'move'
      ? (resolveOwnedLocationReference(
          text,
          state,
          campaign ?? ({ locations: [], areas: [] } as unknown as CampaignManifest),
        ) ??
        campaign?.locations
          .flatMap((location) =>
            [location.name, ...location.aliases, location.id]
              .filter((name) => text.includes(name))
              .map((name) => ({ id: location.id, length: name.length })),
          )
          .sort((a, b) => b.length - a.length)[0]?.id ??
        null)
      : null;
  return IntentProposalSchema.parse({
    intent,
    targetEntityIds: targets,
    confidence: 0.95,
    ambiguity: null,
    targetLocationId,
  });
}

export function normalizeIntentProposal(
  text: string,
  state: GameStateV4,
  proposal: IntentProposal,
  campaign?: CampaignManifest,
): IntentProposal {
  const deterministic = parseDeterministicIntent(text, state, campaign);
  if (deterministic && deterministic.intent !== proposal.intent)
    return IntentProposalSchema.parse({
      ...deterministic,
      backgroundNpcNeeds: proposal.backgroundNpcNeeds,
    });
  if (proposal.intent === 'study' && !ACADEMIC_INTENT_PATTERN.test(text)) {
    return IntentProposalSchema.parse({
      intent: 'clarify',
      targetEntityIds: proposal.targetEntityIds,
      confidence: proposal.confidence,
      ambiguity: '请说明你是要阅读或调查某份材料、处理公务，还是进行校园课程学习。',
    });
  }
  if (proposal.intent === 'clarify' || proposal.confidence < 0.65) {
    return IntentProposalSchema.parse({
      ...proposal,
      intent: 'clarify',
      ambiguity: proposal.ambiguity ?? '请补充说明你希望采取的主要行动及其对象。',
    });
  }
  return proposal;
}

export function resolveAction(
  stateInput: GameStateV4,
  campaign: CampaignManifest,
  proposal: IntentProposal,
  channel: 'adventure' | 'telex' = 'adventure',
  playerText = '',
  backgroundTargetCount = 0,
  options: { deferLocationValidation?: boolean } = {},
) {
  const state = structuredClone(stateInput);
  const currentLocation = campaign.locations.find((entry) => entry.id === state.locationId);
  if (!currentLocation) throw new Error('当前地点不存在。');
  const checks: Array<{ name: string; outcome: string }> = [];
  let accepted = true;
  let rejectionReason: string | undefined;
  let failureKind: 'none' | 'capability' | 'access' | 'presence' | 'resource' | 'canonical' =
    'none';
  let approvedLocationPath: string[] = [];
  let approvedTravelTurns = 0;
  const presentIds = new Set(
    state.activeSceneCharacterIds.length > 0
      ? state.activeSceneCharacterIds
      : currentLocation.defaultParticipantIds,
  );

  if (proposal.intent === 'clarify') {
    accepted = false;
    failureKind = 'capability';
    rejectionReason = proposal.ambiguity ?? '这个行动还不够明确，请说明想做什么以及对象是谁。';
  }
  if (proposal.intent === 'talk') {
    if (proposal.targetEntityIds.length === 0 && backgroundTargetCount === 0) {
      accepted = false;
      failureKind = 'presence';
      rejectionReason = '请说明你想与哪位在场人物交谈。';
    } else if (channel !== 'telex' && proposal.targetEntityIds.some((id) => !presentIds.has(id))) {
      accepted = false;
      failureKind = 'presence';
      rejectionReason = '你想交谈的人目前不在这个场景。';
    }
    checks.push({
      name: '人物在场',
      outcome: accepted
        ? backgroundTargetCount > 0 && proposal.targetEntityIds.length === 0
          ? `通过；${backgroundTargetCount}个本轮匿名交谈对象`
          : '通过'
        : '未通过',
    });
  }
  if (proposal.intent === 'request_telex_contact') {
    if (proposal.targetEntityIds.length === 0) {
      accepted = false;
      failureKind = 'presence';
      rejectionReason = '请说明想向哪位在场人物索取电报号码。';
    } else if (proposal.targetEntityIds.some((id) => !presentIds.has(id))) {
      accepted = false;
      failureKind = 'presence';
      rejectionReason = '对方目前不在场，无法当面交换私人电报号码。';
    }
    checks.push({ name: '交换电报号码', outcome: accepted ? '通过' : '未通过' });
  }
  if (proposal.intent === 'use_item' && state.inventory.length === 0) {
    accepted = false;
    failureKind = 'resource';
    rejectionReason = '你没有可用于这个行动的物品。';
  }
  if (proposal.intent === 'move' && !options.deferLocationValidation) {
    const destination = campaign.locations.find((item) => item.id === proposal.targetLocationId);
    const locationKnown =
      destination &&
      (state.knownLocationIds.includes(destination.id) || destination.initiallyKnown);
    if (!destination || !locationKnown) {
      accepted = false;
      failureKind = 'access';
      rejectionReason = '尚未确认这个目的地或前往方式。';
    } else {
      const route = findKnownLocationRoute(state, campaign, currentLocation.id, destination.id);
      if (!route) {
        accepted = false;
        failureKind = 'access';
        rejectionReason = '从当前位置没有满足客观条件的已知路线可以抵达该地点。';
      } else {
        applyLocationToState(state, destination, proposal.targetEntityIds);
        state.knownLocationIds = [...new Set([...state.knownLocationIds, ...route.path])];
        approvedLocationPath = route.path;
        approvedTravelTurns = route.travelTurns;
        checks.push({
          name: '地点可达',
          outcome: `通过；路径${route.path.join(' → ')}；行程消耗${approvedTravelTurns}个时间单位`,
        });
      }
    }
  }

  const travelTimeUnits =
    proposal.intent === 'move' && accepted
      ? (findKnownLocationRoute(
          stateInput,
          campaign,
          stateInput.locationId ?? '',
          proposal.targetLocationId ?? '',
        )?.travelTurns ?? 1)
      : 1;
  // 一个玩家输入永远只形成一个正式回合。travelTurns 描述世界内耗时，
  // 不能改变数据库回合序号，否则检查点修订与 GameState 会发生漂移。
  const nextSequence = state.worldTime.turn + 1;
  state.worldTime.turn = nextSequence;
  state.worldTime.display = describeTime(nextSequence);
  const changedNodes = accepted ? evaluateStoryNodes(state, campaign, proposal, playerText) : [];
  const sceneAdvanced = changedNodes.some((item) => item.kind === 'completed');

  return RuleDecisionSchema.parse({
    resolution: {
      accepted,
      intent: proposal.intent,
      targetEntityIds: proposal.targetEntityIds,
      stateChanges: [
        {
          path: 'worldTime.turn',
          operation: 'set',
          value: nextSequence,
          reason:
            proposal.intent === 'move' && accepted
              ? `记录本次叙事回合；移动消耗${travelTimeUnits}个世界时间单位。`
              : '记录本次叙事回合。',
        },
        ...(sceneAdvanced
          ? [
              {
                path: 'campaignProgress.activeSceneId',
                operation: 'set' as const,
                value: state.campaignProgress.activeSceneId,
                reason: '玩家行动满足了一个非阻断剧情节点的完成条件。',
              },
            ]
          : []),
      ],
      checks,
      rejectionReason,
      failureKind,
      constraintFindings: [
        {
          declarationIndex: null,
          accepted,
          failureKind,
          description: rejectionReason ?? '行动满足客观条件。',
        },
      ],
      sceneAdvanced,
      approvedLocationPath,
      fromLocationId: approvedLocationPath.length > 0 ? stateInput.locationId : null,
      toLocationId: approvedLocationPath.length > 0 ? state.locationId : null,
    },
    nextState: state,
    requiresSoftRules:
      accepted &&
      ['talk', 'request', 'request_telex_contact', 'handle_duty'].includes(proposal.intent),
    forceDirector: sceneAdvanced || nextSequence % 5 === 0,
  });
}

export function findKnownLocationRoute(
  state: GameStateV4,
  campaign: CampaignManifest,
  fromLocationId: string,
  toLocationId: string,
): { path: string[]; travelTurns: number } | null {
  return findAreaLocationRoute(state, campaign, fromLocationId, toLocationId);
}

export function applyLocationToState(
  state: GameStateV4,
  destination: CampaignManifest['locations'][number],
  companionIds: string[] = [],
): void {
  const previousLocationId = state.locationId;
  const previousPresent = new Set(state.activeSceneCharacterIds);
  state.locationId = destination.id;
  state.player.locationId = destination.id;
  state.activeSceneCharacterIds = [
    ...new Set([state.player.id, ...destination.defaultParticipantIds, ...companionIds]),
  ];
  for (const entity of Object.values(state.entities)) {
    if (state.activeSceneCharacterIds.includes(entity.id)) entity.locationId = destination.id;
    else if (previousPresent.has(entity.id) && entity.locationId === previousLocationId)
      entity.locationId = null;
  }
}

export function applySoftRelationshipDeltas(
  stateInput: GameStateV4,
  targetId: string | null,
  deltas: { [K in keyof RelationshipMetrics]?: number | undefined },
): GameStateV4 {
  const state = structuredClone(stateInput);
  if (!targetId) return state;
  const relation = state.relationships.find((entry) => entry.targetId === targetId);
  if (!relation) return state;
  for (const [key, value] of Object.entries(deltas)) {
    if (typeof value !== 'number' || !(key in relation.metrics)) continue;
    const metric = key as keyof RelationshipMetrics;
    relation.metrics[metric] = clamp(
      relation.metrics[metric] + clamp(Math.round(value), -3, 3),
      -100,
      100,
    );
  }
  relation.lastChangedTurn = state.worldTime.turn;
  return GameStateV4Schema.parse(state);
}

export function applyPreferenceWeightedDeltas(
  stateInput: GameStateV4,
  targetId: string | null,
  baseDeltas: { [K in keyof RelationshipMetrics]?: number | undefined },
  preferences: CharacterPreferenceRule[],
  matchedPreferenceIds: string[],
  repeatCounts: Record<string, number>,
): { state: GameStateV4; appliedPreferenceIds: string[]; totalDeltas: Record<string, number> } {
  if (!targetId)
    return { state: structuredClone(stateInput), appliedPreferenceIds: [], totalDeltas: {} };
  const validRules = new Map(preferences.map((rule) => [rule.id, rule]));
  const totals: Record<string, number> = {};
  for (const [key, value] of Object.entries(baseDeltas))
    if (typeof value === 'number') totals[key] = clamp(Math.round(value), -3, 3);
  const appliedPreferenceIds: string[] = [];
  for (const id of [...new Set(matchedPreferenceIds)]) {
    const rule = validRules.get(id);
    if (!rule) continue;
    const repeats = repeatCounts[id] ?? 0;
    const factor = rule.polarity === 'like' ? (repeats === 0 ? 1 : repeats === 1 ? 0.5 : 0) : 1;
    appliedPreferenceIds.push(id);
    for (const [key, value] of Object.entries(rule.metricModifiers)) {
      if (typeof value !== 'number') continue;
      const modifier = clamp(Math.round(value * factor), -2, 2);
      totals[key] = clamp((totals[key] ?? 0) + modifier, -5, 5);
    }
  }
  const state = structuredClone(stateInput);
  const relation = state.relationships.find((entry) => entry.targetId === targetId);
  if (relation) {
    for (const [key, value] of Object.entries(totals)) {
      if (!(key in relation.metrics)) continue;
      const metric = key as keyof RelationshipMetrics;
      relation.metrics[metric] = clamp(relation.metrics[metric] + value, -100, 100);
    }
    relation.lastChangedTurn = state.worldTime.turn;
  }
  return { state: GameStateV4Schema.parse(state), appliedPreferenceIds, totalDeltas: totals };
}

export function applyDeterministicRelationshipChange(
  state: GameStateV4,
  proposal: IntentProposal,
  turn: number,
): void {
  const targetId = proposal.targetEntityIds[0];
  if (!targetId) return;
  const relation = state.relationships.find((entry) => entry.targetId === targetId);
  if (!relation) return;
  if (proposal.intent === 'talk')
    relation.metrics.privateTrust = clamp(relation.metrics.privateTrust + 1, -100, 100);
  if (proposal.intent === 'request')
    relation.metrics.politicalCompatibility = clamp(
      relation.metrics.politicalCompatibility + 1,
      -100,
      100,
    );
  if (proposal.intent === 'handle_duty')
    relation.metrics.sharedResponsibility = clamp(
      relation.metrics.sharedResponsibility + 1,
      -100,
      100,
    );
  relation.lastChangedTurn = turn;
  relation.facts.push(`第${turn}回合：玩家主动进行了${proposal.intent}行动。`);
  relation.facts = relation.facts.slice(-8);
}

function applySceneMilestones(state: GameStateV4, sceneId: string): void {
  if (sceneId === 'first-six-seat-council') {
    state.quests['establish-sixth-seat']!.objectives['complete-entry-ceremony'] = true;
    state.flags.entryCeremonyComplete = true;
  }
  if (sceneId === 'sixth-office-handover') {
    state.quests['establish-sixth-seat']!.objectives['attend-first-council'] = true;
  }
  if (sceneId === 'six-seat-conversations') {
    state.quests['establish-sixth-seat']!.objectives['receive-office-authority'] = true;
    state.quests['establish-sixth-seat']!.status = 'completed';
    state.flags.officeHandoverComplete = true;
  }
  if (sceneId === 'agnes-petition') {
    state.quests['first-petition']!.status = 'active';
    state.quests['first-petition']!.objectives['hear-agnes'] = true;
    state.entities['npc-agnes-leblanc']!.attributes.known = true;
  }
  if (sceneId === 'choose-investigation') state.flags.petitionFiled = true;
}

function evaluateStoryNodes(
  state: GameStateV4,
  campaign: CampaignManifest,
  proposal: IntentProposal,
  playerText: string,
): Array<{ nodeId: string; kind: 'available' | 'completed' }> {
  const changes: Array<{ nodeId: string; kind: 'available' | 'completed' }> = [];
  for (const node of campaign.storyNodes) {
    const current = state.storyNodeStates[node.id] ?? {
      nodeId: node.id,
      status: 'locked' as const,
      activatedTurn: null,
      completedTurn: null,
    };
    if (current.status === 'completed') continue;
    if (
      !node.prerequisites.every((condition) =>
        conditionMatches(condition, state, proposal, playerText),
      )
    )
      continue;
    if (current.status === 'locked') {
      state.storyNodeStates[node.id] = {
        ...current,
        status: node.id === state.focusedStoryNodeId ? 'active' : 'available',
        activatedTurn: state.worldTime.turn,
      };
      changes.push({ nodeId: node.id, kind: 'available' });
    }
    if (
      !node.locationIds.includes(state.locationId ?? '') ||
      node.completionConditions.length === 0 ||
      !node.completionConditions.every((condition) =>
        conditionMatches(condition, state, proposal, playerText),
      )
    )
      continue;
    state.storyNodeStates[node.id] = {
      nodeId: node.id,
      status: 'completed',
      activatedTurn: state.storyNodeStates[node.id]?.activatedTurn ?? state.worldTime.turn,
      completedTurn: state.worldTime.turn,
    };
    if (!state.campaignProgress.completedSceneIds.includes(node.id))
      state.campaignProgress.completedSceneIds.push(node.id);
    applySceneMilestones(state, node.id);
    changes.push({ nodeId: node.id, kind: 'completed' });
  }
  const active = campaign.storyNodes.find(
    (node) => state.storyNodeStates[node.id]?.status === 'active',
  );
  const available = campaign.storyNodes.find(
    (node) => state.storyNodeStates[node.id]?.status === 'available',
  );
  state.focusedStoryNodeId = active?.id ?? available?.id ?? null;
  if (state.focusedStoryNodeId) state.campaignProgress.activeSceneId = state.focusedStoryNodeId;
  return changes;
}

function conditionMatches(
  condition: CampaignManifest['storyNodes'][number]['prerequisites'][number],
  state: GameStateV4,
  proposal: IntentProposal,
  playerText: string,
): boolean {
  if (condition.type === 'node_completed')
    return state.storyNodeStates[condition.nodeId]?.status === 'completed';
  if (condition.type === 'at_location') return state.locationId === condition.locationId;
  if (condition.type === 'input_any')
    return condition.keywords.some((keyword) => playerText.includes(keyword));
  if (condition.type === 'intent') return proposal.intent === condition.intent;
  return state.flags[condition.flag] === condition.equals;
}

function describeTime(turn: number): string {
  if (turn < 6) return '新协约历112年·入席日·上午';
  if (turn < 13) return '新协约历112年·入席日·下午';
  if (turn < 17) return '新协约历112年·入席日·傍晚';
  return `新协约历112年·入席后第${Math.max(1, Math.ceil((turn - 16) / 5))}日`;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
