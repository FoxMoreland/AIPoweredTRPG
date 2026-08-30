import type { ModelProfileSummary } from '@aipowered-trpg/domain';
import { GitBranch } from 'lucide-react';
import { useState } from 'react';

import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { ErrorPanel, Input, Label, Select } from '../../components/ui/primitives';
import { errorMessage } from '../../lib/api';
import {
  useCreateBranchMutation,
  useSessionStateQuery,
  type BranchAnchorState,
  type MemoryView,
} from './api';

interface BranchDialogProps {
  anchor: BranchAnchorState;
  sessionId: string;
  sessionTitle: string;
  profiles: ModelProfileSummary[];
  defaultProfileId: string;
  view: MemoryView;
  onClose: () => void;
  onCreated: (sessionId: string) => void;
}

export function BranchDialog({
  anchor,
  sessionId,
  sessionTitle,
  profiles,
  defaultProfileId,
  view,
  onClose,
  onCreated,
}: BranchDialogProps) {
  const [title, setTitle] = useState(`${sessionTitle}（第${anchor.sequence}回合分支）`);
  const sessionState = useSessionStateQuery(sessionId, true);
  const createBranch = useCreateBranchMutation();

  // 存档实际使用的方案返回后覆盖默认选项（渲染期状态调整模式）。
  const [profileChoice, setProfileChoice] = useState<{
    source: typeof sessionState.data;
    value: string;
  }>(() => ({
    source: sessionState.data,
    value: sessionState.data?.modelProfileId || defaultProfileId,
  }));
  if (sessionState.data !== profileChoice.source) {
    const fetched = sessionState.data?.modelProfileId;
    setProfileChoice({ source: sessionState.data, value: fetched || profileChoice.value });
  }
  const profileId = profileChoice.value;

  function submit() {
    if (!title.trim() || !profileId) return;
    createBranch.mutate(
      { sessionId, anchor, title, modelProfileId: profileId, view },
      {
        onSuccess: (result) => {
          if (!result) return;
          onCreated(result.sessionId);
        },
      },
    );
  }

  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="w-[min(92vw,32rem)]">
        <DialogHeader>
          <DialogTitle>从第 {anchor.sequence} 回合创建分支</DialogTitle>
          <DialogDescription>
            新存档保留该回合及所选记忆，从下一回合继续；创建后与原存档完全独立。
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Label className="flex flex-col gap-1.5">
            <span>新存档名称</span>
            <Input
              value={title}
              maxLength={100}
              onChange={(event) => setTitle(event.target.value)}
            />
          </Label>
          <Label className="flex flex-col gap-1.5">
            <span>模型方案</span>
            <Select
              value={profileId}
              onChange={(event) =>
                setProfileChoice((current) => ({ ...current, value: event.target.value }))
              }
            >
              {profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name}
                </option>
              ))}
            </Select>
          </Label>
          {sessionState.isError && sessionState.error && (
            <p className="text-xs text-dim">{errorMessage(sessionState.error)}</p>
          )}
          {createBranch.isError && createBranch.error && (
            <ErrorPanel message={errorMessage(createBranch.error)} />
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" onClick={onClose}>
              取消
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={createBranch.isPending || !title.trim() || !profileId}
              onClick={submit}
            >
              <GitBranch size={15} /> {createBranch.isPending ? '正在创建…' : '创建并进入分支'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
