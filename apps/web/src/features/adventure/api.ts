import {
  AttemptRecoverySchema,
  BlockedContinuityDraftResponseSchema,
  CampaignListResponseSchema,
  CurrentNarrativeResponseSchema,
  ModelEndpointConsentStatusSchema,
  ModelProfileListResponseSchema,
  PlayerSessionStateSchema,
  SaveImportResultSchema,
  SessionListResponseSchema,
  TurnAttemptAcceptedSchema,
  TurnAttemptDiagnosticsResponseSchema,
  TurnAttemptSchema,
  TurnListResponseSchema,
  UndoSessionResultSchema,
  type PlayerInputMode,
  type PlayerSessionState,
  type SaveImportResult,
  type TurnAttempt,
  type UndoAvailability,
  type UndoSessionResult,
} from '@aipowered-trpg/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult } from '@tanstack/react-query';

import { requestJson, requestOk, responseProblemMessage } from '../../lib/api';

export type CurrentNarrativeResponse = {
  turn: ReturnType<typeof CurrentNarrativeResponseSchema.parse>['turn'];
  correspondenceEvents: ReturnType<
    typeof CurrentNarrativeResponseSchema.parse
  >['correspondenceEvents'];
  undoAvailability: UndoAvailability;
};
export type SubmitTurnPayload = {
  text: string;
  inputMode: PlayerInputMode;
  freedom: number;
  detail: number;
};

export const TERMINAL_ATTEMPT_STATUSES = new Set<TurnAttempt['status']>([
  'completed',
  'rejected',
  'clarification_required',
  'retryable_failed',
  'stale',
  'cancelled',
]);

export const NO_UNDO_AVAILABILITY: UndoAvailability = {
  available: false,
  kind: null,
  resultId: null,
  targetSequence: null,
  reason: '当前没有可撤销结果。',
};

const JSON_HEADERS = { 'content-type': 'application/json' };

export const adventureKeys = {
  sessions: ['sessions'] as const,
  sessionDetail: (sessionId: string) => ['sessions', sessionId] as const,
  currentNarrative: (sessionId: string) => ['sessions', sessionId, 'current-narrative'] as const,
  turnAttempt: (sessionId: string, attemptId: string) =>
    ['sessions', sessionId, 'action-attempts', attemptId] as const,
  attemptDiagnostics: (sessionId: string, attemptId: string) =>
    ['sessions', sessionId, 'action-attempts', attemptId, 'diagnostics'] as const,
  continuityDraft: (sessionId: string, attemptId: string) =>
    ['sessions', sessionId, 'action-attempts', attemptId, 'continuity-draft'] as const,
  recovery: (sessionId: string, attemptId: string) =>
    ['sessions', sessionId, 'action-attempts', attemptId, 'recovery'] as const,
};

export function invalidateSessionQueries(
  client: ReturnType<typeof useQueryClient>,
  sessionId: string,
  includeList = true,
) {
  void client.invalidateQueries({ queryKey: adventureKeys.sessionDetail(sessionId) });
  void client.invalidateQueries({ queryKey: adventureKeys.currentNarrative(sessionId) });
  if (includeList) void client.invalidateQueries({ queryKey: adventureKeys.sessions });
}

export function useSessionListQuery() {
  return useQuery({
    queryKey: adventureKeys.sessions,
    queryFn: () => requestJson('/api/v1/sessions', SessionListResponseSchema),
  });
}

export function useCampaignListQuery() {
  return useQuery({
    queryKey: ['campaigns'],
    queryFn: () => requestJson('/api/v1/campaigns', CampaignListResponseSchema),
  });
}

export function useModelProfileListQuery() {
  return useQuery({
    queryKey: ['model-profiles'],
    queryFn: () => requestJson('/api/v1/model-profiles', ModelProfileListResponseSchema),
  });
}

export function useSessionDetailQuery(sessionId: string | null) {
  return useQuery({
    queryKey: adventureKeys.sessionDetail(sessionId ?? 'none'),
    queryFn: () =>
      requestJson(`/api/v1/sessions/${encodeURIComponent(sessionId!)}`, PlayerSessionStateSchema),
    enabled: Boolean(sessionId),
  });
}

export function useCurrentNarrativeQuery(sessionId: string | null) {
  return useQuery({
    queryKey: adventureKeys.currentNarrative(sessionId ?? 'none'),
    queryFn: async (): Promise<CurrentNarrativeResponse> => {
      const target = sessionId!;
      try {
        return await requestJson(
          `/api/v1/sessions/${encodeURIComponent(target)}/current-narrative`,
          CurrentNarrativeResponseSchema,
        );
      } catch {
        const legacy = await requestJson(
          `/api/v1/sessions/${encodeURIComponent(target)}/turns?limit=100`,
          TurnListResponseSchema,
        );
        return {
          turn: legacy.turns.at(-1) ?? null,
          correspondenceEvents: [],
          undoAvailability: NO_UNDO_AVAILABILITY,
        };
      }
    },
    enabled: Boolean(sessionId),
  });
}

