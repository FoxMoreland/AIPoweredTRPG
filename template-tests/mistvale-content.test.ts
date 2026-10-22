import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { beforeAll, describe, expect, it } from 'vitest';

import { loadWorldPackage, validateWorldDirectory } from '../packages/content/src/loader.js';
import { createDatabase, importWorldPackage } from '../packages/database/src/index.js';
import { findAreaLocationRoute, GameStateV5Schema } from '../packages/domain/src/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const worldPath = path.join(root, 'content/worlds/mistvale-coop');
type World = Awaited<ReturnType<typeof loadWorldPackage>>;
type Contract = {
  schemaVersion: number;
  status: string;
  worldId: string;
  worldVersion: string;
  contentStatus: string;
  rulesStatus: string;
  qqStatus: string;
  previewActorId: string;
  phaseDependencies: Record<string, string[]>;
  areas: Array<{ id: string; name: string }>;
  locations: Array<{ id: string; name: string; areaId: string }>;
  npcIds: string[];
  factionIds: string[];
  character: {
    attributes: string[];
    stamina: number;
    copper: number;
    initialItems: Array<{ itemId: string; quantity: number }>;
    backgrounds: Array<{
      id: string;
      name: string;
      attributes: Record<string, number>;
      toolId: string;
    }>;
  };
  dice: {
    count: number;
    sides: number;
    successMin: number;
    partialMin: number;
    modifierMin: number;
    modifierMax: number;
    toolBonus: number;
    difficultyPenalty: number;
    conditionPenaltyMax: number;
    assistPhase: number;
  };
  items: Array<{
    id: string;
    name: string;
    kind: string;
    price: number | null;
    ownership: string;
    use: string;
    description: string;
    checks: string[];
    phase: number;
  }>;
  clues: Array<{
    id: string;
    title: string;
    kind: string;
    routes: Array<{ id: string; locationId: string; method: string; description: string }>;
  }>;
  checks: Array<{
    id: string;
    name: string;
    attribute: string;
    locations: string[];
    tools: string[];
    difficulty: string;
    success: string;
    partial: string;
    failure: string;
    fallbackRoutes: string[];
    clueIds: string[];
    phase: number;
    toolBonus: number;
    outcomes: string[];
  }>;
  quests: Array<{
    id: string;
    name: string;
    scope: string;
    repeat: string;
    entryLocation: string;
    npcs: string[];
    locations: string[];
    entry: string;
    conditions: string;
    evidence: string;
    completionEvent: string;
    reward: string;
    rewardCopper: number;
    alternative: string;
    failure: string;
    visibility: string;
    dedupe: string;
    requiredClues: string[];
    phase: number;
    executionPhase: number;
    loreId: string;
    completionFlag: string;
  }>;
  beacon: {
    stages: string[];
    requiredClueCount: number;
    materials: Array<{ itemId: string; quantity: number }>;
    uniqueItemId: string;
    uniqueItemModes: string[];
    calibrationCheckId: string;
  };
  publicBoundary: {
    authorOnlyMarker: string;
    authorSecretsInRuntime: boolean;
    privateDeliveryRequired: boolean;
  };
};

let world: World;
let spec: Contract;
let authorDocument: string;
beforeAll(async () => {
  world = await loadWorldPackage(worldPath);
  authorDocument = await readFile(path.join(root, 'docs/worlds/MISTVALE_COOP.md'), 'utf8');
  const block = authorDocument.match(
    /<!-- mistvale-contract:start -->\s*```json\s*([\s\S]*?)```\s*<!-- mistvale-contract:end -->/u,
  );
  if (!block?.[1]) throw new Error('Missing explicitly marked design-only content contract');
  spec = JSON.parse(block[1]) as Contract;
});

function stateAt(locationId: string, withLantern = false) {
  const campaign = world.campaigns[0]!;
  return GameStateV5Schema.parse({
    schemaVersion: 5,
    sessionId: '00000000-0000-4000-8000-000000000023',
    worldId: world.manifest.id,
    worldRevisionId: `${world.manifest.id}@${world.manifest.version}`,
    locationId,
    worldTime: { calendar: 'mistvale-test', display: '内容路由验收', turn: 0 },
    campaignProgress: {
      campaignId: campaign.id,
      chapterId: campaign.chapterId,
      activeSceneId: campaign.entrySceneId,
    },
    player: { ...campaign.protagonist, locationId },
    knownLocationIds: campaign.locations.map((l) => l.id),
    inventory: withLantern
      ? [
          {
            id: 'test-lantern',
            itemId: 'mv-item-lantern',
            ownerId: campaign.protagonist.id,
            quantity: 1,
          },
        ]
      : [],
    flags: {},
  });
}

