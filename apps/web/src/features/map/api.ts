import {
  LocationReconciliationAnalysisResponseSchema,
  LocationReconciliationListResponseSchema,
  PlayerMapResponseSchema,
  type LocationReconciliationCandidate,
} from '@aipowered-trpg/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { requestJson, requestOk } from '../../lib/api';

export function useMapQuery(sessionId: string | null) {
  return useQuery({
    queryKey: ['sessions', sessionId, 'map'],
    enabled: Boolean(sessionId),
    queryFn: () =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/map`,
        PlayerMapResponseSchema,
      ),
  });
}

export function useReconciliationQuery(sessionId: string | null) {
  return useQuery({
    queryKey: ['sessions', sessionId, 'location-reconciliation'],
    enabled: Boolean(sessionId),
    queryFn: () =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/location-reconciliation`,
        LocationReconciliationListResponseSchema,
      ),
  });
}

export function useAnalyzeReconciliationMutation(sessionId: string | null) {
  return useMutation({
    mutationFn: () =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/location-reconciliation/analyze`,
        LocationReconciliationAnalysisResponseSchema,
        { method: 'POST' },
      ),
  });
}

export function useConfirmReconciliationMutation(sessionId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (candidate: LocationReconciliationCandidate) =>
      requestOk(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/location-reconciliation/confirm`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(candidate),
        },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sessions', sessionId, 'map'] });
      void queryClient.invalidateQueries({
        queryKey: ['sessions', sessionId, 'location-reconciliation'],
      });
    },
  });
}
