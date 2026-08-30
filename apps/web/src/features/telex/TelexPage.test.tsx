// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';

import { fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TelexPage } from './TelexPage.js';
import {
  jsonResponse,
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

describe('TelexPage', () => {
  it('shows per-save narrative controls without unlocked contacts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL) => {
        const url = requestUrl(input);
        if (url.endsWith('/api/v1/sessions'))
          return Promise.resolve(
            jsonResponse({ sessions: [sessionSummaryFixture(SESSION_ID, '电报双轴测试')] }),
          );
        if (url.endsWith(`/api/v1/sessions/${SESSION_ID}/telex/contacts`))
          return Promise.resolve(jsonResponse({ contacts: [] }));
        return Promise.reject(new Error(`unexpected fetch: ${url}`));
      }),
    );

    renderWithProviders(<TelexPage />);

    expect(await screen.findByText('尚未取得任何角色的电报号码。')).toBeInTheDocument();
    const freedom = screen.getByRole('slider', { name: '叙事自由度' });
    const detail = screen.getByRole('slider', { name: '叙事细节度' });
    expect(freedom).toHaveValue('50');
    expect(detail).toHaveValue('50');

    fireEvent.change(detail, { target: { value: '90' } });
    expect(screen.getByRole('slider', { name: '叙事细节度' })).toHaveValue('90');
    expect(screen.getByText(/预计发报行动正文约/)).toBeInTheDocument();
  });
});
