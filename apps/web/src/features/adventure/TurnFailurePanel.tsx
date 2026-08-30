import type { AttemptRecovery, TurnAttempt } from '@aipowered-trpg/domain';
import { CircleAlert, Eye, RotateCcw, Undo2 } from 'lucide-react';

import { Button } from '../../components/ui/button';
import { canViewContinuityDraft } from './continuity-draft';

const RECOVERY_ROLE_LABELS: Partial<Record<string, string>> = {
  intent: '意图解析',
  retrieval: '检索重排',
  soft_rules: '软规则判定',
  director: '剧情导演',
  narrative: '叙事生成',
  continuity: '连续性检查',
  story_coverage: '剧情覆盖评估',
  npc: 'NPC模拟',
  npc_voice: 'NPC人格语言',
  location: '地点解析',
  todo_recall: '待办召回',
};

function failureTitle(failedAttempt: TurnAttempt, recovery: AttemptRecovery | null): string {
  if (recovery?.failedRole) {
    const label = RECOVERY_ROLE_LABELS[recovery.failedRole] ?? recovery.failedRole;
    return `${label}失败`;
  }
  if (failedAttempt.errorCode?.startsWith('narrative')) return '叙事生成失败';
  return '本轮处理已安全暂停';
}

/** 失败尝试面板：安全重试入口在 PlayerInput；此处提供诊断、剧透草稿查看与放弃。 */
export function TurnFailurePanel({
  failedAttempt,
  clarificationAttempt,
  onOpenDiagnostics,
  onShowContinuityDraft,
  onAbandonFailure,
  recovery,
  onResume,
}: {
  failedAttempt: TurnAttempt | null;
  clarificationAttempt: TurnAttempt | null;
  onOpenDiagnostics: () => void;
  onShowContinuityDraft: () => void;
  onAbandonFailure: () => void;
  recovery: AttemptRecovery | null;
  onResume: (strategy: 'primary' | 'fallback', failureId: string) => void;
}) {
  if (!failedAttempt && !clarificationAttempt) return null;
  return (
    <div className="space-y-2">
      {failedAttempt && (
        <details role="alert" className="rounded-lg border border-red/40 bg-red/10 p-2.5 text-sm">
          <summary className="flex cursor-pointer list-none items-center gap-2">
            <CircleAlert size={16} className="shrink-0 text-red" aria-hidden="true" />
            <span className="min-w-0">
              <strong className="block truncate text-[13px] text-ink">
                {failureTitle(failedAttempt, recovery)}
              </strong>
              <small className="block truncate text-[11px] text-muted">
                {failedAttempt.stageLabel}
              </small>
            </span>
          </summary>
          <div className="mt-2 max-h-28 space-y-2 overflow-y-auto pr-1">
            <p className="text-xs leading-relaxed text-red-200">
              {failedAttempt.errorDetail ?? '模型调用失败，原输入已为你保留。'}
            </p>
            {failedAttempt.errorCode && (
              <code className="block rounded bg-abyss/60 px-2 py-1 font-mono text-xs text-red">
                {failedAttempt.errorCode}
              </code>
            )}
            {recovery && (
              <p className="text-[11px] leading-relaxed text-muted">
                失败职责：
                {recovery.failedRole
                  ? (RECOVERY_ROLE_LABELS[recovery.failedRole] ?? recovery.failedRole)
                  : '未定位'}
                ；分类：{recovery.failureClass ?? '未知'}；可复用断点：
                {recovery.reusableCheckpointCount}；备用模型：
                {recovery.fallbackModel ?? '未配置'}。
              </p>
            )}
            <small className="block text-[11px] leading-relaxed text-muted">
              当前失败属于模型调用问题时，可以从最近有效断点继续；修改后重新尝试会放弃本次失败记录，并完整重跑。
            </small>
            <div className="flex flex-wrap gap-1.5">
              {recovery?.retryable && recovery.failureId && (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onResume('primary', recovery.failureId!)}
                  >
                    <RotateCcw size={15} /> 从当前节点继续
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!recovery.fallbackModel}
                    title={
                      recovery.fallbackModel ? '从断点切换备用模型继续' : '该职责未配置备用模型'
                    }
                    onClick={() => onResume('fallback', recovery.failureId!)}
                  >
                    <RotateCcw size={15} /> 使用备用模型继续
                  </Button>
                </>
              )}
              <Button size="sm" variant="secondary" onClick={onOpenDiagnostics}>
                查看报错详情
              </Button>
              {canViewContinuityDraft(failedAttempt.errorCode) && (
                <Button size="sm" variant="ghost" onClick={onShowContinuityDraft}>
                  <Eye size={15} /> 依然查看
                </Button>
              )}
              <Button size="sm" variant="danger" onClick={onAbandonFailure}>
                <Undo2 size={15} /> 撤销并放弃本次失败
              </Button>
            </div>
          </div>
        </details>
      )}
      {clarificationAttempt && (
        <details
          role="status"
          className="rounded-lg border border-gold/40 bg-gold/10 p-2.5 text-sm"
        >
          <summary className="flex cursor-pointer list-none items-center gap-2">
            <CircleAlert size={16} className="shrink-0 text-gold" aria-hidden="true" />
            <span className="min-w-0">
              <strong className="block truncate text-[13px] text-ink">需要补充行动说明</strong>
              <small className="block truncate text-[11px] text-muted">
                本次输入没有消耗回合，也未生成剧情或记忆。
              </small>
            </span>
          </summary>
          <div className="mt-2 max-h-24 space-y-2 overflow-y-auto pr-1">
            <p className="text-xs leading-relaxed text-muted">
              {clarificationAttempt.errorDetail ?? '请补充你希望采取的主要行动及其对象。'}
            </p>
            <Button size="sm" variant="danger" onClick={onAbandonFailure}>
              <Undo2 size={15} /> 放弃本次输入
            </Button>
          </div>
        </details>
      )}
    </div>
  );
}
