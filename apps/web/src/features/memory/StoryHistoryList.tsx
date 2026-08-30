import type { StoryHistoryEntry } from '@aipowered-trpg/domain';
import { ChevronDown, GitBranch } from 'lucide-react';

import { Button } from '../../components/ui/button';
import { ReaderSurface } from '../../components/shared/ReaderSurface';
import { cn } from '../../lib/utils';
import type { BranchAnchorState } from './api';

interface StoryHistoryListProps {
  stories: StoryHistoryEntry[];
  expandedSequence: number | null;
  onToggle: (sequence: number | null) => void;
  onBranch: (anchor: BranchAnchorState) => void;
}

export function StoryHistoryList({
  stories,
  expandedSequence,
  onToggle,
  onBranch,
}: StoryHistoryListProps) {
  if (stories.length === 0) return null;
  return (
    <div className="space-y-3">
      {stories.map((story) => {
        const expanded = expandedSequence === story.sequence;
        return (
          <article key={story.turnId ?? 'opening'} className="panel overflow-hidden">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => onToggle(expanded ? null : story.sequence)}
              className="flex w-full items-center gap-3 p-4 text-left transition-colors hover:bg-ink/5"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-xs text-dim">
                  第 {story.sequence} 回合 · {story.channel === 'telex' ? '电报' : '正文'}
                </span>
                <strong className="mt-1 block truncate text-sm font-semibold text-ink">
                  {story.playerText.length > 0 ? story.playerText : '序章开场'}
                </strong>
              </span>
              <ChevronDown
                size={17}
                className={cn(
                  'shrink-0 text-dim transition-transform',
                  expanded && 'rotate-180 text-gold',
                )}
              />
            </button>
            {expanded && (
              <div className="space-y-3 border-t border-line p-4">
                {story.playerText.length > 0 && (
                  <p className="border-l-2 border-line pl-3 text-sm text-muted italic">
                    {story.playerText}
                  </p>
                )}
                {story.correspondenceEvents
                  .filter((event) => event.direction === 'outgoing')
                  .map((event) => (
                    <div
                      key={event.messageId}
                      className="rounded-lg border border-green/30 bg-green/5 p-3"
                    >
                      <strong className="text-xs font-semibold text-green">
                        发给 {event.characterName}
                      </strong>
                      <p className="mt-1 text-sm leading-relaxed text-ink">{event.body}</p>
                    </div>
                  ))}
                <ReaderSurface
                  scrollable={false}
                  resetKey={expanded ? story.sequence : null}
                  toolbarLabel="历史正文阅读工具栏"
                  className="reader-history-surface"
                >
                  <div className="space-y-5">
                    {story.narration
                      .split(/\n+/)
                      .filter(Boolean)
                      .map((paragraph, index) => (
                        <p key={`${story.turnId ?? 'opening'}:${index}`}>{paragraph}</p>
                      ))}
                  </div>
                </ReaderSurface>
                {story.correspondenceEvents
                  .filter((event) => event.direction === 'incoming')
                  .map((event) => (
                    <div
                      key={event.messageId}
                      className="rounded-lg border border-gold/30 bg-gold/5 p-3"
                    >
                      <strong className="text-xs font-semibold text-gold">
                        {event.characterName} ·{' '}
                        {event.origin === 'initiative' ? '主动来电' : '回复'}
                      </strong>
                      <p className="mt-1 text-sm leading-relaxed text-ink">{event.body}</p>
                    </div>
                  ))}
                {story.rejectionReason && (
                  <p className="text-sm text-red">未成功：{story.rejectionReason}</p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    disabled={!story.branchAvailability.available}
                    title={story.branchAvailability.reason ?? '从该回合完成后的状态创建分支'}
                    onClick={() =>
                      onBranch({
                        type: 'story',
                        id: story.turnId ?? 'opening',
                        sequence: story.sequence,
                      })
                    }
                  >
                    <GitBranch size={15} /> 从此处创建分支
                  </Button>
                  {!story.branchAvailability.available && story.branchAvailability.reason && (
                    <small className="text-xs text-dim">{story.branchAvailability.reason}</small>
                  )}
                </div>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
