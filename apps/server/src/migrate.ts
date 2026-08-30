import 'dotenv/config';

import { fileURLToPath } from 'node:url';

import { createDatabase, getMigrationCount } from '@aipowered-trpg/database';

import { loadServerConfig } from './config.js';

const config = loadServerConfig();
const database = createDatabase({
  filename: config.databasePath,
  migrationsFolder: fileURLToPath(
    new URL('../../../packages/database/drizzle-template', import.meta.url),
  ),
});

console.log(`数据库迁移完成，已应用 ${getMigrationCount(database)} 个迁移。`);
database.close();
