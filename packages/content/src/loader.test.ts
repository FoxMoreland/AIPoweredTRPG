import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { loadWorldPackage } from './loader.js';

const temporaryPaths: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryPaths.splice(0).map((entry) => rm(entry, { recursive: true })));
});

describe('world package loader', () => {
  it('loads YAML manifests and Markdown front matter', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-content-'));
    temporaryPaths.push(root);
    await mkdir(path.join(root, 'lore'));
    await writeFile(
      path.join(root, 'manifest.yaml'),
      'schemaVersion: 1\nid: empty-world\nversion: 0.1.0\ntitle: 未命名世界\n',
    );
    await writeFile(
      path.join(root, 'lore', 'entry.md'),
      '---\nid: empty-entry\ntype: concept\ntitle: 未命名条目\n---\n\n待填写正文。\n',
    );

    const world = await loadWorldPackage(root);

    expect(world.manifest.id).toBe('empty-world');
    expect(world.entries[0]?.content).toBe('待填写正文。');
  });
});
