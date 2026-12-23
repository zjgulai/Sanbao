# AGENTS.md · Sage

本仓库是 Sage 桌面产品的活动开发仓。Harness 保留为能力运行时与历史兼容边界，不再拥有产品壳；旧插件、旧发布链和历史证据默认隔离。以下是**每个会话都要在上下文里的常驻规则**，每条只给结论与归属地；详细内容一律在被链接的文档里，不要在此复述。

## 协作输出规则（用户要求，2026-10-11）

- **每轮任务汇报使用 ASD-STE100 风格**：每句只表达一个事实或一个指令。句子保持短。使用主动语态。同一事实只使用同一个术语。禁止比喻、幽默和多余修饰。语言仍为中文（项目默认），代码、路径与术语保留英文。段落优先改成列表。把操作步骤写成编号步骤。
- 汇报仍遵守极简原则：只保留改变决策、改变实现、改变结构的信息。

## AI 编程规则（用户要求，2026-10-11）

1. 改动旧接口、数据结构或行为前，先确认兼容要求。只有明确不需要兼容时，才移除旧路径。不得自行删除迁移或回退方案。
2. 选择能满足当前需求的最简单实现。不得为尚未出现的需求增加抽象、配置和间接层。
3. 先做出能从头到尾跑通的最小版本，再逐步添加能力。不得为了尚未完成的复杂设计拆掉现有可用功能。
4. 保持组件职责清楚。相关代码放在合适的位置。
5. 成熟且维护良好的库能降低复杂度或提高可靠性时，优先使用。没有明确理由不得重写常见功能。
6. 写新实现或加新依赖前，先检查项目已有依赖的文档、类型和现成能力。
7. 做架构选择时考虑后续维护。不得用明知很快要推倒的临时方案。
8. 设计方案前，看看成熟产品怎样解决同类问题。适合当前需求时，沿用已经验证过的做法。

## 基座与红线

- **基座只 pin 不改**：`deepseek-harness` 与 `vendor/dsh-desktop` 均为 pin 的只读参照（[ADR-0008](docs/adr/ADR-0008.md)）；补丁与 pin 的实际契约在 `vendor/dsh-desktop.pin`，改 pin 必须与行为变更分开提交。
- **版本跟进走观察窗**：上游新稳定版先观察 2 周，仅红线触发才跟进（[ADR-0006](docs/adr/ADR-0006.md)）。
- 架构红线（凭证不落仓库、不碰 shadows-shipped-ui slot、编辑工具会打破 `file:` 硬链接须 tmp+mv 同步、**官方 UI 改写锚禁止钉哈希**）见 [docs/architecture.md](docs/architecture.md) 第 2 节。

## 改动的验收方式

- **一条命令给 Sage 证据**：`pnpm run gate`（提交前）与 `pnpm run gate:full`（推送前）只跑 Sage BASE allowlist；退出码即契约，门禁契约表见 [docs/architecture.md](docs/architecture.md) 第 0 节。legacy scope 已随 Tier E 退役，`--scope legacy` 判未知 scope。
- **门禁是硬门槛**：契约级校验一律阻塞；存量未达标的包登记在 `scripts/gates/exemptions.json`，该文件**只减不增、到期即拒绝**（[ADR-0014](docs/adr/ADR-0014.md)）。
- **不接受口头验收**：改动必须给出真实命令输出（Red/Green、构建、浏览器验收），未跑就写「未运行」。
- **开工前先读复发故障总账**：[docs/pitfalls-playbook.md](docs/pitfalls-playbook.md) 按**根因**列出会复发的故障（未验证的事实被钉进出货面、仪器假绿、「知道」没有变成「拦住」、写了但从没跑到、隔着解释器写字面量、把平台行为当常量、一条事实多个家、用纪律守只有机制能守住的东西、挂死主线程的观测悖论——所有仪器都要过故障现场，症状层修复被当成根除〔P-52，2026-09 黑屏事故〕）。每条点名了拦它的**门禁名**，由门禁 `pitfalls-playbook` 守着，不会腐烂；改完一类缺陷就往里加一条。
- **挂死/卡死类故障先建旁路再排查**：CPU 100%+、inspector 超时、console 零输出、rAF 不跑四签名同时成立 = 渲染主线程被微任务级联饿死——禁止跳到 JIT/CLI/版本玄学；旁路取证手册在 `~/.agents/skills/dsh-desktop-diagnostics/SKILL.md`（铸 cookie + 独立 Chrome + 预启用 Debugger 的 pause 中断）。

