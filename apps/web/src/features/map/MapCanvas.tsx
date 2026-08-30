import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  type NodeMouseHandler,
  type OnEdgesChange,
  type OnNodesChange,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import type { MapEdge, MapNode, MapNodeDragHandler } from './map-utils';

interface MapCanvasProps {
  nodes: MapNode[];
  edges: MapEdge[];
  onNodesChange: OnNodesChange<MapNode>;
  onEdgesChange: OnEdgesChange<MapEdge>;
  onNodeClick: NodeMouseHandler<MapNode>;
  onNodeDragStop: MapNodeDragHandler;
  currentLocationId: string | null;
}

export function MapCanvas({
  nodes,
  edges,
  onNodesChange,
  onEdgesChange,
  onNodeClick,
  onNodeDragStop,
  currentLocationId,
}: MapCanvasProps) {
  return (
    <ReactFlow<MapNode, MapEdge>
      nodes={nodes}
      edges={edges}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onNodeClick={onNodeClick}
      onNodeDragStop={onNodeDragStop}
      fitView
      minZoom={0.25}
      maxZoom={2}
      colorMode="dark"
    >
      <Background gap={24} size={1} color="rgba(223, 212, 183, 0.12)" />
      <MiniMap
        pannable
        zoomable
        style={{ backgroundColor: 'rgba(16, 18, 15, 0.85)' }}
        maskColor="rgba(16, 18, 15, 0.7)"
        nodeColor={(node) =>
          node.id === currentLocationId ? '#c7a96b' : 'rgba(223, 212, 183, 0.4)'
        }
      />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}
