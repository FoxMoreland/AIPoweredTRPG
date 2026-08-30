import { createHash } from 'node:crypto';

import {
  BackgroundNpcNeedSchema,
  EphemeralBackgroundNpcSchema,
  NpcVoiceCueSchema,
  type BackgroundNpcNeed,
  type CharacterPerformanceProfile,
  type EphemeralBackgroundNpc,
  type NpcVoiceCue,
} from '@aipowered-trpg/domain';

const MAX_BACKGROUND_SLOTS = 4;
const OVERFLOW_LABEL = '其他在场人员';
const PROTECTED_ROLE_PATTERN =
  /门房|侍者|讲师|警卫|守卫|卫兵|士兵|水手|船员|工人|职员|书记员|抄写员|登记员|核验员|秘书|医生|护士|病人|记者|读者|观众|客人|宾客|旅客|乘客|路人|行人|居民|村民|市民|邻居|围观者|围观人群|人群|群众/u;
const ROLE_LABEL_PATTERN =
  /门房|侍者|侍从|仆人|女仆|管事|车夫|马夫|店员|伙计|老板|摊主|商贩|学生|同学|教师|教授|讲师|警卫|守卫|卫兵|士兵|水手|船员|工人|职员|书记员|抄写员|登记员|核验员|秘书|医生|护士|病人|记者|读者|观众|客人|宾客|旅客|乘客|路人|行人|居民|村民|市民|邻居|围观者|围观人群|人群|群众|其他在场人员/u;

const REGISTERS = [
  '谨慎而简短的日常口吻，不主动越过身份边界',
  '朴素直接的职业口吻，礼貌但不刻意奉承',
  '略带拘谨的公共场合口吻，先确认再回答',
  '自然克制的同辈口吻，只谈眼前可见之事',
] as const;
const RHYTHMS = [
  '短句为主，先应答再补一项具体信息',
  '句子长短交替，停顿后给出谨慎判断',
  '先描述观察，再用一句反问确认对方意图',
  '两三个紧凑分句，避免长篇解释和戏剧化宣言',
] as const;
const ACTIONS = [
  '说话前先看一眼与本职相关的物件或出入口',
  '回答时保持手头工作，只在关键处抬眼确认',
  '遇到不确定之处先停顿，不编造自己不知道的内容',
  '用一个细小的职业动作配合回答，不抢占场景中心',
] as const;

export interface NormalizeBackgroundNpcNeedsInput {
  playerNeeds?: BackgroundNpcNeed[];
  directorNeeds?: BackgroundNpcNeed[];
  persistentLabels?: string[];
  knownCharacterNames?: string[];
}