## 活动仓与续作边界

- **先读本机活动仓基线**：开工前阅读 [本机活动仓基线](docs/notes/implemented/process/2026-09-27-local-active-repository-baseline.md)、[ADR-0160](docs/adr/ADR-0160.md) 与任务相关 ADR。恢复集不是活动依赖；不得整包回灌旧施工内容。
- **异机交接边界**：桌面端唯一设计参考基准为线上 Stitch SageOS 项目（`projects/11167952065278097692`，designMd 节点 `node_7051428679362049440`）的 design system 对象与仓内契约（`docs/specs/2026-12-12-stitch-27-surface-contract.json`、`apps/sage-shell/DESIGN.md`、`docs/design-loop/`、`scripts/design-loop/verify_ticket.mjs`）；原仓外本地原型 `sage_evo_v5/stitch_sageos/` 自 2026-12-16 起不再是权威（见 [线上权威 Note](docs/notes/implemented/surface/2026-12-16-stitch-online-visual-authority.md)；[ADR-0683](docs/adr/ADR-0683.md)），其历史读数仅作 provenance。线上取数需 Stitch 凭据；离线复核只使用仓内契约、DESIGN.md 与已入库基线，不依赖同级 Sanbao / 设计仓目录、旧 worktree、仓外恢复集或本机用户配置；未在新机重跑的验证一律标注「待新机验证」。`zjgulai.github.io/sanbao_ui` 与 `vendor/sanbao-prototype` 已彻底解耦退役（ADR-0631）。
## 权威记录索引（按主题查表）

> 下面每行指向**唯一权威记录**。开工前按主题定位，**不要在本文件里找细节**——
> 本文件曾有十段摘要复述这十份记录，那是 P-07「一条事实多个家」的复发：
> 复述会与原文漂移，而漂移时没有任何门禁会说话（原文有 ADR，复述没有）。
>
> 判断「本任务是否涉及某主题」= 读这张表的主题列，不是读 800 字长句。

