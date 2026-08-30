import { createServer } from 'node:http';

const port = Number(process.env.AIPOWERED_TRPG_E2E_MODEL_PORT ?? 4010);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('AIPOWERED_TRPG_E2E_MODEL_PORT must be a valid port');

const server = createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/health') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end('{"status":"ok"}');
    return;
  }
  if (request.method !== 'POST' || request.url !== '/v1/chat/completions') {
    response.writeHead(404).end();
    return;
  }
  const chunks: Buffer[] = [];
  request.on('data', (chunk: Buffer) => chunks.push(chunk));
  request.on('end', () => {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
      messages?: Array<{ role?: string; content?: string }>;
      response_format?: unknown;
    };
    const system = (body.messages ?? [])
      .filter((message) => message.role === 'system')
      .map((message) => message.content ?? '')
      .join('\n');
    const prompt = (body.messages ?? []).map((message) => message.content ?? '').join('\n');
    const content = body.response_format
      ? JSON.stringify(structuredResponse(system, prompt))
      : mockNarration(prompt);
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        id: 'mock-completion',
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: 'e2e-model',
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 50, completion_tokens: 30, total_tokens: 80 },
      }),
    );
  });
});

server.listen(port, '127.0.0.1');

function mockNarration(prompt: string): string {
  const opening = '薄雾笼罩着晨星庄园前庭。夏薇尔停下脚步，仔细观察门廊与核验台，秩序井然。';
  const beats = requiredStoryBeatIndexes(prompt)
    .map((index) => `剧情节点${index}在本轮正文中依序展开。`)
    .join('');
  const detail =
    '门廊下的铜灯映着潮湿石面，值守人员依次核对栏杆、文书和来访记录，远处车轮声在雾里渐渐消散。';
  return `${opening}${beats}${detail.repeat(26)}`;
}

