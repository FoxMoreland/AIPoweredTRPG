import {
  ContextManifestSchema,
  NpcVoiceCueSchema,
  NpcVoicePlanSchema,
  SessionCharacterProfileSchema,
  type ActionResolution,
  type CampaignManifest,
  type ContextManifest,
  type EphemeralBackgroundNpc,
  type GameStateV4,
  type NpcVoiceConsistencyReport,
  type NpcVoicePlan,
  type SessionCharacterProfile,
} from '@aipowered-trpg/domain';
import {
  listCharacterEvents,
  listCharacterRelationships,
  listSessionCharacterProfiles,
  listWorldCharacters,
  type AppDatabase,
} from '@aipowered-trpg/database';
import { buildBackgroundFallbackCue } from './background-npc.js';

const MAX_STRICT_CHARACTERS = 8;
const MAX_BACKGROUND_CHARACTERS = 4;

export interface NpcVoiceContext {
  characterIds: string[];
  strictCharacterIds: string[];
  backgroundCharacterIds: string[];
  backgroundActors: EphemeralBackgroundNpc[];
  fallbackCues: NpcVoicePlan['cues'];
  relationshipIds: string[];
  internalCanon: string;
  safeEntries: ContextManifest['entries'];
}

export function buildNpcVoiceContext(
  database: AppDatabase,
  input: {
    state: GameStateV4;
    campaign: CampaignManifest;
    resolution: ActionResolution;
    pendingProfiles?: SessionCharacterProfile[];
    backgroundActors?: EphemeralBackgroundNpc[];
  },
): NpcVoiceContext {
  const profiles = new Map(
    listSessionCharacterProfiles(database, input.state.sessionId)
      .concat(input.pendingProfiles ?? [])
      .map((profile) => [profile.characterId, profile]),
  );
  for (const manifest of listWorldCharacters(database, input.state.worldRevisionId)) {
    if (profiles.has(manifest.characterId)) continue;
    profiles.set(
      manifest.characterId,
      SessionCharacterProfileSchema.parse({
        ...manifest,
        sessionId: input.state.sessionId,
        source: 'world',
        appearance: '',
        voice: '',
        habits: '',
        personality: '',
        abilities: [],
        flaws: [],
        motivations: [],
        privateBackground: '',
        plotFunction: manifest.publicSummary,
        recurrence: '',
        writingBoundaries: [],
        knownBy: [],
        createdTurn: 0,
        updatedTurn: 0,
        dedupeKey: `world:${manifest.characterId}`,
      }),
    );
  }
  const location = input.campaign.locations.find((item) => item.id === input.state.locationId);
  const sceneIds =
    input.state.activeSceneCharacterIds.length > 0
      ? input.state.activeSceneCharacterIds
      : (location?.defaultParticipantIds ?? []);
  const strictCharacterIds = [
    ...new Set([
      ...(input.pendingProfiles ?? []).map((profile) => profile.characterId),
      ...input.resolution.targetEntityIds,
      ...sceneIds,
    ]),
  ].filter((id) => id !== input.state.player.id && profiles.has(id));
  if (strictCharacterIds.length > MAX_STRICT_CHARACTERS)
    throw invalidPlan(
      `当前相关正式NPC超过${MAX_STRICT_CHARACTERS}人，无法安全生成逐人物表演计划。`,
    );
  const backgroundActors = (input.backgroundActors ?? []).slice(0, MAX_BACKGROUND_CHARACTERS);
  const backgroundCharacterIds = backgroundActors.map((actor) => actor.id);
  const characterIds = [...strictCharacterIds, ...backgroundCharacterIds];
  const relevantIds = new Set(strictCharacterIds);
  const relationships = listCharacterRelationships(database, input.state.sessionId, true).filter(
    (relationship) =>
      relevantIds.has(relationship.sourceCharacterId) ||
      relevantIds.has(relationship.targetCharacterId),
  );

  const safeEntries = [
    ...strictCharacterIds.map((characterId) => buildSafeNpcCanonEntry(profiles.get(characterId)!)),
    ...backgroundActors.map(buildSafeBackgroundEntry),
  ];

  const strictCanon = strictCharacterIds
    .map((characterId) => {
      const profile = profiles.get(characterId)!;
      const performance = normalizedPerformance(profile);
      const characterRelationships = relationships.filter(
        (relationship) =>
          relationship.sourceCharacterId === characterId ||
          relationship.targetCharacterId === characterId,
      );
      const events = listCharacterEvents(database, input.state.sessionId, characterId, true).slice(
        0,
        5,
      );
      return [
        `[npc-canon:${characterId}] ${profile.displayName}｜${profile.occupation}`,
        `人格：${profile.personality || profile.publicSummary}`,
        `语言：${performance.speechRegister}；${performance.sentenceRhythm}`,
        `词汇与口癖：${[...performance.vocabularyMarkers, ...performance.verbalTics].join('、') || '无固定项'}`,
        `行为：${performance.behaviorAnchors.join('；')}`,
        `动机：${performance.motivationAnchors.join('；') || profile.motivations.join('；')}`,
        `缺陷与边界：${[...profile.flaws, ...performance.forbiddenPatterns, ...profile.writingBoundaries].join('；')}`,
        `关系：${
          characterRelationships
            .map(
              (relationship) =>
                `${relationship.id}:${relationship.sourceCharacterId}→${relationship.targetCharacterId}/${relationship.kind}/亲近${relationship.closeness}/信任${relationship.trust}/紧张${relationship.tension}/影响${relationship.influence}/责任${relationship.responsibility}`,
            )
            .join('\n') || '无已确认关系'
        }`,
        `近期人物事件：${events.map((event) => `第${event.turnSequence}回合 ${event.summary}`).join('；') || '无'}`,
        `该角色已知事实：${(input.state.knowledgeByEntity[characterId] ?? []).join('；') || '仅可使用本轮可观察事实'}`,
      ].join('\n');
    })
    .join('\n\n');
  const backgroundCanon = backgroundActors
    .map((actor) =>
      [
        `[npc-background:${actor.id.replace('npc-background:', '')}] 匿名称谓：${actor.roleLabel}`,
        `本轮作用：${actor.sceneFunction}；对话目的：${actor.dialoguePurpose}`,
        `语言：${actor.performance.speechRegister}；${actor.performance.sentenceRhythm}`,
        `行为：${actor.performance.behaviorAnchors.join('；')}`,
        '边界：仅当前正式回合有效；不得命名、补写秘密背景、建立关系或承诺再次登场。',
      ].join('\n'),
    )
    .join('\n\n');
  const internalCanon = [strictCanon, backgroundCanon].filter(Boolean).join('\n\n');

  return {
    characterIds,
    strictCharacterIds,
    backgroundCharacterIds,
    backgroundActors,
    fallbackCues: backgroundActors.map(buildBackgroundFallbackCue),
    relationshipIds: relationships.map((relationship) => relationship.id),
    internalCanon,
    safeEntries,
  };
}

