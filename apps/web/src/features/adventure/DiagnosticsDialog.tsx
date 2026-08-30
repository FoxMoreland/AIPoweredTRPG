import type { ModelTaskRole, TurnAttemptDiagnosticsResponse } from '@aipowered-trpg/domain';
import type { UseQueryResult } from '@tanstack/react-query';
import { LoaderCircle } from 'lucide-react';

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { ErrorPanel } from '../../components/ui/primitives';
import { cn } from '../../lib/utils';

const MODEL_ROLE_LABELS: Record<ModelTaskRole, string> = {
  intent: '意图解析',
  retrieval: '检索重排',
  soft_rules: '软规则判定',
  director: '剧情导演',
  narrative: '叙事生成',
  continuity: '连续性检查',
  story_coverage: '剧情覆盖评估',
  memory_extraction: '记忆提取',
  memory_compression: '记忆压缩',
  correspondence: '角色电报',
  npc: 'NPC模拟与关系网络',
  npc_voice: 'NPC人格与语言连续性',
  location: '地点解析与空间状态',
  todo_resolution: '待办完成判定',
  todo_recall: '待办召回',
};

/** 本轮模型调用详情诊断弹窗（由失败面板“查看报错详情”打开）。 */
export function DiagnosticsDialog({
  query,
  onClose,
}: {
  query: UseQueryResult<TurnAttemptDiagnosticsResponse>;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="w-[min(92vw,48rem)]">
        <DialogHeader>
          <p className="text-[11px] font-semibold tracking-[0.3em] text-gold/80">
            TURN DIAGNOSTICS
          </p>
          <DialogTitle>本轮模型调用详情</DialogTitle>
        </DialogHeader>
        {query.isPending && (
          <div className="flex items-center gap-2 py-8 text-sm text-muted">
            <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
            正在读取本机诊断记录……
          </div>
        )}
        {query.isError && <ErrorPanel message="诊断记录读取失败">{query.error.message}</ErrorPanel>}
        {query.data && (
          <>
            <section className="mb-4 space-y-2 rounded-lg border border-line bg-panel-strong/40 p-3 text-sm">
              <div className="flex flex-wrap gap-x-8 gap-y-1">
                <span className="text-muted">
                  停止阶段 <strong className="ml-1 text-ink">{query.data.stageLabel}</strong>
                </span>
                <span className="text-muted">
                  错误代码{' '}
                  <strong className="ml-1 font-mono text-ink">
                    {query.data.errorCode ?? '无'}
                  </strong>
                </span>
              </div>
              <p className="text-xs leading-relaxed text-muted">
                {query.data.errorDetail ?? '该尝试没有记录顶层错误详情。'}
              </p>
            </section>
            <div className="space-y-2">
              {query.data.calls.length === 0 && (
                <p className="rounded-lg border border-line p-3 text-xs leading-relaxed text-muted">
                  尚无模型调用记录。故障发生在模型请求前，请依据上方停止阶段与错误信息排查。
                </p>
              )}
              {query.data.calls.map((call, index) => (
                <details
                  key={call.id}
                  className={cn(
                    'rounded-lg border p-3',
                    call.status === 'completed' && 'border-line',
                    call.status === 'skipped' && 'border-gold/30 bg-gold/5',
                    call.status === 'failed' && 'border-red/40 bg-red/10',
                  )}
                  open={index === query.data.calls.length - 1}
                >
                  <summary className="flex cursor-pointer items-center justify-between gap-2 text-sm">
                    <span>
                      <strong className="text-ink">{MODEL_ROLE_LABELS[call.role]}</strong>
                      <small className="ml-2 text-xs text-dim">
                        {call.model || '未取得模型名'}
                      </small>
                    </span>
                    <span
                      className={cn(
                        'text-xs font-medium',
                        call.status === 'completed' && 'text-green',
                        call.status === 'skipped' && 'text-gold',
                        call.status === 'failed' && 'text-red',
                      )}
                    >
                      {call.status === 'completed'
                        ? '完成'
                        : call.status === 'skipped'
                          ? call.modelSource === 'checkpoint'
                            ? '断点复用'
                            : '已跳过'
                          : '失败'}
                    </span>
                  </summary>
                  <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-3">
                    {(
                      [
                        ['耗时', `${call.durationMs} ms`],
                        [
                          '总 Token',
                          call.totalTokens === null ? '端点未返回' : String(call.totalTokens),
                        ],
                        [
                          '输入 Token',
                          call.promptTokens === null ? '端点未返回' : String(call.promptTokens),
                        ],
                        [
                          '输出 Token',
                          call.completionTokens === null
                            ? '端点未返回'
                            : String(call.completionTokens),
                        ],
                        ['结束原因', call.finishReason ?? '端点未返回'],
                        ['错误代码', call.errorCode ?? '无'],
                        [
                          '来源',
                          call.modelSource === 'fallback'
                            ? '备用模型'
                            : call.modelSource === 'checkpoint'
                              ? '断点'
                              : '主模型',
                        ],
                        ['失败分类', call.failureClass ?? '无'],
                        ['协议', call.provider ?? '无'],
                        ['端点', call.endpoint ?? '无'],
                        ['状态码', call.statusCode ?? '无'],
                        ['上游类型', call.upstreamType ?? '无'],
                        ['上游代码', call.upstreamCode ?? '无'],
                        ['上游消息', call.upstreamMessage ?? '无'],
                        ['请求 ID', call.requestId ?? '无'],
                        ['重试后退', call.retryAfterMs === null ? '无' : `${call.retryAfterMs} ms`],
                        [
                          '输入预估',
                          call.inputTokenEstimate === null ? '无' : String(call.inputTokenEstimate),
                        ],
                        [
                          '输出上限',
                          call.outputTokenLimit === null ? '无' : String(call.outputTokenLimit),
                        ],
                        ['窗口', call.contextWindow === null ? '无' : String(call.contextWindow)],
                      ] as const
                    ).map(([term, value]) => (
                      <div key={term} className="flex gap-1.5">
                        <dt className="text-dim">{term}</dt>
                        <dd className="text-ink">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-2 text-xs">
                    <strong className="text-dim">返回字段</strong>
                    <span className="ml-1.5 text-muted">
                      {call.returnedFields.length > 0
                        ? call.returnedFields.join('、')
                        : '无可用字段'}
                    </span>
                  </div>
                  {call.contextTrimmedEntries && call.contextTrimmedEntries.length > 0 && (
                    <div className="mt-2 text-xs">
                      <strong className="text-dim">裁剪条目</strong>
                      <span className="ml-1.5 text-muted">
                        {call.contextTrimmedEntries.join('、')}
                      </span>
                    </div>
                  )}
                  {call.errorDetail && (
                    <p className="mt-2 rounded bg-abyss/60 p-2 text-xs leading-relaxed text-red-200">
                      {call.errorDetail}
                    </p>
                  )}
                </details>
              ))}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
