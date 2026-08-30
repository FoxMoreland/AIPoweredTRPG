import 'dotenv/config';

import path from 'node:path';

import { buildApp } from './app.js';
import { loadServerConfig } from './config.js';
import { acquireInstanceLock, InstanceLockError } from './instance-lock.js';

const environment = process.argv.includes('--production')
  ? { ...process.env, NODE_ENV: 'production' }
  : process.env;
const config = loadServerConfig(environment);
const lockRoot =
  config.databasePath === ':memory:' ? config.canonicalDataRoot : path.dirname(config.databasePath);

let instanceLock: Awaited<ReturnType<typeof acquireInstanceLock>>;
try {
  instanceLock = await acquireInstanceLock({
    root: lockRoot,
    serverPort: config.port,
    webPort: config.webPort,
  });
} catch (error) {
  if (error instanceof InstanceLockError) {
    console.error(`[instance_already_running] ${error.message}`);
    process.exitCode = 1;
  } else throw error;
  process.exit();
}

const { app } = await buildApp({ config });
app.addHook('onClose', async () => instanceLock.release());

let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  await app.close().catch(() => undefined);
};
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());

try {
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  app.log.error(error);
  await instanceLock.release();
  process.exitCode = 1;
}
