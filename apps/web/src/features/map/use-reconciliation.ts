import type { LocationReconciliationAnalysisResponse } from '@aipowered-trpg/domain';
import { useState } from 'react';

import { errorMessage } from '../../lib/api';
import {
  useAnalyzeReconciliationMutation,
  useConfirmReconciliationMutation,
  useReconciliationQuery,
} from './api';

export function useReconciliation(sessionId: string | null) {
  const query = useReconciliationQuery(sessionId);
  const analyzeMutation = useAnalyzeReconciliationMutation(sessionId);
  const confirmMutation = useConfirmReconciliationMutation(sessionId);
  const [analysis, setAnalysis] = useState<LocationReconciliationAnalysisResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  function analyze() {
    setError(null);
    analyzeMutation.mutate(undefined, {
      onSuccess: (result) => setAnalysis(result),
      onError: (mutationError) => setError(errorMessage(mutationError)),
    });
  }

  function confirm() {
    if (!analysis?.candidate) return;
    setError(null);
    confirmMutation.mutate(analysis.candidate, {
      onSuccess: () => setAnalysis(null),
      onError: (mutationError) => setError(errorMessage(mutationError)),
    });
  }

  function reset() {
    setAnalysis(null);
    setError(null);
  }

  return {
    candidates: query.data?.candidates ?? [],
    analysis,
    error,
    analyzing: analyzeMutation.isPending,
    confirming: confirmMutation.isPending,
    queryErrorMessage: query.isError ? errorMessage(query.error) : null,
    analyze,
    confirm,
    reset,
  };
}
