// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';

import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@xyflow/react', async () => {
  const React = await import('react');
  return {
    Background: () => null,
    Controls: () => null,
    MiniMap: () => null,
    ReactFlow: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    useEdgesState: <T,>(initial: T[]) => {
      const [items, setItems] = React.useState(initial);
      return [items, setItems, vi.fn()] as const;
    },
    useNodesState: <T,>(initial: T[]) => {
      const [items, setItems] = React.useState(initial);
      return [items, setItems, vi.fn()] as const;
    },
  };
});

import { MapPage } from './MapPage.js';
import { useUiStore } from '../../stores/ui-store';
import {
  jsonResponse,
  mapEdgeFixture,
  mapNodeFixture,
  renderWithProviders,
  requestUrl,
  resetTestEnvironment,
  sessionSummaryFixture,
} from '../../test-utils';

const SESSION_ID = '22222222-2222-4222-8222-222222222222';

afterEach(() => {
  resetTestEnvironment();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubFetch(handler: (input: RequestInfo | URL, init?: RequestInit) => Response | null) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const response = handler(input, init);
      if (response) return Promise.resolve(response);
      return Promise.reject(new Error(`unexpected fetch: ${requestUrl(input)}`));
    }),
  );
}

function mapFixture(): Record<string, unknown> {
  return {
    sessionId: SESSION_ID,
    revision: 1,
    currentLocationId: 'front-court',
    nodes: [
      mapNodeFixture('front-court', '前庭', { current: true, visited: true }),
      mapNodeFixture('library', '图书馆', { visited: true }),
      mapNodeFixture('observatory', '天文台'),
    ],
    edges: [
      mapEdgeFixture('front-court-library', 'front-court', 'library'),
      mapEdgeFixture('library-observatory', 'library', 'observatory', {
        accessible: false,
        blockedReason: '尚未解锁',
      }),
    ],
  };
}

describe('MapPage', () => {
  it('shows the empty state when there are no saves', async () => {
    stubFetch((input) => {
      const url = requestUrl(input);
      if (url.endsWith('/api/v1/sessions')) return jsonResponse({ sessions: [] });
      return null;
    });

    renderWithProviders(<MapPage />);

    expect(await screen.findByRole('heading', { name: '尚无可查看的地图' })).toBeInTheDocument();
    expect(screen.getByText(/创建一个冒险存档后/)).toBeInTheDocument();
  });

  it('shows a useful error when the session list cannot be loaded', async () => {
    stubFetch((input) => {
      const url = requestUrl(input);
      if (url.endsWith('/api/v1/sessions')) return new Response(null, { status: 503 });
      return null;
    });

    renderWithProviders(<MapPage />);

    expect(await screen.findByText(/HTTP 503/)).toBeInTheDocument();
  });

  it('selects reachable locations and creates a move draft via the ui-store', async () => {
    stubFetch((input) => {
      const url = requestUrl(input);
      if (url.endsWith('/api/v1/sessions'))
        return jsonResponse({
          sessions: [sessionSummaryFixture(SESSION_ID, '地图测试存档')],
        });
      if (url.endsWith(`/api/v1/sessions/${SESSION_ID}/location-reconciliation`))
        return jsonResponse({ candidates: [] });
      if (url.endsWith(`/api/v1/sessions/${SESSION_ID}/map`)) return jsonResponse(mapFixture());
      return null;
    });

    renderWithProviders(<MapPage />);

    const list = await screen.findByLabelText('地点列表');
    fireEvent.click(within(list).getByRole('button', { name: /图书馆/ }));

    const details = screen.getByRole('complementary');
    expect(within(details).getByRole('heading', { name: '图书馆' })).toBeInTheDocument();
    expect(within(details).getByText('前庭 · 1 时段')).toBeInTheDocument();
    const moveButton = within(details).getByRole('button', { name: '前往这里' });
    expect(moveButton).toBeEnabled();

    fireEvent.click(moveButton);
    const { page, adventureSessionId, moveDraft } = useUiStore.getState();
    expect(page).toBe('adventure');
    expect(adventureSessionId).toBe(SESSION_ID);
    expect(moveDraft).toMatchObject({
      sessionId: SESSION_ID,
      locationId: 'library',
      locationName: '图书馆',
    });
    expect(typeof moveDraft?.nonce).toBe('number');
  });

  it('disables the move button for locations without an accessible route', async () => {
    stubFetch((input) => {
      const url = requestUrl(input);
      if (url.endsWith('/api/v1/sessions'))
        return jsonResponse({
          sessions: [sessionSummaryFixture(SESSION_ID, '地图测试存档')],
        });
      if (url.endsWith(`/api/v1/sessions/${SESSION_ID}/location-reconciliation`))
        return jsonResponse({ candidates: [] });
      if (url.endsWith(`/api/v1/sessions/${SESSION_ID}/map`)) return jsonResponse(mapFixture());
      return null;
    });

    renderWithProviders(<MapPage />);

    const list = await screen.findByLabelText('地点列表');
    fireEvent.click(within(list).getByRole('button', { name: /天文台/ }));

    const details = screen.getByRole('complementary');
    expect(within(details).getByRole('button', { name: '前往这里' })).toBeDisabled();
    expect(within(details).getByText('当前没有已知的可达路线。')).toBeInTheDocument();
    expect(within(details).getByText(/尚未解锁/)).toBeInTheDocument();
  });
});
