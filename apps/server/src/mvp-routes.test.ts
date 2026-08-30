import { describe, expect, it } from 'vitest';

import { withModelTestLock } from './mvp-routes.js';

describe('model test lock', () => {
  it('rejects overlapping paid model checks for the same profile and releases afterward', async () => {
    const active = new Set<string>();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = withModelTestLock(active, 'profile-1', async () => pending);
    await expect(
      withModelTestLock(active, 'profile-1', () => Promise.resolve(undefined)),
    ).rejects.toMatchObject({ status: 409, code: 'model_test_in_progress' });
    await expect(withModelTestLock(active, 'profile-2', () => Promise.resolve('ok'))).resolves.toBe(
      'ok',
    );
    release();
    await first;
    await expect(
      withModelTestLock(active, 'profile-1', () => Promise.resolve('again')),
    ).resolves.toBe('again');
  });
});
