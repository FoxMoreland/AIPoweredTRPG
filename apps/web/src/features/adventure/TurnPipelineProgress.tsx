import type { TurnAttempt } from '@aipowered-trpg/domain';
import { useEffect, useState } from 'react';
import { Check, CircleStop, LoaderCircle } from 'lucide-react';
import { motion } from 'motion/react';

import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';

const STEPS = [
  { title: '理解', label: '理解行动' },
  { title: '判定', label: '判定规则' },
  { title: '更新', label: '更新事实' },
  { title: '生成', label: '生成叙事' },
] as const;

const STATUS_STEP: Partial<Record<TurnAttempt['status'], number>> = {
  received: 0,
  parsing: 0,
  resolving: 1,
  retrieving: 2,
  generating: 3,
  validating: 3,
};

/** 回合处理中的四步管线进度条：理解 → 判定 → 更新 → 生成，随 attempt 轮询状态推进。 */
export function TurnPipelineProgress({
  status,
  stageLabel,
  executionStartedAt,
  executionDeadlineAt,
  activeNodeId,
  activeRole,
  onCancel,
  onExtend,
}: {
  status: TurnAttempt['status'];
  stageLabel: string;
  executionStartedAt?: string | null;
  executionDeadlineAt?: string | null;
  activeNodeId?: string | null;
  activeRole?: string | null;
  onCancel: () => void;
  onExtend: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const activeIndex = STATUS_STEP[status] ?? 0;
  const remainingMs = executionDeadlineAt
    ? Math.max(0, Date.parse(executionDeadlineAt) - now)
    : null;
  const workflowDurationMs =
    executionStartedAt && executionDeadlineAt
      ? Date.parse(executionDeadlineAt) - Date.parse(executionStartedAt)
      : null;
  const canExtend =
    remainingMs !== null &&
    workflowDurationMs !== null &&
    workflowDurationMs <= 10 * 60 * 1000 &&
    remainingMs > 0 &&
    remainingMs <= 3 * 60 * 1000;
  useEffect(() => {
    if (!executionStartedAt || !executionDeadlineAt) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [executionStartedAt, executionDeadlineAt]);
  return (
    <div className="panel space-y-3 p-4" role="status">
      <div className="flex items-center gap-2 text-sm text-muted">
        <LoaderCircle size={16} className="animate-spin text-gold" aria-hidden="true" />
        {stageLabel}
        {activeRole ? <span className="text-dim">· {activeRole}</span> : null}
        {activeNodeId ? <span className="text-dim">· {formatNodeLabel(activeNodeId)}</span> : null}
        {canExtend ? (
          <Button type="button" variant="secondary" size="sm" onClick={onExtend}>
            延长十分钟
          </Button>
        ) : null}
        <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={onCancel}>
          <CircleStop size={14} /> 取消
        </Button>
      </div>
      {executionStartedAt && executionDeadlineAt ? (
        <div className="text-xs text-dim">
          基础时限 10 分钟 · 已等待 {formatElapsed(executionStartedAt, now)} · 剩余{' '}
          {formatRemaining(executionDeadlineAt, now)}
        </div>
      ) : null}
      <ol className="grid gap-2 sm:grid-cols-4" aria-label="回合处理进度">
        {STEPS.map((step, index) => {
          const state = index < activeIndex ? 'done' : index === activeIndex ? 'active' : 'pending';
          return (
            <li key={step.title} className="flex items-center gap-2 sm:block">
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold transition-colors',
                    state === 'done' && 'border-green/60 bg-green/20 text-green',
                    state === 'active' && 'border-gold/70 bg-gold/15 text-gold',
                    state === 'pending' && 'border-line bg-panel-strong text-dim',
                  )}
                  aria-hidden="true"
                >
                  {state === 'done' ? (
                    <Check size={12} />
                  ) : state === 'active' ? (
                    <motion.span
                      className="block h-1.5 w-1.5 rounded-full bg-gold"
                      animate={{ opacity: [1, 0.25, 1] }}
                      transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}
                    />
                  ) : (
                    index + 1
                  )}
                </span>
                <span
                  className={cn(
                    'text-xs font-medium sm:mt-1.5 sm:text-[13px]',
                    state === 'pending' ? 'text-dim' : 'text-ink',
                    state === 'active' && 'sm:text-gold',
                  )}
                >
                  {step.title}
                </span>
              </div>
              {state === 'active' && (
                <motion.span
                  className="hidden h-0.5 rounded-full bg-gold/60 sm:mt-1.5 sm:block"
                  initial={{ width: '0%' }}
                  animate={{ width: '100%' }}
                  transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
                  aria-hidden="true"
                />
              )}
              {state !== 'active' && (
                <span
                  className={cn(
                    'hidden h-0.5 rounded-full sm:mt-1.5 sm:block',
                    state === 'done' ? 'bg-green/50' : 'bg-line',
                  )}
                  aria-hidden="true"
                />
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function formatElapsed(startedAt: string, now: number): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}分${String(seconds % 60).padStart(2, '0')}秒`;
}

function formatRemaining(deadlineAt: string, now: number): string {
  const seconds = Math.max(0, Math.floor((Date.parse(deadlineAt) - now) / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}分${String(seconds % 60).padStart(2, '0')}秒`;
}

function formatNodeLabel(nodeId: string): string {
  if (nodeId.includes('narrative.initial')) return '叙事首稿';
  if (nodeId.includes('narrative.length-rewrite')) return '篇幅扩写';
  if (nodeId.includes('narrative.consistency-rewrite')) return '冲突修正';
  if (nodeId.includes('validation.npc-voice')) return '人格语言校验';
  if (nodeId.includes('validation.npc')) return '人物校验';
  if (nodeId.includes('validation.location')) return '地点校验';
  if (nodeId.includes('validation.continuity')) return '连续性校验';
  if (nodeId.includes('validation.story-coverage')) return '剧情覆盖校验';
  if (nodeId.includes('npc-voice-plan')) return 'NPC声纹计划';
  return nodeId;
}
