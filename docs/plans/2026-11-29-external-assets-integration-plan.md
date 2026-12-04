---
title: 六份外部资料与 Sage 产品结构的匹配方案
doc_type: plan
module: sage-shell
topic: external-assets-integration-plan
status: draft
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# 六份外部资料与 Sage 产品结构的匹配方案

- 状态：draft。第 5 节的决策未经用户确认；第 6 节的执行计划以推荐答案为前提。
- 规格：[接入规格](../specs/2026-11-29-external-assets-integration-spec.md)
- 票据：[接入票据](2026-11-29-external-assets-integration-tickets.md)
- 上游：[架构降熵治理计划](2026-11-29-architecture-entropy-governance-plan.md) 第 1 节的产品骨架；[架构地图](../architecture.md) 第 3.1.1 节的模块目录。

## 1. 读了什么

来源是飞书根文档《Sage.app harness》列出的六个本机目录，2026-11-29 读取。路径以用户主目录为基准。

| 资料 | 位置 | 飞书文档给的角色 | 实际内容（读数） |
| --- | --- | --- | --- |
| Native-ai-organ | `~/project/Sage_hub/Native-ai-organ` | 产品开发指导手册（方法论—实践） | 静态站生成器与站点数据。四本书的解读笔记、Agent Playbook（N0–N10，含 DSH 解剖一节）、语义底座、术语表，以及 `src/data/product.json`：产品层规划 v5 的结构化公开版。站内自述：实战轨「全部 DESIGN_ONLY」。书中插图裁自原书 PDF，自述「仅供个人精读参考」。 |
| VOA | `~/project/VOA` | 面向业务的商业化知识储备 | 「科学经营决策平台」的产品架构与 PRD：七类经营闭环、四个工作区、`ProductOpportunity` 决策包、证据置信度、Observe→Learn 循环。另有 Python 后端（FastAPI + Postgres + TinyTroupe）与 Vite 前端。无 Git 仓库，无 LICENSE。 |
| pr-opt | `~/project/Sage_hub/pr-opt` | Chat-UI 与产品规划需求 | 两件东西。① 会话层业务化改版交接包（方案、规格、18 张票、原型）。② `产品层规划_v5.html`：一个主产品加三个单点工具、四档售卖、52 个细分场景、117 项工作、七条主线。 |
| JEV | `~/project/Sage_hub/JEV` | JEV 相关能力应用 | TypeSafe Jev（闭源托管决策模型）的判断层：stdio MCP server，恒定两个工具 `judge` 与 `list_judgments`；16 条判断分四组；出境白名单脱敏与请求落盘。自述：16 条判断全部 `calibrated: false`；只有合规线有留出集数字（n=128，准确率 89%）；无生产化部署。 |
| AD | `~/project/AD` | 知识库建设服务 | 广告投放领域知识库 `ad-agent-qa`（自述 56 卡、281 条问答、947 个图谱节点）与运维层 `kb_ops`：BM25 检索、图谱导出、摄入管道（staging 待审）、工作台、MCP server（11 个工具）、飞书问答机器人。Python 3.12。无 LICENSE。 |
| xpert | `~/project/xpert` | Skill 及工作流集成服务 | 零售电商「作业」题答案资产库：索引 628 题，96 个二级工作流，343 个三级技能。每题一包：提示词、输入附件、标准交付物（629 个 xlsx、1 个 docx）、10 条 Rubric。616 题「待领取」，8 题有豆包实测。Apache-2.0。 |

读取中发现的四个事实，影响下面的方案：