export function attachNpcContextEntries(
  context: ContextManifest,
  entries: ContextManifest['entries'],
): ContextManifest {
  const additions = entries.filter(
    (entry) => !context.entries.some((existing) => existing.id === entry.id),
  );
  const mandatoryTokens = context.entries
    .filter((entry) => entry.mandatory)
    .concat(additions)
    .reduce((sum, entry) => sum + entry.estimatedTokens, 0);
  if (mandatoryTokens > context.budgetTokens) {
    const error = new Error('人物正典超过模型上下文预算。');
    error.name = 'context_budget_exceeded';
    throw error;
  }
  const combined = [...context.entries, ...additions];
  let total = combined.reduce((sum, entry) => sum + entry.estimatedTokens, 0);
  const removable = combined
    .filter((entry) => !entry.mandatory)
    .sort((left, right) => {
      const weight = (source: ContextManifest['entries'][number]['source']) =>
        source === 'recent' || source === 'correspondence'
          ? 3
          : source === 'memory' || source === 'thread'
            ? 2
            : 1;
      return weight(left.source) - weight(right.source);
    });
  const removed = new Set<string>();
  for (const entry of removable) {
    if (total <= context.budgetTokens) break;
    removed.add(entry.id);
    total -= entry.estimatedTokens;
  }
  return ContextManifestSchema.parse({
    entries: combined.filter((entry) => !removed.has(entry.id)),
    estimatedTokens: total,
    budgetTokens: context.budgetTokens,
  });
}

export function attachNpcVoicePlan(
  context: ContextManifest,
  planInput: NpcVoicePlan,
): ContextManifest {
  const plan = NpcVoicePlanSchema.parse(planInput);
  const content = JSON.stringify(plan);
  return attachNpcContextEntries(context, [
    {
      id: 'npc-voice-plan',
      source: 'npc',
      reason: 'NPC专项模型确认的本轮表演计划',
      estimatedTokens: estimateTokens(content),
      mandatory: true,
      content,
    },
  ]);
}