/** 轮询回合尝试；仅在尝试尚未进入终态时按 600ms 间隔刷新。pollToken 用于重试同一尝试时避开旧的终态缓存。 */
export function useTurnAttemptQuery(
  sessionId: string | null,
  attemptId: string | null,
  pollToken: number,
) {
  return useQuery({
    queryKey: [...adventureKeys.turnAttempt(sessionId ?? 'none', attemptId ?? 'none'), pollToken],
    queryFn: () =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/action-attempts/${encodeURIComponent(attemptId!)}`,
        TurnAttemptSchema,
      ),
    enabled: Boolean(sessionId && attemptId),
    refetchInterval: (query) => {
      const data = query.state.data;
      return data && TERMINAL_ATTEMPT_STATUSES.has(data.status) ? false : 600;
    },
  });
}

export function useAttemptDiagnosticsQuery(
  sessionId: string | null,
  attemptId: string | null,
  enabled: boolean,
) {
  return useQuery({
    queryKey: adventureKeys.attemptDiagnostics(sessionId ?? 'none', attemptId ?? 'none'),
    queryFn: () =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/action-attempts/${encodeURIComponent(attemptId!)}/diagnostics`,
        TurnAttemptDiagnosticsResponseSchema,
      ),
    enabled: enabled && Boolean(sessionId && attemptId),
  });
}

export function useContinuityDraftQuery(
  sessionId: string | null,
  attemptId: string | null,
  enabled: boolean,
) {
  return useQuery({
    queryKey: adventureKeys.continuityDraft(sessionId ?? 'none', attemptId ?? 'none'),
    queryFn: () =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/action-attempts/${encodeURIComponent(attemptId!)}/continuity-draft`,
        BlockedContinuityDraftResponseSchema,
      ),
    enabled: enabled && Boolean(sessionId && attemptId),
  });
}

export function useAttemptRecoveryQuery(
  sessionId: string | null,
  attemptId: string | null,
  enabled: boolean,
) {
  return useQuery({
    queryKey: adventureKeys.recovery(sessionId ?? 'none', attemptId ?? 'none'),
    queryFn: () =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/action-attempts/${encodeURIComponent(attemptId!)}/recovery`,
        AttemptRecoverySchema,
      ),
    enabled: enabled && Boolean(sessionId && attemptId),
  });
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

export type CreateSessionInput = { title: string; campaignId: string; modelProfileId: string };

export function useCreateSessionMutation(): UseMutationResult<
  PlayerSessionState,
  Error,
  CreateSessionInput
> {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateSessionInput) =>
      requestJson('/api/v1/sessions', PlayerSessionStateSchema, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify(input),
      }),
    onSuccess: () => void client.invalidateQueries({ queryKey: adventureKeys.sessions }),
  });
}

export function useRenameSessionMutation(): UseMutationResult<
  PlayerSessionState,
  Error,
  { sessionId: string; title: string }
> {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, title }) =>
      requestJson(`/api/v1/sessions/${encodeURIComponent(sessionId)}`, PlayerSessionStateSchema, {
        method: 'PATCH',
        headers: JSON_HEADERS,
        body: JSON.stringify({ title }),
      }),
    onSuccess: (updated) => {
      void client.invalidateQueries({ queryKey: adventureKeys.sessionDetail(updated.id) });
      void client.invalidateQueries({ queryKey: adventureKeys.sessions });
    },
  });
}

export function useChangeSessionProfileMutation(): UseMutationResult<
  PlayerSessionState,
  Error,
  { sessionId: string; modelProfileId: string }
> {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, modelProfileId }) =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/model-profile`,
        PlayerSessionStateSchema,
        {
          method: 'PUT',
          headers: JSON_HEADERS,
          body: JSON.stringify({ modelProfileId }),
        },
      ),
    onSuccess: (updated) => {
      void client.invalidateQueries({ queryKey: adventureKeys.sessionDetail(updated.id) });
      void client.invalidateQueries({ queryKey: adventureKeys.sessions });
    },
  });
}

export function useDuplicateSessionMutation(): UseMutationResult<
  SaveImportResult,
  Error,
  { sessionId: string; title: string }
> {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, title }) =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/duplicate`,
        SaveImportResultSchema,
        { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ title }) },
      ),
    onSuccess: () => void client.invalidateQueries({ queryKey: adventureKeys.sessions }),
  });
}

export function useDeleteSessionMutation(): UseMutationResult<void, Error, string> {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) =>
      requestOk(`/api/v1/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' }),
    onSuccess: (_result, sessionId) => {
      client.removeQueries({ queryKey: adventureKeys.sessionDetail(sessionId) });
      client.removeQueries({ queryKey: adventureKeys.currentNarrative(sessionId) });
      void client.invalidateQueries({ queryKey: adventureKeys.sessions });
    },
  });
}

export function useImportSessionMutation(): UseMutationResult<
  SaveImportResult,
  Error,
  { archive: unknown }
> {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ archive }) =>
      requestJson('/api/v1/sessions/import', SaveImportResultSchema, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify(archive),
      }),
    onSuccess: () => void client.invalidateQueries({ queryKey: adventureKeys.sessions }),
  });
}

export function useSubmitActionMutation(): UseMutationResult<
  { attemptId: string },
  Error,
  { sessionId: string; payload: SubmitTurnPayload & { idempotencyKey: string } }
> {
  return useMutation({
    mutationFn: ({ sessionId, payload }) =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/actions`,
        TurnAttemptAcceptedSchema,
        { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(payload) },
      ),
  });
}

