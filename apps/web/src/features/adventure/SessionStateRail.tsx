import type { PlayerSessionState } from '@aipowered-trpg/domain';
import { ArchiveRestore, MapPinned, PanelRightClose, Users } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';

type InspectorTab = 'scene' | 'location' | 'relationship';

/** 独立滚动的状态检查器；模型方案选择位于场景工具栏。 */
export function SessionStateRail({
  state,
  className,
  onClose,
}: {
  state: PlayerSessionState['state'];
  className?: string;
  onClose?: () => void;
}) {
  const [tab, setTab] = useState<InspectorTab>('scene');

  return (
    <aside
      className={cn('panel flex min-h-0 flex-col overflow-hidden', className)}
      aria-label="状态检查器"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-line px-3 py-2">
        <strong className="font-serif-cn text-sm text-ink">状态检查器</strong>
        {onClose && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title="关闭状态检查器"
            aria-label="关闭状态检查器"
            onClick={onClose}
          >
            <PanelRightClose size={16} />
          </Button>
        )}
      </div>
      <div
        className="grid shrink-0 grid-cols-3 border-b border-line"
        role="tablist"
        aria-label="状态类别"
      >
        <InspectorTabButton active={tab === 'scene'} onClick={() => setTab('scene')}>
          <ArchiveRestore size={14} /> 场景
        </InspectorTabButton>
        <InspectorTabButton active={tab === 'location'} onClick={() => setTab('location')}>
          <MapPinned size={14} /> 地点
        </InspectorTabButton>
        <InspectorTabButton active={tab === 'relationship'} onClick={() => setTab('relationship')}>
          <Users size={14} /> 关系
        </InspectorTabButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3 text-sm" role="tabpanel">
        {tab === 'scene' && (
          <div className="space-y-5">
            <section className="space-y-2">
              <h3 className="font-serif-cn font-semibold text-ink">在场人物</h3>
              <div className="flex flex-wrap gap-1.5">
                {state.presentCharacters.map((character) => (
                  <span
                    key={character.id}
                    className="rounded-full border border-line bg-panel-strong/60 px-2.5 py-0.5 text-xs text-muted"
                  >
                    {character.name}
                  </span>
                ))}
                {state.presentCharacters.length === 0 && (
                  <span className="text-xs text-dim">当前没有其他在场人物。</span>
                )}
              </div>
            </section>
            <section className="space-y-2">
              <h3 className="font-serif-cn font-semibold text-ink">剧情机会</h3>
              <small className="block text-xs text-dim">可稍后处理，不限制自由行动。</small>
              {state.storyOpportunities.map((opportunity) => (
                <p
                  key={opportunity.id}
                  title={opportunity.objective}
                  className="text-xs leading-relaxed text-muted"
                >
                  {opportunity.title}
                </p>
              ))}
              {state.storyOpportunities.length === 0 && (
                <p className="text-xs leading-relaxed text-dim">当前没有待触发的剧情机会。</p>
              )}
            </section>
          </div>
        )}
        {tab === 'location' && (
          <section className="space-y-2">
            <h3 className="font-serif-cn font-semibold text-ink">已知可达地点</h3>
            <p className="text-xs leading-relaxed text-dim">从当前位置出发的已知路线和预计行程。</p>
            {state.reachableLocations.map((location) => (
              <div
                key={location.id}
                className={cn(
                  'rounded-lg border border-line bg-panel-strong/45 p-2.5',
                  !location.accessible && 'opacity-65',
                )}
              >
                <strong className="block text-xs text-ink">
                  {location.name}
                  {location.isGate ? ' · 门户' : ''}
                </strong>
                <span className="mt-1 block text-[11px] text-muted">
                  {location.areaName} · 约 {location.travelTurns} 个时间单位
                </span>
                {!location.accessible && location.blockedReason && (
                  <span className="mt-1 block text-[11px] text-red">{location.blockedReason}</span>
                )}
              </div>
            ))}
            {state.reachableLocations.length === 0 && (
              <p className="text-xs leading-relaxed text-dim">当前没有已知可达地点。</p>
            )}
          </section>
        )}
        {tab === 'relationship' && (
          <section className="space-y-3">
            <h3 className="font-serif-cn font-semibold text-ink">人物关系</h3>
            {state.relationships.map((relation) => (
              <div key={relation.targetId} className="space-y-1 border-l-2 border-line pl-2.5">
                <strong className="block text-[13px] text-ink">{relation.targetName}</strong>
                <span className="block text-xs text-muted">
                  信任：{relation.dimensions.privateTrust}
                </span>
                <span className="block text-xs text-muted">
                  政治相容：{relation.dimensions.politicalCompatibility}
                </span>
              </div>
            ))}
            {state.relationships.length === 0 && (
              <p className="text-xs leading-relaxed text-dim">当前没有可显示的人物关系。</p>
            )}
          </section>
        )}
      </div>
    </aside>
  );
}

function InspectorTabButton({
  active,
  children,
  onClick,
}: {
  active: boolean;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      className={cn(
        'flex h-9 items-center justify-center gap-1 text-xs transition-colors',
        active ? 'border-b-2 border-gold text-gold' : 'text-dim hover:text-ink',
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
