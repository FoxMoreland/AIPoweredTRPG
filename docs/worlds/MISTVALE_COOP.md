# 岚灯镇：雾谷来信——世界与规则合同

版本：`mistvale-coop@0.1.0`；内容修订日期：2026-10-23。

| 交付项                                      | 状态                        |
| ------------------------------------------- | --------------------------- |
| 世界内容、公开地图、NPC、道具与委托介绍     | 已完成，可由当前加载器读取  |
| 规则规格、任务作用域、奖励与失败恢复        | 已完成设计，尚未接入执行器  |
| 独立多人角色、2d6、道具效果、商店与任务奖励 | 未实现，依赖 Phase 1–2      |
| AstrBot 插件与真人 QQ 群验收                | 未实现/未验收，依赖 Phase 3 |

本文件是开发和创作资料，不是运行时配置。末尾合同 JSON 只供内容验收和后续实现参考；当前引擎不加载此文件，不执行其中的效果或奖励。作者秘密集中在第 9 节，禁止把整份文件上传公开知识库或加入叙事上下文。

## 1. 世界定位、发布与兼容

岚灯镇位于商路、雾松林地与旧信标遗址交界。镇民使用铜灯、书信、商队和残存的古代信标维持往来。雾气异常与信标断讯使运货和消息变得困难，公会公开征集观察、材料和修复帮助。

玩家是平等的协作者，没有唯一救世主、固定性别或命定身份。可以只送一封信，也可以持续追查信标问题；晚加入者从现有公共进展开始，暂离不重置角色，不要求全群一起开启序章。

世界包位置为 `content/worlds/mistvale-coop`，战役 ID 为 `mistvale-coop-campaign`。原 `template-demo@0.1.0`、旧测试和固定归档保持不变；默认启动世界暂不切换。未来多人试玩验收通过后再更新推荐入口。

现有 campaign 必须有单个 `protagonist`，因此保留 `mv-preview-actor` 兼容观察位。它没有初始多人属性，不代表玩家角色模板；不能把多个 QQ 用户映射到它。当前 `plotTasks` 和 `initialQuests` 为空，七项委托通过非阻断 `storyNodes` 与公开 Lore 表达，等待有作用域的任务执行器。节点使用尚未由当前程序发出的完成 flag，不以交谈、关键词或空条件伪造已完成任务。

显式检查内容：

```powershell
Set-Location 'D:\AIPoweredTRPGinQQ\AIPoweredTRPG'
pnpm content:validate
```

可在独立测试数据目录中通过绝对 `WORLD_PATH` 选择此包做内容观察，但不能宣传为数值与多人玩法试玩。当前旧单人初始化仍可能写入旧世界钥匙、日期和剧情标记；应在 Phase 1 配置化后再开展正式建卡，不修改旧包来迁就此问题。

## 2. 内容清单与能力矩阵

| 内容      | 数量                       | 当前支持                                | 待实现                                 |
| --------- | -------------------------- | --------------------------------------- | -------------------------------------- |
| 区域/地点 | 3/12                       | 内容加载、已知地点、Gate 路线与物品条件 | 按真实角色独立位置/数量校验            |
| NPC       | 8，另有1个兼容观察位       | 正典、独立声纹、公开档案与知识边界描述  | 每玩家关系、知识授权与多人现场         |
| 道具      | 18                         | `item` Lore，类型/用途/价格均有稳定ID   | 物品定义、初始化、购买、消费与唯一性   |
| 委托      | 7                          | 非阻断机会与公开介绍                    | 个人/世界/批次作用域、证据、贡献和奖励 |
| 关键线索  | 3类、每类2条路线           | 场景与公开替代入口                      | 证据事件、分享授权与去重               |
| 背景      | 4                          | 完整设计规格                            | 独立建卡与初始属性/背包/货币           |
| 风险判定  | 8种模板                    | 三档结果与回退规则的规格                | 持久化骰点、效果执行、反复刷点限制     |
| 群聊体验  | 新人、返回、公告、分散贡献 | 叙事样例                                | `/rpg` 指令、QQ回传和私密路由          |

这些新增内容不修改通用领域 Schema、模型提示、数据库迁移或机器人部署配置。

## 3. 地图与安全入口

```text
岚灯镇：公会大厅 / 灯下旅店 / 铜叶工坊 / 河岸集市 / 北门岗亭[Gate]
                                                       ↕
雾松林地：巡林营地[Gate] / 旧伐木场 / 药草坡地 / 断桥前哨[Gate]
                                                       ↕
旧信标遗址：遗址门庭[Gate] / 中继大厅 / 蓄水回廊
```

两组跨区连接均双向：`mv-town-gate ↔ mv-forest-camp`、`mv-bridge-outpost ↔ mv-ruin-gate`。同一区域的一次行动通行与世界现有规则一致；连接描述不制造额外回合迷宫。

断桥前哨有已加固便桥，运输货车的困难不封锁个人通行。回廊是唯一存在客观物品门禁的地点：需要实际持有数量大于0的 `mv-item-lantern`。照明借用需未来合法物品发放事件，不能由NPC一句话临时绕过条件；无灯时大厅的公开摹本提供等价线索入口。

巡林营地、旅店、公会大厅、遗址门庭为设计上的安全恢复点；普通移动不掷骰。当前运行时只实现地图与条件表达，救护机制仍待接入。

当前旧单人路由的物品条件只匹配 `itemId` 是否出现在背包数组，不能视为已经完成数量和归属校验。内容测试用合法的数量1提灯验证条件路径；正式多人接入必须增加零数量、错误所有者和物品已提交后的拒绝测试，并补齐实际规则，不能靠世界观文字修复这个边界。

## 4. 角色、资源与道具合同

### 4.1 四种背景

| ID                        | 背景   | 体魄 vigor | 机敏 wits | 交涉 presence | 初始背景工具 |
| ------------------------- | ------ | ---------- | --------- | ------------- | ------------ |
| `mv-background-ranger`    | 巡林客 | 2          | 1         | 0             | 巡林罗盘     |
| `mv-background-tinker`    | 巧匠   | 0          | 2         | 1             | 修缮工具包   |
| `mv-background-herbalist` | 采药人 | 1          | 2         | 0             | 采药盒       |
| `mv-background-courier`   | 信使   | 0          | 1         | 2             | 信使邮袋     |

初始体力及上限均为6，初始铜币6。每角色一次性独立领取徽记1、提灯1、路粮2、绷带1和对应背景工具1。建卡发放与新人委托奖励是不同事件，分别幂等，不能退出重进刷取。

背景不限制任务资格；任何角色都能通过替代方法参与修复与调查。性别、年龄、称呼、性格与个人目标由玩家选择，不预置全群共享的主角人际关系。首版不实现等级、经验树、负重、随机装备词条或职业排他技能。

### 4.2 18种道具

