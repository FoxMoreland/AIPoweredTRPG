import { useCallback, useMemo, useState } from 'react';
import {
  MODEL_TASK_ROLES,
  type ModelProfileDetail,
  type ModelProviderProtocol,
  type ModelRolePublicConfig,
  type ModelTaskRole,
} from '@aipowered-trpg/domain';

import {
  ANTHROPIC_DEFAULT_BASE_URL,
  allRoleFlags,
  blankRoleFlags,
  blankRoles,
  type EditableRole,
  type RoleFlags,
} from './roles';

/**
 * 模型方案的本地编辑状态：方案基本信息 + 十五个职责的可编辑配置与脏标记。
 * 服务器数据只通过 applyDetail / applyRoleSaved 写入，避免覆盖未保存的修改。
 */
export function useModelProfileForm() {
  const [profileId, setProfileId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [profileUpdatedAt, setProfileUpdatedAt] = useState<string | null>(null);
  const [roles, setRoles] = useState<Record<ModelTaskRole, EditableRole>>(blankRoles);
  const [dirtyRoles, setDirtyRoles] = useState<RoleFlags>(blankRoleFlags);

  const updateRoleField = useCallback((role: ModelTaskRole, patch: Partial<EditableRole>) => {
    setRoles((current) => ({ ...current, [role]: { ...current[role], ...patch } }));
    setDirtyRoles((current) => ({ ...current, [role]: true }));
  }, []);

  const updateProvider = useCallback((role: ModelTaskRole, provider: ModelProviderProtocol) => {
    setRoles((current) => {
      const roleConfig = current[role];
      return {
        ...current,
        [role]: {
          ...roleConfig,
          provider,
          baseUrl:
            roleConfig.baseUrl ||
            (provider === 'anthropic-compatible' ? ANTHROPIC_DEFAULT_BASE_URL : ''),
          temperature:
            provider === 'anthropic-compatible'
              ? Math.min(roleConfig.temperature, 1)
              : roleConfig.temperature,
        },
      };
    });
    setDirtyRoles((current) => ({ ...current, [role]: true }));
  }, []);

  const copyNonSecretSettings = useCallback((sourceRole: ModelTaskRole) => {
    setRoles((current) => {
      const source = current[sourceRole];
      return Object.fromEntries(
        MODEL_TASK_ROLES.map((role) => {
          const target = current[role];
          return [
            role,
            {
              ...target,
              provider: source.provider,
              baseUrl: source.baseUrl,
              model: source.model,
              timeoutMs: source.timeoutMs,
              temperature: source.temperature,
              maxOutputTokens: source.maxOutputTokens,
              contextWindow: source.contextWindow,
              structuredOutput: source.structuredOutput,
              structuredOutputMode: source.structuredOutputMode,
            },
          ];
        }),
      ) as Record<ModelTaskRole, EditableRole>;
    });
    setDirtyRoles(allRoleFlags(true));
  }, []);

  const applyDetail = useCallback((detail: ModelProfileDetail) => {
    setProfileId(detail.id);
    setName(detail.name);
    setDescription(detail.description);
    setProfileUpdatedAt(detail.updatedAt);
    setRoles(
      Object.fromEntries(
        MODEL_TASK_ROLES.map((role) => [
          role,
          {
            ...detail.roles[role],
            apiKey: '',
            fallback: detail.roles[role].fallback
              ? { ...detail.roles[role].fallback, apiKey: '' }
              : null,
          },
        ]),
      ) as Record<ModelTaskRole, EditableRole>,
    );
    setDirtyRoles(blankRoleFlags());
  }, []);

  const applyRoleSaved = useCallback(
    (role: ModelTaskRole, saved: ModelRolePublicConfig, updatedAt: string) => {
      setRoles((current) => ({
        ...current,
        [role]: {
          ...saved,
          apiKey: '',
          fallback: saved.fallback ? { ...saved.fallback, apiKey: '' } : null,
        },
      }));
      setDirtyRoles((current) => ({ ...current, [role]: false }));
      setProfileUpdatedAt(updatedAt);
    },
    [],
  );

  const resetForNewProfile = useCallback(() => {
    setProfileId(null);
    setName('');
    setDescription('');
    setProfileUpdatedAt(null);
    setRoles(blankRoles());
    setDirtyRoles(blankRoleFlags());
  }, []);

  const hasDirtyRoles = useMemo(
    () => MODEL_TASK_ROLES.some((role) => dirtyRoles[role]),
    [dirtyRoles],
  );

  return {
    profileId,
    name,
    description,
    profileUpdatedAt,
    roles,
    dirtyRoles,
    hasDirtyRoles,
    setName,
    setDescription,
    updateRoleField,
    updateProvider,
    copyNonSecretSettings,
    applyDetail,
    applyRoleSaved,
    resetForNewProfile,
  };
}

export type ModelProfileForm = ReturnType<typeof useModelProfileForm>;
