import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const required = [
  'content/worlds/template-demo/manifest.yaml',
  'content/worlds/template-demo/campaign.yaml',
  'apps/server/src/index.ts',
  'apps/web/src/main.tsx',
];

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await Promise.all(required.map((file) => access(path.join(repositoryRoot, file))));
const entry = path.join(repositoryRoot, 'apps/server/dist/index.js');
await access(entry).catch(() => {
  throw new Error('Run pnpm build before pnpm test:e2e.');
});
const root = await mkdtemp(path.join(tmpdir(), 'trpg-production-e2e-'));
try {
  const worldPath = path.join(root, 'replacement-world');
  await cp(path.join(repositoryRoot, 'content/worlds/template-demo'), worldPath, {
    recursive: true,
  });
  const manifest = path.join(worldPath, 'manifest.yaml');
  await writeFile(
    manifest,
    (await readFile(manifest, 'utf8')).replace('中性示例世界', '独立复制验收世界'),
  );
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const address = probe.address();
  assert(address && typeof address !== 'string');
  const port = address.port;
  await new Promise<void>((resolve, reject) =>
    probe.close((error) => (error ? reject(error) : resolve())),
  );
  const url = `http://127.0.0.1:${port}`;
  // Start the actual production entry, with all runtime data isolated from user saves.
  const child = spawn(process.execPath, [entry, '--production'], {
    cwd: path.join(repositoryRoot, 'apps/server'),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      WORLD_PATH: worldPath,
      DATABASE_PATH: path.join(root, 'game.sqlite'),
      AUTHOR_ACCESS_FILE: path.join(root, 'author.json'),
      MODEL_PROFILES_FILE: path.join(root, 'profiles.json'),
      MODEL_PROFILES_KEY_FILE: path.join(root, 'profiles.key'),
      STORY_ARCHIVE_ROOT: path.join(root, 'stories'),
      NPC_ARCHIVE_ROOT: path.join(root, 'npcs'),
      LOCATION_ARCHIVE_ROOT: path.join(root, 'locations'),
      AI_BASE_URL: '',
      AI_API_KEY: '',
      AI_MODEL: '',
    },
  });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => {
    output = (output + chunk.toString()).slice(-6000);
  });
  child.stderr.on('data', (chunk: Buffer) => {
    output = (output + chunk.toString()).slice(-6000);
  });
  const exited = once(child, 'exit');
  try {
    const deadline = Date.now() + 30000;
    let ready = false;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error(`Production service exited: ${output}`);
      try {
        const response = await fetch(`${url}/api/v1/health`, { signal: AbortSignal.timeout(1000) });
        if (response.ok) {
          ready = true;
          break;
        }
      } catch {
        /* Wait for the production service's health endpoint. */
      }
      await delay(100);
    }
    assert(ready, `Production startup timed out: ${output}`);
    const health = await (await fetch(`${url}/api/v1/health`)).json();
    assert.equal(health.version, '0.7.0');
    assert.equal(health.database.status, 'ready');
    assert.equal(health.database.migrationCount, 1);
    assert.equal(health.world.title, '独立复制验收世界');
    assert.equal(health.ai.status, 'unconfigured');
    const campaigns = await (await fetch(`${url}/api/v1/campaigns`)).json();
    assert.equal(campaigns.campaigns[0].id, 'template-demo-campaign');
    const page = await fetch(url);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<div id="root"><\/div>/u);
    assert.equal(
      (await fetch(`${url}/api/v1/health`, { headers: { Origin: 'https://example.com' } })).status,
      403,
    );
    await access(path.join(root, 'game.sqlite'));
    console.log(
      'Production E2E passed: isolated world, SQLite migration, health/API, built Web, origin boundary. No external model calls.',
    );
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
  }
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
