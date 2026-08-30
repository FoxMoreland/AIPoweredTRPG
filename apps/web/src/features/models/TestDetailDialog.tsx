import { CircleCheck, CircleX } from 'lucide-react';
import type { ModelRoleTestResponse, ModelSimulationStep } from '@aipowered-trpg/domain';

import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { formatTestTime, formatTokens, roleLabels } from './roles';

export type TestDialogState =
  | { kind: 'role'; result: ModelRoleTestResponse }
  | { kind: 'simulation'; step: ModelSimulationStep };

interface TestDetailData {
  role: ModelRoleTestResponse['role'];
  mode: 'text' | 'structured';
  status: 'completed' | 'failed';
  model: string;
  durationMs: number;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  finishReason: string | null;
  returnedFields: string[];
  errorCode: string | null;
  detail: string | null;
}

/** 单项测试 / 整套测试步骤的详细报告弹窗。 */
export function TestDetailDialog({
  state,
  simulationTestedAt,
  onClose,
}: {
  state: TestDialogState;
  simulationTestedAt: string | null;
  onClose: () => void;
}) {
  const result: TestDetailData = state.kind === 'role' ? state.result : state.step;
  const title =
    state.kind === 'role'
      ? `${roleLabels[state.result.role].title}单项测试`
      : `${roleLabels[state.step.role].title}整套测试详情`;
  const testedAt = state.kind === 'role' ? state.result.testedAt : simulationTestedAt;
  const passed = result.status === 'completed';

  const rows: Array<[string, string]> = [
    ['模型', result.model],
    ['调用模式', result.mode === 'structured' ? 'JSON结构化输出' : '普通文本生成'],
    ['延迟', `${result.durationMs} ms`],
    ['总Token', formatTokens(result.totalTokens)],
    ['输入Token', formatTokens(result.promptTokens)],
    ['输出Token', formatTokens(result.completionTokens)],
    ['结束原因', result.finishReason ?? '端点未返回'],
    ['测试时间', testedAt ? formatTestTime(testedAt) : '本次整套测试'],
  ];

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <p className="text-[11px] font-semibold tracking-[0.3em] text-gold/80">
            MODEL TEST REPORT
          </p>
          <DialogTitle>{title}</DialogTitle>
          <span
            className={`inline-flex items-center gap-1 text-sm font-medium ${
              passed ? 'text-green' : 'text-red'
            }`}
          >
            {passed ? <CircleCheck size={16} /> : <CircleX size={16} />}
            {passed ? '测试通过' : '测试失败'}
          </span>
        </DialogHeader>
        <dl className="grid gap-3 sm:grid-cols-2">
          {rows.map(([term, value]) => (
            <div key={term} className="rounded-lg border border-line bg-panel-strong/50 px-3 py-2">
              <dt className="text-[11px] tracking-wide text-dim">{term}</dt>
              <dd className="mt-0.5 text-sm break-all text-ink">{value}</dd>
            </div>
          ))}
        </dl>
        <section className="mt-4 space-y-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted">模型返回字段</h3>
          {result.returnedFields.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {result.returnedFields.map((field) => (
                <code
                  key={field}
                  className="rounded border border-line bg-panel-strong px-1.5 py-0.5 text-xs text-gold"
                >
                  {field}
                </code>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted">没有可验证的返回字段。</p>
          )}
        </section>
        {result.errorCode && (
          <section className="mt-4 space-y-2 rounded-lg border border-red/35 bg-red/10 p-3">
            <h3 className="text-xs font-semibold tracking-wide text-red">错误信息</h3>
            <p>
              <code className="text-xs text-red">{result.errorCode}</code>
            </p>
            <p className="text-sm leading-relaxed text-red-200">
              {result.detail ?? '模型测试失败，但端点没有返回更多信息。'}
            </p>
          </section>
        )}
        <div className="mt-5 flex justify-end">
          <Button variant="primary" onClick={onClose}>
            关闭
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
