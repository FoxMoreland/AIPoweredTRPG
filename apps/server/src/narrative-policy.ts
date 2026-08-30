import {
  calculateNarrativeLengthTargets,
  NarrativeOutputPolicySchema,
  type NarrativeOutputPolicy,
  type TurnAttempt,
} from '@aipowered-trpg/domain';

export function freedomPolicy(mode: TurnAttempt['inputMode'], freedom: number): string {
  if (freedom <= 20)
    return mode === 'story'
      ? '从玩家描述的第一个事件开始，严格依照其剧情事实和顺序进行叙述，只补足连贯表达、感官细节与必要过渡，不新增后续事件。'
      : '只描写玩家输入的行动及其立即、必然的现场反应，不推动其他剧情线程，不追加新的事件或效果。';
  if (freedom <= 45)
    return mode === 'story'
      ? '从玩家描述的第一个事件开始，以全部玩家剧情为主体补足合理细节、对话和短过渡；完成后只写即时反应与自然收束，不增加独立后续节点。'
      : '描写行动、直接反应与短期效果，可补足在场人物的自然回应，但不主动推进无关剧情。';
  if (freedom <= 75)
    return mode === 'story'
      ? '从玩家描述的第一个事件开始完整呈现场景、对话和因果；覆盖全部玩家节点后最多增加一个直接引发的后续节点，不得改变核心走向。'
      : '在行动结果之后生成合理的连锁反应、在场人物回应和有限剧情进展，但必须与行动和当前场景直接相关。';
  return mode === 'story'
    ? '玩家提供的是必须先完整叙述的约束性剧情蓝本；完成全部玩家节点后，可主动补全大量场景细节、因果、人物反应和最多两个直接相关的后续节点，但所有发展必须服从正典、权威判定和玩家给出的核心走向。'
    : '可充分展开行动造成的事件、效果、人物反应与后续进展，但必须由本次行动自然引发、限于当前正典边界，且不得替主角作出新的关键选择。';
}

export function detailPolicy(detail: number): string {
  if (detail <= 20)
    return '采用高度统括的描写，压缩动作过程和过渡，只保留关键对话、结果与必要情绪，不展开感官细节。';
  if (detail <= 45) return '采用简洁描写，呈现主要动作、关键对话和结果，次要过程一笔带过。';
  if (detail <= 75)
    return '完整呈现场景、主要动作顺序、对话和情绪变化，细节服务于当前事件而不扩展事件范围。';
  return '精细展开环境、动作顺序、空间变化、神态、语气、感官、心理及必要的行政或调查过程；每类细节都应服务于当前事件，不得用重复表达凑字，也不得借细化创造新事件或推进更多剧情。';
}

export function storyContinuationPolicy(freedom: number): string {
  if (freedom <= 20) return '完整叙述玩家节点后立即自然收束，不得新增后续事件。';
  if (freedom <= 45) return '完整叙述玩家节点后只可补充即时反应与自然收束，不得增加独立后续节点。';
  if (freedom <= 75) return '完整叙述玩家节点后最多增加一个由其直接引发的后续节点。';
  return '完整叙述玩家节点后最多增加两个直接相关的后续节点，不得开启无关剧情线或替主角作关键选择。';
}

export function buildNarrativeOutputPolicy(
  mode: TurnAttempt['inputMode'],
  freedom: number,
  detail: number,
  configuredMaxTokens: number,
): NarrativeOutputPolicy {
  const lengths = calculateNarrativeLengthTargets(mode, freedom, detail);
  const requestedTokens = Math.max(512, Math.ceil(lengths.targetMaxChars * 1.8) + 512);
  return NarrativeOutputPolicySchema.parse({
    freedom,
    detail,
    ...lengths,
    maxOutputTokens: Math.max(1, Math.min(configuredMaxTokens, requestedTokens)),
    freedomInstruction: freedomPolicy(mode, freedom),
    detailInstruction: detailPolicy(detail),
  });
}

export function isLikelyTruncated(
  finishReason: string | null,
  text: string,
  effectiveMaxTokens: number,
): boolean {
  if (!['length', 'max_tokens', 'max_output_tokens'].includes(finishReason ?? '')) return false;
  const trimmed = text.trim();
  if (!trimmed) return true;
  return !/[。！？…”’）】]$/u.test(trimmed) || effectiveMaxTokens <= 512;
}
