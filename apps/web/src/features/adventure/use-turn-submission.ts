import type { TurnAttempt } from '@aipowered-trpg/domain';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { errorMessage } from '../../lib/api';
import {
  TERMINAL_ATTEMPT_STATUSES,
  useCancelAttemptMutation,
  useExtendAttemptMutation,
  useRegenerateTurnMutation,
  useResumeAttemptMutation,
  useRestartAttemptMutation,
  useRetryAttemptMutation,
  useSubmitActionMutation,
  useTurnAttemptQuery,
  type SubmitTurnPayload,
} from './api';

export interface TurnSubmissionOptions {
  /** 正式回合落库（completed/rejected）后的回调：刷新叙事并清理草稿。 */
  onTurnSettled: (sessionId: string, attempt: TurnAttempt) => void;
}

/**
 * 回合提交状态机：提交 → useQuery 轮询 attempt → 终态分发。
 * - completed/rejected：清空尝试并通知页面刷新会话与叙事；
 * - retryable_failed：保留失败尝试供安全重试/修改重试/放弃；
 * - clarification_required：保留尝试并进入编辑模式；
 * - stale/cancelled：清空尝试并提示。
 */
export function useTurnSubmission({ onTurnSettled }: TurnSubmissionOptions) {
  const [active, setActive] = useState<{ sessionId: string; attemptId: string } | null>(null);
  const [pollToken, setPollToken] = useState(0);
  const [retained, setRetained] = useState<TurnAttempt | null>(null);
  const [editingFailedAttempt, setEditingFailedAttempt] = useState(false);

  const submitMutation = useSubmitActionMutation();
  const retryMutation = useRetryAttemptMutation();
  const cancelMutation = useCancelAttemptMutation();
  const extendMutation = useExtendAttemptMutation();
  const resumeMutation = useResumeAttemptMutation();
  const restartMutation = useRestartAttemptMutation();
  const regenerateMutation = useRegenerateTurnMutation();

  const attemptQuery = useTurnAttemptQuery(
    active?.sessionId ?? null,
    active?.attemptId ?? null,
    pollToken,
  );
  const polled = attemptQuery.data;
  const attempt = polled ?? retained;
  const busy = Boolean(active) && (!polled || !TERMINAL_ATTEMPT_STATUSES.has(polled.status));

  // 轮询进入终态时，在渲染期完成状态机收尾（React 官方支持的渲染期状态调整模式）；
  // 对外副作用（onTurnSettled/toast）由下方不含 setState 的 effect 执行。
  const [settled, setSettled] = useState<{
    key: string;
    attempt: TurnAttempt;
    sessionId: string;
  } | null>(null);
  const settledNotified = useRef<string | null>(null);
  const terminal = polled && TERMINAL_ATTEMPT_STATUSES.has(polled.status) ? polled : null;
  if (active && terminal) {
    const key = `${terminal.id}:${terminal.status}`;
    if (settled?.key !== key) {
      if (terminal.status === 'completed' || terminal.status === 'rejected') {
        setActive(null);
        setRetained(null);
      } else if (terminal.status === 'retryable_failed') {
        setRetained(terminal);
        setEditingFailedAttempt(false);
        setActive(null);
      } else if (terminal.status === 'clarification_required') {
        setRetained(terminal);
        setEditingFailedAttempt(true);
        setActive(null);
      } else {
        setActive(null);
        setRetained(null);
      }
      setSettled({ key, attempt: terminal, sessionId: active.sessionId });
    }
  }

  useEffect(() => {
    if (!settled || settledNotified.current === settled.key) return;
    settledNotified.current = settled.key;
    const { attempt: finalAttempt, sessionId } = settled;
    if (finalAttempt.status === 'completed' || finalAttempt.status === 'rejected') {
      onTurnSettled(sessionId, finalAttempt);
    } else if (
      finalAttempt.status !== 'retryable_failed' &&
      finalAttempt.status !== 'clarification_required'
    ) {
      toast(finalAttempt.errorDetail ?? finalAttempt.stageLabel);
    }
  }, [settled, onTurnSettled]);

  const beginAttempt = useCallback((sessionId: string, attemptId: string) => {
    settledNotified.current = null;
    setSettled(null);
    setRetained(null);
    setPollToken((token) => token + 1);
    setActive({ sessionId, attemptId });
  }, []);

  const submitAction = useCallback(
    async (sessionId: string, payload: SubmitTurnPayload) => {
      if (!payload.text.trim()) return;
      try {
        const accepted = await submitMutation.mutateAsync({
          sessionId,
          payload: { ...payload, idempotencyKey: crypto.randomUUID() },
        });
        beginAttempt(sessionId, accepted.attemptId);
      } catch (error) {
        toast.error(errorMessage(error));
      }
    },
    [beginAttempt, submitMutation],
  );

  /** 安全重试：原样再次处理同一尝试。 */
  const retrySafety = useCallback(async () => {
    const target = attempt?.status === 'retryable_failed' ? attempt : null;
    if (!target) return;
    try {
      const accepted = await retryMutation.mutateAsync({
        sessionId: target.sessionId,
        attemptId: target.id,
      });
      setEditingFailedAttempt(false);
      beginAttempt(target.sessionId, accepted.attemptId);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }, [attempt, beginAttempt, retryMutation]);

  const resumeFromCheckpoint = useCallback(
    async (strategy: 'primary' | 'fallback', expectedFailureId: string) => {
      const target = attempt?.status === 'retryable_failed' ? attempt : null;
      if (!target) return;
      try {
        const accepted = await resumeMutation.mutateAsync({
          sessionId: target.sessionId,
          attemptId: target.id,
          strategy,
          expectedFailureId,
        });
        setEditingFailedAttempt(false);
        beginAttempt(target.sessionId, accepted.attemptId);
      } catch (error) {
        toast.error(errorMessage(error));
      }
    },
    [attempt, beginAttempt, resumeMutation],
  );

  /** 修改后重新尝试：放弃失败记录并用当前设置重启本回合。 */
  const restartFailedAttempt = useCallback(
    async (payload: SubmitTurnPayload) => {
      const target =
        attempt?.status === 'retryable_failed' || attempt?.status === 'clarification_required'
          ? attempt
          : null;
      if (!target || !payload.text.trim()) return;
      try {
        const accepted = await restartMutation.mutateAsync({
          sessionId: target.sessionId,
          attemptId: target.id,
          payload: { ...payload, idempotencyKey: crypto.randomUUID() },
        });
        setEditingFailedAttempt(false);
        beginAttempt(target.sessionId, accepted.attemptId);
      } catch (error) {
        toast.error(errorMessage(error));
      }
    },
    [attempt, beginAttempt, restartMutation],
  );

  /** 使用当前设置重新生成最新正式回合。 */
  const regenerateLatest = useCallback(
    async (sessionId: string, turnId: string, payload: SubmitTurnPayload) => {
      try {
        const accepted = await regenerateMutation.mutateAsync({ sessionId, turnId, payload });
        beginAttempt(sessionId, accepted.attemptId);
      } catch (error) {
        toast.error(errorMessage(error));
      }
    },
    [beginAttempt, regenerateMutation],
  );

  const reset = useCallback(() => {
    settledNotified.current = null;
    setSettled(null);
    setActive(null);
    setRetained(null);
    setEditingFailedAttempt(false);
  }, []);

  const failedAttempt = attempt?.status === 'retryable_failed' ? attempt : null;
  const clarificationAttempt = attempt?.status === 'clarification_required' ? attempt : null;
  const restartableAttempt = failedAttempt ?? clarificationAttempt;
  const composerLocked =
    (Boolean(attempt) || busy) &&
    !(restartableAttempt && (editingFailedAttempt || attempt?.status === 'clarification_required'));

  const cancelActive = useCallback(async () => {
    const target =
      attempt ?? (active ? { id: active.attemptId, sessionId: active.sessionId } : null);
    if (!target) return;
    try {
      await cancelMutation.mutateAsync({ sessionId: target.sessionId, attemptId: target.id });
      setActive(null);
      setRetained(null);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }, [active, attempt, cancelMutation]);

  const extendActive = useCallback(async () => {
    const target =
      attempt ?? (active ? { id: active.attemptId, sessionId: active.sessionId } : null);
    if (!target) return;
    try {
      await extendMutation.mutateAsync({ sessionId: target.sessionId, attemptId: target.id });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }, [active, attempt, extendMutation]);

  return {
    attempt,
    busy,
    failedAttempt,
    clarificationAttempt,
    restartableAttempt,
    editingFailedAttempt,
    setEditingFailedAttempt,
    composerLocked,
    submitAction,
    retrySafety,
    resumeFromCheckpoint,
    restartFailedAttempt,
    regenerateLatest,
    cancelActive,
    extendActive,
    reset,
  };
}
