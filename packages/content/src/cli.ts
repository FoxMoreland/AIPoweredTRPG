import path from 'node:path';

import { validateWorldDirectory } from './loader.js';

const target = path.resolve(process.cwd(), process.argv[2] ?? 'content/worlds');

try {
  const worlds = await validateWorldDirectory(target);
  if (worlds.length === 0) {
    console.log('世界资料目录为空：格式校验通过，等待导入正式资料。');
  } else {
    const entryCount = worlds.reduce((total, world) => total + world.entries.length, 0);
    const campaignCount = worlds.reduce((total, world) => total + world.campaigns.length, 0);
    console.log(
      `世界资料校验通过：${worlds.length} 个世界包，${entryCount} 个 Lore 条目，${campaignCount} 个可玩战役。`,
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : '世界资料校验失败。');
  process.exitCode = 1;
}
