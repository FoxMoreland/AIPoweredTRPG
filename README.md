# AI 驱动文游技术模板

这是一个与具体世界观无关的、本地优先的 AI 驱动文字冒险技术骨架。它负责保存事实、地图、人物、关系、记忆、任务、通信、回合和存档；世界包负责提供名称、设定、角色和剧情内容。把 `Template` 单独复制到新目录后，Codex 可以只修改 `content/worlds` 来生成新的文游。

## 快速开始

环境要求：Node.js `22.12.x` 至 `24.x`，pnpm `10+`。

```powershell
pnpm install
pnpm check
pnpm content:validate
Start_Game.bat
```

启动器只监听本机回环地址，默认打开 `http://127.0.0.1:5173`。数据写入 `apps/server/.data`，模型密钥和数据库不会进入 Git。也可以复制 `.env.example` 为 `.env`，通过 `WORLD_PATH` 指定单个世界包，通过 `WORLD_ROOT` 指定世界目录，并设置模型端点、端口和数据路径。

## 创建新世界

1. 复制 `content/templates/world` 到 `content/worlds/<world-id>`。
2. 填写 `manifest.yaml`、`campaign.yaml`、Lore、`characters.yaml` 和 `dossiers.yaml`。
3. 在战役中定义 Area、地点、Gate、主角、NPC、剧情任务和场景。
4. 运行 `pnpm content:validate`。
5. 启动服务并创建存档；核心代码无需修改。

Area 只能由世界包定义。地点必须属于一个 Area；动态地点继承父地点 Area，模型不能创建 Area 或 Gate。已知同区地点可在一个行动内直达，跨区只能 Gate 到 Gate，目标权限由程序规则判定。

仓库附带的 `content/worlds/template-demo` 是可运行的中性示例，包含一个 Area、一个 Gate、同区地点、NPC、关系、通信终端和主线任务。替换它不会改变运行时架构。

## 保留的技术能力

- 15 项模型职责：`todo_recall`、`intent`、`retrieval`、`soft_rules`、`director`、`npc`、`location`、`npc_voice`、`narrative`、`continuity`、`story_coverage`、`memory_extraction`、`todo_resolution`、`memory_compression`，以及独立通信服务。
- 主模型/备用模型、结构化输出修复、调用诊断、职责级 checkpoint、断点恢复、取消和服务重启恢复。
- 叙事首稿、可选扩写、硬性校验共享十分钟预算；最后三分钟可一次性延长十分钟。
- Area/Gate 地图、探索权限、AI 生成地点和地点档案归档。
- NPC 档案、声纹、知识边界、关系网络、亲密度/信任/紧张/影响力/责任和动态角色生成。
- 分层记忆、主线任务与日常待办分离、历史剧情、撤销、分支、导入导出和 Markdown 归档。
- 桌面端冒险阅读、地图、记忆、角色档案、通信、模型设置和诊断界面。

通信在数据库和内部 API 中仍使用稳定的 `telex` 兼容键；玩家界面和模型提示通过世界配置显示为“通信”、电报、信件或其他世界内形式。模型只能提出候选，程序负责权限、地图、任务、关系和状态提交。

## 常用命令

`pnpm dev` 启动服务和 Web；`pnpm check` 运行格式、类型、测试和构建；`pnpm test:e2e` 运行浏览器流程；`pnpm content:validate` 校验世界包；`pnpm security:check` 审计生产依赖。

## 数据与提交边界

可以修改 `content/worlds`、`content/templates/world`、前端和服务端源码、测试和文档。不要提交 `.data`、SQLite 文件、模型配置密文、密钥、日志、归档、`node_modules`、`dist`、覆盖率或 Playwright 报告。修改数据库必须生成迁移；修改世界内容必须提升世界版本。

新项目开始工作前请先阅读 [`AGENTS.md`](AGENTS.md) 和 [`docs/codex-handoff.md`](docs/codex-handoff.md)。