| 稳定ID                  | 名称         | 目录价/铜币 | 规则用途与归属                                 |
| ----------------------- | ------------ | ----------- | ---------------------------------------------- |
| `mv-item-guild-badge`   | 公会徽记     | 不出售      | 绑定角色；提供身份，不能借出身份或重复领取奖励 |
| `mv-item-rope`          | 绳索         | 3           | 拖曳、固定等合适模板工具加值+1                 |
| `mv-item-lantern`       | 提灯         | 3           | 满足回廊照明；同一模板最多一次工具加值         |
| `mv-item-notebook`      | 记录本       | 1           | 模糊资料核验工具，不自动揭露秘密               |
| `mv-item-ration`        | 路粮         | 1           | 安全点消耗1份恢复2体力，上限6                  |
| `mv-item-bandage`       | 绷带         | 2           | 消耗1份移除轻伤，不同时回血                    |
| `mv-item-tonic`         | 恢复药剂     | 4           | 消耗1份恢复2体力，上限6                        |
| `mv-item-calm-herb`     | 安神草       | 2           | 消耗1份移除惊惧，不控制他人意愿                |
| `mv-item-compass`       | 巡林罗盘     | 4           | 对应定位声源等野外模板+1                       |
| `mv-item-repair-kit`    | 修缮工具包   | 4           | 对应校准模板+1，不代替材料                     |
| `mv-item-herb-case`     | 采药盒       | 4           | 对应辨采模板+1，不增加额外采集额度             |
| `mv-item-mailbag`       | 信使邮袋     | 4           | 对应争议交接模板+1，不授权拆信                 |
| `mv-item-timber`        | 木料         | 无自由市价  | 限批次登记来源；提交按数量扣除                 |
| `mv-item-copper-wire`   | 铜线         | 无自由市价  | 普通维护材料，不能一份重复贡献                 |
| `mv-item-beacon-shard`  | 信标晶片     | 不出售      | 每世界唯一；保管者与在位/安装状态单独追踪      |
| `mv-item-station-key`   | 旧站钥匙     | 不出售      | 每世界唯一，仅用于检修柜，不锁核心线索         |
| `mv-item-wet-ledger`    | 潮湿账页     | 不出售      | 原件单独归属，读到的信息可授权分享             |
| `mv-item-signal-record` | 残缺信标记录 | 不出售      | 需要核验的证据，不能把缺失内容当作事实         |

公开用途以对应 Lore 为准。基础补给采用固定价，不做回购、玩家交易、拍卖、制作或市场波动。买入、消费、贡献与奖励均要求非负整数数量和原子事务；余额不足、数量不足、同事件重复请求或无实际恢复效果时不扣款/扣物。物品持有条件必须校验 owner 与 `quantity > 0`，不能仅按名称匹配。

同意给另一角色救护后，扣除的是施用者背包物品，效果只作用于授权的目标；首版若尚无跨角色消费事务，则仅开放自用，不能用模型描述替代授权。公共项目库存与个人背包分开，提交成功后不再由个人继续使用。

世界唯一物品状态至少覆盖“在位、被某角色保管、已提交/安装”，各状态互斥。没有某位离线玩家持有的钥匙仍可查公开摹本，晶片允许原位修复；不能因一个人离线就冻结全群，也不能复制其物品绕过问题。

### 4.3 零体力与失败恢复

体力降至0进入“需要救护”。允许查询、求助和安全退回最近已知恢复点，不要求另掷骰、不扣金币、不销毁任务进度；可由场景救护事件恢复到1点并解除需要救护，事件必须幂等。恢复到1点不是满状态复活，轻伤/惊惧仍按规则处理。

轻伤与惊惧均为不叠层状态，仅在与行动相关时产生合计最多-1修正。离线不推进个人危险、不扣体力；公共事件不会自动替离线角色做不可逆决定。不加入永久死亡或现实时间付费救援。

## 5. 2d6与风险模板

判定仅用于不确定且有意义代价的行动。读公告、查看状态、沿已知路线移动、普通送信交接、清晰摹本阅读与无冲突交流不掷骰。资源不足、没有授权或缺照明先明确拒绝，不能掷骰争取绕过硬条件。

总修正 = clamp(属性 + 适用工具 + 困难条件 + 相关状态, -2, 3)。工具最多+1；预定义困难-1；相关轻伤/惊惧合计最多-1。只掷两颗普通六面骰，10+成功，7–9代价成功，6及以下失败推进。Phase 4协助最多+1且不与工具叠加，当前不开放。

模型只选择合法模板与描述玩家方法；属性、工具、三档结果和代价不能临时发明。冒险代价每次最多1体力或一个不叠层状态，非危险的核验/协商用额外步骤，不凭空伤害。

八个模板的完整三档结果、地点、工具与替代入口见附录合同：

| ID                         | 判定         | 属性 | 适用工具   | 关键限制                       |
| -------------------------- | ------------ | ---- | ---------- | ------------------------------ |
| `mv-check-trace-sound`     | 定位林间异响 | 机敏 | 巡林罗盘   | 失败可转公开巡路记录           |
| `mv-check-haul-cart`       | 稳妥拖出货车 | 体魄 | 绳索       | 卸载/分运/绕行均可替代         |
| `mv-check-gather-herbs`    | 风险辨采     | 机敏 | 采药盒     | 批次限额；不因失败误食致死     |
| `mv-check-compare-ledger`  | 核验模糊账页 | 机敏 | 记录本     | 清晰公开摹本无需骰             |
| `mv-check-read-watermarks` | 检视水位刻线 | 机敏 | 提灯       | 无照明不启动；可用大厅资料     |
| `mv-check-calibrate`       | 信标负载校准 | 机敏 | 修缮工具包 | 先核验材料；低骰不毁唯一物品   |
| `mv-check-arrange-handoff` | 争议交接协商 | 交涉 | 信使邮袋   | 没有授权先拒绝，普通送达不检定 |
| `mv-check-clear-path`      | 清理临时通道 | 体魄 | 绳索       | 货运贡献不等于普通移动门禁     |

### 持久化与反复刷点

先验证身份、资源与模板合法，再生成并保存骰点和候选结果。叙事失败、网络重发或同一行动重试必须复用原骰；正式消耗与奖励仍在提交事务中一次生效。新消息ID不是换骰理由。

同角色、同目标/模板、同方法和相同客观尝试版本的结果复用；文字改写、别人不相关的世界事件、此次扣掉的体力不算新的方法。工具、卸载方案、实际证据、设备状态等有实质改变时，由程序推进尝试版本后允许新判定。不可执行的前置拒绝不消耗骰机会。

低骰不自动给“取得线索”事件；它开放的安全替代方法需要另行执行。部分成功取得线索时只提交一次对应证据，不同时生成重复原件。

## 6. 七项任务与公共进度

每项任务的完整入口、条件、证据、完成事件、奖励、替代方法、失败后续、可见性与幂等键在附录合同中给出。摘要如下：

| ID                  | 名称       | 作用域/重复           | 奖励                                  |
| ------------------- | ---------- | --------------------- | ------------------------------------- |
| `mv-quest-arrival`  | 初到岚灯镇 | 个人/一次             | 本人2铜币；不重复发起始礼包           |
| `mv-quest-beacon`   | 重亮信标   | 世界/一次             | 公共修复状态；有效贡献者各4铜币、一次 |
| `mv-quest-sound`    | 林间异响   | 个人/一次，证据可公开 | 本人2铜币                             |
| `mv-quest-cart`     | 断路的货车 | 世界/一次             | 有效贡献者各3铜币、一次               |
| `mv-quest-ledger`   | 潮湿的旧账 | 个人/一次，结论可公开 | 本人2铜币                             |
| `mv-quest-mail`     | 雾谷来信   | 个人/每明确批次一次   | 本人2铜币                             |
| `mv-quest-supplies` | 工坊补给   | 个人/每明确批次一次   | 本人2铜币                             |

