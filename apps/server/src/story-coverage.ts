import {
  StoryCoverageReportSchema,
  type StoryCoverageAssessment,
  type StoryCoverageReport,
  type StoryNarrationContract,
} from '@aipowered-trpg/domain';

export type StoryCoverageRisk = 'high' | 'medium' | 'low';

export interface StoryCoverageValidation {
  assessments: StoryCoverageAssessment[];
  hardMissing: StoryNarrationContract['requiredBeats'];
  advisoryMissing: StoryNarrationContract['requiredBeats'];
}

export function storyBeatRisk(
  kind: StoryNarrationContract['requiredBeats'][number]['kind'],
  description: string,
): StoryCoverageRisk {
  if (kind === 'movement' || kind === 'immediate_result' || kind === 'entity_introduction')
    return 'high';
  if (
    /(?:拿起|放下|想了想|思考|微笑|笑了|点头|摇头|坐下|站起|看了看|望向|喝了|吃了|叹气)/u.test(
      description,
    ) &&
    !/(?:承诺|答应|决定|选择|拒绝|接受|交付|签署|改变|离开|进入|完成|约定|必须|不能)/u.test(
      description,
    )
  )
    return 'low';
  if (kind === 'public_event') return 'high';
  if (kind === 'plot_direction') return 'medium';
  if (
    /(?:承诺|答应|决定|选择|拒绝|接受|交付|签署|改变|离开|进入|完成|约定|必须|不能)/u.test(
      description,
    )
  )
    return 'high';
  return 'low';
}

export function validateStoryCoverage(
  raw: StoryCoverageReport,
  contract: StoryNarrationContract | null,
  playerText: string,
  narration: string,
): StoryCoverageValidation {
  if (!contract) return { assessments: [], hardMissing: [], advisoryMissing: [] };
  const parsed = StoryCoverageReportSchema.parse(raw);
  const byIndex = new Map(parsed.assessments.map((item) => [item.declarationIndex, item]));
  const assessments: StoryCoverageAssessment[] = [];
  const hardMissing: StoryNarrationContract['requiredBeats'] = [];
  const advisoryMissing: StoryNarrationContract['requiredBeats'] = [];
  let previousHighPosition = -1;

  for (const beat of contract.requiredBeats) {
    const inferredRisk = storyBeatRisk(beat.kind, beat.description);
    const risk = beat.risk === 'low' ? inferredRisk : beat.risk;
    const candidate = byIndex.get(beat.declarationIndex);
    const quote = candidate?.narrationQuote ?? null;
    const quoteValid = Boolean(quote && containsText(narration, quote));
    const evidenceValid = (candidate?.evidenceQuotes ?? []).some(
      (item) => containsText(narration, item) || containsText(playerText, item),
    );
    let status = candidate?.status ?? 'uncertain';
    let confidence = candidate?.confidence ?? 0;
    if ((status === 'exact' || status === 'semantic') && !quoteValid && !evidenceValid) {
      status = 'uncertain';
      confidence = 0;
    }
    const position = quoteValid && quote ? normalized(narration).indexOf(normalized(quote)) : -1;
    if (risk === 'high' && status !== 'missing' && status !== 'uncertain') {
      if (position < 0 || position <= previousHighPosition) {
        status = 'uncertain';
        confidence = 0;
      } else previousHighPosition = position;
    }
    const assessment = {
      declarationIndex: beat.declarationIndex,
      status,
      risk,
      narrationQuote: quote,
      evidenceQuotes: candidate?.evidenceQuotes ?? [],
      confidence,
      rationale: candidate?.rationale ?? '',
    } satisfies StoryCoverageAssessment;
    assessments.push(assessment);
    if (risk === 'high' && (status === 'missing' || status === 'uncertain') && confidence >= 0.8)
      hardMissing.push({ ...beat, risk });
    else if (status === 'missing' || status === 'uncertain')
      advisoryMissing.push({ ...beat, risk });
  }
  return { assessments, hardMissing, advisoryMissing };
}

export function containsText(text: string, quote: string): boolean {
  const haystack = normalized(text);
  const needle = normalized(quote);
  return needle.length > 0 && haystack.includes(needle);
}

function normalized(value: string): string {
  return value
    .normalize('NFKC')
    .replaceAll(/[\s\u3000]+/gu, '')
    .replaceAll(/[“”"'‘’、，。！？；：（）()【】［］「」]/gu, '');
}
