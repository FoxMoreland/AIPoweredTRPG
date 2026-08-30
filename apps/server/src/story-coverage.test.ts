import { describe, expect, it } from 'vitest';

import { StoryNarrationContractSchema } from '@aipowered-trpg/domain';

import { storyBeatRisk, validateStoryCoverage } from './story-coverage.js';

function contract(
  beats: Array<{
    declarationIndex: number;
    kind: 'character_action' | 'movement';
    description: string;
  }>,
) {
  return StoryNarrationContractSchema.parse({
    sourceText: '玩家剧情',
    requiredBeats: beats,
    excludedBeats: [],
    continuationPolicy: '允许自然收束。',
  });
}

describe('story coverage adjudication', () => {
  it('classifies ordinary actions as low risk and movement as high risk', () => {
    expect(storyBeatRisk('character_action', '夏薇尔重新拿起勺子')).toBe('low');
    expect(storyBeatRisk('public_event', '夏薇尔想了想')).toBe('low');
    expect(storyBeatRisk('movement', '夏薇尔前往办公室')).toBe('high');
    expect(storyBeatRisk('character_action', '夏薇尔答应下周提交文件')).toBe('high');
  });

  it('accepts semantic coverage with a valid body quote', () => {
    const result = validateStoryCoverage(
      {
        assessments: [
          {
            declarationIndex: 0,
            status: 'semantic',
            risk: 'low',
            narrationQuote: '她重新拿起勺子',
            evidenceQuotes: [],
            confidence: 0.92,
            rationale: '主语省略但动作一致。',
          },
        ],
      },
      contract([
        { declarationIndex: 0, kind: 'character_action', description: '夏薇尔重新拿起勺子' },
      ]),
      '夏薇尔重新拿起勺子。',
      '她重新拿起勺子，安静地继续用餐。',
    );
    expect(result.hardMissing).toHaveLength(0);
    expect(result.advisoryMissing).toHaveLength(0);
  });

  it('does not block omitted low-risk actions', () => {
    const result = validateStoryCoverage(
      { assessments: [] },
      contract([{ declarationIndex: 0, kind: 'character_action', description: '夏薇尔想了想' }]),
      '夏薇尔想了想。',
      '屋内的钟声打断了沉默。',
    );
    expect(result.hardMissing).toHaveLength(0);
    expect(result.advisoryMissing).toHaveLength(1);
  });

  it('blocks only a high-risk omission with strong model confidence', () => {
    const result = validateStoryCoverage(
      {
        assessments: [
          {
            declarationIndex: 0,
            status: 'missing',
            risk: 'high',
            narrationQuote: null,
            evidenceQuotes: [],
            confidence: 0.9,
            rationale: '正文没有写出移动。',
          },
        ],
      },
      contract([{ declarationIndex: 0, kind: 'movement', description: '夏薇尔前往办公室' }]),
      '夏薇尔前往办公室。',
      '她仍坐在原处，等待下一步安排。',
    );
    expect(result.hardMissing.map((beat) => beat.description)).toEqual(['夏薇尔前往办公室']);
  });

  it('downgrades invalid evidence instead of blocking', () => {
    const result = validateStoryCoverage(
      {
        assessments: [
          {
            declarationIndex: 0,
            status: 'semantic',
            risk: 'high',
            narrationQuote: '模型臆造的引文',
            evidenceQuotes: [],
            confidence: 0.99,
            rationale: '无效证据。',
          },
        ],
      },
      contract([{ declarationIndex: 0, kind: 'movement', description: '夏薇尔前往办公室' }]),
      '夏薇尔前往办公室。',
      '她在原地整理文件。',
    );
    expect(result.hardMissing).toHaveLength(0);
  });
});
