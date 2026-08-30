import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export function archiveEntityFilename(id: string): string {
  const slug = id
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9_-]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .toLowerCase()
    .slice(0, 80);
  const hash = createHash('sha256').update(id).digest('hex').slice(0, 16);
  return `${slug || 'entry'}-${hash}.md`;
}

export function safeArchivePath(root: string, ...segments: string[]): string {
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(resolvedRoot, ...segments);
  if (target !== resolvedRoot && !target.startsWith(`${resolvedRoot}${path.sep}`))
    throw new Error('archive path escaped root');
  return target;
}

export async function atomicArchiveWrite(
  root: string,
  relativeSegments: string[],
  content: string,
): Promise<void> {
  const filename = safeArchivePath(root, ...relativeSegments);
  await mkdir(path.dirname(filename), { recursive: true });
  const temporary = `${filename}.${randomBytes(8).toString('hex')}.tmp`;
  try {
    await writeFile(temporary, content, { encoding: 'utf8', mode: 0o600 });
    await rename(temporary, filename);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

export async function removeUnexpectedMarkdown(
  root: string,
  relativeDirectory: string[],
  expected: Set<string>,
): Promise<void> {
  const directory = safeArchivePath(root, ...relativeDirectory);
  for (const filename of await readdir(directory).catch(() => [])) {
    if (filename.endsWith('.md') && !expected.has(filename))
      await rm(safeArchivePath(directory, filename), { force: true });
  }
}
