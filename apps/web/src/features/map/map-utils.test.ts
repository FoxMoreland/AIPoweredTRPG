// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import type { PlayerMapEdge, PlayerMapNode } from '@aipowered-trpg/domain';

import {
  buildMapEdge,
  buildMapNode,
  canReach,
  clearLayout,
  deterministicPosition,
  loadLayout,
  saveLayout,
} from './map-utils.js';

afterEach(() => {
  window.localStorage.clear();
});

function node(id: string, overrides: Partial<PlayerMapNode> = {}): PlayerMapNode {
  return {
    id,
    source: 'world',
    name: id,
    aliases: [],
    areaId: 'test-area',
    isGate: false,
    scale: 'building',
    type: 'building',
    parentLocationId: null,
    description: `${id} 描述`,
    facilities: [],
    telexTerminal: false,
    current: false,
    visited: false,
    firstDiscoveredTurn: 0,
    lastVisitedTurn: null,
    relatedEvents: [],
    ...overrides,
  };
}

function edge(
  id: string,
  fromLocationId: string,
  toLocationId: string,
  overrides: Partial<PlayerMapEdge> = {},
): PlayerMapEdge {
  return {
    id,
    fromLocationId,
    toLocationId,
    bidirectional: false,
    travelTurns: 1,
    accessible: true,
    blockedReason: null,
    ...overrides,
  };
}

describe('canReach', () => {
  it('handles missing origin and current location', () => {
    const edges = [edge('e1', 'a', 'b', { bidirectional: true })];
    expect(canReach(null, 'a', edges)).toBe(false);
    expect(canReach('a', 'a', [])).toBe(true);
  });

  it('follows forward and bidirectional edges', () => {
    const edges = [
      edge('e1', 'a', 'b'),
      edge('e2', 'b', 'c', { bidirectional: true, travelTurns: 2 }),
    ];
    expect(canReach('a', 'b', edges)).toBe(true);
    expect(canReach('b', 'a', edges)).toBe(false); // e1 仅单向
    expect(canReach('c', 'b', edges)).toBe(true); // e2 双向
  });

  it('traverses multi-hop paths and skips inaccessible edges', () => {
    const edges = [
      edge('e1', 'a', 'b'),
      edge('e2', 'b', 'c', { accessible: false, blockedReason: '封路' }),
      edge('e3', 'c', 'd'),
      edge('e4', 'b', 'd', { bidirectional: true }),
    ];
    expect(canReach('a', 'c', edges)).toBe(false);
    expect(canReach('a', 'd', edges)).toBe(true);
    expect(canReach('a', 'a-missing', edges)).toBe(false);
  });
});

describe('buildMapNode', () => {
  const locations = [
    node('front-court', { name: '前庭', current: true, visited: true }),
    node('library', { name: '图书馆', visited: true }),
    node('observatory', { name: '天文台' }),
  ];

  it('uses deterministic positions and marks the current location', () => {
    const built = buildMapNode(locations[0]!, 0, locations, {});
    expect(built.id).toBe('front-court');
    expect(built.position).toEqual(deterministicPosition(locations[0]!, 0, locations));
    expect(built.data).toEqual({ label: '前庭' });
    expect(built.ariaLabel).toBe('前庭，当前位置');
    expect(built.style?.fontWeight).toBe(600);
    expect(buildMapNode(locations[1]!, 1, locations, {}).ariaLabel).toBe('图书馆');
  });

  it('prefers saved layout positions over deterministic ones', () => {
    const saved = { library: { x: 42, y: 24 } };
    const built = buildMapNode(locations[1]!, 1, locations, saved);
    expect(built.position).toEqual({ x: 42, y: 24 });
    expect(buildMapNode(locations[2]!, 2, locations, saved).position).toEqual(
      deterministicPosition(locations[2]!, 2, locations),
    );
  });

  it('offsets child locations from their parent index', () => {
    const parent = node('manor', { name: '庄园' });
    const child = node('attic', { name: '阁楼', parentLocationId: 'manor' });
    const all = [parent, node('garden'), child];
    const position = deterministicPosition(child, 2, all);
    expect(position.x).toBe(260 + (2 % 3) * 32);
    expect(position.y).toBe(0 * 115 + (2 % 2) * 28);
  });
});

describe('buildMapEdge', () => {
  it('labels travel cost and styles accessibility', () => {
    const open = buildMapEdge(edge('e1', 'a', 'b', { travelTurns: 3, bidirectional: true }));
    expect(open).toMatchObject({
      id: 'e1',
      source: 'a',
      target: 'b',
      label: '3 时段',
      animated: false,
    });
    expect(open.style?.stroke).toBe('rgba(157, 159, 150, 0.55)');

    const blocked = buildMapEdge(
      edge('e2', 'b', 'c', { accessible: false, blockedReason: '封路' }),
    );
    expect(blocked.label).toBe('1 时段');
    expect(blocked.style?.stroke).toBe('rgba(200, 123, 109, 0.45)');
  });
});

describe('layout persistence', () => {
  it('saves, loads and clears per-save layouts', () => {
    expect(loadLayout('session-1')).toEqual({});
    saveLayout('session-1', { 'front-court': { x: 1, y: 2 } });
    saveLayout('session-2', { library: { x: 3, y: 4 } });
    expect(loadLayout('session-1')).toEqual({ 'front-court': { x: 1, y: 2 } });
    expect(loadLayout('session-2')).toEqual({ library: { x: 3, y: 4 } });

    clearLayout('session-1');
    expect(loadLayout('session-1')).toEqual({});
    expect(loadLayout('session-2')).toEqual({ library: { x: 3, y: 4 } });
  });

  it('falls back to an empty layout on corrupted storage', () => {
    window.localStorage.setItem('aipowered-trpg.map-layout.v1', 'not-json');
    expect(loadLayout('session-1')).toEqual({});
    saveLayout('session-1', { a: { x: 0, y: 0 } });
    expect(loadLayout('session-1')).toEqual({ a: { x: 0, y: 0 } });

    window.localStorage.setItem('aipowered-trpg.map-layout.v1', 'not-json');
    clearLayout('session-1');
    expect(loadLayout('session-1')).toEqual({});
  });
});
