import { describe, expect, it } from 'vitest';

import {
  buildBackgroundFallbackCue,
  buildEphemeralBackgroundNpcs,
  hasExplicitNameForRole,
  isAllowedBackgroundRole,
  normalizeBackgroundNpcNeeds,
} from './background-npc.js';

const need = (roleLabel: string) => ({
  roleLabel,
  group: false,
  sceneFunction: `${roleLabel}负责眼前场景的一次回应`,
  dialoguePurpose: `回答主角对${roleLabel}的询问`,
  evidenceEntryIds: ['player-input-contract'],
});

describe('ephemeral background NPCs', () => {
  it('builds deterministic, distinguishable local voices without names', () => {
    const normalized = normalizeBackgroundNpcNeeds({
      playerNeeds: [need('门房'), need('侍者')],
    });
    const first = buildEphemeralBackgroundNpcs({
      sessionId: '00000000-0000-4000-8000-000000000001',
      turnSequence: 7,
      needs: normalized,
    });
    const retry = buildEphemeralBackgroundNpcs({
      sessionId: '00000000-0000-4000-8000-000000000001',
      turnSequence: 7,
      needs: normalized,
    });
    expect(retry).toEqual(first);
    expect(first.map((actor) => actor.id)).toHaveLength(2);
    expect(
      new Set(first.map((actor) => buildBackgroundFallbackCue(actor).distinctiveContrast)).size,
    ).toBe(2);
    expect(
      first.every((actor) =>
        actor.performance.forbiddenPatterns.some((item) => item.includes('姓名')),
      ),
    ).toBe(true);
  });

  it('rejects protected or named roles and merges overflow into a fourth group slot', () => {
    expect(isAllowedBackgroundRole('王室公主')).toBe(false);
    expect(isAllowedBackgroundRole('阿尔贝·杜兰')).toBe(false);
    expect(isAllowedBackgroundRole('门房')).toBe(true);
    expect(hasExplicitNameForRole('我向一个叫艾玛的门房询问。', '门房')).toBe(true);
    const normalized = normalizeBackgroundNpcNeeds({
      playerNeeds: [need('门房'), need('侍者'), need('围观学生'), need('车夫'), need('店员')],
    });
    expect(normalized).toHaveLength(4);
    expect(normalized[3]).toMatchObject({ roleLabel: '其他在场人员', group: true });
  });

  it('prioritizes player needs and removes duplicates and persistent characters', () => {
    const normalized = normalizeBackgroundNpcNeeds({
      playerNeeds: [need('门房')],
      directorNeeds: [need('门房'), need('侍者')],
      persistentLabels: ['侍者'],
    });
    expect(normalized).toEqual([{ ...need('门房'), source: 'player' }]);
  });
});