export function normalizeBackgroundNpcNeeds(
  input: NormalizeBackgroundNpcNeedsInput,
): Array<BackgroundNpcNeed & { source: 'player' | 'director' }> {
  const persistent = new Set((input.persistentLabels ?? []).map(normalizeLabel));
  const knownNames = (input.knownCharacterNames ?? []).map(normalizeLabel).filter(Boolean);
  const selected: Array<BackgroundNpcNeed & { source: 'player' | 'director' }> = [];
  const seen = new Set<string>();
  const candidates = [
    ...(input.playerNeeds ?? []).map((need) => ({ need, source: 'player' as const })),
    ...(input.directorNeeds ?? []).map((need) => ({ need, source: 'director' as const })),
  ];
  for (const candidate of candidates) {
    const parsed = BackgroundNpcNeedSchema.safeParse(candidate.need);
    if (!parsed.success) continue;
    const label = normalizeLabel(parsed.data.roleLabel);
    if (!isAllowedBackgroundRole(label, knownNames) || persistent.has(label)) continue;
    const key = `${label}|${normalizeLabel(parsed.data.sceneFunction)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    selected.push({ ...parsed.data, roleLabel: label, source: candidate.source });
  }
  if (selected.length <= MAX_BACKGROUND_SLOTS) return selected;
  const kept = selected.slice(0, MAX_BACKGROUND_SLOTS - 1);
  const overflow = selected.slice(MAX_BACKGROUND_SLOTS - 1);
  kept.push({
    roleLabel: OVERFLOW_LABEL,
    group: true,
    sceneFunction: compactJoin(
      overflow.map((item) => item.sceneFunction),
      1000,
    ),
    dialoguePurpose: compactJoin(
      overflow.map((item) => item.dialoguePurpose),
      1000,
    ),
    evidenceEntryIds: [...new Set(overflow.flatMap((item) => item.evidenceEntryIds))].slice(0, 10),
    source: overflow.some((item) => item.source === 'player') ? 'player' : 'director',
  });
  return kept;
}

export function buildEphemeralBackgroundNpcs(input: {
  sessionId: string;
  turnSequence: number;
  needs: Array<BackgroundNpcNeed & { source: 'player' | 'director' }>;
}): EphemeralBackgroundNpc[] {
  return input.needs.map((need, ordinal) => {
    const seed = `${input.sessionId}|${input.turnSequence}|${normalizeLabel(need.roleLabel)}|${ordinal}`;
    const digest = createHash('sha256').update(seed).digest('hex');
    return EphemeralBackgroundNpcSchema.parse({
      ...need,
      id: `npc-background:${digest.slice(0, 16)}`,
      performance: buildPerformance(need.roleLabel, digest, ordinal),
    });
  });
}

export function buildBackgroundFallbackCue(actor: EphemeralBackgroundNpc): NpcVoiceCue {
  return NpcVoiceCueSchema.parse({
    characterId: actor.id,
    immediateGoal: actor.dialoguePurpose,
    emotionalStance: actor.group
      ? '作为匿名群体保持有限而不完全一致的反应'
      : '保持与眼前场景相称的自然反应',
    relationshipStance: '仅按本轮陌生人或临时接触者关系回应，不建立长期关系',
    behaviorInstructions: actor.performance.behaviorAnchors.slice(0, 3),
    speechInstructions: [
      actor.performance.speechRegister,
      actor.performance.sentenceRhythm,
      `可自然使用职业词汇：${actor.performance.vocabularyMarkers.join('、')}`,
    ],
    distinctiveContrast: `${actor.roleLabel}以${actor.performance.sentenceRhythm}区别于其他在场人物`,
    avoid: actor.performance.forbiddenPatterns.slice(0, 5),
    relationshipIds: [],
    evidenceEntryIds: [`npc-background:${actor.id.replace('npc-background:', '')}`],
  });
}

export function isBackgroundCharacterId(id: string): boolean {
  return id.startsWith('npc-background:');
}

export function hasExplicitNameForRole(text: string, roleLabel: string): boolean {
  const escaped = roleLabel.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  return new RegExp(
    `(?:名叫|叫做|叫)\\s*[\\p{L}·]{2,30}[^。！？]{0,20}${escaped}|${escaped}[^。！？]{0,20}(?:名叫|叫做)\\s*[\\p{L}·]{2,30}`,
    'u',
  ).test(text);
}

export function isAllowedBackgroundRole(labelInput: string, knownNames: string[] = []): boolean {
  const label = normalizeLabel(labelInput);
  if (!label || label.length > 100 || /[·“”"'《》]/u.test(label)) return false;
  if (PROTECTED_ROLE_PATTERN.test(label)) return false;
  if (knownNames.some((name) => name && (label === name || label.includes(name)))) return false;
  return ROLE_LABEL_PATTERN.test(label);
}

function buildPerformance(
  roleLabel: string,
  digest: string,
  ordinal: number,
): CharacterPerformanceProfile {
  const index = (offset: number, length: number) =>
    (Number.parseInt(digest.slice(offset, offset + 4), 16) + ordinal) % length;
  const register = REGISTERS[index(0, REGISTERS.length)]!;
  const rhythm = RHYTHMS[ordinal % RHYTHMS.length]!;
  const action = ACTIONS[index(8, ACTIONS.length)]!;
  return {
    speechRegister: register,
    sentenceRhythm: rhythm,
    vocabularyMarkers: [roleLabel, '眼前情形'],
    verbalTics: [],
    behaviorAnchors: [action, '只承担当前场景作用，不主动成为剧情中心'],
    motivationAnchors: ['完成眼前职责或回应本轮询问'],
    forbiddenPatterns: [
      '不得获得姓名、秘密身世或长期动机',
      '不得承诺未来再次登场或建立关系数值',
      '不得使用现代网络流行语或镜像其他人物措辞',
    ],
    exampleLines: [],
  };
}

function normalizeLabel(value: string): string {
  return value
    .trim()
    .replace(/[，。！？；：,.!?;:]+$/u, '')
    .replace(/\s+/gu, ' ');
}

function compactJoin(values: string[], maxLength: number): string {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))]
    .join('；')
    .slice(0, maxLength);
}