function structuredResponse(system: string, prompt: string): Record<string, unknown> {
  if (system.includes('第三人称给出的剧情蓝本')) {
    const storyInput = /剧情输入：(.+)/u.exec(prompt)?.[1] ?? '';
    const movementSentence =
      /[^，。；！？]*(?:前往|去往|赶往|奔向|走向|来到|回到|返回|进入|抵达|到达|去)[^，。；！？]*/u.exec(
        storyInput,
      )?.[0];
    return {
      primaryIntent: movementSentence ? 'move' : 'observe',
      targetEntityIds: [],
      targetLocationId: null,
      // 模拟真实模型漏报：含移动声明却不上报 unresolvedLocationMentions。
      unresolvedLocationMentions: [],
      declarations: movementSentence
        ? [
            {
              kind: 'movement',
              description: movementSentence,
              targetEntityIds: [],
              targetLocationId: null,
              core: true,
            },
          ]
        : [
            {
              kind: 'public_event',
              description: '夏薇尔从下车开始观察前庭与门廊。',
              targetEntityIds: [],
              targetLocationId: null,
              core: true,
            },
          ],
      confidence: 0.95,
      ambiguity: null,
      backgroundNpcNeeds: prompt.includes('围观学生')
        ? [
            {
              roleLabel: '围观学生',
              group: true,
              sceneFunction: '在前庭核验时形成短暂群像反应',
              dialoguePurpose: '用零散短句回应眼前的核验过程',
              evidenceEntryIds: ['player-input-contract'],
            },
          ]
        : [],
    };
  }
  if (system.includes('玩家输入意图解析器'))
    return prompt.includes('门房')
      ? {
          intent: 'talk',
          targetEntityIds: [],
          confidence: 0.98,
          ambiguity: null,
          backgroundNpcNeeds: [
            {
              roleLabel: '门房',
              group: false,
              sceneFunction: '守住庄园入口',
              dialoguePurpose: '回答主角关于登记处的简短询问',
              evidenceEntryIds: ['player-input-contract'],
            },
          ],
        }
      : { intent: 'observe', targetEntityIds: [], confidence: 0.95, ambiguity: null };
  if (system.includes('洛维涅王国地点建档模型')) {
    if (
      prompt.includes('"temporaryLabel":"学校食堂"') ||
      prompt.includes('"temporaryLabel":"食堂"')
    )
      return {
        name: '圣维尔女子公学食堂',
        aliases: ['学校食堂', '食堂'],
        scale: 'venue',
        type: 'cafeteria',
        parentLocationId: 'saint-vire-campus',
        description: '校园内向学生开放的主食堂，午餐时段喧闹而有序。',
        internalNotes: '',
        storyFunction: '承载本轮用餐剧情。',
        facilities: ['餐台', '长桌'],
        accessSummary: '学生与教职工均可进入。',
        defaultParticipantIds: ['character-xavielle-varenne', 'npc-emilie-vernier'],
        telexTerminal: false,
        visibility: 'protagonist',
        knownBy: [],
        routes: [],
        creationReason: '玩家剧情明确需要前往食堂。',
        referencedFactIds: [],
        evidenceEntryIds: ['player-input-contract'],
      };
    return prompt.includes('location-need-test')
      ? {
          name: '公共阅档室',
          aliases: ['阅档室'],
          scale: 'room',
          type: 'reading-room',
          parentLocationId: 'archive-building',
          description: '主档案馆内供获准访客查阅开放卷宗的房间。',
          internalNotes: '不得接触封存索引。',
          storyFunction: '查阅开放卷宗。',
          facilities: ['阅档桌', '目录柜'],
          accessSummary: '需登记后进入。',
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
          creationReason: '当前调查需要。',
          referencedFactIds: [],
          evidenceEntryIds: ['location-need-test'],
        }
      : {
          name: '圣维尔女子公学教室',
          aliases: ['教室'],
          scale: 'room',
          type: 'classroom',
          parentLocationId: 'saint-vire-campus',
          description: '校园内供日常课程使用的明亮教室。',
          internalNotes: '',
          storyFunction: '承载本轮上课剧情。',
          facilities: ['黑板', '课桌'],
          accessSummary: '随课程安排进入。',
          defaultParticipantIds: ['character-xavielle-varenne', 'npc-emilie-vernier'],
          telexTerminal: false,
          visibility: 'protagonist',
          knownBy: [],
          routes: [],
          creationReason: '玩家剧情明确需要进入教室。',
          referencedFactIds: [],
          evidenceEntryIds: ['player-input-contract'],
        };
  }
  if (system.includes('选择与当前行动直接相关') || system.includes('为角色电报选择'))
    return { selectedIds: [], rationale: '强制上下文已经足够。' };
  if (system.includes('模拟NPC人格表演规划'))
    return {
      cues: [
        {
          characterId: 'claire-test',
          immediateGoal: '核验证据。',
          emotionalStance: '严谨',
          relationshipStance: '保持职业距离',
          behaviorInstructions: ['先检查权限'],
          speechInstructions: ['使用分步骤的完整句'],
          distinctiveContrast: '以证据与权限区别于罗莎琳',
          avoid: ['不得使用现场行动口令'],
          relationshipIds: [],
          evidenceEntryIds: ['npc-canon:claire-test'],
        },
        {
          characterId: 'rosaline-test',
          immediateGoal: '处理现场。',
          emotionalStance: '果断',
          relationshipStance: '保持行动协作',
          behaviorInstructions: ['先确认路线'],
          speechInstructions: ['使用短句和直接动词'],
          distinctiveContrast: '以现场动作区别于克莱尔',
          avoid: ['不得长篇解释权限'],
          relationshipIds: [],
          evidenceEntryIds: ['npc-canon:rosaline-test'],
        },
        {
          characterId: 'npc-background:door-guard-test',
          immediateGoal: '回答入口登记问题。',
          emotionalStance: '谨慎',
          relationshipStance: '只作本轮临时接触',
          behaviorInstructions: ['守在门边并先看登记簿'],
          speechInstructions: ['使用简短而礼貌的门房口吻'],
          distinctiveContrast: '以入口职责和短答区别于正式人物',
          avoid: ['不得获得姓名或未来承诺'],
          relationshipIds: [],
          evidenceEntryIds: ['npc-background:door-guard-test'],
        },
      ],
    };
  if (system.includes('模拟好友调侃关系校准')) return { findings: [] };
  if (system.includes('模拟剧情覆盖评估')) return { assessments: [] };
  if (system.includes('模拟NPC语言同质化检查'))
    return {
      findings: [
        {
          category: 'cross_character_homogenization',
          characterIds: ['claire-test', 'rosaline-test'],
          message: '两名人物使用了完全相同的表达。',
          narrationQuote: '请先确认。',
          evidenceEntryIds: ['npc-canon:claire-test', 'npc-canon:rosaline-test'],
        },
      ],
    };
  if (system.includes('NPC人格表演规划模型')) {
    const strictCharacterIds = [
      ...new Set([...prompt.matchAll(/\[npc-canon:([^\]]+)\]/gu)].map((match) => match[1]!)),
    ];
    const backgroundCharacterIds = [
      ...new Set(
        [...prompt.matchAll(/\[npc-background:([a-f0-9]{16})\]/gu)].map(
          (match) => `npc-background:${match[1]!}`,
        ),
      ),
    ];
    return {
      cues: [...strictCharacterIds, ...backgroundCharacterIds].map((characterId) => {
        const background = characterId.startsWith('npc-background:');
        return {
          characterId,
          immediateGoal: '忠实完成当前场景目标。',
          emotionalStance: '克制',
          relationshipStance: background ? '只作本轮临时接触' : '遵守已确认关系边界',
          behaviorInstructions: ['保持人物既有行为锚点'],
          speechInstructions: [`保持${characterId}的专属语言节奏`],
          distinctiveContrast: `不得与其他人物共享${characterId}的措辞`,
          avoid: ['不得镜像玩家措辞'],
          relationshipIds: [],
          evidenceEntryIds: [background ? characterId : `npc-canon:${characterId}`],
        };
      }),
    };
  }
  if (system.includes('NPC人格与语言连续性检查器') || system.includes('NPC电报语言连续性检查器'))
    return { findings: [] };
  if (system.includes('人物与关系一致性') || system.includes('按证据检查人物'))
    return { findings: [] };
  if (system.includes('空间一致性检查器')) return { findings: [] };
  if (system.includes('连续性检查器'))
    return {
      findings: [],
      storyCoverage: requiredStoryBeatIndexes(prompt).map((index) => ({
        declarationIndex: index,
        narrationQuote: `剧情节点${index}在本轮正文中依序展开。`,
      })),
      knowledgeEvents: [],
    };
  if (system.includes('剧情意图覆盖评估器'))
    return {
      assessments: requiredStoryBeatIndexes(prompt).map((index) => ({
        declarationIndex: index,
        status: 'semantic',
        risk: 'high',
        narrationQuote: `剧情节点${index}在本轮正文中依序展开。`,
        evidenceQuotes: [],
        confidence: 1,
        rationale: '模拟正文已自然覆盖该节点。',
      })),
    };
  if (system.includes('提取值得长期保留'))
    return { memories: [], openThreads: [], resolutions: [] };
  if (system.includes('可追溯摘要'))
    return { title: '前庭观察', summary: '夏薇尔观察了晨星庄园前庭。', importantFactIds: [] };
  if (system.includes('根据本轮已确认行动')) return { relationshipUpdates: [], events: [] };
  if (system.includes('社会反应建议器'))
    return { targetEntityId: null, deltas: {}, matchedPreferenceIds: [], rationale: '' };
  return {
    focus: '呈现前庭观察结果',
    tone: '克制',
    avoid: [],
    telexInitiatives: [],
    npcCreationNeeds: [],
    backgroundNpcNeeds: [],
    locationNeeds: [],
    autonomousMovements: [],
  };
}

function requiredStoryBeatIndexes(prompt: string): number[] {
  const required = prompt.match(/"requiredBeats":\[(.*?)\],"excludedBeats"/su)?.[1] ?? '';
  return [
    ...new Set(
      [...required.matchAll(/"declarationIndex":(\d+)/gu)].map((match) => Number(match[1])),
    ),
  ];
}