世界项目的贡献由正式事件证明，不能仅口头报名领奖。完成前已提交至少一项有效贡献的角色进入该次奖励名单；完成后新加入者可看前情并参加其他任务，不追补已结束的唯一奖励。合法的离线贡献者可保留一次待领取资格，不能因不在线失去报酬。每份材料只能记入一个项目或批次。

个人调查任务可以引用公共原始记录，但需本人的核验/报告事件，不能只打开前情就领取奖励。公开事实由事件去重，个人知识由授权分别更新；一位玩家公开证据不会让所有人凭空持有原件。

### 重亮信标状态图

```text
开放调查 ──取得至少2类公共证据──→ 诊断完成 ─┐
                                          ├→ 可进入安全校准
开放筹料 ──木料2+铜线2+晶片在位/交付──→ 筹料完成 ┘
安全校准 ──10+──→ 可用并完成
         ├─7–9──→ 可用待复测 ──公开复测通过──→ 完成
         └─6以下→ 停止试验，保留已确认贡献，改变方法后再试
```

筹料和调查可以任意交错。复测为岑砚/缇亚公开规程中的确定性检查步骤，确认已按校准记录完成后提交复测事件，不开启无限掷骰链。晶片在原位时不要求先把它取走，也不要求另一位离线角色出示旧站钥匙。

### 三类关键线索与双入口

| 线索ID                 | 内容               | 渠道A            | 渠道B                      |
| ---------------------- | ------------------ | ---------------- | -------------------------- |
| `mv-clue-resonance`    | 声响节律记录       | 旧伐木场现场比较 | 巡林营地公开记录与安全复听 |
| `mv-clue-load-history` | 运输维护时序       | 货车上的账页原件 | 公会公开摹录与维护图对照   |
| `mv-clue-water-level`  | 水位与信号观察对应 | 持灯进入蓄水回廊 | 中继大厅公开摹本及外部观察 |

这些是“可调查并生成证据”的设计，不是开局已知真相。两条渠道不能都要求同一件唯一物品或先完成另一个分支；清晰资料、安全的记录核对可确定性完成，从根本上避免关键进度被低骰锁死。

### 批次与经济约束

仅管理员发布新的 `batchId` 时刷新可重复任务，不依赖现实午夜、在线人数或玩家刷消息。每批次提供登记物资/投递件的有限额度，同一角色同任务最多一次奖励。木料、铜线没有自由购买与回购渠道；玩家可做不耗金币的清点贡献取得一次合法材料额度，避免“没钱买材料所以无法赚钱”的死锁。

基础商店按目录价扣款，不回购。两项世界奖励各一次，个人调查奖励各一次；未发布新批次时，不会无限刷新送信或草药。铜币余额与物品数量使用非负整数。

## 7. 八位NPC、知识与关系

世界包为每位NPC提供五段公开档案、专属语言指纹、常驻地点、已知/未知范围和披露条件。关系必须按角色分别形成，不让一人的信任替全群解锁私人内容。

| NPC                   | 常驻     | 信息边界                                |
| --------------------- | -------- | --------------------------------------- |
| 林芷 `mv-npc-linzhi`  | 公会大厅 | 知道公开登记与公告；不掌握所有背包/私信 |
| 陶叔 `mv-npc-taoshu`  | 灯下旅店 | 区分传闻、亲见和客人隐私                |
| 缇亚 `mv-npc-tiya`    | 铜叶工坊 | 知道实测工具与公开图样；不隔空确认故障  |
| 阿芮 `mv-npc-arui`    | 河岸集市 | 知道药草与已告知伤势；不读心            |
| 顾巡 `mv-npc-guxun`   | 巡林营地 | 知道自己走过的路线；不全知追踪玩家      |
| 米洛 `mv-npc-milo`    | 河岸集市 | 可确认授权回执；不传播私信正文          |
| 岑砚 `mv-npc-cenyan`  | 中继大厅 | 对照公开资料与已分享观察；推断带来源    |
| 洛汀 `mv-npc-luoting` | 遗址门庭 | 知道公开规程与亲见出入；不垄断世界真相  |

三类公共组织为岚灯镇务会、行路人公会、林地守望队。它们提供公共职责与冲突视角，不强制玩家阵营，不自动共享成员私人记忆。NPC首版不自主实时移动、不无限生成支线，也不能同时在多处出现。

## 8. 群聊与GM表现

以下均为未来指令与正式事件完成后的展示样例，当前插件尚未实现。

### 新人加入

玩家：`/rpg 加入 艾琳`

GM：艾琳在公会留下了自己的称呼。公告上有三条可做的事：到营地核对异响、帮工坊清点材料，或替米洛送一封信。你不必追赶别人已经走过的路，可以先选一件感兴趣的事。

只在建卡事务成功后附上起始资源摘要；没有成功则明确返回待确认，不提前宣称礼包已收到。

### 离线返回

玩家：`/rpg 进度`

GM：你离开期间，公会新增了一份公开的声响记录；信标项目还缺一份铜线。你的角色仍在营地，背包与体力没有因离线变化。可以继续核验记录，或回镇上看看新的委托。

实际生成时使用本人最后状态和公开事件，不拿其他玩家的私密行动拼前情。

### 分散贡献

A在林地记录车辙，B在镇上交付铜线，C稍后到遗址核对摹本。每次分别提交并保留贡献，公共公告只列完成的项目步骤；不等待A、B、C同时发言。

### 已提交判定反馈

GM：🎲 机敏检定：骰点3、3，加属性2，共8。你核实了水位刻线与信号变化的对应，但湿滑路面让你耗去1点体力。记录已经记入你的调查，是否向公会公开由你决定。

骰点、修正、代价和“已经记录”均从程序正式结果生成；这个例子不是当前可执行检定。普通行动回复目标80–250汉字，重要剧情再放宽，不为一句观察展开全镇长篇叙事。

### 私密消息

收件人未授权公开时，群里最多显示“你有一项私人进展，请在受支持的私密渠道查看”。群内艾特、折叠或转发不是私聊；私聊路由未验收前，不发秘密正文。

## 9. 作者专用秘密——不进入运行时世界包

隔离标记：`MISTVALE_AUTHOR_ONLY_RESONANCE`。此标记与本节内容只用于作者资料和隔离测试，不是密钥或实际身份凭据。任何公开百科导出都必须明确排除此文件，而不是指望模型自行保密。

### 幕后真相

三年前的节流维修将中继装置的一条接地支路改接到蓄水结构。季节性水位变化与松动的支架共同造成共振，既扰动信标，也把声音传到伐木场。没有预设必须击杀的怪物或全能幕后反派。真相可通过三类独立证据和实测逐步建立；在正式揭示事件前，NPC与玩家不能引用这段作者说明作为证据。

