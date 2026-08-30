import { ChevronsDown, ChevronsUp, RotateCcw, Settings2, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { Button } from '../ui/button';
import { cn } from '../../lib/utils';
import {
  useReaderPreferences,
  type ReaderFontSize,
  type ReaderLeading,
  type ReaderWidth,
} from './reader-preferences';

const fontOptions: Array<{ value: ReaderFontSize; label: string }> = [
  { value: 'compact', label: '紧凑' },
  { value: 'comfortable', label: '舒适' },
  { value: 'large', label: '大字' },
];
const widthOptions: Array<{ value: ReaderWidth; label: string }> = [
  { value: 'narrow', label: '窄' },
  { value: 'standard', label: '标准' },
  { value: 'wide', label: '宽' },
];
const leadingOptions: Array<{ value: ReaderLeading; label: string }> = [
  { value: 'compact', label: '紧凑' },
  { value: 'comfortable', label: '舒适' },
];

export function ReaderSurface({
  children,
  className,
  resetKey,
  scrollable = true,
  toolbarLabel = '正文阅读工具栏',
}: {
  children: ReactNode;
  className?: string;
  resetKey?: string | number | null;
  scrollable?: boolean;
  toolbarLabel?: string;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { preferences, updatePreferences, resetPreferences } = useReaderPreferences();

  useEffect(() => {
    if (resetKey === undefined || !scrollRef.current) return;
    if (typeof scrollRef.current.scrollTo === 'function') {
      scrollRef.current.scrollTo({ top: 0, behavior: 'auto' });
    } else {
      scrollRef.current.scrollTop = 0;
    }
  }, [resetKey]);

  const scrollTo = (position: 'top' | 'bottom') => {
    if (!scrollRef.current) return;
    const top = position === 'top' ? 0 : scrollRef.current.scrollHeight;
    if (typeof scrollRef.current.scrollTo === 'function') {
      scrollRef.current.scrollTo({ top, behavior: 'smooth' });
    } else {
      scrollRef.current.scrollTop = top;
    }
  };

  const widthClass = {
    narrow: 'max-w-[44rem]',
    standard: 'max-w-[56rem]',
    wide: 'max-w-[64rem]',
  }[preferences.width];
  const fontClass = {
    compact: 'text-[15px]',
    comfortable: 'text-[17px]',
    large: 'text-[19px]',
  }[preferences.fontSize];
  const leadingClass = preferences.leading === 'compact' ? 'leading-[1.7]' : 'leading-[1.9]';

  return (
    <section
      className={cn(
        'reader-surface relative flex min-h-0 flex-1 flex-col overflow-hidden',
        className,
      )}
    >
      <div className="reader-toolbar absolute inset-x-2 top-2 z-10 flex h-8 items-center justify-between gap-2 px-2 transition-opacity">
        <span className="text-[11px] font-semibold tracking-[0.16em] text-dim">{toolbarLabel}</span>
        <div className="flex items-center gap-1" aria-label={toolbarLabel}>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title="回到正文开头"
            aria-label="回到正文开头"
            onClick={() => scrollTo('top')}
          >
            <ChevronsUp size={16} />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title="跳到正文结尾"
            aria-label="跳到正文结尾"
            onClick={() => scrollTo('bottom')}
          >
            <ChevronsDown size={16} />
          </Button>
          <Button
            type="button"
            variant={settingsOpen ? 'secondary' : 'ghost'}
            size="icon"
            title="阅读设置"
            aria-label="阅读设置"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((open) => !open)}
          >
            <Settings2 size={16} />
          </Button>
        </div>
        {settingsOpen && (
          <div className="absolute right-3 top-11 z-20 w-64 rounded-lg border border-line bg-panel-strong p-3 shadow-xl">
            <div className="mb-2 flex items-center justify-between">
              <strong className="text-xs text-ink">阅读设置</strong>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                title="关闭阅读设置"
                aria-label="关闭阅读设置"
                onClick={() => setSettingsOpen(false)}
              >
                <X size={14} />
              </Button>
            </div>
            <PreferenceGroup
              label="字号"
              value={preferences.fontSize}
              options={fontOptions}
              onChange={(value) => updatePreferences({ fontSize: value })}
            />
            <PreferenceGroup
              label="正文宽度"
              value={preferences.width}
              options={widthOptions}
              onChange={(value) => updatePreferences({ width: value })}
            />
            <PreferenceGroup
              label="行距"
              value={preferences.leading}
              options={leadingOptions}
              onChange={(value) => updatePreferences({ leading: value })}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-2 w-full justify-start"
              onClick={resetPreferences}
            >
              <RotateCcw size={14} /> 恢复默认设置
            </Button>
          </div>
        )}
      </div>
      <div
        ref={scrollRef}
        className={cn(
          'reader-scroll min-h-0 flex-1 overscroll-contain scrollbar-gutter-stable',
          scrollable ? 'overflow-y-auto' : 'overflow-visible',
        )}
      >
        <div
          data-reader-font-size={preferences.fontSize}
          data-reader-width={preferences.width}
          data-reader-leading={preferences.leading}
          className={cn(
            'reader-content mx-auto w-full px-5 pb-8 pt-10 font-serif-cn text-ink',
            widthClass,
            fontClass,
            leadingClass,
          )}
        >
          {children}
        </div>
      </div>
    </section>
  );
}

function PreferenceGroup<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="mb-3 space-y-1.5">
      <span className="block text-[11px] text-dim">{label}</span>
      <div className="grid grid-cols-3 gap-1">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            className={cn(
              'rounded border px-2 py-1 text-xs transition-colors',
              value === option.value
                ? 'border-gold/50 bg-gold/10 text-gold'
                : 'border-line text-muted hover:border-gold/40 hover:text-ink',
            )}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
