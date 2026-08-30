import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { acquireInstanceLock, InstanceLockError, readInstanceLock } from './instance-lock.js';

const temporaryPaths: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryPaths.splice(0).map((entry) => rm(entry, { recursive: true })));
});

describe('instance lock', () => {
  it('rejects a second live process and preserves the lock', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-instance-lock-'));
    temporaryPaths.push(root);
    const first = await acquireInstanceLock({ root, serverPort: 3001, webPort: 5173 });
    await expect(
      acquireInstanceLock({ root, serverPort: 3002, webPort: 5174 }),
    ).rejects.toBeInstanceOf(InstanceLockError);
    expect((await readInstanceLock(root))?.pid).toBe(process.pid);
    await first.release();
    expect(await readInstanceLock(root)).toBeNull();
  });

  it('preserves an unverifiable lock and reclaims only a verified-dead process', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-instance-stale-'));
    temporaryPaths.push(root);
    await writeFile(path.join(root, '.instance.lock.json'), '{broken', 'utf8');
    await expect(
      acquireInstanceLock({ root, serverPort: 3001, webPort: 5173 }),
    ).rejects.toMatchObject({ code: 'instance_already_running', active: null });
    await rm(path.join(root, '.instance.lock.json'));
    await writeFile(
      path.join(root, '.instance.lock.json'),
      JSON.stringify({
        pid: 2_147_483_647,
        serverPort: 3001,
        webPort: 5173,
        token: '11111111-1111-4111-8111-111111111111',
        createdAt: new Date().toISOString(),
      }),
      'utf8',
    );
    const stale = await acquireInstanceLock({ root, serverPort: 3001, webPort: 5173 });
    expect((await readInstanceLock(root))?.pid).toBe(process.pid);
    await stale.release();
  });
});
