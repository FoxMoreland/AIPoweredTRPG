import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import BetterSqlite3 from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import * as schema from './schema.js';
import { refreshSessionCheckpoint } from './timeline-repository.js';

export interface DatabaseOptions {
  filename: string;
  migrationsFolder: string;
}

export interface AppDatabase {
  client: BetterSqlite3.Database;
  db: BetterSQLite3Database<typeof schema>;
  close: () => void;
}

export function createDatabase(options: DatabaseOptions): AppDatabase {
  let fileExisted = false;
  if (options.filename !== ':memory:') {
    const resolved = path.resolve(options.filename);
    mkdirSync(path.dirname(resolved), { recursive: true });
    fileExisted = existsSync(resolved);
  }

  const client = new BetterSqlite3(options.filename);
  try {
    let migrated = false;
    client.pragma('busy_timeout = 5000');
    client.pragma('foreign_keys = ON');
    if (options.filename !== ':memory:') {
      client.pragma('journal_mode = WAL');
      const availableMigrations = migrationCountFromJournal(options.migrationsFolder);
      const appliedMigrations = migrationCountFromClient(client);
      migrated = appliedMigrations < availableMigrations;
      if (fileExisted && appliedMigrations < availableMigrations)
        createConsistentBackup(client, path.resolve(options.filename));
    }

    const db = drizzle(client, { schema });
    migrate(db, { migrationsFolder: options.migrationsFolder });
    // New template databases start from one clean baseline; existing compatible
    // imports can still rebuild checkpoints after a migration.
    if (
      migrated &&
      client
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'game_sessions'")
        .get()
    ) {
      const sessions = client.prepare('SELECT id FROM game_sessions').all() as Array<{
        id: string;
      }>;
      for (const session of sessions) {
        try {
          refreshSessionCheckpoint(clientDatabase(client, db), session.id, undefined, true);
        } catch {
          // 空壳或兼容导入存档会在下一次正式回合时重建检查点。
        }
      }
    }

    return {
      client,
      db,
      close: () => client.close(),
    };
  } catch (error) {
    client.close();
    throw error;
  }
}

function clientDatabase(
  client: BetterSqlite3.Database,
  db: BetterSQLite3Database<typeof schema>,
): AppDatabase {
  return { client, db, close: () => undefined };
}

export function migrationCountFromJournal(migrationsFolder: string): number {
  try {
    const journal = JSON.parse(
      readFileSync(path.join(migrationsFolder, 'meta', '_journal.json'), 'utf8'),
    ) as { entries?: unknown[] };
    if (!Array.isArray(journal.entries)) throw new Error('invalid migration journal');
    return journal.entries.length;
  } catch {
    throw new Error('无法读取数据库迁移 journal，已拒绝启动。');
  }
}

function migrationCountFromClient(client: BetterSqlite3.Database): number {
  const table = client
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
    .get();
  if (!table) return 0;
  return (
    client.prepare('SELECT COUNT(*) AS count FROM __drizzle_migrations').get() as { count: number }
  ).count;
}

function createConsistentBackup(client: BetterSqlite3.Database, filename: string): void {
  const backupRoot = path.join(path.dirname(filename), 'backups');
  mkdirSync(backupRoot, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/gu, '-');
  const backup = path.join(backupRoot, `pre-migration-${timestamp}.sqlite`);
  client.exec(`VACUUM INTO '${backup.replaceAll("'", "''")}'`);
}

export function getMigrationCount(database: AppDatabase): number {
  const row = database.client
    .prepare('SELECT COUNT(*) AS count FROM __drizzle_migrations')
    .get() as { count: number };
  return row.count;
}
