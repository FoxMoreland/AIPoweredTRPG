import { describe, expect, it } from 'vitest';

import { adjudicateContinuityReport } from './continuity.js';

describe('player-led continuity evidence', () => {
  it('does not allow ordinary lore or story opportunities to block free exploration', () => {
    const narration = '夏薇尔暂时离开入席流程，转而前往校园。';
    const report = {
      findings: [
        {
          category: 'canonical_contradiction' as const,
          message: '偏离当前主线。',
          narrationQuote: narration,
          evidenceEntryIds: ['lore:campaign', 'story-opportunities'],
        },
      ],
      storyCoverage: [],
      knowledgeEvents: [],
    };
    expect(
      adjudicateContinuityReport(
        report,
        [
          { id: 'lore:campaign', source: 'lore' },
          { id: 'story-opportunities', source: 'director' },
        ],
        narration,
      ),
    ).toEqual([]);
  });

  it('still accepts an established-fact contradiction with exact evidence', () => {
    const narration = '六席只是普通家庭女仆。';
    const finding = {
      category: 'canonical_contradiction' as const,
      message: '违背已经确认的制度事实。',
      narrationQuote: narration,
      evidenceEntryIds: ['canonical-facts'],
    };
    expect(
      adjudicateContinuityReport(
        { findings: [finding], storyCoverage: [], knowledgeEvents: [] },
        [{ id: 'canonical-facts', source: 'rule' }],
        narration,
      ),
    ).toEqual([finding]);
  });
});
