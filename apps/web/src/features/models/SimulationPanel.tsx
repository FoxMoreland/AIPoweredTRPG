import { Activity, CircleCheck, CircleX, LoaderCircle } from 'lucide-react';
import type { ModelProfileSimulationResponse, ModelSimulationStep } from '@aipowered-trpg/domain';

import { Button } from '../../components/ui/button';
import { formatTestTime, formatTokens, roleLabels } from './roles';

/** 整套方案模拟运行：依次调用十五个职责并展示逐职责结果。 */
export function SimulationPanel({
  hasProfile,
  hasDirtyRoles,
  savingProfile,
  running,
  result,
  stale,
  onRun,
  onOpenStep,
}: {
  hasProfile: boolean;
  hasDirtyRoles: boolean;
  savingProfile: boolean;
  running: boolean;
  result: ModelProfileSimulationResponse | null;
  stale: boolean;
  onRun: () => void;
  onOpenStep: (step: ModelSimulationStep) => void;
}) {
  const disabled = !hasProfile || hasDirtyRoles || running || savingProfile;

  return (
    <section aria-labelledby="profile-simulation-title" className="panel space-y-4 p-5">
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold tracking-[0.3em] text-gold/80">FULL PROFILE TEST</p>
        <h2 id="profile-simulation-title" className="font-serif-cn text-xl font-semibold text-ink">
          整套方案模拟运行
        </h2>
        <p className="max-w-3xl text-[13px] leading-relaxed text-muted">
          使用固定、无剧透的测试场景依次调用十五个职责，验证文本生成、JSON结构化输出和跨模型衔接。测试会产生实际模型调用费用，但不会创建存档、改变状态或写入记忆。
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="primary"
          disabled={disabled}
          title={hasDirtyRoles ? '请先保存全部模型参数' : '依次测试全部十五个职责'}
          onClick={onRun}
        >
          {running ? <LoaderCircle className="animate-spin" size={16} /> : <Activity size={16} />}
          {running ? '正在模拟运行……' : '测试整套方案'}
        </Button>
        {!hasProfile && (
          <small className="text-xs text-dim">请先保存完整方案，再执行模拟运行。</small>
        )}
      </div>
      {result && (
        <div className="space-y-3" aria-label="整套方案测试结果">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-dim">
            <span>
              上次测试：{formatTestTime(result.testedAt)} · 总耗时 {result.durationMs} ms
            </span>
            {stale && <strong className="font-medium text-gold">配置已更新，此报告可能过期</strong>}
          </div>
          <div className="grid gap-2 lg:grid-cols-2">
            {result.steps.map((step) => {
              const passed = step.status === 'completed';
              return (
                <button
                  type="button"
                  key={step.role}
                  className={`flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors ${
                    passed
                      ? 'border-green/30 bg-green/5 hover:bg-green/10'
                      : 'border-red/30 bg-red/5 hover:bg-red/10'
                  }`}
                  onClick={() => onOpenStep(step)}
                >
                  {passed ? (
                    <CircleCheck size={16} className="mt-0.5 shrink-0 text-green" />
                  ) : (
                    <CircleX size={16} className="mt-0.5 shrink-0 text-red" />
                  )}
                  <span className="min-w-0">
                    <strong className="block text-sm font-semibold text-ink">
                      {roleLabels[step.role].title}
                    </strong>
                    <small className="block text-xs text-muted">
                      {step.model} · {step.mode === 'structured' ? 'JSON' : '文本'} ·{' '}
                      {step.durationMs} ms · {formatTokens(step.totalTokens)}
                    </small>
                    {step.detail && (
                      <small className="block text-xs break-all text-dim">{step.detail}</small>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