1. **pr-opt 的会话改版包已经入库**。Sage 仓有 [ADR-0546](../adr/ADR-0546.md)、[改版规格](../specs/2026-11-26-chat-ui-business-ux-spec.md) 与[18 张票](2026-11-26-chat-ui-business-ux-tickets.md)，状态是「均未开工」。交接包里的 ADR 编号是 0542，入库时已改号。它不需要再接入一次。
2. **产品层规划 v5 有两个家**：pr-opt 的 HTML 与 Native-ai-organ 的 `product.json`。内容相同，后者是结构化数据。
3. **JEV 已有一份交接记录在 Sage 仓**：`docs/research/19-jev-dsh-compat-handoff.md`。它列出六个相容面，并指出第一个要定的事是「Sage 的插件装配契约」。当时 Sage 侧的 `scripts/jev/` 已随 legacy 退役删除。
4. **三个目录里有私钥文件**：`Native-ai-organ/key_20261027.pem`、`AD/key_20261027.pem`、`VOA/DDDD.pem`。任何接入动作都不得复制它们。

## 2. 六份资料各自是什么类型的东西

把六份资料按「它能给 Sage 什么」归类，只有五种：

| 类型 | 含义 | 资料 |
| --- | --- | --- |
| 场景目录 | 产品要交付哪些工作、谁来买、怎么验收 | pr-opt 的产品层规划 v5（Native-ai-organ 的 `product.json` 是同一份） |
| 交付物契约 | 某一类工作的结果必须包含什么、凭什么可信 | VOA 的 `ProductOpportunity` 决策包与证据门槛 |
| 知识 | 做某类工作时要引用的领域事实 | AD 的 `ad-agent-qa` |
| 技能与评测 | 某项工作怎么做、做得对不对 | xpert 的题包（提示词、附件、标准交付物、Rubric） |
| 判断能力 | 一个可调用的外部判断服务 | JEV 的 MCP 判断层 |

另有两份不进入产品运行面：

- **Native-ai-organ 的其余部分**是开发方法论，读者是开发者与 Agent，不是用户。
- **pr-opt 的会话改版包**是界面改版，已入库，按它自己的票据执行。

## 3. 匹配方案

### 3.1 骨架：工作项目录

产品层规划 v5 的 117 项工作是唯一能把其余四类资料串起来的东西。方案是把它做成 Sage 仓里的一份**工作项目录**，每个工作项登记：所属场景、交付方式（一次 / 例行 / 项目）、承担岗位、所需技能、所需知识、是否过合规审核、所需连接器、评测任务。

其余资料都以「挂到某个工作项上」的方式进入：

```text
工作项目录（场景、工作项、主线）        ← 产品层规划 v5
  ├─ 岗位        ← 已有：53 个岗位的专家注册表
  ├─ 技能        ← 已有：skill-map；缺口由 xpert 的三级技能补
  ├─ 评测任务    ← xpert 题包（提示词 + 附件 + 标准交付物 + Rubric）
  ├─ 知识        ← AD 的知识包；后续其他领域同形
  ├─ 交付物契约  ← VOA 的决策包（先用于 S2 新品机会与老品改良）
  └─ 合规审核    ← 已有：确定性守卫；判断能力由 JEV 以连接器形式补
```

### 3.2 每份资料的落点

| 资料 | 进入 Sage 的形态 | 产品模块 | 代码与数据落点 | 不做什么 |
| --- | --- | --- | --- | --- |
| 产品层规划 v5 | 仓内数据资产 → 生成的注册表 | 扩展生态（专家） | `assets/scenarios/`（源）；`scripts/` 的生成器；`src/product/` 的生成注册表；界面在 `desktop/experts/` | 不从同级目录读取；不把 117 项一次做完 |
| VOA | 交付物契约（规格），不引入代码 | 会话与任务（交付与验收） | 工作项目录里 S2 各项的交付物字段与验收条款；契约文本在 `docs/specs/` | 不运行 VOA 后端；不移植 Python；不引入 Postgres |
| AD 的知识内容 | 知识包，导入本地知识库 | 扩展生态（知识库） | `assets/knowledge-packs/`（源）；导入走 `main/knowledge/` 的既有本地知识库；界面在 `desktop/knowledge/` | 不要求用户机器有 Python；不在产品里跑 `kb_ops` |
| AD 的 `kb_ops` | 内部建库工具，产出知识包 | 工程质量（内部工具） | 留在 AD 仓；Sage 只消费它导出的知识包 | 不进 Sage 运行时 |
| xpert | 先做评测任务，再按评测结果补技能 | 工程质量（评测）→ 扩展生态（技能） | `docs/eval/` 的任务集与 `scripts/eval/run.mjs` 的既有 harness；技能进 `assets/experts/` 的既有生成链 | 不把题包原文直接当技能出货；不出货附件与标准答案 |
| JEV | 用户自行配置的 MCP 连接器，默认不启用 | 扩展生态（连接器）＋安全与数据归属 | 既有 `main/extensions/mcp.ts` 的保存与挂载；市场目录条目；不新增 Sage 代码 | 不内置凭据；不默认出境；不让 `uncalibrated` 的结果决定放行 |
| Native-ai-organ（方法论） | 文档里的外部参照 | 无（不进产品） | 开发文档里按网址引用 | 不入库；不出货插图与书摘 |
| pr-opt 会话改版 | 已入库，按既有票据执行 | 会话与任务 | `desktop/session/`、`desktop/composer/` | 不重复接入 |

