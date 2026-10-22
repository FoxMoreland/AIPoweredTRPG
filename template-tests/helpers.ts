import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildApp } from '../apps/server/src/app.js';
import { loadServerConfig } from '../apps/server/src/config.js';
import {
  AiProviderError,
  type AiProvider,
  type AiRequest,
  type AiStructuredResult,
} from '../packages/ai/src/index.js';

export const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const demoPath = path.join(repositoryRoot, 'content/worlds/template-demo');
export const profileId = '00000000-0000-4000-8000-000000000001';

export async function createTestApp() {
  const root = await mkdtemp(path.join(tmpdir(), 'trpg-phase0-'));
  try {
    const config = loadServerConfig({
      NODE_ENV: 'test',
      WORLD_PATH: demoPath,
      DATABASE_PATH: path.join(root, 'game.sqlite'),
      AUTHOR_ACCESS_FILE: path.join(root, 'author.json'),
      MODEL_PROFILES_FILE: path.join(root, 'profiles.enc.json'),
      MODEL_PROFILES_KEY_FILE: path.join(root, 'profiles.key'),
      STORY_ARCHIVE_ROOT: path.join(root, 'stories'),
      NPC_ARCHIVE_ROOT: path.join(root, 'npcs'),
      LOCATION_ARCHIVE_ROOT: path.join(root, 'locations'),
    });
    const built = await buildApp({ config });
    return {
      ...built,
      root,
      config,
      async dispose() {
        await built.app.close();
        await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      },
    };
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}

/** Deterministic candidates still pass the real schemas, rules and commit pipeline. */
export class DemoProvider implements AiProvider {
  readonly id = 'phase0-offline';
  readonly capabilities = {
    textGeneration: true,
    structuredGeneration: true,
    streaming: false,
    toolCalls: false,
  };
  failNarrative = false;
  calls = 0;

  async generateText() {
    this.calls++;
    if (this.failNarrative) throw new AiProviderError('service_unavailable', '离线故障演练');
    return {
      text:
        '旅行者在核心大厅安静地观察四周。引导员在旁等候。' +
        '窗外的光落在桌边，记录册整齐地摆放着，旅行者仔细辨认眼前的陈设，暂时没有采取其他行动。'.repeat(
          12,
        ),
      model: this.id,
      finishReason: 'stop',
    };
  }

  async generateStructured<T>(
    request: AiRequest,
    schema: { parse(input: unknown): T },
  ): Promise<T> {
    return (await this.generateStructuredResult(request, schema)).value;
  }

  async generateStructuredResult<T>(
    request: AiRequest,
    schema: { parse(input: unknown): T },
  ): Promise<AiStructuredResult<T>> {
    this.calls++;
    const system = request.messages[0]?.content ?? '';
    let candidate: unknown;
    if (system.includes('玩家输入意图解析器')) {
      candidate = { intent: 'observe', targetEntityIds: [], confidence: 1, ambiguity: null };
    } else if (system.includes('NPC人格表演规划模型')) {
      const prompt = request.messages.map((message) => message.content).join('\n');
      const ids = [...new Set([...prompt.matchAll(/\[npc-canon:([^\]]+)\]/gu)].map((m) => m[1]!))];
      candidate = {
        cues: ids.map((characterId) => ({
          characterId,
          immediateGoal: '等待旅行者提问',
          emotionalStance: '平静',
          relationshipStance: '尊重边界',
          behaviorInstructions: ['耐心等候'],
          speechInstructions: ['简短明确'],
          distinctiveContrast: '引导而不代替玩家决定',
          avoid: ['泄露秘密'],
          relationshipIds: [],
          evidenceEntryIds: [`npc-canon:${characterId}`],
        })),
      };
    } else if (system.includes('连续性检查器') || system.includes('一致性检查器')) {
      candidate = { findings: [], storyCoverage: [], knowledgeEvents: [] };
    } else if (system.includes('提取值得长期保留')) {
      candidate = { memories: [], todoCandidates: [] };
    } else if (system.includes('剧情导演')) {
      candidate = { focus: '观察大厅', tone: '平静', avoid: [] };
    } else {
      throw new Error(`Unexpected offline model responsibility: ${system.slice(0, 100)}`);
    }
    return {
      value: schema.parse(candidate),
      model: this.id,
      finishReason: 'stop',
      returnedFields: Object.keys(candidate as object),
    };
  }
}
