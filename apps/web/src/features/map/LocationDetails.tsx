import type { PlayerMapEdge, PlayerMapNode } from '@aipowered-trpg/domain';
import { Navigation } from 'lucide-react';

import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/primitives';

interface LocationDetailsProps {
  location: PlayerMapNode;
  edges: PlayerMapEdge[];
  allLocations: PlayerMapNode[];
  reachable: boolean;
  onMove: (location: PlayerMapNode) => void;
}

export function LocationDetails({
  location,
  edges,
  allLocations,
  reachable,
  onMove,
}: LocationDetailsProps) {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-[11px] font-semibold tracking-[0.25em] text-gold/80">
          {location.source === 'generated' ? '本存档生成' : '世界地点'}
        </p>
        <h2 className="font-serif-cn text-xl font-bold text-ink">{location.name}</h2>
        {location.aliases.length > 0 && (
          <p className="mt-1 text-xs text-dim">别名：{location.aliases.join('、')}</p>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Badge>{location.scale}</Badge>
        <Badge>{location.type}</Badge>
        {location.telexTerminal && <Badge tone="gold">电报终端</Badge>}
      </div>
      <p className="text-sm leading-relaxed text-muted">{location.description}</p>
      <dl className="space-y-2 text-xs">
        <div className="flex gap-3">
          <dt className="w-16 shrink-0 text-dim">所属地点</dt>
          <dd className="min-w-0 flex-1 text-ink">
            {allLocations.find((item) => item.id === location.parentLocationId)?.name ?? '—'}
          </dd>
        </div>
        <div className="flex gap-3">
          <dt className="w-16 shrink-0 text-dim">首次发现</dt>
          <dd className="min-w-0 flex-1 text-ink">
            {location.firstDiscoveredTurn === null
              ? '未知'
              : `第 ${location.firstDiscoveredTurn} 回合`}
          </dd>
        </div>
        <div className="flex gap-3">
          <dt className="w-16 shrink-0 text-dim">最近到访</dt>
          <dd className="min-w-0 flex-1 text-ink">
            {location.lastVisitedTurn === null ? '尚未到访' : `第 ${location.lastVisitedTurn} 回合`}
          </dd>
        </div>
        <div className="flex gap-3">
          <dt className="w-16 shrink-0 text-dim">已知设施</dt>
          <dd className="min-w-0 flex-1 text-ink">
            {location.facilities.join('、') || '暂无确认信息'}
          </dd>
        </div>
      </dl>
      <div>
        <h3 className="text-xs font-semibold tracking-wide text-gold">已知连接</h3>
        <ul className="mt-1.5 space-y-1 text-xs text-muted">
          {edges.length === 0 ? (
            <li>暂无已知路线</li>
          ) : (
            edges.map((edge) => {
              const otherId =
                edge.fromLocationId === location.id ? edge.toLocationId : edge.fromLocationId;
              return (
                <li key={edge.id}>
                  {allLocations.find((item) => item.id === otherId)?.name ?? otherId} ·{' '}
                  {edge.travelTurns} 时段
                  {!edge.accessible && edge.blockedReason ? ` · ${edge.blockedReason}` : ''}
                </li>
              );
            })
          )}
        </ul>
      </div>
      {location.relatedEvents.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold tracking-wide text-gold">相关事件</h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-muted">
            {location.relatedEvents.map((event, index) => (
              <li key={`${index}:${event}`}>{event}</li>
            ))}
          </ul>
        </div>
      )}
      {!location.current && (
        <div className="space-y-1.5">
          <Button
            variant="primary"
            className="w-full"
            disabled={!reachable}
            onClick={() => onMove(location)}
          >
            <Navigation size={16} /> 前往这里
          </Button>
          {!reachable && <p className="text-center text-xs text-dim">当前没有已知的可达路线。</p>}
        </div>
      )}
    </div>
  );
}