| NPC  | 作者保留内容                                       | 未来披露条件                                         |
| ---- | -------------------------------------------------- | ---------------------------------------------------- |
| 林芷 | 私下保留了一封未署名维修请求，担心公开署名引发争执 | 先获相关人授权，或仅提取已核实且不识别个人的技术部分 |
| 陶叔 | 曾收留一位携带断裂晶托的未登记旅人，答应不透露行踪 | 当事人同意；调查仍可走公开维护图，不强迫打破承诺     |
| 缇亚 | 发现自己早前的临时接线可能加剧振动，但尚未确认     | 获取现场对照后由本人说明，程序区分承认与已证实责任   |
| 阿芮 | 曾为一位紧张的送货者提供药草，知道其担心的私人原因 | 当事人授权，救护信息不作为公共悬赏线索               |
| 顾巡 | 有一段巡路记录因为怕误导而尚未公开，缺少风向数据   | 补足独立观察后核验公开，原始犹豫不被改成故意欺骗     |
| 米洛 | 知道一封私人信的真正收件人，但不能替寄件人公开     | 寄收双方允许的范围；普通送信任务仍有其他公开投递件   |
| 岑砚 | 怀疑某张旧图的版本顺序颠倒，现阶段只是推断         | 与账页和实测对照后形成可追溯核实事件                 |
| 洛汀 | 私藏一份规程的早期注释，担心未经核实的改动害人     | 公共规程已经有安全替代入口；核验后再由本人公开注释   |

上述秘密都不能成为全世界唯一推进钥匙。Phase 1的可见性/归属、Phase 2的揭示与共享事件、Phase 3的投递过滤完成后，才考虑选择性导入运行时私有内容。不能直接复制本节到公开Lore或全部NPC提示。

## 10. 接入清单、验收与后续维护

### Phase 1

新增独立角色与背景模板、归属和知识作用域；从内容读取初始物品、铜币、日历和剧情标记；任务区分个人/世界/批次。移除新世界运行路径对旧世界钥匙、旧日期、固定主角的依赖，保留旧世界兼容行为。

### Phase 2

实现8个模板、持久化2d6、物品消费、固定价补给、材料贡献、唯一物品状态、任务证据与奖励幂等、零体力恢复及尝试版本。不能把本文件附录JSON不经Schema验证地当作生产配置；先定义公共类型与加载校验，再导出正式配置和迁移。

### Phase 3

接入加入、行动、状态、地图、背包与进度指令，增加公共项目通知与本人授权的线索分享；群聊短叙事与outbox投递。私密渠道未验收前不投递秘密，失败不能落回普通聊天模型伪造剧情。

### 本轮内容验收

- 新旧两个世界校验通过；旧示例与固定归档校验和不变。
- 3区域、12地点、8NPC、18道具、7委托、4背景、8风险模板与3类双入口线索具有稳定ID。
- 所有地图、场景、人物、档案、Lore关系、委托和合同引用可以定位；门禁不依赖主线flag。
- 实际地图规则验证双向Gate、跨区直跳拒绝、持灯回廊访问和无灯公共替代入口。
- 作者内容不在加载器返回的正文、元数据、campaign、人物或档案中；只将公共资料标为public。
- 任务机会保持非阻断，无“交谈即完成”或自动奖励；规格清楚标出尚未接入。

### 接入后必须新增的运行验收

两位角色分处林地和镇上不互相覆盖；争取同一晶片只产生一个归属；重复消息/重启不重掷、不重复消费领奖；A交材料后B可接着推进；低骰仍有安全退路；晚到者可参与剩余事项；摘要/公开百科/群聊不泄密；旧单人回归继续通过。

内容变更需提升版本，测试中的合同和公开介绍同步更新，不能为通过测试而重生成旧固定归档。已发布世界修订不原地改写；作者秘密新增也需记录设计版本和导入范围。

### 本轮验收记录（2026-10-23）

| 检查                    | 结果与边界                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `pnpm check`            | 通过：格式、lint、类型、40个测试及完整构建；含新增9项内容验收                                                      |
| `pnpm content:validate` | 通过：新旧2个世界、59个Lore条目、2个campaign；不代表多人执行器已完成                                               |
| 新包加载与SQLite导入    | 内容测试通过：可重复导入独立修订，不覆盖原世界                                                                     |
| 地图与秘密隔离          | 内容测试通过：双向Gate、拒绝跨区直跳、照明条件、无物品关键线索替代路线、作者资料不进入加载结果                     |
| `pnpm test:e2e`         | 通过：原中性世界的实际生产HTTP服务回归；本次没有开展新世界真人或真实模型试玩                                       |
| 原示例与固定归档        | 与本轮开始的HEAD相比无改动；固定文件SHA-256仍为 `c90c56f636ec3086a2469e1f5b733ad3423a65c196bdb412122b649e3ae4d258` |
| 生产依赖审计            | 仍有此前1项 `sprintf-js` 中危，0项高危/严重，完整审计非零；未在此内容任务中变更依赖或屏蔽公告                      |
| `pnpm data:diagnose`    | 通过：正式数据根未初始化，无备用根冲突；未启动或改写QQ机器人                                                       |

结论：内容与规则设计已完成；规则执行尚未接入；真人QQ群聊尚未验收。

## 附录A：内容合同（设计数据，运行时不读取）

此合同仅是本文规格的结构化索引，`phase`表示首次所需的数据能力，`executionPhase`表示正式效果依赖的阶段。`completionFlag`仅为当前剧情机会的预留标识，当前程序不会依据本文自动设置。

<!-- mistvale-contract:start -->

