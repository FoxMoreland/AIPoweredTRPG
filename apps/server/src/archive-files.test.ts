import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { archiveEntityFilename, atomicArchiveWrite, safeArchivePath } from './archive-files.js';

const temporaryPaths: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryPaths.splice(0).map((entry) => rm(entry, { recursive: true })));
});

describe('archive files', () => {
  it.each(['a/b', 'a\\b', '..', '../../outside', 'C:\\Windows\\system32', 'CON', 'x'.repeat(500)])(
    'turns hostile entity id %s into a contained deterministic filename',
    (id) => {
      const filename = archiveEntityFilename(id);
      expect(filename).toMatch(/^[a-z0-9._-]+-[a-f0-9]{16}\.md$/u);
      expect(filename.length).toBeLessThanOrEqual(100);
      expect(filename).not.toContain('..');
      expect(filename).not.toContain('/');
      expect(filename).not.toContain('\\');
      expect(archiveEntityFilename(id)).toBe(filename);
    },
  );

  it('rejects a target that escapes the archive root', () => {
    expect(() => safeArchivePath('C:\\archives', '..', 'outside.md')).toThrow();
    expect(() => safeArchivePath('C:\\archives', 'C:\\outside.md')).toThrow();
  });

  it('atomically replaces content without leaving temporary files', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'trpg-archive-files-'));
    temporaryPaths.push(root);
    await atomicArchiveWrite(root, ['characters', 'safe.md'], 'first');
    await atomicArchiveWrite(root, ['characters', 'safe.md'], 'second');
    expect(await readFile(path.join(root, 'characters', 'safe.md'), 'utf8')).toBe('second');
    expect(await readdir(path.join(root, 'characters'))).toEqual(['safe.md']);
  });
});
