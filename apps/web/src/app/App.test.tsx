// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from './App.js';
import { jsonResponse, renderWithProviders, requestUrl, resetTestEnvironment } from '../test-utils';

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

/** 覆盖所有空态页面都需要的只读端点。 */
function shellEndpoints(
  extra: {
    health?: () => Response;
    sessions?: () => Response;
  } = {},
) {
  return (input: RequestInfo | URL, init?: RequestInit): Response | null => {
    const url = requestUrl(input);
    if (url.endsWith('/api/v1/health')) return extra.health?.() ?? null;
    if (url.endsWith('/api/v1/sessions') && (!init?.method || init.method === 'GET'))
      return extra.sessions?.() ?? jsonResponse({ sessions: [] });
    if (url.endsWith('/api/v1/campaigns')) return jsonResponse({ campaigns: [] });
    if (url.endsWith('/api/v1/model-profiles'))
      return jsonResponse({
        activeProfileId: null,
        environmentFallbackConfigured: false,
        profiles: [],
      });
    return null;
  };
}

describe('App', () => {
  it('renders the Chinese shell with a healthy backend and unconfigured AI', async () => {
    stubFetch(
      shellEndpoints({
        health: () =>
          jsonResponse({
            status: 'ok',
            version: '0.7.0',
            database: { status: 'ready', migrationCount: 12 },
            ai: { status: 'unconfigured', endpoint: null, model: null },
          }),
      }),
    );

    renderWithProviders(<App />);

    expect(screen.getByRole('navigation', { name: '主导航' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /故事尚未开始/ })).toBeInTheDocument();
    expect(await screen.findByText('核心服务正常')).toBeInTheDocument();
    expect(screen.getByText('迁移完成')).toBeInTheDocument();
    expect(screen.getByText('12 个版本化迁移已应用')).toBeInTheDocument();
    expect(screen.getByText('尚未配置')).toBeInTheDocument();
    expect(screen.getByText('单人本机工作区')).toBeInTheDocument();
  });

  it('shows the configured AI orchestration summary when a profile is active', async () => {
    stubFetch(
      shellEndpoints({
        health: () =>
          jsonResponse({
            status: 'ok',
            version: '0.7.0',
            database: { status: 'ready', migrationCount: 12 },
            ai: {
              status: 'configured',
              endpoint: null,
              model: 'narrative-model',
              source: 'profile',
              activeProfileName: '质量方案',
              configuredRoleCount: 12,
              totalRoleCount: 12,
            },
          }),
      }),
    );

    renderWithProviders(<App />);

    expect(await screen.findByText('质量方案')).toBeInTheDocument();
    expect(screen.getByText(/12\/12 个职责已配置/)).toBeInTheDocument();
    expect(screen.getByText(/叙事模型 narrative-model/)).toBeInTheDocument();
  });

  it('shows the connection failure state when the local service is unreachable', async () => {
    stubFetch(
      shellEndpoints({
        health: () => new Response(null, { status: 503 }),
      }),
    );

    renderWithProviders(<App />);

    expect(await screen.findByText('需要检查')).toBeInTheDocument();
    expect(screen.getByText('连接失败')).toBeInTheDocument();
    expect(screen.getByText(/HTTP 503/)).toBeInTheDocument();
    expect(screen.queryByText('重新构建归档')).not.toBeInTheDocument();
  });

  it('navigates between pages through the sidebar', async () => {
    stubFetch(shellEndpoints());

    renderWithProviders(<App />);

    fireEvent.click(screen.getByRole('button', { name: '分层记忆' }));
    expect(await screen.findByRole('heading', { name: '还没有冒险存档' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '待完成事项' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '工程概览' }));
    expect(await screen.findByRole('heading', { name: /故事尚未开始/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '分层记忆' })).not.toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('button', { name: '工程概览' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('opens the command palette with Ctrl+K and jumps to a page', async () => {
    stubFetch(shellEndpoints());

    renderWithProviders(<App />);
    expect(screen.queryByRole('dialog', { name: '命令面板' })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });

    const palette = await screen.findByRole('dialog', { name: '命令面板' });
    fireEvent.change(within(palette).getByPlaceholderText('搜索页面、存档或操作…'), {
      target: { value: '分层记忆' },
    });
    fireEvent.click(within(palette).getByRole('option', { name: /分层记忆/ }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '命令面板' })).not.toBeInTheDocument(),
    );
    expect(await screen.findByRole('heading', { name: '还没有冒险存档' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '分层记忆' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('switches pages with Ctrl+1 through Ctrl+7', async () => {
    stubFetch(shellEndpoints());

    renderWithProviders(<App />);
    await screen.findByRole('heading', { name: /故事尚未开始/ });

    const pageOrder = [
      { key: '1', label: '工程概览' },
      { key: '2', label: '冒险存档' },
      { key: '3', label: '地图' },
      { key: '4', label: '分层记忆' },
      { key: '5', label: '角色档案' },
      { key: '6', label: '角色电报' },
      { key: '7', label: '模型设置' },
    ];
    for (const { key, label } of pageOrder) {
      fireEvent.keyDown(window, { key, ctrlKey: true });
      await waitFor(() =>
        expect(screen.getByRole('button', { name: label })).toHaveAttribute('aria-current', 'page'),
      );
    }

    // 最后一个页面（模型设置）渲染的是空方案列表的表单骨架。
    expect(
      await screen.findByRole('heading', { name: '多模型方案' }, { timeout: 8000 }),
    ).toBeInTheDocument();
  });
});
