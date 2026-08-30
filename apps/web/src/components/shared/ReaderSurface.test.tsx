// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { READER_PREFERENCES_KEY } from './reader-preferences';
import { ReaderSurface } from './ReaderSurface';

describe('ReaderSurface', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => cleanup());

  it('renders paragraphs with the default reader attributes', () => {
    const { container } = render(
      <ReaderSurface>
        <p>第一段正文</p>
        <p>第二段正文</p>
      </ReaderSurface>,
    );

    expect(screen.getByText('第一段正文')).toBeInTheDocument();
    expect(screen.getByText('第二段正文')).toBeInTheDocument();
    const reader = container.querySelector('[data-reader-font-size]');
    expect(reader).toHaveAttribute('data-reader-font-size', 'comfortable');
    expect(reader).toHaveAttribute('data-reader-width', 'standard');
    expect(reader).toHaveAttribute('data-reader-leading', 'comfortable');
    expect(reader).toHaveClass('max-w-[56rem]');
  });

  it('scrolls to the top and bottom using toolbar controls', () => {
    const { container } = render(
      <ReaderSurface>
        <p>长正文</p>
      </ReaderSurface>,
    );
    const reader = container.querySelector('[data-reader-font-size]');
    const scroller = reader?.parentElement as HTMLDivElement;
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 900 });

    fireEvent.click(screen.getByRole('button', { name: '跳到正文结尾' }));
    expect(scroller.scrollTop).toBe(900);
    fireEvent.click(screen.getByRole('button', { name: '回到正文开头' }));
    expect(scroller.scrollTop).toBe(0);
  });

  it('applies, persists and resets reader settings', () => {
    const { container } = render(
      <ReaderSurface>
        <p>正文</p>
      </ReaderSurface>,
    );
    fireEvent.click(screen.getByRole('button', { name: '阅读设置' }));
    fireEvent.click(screen.getByRole('button', { name: '大字' }));
    fireEvent.click(screen.getByRole('button', { name: '宽' }));

    const reader = container.querySelector('[data-reader-font-size]');
    expect(reader).toHaveAttribute('data-reader-font-size', 'large');
    expect(reader).toHaveAttribute('data-reader-width', 'wide');
    expect(reader).toHaveClass('max-w-[64rem]');
    expect(JSON.parse(window.localStorage.getItem(READER_PREFERENCES_KEY) ?? '{}')).toMatchObject({
      fontSize: 'large',
      width: 'wide',
    });

    fireEvent.click(screen.getByRole('button', { name: '恢复默认设置' }));
    expect(reader).toHaveAttribute('data-reader-font-size', 'comfortable');
    expect(reader).toHaveAttribute('data-reader-width', 'standard');
  });
});
