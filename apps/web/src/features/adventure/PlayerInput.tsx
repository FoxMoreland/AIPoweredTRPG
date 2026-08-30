import { PanelBottomClose, RefreshCw, Send, Settings2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';

import { Button } from '../../components/ui/button';
import { Label, Textarea } from '../../components/ui/primitives';
import { cn } from '../../lib/utils';
import type { AdventureDraft } from './draft-persistence';
import {
  detailDescription,
  freedomDescription,
  narrativeCombinationDescription,
  narrativeLengthRange,
  suggestedNarrativeTokens,
} from './narrative-controls';

/** 行动输入区：模式切换、自由度/细节度滑杆、组合效果说明与 Ctrl+Enter 提交。 */
export function PlayerInput({
  draft,
  onDraftChange,
  locked,
  attemptPresent,
  hasTurns,
  restartable,
  failed,
  editingRestart,
  clarification,
  failurePanel,
  onSubmit,
  onEnterEditRestart,
  onRestart,
  onSafeRetry,
  onRegenerate,
  onCollapse,
}: {
  draft: AdventureDraft;
  onDraftChange: (patch: Partial<AdventureDraft>) => void;
  locked: boolean;
  attemptPresent: boolean;
  hasTurns: boolean;
  restartable: boolean;
  failed: boolean;
  editingRestart: boolean;
  clarification: boolean;
  failurePanel: ReactNode;
  onSubmit: () => void;
  onEnterEditRestart: () => void;
  onRestart: () => void;
  onSafeRetry: () => void;
  onRegenerate: () => void;
  onCollapse: () => void;
}) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const length = narrativeLengthRange(draft.inputMode, draft.freedom, draft.detail);
  const suggestedTokens = suggestedNarrativeTokens(draft.inputMode, draft.freedom, draft.detail);
  const primaryLabel = restartable
    ? clarification
      ? '补充说明并重新尝试'
      : editingRestart
        ? '重新尝试本回合'
        : '修改后重新尝试'
    : draft.inputMode === 'story'
      ? '推进剧情'
      : '执行行动';

  const handlePrimary = () => {
    if (restartable) {
      if (editingRestart) onRestart();
      else onEnterEditRestart();
    } else {
      onSubmit();
    }
  };

  return (
    <div className="player-input relative space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex gap-2" aria-label="输入模式" role="group">
          {[
            { mode: 'story' as const, label: '剧情模式' },
            { mode: 'action' as const, label: '行动模式' },
          ].map(({ mode, label }) => (
            <button
              key={mode}
              type="button"
              aria-pressed={draft.inputMode === mode}
              disabled={locked}
              onClick={() => onDraftChange({ inputMode: mode })}
              className={cn(
                'rounded-lg border px-3 py-1 text-sm transition-colors disabled:opacity-45',
                draft.inputMode === mode
                  ? 'border-gold/60 bg-gold/15 text-gold'
                  : 'border-line text-muted hover:border-gold/40 hover:text-ink',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant={advancedOpen ? 'secondary' : 'ghost'}
            size="sm"
            title="展开叙事设置"
            aria-label="展开叙事设置"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((open) => !open)}
          >
            <Settings2 size={15} /> 叙事设置
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title="收起输入栏"
            aria-label="收起输入栏"
            onClick={onCollapse}
          >
            <PanelBottomClose size={16} />
          </Button>
        </div>
      </div>

      <div
        className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted"
        aria-live="polite"
      >
        <span>{draft.inputMode === 'story' ? '剧情模式' : '行动模式'}</span>
        <span>自由度 {draft.freedom}</span>
        <span>细节度 {draft.detail}</span>
        <span>
          预计正文 {length.min}～{length.max} 字
        </span>
      </div>

      {advancedOpen && (
        <div className="player-input-advanced absolute bottom-[calc(100%+0.5rem)] right-0 z-20 w-[min(38rem,calc(100vw-2rem))] rounded-lg border border-line bg-panel-strong p-3 shadow-2xl">
          <p className="mb-2 text-xs leading-relaxed text-muted">
            {draft.inputMode === 'story'
              ? '以第三人称描述希望发生的剧情，系统会在正典范围内组织叙事并推进。'
              : '输入主角的发言、措施或现场反应，由系统判定后继续故事。'}
          </p>
          <div className="grid gap-3 min-[900px]:grid-cols-2">
            {[
              {
                id: 'narrative-freedom',
                label: '叙事自由度',
                value: draft.freedom,
                scale: ['严格跟随', '平衡补全', '高度自主'],
                description: freedomDescription(draft.inputMode, draft.freedom),
                patch: 'freedom' as const,
              },
              {
                id: 'narrative-detail',
                label: '叙事细节度',
                value: draft.detail,
                scale: ['统括简述', '完整描写', '精细展开'],
                description: detailDescription(draft.detail),
                patch: 'detail' as const,
              },
            ].map((control) => (
              <div key={control.id} className="space-y-1">
                <div className="flex items-center justify-between">
                  <Label htmlFor={control.id}>{control.label}</Label>
                  <output htmlFor={control.id} className="font-serif-cn text-sm text-gold">
                    {control.value}
                  </output>
                </div>
                <input
                  id={control.id}
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={control.value}
                  disabled={locked}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    onDraftChange(
                      control.patch === 'freedom' ? { freedom: value } : { detail: value },
                    );
                  }}
                  className="w-full accent-gold disabled:opacity-45"
                />
                <div className="flex justify-between text-[11px] text-dim" aria-hidden="true">
                  {control.scale.map((mark) => (
                    <span key={mark}>{mark}</span>
                  ))}
                </div>
                <p className="text-[11px] leading-relaxed text-muted">{control.description}</p>
              </div>
            ))}
          </div>

          <div
            className="space-y-1.5 rounded-lg border border-line bg-panel-strong/40 p-3"
            aria-live="polite"
          >
            <strong className="text-xs font-semibold tracking-wide text-gold">组合效果</strong>
            <span className="block text-xs leading-relaxed text-ink">
              {narrativeCombinationDescription(draft.inputMode, draft.freedom, draft.detail)}
            </span>
            <small className="block text-[11px] leading-relaxed text-dim">
              建议叙事模型输出上限不低于约 {suggestedTokens} Token，实际长度仍受模型能力影响。
            </small>
          </div>
        </div>
      )}

      {failurePanel}

      <div className="space-y-1.5">
        <Label htmlFor="player-action" className="text-[13px] text-ink">
          {draft.inputMode === 'story' ? '希望本轮叙述什么剧情？' : '主角准备怎么做？'}
        </Label>
        <Textarea
          id="player-action"
          value={draft.text}
          maxLength={4000}
          disabled={locked}
          rows={3}
          className="h-[5.5rem] min-h-0 resize-none"
          placeholder={
            draft.inputMode === 'story'
              ? '例如：主角抵达入口后先观察环境，再与在场人物交谈。'
              : '例如：我向负责核验的人出示选拔文书，并观察前庭的动静。'
          }
          onChange={(event) => onDraftChange({ text: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              if (restartable && editingRestart) onRestart();
              else onSubmit();
            }
          }}
        />
        <p className="player-input-hint text-[11px] text-dim">Ctrl+Enter 提交；Enter 换行。</p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {restartable ? (
          <>
            {failed && (
              <Button variant="ghost" onClick={onSafeRetry}>
                <RefreshCw size={16} /> 安全重试
              </Button>
            )}
            <Button
              variant="primary"
              disabled={editingRestart && !draft.text.trim()}
              onClick={handlePrimary}
            >
              <Send size={16} /> {primaryLabel}
            </Button>
          </>
        ) : (
          <Button
            variant="primary"
            disabled={!draft.text.trim() || attemptPresent}
            onClick={onSubmit}
          >
            <Send size={16} /> {primaryLabel}
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          disabled={!hasTurns || attemptPresent}
          onClick={onRegenerate}
        >
          <RefreshCw size={14} /> 使用当前设置重新生成本轮
        </Button>
      </div>

      {restartable && editingRestart && (
        <small className="player-input-secondary-note block text-[11px] leading-relaxed text-dim">
          {clarification
            ? '补充后的输入会直接替代本次未执行的解析尝试；原输入不会成为正式回合。'
            : '上一次失败尝试仍保留在本机诊断记录中，但不会成为正式回合；提交后将使用当前文本、模式、自由度与细节度重新处理。'}
        </small>
      )}
    </div>
  );
}
