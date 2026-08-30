import type { Edge, Node } from '@xyflow/react';
import type { PlayerMapEdge, PlayerMapNode } from '@aipowered-trpg/domain';
import type { CSSProperties } from 'react';

export type MapNode = Node<{ label: string }>;
export type MapEdge = Edge;

export type MapNodeDragHandler = (
  event: MouseEvent | TouchEvent,
  node: MapNode,
  nodes: MapNode[],
) => void;

export interface MapLayout {
  [locationId: string]: { x: number; y: number };
}

const LAYOUT_KEY = 'aipowered-trpg.map-layout.v1';

export function deterministicPosition(
  location: PlayerMapNode,
  index: number,
  all: PlayerMapNode[],
): { x: number; y: number } {
  const parentIndex = location.parentLocationId
    ? Math.max(
        0,
        all.findIndex((item) => item.id === location.parentLocationId),
      )
    : index;
  const depth = location.parentLocationId ? 1 : 0;
  return { x: depth * 260 + (index % 3) * 32, y: parentIndex * 115 + (index % 2) * 28 };
}

export function canReach(fromId: string | null, toId: string, edges: PlayerMapEdge[]): boolean {
  if (!fromId) return false;
  if (fromId === toId) return true;
  const queue = [fromId];
  const visited = new Set(queue);
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const edge of edges.filter(
      (item) =>
        item.accessible &&
        (item.fromLocationId === current || (item.bidirectional && item.toLocationId === current)),
    )) {
      const nextId = edge.fromLocationId === current ? edge.toLocationId : edge.fromLocationId;
      if (nextId === toId) return true;
      if (!visited.has(nextId)) {
        visited.add(nextId);
        queue.push(nextId);
      }
    }
  }
  return false;
}

export function loadLayout(sessionId: string): MapLayout {
  try {
    const all = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}') as Record<string, MapLayout>;
    return all[sessionId] ?? {};
  } catch {
    return {};
  }
}

export function saveLayout(sessionId: string, layout: MapLayout): void {
  let all: Record<string, MapLayout> = {};
  try {
    all = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}') as typeof all;
  } catch {
    all = {};
  }
  all[sessionId] = layout;
  localStorage.setItem(LAYOUT_KEY, JSON.stringify(all));
}

export function clearLayout(sessionId: string): void {
  let all: Record<string, MapLayout> = {};
  try {
    all = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}') as typeof all;
  } catch {
    all = {};
  }
  delete all[sessionId];
  localStorage.setItem(LAYOUT_KEY, JSON.stringify(all));
}

function nodeStyle(location: PlayerMapNode): CSSProperties {
  const base: CSSProperties = {
    borderRadius: '0.5rem',
    padding: '8px 14px',
    fontSize: '12px',
    width: 'auto',
  };
  if (location.current) {
    return {
      ...base,
      background: 'rgba(199, 169, 107, 0.18)',
      color: '#c7a96b',
      border: '1px solid rgba(199, 169, 107, 0.75)',
      fontWeight: 600,
    };
  }
  if (!location.visited) {
    return {
      ...base,
      background: '#161813',
      color: '#9d9f96',
      border: '1px dashed rgba(223, 212, 183, 0.28)',
    };
  }
  return {
    ...base,
    background: '#1b1e19',
    color: '#e8e4d8',
    border: '1px solid rgba(223, 212, 183, 0.25)',
  };
}

export function buildMapNode(
  location: PlayerMapNode,
  index: number,
  all: PlayerMapNode[],
  saved: MapLayout,
): MapNode {
  return {
    id: location.id,
    position: saved[location.id] ?? deterministicPosition(location, index, all),
    data: { label: location.name },
    ariaLabel: `${location.name}${location.current ? '，当前位置' : ''}`,
    style: nodeStyle(location),
  };
}

export function buildMapEdge(edge: PlayerMapEdge): MapEdge {
  return {
    id: edge.id,
    source: edge.fromLocationId,
    target: edge.toLocationId,
    label: `${edge.travelTurns} 时段`,
    animated: false,
    style: {
      stroke: edge.accessible ? 'rgba(157, 159, 150, 0.55)' : 'rgba(200, 123, 109, 0.45)',
      strokeWidth: 1.4,
    },
    labelStyle: { fill: '#9d9f96', fontSize: 11 },
    labelBgStyle: { fill: '#10120f', fillOpacity: 0.9 },
    labelBgPadding: [6, 3],
    labelBgBorderRadius: 4,
  };
}
