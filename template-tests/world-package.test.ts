import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadWorldPackage } from '../packages/content/src/loader.js';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const demoPath = path.join(root, 'content', 'worlds', 'template-demo');

describe('template demo world', () => {
  it('loads a neutral campaign with an Area, Gate, protagonist, NPC, and plot task', async () => {
    const world = await loadWorldPackage(demoPath);
    const campaign = world.campaigns[0];
    expect(campaign?.protagonist.id).toBe('protagonist-demo');
    expect(campaign?.areas.some((area) => area.id === 'demo-area')).toBe(true);
    expect(campaign?.locations.some((location) => location.isGate)).toBe(true);
    expect(campaign?.plotTasks).toHaveLength(1);
    expect(world.characters.map((character) => character.characterId)).toContain('npc-guide');
  });
});
