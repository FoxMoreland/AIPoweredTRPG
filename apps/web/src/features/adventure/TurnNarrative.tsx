import type { NarrativeTurn, StoryCorrespondenceEvent, TurnAttempt } from '@aipowered-trpg/domain';
import { motion, useReducedMotion } from 'motion/react';
import { Undo2 } from 'lucide-react';

import { Button } from '../../components/ui/button';
import { ReaderSurface } from '../../components/shared/ReaderSurface';
import { TurnPipelineProgress } from './TurnPipelineProgress';

export interface TurnProcessingState {
  status: TurnAttempt['status'];
  stageLabel: string;
  executionStartedAt: string | null;
  executionDeadlineAt: string | null;
  activeNodeId: string | null;
  activeRole: string | null;
}

/** 最新回合正文：共享阅读偏好，正文在独立滚动区内阅读。 */
export function TurnNarrative({
  turn,
  correspondenceEvents,
  processing,
  canUndoTurn,
  onUndoTurn,
  onCancel,
  onExtend,
}: {
  turn: NarrativeTurn | null;
  correspondenceEvents: StoryCorrespondenceEvent[];
  processing: TurnProcessingState | null;
  canUndoTurn: boolean;
  onUndoTurn: () => void;
  onCancel: () => void;
  onExtend: () => void;
}) {
  const narrationParagraphs = (turn?.narration ?? '').split(/\n+/).filter(Boolean);
  const reducedMotion = useReducedMotion();
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4" aria-live="polite">
      {!turn && (
        <ReaderSurface resetKey="opening">
          <motion.div
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={reducedMotion ? { duration: 0 } : { duration: 0.2 }}
          >
            <p className="mb-3 text-[11px] font-semibold tracking-[0.3em] text-gold/80">
              序章 · 第六把钥匙
            </p>
            <p>世界包的入口场景已经准备就绪。请输入主角的第一步行动。</p>
          </motion.div>
        </ReaderSurface>
      )}
      {turn && (
        <ReaderSurface resetKey={turn.turnId}>
          <motion.div
            key={turn.turnId}
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={reducedMotion ? { duration: 0 } : { duration: 0.22 }}
          >
            <div className="mb-5 border-b border-line pb-4">
              <span className="text-sm text-muted">
                {turn.playerAction.inputMode === 'story' ? '剧情指令' : '你的行动'}：
                {turn.playerAction.text}
              </span>
              <small className="mt-1 block text-xs font-sans-cn text-dim">
                {turn.playerAction.inputMode === 'story' ? '剧情模式' : '行动模式'} · 自由度{' '}
                {turn.playerAction.freedom} · 细节度 {turn.playerAction.detail}
              </small>
            </div>
            <div className="space-y-5">
              {narrationParagraphs.map((paragraph, index) => (
                <p key={`${turn.turnId}:${index}`}>{paragraph}</p>
              ))}
              {correspondenceEvents.length > 0 && (
                <div className="space-y-2 rounded-lg border border-line bg-panel-strong/40 p-3 font-sans-cn">
                  <strong className="text-xs font-semibold tracking-wide text-gold">
                    本轮电报动态
                  </strong>
                  {correspondenceEvents.map((event) => (
                    <div key={event.messageId} className="text-xs leading-relaxed">
                      <span className="text-muted">
                        {event.direction === 'outgoing'
                          ? `发给 ${event.characterName}`
                          : `${event.characterName} · ${event.origin === 'initiative' ? '主动来电' : '回复'}`}
                      </span>
                      <p className="mt-0.5 text-[13px] text-ink">{event.body}</p>
                    </div>
                  ))}
                </div>
              )}
              {!turn.resolution.accepted && (
                <small className="block font-sans-cn text-xs text-red">
                  行动未执行：{turn.resolution.rejectionReason}
                </small>
              )}
              {canUndoTurn && (
                <div className="font-sans-cn">
                  <Button variant="ghost" size="sm" onClick={onUndoTurn}>
                    <Undo2 size={15} /> 撤销本回合
                  </Button>
                </div>
              )}
            </div>
          </motion.div>
        </ReaderSurface>
      )}
      {processing && (
        <TurnPipelineProgress
          status={processing.status}
          stageLabel={processing.stageLabel}
          executionStartedAt={processing.executionStartedAt}
          executionDeadlineAt={processing.executionDeadlineAt}
          activeNodeId={processing.activeNodeId}
          activeRole={processing.activeRole}
          onCancel={onCancel}
          onExtend={onExtend}
        />
      )}
    </div>
  );
}
