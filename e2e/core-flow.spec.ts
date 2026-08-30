import { expect, test, type APIRequestContext } from '@playwright/test';

const roles = [
  'intent',
  'retrieval',
  'soft_rules',
  'director',
  'narrative',
  'continuity',
  'memory_extraction',
  'memory_compression',
  'correspondence',
  'npc',
  'npc_voice',
  'location',
] as const;

test('新建存档、提交回合、切页保留草稿、撤销与归档重建', async ({ page, request }) => {
  const profileId = await createProfile(request);
  await consentProfile(request, profileId);
  await page.goto('/');
  await expect(page.getByText('核心服务正常')).toBeVisible();

  await page.getByRole('button', { name: '模型设置' }).click();
  await expect(page.getByLabel('方案名称')).toHaveValue('浏览器验收模型');
  await page.getByRole('button', { name: '冒险存档' }).click();
  await page.getByRole('button', { name: /新建存档/ }).click();
  await page.getByLabel('存档名称').fill('浏览器验收存档');
  await page.getByRole('button', { name: '开始序章' }).click();
  await expect(page.getByText('存档 · 浏览器验收存档', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: '角色档案' }).click();
  const attitudeCard = page.locator('.attitude-card');
  await expect(attitudeCard).toBeVisible();
  await expect(attitudeCard).toHaveCSS('background-color', 'rgb(27, 30, 25)');
  await expect(attitudeCard).toHaveCSS('color', 'rgb(232, 228, 216)');
  await page.getByRole('button', { name: '冒险存档' }).click();

  await page.getByRole('button', { name: '剧情模式' }).click();
  await expect(page.getByText(/预计正文 950～1300 字/)).toBeVisible();
  const composer = page.getByRole('textbox', { name: '希望本轮叙述什么剧情？' });
  await composer.fill('夏薇尔下车后观察前庭与门廊，围观学生低声议论核验过程。');
  await page.getByRole('button', { name: '推进剧情' }).click();
  await expect(page.getByText(/薄雾笼罩着晨星庄园前庭/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: '展开输入栏' })).toBeVisible();
  await expect(composer).toBeHidden();
  await page.getByRole('button', { name: '展开输入栏' }).click();
  await expect(composer).toBeVisible();

  await page.getByRole('button', { name: '行动模式' }).click();
  const actionComposer = page.getByRole('textbox', { name: '夏薇尔准备怎么做？' });
  await actionComposer.fill('我向门房询问一句，登记处该往哪边走？');
  await page.getByRole('button', { name: '执行行动' }).click();
  await expect(page.getByText('我向门房询问一句，登记处该往哪边走？')).toBeVisible({
    timeout: 60_000,
  });

  await expect(page.getByRole('button', { name: '展开输入栏' })).toBeVisible();
  await page.getByRole('button', { name: '展开输入栏' }).click();
  await actionComposer.fill('我前往庄园正门，再前往圣维尔学院正门。');
  await page.getByRole('button', { name: '执行行动' }).click();
  await expect(page.getByText('我前往庄园正门，再前往圣维尔学院正门。')).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole('button', { name: '展开输入栏' }).click();
  await actionComposer.fill('我从学院正门进入圣维尔校园。');
  await page.getByRole('button', { name: '执行行动' }).click();
  await expect(page.getByText('我从学院正门进入圣维尔校园。')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: '展开输入栏' }).click();
  await page.getByRole('button', { name: '剧情模式' }).click();
  await composer.fill('这份草稿应当在切页后保留。');
  await page.getByRole('button', { name: '地图' }).click();
  await expect(page.getByRole('heading', { name: /地图/ })).toBeVisible();
  await page.getByRole('button', { name: '冒险存档' }).click();
  await expect(composer).toHaveValue('这份草稿应当在切页后保留。');

  // 剧情提及目录外新地点（模型漏报 mentions）：应物化食堂并纳入可达路径，而不是阻断回合。
  await composer.fill('下课铃响起，夏薇尔与埃米莉一同前往学校食堂。');
  await page.getByRole('button', { name: '推进剧情' }).click();
  await expect(page.getByRole('button', { name: '撤销本回合' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/未通过连续性检验的剧情草稿/)).toHaveCount(0);
  await page.getByRole('button', { name: '地图' }).click();
  await expect(page.getByText('圣维尔女子公学食堂')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: '冒险存档' }).click();
  await expect(page.getByRole('region', { name: '冒险游玩面板' })).toBeVisible();

  const undo = page.getByRole('button', { name: /撤销/ });
  if (await undo.isEnabled()) {
    page.once('dialog', (dialog) => dialog.accept());
    await undo.click();
    await expect(page.getByRole('region', { name: '冒险游玩面板' })).toBeVisible();
  }
  await page.getByRole('button', { name: '工程概览', exact: true }).click();
  await page.getByRole('button', { name: /重新构建归档/ }).click();
  await expect(page.getByText(/归档已重新构建/)).toBeVisible();
});

async function createProfile(request: APIRequestContext): Promise<string> {
  const modelPort = Number(process.env.AIPOWERED_TRPG_E2E_MODEL_PORT ?? 4010);
  const config = {
    provider: 'openai-compatible',
    baseUrl: `http://127.0.0.1:${modelPort}/v1`,
    apiKey: 'e2e-secret',
    model: 'e2e-model',
    timeoutMs: 10_000,
    temperature: 0,
    maxOutputTokens: 4096,
    contextWindow: 128_000,
    structuredOutput: true,
  };
  const response = await request.post('/api/v1/model-profiles', {
    data: {
      name: '浏览器验收模型',
      description: '本地模拟端点',
      activate: true,
      roles: Object.fromEntries(roles.map((role) => [role, config])),
    },
  });
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { profile: { id: string } }).profile.id;
}

async function consentProfile(request: APIRequestContext, profileId: string): Promise<void> {
  const status = await request.get(`/api/v1/model-profiles/${profileId}/consent`);
  const body = (await status.json()) as { endpointFingerprint: string };
  const consent = await request.post(`/api/v1/model-profiles/${profileId}/consent`, {
    data: { endpointFingerprint: body.endpointFingerprint, accepted: true },
  });
  expect(consent.ok()).toBeTruthy();
}
