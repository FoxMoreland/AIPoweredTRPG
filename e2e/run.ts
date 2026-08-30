import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataRoot = await mkdtemp(path.join(tmpdir(), 'aipowered-trpg-e2e-'));
let exitCode = 1;
try {
  const [modelPort, serverPort, webPort] = await availablePorts(3);
  const child = spawn('pnpm exec playwright test', [], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      AIPOWERED_TRPG_E2E_DATA_ROOT: dataRoot,
      AIPOWERED_TRPG_E2E_MODEL_PORT: String(modelPort),
      AIPOWERED_TRPG_E2E_SERVER_PORT: String(serverPort),
      AIPOWERED_TRPG_E2E_WEB_PORT: String(webPort),
    },
    stdio: 'inherit',
    shell: true,
  });

  exitCode = await new Promise<number>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  });
} finally {
  await rm(dataRoot, { recursive: true, force: true });
}
process.exitCode = exitCode;

async function availablePorts(count: number): Promise<number[]> {
  const reservations = await Promise.all(
    Array.from(
      { length: count },
      () =>
        new Promise<Server>((resolve, reject) => {
          const server = createServer();
          server.once('error', reject);
          server.listen(0, '127.0.0.1', () => resolve(server));
        }),
    ),
  );
  const ports = reservations.map((server) => {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('无法分配浏览器验收端口。');
    return address.port;
  });
  await Promise.all(
    reservations.map(
      (server) =>
        new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        ),
    ),
  );
  return ports;
}
