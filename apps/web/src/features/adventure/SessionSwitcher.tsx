import type { ModelProfileSummary, SessionSummary } from '@aipowered-trpg/domain';
import { BookOpen, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input, Label, Select, Skeleton } from '../../components/ui/primitives';
import { cn } from '../../lib/utils';
import type { SessionCampaign } from './use-adventure-session';

export function SessionSwitcher({
  isPending,
  loadError,
  sessions,
  selectedId,
  onSelect,
  className,
}: {
  isPending: boolean;
  loadError: string | null;
  sessions: SessionSummary[];
  selectedId: string | null;
  onSelect: (sessionId: string) => void;
  className?: string;
}) {
  return (
    <aside
      className={cn('panel min-h-0 space-y-2 overflow-y-auto p-3', className)}
      aria-label="本机存档"
    >
      {isPending && (
        <>
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </>
      )}
      {loadError && <p className="p-2 text-sm leading-relaxed text-red">{loadError}</p>}
      {!isPending && !loadError && sessions.length === 0 && (
        <div className="flex flex-col items-center gap-2 px-3 py-8 text-center">
          <BookOpen size={24} className="text-gold/70" />
          <strong className="font-serif-cn text-ink">还没有冒险存档</strong>
          <span className="text-xs leading-relaxed text-dim">
            新建存档后，故事将从世界包定义的入口开始。
          </span>
        </div>
      )}
      {sessions.map((session) => (
        <button
          type="button"
          key={session.id}
          className={cn(
            'flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors',
            selectedId === session.id
              ? 'border-gold/50 bg-gold/10'
              : 'border-transparent hover:border-line hover:bg-panel-strong/70',
          )}
          onClick={() => onSelect(session.id)}
        >
          <span className="min-w-0">
            <strong className="block truncate text-sm font-medium text-ink">{session.title}</strong>
            <small className="text-xs text-dim">
              {session.status === 'setup_required' ? '需要模型方案' : '自动保存'}
            </small>
          </span>
          <ChevronRight size={16} className="shrink-0 text-dim" />
        </button>
      ))}
    </aside>
  );
}

export function NewSessionDialog({
  campaigns,
  profiles,
  activeProfileId,
  onCancel,
  onCreate,
}: {
  campaigns: SessionCampaign[];
  profiles: ModelProfileSummary[];
  activeProfileId: string | null;
  onCancel: () => void;
  onCreate: (input: {
    title: string;
    campaignId: string;
    modelProfileId: string;
  }) => Promise<boolean>;
}) {
  const [title, setTitle] = useState('新的冒险');
  const [campaignId, setCampaignId] = useState(campaigns[0]?.id ?? '');
  const [profileId, setProfileId] = useState(activeProfileId ?? profiles[0]?.id ?? '');
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (!campaignId || !profileId) {
      toast.error('请先创建完整的模型方案，并选择战役。');
      return;
    }
    setSubmitting(true);
    const created = await onCreate({ title, campaignId, modelProfileId: profileId });
    setSubmitting(false);
    if (created) onCancel();
  };

  return (
    <Dialog open onOpenChange={(open) => (!open ? onCancel() : undefined)}>
      <DialogContent className="w-[min(92vw,28rem)]">
        <DialogHeader>
          <DialogTitle>新建冒险存档</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="new-save-title">存档名称</Label>
            <Input
              id="new-save-title"
              value={title}
              maxLength={100}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="new-save-campaign">战役</Label>
            <Select
              id="new-save-campaign"
              value={campaignId}
              onChange={(event) => setCampaignId(event.target.value)}
            >
              {campaigns.map((campaign) => (
                <option key={campaign.id} value={campaign.id}>
                  {campaign.title}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="new-save-profile">模型方案</Label>
            <Select
              id="new-save-profile"
              value={profileId}
              onChange={(event) => setProfileId(event.target.value)}
            >
              <option value="">请选择</option>
              {profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name}
                </option>
              ))}
            </Select>
          </div>
          <DialogDescription asChild>
            <p className="text-xs leading-relaxed text-muted">
              主角资料由所选世界包定义。每个回合都会自动保存。
            </p>
          </DialogDescription>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={onCancel}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={!title.trim() || !profileId || submitting}
              onClick={() => void submit()}
            >
              开始序章
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function RenameSessionDialog({
  initialTitle,
  onCancel,
  onRename,
}: {
  initialTitle: string;
  onCancel: () => void;
  onRename: (title: string) => Promise<boolean>;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    setSubmitting(true);
    const renamed = await onRename(title);
    setSubmitting(false);
    if (renamed) onCancel();
  };

  return (
    <Dialog open onOpenChange={(open) => (!open ? onCancel() : undefined)}>
      <DialogContent className="w-[min(92vw,26rem)]">
        <DialogHeader>
          <DialogTitle>重命名冒险存档</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="rename-save-title">存档名称</Label>
            <Input
              id="rename-save-title"
              autoFocus
              value={title}
              maxLength={100}
              onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void submit();
              }}
            />
          </div>
          <DialogDescription asChild>
            <p className="text-xs leading-relaxed text-muted">
              只修改显示名称，不会改变存档内容、历史剧情或模型方案。
            </p>
          </DialogDescription>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={onCancel}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={!title.trim() || submitting}
              onClick={() => void submit()}
            >
              保存名称
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
