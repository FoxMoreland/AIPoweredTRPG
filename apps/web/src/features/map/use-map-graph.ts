import type { PlayerMapResponse } from '@aipowered-trpg/domain';
import { useEdgesState, useNodesState } from '@xyflow/react';
import { useCallback, useEffect, useMemo } from 'react';

import {
  buildMapEdge,
  buildMapNode,
  clearLayout,
  loadLayout,
  saveLayout,
  type MapEdge,
  type MapNode,
  type MapNodeDragHandler,
} from './map-utils';

export interface MapFilters {
  query: string;
  scale: string;
  visitedOnly: boolean;
}

export function useMapGraph(
  sessionId: string | null,
  data: PlayerMapResponse | undefined,
  filters: MapFilters,
  selectedId: string | null,
) {
  const [nodes, setNodes, onNodesChange] = useNodesState<MapNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<MapEdge>([]);

  useEffect(() => {
    if (!data || !sessionId) return;
    const saved = loadLayout(sessionId);
    setNodes(data.nodes.map((location, index) => buildMapNode(location, index, data.nodes, saved)));
    setEdges(data.edges.map(buildMapEdge));
  }, [data, sessionId, setEdges, setNodes]);

  const visibleIds = useMemo(() => {
    if (!data) return new Set<string>();
    const normalized = filters.query.trim().toLocaleLowerCase();
    return new Set(
      data.nodes
        .filter((node) => filters.scale === 'all' || node.scale === filters.scale)
        .filter((node) => !filters.visitedOnly || node.visited)
        .filter(
          (node) =>
            !normalized ||
            [node.name, ...node.aliases].some((name) =>
              name.toLocaleLowerCase().includes(normalized),
            ),
        )
        .map((node) => node.id),
    );
  }, [data, filters.query, filters.scale, filters.visitedOnly]);

  const displayedNodes = useMemo(
    () =>
      nodes.map((node) => ({
        ...node,
        hidden: !visibleIds.has(node.id),
        selected: node.id === selectedId,
      })),
    [nodes, visibleIds, selectedId],
  );
  const displayedEdges = useMemo(
    () =>
      edges.map((edge) => ({
        ...edge,
        hidden: !visibleIds.has(edge.source) || !visibleIds.has(edge.target),
      })),
    [edges, visibleIds],
  );

  const handleNodeDragStop = useCallback<MapNodeDragHandler>(
    (_event, node) => {
      if (!sessionId) return;
      const layout = loadLayout(sessionId);
      layout[node.id] = node.position;
      saveLayout(sessionId, layout);
    },
    [sessionId],
  );

  function resetLayout() {
    if (!data) return;
    clearLayout(data.sessionId);
    setNodes(data.nodes.map((location, index) => buildMapNode(location, index, data.nodes, {})));
  }

  return {
    onNodesChange,
    onEdgesChange,
    displayedNodes,
    displayedEdges,
    visibleIds,
    handleNodeDragStop,
    resetLayout,
  };
}
