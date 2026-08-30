import type {
  LocationReconciliationAnalysisResponse,
  LocationReconciliationCandidate,
} from '@aipowered-trpg/domain';

import { Button } from '../../components/ui/button';
import { ErrorPanel } from '../../components/ui/primitives';

interface ReconciliationBannerProps {
  candidates: LocationReconciliationCandidate[];
  analysis: LocationReconciliationAnalysisResponse | null;
  error: string | null;
  analyzing: boolean;
  confirming: boolean;
  onAnalyze: () => void;
  onConfirm: () => void;
}

export function ReconciliationBanner({
  candidates,
  analysis,
  error,
  analyzing,
  confirming,
  onAnalyze,
  onConfirm,
}: ReconciliationBannerProps) {
  if (candidates.length === 0) return null;
  const first = candidates[0];
  return (
    <section
      className="panel flex flex-wrap items-start justify-between gap-4 border-gold/30 p-4"
      aria-live="polite"
    >
      <div className="min-w-0 flex-1 space-y-1.5">
        <strong className="text-sm font-semibold text-ink">可能存在旧存档地点偏差</strong>
        <p className="text-sm leading-relaxed text-muted">
          最近正文提到了“{first?.candidateLocationName}
          ”，但权威状态仍在其他地点。 只有主动分析并确认后才会修正，不消耗游戏回合。
        </p>
        {analysis && (
          <p className="text-sm text-ink">
            分析结果：{analysis.rationale}
            {analysis.candidate
              ? `（置信度 ${Math.round(analysis.candidate.confidence * 100)}%）`
              : ''}
          </p>
        )}
        {error && <ErrorPanel message={error} />}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={onAnalyze} disabled={analyzing || confirming}>
          {analyzing ? '正在分析…' : '分析候选地点'}
        </Button>
        {analysis?.candidate && (
          <Button variant="primary" onClick={onConfirm} disabled={analyzing || confirming}>
            确认校准到“{analysis.candidate.candidateLocationName}”
          </Button>
        )}
      </div>
    </section>
  );
}
