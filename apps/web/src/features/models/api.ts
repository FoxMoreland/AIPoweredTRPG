import {
  ModelEndpointConsentStatusSchema,
  ModelProfileDetailSchema,
  ModelProfileListResponseSchema,
  ModelProfileMutationResponseSchema,
  ModelProfileSimulationResponseSchema,
  ModelRoleTestResponseSchema,
  type ModelProfileDetail,
  type ModelProfileSummary,
  type ModelTaskRole,
} from '@aipowered-trpg/domain';
import { useMutation, useQuery } from '@tanstack/react-query';

import { requestJson, requestOk } from '../../lib/api';
import type { ModelRoleConfigRequest } from './roles';

/** domain 仅导出 schema，这里给出对应的结构化类型。 */
export interface ModelProfileListResponse {
  activeProfileId: string | null;
  environmentFallbackConfigured: boolean;
  profiles: ModelProfileSummary[];
}

export interface ModelProfileMutationResponse {
  profile: ModelProfileDetail;
  activeProfileId: string | null;
}

export interface ModelEndpointConsentStatus {
  profileId: string;
  endpointFingerprint: string;
  endpoints: string[];
  required: boolean;
  consentedAt: string | null;
}

export const modelProfilesListKey = ['model-profiles'] as const;
export const modelProfileDetailKey = (profileId: string) =>
  ['model-profiles', 'detail', profileId] as const;
export const modelProfileConsentKey = (profileId: string) =>
  ['model-profiles', 'consent', profileId] as const;

export async function fetchModelProfiles(): Promise<ModelProfileListResponse> {
  return requestJson('/api/v1/model-profiles', ModelProfileListResponseSchema);
}

export function useModelProfilesQuery() {
  return useQuery({ queryKey: modelProfilesListKey, queryFn: fetchModelProfiles });
}

export function useModelProfileDetailQuery(profileId: string | null) {
  return useQuery({
    queryKey: modelProfileDetailKey(profileId ?? 'none'),
    queryFn: () =>
      requestJson(
        `/api/v1/model-profiles/${encodeURIComponent(profileId!)}`,
        ModelProfileDetailSchema,
      ),
    enabled: Boolean(profileId),
    staleTime: 0,
  });
}

export interface SaveProfilePayload {
  name: string;
  description: string;
  activate: boolean;
  roles: Record<ModelTaskRole, ModelRoleConfigRequest>;
}

export function useSaveProfileMutation() {
  return useMutation({
    mutationFn: ({
      profileId,
      payload,
    }: {
      profileId: string | null;
      payload: SaveProfilePayload;
    }) =>
      requestJson(
        profileId
          ? `/api/v1/model-profiles/${encodeURIComponent(profileId)}`
          : '/api/v1/model-profiles',
        ModelProfileMutationResponseSchema,
        {
          method: profileId ? 'PUT' : 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        },
      ),
  });
}

export function useActivateProfileMutation() {
  return useMutation({
    mutationFn: (profileId: string) =>
      requestJson(
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/activate`,
        ModelProfileMutationResponseSchema,
        { method: 'POST' },
      ),
  });
}

export function useDuplicateProfileMutation() {
  return useMutation({
    mutationFn: (profileId: string) =>
      requestJson(
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/duplicate`,
        ModelProfileMutationResponseSchema,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({}),
        },
      ),
  });
}

export function useDeleteProfileMutation() {
  return useMutation({
    mutationFn: (profileId: string) =>
      requestOk(`/api/v1/model-profiles/${encodeURIComponent(profileId)}`, { method: 'DELETE' }),
  });
}

export function useSaveRoleMutation() {
  return useMutation({
    mutationFn: ({
      profileId,
      role,
      config,
    }: {
      profileId: string;
      role: ModelTaskRole;
      config: ModelRoleConfigRequest;
    }) =>
      requestJson(
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/roles/${role}`,
        ModelProfileMutationResponseSchema,
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(config),
        },
      ),
  });
}

export function useTestRoleMutation() {
  return useMutation({
    mutationFn: ({ profileId, role }: { profileId: string; role: ModelTaskRole }) =>
      requestJson(
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/roles/${role}/test`,
        ModelRoleTestResponseSchema,
        { method: 'POST' },
      ),
  });
}

export function useSimulateProfileMutation() {
  return useMutation({
    mutationFn: (profileId: string) =>
      requestJson(
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/simulate`,
        ModelProfileSimulationResponseSchema,
        { method: 'POST' },
      ),
  });
}

export function useModelConsentQuery(profileId: string | null) {
  return useQuery({
    queryKey: modelProfileConsentKey(profileId ?? 'none'),
    queryFn: () =>
      requestJson(
        `/api/v1/model-profiles/${encodeURIComponent(profileId!)}/consent`,
        ModelEndpointConsentStatusSchema,
      ),
    enabled: Boolean(profileId),
  });
}

export function useConfirmConsentMutation() {
  return useMutation({
    mutationFn: ({
      profileId,
      endpointFingerprint,
    }: {
      profileId: string;
      endpointFingerprint: string;
    }): Promise<ModelEndpointConsentStatus> =>
      requestJson(
        `/api/v1/model-profiles/${encodeURIComponent(profileId)}/consent`,
        ModelEndpointConsentStatusSchema,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ endpointFingerprint, accepted: true }),
        },
      ),
  });
}