### 3.3 为什么是这个形态

- **仓内副本加 pin，不引用同级目录**。`AGENTS.md` 的异机交接边界禁止依赖 Sage 同级目录。先例是 `vendor/sanbao-prototype.pin`。VOA、pr-opt 没有 Git 仓库，pin 用内容摘要。
- **本地优先**。Sage 是桌面端，数据根在本机。知识以知识包导入，不以 Python 服务挂载；这样用户机器不需要 Python，也没有新的常驻进程。
- **先评测，后技能**。Sage 已有带 Rubric 判分的 harness 与 20 个评测任务。xpert 的题包天然是评测任务。先量出哪些工作项现在做不好，再只为这些工作项写技能。
- **判断能力走既有连接器通道**。MCP 工具在 Sage 里是普通注册工具，调用走标准审批瀑布。JEV 以连接器进入不需要新的准入族。它的数据出境与未标定状态决定了它只能是用户显式开启的选项。
- **契约不带实现**。VOA 的价值是「一个机会结论必须带哪些证据与判断」。这可以写成工作项的交付物字段与验收条款，由 Sage 的岗位与技能产出，不需要 VOA 的运行时。

### 3.4 备选方案

| 备选 | 拒绝理由 |
| --- | --- |
| 六份资料各自作为独立插件或服务接入 | 没有共同的挂载点；每接一份多一个运行时与一套验收 |
| 运行 VOA 后端并以连接器接入 | 引入 Python、Postgres 与常驻服务；与本地优先冲突；VOA 自述处于验证阶段 |
| 在产品里挂载 AD 的 `kb_ops` MCP server | 要求用户机器有 Python 3.12 与依赖；交付不出去 |
| 把 xpert 题包批量转成技能直接出货 | 没有证据说明转出来的技能有效；题包的权利归属未确认 |
| 把 JEV 内置为合规审核的默认判断者 | 16 条判断全部未标定；客户内容会出境到第三方闭源服务 |
| 把 Native-ai-organ 嵌入应用作为帮助内容 | 读者不是用户；插图有版权限制 |

## 4. 约束

| 约束 | 来源 |
| --- | --- |
| 不依赖 Sage 同级目录；接入物必须是仓内副本并带 pin | `AGENTS.md` 活动仓与续作边界 |
| 新的 `/.sage/*` 路由走固定触点；renderer 只经合同取数 | [Application Service 边界](../notes/proposed/architecture/2026-09-30-application-service-boundary.md) |
| 新文件必须放进模块目录；main 不得 import renderer | [ADR-0560](../adr/ADR-0560.md)、[ADR-0556](../adr/ADR-0556.md) |
| 外部能力先治理后接线；owner decision 不得代拟 | [Capability Registry 治理记录](../notes/proposed/architecture/2026-09-29-capability-registry-governance.md)、[ADR-0559](../adr/ADR-0559.md) |
| 私钥、凭据、专家联系方式不入库 | 架构红线；xpert 的 `CLAUDE.md` |
| 书中插图与书摘不出货 | Native-ai-organ 自述 |
| 生成物由生成器加 `--check` 门禁守住，不手改 | 既有 `expert-registry-bundles` 门禁的做法 |