export function validateNpcVoicePlan(
  planInput: { cues: NpcVoicePlan['cues'] },
  voiceContext: NpcVoiceContext,
  evidenceEntryIds: string[],
): NpcVoicePlan {
  const plan = { cues: planInput.cues.map((cue) => NpcVoiceCueSchema.parse(cue)) };
  const strict = new Set(voiceContext.strictCharacterIds);
  const background = new Set(voiceContext.backgroundCharacterIds);
  const allowed = new Set(voiceContext.characterIds);
  const seen = new Set<string>();
  const evidence = new Set(evidenceEntryIds);
  const relationships = new Set(voiceContext.relationshipIds);
  const accepted = new Map<string, NpcVoicePlan['cues'][number]>();
  const backgroundSignatures = new Set<string>();
  for (const cue of plan.cues) {
    if (!allowed.has(cue.characterId) || seen.has(cue.characterId)) continue;
    seen.add(cue.characterId);
    const evidenceValid = cue.evidenceEntryIds.every((id) => evidence.has(id));
    const relationshipsValid = cue.relationshipIds.every((id) => relationships.has(id));
    if (strict.has(cue.characterId)) {
      if (!evidenceValid) throw invalidPlan('正式人物表演计划引用了不存在的上下文证据。');
      if (!relationshipsValid) throw invalidPlan('正式人物表演计划引用了不存在的关系。');
      accepted.set(cue.characterId, cue);
      continue;
    }
    const ownEvidence = `npc-background:${cue.characterId.replace('npc-background:', '')}`;
    const signature = JSON.stringify([cue.speechInstructions, cue.distinctiveContrast]);
    if (
      background.has(cue.characterId) &&
      evidenceValid &&
      relationshipsValid &&
      cue.relationshipIds.length === 0 &&
      cue.evidenceEntryIds.includes(ownEvidence) &&
      !backgroundSignatures.has(signature)
    ) {
      accepted.set(cue.characterId, cue);
      backgroundSignatures.add(signature);
    }
  }
  const missingStrict = voiceContext.strictCharacterIds.filter((id) => !accepted.has(id));
  if (missingStrict.length > 0) throw invalidPlan('人物表演计划没有覆盖全部当前相关正式NPC。');
  for (const fallback of voiceContext.fallbackCues) {
    if (!accepted.has(fallback.characterId)) accepted.set(fallback.characterId, fallback);
  }
  return NpcVoicePlanSchema.parse({
    cues: voiceContext.characterIds.map((id) => accepted.get(id)).filter(Boolean),
  });
}

export function adjudicateNpcVoiceReport(
  report: NpcVoiceConsistencyReport,
  voiceContext: NpcVoiceContext,
  evidenceEntryIds: string[],
  narration: string,
) {
  const characters = new Set(voiceContext.characterIds);
  const evidence = new Set(evidenceEntryIds);
  const relationships = new Set(voiceContext.relationshipIds);
  return report.findings.filter(
    (finding) =>
      finding.characterIds.every((id) => characters.has(id)) &&
      finding.relationshipIds.every((id) => relationships.has(id)) &&
      finding.evidenceEntryIds.every((id) => evidence.has(id)) &&
      narration.includes(finding.narrationQuote),
  );
}

function normalizedPerformance(profile: SessionCharacterProfile) {
  if (profile.performance.behaviorAnchors.length > 0) return profile.performance;
  return {
    speechRegister: profile.voice || `${profile.occupation}的克制自然口吻`,
    sentenceRhythm: profile.voice || '保持稳定句式，不镜像其他人物措辞',
    vocabularyMarkers: [],
    verbalTics: [],
    behaviorAnchors: [profile.habits || profile.personality || profile.publicSummary],
    motivationAnchors:
      profile.motivations.length > 0 ? profile.motivations : [profile.plotFunction],
    forbiddenPatterns:
      profile.writingBoundaries.length > 0
        ? profile.writingBoundaries
        : ['不得脱离已确认身份和公开定位'],
    exampleLines: [],
  };
}

function buildSafeNpcCanonEntry(
  profile: SessionCharacterProfile,
): ContextManifest['entries'][number] {
  const performance = normalizedPerformance(profile);
  const content = [
    `人物：${profile.displayName}（${profile.characterId}）`,
    `身份：${profile.occupation}；公开定位：${profile.publicSummary}`,
    `语言层级：${performance.speechRegister}`,
    `句式节奏：${performance.sentenceRhythm}`,
    `标志词汇：${performance.vocabularyMarkers.join('、') || '无固定标志词'}`,
    `可选口癖：${performance.verbalTics.join('、') || '无；不得临时创造'}`,
    `行为锚点：${performance.behaviorAnchors.join('；')}`,
    `禁用表现：${performance.forbiddenPatterns.join('；')}`,
    `示例语感（不得逐句复读）：${performance.exampleLines.join(' / ') || '无'}`,
  ].join('\n');
  return {
    id: `npc-canon:${profile.characterId}`,
    source: 'npc',
    reason: '当前人物稳定语言与行为正典',
    estimatedTokens: estimateTokens(content),
    mandatory: true,
    content,
  };
}

function buildSafeBackgroundEntry(
  actor: EphemeralBackgroundNpc,
): ContextManifest['entries'][number] {
  const content = [
    `匿名背景人物：${actor.roleLabel}（${actor.id}）`,
    `场景作用：${actor.sceneFunction}`,
    `对话目的：${actor.dialoguePurpose}`,
    `语言层级：${actor.performance.speechRegister}`,
    `句式节奏：${actor.performance.sentenceRhythm}`,
    `行为锚点：${actor.performance.behaviorAnchors.join('；')}`,
    '仅限本轮：不得补姓名、长期动机、秘密背景、关系数值或未来剧情承诺。',
  ].join('\n');
  return {
    id: `npc-background:${actor.id.replace('npc-background:', '')}`,
    source: 'npc',
    reason: '本轮匿名背景人物的临时声纹与数据边界',
    estimatedTokens: estimateTokens(content),
    mandatory: true,
    content,
  };
}

function invalidPlan(message: string): Error {
  const error = new Error(message);
  error.name = 'npc_voice_invalid_plan';
  return error;
}

function estimateTokens(content: string): number {
  return Math.max(1, Math.ceil(content.length / 1.5));
}
