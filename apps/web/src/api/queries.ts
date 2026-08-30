import {
  HealthResponseSchema,
  NotificationListResponseSchema,
  SessionListResponseSchema,
} from '@aipowered-trpg/domain';
import { useQuery } from '@tanstack/react-query';

import { requestJson } from '../lib/api';

export function useHealthQuery(options: { refetchInterval?: number } = {}) {
  return useQuery({
    queryKey: ['health'],
    queryFn: () => requestJson('/api/v1/health', HealthResponseSchema),
    ...(options.refetchInterval === undefined ? {} : { refetchInterval: options.refetchInterval }),
  });
}

export function useSessionsQuery() {
  return useQuery({
    queryKey: ['sessions'],
    queryFn: () => requestJson('/api/v1/sessions', SessionListResponseSchema),
  });
}

export function useNotificationsQuery(
  sessionId: string | null | undefined,
  intervalMs: number | false = 5000,
) {
  return useQuery({
    queryKey: ['sessions', sessionId, 'notifications'],
    queryFn: () =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/notifications`,
        NotificationListResponseSchema,
      ),
    enabled: Boolean(sessionId),
    ...(intervalMs === false ? {} : { refetchInterval: intervalMs }),
  });
}
