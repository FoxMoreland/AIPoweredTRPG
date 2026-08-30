import { AlertTriangle, Eye, EyeOff } from 'lucide-react';

import { cn } from '../../lib/utils';

interface MemoryHeaderProps {
  authorView: boolean;
  onToggleAuthorView: () => void;
}

export function MemoryHeader({ authorView, onToggleAuthorView }: MemoryHeaderProps) {
  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.3em] text-gold/80">LAYERED MEMORY</p>
          <h1 className="font-serif-cn text-3xl font-bold text-ink">分层记忆</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
            历史剧情保存全部正式正文；其他栏目只展示主角已经知道的事实、关系与约定。
          </p>
        </div>
        <button
          type="button"
          aria-pressed={authorView}
          onClick={onToggleAuthorView}
          className={cn(
            'flex h-10 items-center gap-2 rounded-lg border px-3.5 text-sm transition-colors',
            authorView
              ? 'border-gold/60 bg-gold/15 font-medium text-gold'
              : 'border-line bg-panel-strong/60 text-muted hover:border-gold/40 hover:text-ink',
          )}
        >
          {authorView ? <Eye size={17} /> : <EyeOff size={17} />}
          <span>{authorView ? '作者视角 · 剧透' : '作者视角'}</span>
        </button>
      </header>
      {authorView && (
        <div className="flex items-center gap-2 rounded-xl border border-gold/40 bg-gold/10 p-3 text-sm text-gold">
          <AlertTriangle size={17} className="shrink-0" />{' '}
          当前展示隐藏伏笔、导演计划与角色未知信息。
        </div>
      )}
    </>
  );
}
