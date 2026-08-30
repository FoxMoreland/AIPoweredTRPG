import { useCallback, useState } from 'react';
import { toast } from 'sonner';

import { errorMessage } from '../../lib/api';
import {
  ensureProfileConsent,
  exportSessionSave,
  useCampaignListQuery,
  useChangeSessionProfileMutation,
  useCreateSessionMutation,
  useCurrentNarrativeQuery,
  useDeleteSessionMutation,
  useDuplicateSessionMutation,
  useImportSessionMutation,
  useModelProfileListQuery,
  useRenameSessionMutation,
  useSessionDetailQuery,
  useSessionListQuery,
} from './api';

export type SessionCampaign = { id: string; title: string; summary: string };

/** 冒险页的会话生命周期：选择/切换存档、新建、重命名、分支、导入导出、删除、更换模型方案。 */
export function useAdventureSession(initialSessionId: string | null) {
  // 状态仅存用户显式选择；未选择时渲染期回落到列表第一个存档（与旧版一致）。
  const [explicitId, setExplicitId] = useState<string | null>(initialSessionId);
  const sessionsQuery = useSessionListQuery();
  const sessions = sessionsQuery.data?.sessions;
  const selectedId = explicitId ?? sessions?.[0]?.id ?? null;
  const campaignsQuery = useCampaignListQuery();
  const profilesQuery = useModelProfileListQuery();
  const detailQuery = useSessionDetailQuery(selectedId);
  const narrativeQuery = useCurrentNarrativeQuery(selectedId);

  const createMutation = useCreateSessionMutation();
  const renameMutation = useRenameSessionMutation();
  const changeProfileMutation = useChangeSessionProfileMutation();
  const duplicateMutation = useDuplicateSessionMutation();
  const deleteMutation = useDeleteSessionMutation();
  const importMutation = useImportSessionMutation();

  const session = detailQuery.data ?? null;

  const createSession = useCallback(
    async (input: { title: string; campaignId: string; modelProfileId: string }) => {
      try {
        if (!(await ensureProfileConsent(input.modelProfileId))) return false;
        const created = await createMutation.mutateAsync(input);
        setExplicitId(created.id);
        toast.success('新存档已经建立，主角已抵达入口场景。');
        return true;
      } catch (error) {
        toast.error('新建存档失败', { description: errorMessage(error) });
        return false;
      }
    },
    [createMutation],
  );

  const renameSession = useCallback(
    async (title: string) => {
      if (!selectedId || !title.trim()) return false;
      try {
        const updated = await renameMutation.mutateAsync({
          sessionId: selectedId,
          title: title.trim(),
        });
        toast.success(`存档已重命名为“${updated.title}”。`);
        return true;
      } catch (error) {
        toast.error('重命名失败', { description: errorMessage(error) });
        return false;
      }
    },
    [renameMutation, selectedId],
  );

  const duplicateCurrent = useCallback(async () => {
    if (!selectedId || !session) return;
    try {
      const result = await duplicateMutation.mutateAsync({
        sessionId: selectedId,
        title: `${session.title}（分支）`,
      });
      setExplicitId(result.sessionId);
    } catch (error) {
      toast.error('创建分支失败', { description: errorMessage(error) });
    }
  }, [duplicateMutation, selectedId, session]);

  const deleteCurrent = useCallback(async () => {
    if (!selectedId || !session) return false;
    const accepted = window.confirm(
      `确定永久删除存档“${session.title}”吗？\n\n该存档的状态、回合、记忆和待完成事项都会一并删除，此操作无法撤销。`,
    );
    if (!accepted) return false;
    try {
      await deleteMutation.mutateAsync(selectedId);
      setExplicitId(null);
      toast.success('冒险存档已永久删除。');
      return true;
    } catch (error) {
      toast.error('删除失败', { description: errorMessage(error) });
      return false;
    }
  }, [deleteMutation, selectedId, session]);

  const importSaveFile = useCallback(
    async (file: File) => {
      try {
        const archive = JSON.parse(await file.text()) as unknown;
        const result = await importMutation.mutateAsync({ archive });
        setExplicitId(result.sessionId);
        toast.success(
          result.status === 'setup_required'
            ? '存档已导入，请为它选择本机模型方案。'
            : '存档已恢复。',
        );
      } catch (error) {
        toast.error('导入失败', { description: errorMessage(error) });
      }
    },
    [importMutation],
  );

  const exportCurrent = useCallback(async () => {
    if (!selectedId) return;
    try {
      await exportSessionSave(selectedId);
    } catch (error) {
      toast.error('导出失败', { description: errorMessage(error) });
    }
  }, [selectedId]);

  const changeSelectedProfile = useCallback(
    async (profileId: string) => {
      if (!selectedId || !profileId) return;
      try {
        if (!(await ensureProfileConsent(profileId))) return;
        await changeProfileMutation.mutateAsync({
          sessionId: selectedId,
          modelProfileId: profileId,
        });
        toast.success('该存档使用的模型方案已经更新。');
      } catch (error) {
        toast.error('更新模型方案失败', { description: errorMessage(error) });
      }
    },
    [changeProfileMutation, selectedId],
  );

  return {
    selectedId,
    selectSession: setExplicitId,
    sessionsQuery,
    campaignsQuery,
    profilesQuery,
    detailQuery,
    narrativeQuery,
    session,
    profiles: profilesQuery.data?.profiles ?? [],
    campaigns: (campaignsQuery.data?.campaigns ?? []) as SessionCampaign[],
    activeProfileId: profilesQuery.data?.activeProfileId ?? null,
    createSession,
    renameSession,
    duplicateCurrent,
    deleteCurrent,
    importSaveFile,
    exportCurrent,
    changeSelectedProfile,
  };
}
