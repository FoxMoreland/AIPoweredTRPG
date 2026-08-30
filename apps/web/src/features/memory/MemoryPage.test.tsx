// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';

import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MemoryPage } from './MemoryPage.js';
import {
  jsonResponse,
  renderWithProviders,
  requestUrl,
  resetTestEnvironment,
} from '../../test-utils';

afterEach(() => {
  resetTestEnvironment();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('MemoryPage', () => {
  it('shows the layered memory empty state with its tabs when there are no saves', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL) => {
        const url = requestUrl(input);
        if (url.endsWith('/api/v1/sessions'))
          return Promise.resolve(jsonResponse({ sessions: [] }));
        if (url.endsWith('/api/v1/model-profiles'))
          return Promise.resolve(
            jsonResponse({
              activeProfileId: null,
              environmentFallbackConfigured: false,
              profiles: [],
            }),
          );
        return Promise.reject(new Error(`unexpected fetch: ${url}`));
      }),
    );

    renderWithProviders(<MemoryPage />);

    expect(await screen.findByRole('heading', { name: '还没有冒险存档' })).toBeInTheDocument();
    expect(screen.getByRole('tablist', { name: '记忆分类' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '待完成事项' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '历史事件' })).toBeInTheDocument();
    expect(screen.getByText(/创建首个存档后/)).toBeInTheDocument();
  });
});
