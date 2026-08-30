// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';

import { beforeEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_READER_PREFERENCES,
  loadReaderPreferences,
  READER_PREFERENCES_KEY,
  saveReaderPreferences,
} from './reader-preferences';

describe('reader preferences', () => {
  beforeEach(() => window.localStorage.clear());

  it('uses comfortable defaults when no saved value exists', () => {
    expect(loadReaderPreferences()).toEqual(DEFAULT_READER_PREFERENCES);
  });

  it('falls back safely when localStorage contains malformed or invalid data', () => {
    window.localStorage.setItem(READER_PREFERENCES_KEY, '{bad json');
    expect(loadReaderPreferences()).toEqual(DEFAULT_READER_PREFERENCES);

    window.localStorage.setItem(
      READER_PREFERENCES_KEY,
      JSON.stringify({ fontSize: 'huge', width: 'standard', leading: 'comfortable' }),
    );
    expect(loadReaderPreferences()).toEqual(DEFAULT_READER_PREFERENCES);
  });

  it('saves and restores all preference dimensions', () => {
    const preferences = { fontSize: 'large', width: 'wide', leading: 'compact' } as const;
    saveReaderPreferences(preferences);
    expect(loadReaderPreferences()).toEqual(preferences);
  });
});