| 主题 | 权威记录 |
| --- | --- |
| UI/UX 主权威与界面契约 | 线上 Stitch SageOS 项目（`projects/11167952065278097692`）的 design system 与 [现行出货壳层契约](docs/specs/2026-12-12-stitch-27-surface-contract.json) 为唯一桌面权威（ADR-0653 由 Figma 转移至本地原型；2026-12-16 转移至线上，见 [线上权威 Note](docs/notes/implemented/surface/2026-12-16-stitch-online-visual-authority.md)；ADR-0631 已彻底解耦 `sanbao_ui`，其 D2 被 ADR-0653 取代）；[桌面复用升级规格](docs/specs/2026-11-26-billing-accounts-desktop-reuse-spec.md)（[ADR-0542](docs/adr/ADR-0542.md)）与 [二期架构规格](docs/specs/2026-11-22-agent-architecture-uiux-baseline-upgrade-spec.md) 保留业务规格基线；早期 [Sanbao 合同](docs/specs/2026-09-27-sanbao-to-sage-ui-consistency-contract.md) 仅作历史档案 |
| Sage theme、density 与可访问性只有一个产品事实家 | [Batch 10 记录](docs/notes/implemented/surface/2026-10-04-semantic-theme-accessibility-batch-10.md) |
| 身份、授权与数据治理工作先读安全边界 | [Identity / Policy Resolver 架构记录](docs/notes/proposed/architecture/2026-09-28-identity-policy-resolver.md)；账号统一见 [ADR-0541](docs/adr/ADR-0541.md) 与 [跨仓契约](docs/specs/2026-11-25-account-identity-contract.md)；本地数据根归属见 [ADR-0543](docs/adr/ADR-0543.md) 与 [已签认设计](docs/specs/2026-11-26-sage-root-ownership-spec.md)（守卫已有实施切片，签名 App 全矩阵验收未闭合、BR-03 blocked，见 [BR-54–60 收口记录](docs/notes/implemented/security/2026-12-15-o01-o10-layered-criteria-and-br54-60-closure.md)） |
| 真实身份接入默认最小化并 fail closed | [真实身份与 Authority 数据治理记录](docs/notes/proposed/architecture/2026-09-28-real-identity-and-authority-data-governance.md)、[ADR-0164](docs/adr/ADR-0164.md) |
| 兼容性与插件融合先读 Compatibility Authority | [Compatibility Authority 架构记录](docs/notes/proposed/architecture/2026-09-28-compatibility-authority.md) |
| Runtime artifact attestation 只证明安装时内容 | [Runtime Artifact Attestation 架构记录](docs/notes/proposed/architecture/2026-09-28-runtime-artifact-attestation.md) |
| Host live projection 只证明一次 boot observation | [Host Live Inventory 架构记录](docs/notes/proposed/architecture/2026-09-28-host-live-inventory.md) |
| External capability evidence 必须同执行连接、完整分页并可失效 | [External Capability Evidence 架构记录](docs/notes/proposed/architecture/2026-09-28-external-capability-evidence.md) |
| Capability Registry 先治理、后接线 | [Capability Registry 治理记录](docs/notes/proposed/architecture/2026-09-29-capability-registry-governance.md) |
| Application Service 是唯一产品编排入口 | [WT-02D Application Service 边界](docs/notes/proposed/architecture/2026-09-30-application-service-boundary.md) |

- **仓根必须动态发现**：代码、测试和维护命令使用 `git rev-parse --show-toplevel`、`import.meta.url` 或脚本自身位置；禁止新增用户机器绝对仓路径。历史证据和故意验证绝对路径会判红的 fixture 除外。
- **历史能力默认隔离**：受控浏览器、Laya 与旧 DMG 发布链只有在单独任务明确启用时才进入改动和验证射程；legacy 门禁与旧插件产品线已随 Tier E 退役删除；accepted ADR 不等于实现已进入当前基线。
- **Sage 内测打包与 legacy 发布分家**：任何 Sage.app production input、bundle identity、本机签名、DMG 或安装后验收工作，先读 [Sage 内测 DMG 记录](docs/notes/implemented/packaging/2026-10-05-sage-internal-dmg.md) 与 [ADR-0271](docs/adr/ADR-0271.md)，只走 `packaging-sage/`；本机自签/未公证产物仅用于受控内测，不是公开发布证据。
- Use `agent-desktop` to see and operate desktop apps. Before the first use, run `agent-desktop skills get desktop` and `agent-desktop skills get platform`, and follow them.
- **不明改动不擅自归属**：继续旧任务前核对 branch / status / diff / untracked 和任务记录；不以 reset、清理或放宽判据换取绿灯。

## 决策与文档

- **非机械改动必须留痕**：同一次提交附一篇决策记录 Note（`docs/notes/{lifecycle}/{class}/yyyy-mm-dd-topic.md`，必备 `## Problem` / `## Decision` / `## Alternatives considered` / `## Consequences`），对应 ADR 编号登记在 `docs/adr/`（[ADR-0015](docs/adr/ADR-0015.md)）。
- **一份事实只有一个家**：同一结论只写一处，其余位置留相对 Markdown 链接；链接可达性由门禁校验（[ADR-0009](docs/adr/ADR-0009.md)）。
- 文档分层：本文件（常驻规则）→ [docs/architecture.md](docs/architecture.md)（有序地图）→ `docs/notes/`（决策）→ 各能力组 README（包契约）。索引见 [docs/README.md](docs/README.md)。

