import { access } from 'node:fs/promises';
import path from 'node:path';

const required = [
  'content/worlds/template-demo/manifest.yaml',
  'content/worlds/template-demo/campaign.yaml',
  'apps/server/src/index.ts',
  'apps/web/src/main.tsx',
];

await Promise.all(required.map((file) => access(path.resolve(process.cwd(), file))));
console.log(
  'Template E2E scaffold verified. Configure a model profile for an interactive browser run.',
);
