import type { PlayerMapNode } from '@aipowered-trpg/domain';
import { LocateFixed, MapPinned } from 'lucide-react';
import { useCallback, useState } from 'react';

import { useSessionsQuery } from '../../api/queries';
import { ErrorPanel, Label, Select, Skeleton } from '../../components/ui/primitives';
import { errorMessage } from '../../lib/api';
import { useUiStore } from '../../stores/ui-store';
import { useMapQuery } from './api';
import { LocationDetails } from './LocationDetails';
import { LocationList } from './LocationList';
import { MapCanvas } from './MapCanvas';
import { MapToolbar } from './MapToolbar';
import { ReconciliationBanner } from './ReconciliationBanner';
import { canReach } from './map-utils';
import { useMapGraph } from './use-map-graph';
import { useReconciliation } from './use-reconciliation';

export function MapPage() {
  const openAdventure = useUiStore((state) => state.openAdventure);
  const storeSessionId = useUiStore((state) => state.adventureSessionId);
  const sessionsQuery = useSessionsQuery();
  const sessions = sessionsQuery.data?.sessions ?? [];

  // 状态仅存用户显式选择；未选择时渲染期回落到第一个存档。
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(storeSessionId ?? null);
  const sessionId = selectedSessionId ?? sessions[0]?.id ?? null;
  const [query, setQuery] = useState('');
  const [scale, setScale] = useState('all');
  const [visitedOnly, setVisitedOnly] = useState(false);

  const mapQuery = useMapQuery(sessionId);
  const reconciliation = useReconciliation(sessionId);
  const data = mapQuery.data;

  // 地图数据到达或刷新时，把选中地点回填为当前所在地（渲染期状态调整模式）。
  const [selection, setSelection] = useState<{ source: typeof data; id: string | null }>(() => ({
    source: undefined,
    id: null,
  }));
  if (data !== selection.source) {
    setSelection({ source: data, id: data?.currentLocationId ?? null });
  }
  const selectedId = selection.id;

  const graph = useMapGraph(sessionId, data, { query, scale, visitedOnly }, selectedId);

  const selected = data ? (data.nodes.find((node) => node.id === selectedId) ?? null) : null;
  const selectedEdges =
    data && selected
      ? data.edges.filter(
          (edge) => edge.fromLocationId === selected.id || edge.toLocationId === selected.id,
        )
      : [];
  const reachable =
    data && selected ? canReach(data.currentLocationId, selected.id, data.edges) : false;

  const handleNodeClick = useCallback((_event: unknown, node: { id: string }) => {
    setSelection((current) => ({ ...current, id: node.id }));
  }, []);

  function handleSessionChange(value: string) {
    reconciliation.reset();
    setSelection((current) => ({ ...current, id: null }));
    setSelectedSessionId(value);
  }

  function handleMove(location: PlayerMapNode) {
    if (!data) return;
    openAdventure(data.sessionId, {
      sessionId: data.sessionId,
      locationId: location.id,
      locationName: location.name,
      nonce: Date.now(),
    });
  }

  if (sessionsQuery.isError) {
    return (
      <div className="mx-auto max-w-3xl">
        <ErrorPanel message={errorMessage(sessionsQuery.error)} />
      </div>
    );
  }

  if (!sessionsQuery.isPending && sessions.length === 0) {
    return (
      <div className="mx-auto max-w-3xl">
        <div className="panel flex flex-col items-center gap-3 p-12 text-center">
          <MapPinned size={36} className="text-gold" />
          <h1 className="font-serif-cn text-2xl font-bold text-ink">尚无可查看的地图</h1>
          <p className="text-sm text-muted">创建一个冒险存档后，已知地点和路线会在这里出现。</p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.3em] text-gold/80">
            KNOWN WORLD TOPOLOGY
          </p>
          <h1 className="font-serif-cn text-3xl font-bold text-ink">地图</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
            只显示主角已经解锁的地点与路线；拓扑关系不代表真实地理比例。
          </p>
        </div>
        <Label className="flex w-64 flex-col gap-1.5">
          <span>当前存档</span>
          <Select
            value={sessionId ?? ''}
            onChange={(event) => handleSessionChange(event.target.value)}
          >
            {sessions.map((session) => (
              <option key={session.id} value={session.id}>
                {session.title}
              </option>
            ))}
          </Select>
        </Label>
      </header>

      <ReconciliationBanner
        candidates={reconciliation.candidates}
        analysis={reconciliation.analysis}
        error={reconciliation.error}
        analyzing={reconciliation.analyzing}
        confirming={reconciliation.confirming}
        onAnalyze={reconciliation.analyze}
        onConfirm={reconciliation.confirm}
      />
      {reconciliation.queryErrorMessage && (
        <ErrorPanel message={reconciliation.queryErrorMessage} />
      )}

      <MapToolbar
        query={query}
        onQueryChange={setQuery}
        scale={scale}
        onScaleChange={setScale}
        visitedOnly={visitedOnly}
        onVisitedOnlyChange={setVisitedOnly}
        onResetLayout={graph.resetLayout}
        canReset={Boolean(data)}
        onLocateCurrent={() => {
          if (data?.currentLocationId) {
            setSelection((current) => ({ ...current, id: data.currentLocationId }));
          }
        }}
        canLocate={Boolean(data?.currentLocationId)}
      />

      {mapQuery.isError ? (
        <ErrorPanel message={errorMessage(mapQuery.error)} />
      ) : mapQuery.isPending ? (
        <div className="space-y-3" aria-live="polite">
          <Skeleton className="h-[52vh]" />
          <p className="text-center text-sm text-dim">正在读取地点正典……</p>
        </div>
      ) : data ? (
        <>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
            <div
              className="panel h-[60vh] min-h-[26rem] overflow-hidden"
              aria-label="已知地点拓扑图"
            >
              <MapCanvas
                nodes={graph.displayedNodes}
                edges={graph.displayedEdges}
                onNodesChange={graph.onNodesChange}
                onEdgesChange={graph.onEdgesChange}
                onNodeClick={handleNodeClick}
                onNodeDragStop={graph.handleNodeDragStop}
                currentLocationId={data.currentLocationId}
              />
            </div>
            <aside className="panel max-h-[60vh] overflow-y-auto p-4" aria-live="polite">
              {selected ? (
                <LocationDetails
                  location={selected}
                  edges={selectedEdges}
                  allLocations={data.nodes}
                  reachable={reachable}
                  onMove={handleMove}
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
                  <LocateFixed size={24} className="text-gold/70" />
                  <p className="text-sm text-dim">选择一个地点查看资料。</p>
                </div>
              )}
            </aside>
          </div>
          <LocationList
            nodes={data.nodes.filter((node) => graph.visibleIds.has(node.id))}
            selectedId={selectedId}
            onSelect={(id) => setSelection((current) => ({ ...current, id }))}
          />
        </>
      ) : null}
    </div>
  );
}