## 目录与归属

- `packages/` 已整体退役删除（2026-11-14 装配裁决：`dsh-task-board-local` 退出 `COMPOSED_PACKAGES` 后无任何消费者）；profile 组装机制保留在 `apps/sage-shell/src/profile/layout.ts`，重新准入是显式决策。包治理字段约定（[ADR-0010](docs/adr/ADR-0010.md)、[ADR-0012](docs/adr/ADR-0012.md)）仅作历史记录保留。
- 当前桌面升级入口：唯一视觉基准为线上 Stitch SageOS 项目（`projects/11167952065278097692`）的 design system 与 [现行出货壳层契约](docs/specs/2026-12-12-stitch-27-surface-contract.json)（2026-12-16 由本地仓外原型转移至线上，见 [线上权威 Note](docs/notes/implemented/surface/2026-12-16-stitch-online-visual-authority.md)；ADR-0653 的本地原型口径已取代；旧 Figma 契约降级为历史档案）；[复用执行票据](docs/plans/2026-11-26-billing-accounts-desktop-reuse-tickets.md)与[规格](docs/specs/2026-11-26-billing-accounts-desktop-reuse-spec.md)（[ADR-0542](docs/adr/ADR-0542.md)）及[二期票据](docs/plans/2026-11-22-agent-architecture-uiux-execution-tickets.md)与[架构规格](docs/specs/2026-11-22-agent-architecture-uiux-baseline-upgrade-spec.md)保留既有能力基线；历史 [Sanbao → Sage 集成票据](docs/plans/2026-10-05-sanbao-in-sage-integration-tickets.md) 与 [tracked 矩阵](docs/specs/2026-09-27-sanbao-to-sage-ui-state-map.json) 仅保留历史档案（已退出活动门禁）；异机交接见 [交接记录](docs/notes/implemented/process/2026-10-06-portable-cleanup-and-handoff.md)。

## Legacy 产品矩阵与外部产品（已退役，仅作历史记录）

- 旧 DSH profile / 旧插件任务入口已删除；以下条目仅为历史约束记录，不再有可执行面。Sage 使用独立数据根，不得把 `~/.dsh` 当作 Sage 运行时。
- **旧出货 preset 生成链已退役**：`scripts/role-presets/`（含 `generate.mjs` 的 `PRODUCT_MOUNTS`、`agt-*` 组合声明与本地装配流程）已随 Tier E 删除；`file:` 指向仓库外产品包的禁令与 profile 本地装配规则仅作历史约束保留（[ADR-0056](docs/adr/ADR-0056.md)、[ADR-0061](docs/adr/ADR-0061.md)），仓内不再有可执行入口。
- **新应用抽屉读取可选 host 服务须双通道探测**：`ctx.get('agentPresets')` 与 `connection.api.agentPresets` 都要试，以是否存在可调用 `select` 为准，不得假设单一载体（[ADR-0061](docs/adr/ADR-0061.md)）。

## Legacy 发布与 SOP（仅显式旧 DMG 任务适用）

- Sage.app 已有独立的本机自签内测链、Developer ID 签名链（[ADR-0538](docs/adr/ADR-0538.md)）与公证链（[ADR-0539](docs/adr/ADR-0539.md)，0.2.1 起 `distribution: release` + `signing.notarized: true` 批次）；公证批次仍非公开发布证据——自动更新、分发渠道与上架不在其列；不得把内测 DMG、未公证 DMG 或旧 DMG 通过当作公开发布证据。
- **旧 DMG 打包发布链已退役**：`packaging/` 与 `docs/sop/dmg-release.md` 仅作历史记录保留，不可执行；关键红线（原子就位、清单入库、同号归档、机器路径只减不增）来自 [ADR-0056](docs/adr/ADR-0056.md) / [ADR-0057](docs/adr/ADR-0057.md) / [ADR-0058](docs/adr/ADR-0058.md)。
