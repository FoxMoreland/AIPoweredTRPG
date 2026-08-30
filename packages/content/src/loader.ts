import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import {
  CampaignManifestSchema,
  CharacterDossierCollectionSchema,
  WorldCharacterCatalogSchema,
  LoreEntryMetadataSchema,
  WorldManifestSchema,
  type CampaignManifest,
  type CharacterDossierManifest,
  type WorldCharacterManifest,
} from '@aipowered-trpg/domain';
import matter from 'gray-matter';
import YAML from 'yaml';

export interface LoadedLoreEntry {
  metadata: ReturnType<typeof LoreEntryMetadataSchema.parse>;
  content: string;
  sourcePath: string;
}

export interface LoadedWorldPackage {
  manifest: ReturnType<typeof WorldManifestSchema.parse>;
  entries: LoadedLoreEntry[];
  campaigns: CampaignManifest[];
  dossiers: CharacterDossierManifest[];
  characters: WorldCharacterManifest[];
  sourcePath: string;
}

async function walkMarkdown(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch((error: unknown) => {
    if (isMissingPath(error)) return [];
    throw error;
  });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) return walkMarkdown(entryPath);
      return entry.isFile() && entry.name.endsWith('.md') ? [entryPath] : [];
    }),
  );
  return files.flat().sort();
}

