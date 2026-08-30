import type { MemoryViewItem } from '@aipowered-trpg/domain';
import { ChevronDown, GitBranch } from 'lucide-react';

import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/primitives';
import { cn } from '../../lib/utils';
import type { BranchAnchorState } from './api';

interface MemoryListProps {
  items: MemoryViewItem[];
  openItemId: string | null;
  detail: MemoryViewItem | null;
  detailLoading: boolean;
  onToggle: (item: MemoryViewItem) => void;
  onBranch: (anchor: BranchAnchorState) => void;
}

const kindLabels: Record<string, string> = {
  event: '事件',
  hook: '钩子',
  foreshadowing: '伏笔',
  promise: '约定',
  plan: '计划',
  fact: '事实',
  clue: '线索',
  relationship: '关系',
  summary: '摘要',
};

function kindLabel(kind: string): string {
  return kindLabels[kind] ?? kind;
}

export function MemoryList({
  items,
  openItemId,
  detail,
  detailLoading,
  onToggle,
  onBranch,
}: MemoryListProps) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-3">
      {items.map((item) => {
        const open = openItemId === item.id;
        const secret = item.visibility === 'author';
        return (
          <article
            key={item.id}
            className={cn(
              'panel overflow-hidden',
              secret && 'border-dashed border-gold/40 bg-gold/[0.04]',
            )}
          >
            <button
              type="button"
              className="flex w-full items-start gap-3 p-4 text-left transition-colors hover:bg-ink/5"
              aria-expanded={open}
              onClick={() => onToggle(item)}
            >
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap gap-x-3 text-[11px] text-dim">
                  <span>{kindLabel(item.kind)}</span>
                  <span>重要度 {item.importance}/5</span>
                  {item.sourceTurnSequence !== null && (
                    <span>来源回合 {item.sourceTurnSequence}</span>
                  )}
                </span>
                <strong className="mt-1 block text-sm font-semibold text-ink">{item.title}</strong>
                <p className="mt-1 text-sm leading-relaxed text-muted">{item.summary}</p>
              </span>
              <ChevronDown
                size={17}
                className={cn(
                  'mt-1 shrink-0 text-dim transition-transform',
                  open && 'rotate-180 text-gold',
                )}
              />
            </button>
            {open && (
              <div className="space-y-3 border-t border-line p-4">
                {detailLoading && <Skeleton className="h-16" />}
                {!detailLoading && detail && detail.id === item.id && (
                  <>
                    {detail.content && (
                      <p className="text-sm leading-relaxed text-ink">{detail.content}</p>
                    )}
                    {detail.activationHints.length > 0 && (
                      <div>
                        <h3 className="text-xs font-semibold tracking-wide text-gold">
                          可能再次相关
                        </h3>
                        <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-muted">
                          {detail.activationHints.map((hint) => (
                            <li key={hint}>{hint}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        disabled={!detail.branchAvailability.available}
                        title={detail.branchAvailability.reason ?? '从该记忆所在回合创建分支'}
                        onClick={() =>
                          onBranch({
                            type: detail.itemType,
                            id: detail.id,
                            sequence: detail.branchAvailability.sequence ?? 0,
                          })
                        }
                      >
                        <GitBranch size={15} /> 从此记忆创建分支
                      </Button>
                      {!detail.branchAvailability.available && detail.branchAvailability.reason && (
                        <small className="text-xs text-dim">
                          {detail.branchAvailability.reason}
                        </small>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