## 5. 待确认的决策

以下决策互相独立，可以同时回答。每条给出推荐答案；执行计划以推荐答案为前提。

| 编号 | 决策 | 推荐 |
| --- | --- | --- |
| D1 | 工作项目录是否作为六份资料的统一骨架；它的唯一事实源放哪里 | 是。源放 Sage 仓 `assets/scenarios/`，从 `product.json` 导入一次后以 Sage 仓为准 |
| D2 | 第一批做哪个范围 | 「客户声音（VOC）洞察」的 7 项工作，作为贯穿全部层的第一刀 |
| D3 | 是否允许客户内容经 JEV 出境到 TypeSafe | 出货版默认不允许。只作为用户显式开启的连接器；内部先做影子评测 |
| D4 | AD 的知识以什么形态进入产品 | 本地知识包。`kb_ops` 留作内部建库工具 |
| D5 | xpert 题包的使用边界 | 只用于内部评测。技能重新撰写，不出货题包原文、附件与标准答案 |
| D6 | VOA 取方法还是取代码 | 只取交付物契约 |
| D7 | Native-ai-organ 是否入库 | 不入库。只取 `product.json` 一份数据 |
| D8 | 测试接缝 | 两个既有接缝：生成器的 `--check` 门禁；评测 harness |

## 6. 执行计划

按波次推进。每波有可独立验证的出口。票据编号见[接入票据](2026-11-29-external-assets-integration-tickets.md)。

| 波次 | 内容 | 票据 | 出口 |
| --- | --- | --- | --- |
| W0 · 决策 | 确认 D1–D8 | — | 决策写入 ADR；规格与票据由 draft 转为可执行 |
| W1 · 骨架 | 工作项目录入库、生成注册表、门禁；在专家页可见 | X01、X02 | 生成器 `--check` 进门禁；117 项工作可按场景、主线与岗位查询 |
| W2 · 第一刀 | VOC 洞察 7 项工作贯穿：交付物契约、评测任务、验收呈现 | X03、X04、X06 | 7 项工作各有交付物契约与至少一个评测任务；基线分数入库 |
| W3 · 补能力 | 按评测缺口补技能；知识包管线并挂到工作项 | X05、X07、X08 | 评测分数相对基线的变化有记录；一个知识包可导入、可检索、可溯源 |
| W4 · 判断层 | JEV 连接器目录条目与影子评测 | X09、X10 | 用户可以显式开启；影子评测读数入库；出货默认关闭 |
| W5 · 扩面 | 第二个标杆场景（Shopify 自动运营矩阵）按同一路径 | X11 | 复用 W1–W3 的管线，不新增机制 |

W3 的知识包第一份来自 AD，内容是广告投放。它挂到「广告投放监控与复盘」的工作项，不属于 VOC 洞察；所以它排在第一刀之后。

会话层改版（[18 张票](2026-11-26-chat-ui-business-ux-tickets.md)）与本计划并行。唯一的交点是 W2 的 X06：交付物在会话里的呈现依赖改版的成果卡。X06 在成果卡完成前只做到任务详情页。

## 7. 风险

| 风险 | 处置 |
| --- | --- |
| xpert 题包来自标注平台，权利归属未确认 | D5 限定为内部评测；出货前由用户确认权利 |
| 工作项目录与岗位注册表、skill-map 形成第三份岗位—技能事实 | 目录只登记工作项到岗位、技能的引用；岗位与技能的定义仍在既有源 |
| AD 知识包内容随 AD 仓演进而过期 | 知识包带来源摘要与导出时间；再导入走同一生成器 |
| JEV 模型串与凭据链在两个仓各有一套 | 连接器形态下 Sage 不持有凭据也不钉模型串；由连接器配置承载 |
| 117 项工作一次铺开，没有一项做完 | W2 只做 7 项并要求贯穿全部层 |
