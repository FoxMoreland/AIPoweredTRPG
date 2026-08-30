import { createHash } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

import {
  getCampaignForSession,
  listSessionLocationConnections,
  listSessionLocationProfiles,
  type AppDatabase,
} from '@aipowered-trpg/database';

import {
  archiveEntityFilename,
  atomicArchiveWrite,
  removeUnexpectedMarkdown,
  safeArchivePath,
} from './archive-files.js';

export class LocationArchiveService {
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
        "SELECT DISTINCT session_id AS sessionId FROM location_simulation_jobs WHERE status IN ('pending','failed')",
      )
      .all() as Array<{ sessionId: string }>;
    for (const { sessionId } of sessions)
      await this.materializeSession(sessionId).catch(() => undefined);
  }

  async materializeSession(sessionId: string): Promise<void> {
    try {
      const campaign = getCampaignForSession(this.database, sessionId);
      const profiles = listSessionLocationProfiles(this.database, sessionId, campaign);
      const connections = listSessionLocationConnections(this.database, sessionId, campaign);
      const sessionRoot = this.safeSessionRoot(sessionId);
      await mkdir(safeArchivePath(sessionRoot, 'locations'), { recursive: true });
      await mkdir(safeArchivePath(sessionRoot, 'visits'), { recursive: true });
      const locationFiles = new Set<string>();
      for (const profile of profiles) {
        const filename = archiveEntityFilename(profile.id);
        locationFiles.add(filename);
        await atomicArchiveWrite(sessionRoot, ['locations', filename], locationMarkdown(profile));
      }
      await atomicArchiveWrite(
        sessionRoot,
        ['connections.md'],
        `# 地点连接\n\n${connections
          .map(
            (connection) =>
              `- ${connection.fromLocationId} → ${connection.toLocationId}（${connection.travelTurns} 时段）${connection.blockedReason ? `：${connection.blockedReason}` : ''}`,
          )
          .join('\n')}\n`,
      );
      const visits = this.database.client
        .prepare(
          `SELECT id, turn_sequence AS turnSequence, from_location_id AS fromLocationId,
                to_location_id AS toLocationId, path_json AS pathJson, discovered, created_at AS createdAt
         FROM location_visit_events WHERE session_id = ? ORDER BY turn_sequence, rowid`,
        )
        .all(sessionId) as Array<{
        id: string;
        turnSequence: number;
        fromLocationId: string | null;
        toLocationId: string;
        pathJson: string;
        discovered: number;
        createdAt: string;
      }>;
      const visitFiles = new Set<string>();
      for (const visit of visits) {
        const filename = `${String(visit.turnSequence).padStart(6, '0')}-${archiveEntityFilename(visit.id)}`;
        visitFiles.add(filename);
        await atomicArchiveWrite(
          sessionRoot,
          ['visits', filename],
          `---\nid: ${visit.id}\nturn: ${visit.turnSequence}\nfrom: ${visit.fromLocationId ?? ''}\nto: ${visit.toLocationId}\ndiscovered: ${Boolean(visit.discovered)}\n---\n\n# 地点移动\n\n${(JSON.parse(visit.pathJson) as string[]).join(' → ')}\n`,
        );
      }
      await removeUnexpectedMarkdown(sessionRoot, ['locations'], locationFiles);
      await removeUnexpectedMarkdown(sessionRoot, ['visits'], visitFiles);
      const checksum = createHash('sha256')
        .update(JSON.stringify({ profiles, connections, visits }))
        .digest('hex');
      await atomicArchiveWrite(
        sessionRoot,
        ['manifest.json'],
        `${JSON.stringify(
          {
            schemaVersion: 1,
            sessionId,
            locationCount: profiles.length,
            connectionCount: connections.length,
            visitCount: visits.length,
            checksum,
            updatedAt: new Date().toISOString(),
          },
          null,
          2,
        )}\n`,
      );
      this.database.client
        .prepare(
          "UPDATE location_simulation_jobs SET status='completed', attempts=attempts+1, last_error_code=NULL, updated_at=? WHERE session_id=? AND kind='archive'",
        )
        .run(new Date().toISOString(), sessionId);
    } catch (error) {
      this.database.client
        .prepare(
          "UPDATE location_simulation_jobs SET status='failed', attempts=attempts+1, last_error_code='archive_write_failed', updated_at=? WHERE session_id=? AND kind='archive'",
        )
        .run(new Date().toISOString(), sessionId);
      console.warn(`[archive_write_failed] location archive for session ${sessionId}`);
      throw error;
    }
  }

  async deleteSession(sessionId: string): Promise<void> {
    await rm(this.safeSessionRoot(sessionId), { recursive: true, force: true });
  }

  private safeSessionRoot(sessionId: string): string {
    if (!/^[0-9a-f-]{36}$/iu.test(sessionId)) throw new Error('invalid session id');
    const target = safeArchivePath(this.root, sessionId);
    if (path.dirname(target) !== this.root) throw new Error('location archive path escaped root');
    return target;
  }
}

function locationMarkdown(profile: ReturnType<typeof listSessionLocationProfiles>[number]): string {
  const body = `# ${profile.name}\n\n- 来源：${profile.source}\n- 尺度：${profile.scale}\n- 类型：${profile.type}\n- 父地点：${profile.parentLocationId ?? '无'}\n- 设施：${profile.facilities.join('、') || '无'}\n\n${profile.description}\n\n## 内部说明\n\n${profile.internalNotes || '无'}\n`;
  const checksum = createHash('sha256').update(body).digest('hex');
  return `---\nid: ${profile.id}\nsource: ${profile.source}\ncreatedTurn: ${profile.createdTurn ?? ''}\nchecksum: ${checksum}\n---\n\n${body}`;
}
