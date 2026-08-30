import type { BlockedContinuityDraftResponse } from '@aipowered-trpg/domain';
import type { UseQueryResult } from '@tanstack/react-query';
import { CircleAlert, LoaderCircle } from 'lucide-react';

import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { ErrorPanel } from '../../components/ui/primitives';

/** 剧透风险确认弹窗：玩家明确承担风险后才拉取未通过连续性检验的候选正文。 */
export function ContinuityDraftWarningDialog({
  onCancel,
  onContinue,
}: {
  onCancel: () => void;
  onContinue: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => (!open ? onCancel() : undefined)}>
      <DialogContent className="w-[min(92vw,30rem)]" role="alertdialog">
        <div className="flex flex-col items-center gap-3 text-center">
          <CircleAlert size={28} className="text-gold" aria-hidden="true" />
          <DialogHeader className="items-center">
            <DialogTitle>该剧情文本未通过连续性检验</DialogTitle>
          </DialogHeader>
          <DialogDescription asChild>
            <p className="text-sm leading-relaxed text-muted">
              草稿可能包含与正典冲突、角色不应知道的信息或提前泄露的剧情。继续查看有剧透风险。
            </p>
          </DialogDescription>
          <p className="text-sm leading-relaxed text-muted">
            该文本不会成为正式剧情，不会写入历史、记忆或游戏状态；返回后仍可安全重试。
          </p>
          <div className="mt-2 flex justify-center gap-2">
            <Button variant="ghost" onClick={onCancel}>
              返回重试
            </Button>
            <Button variant="danger" onClick={onContinue}>
              我了解风险，继续查看
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 只读查看被拦截的非正典候选正文与其连续性冲突列表。 */
export function BlockedContinuityDraftDialog({
  query,
  onClose,
}: {
  query: UseQueryResult<BlockedContinuityDraftResponse>;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="w-[min(92vw,44rem)]">
        <DialogHeader>
          <p className="text-[11px] font-semibold tracking-[0.3em] text-gold/80">
            NON-CANONICAL DRAFT
          </p>
          <DialogTitle>未通过连续性检验的剧情草稿</DialogTitle>
        </DialogHeader>
        {query.isPending && (
          <div className="flex items-center gap-2 py-8 text-sm text-muted">
            <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
            正在读取本机草稿……
          </div>
        )}
        {query.isError && <ErrorPanel message="草稿读取失败">{query.error.message}</ErrorPanel>}
        {query.data && (
          <>
            <div className="mb-3 rounded-lg border border-gold/40 bg-gold/10 p-3 text-xs leading-relaxed text-gold">
              此内容不是正式剧情，仅供排查；关闭后请使用安全重试或修改后重新尝试。
            </div>
            <details className="mb-3 rounded-lg border border-line p-3 text-sm">
              <summary className="cursor-pointer text-muted">
                查看连续性冲突（{query.data.hardConflicts.length}）
              </summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-muted">
                {query.data.hardConflicts.map((conflict) => (
                  <li key={conflict}>{conflict}</li>
                ))}
              </ul>
            </details>
            <article className="narrative max-h-[40vh] overflow-y-auto rounded-lg border border-line bg-panel-strong/40 p-4 text-[15px] text-ink">
              {query.data.narration}
            </article>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
