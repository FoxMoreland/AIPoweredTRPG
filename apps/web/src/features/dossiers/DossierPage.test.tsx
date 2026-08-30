// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';

import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DossierPage } from './DossierPage.js';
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

describe('DossierPage', () => {
  it('shows the no-save empty state', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL) => {
        const url = requestUrl(input);
        if (url.endsWith('/api/v1/sessions'))
          return Promise.resolve(jsonResponse({ sessions: [] }));
        return Promise.reject(new Error(`unexpected fetch: ${url}`));
      }),
    );

    renderWithProviders(<DossierPage />);

    expect(await screen.findByRole('heading', { name: '还没有冒险存档' })).toBeInTheDocument();
  });
});
