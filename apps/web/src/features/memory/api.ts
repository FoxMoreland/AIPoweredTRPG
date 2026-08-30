import {
  AuthorStatusResponseSchema,
  MemoryListResponseSchema,
  MemoryViewItemSchema,
  ModelEndpointConsentStatusSchema,
  ModelProfileListResponseSchema,
  PlayerSessionStateSchema,
  PlotTaskListResponseSchema,
  SaveImportResultSchema,
  StoryHistoryResponseSchema,
  type ModelProfileSummary,
  type SaveImportResult,
} from '@aipowered-trpg/domain';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { requestJson } from '../../lib/api';

export type MemorySection = 'pending' | 'history' | 'relationship' | 'clue';
export type MemoryView = 'player' | 'author';

export interface BranchAnchorState {
  type: 'story' | 'memory' | 'thread';
  id: string;
  sequence: number;
}

export interface MemoryFilter {
  section: MemorySection;
  view: MemoryView;
  search: string;
}

export interface BranchRequest {
  sessionId: string;
  anchor: BranchAnchorState;
  title: string;
  modelProfileId: string;
  view: MemoryView;
}

export interface AuthorPasswordPayload {
  password: string;
  confirmation?: string;
}

export function useModelProfilesQuery() {
  return useQuery({
    queryKey: ['model-profiles', 'summaries'],
    queryFn: async () => {
      try {
        return await requestJson('/api/v1/model-profiles', ModelProfileListResponseSchema);
      } catch {
        return {
          activeProfileId: null,
          environmentFallbackConfigured: false,
          profiles: [] as ModelProfileSummary[],
        };
      }
    },
  });
}

export function useAuthorStatusQuery() {
  return useQuery({
    queryKey: ['author', 'status'],
    queryFn: () => requestJson('/api/v1/author/status', AuthorStatusResponseSchema),
    enabled: false,
  });
}

export function useMemoryListQuery(
  sessionId: string | null,
  filter: MemoryFilter,
  enabled: boolean,
) {
  return useInfiniteQuery({
    queryKey: ['sessions', sessionId, 'memories', filter.section, filter.view, filter.search],
    enabled: Boolean(sessionId) && enabled,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const parameters = new URLSearchParams({
        limit: '20',
        section: filter.section,
        view: filter.view,
      });
      const term = filter.search.trim();
      if (term) parameters.set('search', term);
      if (pageParam) parameters.set('cursor', pageParam);
      return requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/memories?${parameters}`,
        MemoryListResponseSchema,
      );
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

export function useStoryHistoryQuery(sessionId: string | null, search: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['sessions', sessionId, 'story-history', search],
    enabled: Boolean(sessionId) && enabled,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const parameters = new URLSearchParams({ limit: '20' });
      const term = search.trim();
      if (term) parameters.set('search', term);
      if (pageParam) parameters.set('cursor', pageParam);
      return requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/story-history?${parameters}`,
        StoryHistoryResponseSchema,
      );
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

export function usePlotTasksQuery(sessionId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['sessions', sessionId, 'plot-tasks'],
    enabled: Boolean(sessionId) && enabled,
    queryFn: () =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/plot-tasks`,
        PlotTaskListResponseSchema,
      ),
  });
}

export function useMemoryDetailQuery(
  sessionId: string | null,
  itemId: string | null,
  view: MemoryView,
) {
  return useQuery({
    queryKey: ['sessions', sessionId, 'memory-detail', itemId, view],
    enabled: Boolean(sessionId) && Boolean(itemId),
    queryFn: () =>
      requestJson(
        `/api/v1/sessions/${encodeURIComponent(sessionId!)}/memories/${encodeURIComponent(itemId!)}?view=${view}`,
        MemoryViewItemSchema,
      ),
  });
}

export function useSessionStateQuery(sessionId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['sessions', sessionId, 'state'],
    enabled: Boolean(sessionId) && enabled,
    queryFn: () =>
      requestJson(`/api/v1/sessions/${encodeURIComponent(sessionId!)}`, PlayerSessionStateSchema),
  });
}

export function useAuthorPasswordMutation(mode: 'setup' | 'unlock') {
  return useMutation({
    mutationFn: (payload: AuthorPasswordPayload) =>
      requestJson(`/api/v1/author/${mode}`, AuthorStatusResponseSchema, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          mode === 'setup'
            ? { password: payload.password, confirmation: payload.confirmation }
            : { password: payload.password },
        ),
      }),
  });
}

export function useAuthorLockMutation() {
  return useMutation({
    mutationFn: () =>
      requestJson('/api/v1/author/lock', AuthorStatusResponseSchema, { method: 'POST' }),
  });
}

async function ensureEndpointConsent(profileId: string): Promise<boolean> {
  const status = await requestJson(
    `/api/v1/model-profiles/${encodeURIComponent(profileId)}/consent`,
    ModelEndpointConsentStatusSchema,
  );
  if (!status.required) return true;
  const allowed = window.confirm(
    `新分支会把必要剧情上下文发送到以下端点：\n\n${status.endpoints.join('\n')}\n\n是否允许？`,
  );
  if (!allowed) return false;
  await requestJson(
    `/api/v1/model-profiles/${encodeURIComponent(profileId)}/consent`,
    ModelEndpointConsentStatusSchema,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ endpointFingerprint: status.endpointFingerprint, accepted: true }),
    },
  );
  return true;
}

export function useCreateBranchMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (request: BranchRequest): Promise<SaveImportResult | null> => {
      if (!(await ensureEndpointConsent(request.modelProfileId))) return null;
      return requestJson(
        `/api/v1/sessions/${encodeURIComponent(request.sessionId)}/branches`,
        SaveImportResultSchema,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            idempotencyKey: crypto.randomUUID(),
            anchor: { type: request.anchor.type, id: request.anchor.id },
            title: request.title.trim(),
            modelProfileId: request.modelProfileId,
            view: request.view,
          }),
        },
      );
    },
    onSuccess: (result) => {
      if (!result) return;
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
  });
}
