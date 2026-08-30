import { createHash } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

import {
  listCharacterEvents,
  listCharacterRelationships,
  listSessionCharacterProfiles,
  type AppDatabase,
} from '@aipowered-trpg/database';

import {
  archiveEntityFilename,
  atomicArchiveWrite,
  removeUnexpectedMarkdown,
  safeArchivePath,
} from './archive-files.js';

export class NpcArchiveService {
  private readonly root: string;
  constructor(
    private readonly database: AppDatabase,
    root: string,
  ) {
    this.root = path.resolve(root);
  }

  async reconcilePending(): Promise<void> {
    const sessions = this.database.client
      .prepare(
        "SELECT DISTINCT session_id AS sessionId FROM npc_simulation_jobs WHERE status IN ('pending','failed')",
      )
      .all() as Array<{ sessionId: string }>;
    for (const { sessionId } of sessions)
      await this.materializeSession(sessionId).catch(() => undefined);
  }

  async materializeSession(sessionId: string): Promise<void> {
    try {
      const sessionRoot = this.safeSessionRoot(sessionId);
      await mkdir(safeArchivePath(sessionRoot, 'characters'), { recursive: true });
      await mkdir(safeArchivePath(sessionRoot, 'events'), { recursive: true });
      const profiles = listSessionCharacterProfiles(this.database, sessionId);
      const relationships = listCharacterRelationships(this.database, sessionId, true);
      const events = listCharacterEvents(this.database, sessionId, undefined, true);
      const characterFiles = new Set<string>();
      for (const profile of profiles) {
        const filename = archiveEntityFilename(profile.characterId);
        characterFiles.add(filename);
        await atomicArchiveWrite(sessionRoot, ['characters', filename], profileMarkdown(profile));
      }
      const eventFiles = new Set<string>();
      for (const event of events) {
        const filename = `${String(event.turnSequence).padStart(6, '0')}-${archiveEntityFilename(event.id)}`;
        eventFiles.add(filename);
        await atomicArchiveWrite(
          sessionRoot,
          ['events', filename],
          `---\nid: ${event.id}\nturn: ${event.turnSequence}\nvisibility: ${event.visibility}\n---\n\n# ${event.kind}\n\n${event.summary}\n`,
        );
      }
      await removeUnexpectedMarkdown(sessionRoot, ['characters'], characterFiles);
      await removeUnexpectedMarkdown(sessionRoot, ['events'], eventFiles);
      await atomicArchiveWrite(
        sessionRoot,
        ['relationships.md'],
        `# 人物关系网络\n\n${relationships.map((r) => `- ${r.sourceCharacterId} → ${r.targetCharacterId}（${r.kind}）：${r.publicLabel || r.facts.join('；')}`).join('\n') || '暂无关系记录。'}\n`,
      );
      const checksum = createHash('sha256')
        .update(JSON.stringify({ profiles, relationships, events }))
        .digest('hex');
      await atomicArchiveWrite(
        sessionRoot,
        ['manifest.json'],
        `${JSON.stringify({ schemaVersion: 1, sessionId, characterCount: profiles.length, relationshipCount: relationships.length, eventCount: events.length, checksum, updatedAt: new Date().toISOString() }, null, 2)}\n`,
      );
      this.database.client
        .prepare(
          "UPDATE npc_simulation_jobs SET status='completed', attempts=attempts+1, last_error_code=NULL, updated_at=? WHERE session_id=? AND kind='profile_materialization'",
        )
        .run(new Date().toISOString(), sessionId);
    } catch (error) {
      this.database.client
        .prepare(
          "UPDATE npc_simulation_jobs SET status='failed', attempts=attempts+1, last_error_code='archive_write_failed', updated_at=? WHERE session_id=? AND kind='profile_materialization'",
        )
        .run(new Date().toISOString(), sessionId);
      console.warn(`[archive_write_failed] NPC archive for session ${sessionId}`);
      throw error;
    }
  }

  async deleteSession(sessionId: string): Promise<void> {
    await rm(this.safeSessionRoot(sessionId), { recursive: true, force: true });
  }
  private safeSessionRoot(sessionId: string): string {
    if (!/^[0-9a-f-]{36}$/iu.test(sessionId)) throw new Error('invalid session id');
    const target = safeArchivePath(this.root, sessionId);
    if (path.dirname(target) !== this.root) throw new Error('npc archive path escaped root');
    return target;
  }
}

function profileMarkdown(profile: ReturnType<typeof listSessionCharacterProfiles>[number]): string {
  const body = `# ${profile.displayName}\n\n- 身份：${profile.occupation}\n- 来源：${profile.source}\n- 层级：${profile.tier}\n- 性别：${profile.gender}\n- 年龄：${profile.age ?? profile.ageText ?? '未知'}\n- 派系：${profile.factionIds.join('、') || '无'}\n\n## 公开资料\n\n${profile.publicSummary}\n\n## 内部人物资料\n\n${profile.personality || '未补充'}\n\n## 知识边界与写作限制\n\n${profile.writingBoundaries.map((item) => `- ${item}`).join('\n') || '- 遵守存档已确认事实与角色知识边界。'}\n`;
  const checksum = createHash('sha256').update(body).digest('hex');
  return `---\nid: ${profile.characterId}\nsource: ${profile.source}\ntier: ${profile.tier}\ncreatedTurn: ${profile.createdTurn}\nupdatedTurn: ${profile.updatedTurn}\nchecksum: ${checksum}\n---\n\n${body}`;
}
