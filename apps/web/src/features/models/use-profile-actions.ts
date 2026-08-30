import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { type FormEvent } from 'react';
import {
  MODEL_TASK_ROLES,
  type ModelProfileDetail,
  type ModelTaskRole,
} from '@aipowered-trpg/domain';

import { errorMessage } from '../../lib/api';
import {
  fetchModelProfiles,
  modelProfileConsentKey,
  modelProfileDetailKey,
  modelProfilesListKey,
  useActivateProfileMutation,
  useDeleteProfileMutation,
  useDuplicateProfileMutation,
  useSaveProfileMutation,
  type SaveProfilePayload,
} from './api';
import { toRequestRole, type ModelRoleConfigRequest } from './roles';
import type { ModelProfileForm } from './use-model-profile-form';

interface ProfileActionsDeps {
  form: ModelProfileForm;
  setEditingId: (profileId: string | null) => void;
  resetTransients: () => void;
  removeSimulationResult: (profileId: string) => void;
  onNewProfile: () => void;
}

/** 方案级操作：切换、新建、整套保存、复制与删除。 */
export function useProfileActions({
  form,
  setEditingId,
  resetTransients,
  removeSimulationResult,
  onNewProfile,
}: ProfileActionsDeps) {
  const queryClient = useQueryClient();
  const activateMutation = useActivateProfileMutation();
  const saveMutation = useSaveProfileMutation();
  const duplicateMutation = useDuplicateProfileMutation();
  const deleteMutation = useDeleteProfileMutation();
  const { applyDetail, resetForNewProfile } = form;

  const invalidateList = () =>
    queryClient.invalidateQueries({ queryKey: modelProfilesListKey, exact: true });
  const invalidateConsent = (profileId: string) =>
    queryClient.invalidateQueries({ queryKey: modelProfileConsentKey(profileId) });

  const applyAndTrack = (detail: ModelProfileDetail) => {
    applyDetail(detail);
    setEditingId(detail.id);
    resetTransients();
    queryClient.setQueryData<ModelProfileDetail>(modelProfileDetailKey(detail.id), detail);
    void invalidateList();
    void invalidateConsent(detail.id);
  };

  const selectProfile = (value: string) => {
    if (!value) {
      onNewProfile();
      return;
    }
    if (value === form.profileId) return;
    activateMutation.mutate(value, {
      onSuccess: () => {
        setEditingId(value);
        void invalidateList();
        void invalidateConsent(value);
      },
      onError: (error) => toast.error('切换方案失败', { description: errorMessage(error) }),
    });
  };

  const submitProfile = (event: FormEvent) => {
    event.preventDefault();
    const payload: SaveProfilePayload = {
      name: form.name,
      description: form.description,
      activate: true,
      roles: Object.fromEntries(
        MODEL_TASK_ROLES.map((role) => [role, toRequestRole(form.roles[role])]),
      ) as Record<ModelTaskRole, ModelRoleConfigRequest>,
    };
    saveMutation.mutate(
      { profileId: form.profileId, payload },
      {
        onSuccess: (response) => {
          applyAndTrack(response.profile);
          toast.success(`方案“${response.profile.name}”已加密保存并启用。`);
        },
        onError: (error) => toast.error('保存方案失败', { description: errorMessage(error) }),
      },
    );
  };

  const duplicateProfile = () => {
    if (!form.profileId) return;
    duplicateMutation.mutate(form.profileId, {
      onSuccess: (response) => {
        applyAndTrack(response.profile);
        toast.success('方案已复制，原方案中的密钥也已在服务端安全复制。');
      },
      onError: (error) => toast.error('复制方案失败', { description: errorMessage(error) }),
    });
  };

  const deleteProfile = () => {
    const profileId = form.profileId;
    if (!profileId || !window.confirm(`确定删除方案“${form.name}”吗？此操作无法撤销。`)) return;
    deleteMutation.mutate(profileId, {
      onSuccess: async () => {
        removeSimulationResult(profileId);
        resetForNewProfile();
        setEditingId(null);
        resetTransients();
        queryClient.removeQueries({ queryKey: modelProfileConsentKey(profileId) });
        queryClient.removeQueries({ queryKey: modelProfileDetailKey(profileId) });
        try {
          const fresh = await queryClient.fetchQuery({
            queryKey: modelProfilesListKey,
            queryFn: fetchModelProfiles,
          });
          setEditingId(fresh.activeProfileId);
        } catch {
          void invalidateList();
        }
        toast.success('方案已删除。');
      },
      onError: (error) => toast.error('删除方案失败', { description: errorMessage(error) }),
    });
  };

  return {
    selectProfile,
    submitProfile,
    duplicateProfile,
    deleteProfile,
    switching: activateMutation.isPending,
    savePending: saveMutation.isPending,
    duplicatePending: duplicateMutation.isPending,
    deletePending: deleteMutation.isPending,
  };
}
