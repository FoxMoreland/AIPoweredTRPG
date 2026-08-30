import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, type RenderOptions } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import type { SessionSummary } from '@aipowered-trpg/domain';

import { useUiStore } from './stores/ui-store';

// jsdom 未实现 ResizeObserver；cmdk（命令面板）等组件在布局效果中依赖它。
if (typeof window !== 'undefined' && typeof window.ResizeObserver === 'undefined') {
  class ResizeObserverStub {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  Object.defineProperty(window, 'ResizeObserver', { writable: true, value: ResizeObserverStub });
}

// jsdom 未实现滚动 API；cmdk 选中项时会调用 scrollIntoView。
if (typeof Element !== 'undefined' && typeof Element.prototype.scrollIntoView === 'undefined') {
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    writable: true,
    value: () => {},
  });
}

/** 测试专用 QueryClient：关闭 retry / 定时刷新，避免轮询与重试拖慢用例。 */
export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        staleTime: 0,
        gcTime: 0,
      },
      mutations: { retry: false },
    },
  });
}

export function renderWithProviders(
  ui: ReactElement,
  options?: Omit<RenderOptions, 'wrapper'>,
): ReturnType<typeof render> {
  const queryClient = createTestQueryClient();
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  }
  return render(ui, { wrapper: Wrapper, ...options });
}

/** 还原 ui-store 与 DOM / 本地存储，避免用例间互相污染。 */
export function resetTestEnvironment(): void {
  cleanup();
  window.localStorage.clear();
  useUiStore.setState({
    page: 'overview',
    adventureSessionId: null,
    moveDraft: null,
    commandOpen: false,
  });
}

// ---------------------------------------------------------------------------
// fetch mock 公共工具
// ---------------------------------------------------------------------------

export function jsonResponse(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

export function emptyResponse(status = 204): Response {
  return new Response(null, { status });
}

export function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

// ---------------------------------------------------------------------------
// 常用 API fixture（字段与 @aipowered-trpg/domain 的 Zod schema 保持一致）
// ---------------------------------------------------------------------------

export function healthFixture(
  overrides: {
    version?: string;
    migrationCount?: number;
    ai?: Partial<{
      status: 'configured' | 'unconfigured';
      endpoint: string | null;
      model: string | null;
      source: 'profile' | 'environment' | 'none';
      activeProfileName: string | null;
      configuredRoleCount: number;
      totalRoleCount: number;
    }>;
    archivesDegraded?: boolean;
  } = {},
): Record<string, unknown> {
  return {
    status: 'ok',
    version: overrides.version ?? '0.7.0',
    database: { status: 'ready', migrationCount: overrides.migrationCount ?? 12 },
    ai: {
      status: 'unconfigured',
      endpoint: null,
      model: null,
      ...overrides.ai,
    },
    ...(overrides.archivesDegraded
      ? {
          archives: {
            status: 'degraded',
            story: { pending: 0, failed: 2 },
            npc: { pending: 0, failed: 0 },
            location: { pending: 0, failed: 0 },
          },
        }
      : {}),
  };
}

export function sessionSummaryFixture(
  id: string,
  title: string,
  overrides: Partial<SessionSummary> = {},
): SessionSummary {
  return {
    id,
    worldId: 'lauvigne-aubetoile',
    title,
    status: 'active',
    updatedAt: '2026-08-14T00:00:00.000Z',
    lineage: null,
    ...overrides,
  };
}

/** 玩家视角的完整存档状态（PlayerSessionStateSchema 全量字段）。 */
export function playerSessionFixture(id: string, title = '玫瑰的第一天'): Record<string, unknown> {
  return {
    id,
    title,
    status: 'active',
    worldId: 'lauvigne-aubetoile',
    worldVersion: '0.5.0',
    campaignId: 'aubetoile-mvp-prologue',
    modelProfileId: null,
    modelProfileName: '测试方案',
    revision: 0,
    currentScene: {
      id: 'arrival-at-aubetoile',
      title: '晨星庄园前庭',
      locationId: 'aubetoile-front-court',
      objective: '接受身份核验。',
      participantIds: ['character-xavielle-varenne'],
      requiredLoreIds: [],
      advanceAtTurn: 3,
      nextSceneId: 'sixth-key-ceremony',
    },
    state: {
      locationId: 'aubetoile-front-court',
      locationName: '晨星庄园前庭',
      worldTime: { calendar: 'new-covenant', display: '新协约历112年·入席日·上午', turn: 0 },
      player: {
        id: 'character-xavielle-varenne',
        type: 'character',
        name: '夏薇尔·瓦雷讷',
        locationId: 'aubetoile-front-court',
        attributes: {},
        conditions: [],
      },
      presentCharacters: [],
      inventory: [],
      quests: [{ id: 'establish-sixth-seat', status: 'active', objectives: {} }],
      relationships: [
        {
          targetId: 'character-charlotte-aster',
          targetName: '夏洛蒂·阿斯特',
          dimensions: {
            affection: '礼貌',
            privateTrust: '礼貌',
            politicalCompatibility: '礼貌',
            boundaryRespect: '礼貌',
            sharedResponsibility: '礼貌',
          },
          recentFacts: [],
        },
      ],
      knownFacts: [],
    },
    createdAt: '2026-08-14T00:00:00.000Z',
    updatedAt: '2026-08-14T00:00:00.000Z',
    lineage: null,
  };
}

/** 已知地点节点（PlayerKnownLocationSchema 全量字段）。 */
export function mapNodeFixture(
  id: string,
  name: string,
  overrides: Partial<{
    source: 'world' | 'generated';
    current: boolean;
    visited: boolean;
    parentLocationId: string | null;
    telexTerminal: boolean;
    aliases: string[];
  }> = {},
): Record<string, unknown> {
  return {
    id,
    source: 'world',
    name,
    aliases: [],
    scale: 'building',
    type: 'building',
    parentLocationId: null,
    description: `${name}描述`,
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

export function mapEdgeFixture(
  id: string,
  fromLocationId: string,
  toLocationId: string,
  overrides: Partial<{
    bidirectional: boolean;
    travelTurns: number;
    accessible: boolean;
    blockedReason: string | null;
  }> = {},
): Record<string, unknown> {
  return {
    id,
    fromLocationId,
    toLocationId,
    bidirectional: true,
    travelTurns: 1,
    accessible: true,
    blockedReason: null,
    ...overrides,
  };
}
