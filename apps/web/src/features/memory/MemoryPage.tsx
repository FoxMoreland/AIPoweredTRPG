import { LockKeyhole } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { useSessionsQuery } from '../../api/queries';
import { Button } from '../../components/ui/button';
import { ErrorPanel, Skeleton } from '../../components/ui/primitives';
import { ApiRequestError, errorMessage } from '../../lib/api';
import { useUiStore } from '../../stores/ui-store';
import {
  useAuthorLockMutation,
  useAuthorStatusQuery,
  useMemoryDetailQuery,
  useMemoryListQuery,
  usePlotTasksQuery,
  useModelProfilesQuery,
  useStoryHistoryQuery,
  type BranchAnchorState,
  type MemoryView,
} from './api';
import { AuthorDialog } from './AuthorDialog';
import { BranchDialog } from './BranchDialog';
import { MemoryControls, MemoryTabs } from './MemoryControls';
import type { MemorySectionId } from './memory-tabs';
import { MemoryHeader } from './MemoryHeader';
import { MemoryList } from './MemoryList';
import { StoryHistoryList } from './StoryHistoryList';
import { PlotTaskList } from './PlotTaskList';

export function MemoryPage() {
  const openAdventure = useUiStore((state) => state.openAdventure);
  const sessionsQuery = useSessionsQuery();
  const sessions = sessionsQuery.data?.sessions ?? [];
  const [sessionId, setSessionId] = useState('');
  const [section, setSection] = useState<MemorySectionId>('pending');
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [authorView, setAuthorView] = useState(false);
  const [openItemId, setOpenItemId] = useState<string | null>(null);
  const [expandedStory, setExpandedStory] = useState<number | null>(null);
  const [dialog, setDialog] = useState<'setup' | 'unlock' | null>(null);
  const [branchAnchor, setBranchAnchor] = useState<BranchAnchorState | null>(null);

  const authorStatusQuery = useAuthorStatusQuery();
  const authorLock = useAuthorLockMutation();
  const profilesQuery = useModelProfilesQuery();

  // 状态仅存用户显式选择；未选择时渲染期回落到第一个存档。
  const effectiveSessionId = sessionId || sessions[0]?.id || '';

  const view: MemoryView = authorView ? 'author' : 'player';
  const isStory = section === 'story';
  const isPlot = section === 'plot';
  const activeSessionId = effectiveSessionId || null;

  const listQuery = useMemoryListQuery(
    activeSessionId,
    {
      section: section === 'story' || section === 'plot' ? 'pending' : section,
      view,
      search: appliedSearch,
    },
    Boolean(activeSessionId) && !isStory && !isPlot,
  );
  const storyQuery = useStoryHistoryQuery(
    activeSessionId,
    appliedSearch,
    Boolean(activeSessionId) && isStory,
  );
  const plotQuery = usePlotTasksQuery(activeSessionId, Boolean(activeSessionId) && isPlot);
  const detailQuery = useMemoryDetailQuery(activeSessionId, isStory ? null : openItemId, view);

  const activeQuery = isStory ? storyQuery : listQuery;
  const plotError = isPlot ? plotQuery.error : null;
  const listError = isPlot ? plotError : activeQuery.error;
  const authorExpired = listError instanceof ApiRequestError && listError.status === 401;

  // 作者会话过期时退出作者视角并收起展开项（渲染期状态调整模式）。
  const [seenAuthorExpired, setSeenAuthorExpired] = useState(authorExpired);
  if (seenAuthorExpired !== authorExpired) {
    setSeenAuthorExpired(authorExpired);
    if (authorExpired) {
      setAuthorView(false);
      setOpenItemId(null);
    }
  }

  const items = listQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const stories = storyQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const hasMore = !isPlot && activeQuery.hasNextPage;
  const loading = activeQuery.isPending && sessions.length > 0;

  async function toggleAuthorView() {
    if (authorView) {
      setAuthorView(false);
      setOpenItemId(null);
      authorLock.mutate(undefined, {
        onError: (error) => toast.error('锁定作者视角失败', { description: errorMessage(error) }),
      });
      return;
    }
    const result = await authorStatusQuery.refetch();
    const status = result.data;
    if (!status) {
      toast.error('无法读取作者状态', { description: errorMessage(result.error ?? undefined) });
      return;
    }
    if (!status.available) {
      toast.error('作者密码文件损坏，作者视角已安全锁定。');
      return;
    }
    if (status.unlocked) {
      setAuthorView(true);
      return;
    }
    setDialog(status.configured ? 'unlock' : 'setup');
  }

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAppliedSearch(search);
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <MemoryHeader authorView={authorView} onToggleAuthorView={() => void toggleAuthorView()} />

      {sessionsQuery.isPending && (
        <div className="space-y-3" aria-live="polite">
          <Skeleton className="h-10" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      )}
      {sessionsQuery.isError && <ErrorPanel message={errorMessage(sessionsQuery.error)} />}

      <MemoryControls
        sessions={sessions}
        sessionId={effectiveSessionId}
        onSessionChange={(value) => {
          setSessionId(value);
          setOpenItemId(null);
          setExpandedStory(null);
        }}
        search={search}
        onSearchChange={setSearch}
        onSubmit={handleFilterSubmit}
        showExport={isStory}
      />

      <MemoryTabs
        section={section}
        onChange={(next) => {
          setSection(next);
          setOpenItemId(null);
        }}
      />

      {authorExpired ? (
        <ErrorPanel message="作者会话已过期，请重新解锁。" />
      ) : (
        listError && <ErrorPanel message={errorMessage(listError)} />
      )}

      {loading && (
        <div className="space-y-3" aria-live="polite">
          <p className="text-sm text-dim">正在读取本机资料……</p>
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      )}

      {!loading && !sessionsQuery.isPending && sessions.length === 0 && (
        <div className="panel flex flex-col items-center gap-2 p-10 text-center">
          <LockKeyhole size={30} className="text-gold" />
          <h2 className="font-serif-cn text-xl font-semibold text-ink">还没有冒险存档</h2>
          <p className="text-sm text-muted">创建首个存档后，正式剧情和分层记忆会在这里出现。</p>
        </div>
      )}

      {!loading && sessions.length > 0 && !isPlot && stories.length === 0 && items.length === 0 && (
        <div className="panel p-10 text-center">
          <h2 className="font-serif-cn text-lg font-medium text-muted">当前栏目为空</h2>
        </div>
      )}

      {isStory ? (
        <StoryHistoryList
          stories={stories}
          expandedSequence={expandedStory}
          onToggle={setExpandedStory}
          onBranch={setBranchAnchor}
        />
      ) : isPlot ? (
        <PlotTaskList data={plotQuery.data} />
      ) : (
        <MemoryList
          items={items}
          openItemId={openItemId}
          detail={detailQuery.data ?? null}
          detailLoading={detailQuery.isFetching}
          onToggle={(item) => setOpenItemId((current) => (current === item.id ? null : item.id))}
          onBranch={setBranchAnchor}
        />
      )}

      {hasMore && !loading && (
        <div className="flex justify-center">
          <Button
            disabled={activeQuery.isFetching}
            onClick={() =>
              void ('fetchNextPage' in activeQuery ? activeQuery.fetchNextPage() : undefined)
            }
          >
            加载更多
          </Button>
        </div>
      )}

      {dialog && (
        <AuthorDialog
          mode={dialog}
          onClose={() => setDialog(null)}
          onUnlocked={() => {
            setDialog(null);
            setAuthorView(true);
          }}
        />
      )}

      {branchAnchor && effectiveSessionId && (
        <BranchDialog
          anchor={branchAnchor}
          sessionId={effectiveSessionId}
          sessionTitle={
            sessions.find((candidate) => candidate.id === effectiveSessionId)?.title ?? '冒险存档'
          }
          profiles={profilesQuery.data?.profiles ?? []}
          defaultProfileId={
            profilesQuery.data?.activeProfileId ?? profilesQuery.data?.profiles[0]?.id ?? ''
          }
          view={view}
          onClose={() => setBranchAnchor(null)}
          onCreated={openAdventure}
        />
      )}
    </div>
  );
}