```json
{
  "schemaVersion": 1,
  "status": "design-only",
  "worldId": "mistvale-coop",
  "worldVersion": "0.1.0",
  "contentStatus": "ready",
  "rulesStatus": "not-integrated",
  "qqStatus": "not-tested",
  "previewActorId": "mv-preview-actor",
  "phaseDependencies": {
    "1": ["角色身份与归属", "初始物品/货币/日历配置化", "个人知识", "个人与世界任务作用域"],
    "2": ["持久化骰点", "道具消费与商店", "贡献流水与奖励去重", "世界唯一物品", "失败恢复"],
    "3": ["QQ指令", "短叙事与前情", "公开通知", "投递与隐私"]
  },
  "areas": [
    {
      "id": "mv-town",
      "name": "岚灯镇"
    },
    {
      "id": "mv-forest",
      "name": "雾松林地"
    },
    {
      "id": "mv-ruins",
      "name": "旧信标遗址"
    }
  ],
  "locations": [
    {
      "id": "mv-guild-hall",
      "name": "公会大厅",
      "areaId": "mv-town"
    },
    {
      "id": "mv-inn",
      "name": "灯下旅店",
      "areaId": "mv-town"
    },
    {
      "id": "mv-workshop",
      "name": "铜叶工坊",
      "areaId": "mv-town"
    },
    {
      "id": "mv-market",
      "name": "河岸集市",
      "areaId": "mv-town"
    },
    {
      "id": "mv-town-gate",
      "name": "北门岗亭",
      "areaId": "mv-town"
    },
    {
      "id": "mv-forest-camp",
      "name": "巡林营地",
      "areaId": "mv-forest"
    },
    {
      "id": "mv-logging-yard",
      "name": "旧伐木场",
      "areaId": "mv-forest"
    },
    {
      "id": "mv-herb-slope",
      "name": "药草坡地",
      "areaId": "mv-forest"
    },
    {
      "id": "mv-bridge-outpost",
      "name": "断桥前哨",
      "areaId": "mv-forest"
    },
    {
      "id": "mv-ruin-gate",
      "name": "遗址门庭",
      "areaId": "mv-ruins"
    },
    {
      "id": "mv-relay-hall",
      "name": "中继大厅",
      "areaId": "mv-ruins"
    },
    {
      "id": "mv-cistern",
      "name": "蓄水回廊",
      "areaId": "mv-ruins"
    }
  ],
  "npcIds": [
    "mv-npc-linzhi",
    "mv-npc-taoshu",
    "mv-npc-tiya",
    "mv-npc-arui",
    "mv-npc-guxun",
    "mv-npc-milo",
    "mv-npc-cenyan",
    "mv-npc-luoting"
  ],
  "factionIds": ["mv-faction-council", "mv-faction-guild", "mv-faction-wardens"],
  "character": {
    "attributes": ["vigor", "wits", "presence"],
    "attributeLabels": {
      "vigor": "体魄",
      "wits": "机敏",
      "presence": "交涉"
    },
    "stamina": 6,
    "copper": 6,
    "initialItems": [
      {
        "itemId": "mv-item-guild-badge",
        "quantity": 1
      },
      {
        "itemId": "mv-item-lantern",
        "quantity": 1
      },
      {
        "itemId": "mv-item-ration",
        "quantity": 2
      },
      {
        "itemId": "mv-item-bandage",
        "quantity": 1
      }
    ],
    "backgrounds": [
      {
        "id": "mv-background-ranger",
        "name": "巡林客",
        "attributes": {
          "vigor": 2,
          "wits": 1,
          "presence": 0
        },
        "toolId": "mv-item-compass"
      },
      {
        "id": "mv-background-tinker",
        "name": "巧匠",
        "attributes": {
          "vigor": 0,
          "wits": 2,
          "presence": 1
        },
        "toolId": "mv-item-repair-kit"
      },
      {
        "id": "mv-background-herbalist",
        "name": "采药人",
        "attributes": {
          "vigor": 1,
          "wits": 2,
          "presence": 0
        },
        "toolId": "mv-item-herb-case"
      },
      {
        "id": "mv-background-courier",
        "name": "信使",
        "attributes": {
          "vigor": 0,
          "wits": 1,
          "presence": 2
        },
        "toolId": "mv-item-mailbag"
      }
    ]
  },
  "dice": {
    "count": 2,
    "sides": 6,
    "successMin": 10,
    "partialMin": 7,
    "modifierMin": -2,
    "modifierMax": 3,
    "toolBonus": 1,
    "difficultyPenalty": -1,
    "conditionPenaltyMax": 1,
    "assistPhase": 4
  },
  "items": [
    {
      "id": "mv-item-guild-badge",
      "name": "公会徽记",
      "kind": "credential",
      "price": null,
      "ownership": "character-bound",
      "use": "nonconsumable",
      "description": "协作者身份凭据；绑定本人，不可出售、转借身份或重复领奖。",
      "checks": [],
      "phase": 2
    },
    {
      "id": "mv-item-rope",
      "name": "绳索",
      "kind": "tool",
      "price": 3,
      "ownership": "ordinary",
      "use": "nonconsumable",
      "description": "适用于拖曳、攀扶和固定；恰当使用至多提供一次工具加值。",
      "checks": ["mv-check-haul-cart"],
      "phase": 2
    },
    {
      "id": "mv-item-lantern",
      "name": "提灯",
      "kind": "tool",
      "price": 3,
      "ownership": "ordinary",
      "use": "nonconsumable",
      "description": "提供回廊通行所需照明；不消耗虚构燃料，不因持有多盏叠加加值。",
      "checks": ["mv-check-read-watermarks"],
      "phase": 2
    },
    {
      "id": "mv-item-notebook",
      "name": "记录本",
      "kind": "tool",
      "price": 1,
      "ownership": "ordinary",
      "use": "nonconsumable",
      "description": "整理已知线索与出处，不自动揭露隐藏答案，也不复制证据实体。",
      "checks": ["mv-check-compare-ledger"],
      "phase": 2
    },
    {
      "id": "mv-item-ration",
      "name": "路粮",
      "kind": "consumable",
      "price": 1,
      "ownership": "ordinary",
      "use": "consume-one",
      "description": "在安全据点休整时消耗一份恢复2体力，不能超过6。",
      "checks": [],
      "phase": 2
    },
    {
      "id": "mv-item-bandage",
      "name": "绷带",
      "kind": "consumable",
      "price": 2,
      "ownership": "ordinary",
      "use": "consume-one",
      "description": "经当事人同意使用一份移除一次轻伤；不同时恢复体力。",
      "checks": [],
      "phase": 2
    },
    {
      "id": "mv-item-tonic",
      "name": "恢复药剂",
      "kind": "consumable",
      "price": 4,
      "ownership": "ordinary",
      "use": "consume-one",
      "description": "消耗一份恢复2体力，上限6；没有效果时不扣除。",
      "checks": [],
      "phase": 2
    },
    {
      "id": "mv-item-calm-herb",
      "name": "安神草",
      "kind": "consumable",
      "price": 2,
      "ownership": "ordinary",
      "use": "consume-one",
      "description": "消耗一份移除一次惊惧；不改变角色选择或植入记忆。",
      "checks": [],
      "phase": 2
    },
    {
      "id": "mv-item-compass",
      "name": "巡林罗盘",
      "kind": "background-tool",
      "price": 4,
      "ownership": "ordinary",
      "use": "nonconsumable",
      "description": "适用于辨认风向、定位声源与核对路线，不代替必要现场观察。",
      "checks": ["mv-check-trace-sound"],
      "phase": 2
    },
    {
      "id": "mv-item-repair-kit",
      "name": "修缮工具包",
      "kind": "background-tool",
      "price": 4,
      "ownership": "ordinary",
      "use": "nonconsumable",
      "description": "适用于检查接头与校准，但不凭空生成替换材料。",
      "checks": ["mv-check-calibrate"],
      "phase": 2
    },
    {
      "id": "mv-item-herb-case",
      "name": "采药盒",
      "kind": "background-tool",
      "price": 4,
      "ownership": "ordinary",
      "use": "nonconsumable",
      "description": "适用于辨认、保存药材；不能使过量采集成为合理行动。",
      "checks": ["mv-check-gather-herbs"],
      "phase": 2
    },
    {
      "id": "mv-item-mailbag",
      "name": "信使邮袋",
      "kind": "background-tool",
      "price": 4,
      "ownership": "ordinary",
      "use": "nonconsumable",
      "description": "适用于安全整理投递件与沟通交接；不授予擅拆信件的权限。",
      "checks": ["mv-check-arrange-handoff"],
      "phase": 2
    },
    {
      "id": "mv-item-timber",
      "name": "木料",
      "kind": "material",
      "price": null,
      "ownership": "ordinary",
      "use": "submit-count",
      "description": "按委托批次登记领取；提交时按数量扣除，不提供倒卖获利循环。",
      "checks": [],
      "phase": 2
    },
    {
      "id": "mv-item-copper-wire",
      "name": "铜线",
      "kind": "material",
      "price": null,
      "ownership": "ordinary",
      "use": "submit-count",
      "description": "工坊公开维护材料；在正式接受材料时才转入公共项目库存。",
      "checks": [],
      "phase": 2
    },
    {
      "id": "mv-item-beacon-shard",
      "name": "信标晶片",
      "kind": "material",
      "price": null,
      "ownership": "world-unique",
      "use": "custody-or-installed",
      "description": "每世界一枚，不能由不同角色各生成一枚；已有装置中的晶片可在原位利用。",
      "checks": [],
      "phase": 2
    },
    {
      "id": "mv-item-station-key",
      "name": "旧站钥匙",
      "kind": "material",
      "price": null,
      "ownership": "world-unique",
      "use": "custody",
      "description": "每世界一把，只用于检修柜；并非遗址入口或唯一关键线索的门锁。",
      "checks": [],
      "phase": 2
    },
    {
      "id": "mv-item-wet-ledger",
      "name": "潮湿账页",
      "kind": "evidence",
      "price": null,
      "ownership": "evidence",
      "use": "retain",
      "description": "可分享已核验内容，原件归属独立追踪；公开摹本是另一条调查渠道。",
      "checks": [],
      "phase": 2
    },
    {
      "id": "mv-item-signal-record",
      "name": "残缺信标记录",
      "kind": "evidence",
      "price": null,
      "ownership": "evidence",
      "use": "retain",
      "description": "记录有缺页与污迹，需对照而非直接当作完整真相；朗读或抄录不复制原件。",
      "checks": [],
      "phase": 2
    }
  ],
  "clues": [
    {
      "id": "mv-clue-resonance",
      "title": "声响的可复查节律",
      "kind": "public-evidence",
      "routes": [
        {
          "id": "mv-route-sound-field",
          "locationId": "mv-logging-yard",
          "method": "compare-field-sound",
          "description": "对照声响、风向与车棚金属振动，留下有时刻的现场记录。"
        },
        {
          "id": "mv-route-sound-patrol",
          "locationId": "mv-forest-camp",
          "method": "compare-patrol-records",
          "description": "顾巡允许查阅公开巡路记录，再到营地外安全处复听。"
        }
      ]
    },
    {
      "id": "mv-clue-load-history",
      "title": "运输与维护时序证据",
      "kind": "public-evidence",
      "routes": [
        {
          "id": "mv-route-ledger-original",
          "locationId": "mv-logging-yard",
          "method": "read-ledger-original",
          "description": "保护货车账页后读出可辨认日期，与公开委托对照。"
        },
        {
          "id": "mv-route-ledger-copy",
          "locationId": "mv-guild-hall",
          "method": "read-public-ledger-copy",
          "description": "林芷提供可公开账页摹录，明确缺失部分，不能据此猜造正文。"
        }
      ]
    },
    {
      "id": "mv-clue-water-level",
      "title": "水位与信号的观察对应",
      "kind": "public-evidence",
      "routes": [
        {
          "id": "mv-route-water-field",
          "locationId": "mv-cistern",
          "method": "observe-watermarks",
          "description": "携带提灯观察刻线和信号变化，记录客观读数。"
        },
        {
          "id": "mv-route-water-copy",
          "locationId": "mv-relay-hall",
          "method": "compare-maintenance-copies",
          "description": "与岑砚核对公开维护摹本及外部观察，不需要强闯回廊。"
        }
      ]
    }
  ],
  "checks": [
    {
      "id": "mv-check-trace-sound",
      "name": "定位林间异响",
      "attribute": "wits",
      "locations": ["mv-logging-yard", "mv-forest-camp"],
      "tools": ["mv-item-compass"],
      "difficulty": "逆风或浓雾时-1；营地公开记录核对无额外困难。",
      "success": "取得声响节律证据，并明确两处观察的差异。",
      "partial": "取得同一证据，若为野外冒险消耗1体力；据点对照仅标记一次复查步骤。",
      "failure": "未完成定位；不封锁线索，转入巡路记录对照，不在同一条件下重掷。",
      "fallbackRoutes": ["mv-route-sound-patrol"],
      "clueIds": ["mv-clue-resonance"],
      "phase": 2,
      "toolBonus": 1,
      "outcomes": ["success", "partial", "failure"]
    },
    {
      "id": "mv-check-haul-cart",
      "name": "稳妥拖出货车",
      "attribute": "vigor",
      "locations": ["mv-logging-yard"],
      "tools": ["mv-item-rope"],
      "difficulty": "装载未卸下时-1；事先卸载后无额外困难。",
      "success": "完成拖出货车的贡献步骤，货物不受损。",
      "partial": "完成拖车，同时消耗1体力；无体力可支出则采用一次额外卸载步骤。",
      "failure": "原拖法未奏效，消耗1体力后标记本次尝试；可卸载或请顾巡指定绕行路线，不能继续扣同一项失败代价。",
      "fallbackRoutes": [],
      "clueIds": [],
      "phase": 2,
      "toolBonus": 1,
      "outcomes": ["success", "partial", "failure"]
    },
    {
      "id": "mv-check-gather-herbs",
      "name": "风险条件下辨采药草",
      "attribute": "wits",
      "locations": ["mv-herb-slope"],
      "tools": ["mv-item-herb-case"],
      "difficulty": "叶片被雨雾遮住时-1；安全处辨认公开图册不掷骰。",
      "success": "获得本批次登记的安神草1份，不额外生成自由出售药材。",
      "partial": "得到同样1份，消耗1体力；无余力时需要回到药师处核验，不继续冒险。",
      "failure": "没有采到可用份额，不误食、不永久受伤；可按药师图册完成辨认贡献或改做送信取得补给。",
      "fallbackRoutes": [],
      "clueIds": [],
      "phase": 2,
      "toolBonus": 1,
      "outcomes": ["success", "partial", "failure"]
    },
    {
      "id": "mv-check-compare-ledger",
      "name": "核验模糊账页",
      "attribute": "wits",
      "locations": ["mv-guild-hall", "mv-logging-yard"],
      "tools": ["mv-item-notebook"],
      "difficulty": "现场原件受潮未保护时-1；阅读清晰公开摹本本身不掷骰。",
      "success": "核实仍可读的日期与来源，取得时序证据。",
      "partial": "取得同一证据，但明确一处不能确认的缺页，后续需一次公开对照。",
      "failure": "不能可靠读出新文字，不猜造证据；到公会查看公开摹录继续。",
      "fallbackRoutes": ["mv-route-ledger-copy"],
      "clueIds": ["mv-clue-load-history"],
      "phase": 2,
      "toolBonus": 1,
      "outcomes": ["success", "partial", "failure"]
    },
    {
      "id": "mv-check-read-watermarks",
      "name": "检视回廊水位刻线",
      "attribute": "wits",
      "locations": ["mv-cistern"],
      "tools": ["mv-item-lantern"],
      "difficulty": "水雾遮挡观察时-1；无灯不能进入，不通过骰点绕过门禁。",
      "success": "取得有出处的水位观察证据。",
      "partial": "取得证据，同时因湿滑消耗1体力；无余力改用大厅摹本路线。",
      "failure": "未取得完整读数并受到一次惊惧；可立即安全返回门庭，改用大厅摹本，不失去关键线索入口。",
      "fallbackRoutes": ["mv-route-water-copy"],
      "clueIds": ["mv-clue-water-level"],
      "phase": 2,
      "toolBonus": 1,
      "outcomes": ["success", "partial", "failure"]
    },
    {
      "id": "mv-check-calibrate",
      "name": "信标负载校准",
      "attribute": "wits",
      "locations": ["mv-relay-hall"],
      "tools": ["mv-item-repair-kit"],
      "difficulty": "装置仍受间歇共振时-1；材料未提交或现场不安全则不允许启动检定。",
      "success": "生成本次校准通过的候选正式事件，待程序核对材料与证据后提交。",
      "partial": "达到可用状态但标记一次公开复测，不能在复测完成前宣称世界项目全部完成。",
      "failure": "停止本次试验而不毁坏唯一晶片；按公开维护步骤更换接线方法或先处理水位，再重新满足不同的客观条件。",
      "fallbackRoutes": ["mv-route-water-copy"],
      "clueIds": [],
      "phase": 2,
      "toolBonus": 1,
      "outcomes": ["success", "partial", "failure"]
    },
    {
      "id": "mv-check-arrange-handoff",
      "name": "有争议的交接协商",
      "attribute": "presence",
      "locations": ["mv-guild-hall", "mv-market", "mv-inn"],
      "tools": ["mv-item-mailbag"],
      "difficulty": "交接双方缺少一份明确授权时不检定；仅在已授权但安排有冲突时使用。",
      "success": "达成双方同意的交接安排，实际回执仍需收件人确认。",
      "partial": "达成可行安排，需要一次额外送达步骤；不得擅自扣钱或改写收件人意愿。",
      "failure": "本方案未被接受，改约公开交接点或转由林芷见证；不会使角色失去基本公会身份。",
      "fallbackRoutes": [],
      "clueIds": [],
      "phase": 2,
      "toolBonus": 1,
      "outcomes": ["success", "partial", "failure"]
    },
    {
      "id": "mv-check-clear-path",
      "name": "清理临时通道",
      "attribute": "vigor",
      "locations": ["mv-logging-yard", "mv-bridge-outpost"],
      "tools": ["mv-item-rope"],
      "difficulty": "雨后泥泞时-1；北门到遗址的已知普通移动不用检定。",
      "success": "完成运输通道清理贡献。",
      "partial": "完成贡献并消耗1体力；无余力则增加一次低风险整理步骤。",
      "failure": "未完成清理，记录障碍并标记一次轻伤；可退回营地救护或采用已公开绕行方案，不关闭普通通行。",
      "fallbackRoutes": [],
      "clueIds": [],
      "phase": 2,
      "toolBonus": 1,
      "outcomes": ["success", "partial", "failure"]
    }
  ],
  "quests": [
    {
      "id": "mv-quest-arrival",
      "name": "初到岚灯镇",
      "scope": "character",
      "repeat": "once",
      "entryLocation": "mv-guild-hall",
      "npcs": ["mv-npc-linzhi"],
      "locations": ["mv-guild-hall", "mv-inn", "mv-market"],
      "entry": "向林芷登记为协作者；晚加入无需重播全群序章。",
      "conditions": "登记完成；阅读当前公共公告；完成一次观察、交流或已知路线移动。",
      "evidence": "本人登记事件、一次基础行动的正式事件ID。",
      "completionEvent": "mv-event-arrival-completed",
      "reward": "个人2铜币；起始礼包与6铜币由建卡独立发放，不能在这里重复领取。",
      "rewardCopper": 2,
      "alternative": "可在大厅看公告，或由米洛口头转述已发布前情；不强制前往遗址。",
      "failure": "询问或登记被中断只保留进度，随时恢复；不存在入会掷骰失败。",
      "visibility": "登记与背包归本人；只公布协作者自己同意展示的称呼。",
      "dedupe": "worldInstanceId + characterId + questId",
      "requiredClues": [],
      "playerBrief": "先登记，再从你感兴趣的一条公开委托开始；不必等所有人到齐。",
      "phase": 1,
      "executionPhase": 2,
      "loreId": "lore-mv-quest-arrival",
      "completionFlag": "mv-quest-arrival-completed"
    },
    {
      "id": "mv-quest-beacon",
      "name": "重亮信标",
      "scope": "world",
      "repeat": "once",
      "entryLocation": "mv-guild-hall",
      "npcs": ["mv-npc-linzhi", "mv-npc-tiya", "mv-npc-cenyan", "mv-npc-luoting"],
      "locations": ["mv-workshop", "mv-logging-yard", "mv-relay-hall", "mv-cistern"],
      "entry": "公会公告招募观察、材料和修复贡献，所有背景都可参与。",
      "conditions": "诊断：取得至少两类公共证据；筹料：木料2、铜线2、世界唯一晶片在位或已交付；修复：安全检查、校准及所需复测完成。",
      "evidence": "已授权公开的线索事件、材料贡献流水、晶片唯一归属/在位记录、校准和复测事件。",
      "completionEvent": "mv-event-beacon-restored",
      "reward": "公共状态变为可用；参与贡献者每人4铜币、每世界角色最多一次；未参与者可获得公开前情，不追补唯一奖励。",
      "rewardCopper": 4,
      "alternative": "可先筹料再调查；晶片可在原位修复不必争抢；回廊观察可用大厅摹本路线代替；钥匙不是必须渠道。",
      "failure": "低骰停止本次试验，材料未被确认消耗前不扣除；不毁坏唯一物品，依据新证据或新方法继续。",
      "visibility": "公共里程碑公开，个人背包、未授权信件与私有推断不进入公告。",
      "dedupe": "世界完成 worldInstanceId + questId；个人奖励另加 characterId",
      "requiredClues": ["mv-clue-resonance", "mv-clue-load-history", "mv-clue-water-level"],
      "playerBrief": "有人勘察，有人筹料，有人核对记录；后来者可以从公告接着做。",
      "phase": 1,
      "executionPhase": 2,
      "loreId": "lore-mv-quest-beacon",
      "completionFlag": "mv-quest-beacon-completed"
    },
    {
      "id": "mv-quest-sound",
      "name": "林间异响",
      "scope": "character",
      "repeat": "once",
      "entryLocation": "mv-forest-camp",
      "npcs": ["mv-npc-guxun"],
      "locations": ["mv-forest-camp", "mv-logging-yard"],
      "entry": "顾巡邀请协作者提供带来源的观察，不预设怪物或敌人。",
      "conditions": "取得声响节律证据；本人选择分享观察给公会或顾巡。",
      "evidence": "本人调查事件或引用公共记录的核验事件，以及分享授权。",
      "completionEvent": "mv-event-sound-report",
      "reward": "每角色2铜币；同一公共线索仅记录一次世界事实，不因多人报告复制唯一物品。",
      "rewardCopper": 2,
      "alternative": "野外定位或营地安全对照，两条路线均可形成贡献；不要求巡林客背景。",
      "failure": "定位失败则转到巡路记录核对；记录尚待验证，不把猜测宣布为真相。",
      "visibility": "个人报告私有直至本人授权；公开后只展示证据正文与来源。",
      "dedupe": "worldInstanceId + characterId + questId",
      "requiredClues": ["mv-clue-resonance"],
      "playerBrief": "查清听见了什么，比先认定有什么更重要。",
      "phase": 1,
      "executionPhase": 2,
      "loreId": "lore-mv-quest-sound",
      "completionFlag": "mv-quest-sound-completed"
    },
    {
      "id": "mv-quest-cart",
      "name": "断路的货车",
      "scope": "world",
      "repeat": "once",
      "entryLocation": "mv-logging-yard",
      "npcs": ["mv-npc-guxun", "mv-npc-tiya"],
      "locations": ["mv-logging-yard", "mv-forest-camp", "mv-workshop"],
      "entry": "陷车影响大宗运输，但便道仍向个人探索者开放。",
      "conditions": "核验货物与路况；完成拖车、卸载分运或采用核准绕行方案之一。",
      "evidence": "路况核验事件和所选方案的实际完成事件，不能以口头承诺结算。",
      "completionEvent": "mv-event-supply-route-restored",
      "reward": "运输恢复为公共事实；实际贡献者每人3铜币，每角色最多一次。",
      "rewardCopper": 3,
      "alternative": "体力拖车、工具卸载、核验绕行三种办法；没有强制力量职业。",
      "failure": "失败不永久堵路；回营处理轻伤或改换运输方法，之前的可靠勘察保留。",
      "visibility": "公共方案与进度公开，背包和私人协商内容另行授权。",
      "dedupe": "worldInstanceId + questId；贡献奖励另加 characterId",
      "requiredClues": [],
      "playerBrief": "不必把整辆货车一次拖走；先记录，再选择能做的一步。",
      "phase": 1,
      "executionPhase": 2,
      "loreId": "lore-mv-quest-cart",
      "completionFlag": "mv-quest-cart-completed"
    },
    {
      "id": "mv-quest-ledger",
      "name": "潮湿的旧账",
      "scope": "character",
      "repeat": "once",
      "entryLocation": "mv-guild-hall",
      "npcs": ["mv-npc-linzhi", "mv-npc-cenyan"],
      "locations": ["mv-guild-hall", "mv-logging-yard", "mv-relay-hall"],
      "entry": "公开摹录有缺页，需要有人区分原文与推断。",
      "conditions": "取得运输维护时序证据；对照至少两条有来源的记录；本人同意公开核实结论。",
      "evidence": "原件或公会摹本核验事件，与维护图对照事件；缺失文字必须仍标注缺失。",
      "completionEvent": "mv-event-ledger-verified",
      "reward": "每角色2铜币；公共结论按证据去重，不复制账页原件。",
      "rewardCopper": 2,
      "alternative": "保护原件后查看，或使用公会公开摹本；与岑砚对照不需要独占原件。",
      "failure": "看不清就保留不确定，改用清晰摹本，不用模型补造历史。",
      "visibility": "可核实结论公开；未公开的署名和私人附言不随报告传播。",
      "dedupe": "worldInstanceId + characterId + questId",
      "requiredClues": ["mv-clue-load-history"],
      "playerBrief": "空白可以保留，结论必须有出处。",
      "phase": 1,
      "executionPhase": 2,
      "loreId": "lore-mv-quest-ledger",
      "completionFlag": "mv-quest-ledger-completed"
    },
    {
      "id": "mv-quest-mail",
      "name": "雾谷来信",
      "scope": "character",
      "repeat": "batch",
      "entryLocation": "mv-market",
      "npcs": ["mv-npc-milo", "mv-npc-linzhi"],
      "locations": ["mv-market", "mv-guild-hall", "mv-inn"],
      "entry": "米洛在当前委托批次开放公共送信件，不公开私人信件正文。",
      "conditions": "领取本角色本批次的一件登记投递；按授权交给指定收件人；收到正式回执。",
      "evidence": "batchId、投递件ID、收件人授权和回执事件。",
      "completionEvent": "mv-event-mail-delivered",
      "reward": "每角色每批次2铜币；不能通过同一件信重复领取。",
      "rewardCopper": 2,
      "alternative": "可直接送达或约定公会公共交接点；普通交接不掷骰，争议安排才检定。",
      "failure": "收件人暂不方便则保留投递状态，改约时间；不会因现实离线丢失任务或强迫拆信。",
      "visibility": "相关人可见回执；正文按收件人授权；公告只显示公共送达状态。",
      "dedupe": "worldInstanceId + characterId + questId + batchId",
      "requiredClues": [],
      "playerBrief": "送达与公开是两回事，别忘了回执。",
      "phase": 1,
      "executionPhase": 2,
      "loreId": "lore-mv-quest-mail",
      "completionFlag": "mv-quest-mail-completed"
    },
    {
      "id": "mv-quest-supplies",
      "name": "工坊补给",
      "scope": "character",
      "repeat": "batch",
      "entryLocation": "mv-workshop",
      "npcs": ["mv-npc-tiya"],
      "locations": ["mv-workshop", "mv-logging-yard", "mv-guild-hall"],
      "entry": "工坊在当前批次说明普通补给需求和可登记领取的公共物资。",
      "conditions": "本角色在当前批次提交木料1或铜线1；物品合法持有且该数量未计入其他任务。",
      "evidence": "物品来源、实际扣除流水、工坊收据和batchId。",
      "completionEvent": "mv-event-supplies-accepted",
      "reward": "每角色每批次2铜币；物资不自由购买，领取/采集额度由批次限定，不能低买高交循环。",
      "rewardCopper": 2,
      "alternative": "可提交任一种普通材料；也可做工坊的清点贡献换取该批次一次登记额度，不要求进入危险区域。",
      "failure": "来源或数量不符就不扣物品、不领奖，返回可完成的清点步骤；不要求无限采集。",
      "visibility": "公共收据显示贡献种类和数量，不展示整个个人背包。",
      "dedupe": "worldInstanceId + characterId + questId + batchId",
      "requiredClues": [],
      "playerBrief": "一份材料只记一笔，上一位留下的记录下一位看得懂。",
      "phase": 1,
      "executionPhase": 2,
      "loreId": "lore-mv-quest-supplies",
      "completionFlag": "mv-quest-supplies-completed"
    }
  ],
  "beacon": {
    "stages": ["diagnosis", "materials", "repair"],
    "requiredClueCount": 2,
    "materials": [
      {
        "itemId": "mv-item-timber",
        "quantity": 2
      },
      {
        "itemId": "mv-item-copper-wire",
        "quantity": 2
      }
    ],
    "uniqueItemId": "mv-item-beacon-shard",
    "uniqueItemModes": ["in-place", "contributed"],
    "calibrationCheckId": "mv-check-calibrate"
  },
  "publicBoundary": {
    "authorOnlyMarker": "MISTVALE_AUTHOR_ONLY_RESONANCE",
    "authorSecretsInRuntime": false,
    "privateDeliveryRequired": true
  }
}
```

<!-- mistvale-contract:end -->
