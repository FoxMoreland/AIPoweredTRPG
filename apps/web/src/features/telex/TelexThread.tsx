import type { TelexContact, TelexMessage } from '@aipowered-trpg/domain';
import { Send } from 'lucide-react';

import { Button } from '../../components/ui/button';
import { Skeleton, Textarea } from '../../components/ui/primitives';
import { cn } from '../../lib/utils';

function messageOriginLabel(message: TelexMessage, contact: TelexContact): string {
  if (message.direction === 'outgoing') return '玩家发出';
  return `${contact.displayName} · ${message.origin === 'initiative' ? '主动来电' : '回复'}`;
}

/** 单个联系人的电报线程：往来消息、草稿撰写区与“作为一回合发送”。 */
export function TelexThread({
  contact,
  messages,
  loading,
  draft,
  sending,
  onDraftChange,
  onSend,
}: {
  contact: TelexContact;
  messages: TelexMessage[];
  loading: boolean;
  draft: string;
  sending: boolean;
  onDraftChange: (next: string) => void;
  onSend: () => void;
}) {
  return (
    <div className="panel flex min-h-[28rem] flex-col">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-line px-4 py-3">
        <strong className="font-serif-cn text-lg font-semibold text-ink">
          {contact.displayName}
        </strong>
        <span className="text-xs text-dim">
          {contact.stationName} · {contact.number}
        </span>
      </header>

      <div className="flex-1 space-y-3 px-4 py-4" aria-live="polite">
        {loading && (
          <div className="space-y-3">
            <Skeleton className="h-16 w-3/4" />
            <Skeleton className="ml-auto h-16 w-2/3" />
            <Skeleton className="h-16 w-1/2" />
          </div>
        )}
        {!loading && messages.length === 0 && (
          <p className="py-10 text-center text-sm text-dim">尚无往来电报。</p>
        )}
        {messages.map((message) => (
          <article
            key={message.id}
            className={cn(
              'max-w-[85%] rounded-lg border px-3.5 py-2.5',
              message.direction === 'outgoing'
                ? 'ml-auto border-gold/30 bg-gold/[0.08]'
                : 'border-line bg-panel-strong/60',
            )}
          >
            <span className="text-[11px] tracking-wide text-dim">
              {messageOriginLabel(message, contact)}
            </span>
            <p className="narrative mt-1 text-sm text-ink">{message.body}</p>
            <small className="mt-1 block text-[11px] text-dim">
              第 {message.sentAtTurn} 回合 · {message.status}
            </small>
          </article>
        ))}
      </div>

      <div className="space-y-2 border-t border-line px-4 py-3">
        <Textarea
          value={draft}
          rows={4}
          maxLength={2000}
          placeholder="撰写电报草稿……"
          onChange={(event) => onDraftChange(event.target.value)}
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] text-dim">{draft.length}/2000 · 自动保存</span>
          <Button variant="primary" disabled={sending || !draft.trim()} onClick={onSend}>
            <Send size={16} /> {sending ? '正在提交……' : '作为一回合发送'}
          </Button>
        </div>
      </div>
    </div>
  );
}
