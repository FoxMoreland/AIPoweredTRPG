// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_NARRATIVE_CONTROLS,
  detailDescription,
  freedomDescription,
  loadNarrativeControls,
  narrativeCombinationDescription,
  narrativeLengthRange,
  saveNarrativeControls,
  subscribeNarrativeControls,
} from './narrative-controls.js';

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('narrative controls', () => {
  it('uses the shared mode-specific low, default and high length curves', () => {
    expect(narrativeLengthRange('story', 0, 0)).toEqual({ min: 600, max: 850 });
    expect(narrativeLengthRange('story', 50, 50)).toEqual({ min: 950, max: 1300 });
    expect(narrativeLengthRange('story', 100, 100)).toEqual({ min: 1600, max: 2300 });
    expect(narrativeLengthRange('action', 0, 0)).toEqual({ min: 450, max: 600 });
    expect(narrativeLengthRange('action', 50, 50)).toEqual({ min: 700, max: 950 });
    expect(narrativeLengthRange('action', 100, 100)).toEqual({ min: 1200, max: 1700 });
  });

  it('describes story input as material to narrate before any continuation', () => {
    expect(narrativeCombinationDescription('story', 20, 90)).toContain('全部玩家剧情节点');
    expect(narrativeCombinationDescription('story', 90, 90)).toContain('再按自由度推进');
    expect(narrativeCombinationDescription('action', 90, 90)).not.toContain('玩家剧情节点');
  });

  it('describes freedom and detail bands for both input modes', () => {
    expect(freedomDescription('story', 20)).toContain('不主动增加后续事件');
    expect(freedomDescription('action', 75)).toContain('连锁反应');
    expect(freedomDescription('action', 90)).not.toContain('第三人称');
    expect(detailDescription(20)).toContain('高度统括');
    expect(detailDescription(65)).toContain('完整呈现');
    expect(detailDescription(90)).toContain('精细展开');
  });

  it('persists per-save controls and ignores invalid values', () => {
    const sessionId = '22222222-2222-4222-8222-222222222222';
    expect(loadNarrativeControls(sessionId)).toEqual(DEFAULT_NARRATIVE_CONTROLS);

    saveNarrativeControls(sessionId, { freedom: 85, detail: 90 });
    expect(loadNarrativeControls(sessionId)).toEqual({ freedom: 85, detail: 90 });
    expect(loadNarrativeControls('33333333-3333-4333-8333-333333333333')).toEqual(
      DEFAULT_NARRATIVE_CONTROLS,
    );

    window.localStorage.setItem(
      'aipowered-trpg.narrative-controls.v1',
      JSON.stringify({
        [sessionId]: { freedom: 130, detail: 'high' },
      }),
    );
    expect(loadNarrativeControls(sessionId)).toEqual(DEFAULT_NARRATIVE_CONTROLS);

    window.localStorage.setItem('aipowered-trpg.narrative-controls.v1', 'not-json');
    expect(loadNarrativeControls(sessionId)).toEqual(DEFAULT_NARRATIVE_CONTROLS);

    expect(loadNarrativeControls('', { freedom: 10, detail: 20 })).toEqual({
      freedom: 10,
      detail: 20,
    });
  });

  it('broadcasts control changes through the custom event only for valid payloads', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeNarrativeControls(listener);

    saveNarrativeControls('44444444-4444-4444-8444-444444444444', { freedom: 40, detail: 55 });
    expect(listener).toHaveBeenCalledWith('44444444-4444-4444-8444-444444444444', {
      freedom: 40,
      detail: 55,
    });

    window.dispatchEvent(
      new CustomEvent('aipowered-trpg:narrative-controls', {
        detail: { sessionId: 'session-2', controls: { freedom: 101, detail: 10 } },
      }),
    );
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    saveNarrativeControls('44444444-4444-4444-8444-444444444444', { freedom: 0, detail: 0 });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
