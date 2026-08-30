// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AdventurePage } from './AdventurePage.js';
import {
  jsonResponse,
  playerSessionFixture,
  renderWithProviders,
  requestUrl,
  resetTestEnvironment,
  sessionSummaryFixture,
} from '../../test-utils';

const SESSION_ID = '33333333-3333-4333-8333-333333333333';
const ATTEMPT_ID = '99999999-9999-4999-8999-999999999999';
const TURN_ID = '55555555-5555-4555-8555-555555555555';
const PROFILE_ID = '44444444-4444-4444-8444-444444444444';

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

function emptyProfileList(): Record<string, unknown> {
  return { activeProfileId: null, environmentFallbackConfigured: false, profiles: [] };
}

function profileSummary(): Record<string, unknown> {
  const timestamp = '2026-08-14T00:00:00.000Z';
  return {
    id: PROFILE_ID,
    name: '联调方案',
    description: '',
    active: true,
    configuredRoleCount: 12,
    totalRoleCount: 12,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function narrativeTurnFixture(): Record<string, unknown> {
  return {
    turnId: TURN_ID,
    sessionId: SESSION_ID,
    sequence: 1,
    playerAction: {
      id: '77777777-7777-4777-8777-777777777777',
      sessionId: SESSION_ID,
      text: '我观察门廊。',
      inputMode: 'action',
      freedom: 50,
      submittedAt: '2026-08-14T00:00:00.000Z',
    },
    resolution: {
      accepted: true,
      intent: 'observe',
      targetEntityIds: [],
      stateChanges: [],
      checks: [],
      sceneAdvanced: false,
    },
    narration: '夏薇尔安静地观察着庄园门廊。',
    createdAt: '2026-08-14T00:00:01.000Z',
  };
}

function attemptFixture(status: string, stageLabel: string, turnId: string | null) {
  return {
    id: ATTEMPT_ID,
    sessionId: SESSION_ID,
    idempotencyKey: 'test-key',
    playerText: '我观察门廊。',
    inputMode: 'action',
    freedom: 50,
    detail: 50,
    expectedRevision: 1,
    status,
    stageLabel,
    turnId,
    errorCode: null,
    errorDetail: null,
    createdAt: '2026-08-14T00:00:02.000Z',
    updatedAt: '2026-08-14T00:00:03.000Z',
  };
}

describe('AdventurePage', () => {
  it('submits a turn, polls the attempt and renders the completed narration', async () => {
    let submittedPayload: Record<string, unknown> | undefined;
    let attemptFetches = 0;
    let turnCompleted = false;

    stubFetch((input, init) => {
      const url = requestUrl(input);
      if (url.endsWith('/api/v1/sessions') && (!init?.method || init.method === 'GET'))
        return jsonResponse({
          sessions: [sessionSummaryFixture(SESSION_ID, '回合提交流程测试')],
        });
      if (url.endsWith('/api/v1/campaigns')) return jsonResponse({ campaigns: [] });
      if (url.endsWith('/api/v1/model-profiles')) return jsonResponse(emptyProfileList());
      if (url.endsWith(`/api/v1/sessions/${SESSION_ID}/current-narrative`))
        return jsonResponse(
          turnCompleted
            ? {
                turn: narrativeTurnFixture(),
                correspondenceEvents: [],
                undoAvailability: {
                  available: true,
                  kind: 'formal_turn',
                  resultId: TURN_ID,
                  targetSequence: 1,
                  reason: null,
                },
              }
            : { turn: null },
        );
      if (url.endsWith(`/api/v1/sessions/${SESSION_ID}/actions`) && init?.method === 'POST') {
        submittedPayload = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as Record<
          string,
          unknown
        >;
        return jsonResponse({ attemptId: ATTEMPT_ID, status: 'received' });
      }
      if (url.endsWith(`/api/v1/sessions/${SESSION_ID}/action-attempts/${ATTEMPT_ID}`)) {
        attemptFetches += 1;
        if (attemptFetches === 1)
          return jsonResponse(attemptFixture('generating', '正在生成叙事……', null));
        turnCompleted = true;
        return jsonResponse(attemptFixture('completed', '回合完成', TURN_ID));
      }
      if (url.endsWith(`/api/v1/sessions/${SESSION_ID}`))
        return jsonResponse(playerSessionFixture(SESSION_ID));
      return null;
    });

    renderWithProviders(<AdventurePage initialSessionId={null} prefillMove={null} />);

    const input = await screen.findByLabelText('夏薇尔准备怎么做？');
    expect(screen.getByText('序章 · 第六把钥匙')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '撤销本回合' })).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: '我观察门廊。' } });
    fireEvent.click(screen.getByRole('button', { name: '执行行动' }));

    await waitFor(() =>
      expect(submittedPayload).toMatchObject({
        text: '我观察门廊。',
        inputMode: 'action',
        freedom: 50,
        detail: 50,
      }),
    );
    expect(typeof submittedPayload?.idempotencyKey).toBe('string');

    // 轮询第一次返回 generating：展示管线进度并锁定输入。
    expect(await screen.findByText('正在生成叙事……')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: '回合处理进度' })).toBeInTheDocument();
    expect(screen.getByLabelText('夏薇尔准备怎么做？')).toBeDisabled();

    // 轮询进入 completed：清空尝试、刷新叙事并解锁输入。
    const narration = await screen.findByText('夏薇尔安静地观察着庄园门廊。', undefined, {
      timeout: 5000,
    });
    expect(narration).toBeInTheDocument();
    await waitFor(() => expect(attemptFetches).toBeGreaterThanOrEqual(2));
    expect(screen.getByRole('button', { name: '展开输入栏' })).toBeInTheDocument();
    expect(screen.queryByLabelText('夏薇尔准备怎么做？')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '展开输入栏' }));
    const composer = screen.getByLabelText('夏薇尔准备怎么做？');
    expect(composer).toBeEnabled();
    expect(composer).toHaveValue('');
    expect(screen.getByRole('button', { name: '撤销本回合' })).toBeInTheDocument();
    expect(screen.queryByText('正在生成叙事……')).not.toBeInTheDocument();
  });

  it('disables the new-save dialog submit until campaign and profile are complete', async () => {
    stubFetch((input, init) => {
      const url = requestUrl(input);
      if (url.endsWith('/api/v1/sessions') && (!init?.method || init.method === 'GET'))
        return jsonResponse({ sessions: [] });
      if (url.endsWith('/api/v1/campaigns')) return jsonResponse({ campaigns: [] });
      if (url.endsWith('/api/v1/model-profiles')) return jsonResponse(emptyProfileList());
      return null;
    });

    renderWithProviders(<AdventurePage initialSessionId={null} prefillMove={null} />);

    expect(await screen.findByRole('heading', { name: '选择或新建一个存档' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '新建存档' }));
    const dialog = await screen.findByRole('dialog', { name: '新建冒险存档' });
    expect(within(dialog).getByLabelText('存档名称')).toHaveValue('玫瑰的第一天');
    // 没有可用战役时选择框为空（jsdom 中无 option 的 select 不产出 value）。
    const campaignSelect = within(dialog).getByLabelText('战役');
    expect(campaignSelect.querySelectorAll('option')).toHaveLength(0);
    expect(within(dialog).getByLabelText('模型方案')).toHaveValue('');
    expect(within(dialog).getByRole('button', { name: '开始序章' })).toBeDisabled();

    fireEvent.change(within(dialog).getByLabelText('存档名称'), { target: { value: '   ' } });
    expect(within(dialog).getByRole('button', { name: '开始序章' })).toBeDisabled();

    const fetchMock = vi.mocked(fetch);
    expect(fetchMock).not.toHaveBeenCalledWith('/api/v1/sessions', expect.anything());
  });

  it('creates a save from the dialog after endpoint consent is confirmed', async () => {
    const createdId = '66666666-6666-4666-8666-666666666666';
    let created = false;
    let createPayload: Record<string, unknown> | null = null;

    stubFetch((input, init) => {
      const url = requestUrl(input);
      if (url.endsWith('/api/v1/sessions') && init?.method === 'POST') {
        createPayload = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as Record<
          string,
          unknown
        >;
        created = true;
        return jsonResponse(playerSessionFixture(createdId, '新建立的存档'));
      }
      if (url.endsWith('/api/v1/sessions') && (!init?.method || init.method === 'GET'))
        return jsonResponse({
          sessions: created ? [sessionSummaryFixture(createdId, '新建立的存档')] : [],
        });
      if (url.endsWith('/api/v1/campaigns'))
        return jsonResponse({
          campaigns: [
            {
              id: 'aubetoile-mvp-prologue',
              title: '第六把钥匙',
              summary: '序章',
              worldVersion: '0.5.0',
              available: true,
            },
          ],
        });
      if (url.endsWith('/api/v1/model-profiles'))
        return jsonResponse({
          activeProfileId: PROFILE_ID,
          environmentFallbackConfigured: false,
          profiles: [profileSummary()],
        });
      if (url.endsWith(`/api/v1/model-profiles/${PROFILE_ID}/consent`))
        return jsonResponse({
          profileId: PROFILE_ID,
          endpointFingerprint: 'fp-1',
          endpoints: ['https://model.example/v1'],
          required: false,
          consentedAt: null,
        });
      if (url.endsWith(`/api/v1/sessions/${createdId}/current-narrative`))
        return jsonResponse({ turn: null });
      if (url.endsWith(`/api/v1/sessions/${createdId}`))
        return jsonResponse(playerSessionFixture(createdId, '新建立的存档'));
      return null;
    });

    renderWithProviders(<AdventurePage initialSessionId={null} prefillMove={null} />);

    fireEvent.click(await screen.findByRole('button', { name: '新建存档' }));
    const dialog = await screen.findByRole('dialog', { name: '新建冒险存档' });
    expect(within(dialog).getByLabelText('战役')).toHaveValue('aubetoile-mvp-prologue');
    expect(within(dialog).getByLabelText('模型方案')).toHaveValue(PROFILE_ID);

    fireEvent.click(within(dialog).getByRole('button', { name: '开始序章' }));

    await waitFor(() =>
      expect(createPayload).toEqual({
        title: '玫瑰的第一天',
        campaignId: 'aubetoile-mvp-prologue',
        modelProfileId: PROFILE_ID,
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '新建冒险存档' })).not.toBeInTheDocument(),
    );
    expect(await screen.findByRole('heading', { name: '晨星庄园前庭' })).toBeInTheDocument();
    expect(await screen.findByText('新建立的存档')).toBeInTheDocument();
  });
});
