import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

const LockPayloadSchema = z.object({
  pid: z.number().int().positive(),
  serverPort: z.number().int().min(1).max(65535),
  webPort: z.number().int().min(1).max(65535),
  token: z.string().uuid(),
  createdAt: z.string().datetime(),
});

export type InstanceLockPayload = z.infer<typeof LockPayloadSchema>;

export class InstanceLockError extends Error {
  readonly code = 'instance_already_running';

  constructor(public readonly active: InstanceLockPayload | null) {
    super(
      active
        ? `游戏服务已经运行（进程 ${active.pid}，端口 ${active.serverPort}）。`
        : '游戏服务已经运行，或实例锁暂时无法确认。',
    );
    this.name = 'InstanceLockError';
  }
}

export async function acquireInstanceLock(input: {
  root: string;
  serverPort: number;
  webPort: number;
}): Promise<{ filename: string; payload: InstanceLockPayload; release: () => Promise<void> }> {
  await mkdir(input.root, { recursive: true });
  const filename = path.join(input.root, '.instance.lock.json');
  const payload = LockPayloadSchema.parse({
    pid: process.pid,
    serverPort: input.serverPort,
    webPort: input.webPort,
    token: randomUUID(),
    createdAt: new Date().toISOString(),
  });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await open(filename, 'wx', 0o600);
      try {
        await handle.writeFile(`${JSON.stringify(payload, null, 2)}\n`, 'utf8');
      } finally {
        await handle.close();
      }
      return {
        filename,
        payload,
        release: async () => {
          const current = await readLock(filename);
          if (current?.token === payload.token) await unlink(filename).catch(() => undefined);
        },
      };
    } catch (error) {
      if (!isNodeError(error) || error.code !== 'EEXIST') throw error;
      const existing = await readLock(filename);
      if (!existing) throw new InstanceLockError(null);
      if (existing && processExists(existing.pid)) throw new InstanceLockError(existing);
      if (attempt === 0) {
        await unlink(filename).catch((unlinkError: unknown) => {
          if (!isNodeError(unlinkError) || unlinkError.code !== 'ENOENT') throw unlinkError;
        });
        continue;
      }
      throw new InstanceLockError(existing);
    }
  }
  throw new InstanceLockError(null);
}

export async function readInstanceLock(root: string): Promise<InstanceLockPayload | null> {
  return readLock(path.join(root, '.instance.lock.json'));
}

async function readLock(filename: string): Promise<InstanceLockPayload | null> {
  try {
    return LockPayloadSchema.parse(JSON.parse(await readFile(filename, 'utf8')) as unknown);
  } catch {
    return null;
  }
}

function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return isNodeError(error) && error.code === 'EPERM';
  }
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}
