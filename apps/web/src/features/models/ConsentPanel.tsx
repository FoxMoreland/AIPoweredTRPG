import { CircleCheck, LoaderCircle, ShieldAlert } from 'lucide-react';

import { Button } from '../../components/ui/button';
import type { ModelEndpointConsentStatus } from './api';
import { formatTestTime } from './roles';

/**
 * 首次使用端点确认：方案保存后，需确认游戏会调用的远程模型端点，
 * 之后创建存档与正式回合才允许使用该方案。
 */
export function ConsentPanel({
  status,
  pending,
  onConfirm,
}: {
  status: ModelEndpointConsentStatus | undefined;
  pending: boolean;
  onConfirm: () => void;
}) {
  if (!status) return null;

  if (!status.required) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-dim">
        <CircleCheck size={13} className="text-green" />
        {status.consentedAt
          ? `远程模型端点已确认（${formatTestTime(status.consentedAt)}），游玩时允许调用。`
          : '远程模型端点已确认，游玩时允许调用。'}
      </p>
    );
  }

  return (
    <div className="panel space-y-3 border-gold/35 p-4">
      <div className="flex items-center gap-2 text-gold">
        <ShieldAlert size={16} />
        <strong className="text-sm font-semibold">首次使用端点确认</strong>
      </div>
      <p className="text-[13px] leading-relaxed text-muted">
        游戏会把当前回合所需的最小剧情上下文发送到以下模型端点：
      </p>
      <ul className="space-y-1">
        {status.endpoints.map((endpoint) => (
          <li key={endpoint}>
            <code className="rounded border border-line bg-panel-strong px-1.5 py-0.5 text-xs break-all text-gold">
              {endpoint}
            </code>
          </li>
        ))}
      </ul>
      <p className="text-[13px] leading-relaxed text-muted">
        是否允许这套方案在主动游玩时使用这些端点？修改任一职责的接口地址或模型后，需要重新确认。
      </p>
      <div>
        <Button variant="primary" size="sm" disabled={pending} onClick={onConfirm}>
          {pending ? <LoaderCircle className="animate-spin" size={14} /> : null}
          {pending ? '确认中……' : '确认使用这些端点'}
        </Button>
      </div>
    </div>
  );
}
