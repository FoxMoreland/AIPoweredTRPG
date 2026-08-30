import {
  Activity,
  Check,
  ChevronDown,
  CircleCheck,
  CircleX,
  Copy,
  KeyRound,
  LoaderCircle,
  Save,
} from 'lucide-react';
import { toast } from 'sonner';
import { useState } from 'react';
import type {
  ModelProviderProtocol,
  ModelRoleTestResponse,
  ModelTaskRole,
} from '@aipowered-trpg/domain';

import { Button } from '../../components/ui/button';
import { errorMessage } from '../../lib/api';
import { useSaveRoleMutation, useTestRoleMutation, type ModelProfileMutationResponse } from './api';
import { RoleFieldsGrid } from './RoleFieldsGrid';
import { roleLabels, toRequestRole, type EditableRole, type RoleTestState } from './roles';

export type { RoleTestState } from './roles';

interface RoleConfigCardProps {
  role: ModelTaskRole;
  config: EditableRole;
  profileId: string | null;
  defaultOpen: boolean;
  dirty: boolean;
  testState: RoleTestState;
  formBusy: boolean;
  simulationRunning: boolean;
  onUpdateField: (role: ModelTaskRole, patch: Partial<EditableRole>) => void;
  onUpdateProvider: (role: ModelTaskRole, provider: ModelProviderProtocol) => void;
  onResetRoleTest: (role: ModelTaskRole) => void;
  onCopyNonSecret: (role: ModelTaskRole) => void;
  onRoleSaved: (role: ModelTaskRole, response: ModelProfileMutationResponse) => void;
  onRoleTestStart: (role: ModelTaskRole) => void;
  onRoleTested: (role: ModelTaskRole, result: ModelRoleTestResponse) => void;
  onRoleTestFailed: (role: ModelTaskRole, model: string, error: unknown) => void;
}

/** 单个模型职责的配置卡片：参数编辑、复制非密钥参数、单项保存与测试。 */
export function RoleConfigCard({
  role,
  config,
  profileId,
  defaultOpen,
  dirty,
  testState,
  formBusy,
  simulationRunning,
  onUpdateField,
  onUpdateProvider,
  onResetRoleTest,
  onCopyNonSecret,
  onRoleSaved,
  onRoleTestStart,
  onRoleTested,
  onRoleTestFailed,
}: RoleConfigCardProps) {
  const meta = roleLabels[role];
  const keyReady = config.apiKeyConfigured || Boolean(config.apiKey);
  const saveMutation = useSaveRoleMutation();
  const testMutation = useTestRoleMutation();
  const [open, setOpen] = useState(defaultOpen);

  const patch = (fields: Partial<EditableRole>) => {
    onUpdateField(role, fields);
    onResetRoleTest(role);
  };

  const handleProviderChange = (targetRole: ModelTaskRole, provider: ModelProviderProtocol) => {
    onUpdateProvider(targetRole, provider);
    onResetRoleTest(targetRole);
  };

  const handleSave = () => {
    if (!profileId) return;
    const toastId = `save-role-${role}`;
    toast.loading(`正在保存“${meta.title}”配置……`, { id: toastId });
    saveMutation.mutate(
      { profileId, role, config: toRequestRole(config) },
      {
        onSuccess: (response) => {
          toast.dismiss(toastId);
          onRoleSaved(role, response);
        },
        onError: (error) => {
          toast.error('保存模型配置失败', { description: errorMessage(error), id: toastId });
        },
      },
    );
  };

  const handleTest = () => {
    if (!profileId) return;
    const toastId = `test-role-${role}`;
    toast.loading(`正在测试“${meta.title}”连接……`, { id: toastId });
    onRoleTestStart(role);
    testMutation.mutate(
      { profileId, role },
      {
        onSuccess: (result) => {
          toast.dismiss(toastId);
          onRoleTested(role, result);
        },
        onError: (error) => {
          toast.dismiss(toastId);
          onRoleTestFailed(role, config.model || '未配置', error);
        },
      },
    );
  };

  const testing = testState === 'testing';
  const saveDisabled = !profileId || saveMutation.isPending || simulationRunning;
  const testDisabled = !profileId || dirty || formBusy || testing || simulationRunning;

  return (
    <details
      className="panel group/role-config"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2">
          <ChevronDown
            size={14}
            className="shrink-0 self-center text-dim transition-transform group-open/role-config:rotate-180"
          />
          <span className="min-w-0">
            <strong className="block font-serif-cn text-[15px] font-semibold text-ink">
              {meta.title}
            </strong>
            <small className="block text-xs leading-relaxed text-dim">{meta.description}</small>
          </span>
        </span>
        {keyReady ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-green/40 bg-green/10 px-2.5 py-0.5 text-xs font-medium text-green">
            <Check size={13} /> 密钥已配置
          </span>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-gold/40 bg-gold/10 px-2.5 py-0.5 text-xs font-medium text-gold">
            <KeyRound size={13} /> 需要密钥
          </span>
        )}
      </summary>

      <RoleFieldsGrid
        role={role}
        config={config}
        onPatch={patch}
        onUpdateProvider={handleProviderChange}
      />

      <div className="flex flex-wrap items-center gap-2 border-t border-line bg-panel-strong/40 px-4 py-3">
        <Button type="button" size="sm" variant="ghost" onClick={() => onCopyNonSecret(role)}>
          <Copy size={14} /> 复制非密钥参数到全部职责
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={saveDisabled}
          title={profileId ? '只保存该职责并同步当前方案' : '请先创建并保存完整方案'}
          onClick={handleSave}
        >
          {saveMutation.isPending ? (
            <LoaderCircle className="animate-spin" size={14} />
          ) : (
            <Save size={14} />
          )}
          {saveMutation.isPending ? '保存中……' : '保存此模型'}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={testDisabled}
          title={dirty ? '请先保存该模型参数' : '测试该职责'}
          onClick={handleTest}
        >
          {testing ? (
            <LoaderCircle className="animate-spin" size={14} />
          ) : testState === 'passed' ? (
            <CircleCheck size={14} className="text-green" />
          ) : testState === 'failed' ? (
            <CircleX size={14} className="text-red" />
          ) : (
            <Activity size={14} />
          )}
          测试
        </Button>
      </div>
    </details>
  );
}
