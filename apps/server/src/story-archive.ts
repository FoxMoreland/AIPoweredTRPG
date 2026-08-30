import { createHash } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';

import {
  getSessionRow,
  listPendingStoryArchiveSessions,
  listStoryHistory,
  markStoryArchiveSessionFailed,
  markStoryArchiveSessionMaterialized,
  type AppDatabase,
} from '@aipowered-trpg/database';
import { StoryArchiveManifestSchema, type StoryHistoryEntry } from '@aipowered-trpg/domain';

import { atomicArchiveWrite, removeUnexpectedMarkdown, safeArchivePath } from './archive-files.js';

export class StoryArchiveService {
  readonly #root: string;

  constructor(
    private readonly database: AppDatabase,
    root: string,
  ) {
    this.#root = path.resolve(root);
  }

  async reconcilePending(): Promise<void> {
    for (const sessionId of listPendingStoryArchiveSessions(this.database))
      await this.materializeSession(sessionId).catch(() => undefined);
  }

  async materializeSession(sessionId: string): Promise<void> {
    try {
      const session = getSessionRow(this.database, sessionId);
      const directory = this.#sessionDirectory(sessionId);
      const turnsDirectory = safeArchivePath(directory, 'turns');
      await mkdir(turnsDirectory, { recursive: true });
      const entries = allStoryEntries(this.database, sessionId);
      const expectedFiles = new Set<string>();
      const rendered: string[] = [];
      for (const entry of entries) {
        const filename = storyFilename(entry);
        expectedFiles.add(filename);
        const markdown = renderStoryEntry(entry);
        rendered.push(markdown);
        await atomicArchiveWrite(directory, ['turns', filename], markdown);
      }
      await removeUnexpectedMarkdown(directory, ['turns'], expectedFiles);
      const checksum = createHash('sha256').update(rendered.join('\n')).digest('hex');
      const manifest = StoryArchiveManifestSchema.parse({
        schemaVersion: 1,
        sessionId,
        worldId: session.worldId,
        worldVersion: session.worldVersion ?? 'legacy',
        turnCount: Math.max(0, entries.length - 1),
        checksum,
        updatedAt: new Date().toISOString(),
      });
      await atomicArchiveWrite(
        directory,
        ['manifest.json'],
        `${JSON.stringify(manifest, null, 2)}\n`,
      );
      markStoryArchiveSessionMaterialized(this.database, sessionId);
    } catch (error) {
      markStoryArchiveSessionFailed(this.database, sessionId, 'archive_write_failed');
      console.warn(`[archive_write_failed] story archive for session ${sessionId}`);
      throw error;
    }
  }

  async verifySession(sessionId: string): Promise<void> {
    const directory = this.#sessionDirectory(sessionId);
    try {
      const manifest = StoryArchiveManifestSchema.parse(
        JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8')) as unknown,
      );
      const entries = allStoryEntries(this.database, sessionId);
      const rendered = entries.map(renderStoryEntry);
      const checksum = createHash('sha256').update(rendered.join('\n')).digest('hex');
      if (manifest.checksum !== checksum || manifest.turnCount !== Math.max(0, entries.length - 1))
        throw new Error('历史剧情清单校验和不一致。');
      for (const [index, entry] of entries.entries()) {
        const filename = path.join(directory, 'turns', storyFilename(entry));
        if ((await readFile(filename, 'utf8')) !== rendered[index])
          throw new Error('历史剧情回合文件校验失败。');
      }
    } catch {
      await this.materializeSession(sessionId);
    }
  }

  async removeSession(sessionId: string): Promise<void> {
    await rm(this.#sessionDirectory(sessionId), { recursive: true, force: true });
  }

  async combinedMarkdown(sessionId: string): Promise<string> {
    await this.verifySession(sessionId);
    return allStoryEntries(this.database, sessionId).map(renderStoryEntry).join('\n\n---\n\n');
  }

  #sessionDirectory(sessionId: string): string {
    if (!/^[a-f0-9-]{36}$/iu.test(sessionId)) throw new Error('非法存档目录标识。');
    const resolved = safeArchivePath(this.#root, sessionId);
    if (path.dirname(resolved) !== this.#root) throw new Error('历史剧情目录越界。');
    return resolved;
  }
}

function allStoryEntries(database: AppDatabase, sessionId: string): StoryHistoryEntry[] {
  const entries: StoryHistoryEntry[] = [];
  let cursor: string | undefined;
  do {
    const page = listStoryHistory(database, sessionId, {
      limit: 50,
      ...(cursor ? { cursor } : {}),
    });
    entries.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return entries;
}

function renderStoryEntry(entry: StoryHistoryEntry): string {
  const header = [
    '---',
    'schemaVersion: 1',
    `sequence: ${entry.sequence}`,
    `turnId: ${entry.turnId ?? 'opening'}`,
    `channel: ${entry.channel}`,
    `accepted: ${entry.accepted}`,
    `correspondenceCount: ${entry.correspondenceEvents.length}`,
    `correspondenceIds: [${entry.correspondenceEvents.map((event) => event.messageId).join(', ')}]`,
    `fromLocationId: ${entry.fromLocationId ?? ''}`,
    `toLocationId: ${entry.toLocationId ?? ''}`,
    `locationPath: [${entry.locationPath.join(', ')}]`,
    `createdAt: ${entry.createdAt}`,
    `updatedAt: ${entry.updatedAt}`,
    '---',
  ].join('\n');
  const input = entry.playerText
    ? `\n\n## 玩家输入\n\n${entry.playerText}\n\n- 模式：${entry.inputMode === 'story' ? '剧情模式' : '行动模式'}\n- 自由度：${entry.freedom ?? 50}\n- 细节度：${entry.detail ?? 65}`
    : '';
  const rejected = entry.rejectionReason
    ? `\n\n## 行动结果\n\n未执行：${entry.rejectionReason}`
    : '';
  const movement =
    entry.locationPath.length > 0 ? `\n\n## 地点移动\n\n${entry.locationPath.join(' → ')}` : '';
  const outgoing = entry.correspondenceEvents.filter((event) => event.direction === 'outgoing');
  const incoming = entry.correspondenceEvents.filter((event) => event.direction === 'incoming');
  const sent =
    outgoing.length > 0
      ? `\n\n## 发出的电报\n\n${outgoing
          .map((event) => `### 致 ${event.characterName}\n\n${event.body}`)
          .join('\n\n')}`
      : '';
  const received =
    incoming.length > 0
      ? `\n\n## 收到的电报\n\n${incoming
          .map(
            (event) =>
              `### ${event.characterName} · ${event.origin === 'initiative' ? '主动来电' : '回复'}\n\n${event.body}`,
          )
          .join('\n\n')}`
      : '';
  return `${header}\n\n# ${entry.title}${input}${movement}${sent}\n\n## 剧情正文\n\n${entry.narration}${received}${rejected}\n`;
}

function storyFilename(entry: StoryHistoryEntry): string {
  return entry.turnId === null
    ? `${String(entry.sequence).padStart(6, '0')}-opening.md`
    : `${String(entry.sequence).padStart(6, '0')}.md`;
}
