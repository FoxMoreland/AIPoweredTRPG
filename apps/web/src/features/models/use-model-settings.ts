import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type {
  ModelProfileDetail,
  ModelRoleTestResponse,
  ModelSimulationStep,
  ModelTaskRole,
} from '@aipowered-trpg/domain';

import { errorMessage } from '../../lib/api';
import {
  modelProfileConsentKey,
  modelProfileDetailKey,
  modelProfilesListKey,
  useConfirmConsentMutation,
  useModelConsentQuery,
  useModelProfileDetailQuery,
  useModelProfilesQuery,
  useSimulateProfileMutation,
  type ModelProfileMutationResponse,
} from './api';
import { blankRoleTests, roleLabels, type RoleTestState, type RoleTestStates } from './roles';
import type { TestDialogState } from './TestDetailDialog';
import { useModelProfileForm } from './use-model-profile-form';
import { useProfileActions } from './use-profile-actions';
import { useSimulationResults } from './use-simulation-results';

/** 模型设置页的编排层：查询、变更、表单与测试状态之间的数据流。 */
export function useModelSettings() {
  const queryClient = useQueryClient();
  const form = useModelProfileForm();
  const simulation = useSimulationResults();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [initialized, setInitialized] = useState(false);
  const [roleTests, setRoleTests] = useState<RoleTestStates>(blankRoleTests);
  const [testDialog, setTestDialog] = useState<TestDialogState | null>(null);

  const profilesQuery = useModelProfilesQuery();
  const detailQuery = useModelProfileDetailQuery(editingId);
  const consentQuery = useModelConsentQuery(form.profileId);
  const simulateMutation = useSimulateProfileMutation();
  const consentMutation = useConfirmConsentMutation();

  const { applyDetail, applyRoleSaved, resetForNewProfile } = form;

  // 首次加载：列表就绪后载入当前启用方案（渲染期状态调整模式）。
  if (!initialized && profilesQuery.data) {
    setInitialized(true);
    setEditingId(profilesQuery.data.activeProfileId);
  }

  // 查询返回的职责配置仅在切换到不同方案时写入表单，避免覆盖未保存修改（渲染期状态调整模式）。
  const detail = detailQuery.data;
  if (detail && detail.id !== form.profileId) {
    applyDetail(detail);
    setRoleTests(blankRoleTests());
    setTestDialog(null);
  }

  const resetTransients = () => {
    setRoleTests(blankRoleTests());
    setTestDialog(null);
  };

  const handleNewProfile = () => {
    resetForNewProfile();
    setEditingId(null);
    resetTransients();
    toast('正在创建新方案；填写全部十五个职责后即可一键保存并启用。');
  };

  const actions = useProfileActions({
    form,
    setEditingId,
    resetTransients,
    removeSimulationResult: simulation.removeResult,
    onNewProfile: handleNewProfile,
  });

  const copyNonSecret = (sourceRole: ModelTaskRole) => {
    form.copyNonSecretSettings(sourceRole);
    setRoleTests(blankRoleTests());
    toast('已把该职责的非密钥参数复制到全部职责；API Key 保持各自独立。');
  };

  const simulateProfile = () => {
    if (!form.profileId) return;
    const toastId = 'simulate-profile';
    toast.loading('正在按正式回合顺序测试全部十五个模型职责；测试不会写入存档……', { id: toastId });
    simulateMutation.mutate(form.profileId, {
      onSuccess: (result) => {
        simulation.storeResult(result);
        setRoleTests(
          Object.fromEntries(
            result.steps.map((step) => [
              step.role,
              step.status === 'completed' ? 'passed' : 'failed',
            ]),
          ) as RoleTestStates,
        );
        if (result.ok)
          toast.success(`整套方案模拟运行通过，共耗时 ${result.durationMs} ms。`, { id: toastId });
        else toast.error('整套方案模拟运行未通过，请查看下方逐职责结果。', { id: toastId });
      },
      onError: (error) =>
        toast.error('模拟运行失败', { description: errorMessage(error), id: toastId }),
    });
  };

  const handleRoleSaved = (role: ModelTaskRole, response: ModelProfileMutationResponse) => {
    const saved = response.profile.roles[role];
    applyRoleSaved(role, saved, response.profile.updatedAt);
    queryClient.setQueryData<ModelProfileDetail>(
      modelProfileDetailKey(response.profile.id),
      (old) =>
        old
          ? {
              ...old,
              updatedAt: response.profile.updatedAt,
              roles: { ...old.roles, [role]: saved },
            }
          : response.profile,
    );
    void queryClient.invalidateQueries({ queryKey: modelProfilesListKey, exact: true });
    void queryClient.invalidateQueries({ queryKey: modelProfileConsentKey(response.profile.id) });
    toast.success(`“${roleLabels[role].title}”已保存并同步到方案“${response.profile.name}”。`);
  };

  const setRoleTest = (role: ModelTaskRole, state: RoleTestState) =>
    setRoleTests((current) => ({ ...current, [role]: state }));

  const confirmConsent = () => {
    if (!form.profileId || !consentQuery.data) return;
    consentMutation.mutate(
      { profileId: form.profileId, endpointFingerprint: consentQuery.data.endpointFingerprint },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({
            queryKey: modelProfileConsentKey(form.profileId!),
          });
          toast.success('已确认模型端点，这套方案可以在游玩时使用。');
        },
        onError: (error) => toast.error('确认端点失败', { description: errorMessage(error) }),
      },
    );
  };

  const listData = profilesQuery.data;
  const activeProfileId = listData?.activeProfileId ?? null;
  const detailError = Boolean(editingId) && detailQuery.isError;
  const detailLoading = Boolean(editingId) && form.profileId !== editingId && !detailError;
  const formBusy = detailLoading || actions.switching;
  const simulationResult = form.profileId ? (simulation.results[form.profileId] ?? null) : null;
  const simulationStale = Boolean(
    simulationResult && form.profileUpdatedAt && simulationResult.testedAt < form.profileUpdatedAt,
  );

  return {
    profilesQuery,
    detailQuery,
    consentQuery,
    profiles: listData?.profiles ?? [],
    activeProfileId,
    environmentFallback: listData?.environmentFallbackConfigured ?? false,
    detailLoading,
    detailError,
    formBusy,
    form,
    roleTests,
    simulatePending: simulateMutation.isPending,
    consentPending: consentMutation.isPending,
    simulationResult,
    simulationStale,
    testDialog,
    simulationTestedAt: simulationResult?.testedAt ?? null,
    ...actions,
    handleNewProfile,
    copyNonSecret,
    simulateProfile,
    confirmConsent,
    handleRoleSaved,
    handleRoleTestStart: (role: ModelTaskRole) => setRoleTest(role, 'testing'),
    handleRoleTested: (role: ModelTaskRole, result: ModelRoleTestResponse) => {
      setRoleTest(role, result.ok ? 'passed' : 'failed');
      setTestDialog({ kind: 'role', result });
    },
    handleRoleTestFailed: (role: ModelTaskRole, model: string, error: unknown) => {
      setRoleTest(role, 'failed');
      const result: ModelRoleTestResponse = {
        ok: false,
        role,
        mode: role === 'narrative' ? 'text' : 'structured',
        status: 'failed',
        model,
        durationMs: 0,
        promptTokens: null,
        completionTokens: null,
        totalTokens: null,
        finishReason: null,
        returnedFields: [],
        errorCode: 'request_failed',
        detail: errorMessage(error),
        testedAt: new Date().toISOString(),
      };
      setTestDialog({ kind: 'role', result });
    },
    resetRoleTest: (role: ModelTaskRole) => setRoleTest(role, 'idle'),
    openSimulationStep: (step: ModelSimulationStep) => setTestDialog({ kind: 'simulation', step }),
    closeTestDialog: () => setTestDialog(null),
  };
}

export type ModelSettingsState = ReturnType<typeof useModelSettings>;
