import type { PlayerMapNode } from '@aipowered-trpg/domain';

import { cn } from '../../lib/utils';

interface LocationListProps {
  nodes: PlayerMapNode[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

export function LocationList({ nodes, selectedId, onSelect }: LocationListProps) {
  if (nodes.length === 0) return null;
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-label="地点列表">
      {nodes.map((node) => (
        <button
          key={node.id}
          type="button"
          onClick={() => onSelect(node.id)}
          className={cn(
            'panel flex items-center justify-between gap-2 px-3.5 py-2.5 text-left text-sm transition-colors hover:border-gold/40',
            node.id === selectedId && 'border-gold/50 bg-gold/5',
          )}
        >
          <span className="min-w-0 truncate text-ink">{node.name}</span>
          <small className={cn('shrink-0 text-[11px]', node.current ? 'text-gold' : 'text-dim')}>
            {node.current ? '当前位置' : node.visited ? '已到访' : '已知'}
          </small>
        </button>
      ))}
    </div>
  );
}