export function useRetryAttemptMutation(): UseMutationResult<
  { attemptId: string },
  Error,
  { sessionId: string; attemptId: string }
> {
  return useMutation({
    mutationFn: ({ sessionId, attemptId }) =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/action-attempts/${encodeURIComponent(attemptId)}/retry`,
        TurnAttemptAcceptedSchema,
        { method: 'POST' },
      ),
  });
}

export function useCancelAttemptMutation(): UseMutationResult<
  { attemptId: string; status: TurnAttempt['status'] },
  Error,
  { sessionId: string; attemptId: string }
> {
  return useMutation({
    mutationFn: ({ sessionId, attemptId }) =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/action-attempts/${encodeURIComponent(attemptId)}/cancel`,
        TurnAttemptAcceptedSchema,
        { method: 'POST' },
      ),
  });
}

export function useExtendAttemptMutation(): UseMutationResult<
  { attemptId: string; status: TurnAttempt['status'] },
  Error,
  { sessionId: string; attemptId: string }
> {
  return useMutation({
    mutationFn: ({ sessionId, attemptId }) =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/action-attempts/${encodeURIComponent(attemptId)}/extend`,
        TurnAttemptAcceptedSchema,
        { method: 'POST' },
      ),
  });
}

export function useResumeAttemptMutation(): UseMutationResult<
  { attemptId: string },
  Error,
  {
    sessionId: string;
    attemptId: string;
    strategy: 'primary' | 'fallback';
    expectedFailureId: string;
  }
> {
  return useMutation({
    mutationFn: ({ sessionId, attemptId, strategy, expectedFailureId }) =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/action-attempts/${encodeURIComponent(attemptId)}/resume`,
        TurnAttemptAcceptedSchema,
        {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({ strategy, expectedFailureId }),
        },
      ),
  });
}

export function useRestartAttemptMutation(): UseMutationResult<
  { attemptId: string },
  Error,
  { sessionId: string; attemptId: string; payload: SubmitTurnPayload & { idempotencyKey: string } }
> {
  return useMutation({
    mutationFn: ({ sessionId, attemptId, payload }) =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/action-attempts/${encodeURIComponent(attemptId)}/restart`,
        TurnAttemptAcceptedSchema,
        { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(payload) },
      ),
  });
}

export function useRegenerateTurnMutation(): UseMutationResult<
  { attemptId: string },
  Error,
  { sessionId: string; turnId: string; payload: SubmitTurnPayload }
> {
  return useMutation({
    mutationFn: ({ sessionId, turnId, payload }) =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/turns/${encodeURIComponent(turnId)}/regenerate`,
        TurnAttemptAcceptedSchema,
        { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(payload) },
      ),
  });
}

export function useUndoSessionMutation(): UseMutationResult<
  UndoSessionResult,
  Error,
  {
    sessionId: string;
    expectedRevision: number;
    resultType: 'formal_turn' | 'failed_attempt';
    resultId: string;
  }
> {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ sessionId, ...payload }) =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/undo`,
        UndoSessionResultSchema,
        {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({ ...payload, idempotencyKey: crypto.randomUUID() }),
        },
      ),
    onSuccess: (_result, variables) => invalidateSessionQueries(client, variables.sessionId),
  });
}

// ---------------------------------------------------------------------------
// 非受控操作：端点授权确认与存档导出
// ---------------------------------------------------------------------------

export async function ensureProfileConsent(profileId: string): Promise<boolean> {
  const status = await requestJson(
    `/api/v1/model-profiles/${encodeURIComponent(profileId)}/consent`,
    ModelEndpointConsentStatusSchema,
  );
  if (!status.required) return true;
  const accepted = window.confirm(
    `游戏会把当前回合所需的最小剧情上下文发送到以下模型端点：\n\n${status.endpoints.join('\n')}\n\n是否允许这套方案在主动游玩时使用这些端点？`,
  );
  if (!accepted) return false;
  await requestJson(
    `/api/v1/model-profiles/${encodeURIComponent(profileId)}/consent`,
    ModelEndpointConsentStatusSchema,
    {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ endpointFingerprint: status.endpointFingerprint, accepted: true }),
    },
  );
  return true;
}

export async function exportSessionSave(sessionId: string): Promise<void> {
  const response = await fetch(`/api/v1/sessions/${encodeURIComponent(sessionId)}/export`);
  if (!response.ok) throw new Error(await responseProblemMessage(response));
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `trpg-save-${sessionId}.json`;
  link.click();
  URL.revokeObjectURL(url);
}
