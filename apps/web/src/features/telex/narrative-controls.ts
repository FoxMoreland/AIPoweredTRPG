import { calculateNarrativeLengthTargets, type PlayerInputMode } from '@aipowered-trpg/domain';

/**
 * 叙事控制项的本地持久化与跨页面同步。
 * 存储键与事件名和旧版前端一致，保证电报页与冒险页共享同一份自由度/细节度设置。
 */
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

function validAxis(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100;
}
