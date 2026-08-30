import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { migrationCountFromJournal } from '@aipowered-trpg/database';
import BetterSqlite3 from 'better-sqlite3';

import { loadServerConfig } from './config.js';

const config = loadServerConfig();
const migrationsFolder = fileURLToPath(
  new URL('../../../packages/database/drizzle-template', import.meta.url),
);
const database = inspectDatabase(config.databasePath);

console.log(
  JSON.stringify(
    {
      canonicalDataRoot: config.canonicalDataRoot,
      database: {
        path: config.databasePath,
        exists: database.exists,
        appliedMigrations: database.appliedMigrations,
        availableMigrations: migrationCountFromJournal(migrationsFolder),
        sessions: database.sessions,
      },
      archives: {
        story: countFiles(config.storyArchiveRoot),
        npc: countFiles(config.npcArchiveRoot),
        location: countFiles(config.locationArchiveRoot),
      },
      alternateDataRoot: {
        detected: config.alternateDataRootDetected,
        path: config.alternateDataRoot,
      },
    },
    null,
    2,
  ),
);

function inspectDatabase(filename: string): {
  exists: boolean;
  appliedMigrations: number;
  sessions: number;
} {
  if (filename === ':memory:' || !existsSync(filename))
    return { exists: false, appliedMigrations: 0, sessions: 0 };
  const database = new BetterSqlite3(filename, { readonly: true, fileMustExist: true });
  try {
    const hasMigrations = database
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='__drizzle_migrations'")
      .get();
    const hasSessions = database
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='game_sessions'")
      .get();
    const appliedMigrations = hasMigrations
      ? (
          database.prepare('SELECT COUNT(*) AS count FROM __drizzle_migrations').get() as {
            count: number;
          }
        ).count
      : 0;
    const sessions = hasSessions
      ? (database.prepare('SELECT COUNT(*) AS count FROM game_sessions').get() as { count: number })
          .count
      : 0;
    return { exists: true, appliedMigrations, sessions };
  } finally {
    database.close();
  }
}

function countFiles(root: string | undefined): number {
  if (!root || !existsSync(root)) return 0;
  let total = 0;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const target = path.join(root, entry.name);
    total += entry.isDirectory() ? countFiles(target) : 1;
  }
  return total;
}
