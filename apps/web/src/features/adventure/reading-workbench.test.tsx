// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';

import type { PlayerSessionState } from '@aipowered-trpg/domain';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { playerSessionFixture } from '../../test-utils';
import { DEFAULT_ADVENTURE_DRAFT } from './draft-persistence';
import { PlayerInput } from './PlayerInput';
import { SessionStateRail } from './SessionStateRail';

describe('adventure reading workbench', () => {
  afterEach(() => cleanup());

  it('switches inspector tabs without replacing the inspector', () => {
    const fixture = playerSessionFixture('session-1') as unknown as PlayerSessionState;
    render(
      <SessionStateRail
        state={{
          ...fixture.state,
          storyOpportunities: [],
          reachableLocations: [
            {
              id: 'library',
              name: '图书馆',
              areaId: 'test-area',
              areaName: '测试区域',
              isGate: false,
              travelTurns: 1,
              source: 'world',
              parentLocationId: null,
              path: ['library'],
              accessible: true,
              blockedReason: null,
            },
          ],
        }}
      />,
    );

    expect(screen.getByRole('heading', { name: '剧情机会' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '地点' }));
    expect(screen.getByRole('heading', { name: '已知可达地点' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '关系' }));
    expect(screen.getByText('信任：礼貌')).toBeInTheDocument();
  });

  it('keeps narrative sliders collapsed until advanced settings are requested', () => {
    const onCollapse = vi.fn();
    render(
      <PlayerInput
        draft={DEFAULT_ADVENTURE_DRAFT}
        onDraftChange={vi.fn()}
        locked={false}
        attemptPresent={false}
        hasTurns={false}
        restartable={false}
        failed={false}
        editingRestart={false}
        clarification={false}
        failurePanel={null}
        onSubmit={vi.fn()}
        onEnterEditRestart={vi.fn()}
        onRestart={vi.fn()}
        onSafeRetry={vi.fn()}
        onRegenerate={vi.fn()}
        onCollapse={onCollapse}
      />,
    );

    expect(screen.getByRole('textbox', { name: '夏薇尔准备怎么做？' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '收起输入栏' }));
    expect(onCollapse).toHaveBeenCalledOnce();
    expect(screen.queryByLabelText('叙事自由度')).not.toBeInTheDocument();
    expect(screen.getByText(/预计正文/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '展开叙事设置' }));
    expect(screen.getByLabelText('叙事自由度')).toBeInTheDocument();
    expect(screen.getByLabelText('叙事细节度')).toBeInTheDocument();
  });
});
