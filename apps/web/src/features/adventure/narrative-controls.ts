import { calculateNarrativeLengthTargets, type PlayerInputMode } from '@aipowered-trpg/domain';

export interface NarrativeControls {
  freedom: number;
  detail: number;
}

export const DEFAULT_NARRATIVE_CONTROLS: NarrativeControls = { freedom: 50, detail: 50 };
const STORAGE_KEY = 'aipowered-trpg.narrative-controls.v1';
const EVENT_NAME = 'aipowered-trpg:narrative-controls';

export function loadNarrativeControls(
  sessionId: string,
  fallback: NarrativeControls = DEFAULT_NARRATIVE_CONTROLS,
): NarrativeControls {
  if (!sessionId) return fallback;
  try {
    const all = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<
      string,
      Partial<NarrativeControls>
    >;
    const value = all[sessionId];
    return {
      freedom: validAxis(value?.freedom) ? value.freedom : fallback.freedom,
      detail: validAxis(value?.detail) ? value.detail : fallback.detail,
    };
  } catch {
    return fallback;
  }
}

export function saveNarrativeControls(sessionId: string, controls: NarrativeControls): void {
  if (!sessionId) return;
  try {
    const all = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<
      string,
      NarrativeControls
    >;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...all, [sessionId]: controls }));
  } catch {
    // 浏览器拒绝本地存储时仍通过当前页面事件同步。
  }
  window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: { sessionId, controls } }));
}

export function subscribeNarrativeControls(
  listener: (sessionId: string, controls: NarrativeControls) => void,
): () => void {
  const onCustom = (event: Event) => {
    const detail = (event as CustomEvent).detail as
      { sessionId?: unknown; controls?: Partial<NarrativeControls> } | undefined;
    if (
      typeof detail?.sessionId === 'string' &&
      validAxis(detail.controls?.freedom) &&
      validAxis(detail.controls?.detail)
    )
      listener(detail.sessionId, {
        freedom: detail.controls.freedom,
        detail: detail.controls.detail,
      });
  };
  window.addEventListener(EVENT_NAME, onCustom);
  return () => window.removeEventListener(EVENT_NAME, onCustom);
}

export function narrativeLengthRange(mode: PlayerInputMode, freedom: number, detail: number) {
  const lengths = calculateNarrativeLengthTargets(mode, freedom, detail);
  return { min: lengths.targetMinChars, max: lengths.targetMaxChars };
}

/** 与服务端 narrative-policy 相同的字符→Token 预算公式，用于界面建议提示。 */
export function suggestedNarrativeTokens(mode: PlayerInputMode, freedom: number, detail: number) {
  const { max } = narrativeLengthRange(mode, freedom, detail);
  return Math.ceil((max * 1.8 + 512) / 128) * 128;
}

export function narrativeCombinationDescription(
  mode: PlayerInputMode,
  freedom: number,
  detail: number,
): string {
  const highFreedom = freedom >= 60;
  const highDetail = detail >= 60;
  if (!highFreedom && !highDetail)
    return mode === 'story'
      ? '从首个玩家剧情节点开始依序叙述，并用较简洁的方式自然收束。'
      : '严格跟随行动并快速概述，是最短的行动输出组合。';
  if (!highFreedom && highDetail)
    return mode === 'story'
      ? '完整细写全部玩家剧情节点，不增加独立后续事件。'
      : '严格沿用行动，不增加后续推进，但会把当前事件进行高密度细化。';
  if (highFreedom && !highDetail)
    return mode === 'story'
      ? '先概述全部玩家剧情节点，再推进直接相关的有限后续。'
      : '允许推进较长事件范围，并以时间跳跃和统括描写压缩过程。';
  return mode === 'story'
    ? '先完整细写全部玩家剧情节点，再按自由度推进直接相关的后续。'
    : '允许推进较多相关剧情，并完整细写过程、场景与人物反应。';
}

export function freedomDescription(mode: PlayerInputMode, freedom: number): string {
  if (freedom <= 20)
    return mode === 'story'
      ? '从你描述的第一个事件开始完整叙述，不主动增加后续事件。'
      : '只描写本次行动及立即反应，不推进其他剧情。';
  if (freedom <= 45)
    return mode === 'story'
      ? '完整叙述你的剧情，只补足对话、细节、即时反应和必要过渡。'
      : '补足行动的直接结果和在场人物的自然回应。';
  if (freedom <= 75)
    return mode === 'story'
      ? '先完整叙述你的全部剧情，再增加至多一个直接后续节点。'
      : '展开行动引发的连锁反应，并推进直接相关的剧情。';
  return mode === 'story'
    ? '先完整叙述你的全部剧情，再增加至多两个直接后续节点。'
    : '模型会充分展开行动产生的事件与效果，但不会替主角作出新的关键选择。';
}

export function detailDescription(detail: number): string {
  if (detail <= 20) return '高度统括，只保留关键对话、结果和必要情绪。';
  if (detail <= 45) return '简洁呈现主要动作和结果，次要过程一笔带过。';
  if (detail <= 75) return '完整呈现场景、动作顺序、对话和情绪变化。';
  return '精细展开环境、神态、语气、感官、心理和必要过程，但不增加剧情推进。';
}

function validAxis(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100;
}
