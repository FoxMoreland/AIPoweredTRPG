import { useCallback, useState } from 'react';

export type ReaderFontSize = 'compact' | 'comfortable' | 'large';
export type ReaderWidth = 'narrow' | 'standard' | 'wide';
export type ReaderLeading = 'compact' | 'comfortable';

export interface ReaderPreferences {
  fontSize: ReaderFontSize;
  width: ReaderWidth;
  leading: ReaderLeading;
}

export const READER_PREFERENCES_KEY = 'aipowered-trpg.reader-preferences.v1';

export const DEFAULT_READER_PREFERENCES: ReaderPreferences = {
  fontSize: 'comfortable',
  width: 'standard',
  leading: 'comfortable',
};

function isReaderPreferences(value: unknown): value is ReaderPreferences {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    (candidate.fontSize === 'compact' ||
      candidate.fontSize === 'comfortable' ||
      candidate.fontSize === 'large') &&
    (candidate.width === 'narrow' ||
      candidate.width === 'standard' ||
      candidate.width === 'wide') &&
    (candidate.leading === 'compact' || candidate.leading === 'comfortable')
  );
}

export function loadReaderPreferences(): ReaderPreferences {
  if (typeof window === 'undefined') return DEFAULT_READER_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(READER_PREFERENCES_KEY);
    if (!raw) return DEFAULT_READER_PREFERENCES;
    const parsed: unknown = JSON.parse(raw);
    return isReaderPreferences(parsed) ? parsed : DEFAULT_READER_PREFERENCES;
  } catch {
    return DEFAULT_READER_PREFERENCES;
  }
}

export function saveReaderPreferences(preferences: ReaderPreferences): void {
  try {
    window.localStorage.setItem(READER_PREFERENCES_KEY, JSON.stringify(preferences));
  } catch {
    // 浏览器禁用存储时仍保留当前页面内的偏好。
  }
}

export function useReaderPreferences() {
  const [preferences, setPreferences] = useState<ReaderPreferences>(loadReaderPreferences);

  const updatePreferences = useCallback((patch: Partial<ReaderPreferences>) => {
    setPreferences((current) => {
      const next = { ...current, ...patch };
      saveReaderPreferences(next);
      return next;
    });
  }, []);

  const resetPreferences = useCallback(() => {
    saveReaderPreferences(DEFAULT_READER_PREFERENCES);
    setPreferences(DEFAULT_READER_PREFERENCES);
  }, []);

  return { preferences, updatePreferences, resetPreferences };
}