export async function loadWorldPackage(worldPath: string): Promise<LoadedWorldPackage> {
  const manifestText = await readFile(path.join(worldPath, 'manifest.yaml'), 'utf8');
  const manifest = WorldManifestSchema.parse(YAML.parse(manifestText) as unknown);
  const campaignText = await readFile(path.join(worldPath, 'campaign.yaml'), 'utf8').catch(
    (error: unknown) => {
      if (isMissingPath(error)) return null;
      throw error;
    },
  );
  const campaigns = campaignText
    ? [CampaignManifestSchema.parse(YAML.parse(campaignText) as unknown)]
    : [];
  const dossierText = await readFile(path.join(worldPath, 'dossiers.yaml'), 'utf8').catch(
    (error: unknown) => {
      if (isMissingPath(error)) return null;
      throw error;
    },
  );
  const dossiers = dossierText
    ? CharacterDossierCollectionSchema.parse(YAML.parse(dossierText) as unknown).dossiers
    : [];
  const characterText = await readFile(path.join(worldPath, 'characters.yaml'), 'utf8').catch(
    (error: unknown) => {
      if (isMissingPath(error)) return null;
      throw error;
    },
  );
  const characters = characterText
    ? WorldCharacterCatalogSchema.parse(YAML.parse(characterText) as unknown).characters
    : [];
  const loreFiles = await walkMarkdown(path.join(worldPath, 'lore'));
  const entries = await Promise.all(
    loreFiles.map(async (sourcePath) => {
      const parsed = matter(await readFile(sourcePath, 'utf8'));
      return {
        metadata: LoreEntryMetadataSchema.parse(parsed.data),
        content: parsed.content.trim(),
        sourcePath,
      };
    }),
  );

  const ids = new Set<string>();
  for (const entry of entries) {
    if (ids.has(entry.metadata.id)) {
      throw new Error(`世界包中存在重复 Lore ID：${entry.metadata.id}`);
    }
    ids.add(entry.metadata.id);
  }

  for (const campaign of campaigns) {
    if (campaign.worldId !== manifest.id)
      throw new Error(`战役 ${campaign.id} 引用的世界 ID 与 manifest 不一致。`);
    const sceneIds = new Set(campaign.scenes.map((scene) => scene.id));
    if (!sceneIds.has(campaign.entrySceneId))
      throw new Error(`战役 ${campaign.id} 的入口场景不存在。`);
    const entityIds = new Set([
      campaign.protagonist.id,
      ...campaign.entities.map((entity) => entity.id),
    ]);
    const locationIds = new Set(campaign.locations.map((location) => location.id));
    const areaIds = new Set(campaign.areas.map((area) => area.id));
    const storyNodeIds = new Set(campaign.storyNodes.map((node) => node.id));
    if (!storyNodeIds.has(campaign.entrySceneId))
      throw new Error(`战役 ${campaign.id} 的入口剧情节点不存在。`);
    for (const location of campaign.locations) {
      if (location.scale !== 'region' && location.scale !== 'city' && !areaIds.has(location.areaId))
        throw new Error(`地点 ${location.id} 引用了不存在的 Area ${location.areaId}。`);
      if (location.isGate && !areaIds.has(location.areaId))
        throw new Error(`门户 ${location.id} 必须属于已定义的 Area。`);
      for (const connection of location.connections)
        if (!locationIds.has(connection.toLocationId))
          throw new Error(
            `地点 ${location.id} 引用了不存在的可达地点 ${connection.toLocationId}。`,
          );
        else {
          const target = campaign.locations.find(
            (candidate) => candidate.id === connection.toLocationId,
          )!;
          if (location.areaId !== target.areaId && (!location.isGate || !target.isGate))
            throw new Error(`跨 Area 路线 ${location.id} → ${target.id} 必须连接两个 Gate。`);
        }
      for (const participantId of location.defaultParticipantIds)
        if (!entityIds.has(participantId))
          throw new Error(`地点 ${location.id} 引用了不存在的人物 ${participantId}。`);
      for (const loreId of location.requiredLoreIds)
        if (!ids.has(loreId))
          throw new Error(`地点 ${location.id} 引用了不存在的 Lore ${loreId}。`);
    }
    for (const node of campaign.storyNodes) {
      for (const locationId of node.locationIds)
        if (!locationIds.has(locationId))
          throw new Error(`剧情节点 ${node.id} 引用了不存在的地点 ${locationId}。`);
      for (const participantId of node.participantIds)
        if (!entityIds.has(participantId))
          throw new Error(`剧情节点 ${node.id} 引用了不存在的人物 ${participantId}。`);
      for (const condition of node.prerequisites)
        if (condition.type === 'node_completed' && !storyNodeIds.has(condition.nodeId))
          throw new Error(`剧情节点 ${node.id} 引用了不存在的前置节点 ${condition.nodeId}。`);
      for (const loreId of node.requiredLoreIds)
        if (!ids.has(loreId))
          throw new Error(`剧情节点 ${node.id} 引用了不存在的 Lore ${loreId}。`);
    }
    for (const scene of campaign.scenes) {
      if (scene.nextSceneId && !sceneIds.has(scene.nextSceneId))
        throw new Error(`场景 ${scene.id} 的下一场景 ${scene.nextSceneId} 不存在。`);
      for (const participantId of scene.participantIds) {
        if (!entityIds.has(participantId))
          throw new Error(`场景 ${scene.id} 引用了不存在的人物 ${participantId}。`);
      }
      for (const contactId of scene.initiativeContactIds) {
        if (!entityIds.has(contactId))
          throw new Error(`场景 ${scene.id} 引用了不存在的主动电报联系人 ${contactId}。`);
      }
      for (const loreId of scene.requiredLoreIds) {
        if (!ids.has(loreId)) throw new Error(`场景 ${scene.id} 引用了不存在的 Lore ${loreId}。`);
      }
    }
  }

  const dossierIds = new Set<string>();
  for (const dossier of dossiers) {
    if (dossierIds.has(dossier.characterId))
      throw new Error(`世界包中存在重复角色档案：${dossier.characterId}`);
    dossierIds.add(dossier.characterId);
    if (!ids.has(dossier.sourceLoreId))
      throw new Error(
        `角色档案 ${dossier.characterId} 引用了不存在的 Lore ${dossier.sourceLoreId}。`,
      );
    const source = entries.find((entry) => entry.metadata.id === dossier.sourceLoreId)!;
    for (const section of dossier.sections)
      for (const heading of section.sourceHeadings)
        if (!source.content.includes(`## ${heading}`) && !source.content.includes(`### ${heading}`))
          throw new Error(`角色档案 ${dossier.characterId} 的来源章节不存在：${heading}`);
    if (dossier.telex.available && (!dossier.telex.number || !dossier.telex.stationName))
      throw new Error(`角色档案 ${dossier.characterId} 缺少电报号码或站点。`);
  }

  const characterIds = new Set<string>();
  const protagonistIds = new Set(campaigns.map((campaign) => campaign.protagonist.id));
  const performanceSignatures = new Map<string, string>();
  for (const character of characters) {
    if (characterIds.has(character.characterId))
      throw new Error(`世界包中存在重复人物目录 ID：${character.characterId}`);
    characterIds.add(character.characterId);
    if (character.dossierCharacterId && !dossierIds.has(character.dossierCharacterId))
      throw new Error(`人物 ${character.characterId} 引用了不存在的完整档案。`);
    for (const loreId of character.sourceLoreIds)
      if (!ids.has(loreId))
        throw new Error(`人物 ${character.characterId} 引用了不存在的 Lore ${loreId}。`);
    if (!protagonistIds.has(character.characterId)) {
      const performance = character.performance;
      if (
        !performance.speechRegister ||
        !performance.sentenceRhythm ||
        performance.behaviorAnchors.length === 0 ||
        performance.motivationAnchors.length === 0 ||
        performance.forbiddenPatterns.length === 0
      )
        throw new Error(`NPC ${character.characterId} 缺少完整语言指纹。`);
      const repeated = [
        ...performance.vocabularyMarkers,
        ...performance.verbalTics,
        ...performance.behaviorAnchors,
        ...performance.motivationAnchors,
        ...performance.forbiddenPatterns,
        ...performance.exampleLines,
      ].find((value, index, all) => all.indexOf(value) !== index);
      if (repeated)
        throw new Error(`NPC ${character.characterId} 的语言指纹存在重复项：${repeated}`);
      const fingerprint = JSON.stringify(performance);
      const existing = performanceSignatures.get(fingerprint);
      if (existing)
        throw new Error(`NPC ${character.characterId} 与 ${existing} 使用了相同语言指纹。`);
      performanceSignatures.set(fingerprint, character.characterId);
      if (/互联网|手机|人工智能|社交媒体|电子邮件/iu.test(fingerprint))
        throw new Error(`NPC ${character.characterId} 的语言指纹包含明显现代词汇。`);
    }
  }

  for (const campaign of campaigns) {
    for (const entity of [campaign.protagonist, ...campaign.entities])
      if (entity.type === 'character' && characters.length > 0 && !characterIds.has(entity.id))
        throw new Error(`战役人物 ${entity.id} 未登记在世界人物目录。`);
  }

  return { manifest, entries, campaigns, dossiers, characters, sourcePath: worldPath };
}

export async function validateWorldDirectory(rootPath: string): Promise<LoadedWorldPackage[]> {
  const children = await readdir(rootPath, { withFileTypes: true }).catch((error: unknown) => {
    if (isMissingPath(error)) return [];
    throw error;
  });
  const worlds = children.filter((entry) => entry.isDirectory() && !entry.name.startsWith('_'));
  return Promise.all(worlds.map((entry) => loadWorldPackage(path.join(rootPath, entry.name))));
}

function isMissingPath(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
