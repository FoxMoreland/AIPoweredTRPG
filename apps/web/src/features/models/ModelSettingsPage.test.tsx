// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';

import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ModelSettingsPage } from './ModelSettingsPage.js';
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

describe('ModelSettingsPage', () => {
  it('renders the empty profile list and the scheme form', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL) => {
        const url = requestUrl(input);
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

    renderWithProviders(<ModelSettingsPage />);

    expect(await screen.findByRole('heading', { name: '多模型方案' })).toBeInTheDocument();
    expect(screen.getByText('API Key 不会回传浏览器')).toBeInTheDocument();
    // 空方案列表：表单仍可用（Label 未绑定 htmlFor，故用占位文本定位输入框）。
    expect(screen.getByPlaceholderText('例如：日常经济方案')).toBeInTheDocument();
    expect(screen.getByText('当前方案')).toBeInTheDocument();
  });
});