describe('mistvale-coop content and future rule contract', () => {
  it('loads the new public world alongside the preserved neutral baseline', async () => {
    const worlds = await validateWorldDirectory(path.join(root, 'content/worlds'));
    expect(worlds.map((w) => w.manifest.id)).toEqual(
      expect.arrayContaining(['template-demo', 'mistvale-coop']),
    );
    expect(world.manifest).toMatchObject({
      id: 'mistvale-coop',
      version: '0.1.0',
      title: '岚灯镇：雾谷来信',
    });
    expect(world.campaigns).toHaveLength(1);
    expect(world.campaigns[0]!.areas).toHaveLength(3);
    expect(world.campaigns[0]!.locations).toHaveLength(12);
    expect(world.characters.filter((c) => c.characterId !== spec.previewActorId)).toHaveLength(8);
    expect(world.dossiers).toHaveLength(8);
    expect(world.entries.filter((e) => e.metadata.type === 'item')).toHaveLength(18);
    expect(world.entries.filter((e) => e.metadata.type === 'event')).toHaveLength(7);
    expect(world.entries.filter((e) => e.metadata.type === 'faction')).toHaveLength(3);
  });

  it('keeps the frozen old world checksum importable without overwriting either revision', async () => {
    const baseline = await loadWorldPackage(path.join(root, 'content/worlds/template-demo'));
    const fixture = JSON.parse(
      await readFile(path.join(root, 'template-tests/fixtures/singleplayer-v0.7.0.json'), 'utf8'),
    ) as {
      manifest: { worldChecksum: string };
    };
    const database = createDatabase({
      filename: ':memory:',
      migrationsFolder: path.join(root, 'packages/database/drizzle-template'),
    });
    try {
      expect(importWorldPackage(database, baseline).checksum).toBe(fixture.manifest.worldChecksum);
      const imported = importWorldPackage(database, world);
      expect(imported.revisionId).toBe('mistvale-coop@0.1.0');
      expect(importWorldPackage(database, world)).toEqual(imported);
      expect(importWorldPackage(database, baseline).checksum).toBe(fixture.manifest.worldChecksum);
      expect(
        database.client.prepare('SELECT COUNT(*) AS count FROM world_revisions').get(),
      ).toEqual({ count: 2 });
    } finally {
      database.close();
    }
  });

  it('resolves public Lore, faction, participant, location and dossier references', () => {
    const campaign = world.campaigns[0]!;
    const loreIds = new Set(world.entries.map((e) => e.metadata.id));
    const locationIds = new Set(campaign.locations.map((l) => l.id));
    const characterIds = new Set(world.characters.map((c) => c.characterId));
    const areaIds = new Set(campaign.areas.map((a) => a.id));
    const nodeIds = new Set(campaign.storyNodes.map((n) => n.id));
    const dossierIds = new Set(world.dossiers.map((d) => d.characterId));
    expect(loreIds.size).toBe(world.entries.length);
    for (const id of [
      ...world.manifest.rules,
      ...world.manifest.entrypoints,
      ...campaign.initialKnowledge,
    ])
      expect(loreIds.has(id), id).toBe(true);
    for (const entry of world.entries) {
      for (const relation of entry.metadata.relations)
        expect(loreIds.has(relation.targetId), `${entry.metadata.id} -> ${relation.targetId}`).toBe(
          true,
        );
    }
    for (const c of world.characters) {
      expect(locationIds.has(c.initialLocationId!), c.characterId).toBe(true);
      for (const faction of c.factionIds)
        expect(loreIds.has(`lore-${faction}`), faction).toBe(true);
      if (c.dossierCharacterId) expect(dossierIds.has(c.dossierCharacterId)).toBe(true);
    }
    for (const l of campaign.locations) {
      expect(areaIds.has(l.areaId)).toBe(true);
      expect(l.ownerCharacterIds).toEqual([]);
      for (const id of l.defaultParticipantIds) {
        expect(characterIds.has(id)).toBe(true);
        expect(world.characters.find((c) => c.characterId === id)!.initialLocationId).toBe(l.id);
      }
      for (const id of l.requiredLoreIds) expect(loreIds.has(id)).toBe(true);
    }
    for (const scene of campaign.scenes) {
      expect(nodeIds.has(scene.id)).toBe(true);
      expect(locationIds.has(scene.locationId)).toBe(true);
    }
    expect(spec.npcIds.toSorted()).toEqual(campaign.entities.map((e) => e.id).toSorted());
    expect(spec.locations.map((l) => l.id).toSorted()).toEqual([...locationIds].toSorted());
    expect(spec.areas.map((a) => a.id).toSorted()).toEqual([...areaIds].toSorted());
  });

  it('permits only the two registered reciprocal cross-area Gate pairs', () => {
    const campaign = world.campaigns[0]!;
    const cross: string[] = [];
    for (const from of campaign.locations)
      for (const connection of from.connections) {
        const to = campaign.locations.find((l) => l.id === connection.toLocationId)!;
        const reciprocal = to.connections.find((edge) => edge.toLocationId === from.id);
        expect(reciprocal, `${from.id} <-> ${to.id}`).toBeDefined();
        if (from.areaId === to.areaId) continue;
        expect(from.isGate && to.isGate).toBe(true);
        cross.push(`${from.id}->${to.id}`);
        expect(findAreaLocationRoute(stateAt(from.id), campaign, from.id, to.id)?.path).toEqual([
          from.id,
          to.id,
        ]);
      }
    expect(cross.toSorted()).toEqual(
      [
        'mv-town-gate->mv-forest-camp',
        'mv-forest-camp->mv-town-gate',
        'mv-bridge-outpost->mv-ruin-gate',
        'mv-ruin-gate->mv-bridge-outpost',
      ].toSorted(),
    );
    expect(
      findAreaLocationRoute(stateAt('mv-guild-hall'), campaign, 'mv-guild-hall', 'mv-forest-camp'),
    ).toBeNull();
    expect(
      findAreaLocationRoute(stateAt('mv-forest-camp'), campaign, 'mv-forest-camp', 'mv-ruin-gate'),
    ).toBeNull();
  });

  it('does not gate free exploration on quests and keeps the lamp gate recoverable', () => {
    const campaign = world.campaigns[0]!;
    for (const from of campaign.locations)
      for (const to of campaign.locations) {
        if (from.id === to.id || from.areaId !== to.areaId || to.id === 'mv-cistern') continue;
        expect(
          findAreaLocationRoute(stateAt(from.id), campaign, from.id, to.id),
          `${from.id} -> ${to.id}`,
        ).not.toBeNull();
      }
    for (const l of campaign.locations)
      for (const c of l.connections) {
        expect(c.conditions.every((condition) => condition.type === 'item')).toBe(true);
        if (c.conditions.length) {
          expect(c.toLocationId).toBe('mv-cistern');
          expect(c.conditions).toEqual([{ type: 'item', itemId: 'mv-item-lantern' }]);
        }
      }
    expect(
      findAreaLocationRoute(stateAt('mv-relay-hall'), campaign, 'mv-relay-hall', 'mv-cistern'),
    ).toBeNull();
    expect(
      findAreaLocationRoute(
        stateAt('mv-relay-hall', true),
        campaign,
        'mv-relay-hall',
        'mv-cistern',
      ),
    ).not.toBeNull();
    expect(
      findAreaLocationRoute(stateAt('mv-cistern'), campaign, 'mv-cistern', 'mv-ruin-gate'),
    ).not.toBeNull();
  });

  it('isolates author secrets from everything returned by the runtime loader', async () => {
    const runtime = JSON.stringify({
      manifest: world.manifest,
      campaigns: world.campaigns,
      entries: world.entries,
      characters: world.characters,
      dossiers: world.dossiers,
    });
    for (const secret of [
      spec.publicBoundary.authorOnlyMarker,
      '接地支路改接到蓄水结构',
      '未署名维修请求',
      '断裂晶托',
    ]) {
      expect(authorDocument).toContain(secret);
      expect(runtime).not.toContain(secret);
    }
    expect(spec.publicBoundary).toMatchObject({
      authorSecretsInRuntime: false,
      privateDeliveryRequired: true,
    });
    for (const entry of world.entries) expect(entry.metadata.tags).toContain('public');
    expect(
      world.entries
        .filter((e) => e.metadata.alwaysInclude)
        .map((e) => e.metadata.id)
        .toSorted(),
    ).toEqual(world.manifest.rules.toSorted());
    expect((await readdir(worldPath)).toSorted()).toEqual([
      'campaign.yaml',
      'characters.yaml',
      'dossiers.yaml',
      'lore',
      'manifest.yaml',
    ]);
  });

  it('defines four independent starter presets and all 18 item uses without claiming execution', () => {
    expect(spec).toMatchObject({
      schemaVersion: 1,
      status: 'design-only',
      worldId: world.manifest.id,
      worldVersion: world.manifest.version,
      contentStatus: 'ready',
      rulesStatus: 'not-integrated',
      qqStatus: 'not-tested',
    });
    expect(Object.keys(spec.phaseDependencies).toSorted()).toEqual(['1', '2', '3']);
    expect(spec.character).toMatchObject({
      attributes: ['vigor', 'wits', 'presence'],
      stamina: 6,
      copper: 6,
    });
    expect(spec.character.backgrounds).toHaveLength(4);
    expect(new Set(spec.character.backgrounds.map((b) => b.id)).size).toBe(4);
    expect(spec.items).toHaveLength(18);
    const itemIds = new Set(spec.items.map((i) => i.id));
    const loreIds = new Set(
      world.entries.filter((e) => e.metadata.type === 'item').map((e) => e.metadata.id),
    );
    expect(itemIds.size).toBe(18);
    for (const item of spec.items) {
      expect(loreIds.has(`lore-${item.id}`)).toBe(true);
      expect(item.phase).toBe(2);
      expect(item.description.length).toBeGreaterThan(10);
      if (item.price !== null) expect(Number.isInteger(item.price) && item.price > 0).toBe(true);
    }
    expect(
      spec.items
        .filter((i) => i.ownership === 'world-unique')
        .map((i) => i.id)
        .toSorted(),
    ).toEqual(['mv-item-beacon-shard', 'mv-item-station-key']);
    expect(spec.character.initialItems).toEqual([
      { itemId: 'mv-item-guild-badge', quantity: 1 },
      { itemId: 'mv-item-lantern', quantity: 1 },
      { itemId: 'mv-item-ration', quantity: 2 },
      { itemId: 'mv-item-bandage', quantity: 1 },
    ]);
    for (const item of spec.character.initialItems) expect(itemIds.has(item.itemId)).toBe(true);
    for (const background of spec.character.backgrounds) {
      expect(Object.keys(background.attributes).toSorted()).toEqual(
        spec.character.attributes.toSorted(),
      );
      expect(Object.values(background.attributes).toSorted()).toEqual([0, 1, 2]);
      expect(spec.items.find((i) => i.id === background.toolId)?.kind).toBe('background-tool');
    }
    expect(world.campaigns[0]!.protagonist.id).toBe(spec.previewActorId);
    expect(world.campaigns[0]!.protagonist.attributes).toEqual({});
  });

  it('specifies bounded risk templates and a public alternative for each key clue', () => {
    expect(spec.dice).toEqual({
      count: 2,
      sides: 6,
      successMin: 10,
      partialMin: 7,
      modifierMin: -2,
      modifierMax: 3,
      toolBonus: 1,
      difficultyPenalty: -1,
      conditionPenaltyMax: 1,
      assistPhase: 4,
    });
    expect(spec.checks).toHaveLength(8);
    expect(new Set(spec.checks.map((c) => c.id)).size).toBe(8);
    expect(spec.clues).toHaveLength(3);
    const routes = spec.clues.flatMap((c) => c.routes);
    expect(new Set(routes.map((r) => r.id)).size).toBe(6);
    const locations = new Set(spec.locations.map((l) => l.id));
    // Traverse the real routing rules with no inventory. Every critical clue
    // must retain a reachable route even if a unique object is unavailable.
    const campaign = world.campaigns[0]!;
    const reachable = new Set(['mv-guild-hall']);
    let changed = true;
    while (changed) {
      changed = false;
      for (const from of [...reachable]) {
        for (const to of campaign.locations) {
          if (
            !reachable.has(to.id) &&
            findAreaLocationRoute(stateAt(from), campaign, from, to.id)
          ) {
            reachable.add(to.id);
            changed = true;
          }
        }
      }
    }
    expect(reachable.has('mv-cistern')).toBe(false);
    for (const clue of spec.clues) {
      expect(clue.kind).toBe('public-evidence');
      expect(clue.routes).toHaveLength(2);
      expect(new Set(clue.routes.map((r) => r.locationId)).size).toBe(2);
      expect(clue.routes.some((r) => r.locationId !== 'mv-cistern')).toBe(true);
      expect(clue.routes.some((r) => reachable.has(r.locationId))).toBe(true);
      for (const r of clue.routes) expect(locations.has(r.locationId)).toBe(true);
    }
    for (const check of spec.checks) {
      expect(spec.character.attributes).toContain(check.attribute);
      expect(check.phase).toBe(2);
      expect(check.toolBonus).toBeLessThanOrEqual(1);
      expect(check.outcomes).toEqual(['success', 'partial', 'failure']);
      for (const field of [check.difficulty, check.success, check.partial, check.failure])
        expect(field.length).toBeGreaterThan(10);
      for (const id of check.locations) expect(locations.has(id)).toBe(true);
      for (const id of check.tools) expect(spec.items.some((i) => i.id === id)).toBe(true);
      for (const id of check.fallbackRoutes) expect(routes.some((r) => r.id === id)).toBe(true);
      for (const id of check.clueIds) expect(spec.clues.some((c) => c.id === id)).toBe(true);
    }
    for (const item of spec.items)
      for (const id of item.checks)
        expect(spec.checks.some((c) => c.id === id && c.tools.includes(item.id))).toBe(true);
    expect(spec.beacon).toMatchObject({
      stages: ['diagnosis', 'materials', 'repair'],
      requiredClueCount: 2,
      uniqueItemId: 'mv-item-beacon-shard',
      uniqueItemModes: ['in-place', 'contributed'],
      calibrationCheckId: 'mv-check-calibrate',
    });
    expect(spec.beacon.materials).toEqual([
      { itemId: 'mv-item-timber', quantity: 2 },
      { itemId: 'mv-item-copper-wire', quantity: 2 },
    ]);
  });

  it('fully specifies scoped quests while leaving automatic completion and rewards disabled', () => {
    const campaign = world.campaigns[0]!;
    expect(spec.quests).toHaveLength(7);
    expect(new Set(spec.quests.map((q) => q.id)).size).toBe(7);
    expect(new Set(spec.quests.map((q) => q.completionEvent)).size).toBe(7);
    expect(
      spec.quests
        .filter((q) => q.scope === 'world')
        .map((q) => q.id)
        .toSorted(),
    ).toEqual(['mv-quest-beacon', 'mv-quest-cart']);
    expect(
      spec.quests
        .filter((q) => q.repeat === 'batch')
        .map((q) => q.id)
        .toSorted(),
    ).toEqual(['mv-quest-mail', 'mv-quest-supplies']);
    expect(campaign.storyNodes).toHaveLength(7);
    expect(campaign.plotTasks).toEqual([]);
    expect(campaign.initialQuests).toEqual([]);
    for (const q of spec.quests) {
      expect(q.phase).toBe(1);
      expect(q.executionPhase).toBe(2);
      for (const value of [
        q.entry,
        q.conditions,
        q.evidence,
        q.reward,
        q.alternative,
        q.failure,
        q.visibility,
        q.dedupe,
      ])
        expect(value.trim().length).toBeGreaterThan(5);
      expect(Number.isInteger(q.rewardCopper) && q.rewardCopper > 0).toBe(true);
      expect(spec.locations.some((l) => l.id === q.entryLocation)).toBe(true);
      for (const id of q.locations) expect(spec.locations.some((l) => l.id === id)).toBe(true);
      for (const id of q.npcs) expect(spec.npcIds).toContain(id);
      for (const id of q.requiredClues) expect(spec.clues.some((c) => c.id === id)).toBe(true);
      if (q.repeat === 'batch') expect(q.dedupe).toContain('batchId');
      if (q.scope === 'character') expect(q.dedupe).toContain('characterId');
      expect(
        world.entries.some((e) => e.metadata.id === q.loreId && e.metadata.type === 'event'),
      ).toBe(true);
      const node = campaign.storyNodes.find((n) => n.requiredLoreIds.includes(q.loreId))!;
      expect(node.nonBlocking).toBe(true);
      expect(node.prerequisites).toEqual([]);
      expect(node.completionConditions).toEqual([
        { type: 'flag', flag: q.completionFlag, equals: true },
      ]);
    }
    expect(world.manifest.summary).toContain('待接入');
    expect(
      world.entries.find((e) => e.metadata.id === 'lore-mv-rule-boundaries')!.content,
    ).toContain('尚未接入');
  });
});
