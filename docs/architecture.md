# Sage · 架构与基座契约

本页是**有序地图**：只写组合、能力归属、扩展点与门禁契约；类型定义、逐包细节、决策理由一律在被链接的文档里（分层规则见根 [AGENTS.md](../AGENTS.md)）。

## 0. 仓库构成与门禁（2026-09-11 起）

| 层 | 位置 | 说明 |
| --- | --- | --- |
| 基座参照系 | `vendor/dsh-desktop/deepseek-harness/` | 上游源码参照系，pin 到 `b830ec95`（0.2.1-rc.5；`vendor/dsh-desktop.pin` 的 `harness-submodule`）。**Sage 产品线运行时 = `apps/sage-shell/seed` 的 npm 精确版本（0.2.2-rc.5）**。legacy 发行线与 `harness-runtime-source` 物化参照随 Tier E 退役不再参与任何构建。**只读**（[ADR-0008](adr/ADR-0008.md)、[ADR-0192](adr/ADR-0192.md)） |
| 壳层 fork | `vendor/dsh-desktop/` | 嵌套仓库，pin 见 `vendor/dsh-desktop.pin`；改 pin 与行为变更分开提交 |
| 运行时来源 | `apps/sage-shell/seed` + `apps/sage-shell/node_modules` | Sage 构建消费 seed 声明的 npm 精确版本与壳依赖闭包（`packaging-sage/scripts/produce-inputs.mjs` 物化）；`vendor/dsh-desktop/dsh-plugin-desktop/node_modules` 的 0.1.5-rc.2 物化仅作历史 provenance 参照，不被 Sage 构建消费 |
| 二开插件 | （无） | `packages/` 已整体删除（2026-11-14 装配裁决：唯一装配包 `dsh-task-board-local` host 半 pending、client 半未加载，退出 `COMPOSED_PACKAGES`）；组装机制保留在 `apps/sage-shell/src/profile/layout.ts`，重新准入需同时满足产物契约与数据根归属双判据（ADR-0372） |
| 自有产品壳 | `apps/sage-shell/` | Sage 自有 Electron 壳，通过 Capability Adapter 消费 harness runtime；产品 renderer 不直接复用上游网页、Composer 或 Cordis 私有 DOM。版本、产品边界和数据隔离由独立门禁守，详见 [ADR-0159](adr/ADR-0159.md) |
| Sage 内测打包 | `packaging-sage/` | 只消费显式 production runtime 与 first-run profile template，固定 `com.lute.sage` / arm64；本机自签、未公证、仅内测，见 [ADR-0271](adr/ADR-0271.md)；legacy `packaging/` 已删除 |
| 桌面端设计基准 | Stitch SageOS 2.7 | 线上 Stitch SageOS 项目 `projects/11167952065278097692` 的 design system 与 `docs/specs/2026-12-12-stitch-27-surface-contract.json` 为唯一桌面端参考基准（2026-12-16 由本地仓外原型转移至线上，见 [线上权威 Note](notes/implemented/surface/2026-12-16-stitch-online-visual-authority.md)；画板数以契约现值为准）；原 `sanbao_ui` 与 `vendor/sanbao-prototype` 承载面、pin 及活动矩阵门禁已于 ADR-0631 彻底解耦退役 |
| 出海技能创作源 | 已退役 | `dsh-overseas-skills` 与 `~/project/81-Skills/` 转换链已随 Tier E 删除；仓内不再有技能 importer |
| 门禁 | `scripts/gate.mjs` | 单一 Sage scope：注册表只含 `SAGE_CHECK_NAMES` allowlist，legacy scope 已随 Tier E 退役（`--scope legacy` 判未知 scope）。退出码即契约（[ADR-0014](adr/ADR-0014.md)、[ADR-0160](adr/ADR-0160.md)） |

**归档出工作树的资产不在仓库内**：按 [ADR-0013](adr/ADR-0013.md) 的「归档出工作树」档，根层游离件（旧 bundle、预览 HTML 群、已完成的补丁项目等）移至 `~/project/_archive/Magpie-Horch-<日期>/`，**该目录内的 `README.md` 是归档索引**（逐项列来源与去向）；仓库内不再保留副本，回溯时去那里找。刻意**未**归档的两项也记在该索引里：`dsh-rootoutlet-heal/`（白屏手册 §6.1 的运行时回滚基线）与 `.dsh-types/`（ADR-0017 的生成物）。

门禁射程只有 Sage 一个 scope（legacy 全量注册表已随 Tier E 退役删除）：

- `pnpm run gate` / `pnpm run gate:full`：Sage BASE。固定 allowlist 覆盖 runner 自检、Node 解释器、pin、Sage Shell `typecheck → build → test`、三类 Sage 边界、route authority（分母见 `sage-route-authority.mjs`）、动态仓根与 packaging 路径卫生、候选资产一致性、gitignore、ADR、文档链接、服务消费对账、expert registry/bundles 与线上 Stitch SageOS 唯一权威壳层对齐及反 `sanbao_ui` 回归守卫。它不运行 live profile、旧插件、JEV、历史 UI、真实签名/DMG、object store 或 `repo-attest`。
- `pnpm run gate:list` 列出真实射程；JSON 报告携带 `scope`（恒为 `sage`）。

下表按契约面归并说明；逐项明细与分母以 `pnpm run gate:list` 为准，`-selftest` 配对项不重复列表：

| 契约面 | 阻塞 | 依据 |
| --- | --- | --- |
| `pin-consistency` | 是 | `vendor/dsh-desktop.pin` 的 `harness-submodule` 必须等于子模块实际 HEAD（ADR-0008） |
| `sage-shell-pin` | 是 | 产品壳版本与治理事实：壳 devDeps 与 seed deps 两侧 `@deepseek-ai/*` 精确同版；Electron pin、帧协议、治理字段与测试 fixture 可核验（[ADR-0139](adr/ADR-0139.md)） |
| `sage-shell-quality` | 是 | Sage Shell `typecheck → build → test` 全链路，未遍历 legacy packages |
| `sage-product-boundary` | 是 | Sage renderer 只消费固定 `/.sage/*` 合同；Capability Adapter 是唯一允许访问 host connection 的产品接缝（[ADR-0159](adr/ADR-0159.md)） |
| `sage-data-isolation` | 是 | Sage 资料根、Electron 数据目录、host `DSH_HOME` 与 active profile generation 必须与旧 DSH 数据隔离（[ADR-0159](adr/ADR-0159.md)） |
| `sage-appservice-import-firewall` | 是 | Application Service 编排面的导入防火墙 |
| `sage-architecture-rules` | 是 | `apps/sage-shell/src` 的层归属、依赖方向（含 type-only 与指名接缝）、文件级值导入环、规范原语唯一定义、Host 运行时闭包与 `HOST_LIB_FILES` 对账；既有违规为只减不增的豁免（[ADR-0549](adr/ADR-0549.md)、[ADR-0550](adr/ADR-0550.md)） |
| `sage-route-authority` | 是 | 全部 `/.sage/*` route（唯一路径分母以 `scripts/gates/sage-route-authority.mjs` 的 `EXPECTED_ROUTES` 现值为准，不在本表复述）与 checked-in authority matrix 对钉；method/classification/provider/准入 source fact 和 mutation 负控防止 read/effect 或 local-system route 协调漂移（[ADR-0270](adr/ADR-0270.md)） |
| `sage-sanbao-state-matrix` | 是 | Sanbao pin 下 59 组/237 状态逐行校验 UI、Application Service、Host、Electron、视觉五维；Pages、prototype observation、fixture、ignored candidate 与 DMG 都不能把行伪升为 integrated（[ADR-0269](adr/ADR-0269.md)） |
| `sage-progress-taxonomy` | 是 | 产品进度分类台账 `docs/specs/sage-product-progress-taxonomy.json` 逐行对钉 |
| `sage-packaging-contracts` + `sage-packaging-contract-manifest` | 是 | `packaging-sage/` pure 层契约套件与 manifest 分层清单（platform/input/live 不进 quick gate） |
| `sage-release-evidence` | 是 | Git 跟踪且与 index 一致的发布证据、三处记录摘要与提交祖先关系核对；不重新读取 DMG 字节，不证明公开发布资格 |
| `sage-release-worktree-clean` | strict-only | 发布前工作树干净见证，仅 `--mode full --require-no-skip` 运行 |
| `sage-idle-render` | strict-only | 空闲渲染探针，仅 full/strict 射程 |
| `sage-profile-normalization` | 是 | profile 归一化契约 |
| `sage-service-consumption` | 是 | host 服务消费登记与扫描对账 |
| `sage-hook-order` | 是 | Electron 主进程 hook 顺序契约 |
| `sage-policy-grant-reconcile` | 是 | 授权表 operation 与实现对账（表内 60 条） |
| `sage-base-path-hygiene` | 是 | 动态仓根与 packaging 路径卫生 |
| `sage-assets-generated` | 是 | 生成资产与源一致性 |
| `sage-manual-storage-claims` | 是 | 用户手册 `[可用]` 的 `$SAGE_ROOT` 存储路径必须有 sage-shell 源码实现证据 |
| `expert-registry-bundles` | 是 | 53 席专家注册表与核心技能包纯函数派生一致性校验及反向自测（[ADR-0431](adr/ADR-0431.md)） |
| `stitch-surface-alignment` | 是 | 壳层文件对照 Stitch SageOS 契约：导航定序、禁止词、Page 联合与首页必备词 |
| `node-interpreter` | 是 | 子进程一律走 `scripts/lib/real-node.mjs`，339 个开发脚本已扫 |
| `gitignore-whitelist` | 是 | 白名单条目必须指向真实路径，禁止幽灵条目（ADR-0013） |
| `adr-index` / `adr-note-links` / `adr-agent-records` | 是 | ADR 编号连续、索引一致、决策块可机读（ADR-0015） |
| `docs-link-integrity` / `loop-command-paths` | 是 | 文档相对链接可达；文档中命令路径必须对应真实脚本 |
| `pitfalls-playbook` | 是 | 复发故障总账结构与机制真实性（每条必须点名真实 `gate:`/`script:`） |
| `gate-result-selftest` / `sage-gate-scope-selftest` 等基础设施自检 | 是 | runner 自检、scope allowlist、CI workflow、probe 边界等仪器自身的反向验证 |

退出码：`0` 当前 scope 全部通过 · `1` 当前 scope 存在失败校验 · `2` 用法错误。`--list` 只输出当前 scope 的校验项名称。
跳过（skip）是**第三态**：日常模式下不改变退出码，但汇总行会独立成句地点名「未核对 N 项（不是通过）」；
**Sage 发布前那一次运行**用 `pnpm run gate:strict`（= Sage full + `--require-no-skip`），skip 计为非零退出（P-17 / ADR-0148）。

## 1. DSH 基座事实（Sage 产品线当前运行时 = deepseek-harness 0.2.2-rc.5（seed/壳 devDeps 同版，见 `apps/sage-shell/seed/package.json` 与 `vendor/dsh-desktop.pin`，[ADR-0192](adr/ADR-0192.md)）；legacy 发行线已退役，LUTE 2.5.0 = DSH 2.0.10 / runtime 0.1.5-rc.2 仅作历史记录；生产机现状**未核实**）

> **退役标记（2026-11-14，Tier E）**：下文 blockquote 内引用的 `packaging/`、`dsh-patches/`、
> `packages/` 旧插件路径均已删除，仅作历史观察保留；括号内链接如失效按历史记录对待。
>
> 2026-09-21 历史观察（深度分析 TOP20 · DA-05；CLEAN-02A 前）：发行线已到 **LUTE 2.5.0**——
> 当时由 `packaging/release/2.5.0/VERSION` 读得 `DSH_BASELINE=2.0.10 / DSH_RUNTIME=0.1.5-rc.2`；
> CLEAN-02A 已移除活动仓中的历史 release 副本，当前恢复证据与校验边界见
> [本机活动仓基线](notes/implemented/process/2026-09-27-local-active-repository-baseline.md)。
> （2026-09-18 发布）；源码 pin 见 `vendor/dsh-desktop.pin`（`upstream-tag: v2.0.10` /
> `lute-branch: lute-v2.0.10`，checked-at 2026-09-17）。该窗口 **38 个补丁锚点全量重锚**
> （`verify-patches-v2.sh` 38 锚 ALL VERIFIED；登记簿
> `dsh-patches/patches-manifest-v3.md`），打包形态从 ASAR 改目录、
> 运行时 0.1.5-rc.2 物化 270/270（CHANGELOG 2.5.0）。
> **生产机（2026-09-10 观察为 2.0.4/alpha.1 的那台）现状未核实**（DA-12）：本仓与本研究机都没有
> 到那台机器的读数通道（无 SSH/远程面），按 P-01 写「未验证」而不是「应该升了」——拿到读数前
> 本行不做出货级断言；升级计划与滞留差异见 [research/09](research/09-audit-architecture.md) C 类与
> [research/10](research/10-debt-solution.md) 段 C。
> 旧的 2026-09-10 快照保留为历史引用：发行线 2.0.0 = DSH 2.0.5 / runtime 0.1.2-rc.1、35 补丁重锚、
> smoke 37/37。
> Sage 线的换装读数（隔离 materialize/smoke/overlay 探针、冻结 golden 重算）见 [ADR-0192](adr/ADR-0192.md)、[ADR-0193](adr/ADR-0193.md) 与其 Notes；协议帧常量自 2026-10-02 起冻结归 Sage（`sage-shell-pin`）。

- Skill 契约：`name` 必须英文 kebab（加载与运行时双重校验）；目录一层扫描；`.system` 跳过；frontmatter 首行必须是且仅是一个 `---`（重复 `---` 会静默忽略技能，见诊断案例 12）。
- 插件：`dsh.bundle` + profile `file:` 硬链接安装；bundles 列表注册。
- 设置页：`settings.section` Slot（id/order/label/locale）。Settings Shell 只有在 ARIA/DOM parser 唯一确认
  panel 后才添加 `data-dsh-settings-shell-root`，所有二开样式只消费该 marker；实况几何按
  [ADR-0098](adr/ADR-0098.md) 使用与目标控件不相交的 upstream 锚校准。
- 输入区：`conversation.input.*` / `sidebar.footer.action` / `shell.overlay`（ownerProps 以实测为准——历史教训：root 级 slot 无 inputActions）。
- 工具：`ctx.tools.register(defineTool(...))`；工具名 DeepSeek 契约（≤64 字符、[A-Za-z0-9_-]）；MCP 宿主直挂 `dsh-mcp-client`（ctx.plugin），工具名 `mcp__<server>__<raw>`（连字符原样保留）。
- 凭证：credentials 服务（resolve/set/describe），页面不回显；文件类配置 0600。
- 生效语义：宿主变更=重启；客户端变更=刷新；技能文件=watcher 热载；**MCP 挂载在宿主启动时解析凭据（token 必须先于重启写入凭据库）**。
- 同步语义：profile 副本同步一律 tmp+mv 原子替换（`cat >` 遇硬链接会双杀两文件）。**`file:` 依赖的副本是安装时刻的硬链接快照——安装之后新增的文件不会自动进去**，必须按 `files` 清单补（漏补的症状是「功能静默不生效 + 日志一句 warn」，2026-09-11 的 preset lint 全失效即此因）。
- **可选服务的读法**：`ctx.get(name, false)` 读不到就是 `undefined`（正常态）；**属性读 `ctx.<name>` 对未 inject 的服务会抛** `cannot get property "…" without inject`（cordis 的代理陷阱）。所以「可选」的判据一律包保护，且失败态按**最保守结论**走——栅栏读不到配对服务 = 拒绝，不是放行（[ADR-0038](adr/ADR-0038.md)；2026-09-12 实测：共享栅栏在生产里因此抛异常，被 webserver 兜成 400，其 `403` 分支不可达）。

## 2. 红线（改动前必读）

> 适用范围：本节约束 harness 基座与 vendor 参照系层面的改动。指向已删 legacy UI/补丁面的条目（第 5 条补丁锚点、第 7 条官方 UI 改写锚）仅作历史记录，Sage 产品面不再消费对应机制。

1. 只用内置 alpha SDK（@deepseek-ai/*），不引入 npm 发布线（防双实例）。
2. 不碰壳内 UI 的 shadows-shipped-ui slot（替换风险）。
3. 凭证永不落仓库/日志/模型上下文；子进程环境经凭证擦洗。
4. 编辑工具会打破 file: 硬链接 inode——改后必须 tmp+mv 同步 profile。
5. 补丁（patch-cn-slash 等）锚点为精确原文，restore 会回滚全部补丁。
6. MCP 工具模型侧描述不可覆写（dsh-mcp-client 无钩子）——业务中文层走「技能速查表」桥接（宿主 ensure*Skill 幂等写入）。
7. **官方 UI 改写锚禁止钉哈希**：有足够公开 ARIA/DOM 语义时，由唯一 parser 确认节点后添加二开
   marker，CSS 只消费 marker（Settings 见 [ADR-0098](adr/ADR-0098.md)）；没有足够公开语义、必须命中
   私有 CSS 节点时，按 [ADR-0019](adr/ADR-0019.md) 在运行时用官方样式标签的包路径锚
   `style[data-plugin-css="<包路径>/<模块>.module.css"]` 加模块局部名负向断言算出完整类名。两条路径都
   禁止把 CSS-module 哈希前缀写进产品代码或测试断言，解析失败必须自报并降级，不能静默失效。

## 3. 模块地图

legacy 产品线（万物互联、出海技能体系、岗位 Preset 体系及其 `packages/` 实现）已随
Tier E 于 2026-11-14 删除，本节原模块地图整体退役；决策与形态记录保留在
`docs/adr/`、`docs/notes/` 与 `docs/research/`。

当前活动面：

- 产品壳与宿主：`apps/sage-shell/`（Electron 主进程、Capability Adapter、profile 装配；分层见下表）
- 内测打包：`packaging-sage/`（produce-inputs → assemble → sign-local → dmg → verify）
- 门禁与脚本：`scripts/gate.mjs` + `scripts/gates/`（Sage-only 注册表）
- 治理资产：`assets/`（figma 参照、experts 源数据）、`docs/`（ADR/notes/specs/plans）
- vendor 参照：`vendor/dsh-desktop/`（只读基座）、`vendor/sanbao-prototype/`（Sanbao 矩阵来源）

### 3.1 `apps/sage-shell/src` 分层

依赖方向的唯一事实源是 `scripts/gates/sage-architecture-rules.mjs` 的 `LAYER_RULES`（[ADR-0549](adr/ADR-0549.md)）；本表只写职责与运行位置，不复述方向表。主链路：renderer → `/.sage/*` 合同 → appservice → main 的 provider → host 桥 / 本地数据根。

| 层 | 路径 | 职责 | 运行位置 |
| --- | --- | --- | --- |
| base | `src/base/` | 零外部依赖的语言级原语；只可 import 本层（[ADR-0563](adr/ADR-0563.md)） | 全部 |
| protocol | `src/protocol.ts` | 壳与 Host 子进程之间的版本化控制消息与帧协议 | main、host |
| domain | `src/domain/` | 经营事项状态机与编解码、协作对象、上游包身份常量 | 全部 |
| security | `src/security/` | 身份策略、Capability Registry、兼容矩阵、外部能力证据的判定内核；OIDC 协议原语 | main |
| profile | `src/profile/` | Sage 数据根路径、profile 物化与代际、运行时制品 attestation、沙箱 profile 生成、基座 pin 兼容判定、trial 根标记 | main、host、打包脚本 |
| persistence | `src/persistence/` | 事项事件库、协作库、兼容评估证据库 | main |
| host | `src/host/` | Cordis Host 子进程：启动 profile、受控方法桥端点、审批与澄清中继、沙箱 provider；唯一允许读 Cordis 服务的源码树（[ADR-0198](adr/ADR-0198.md)） | host 子进程 |
| product | `src/product/`（不含 `app/`） | renderer 与 main 共用的产品合同与业务逻辑：`/.sage/*` 路径常量、视图状态 schema、主题 token、品牌与字体、生成的专家与市场注册表；`experts/`（技能包、SOP 目录、工具策略）、`commerce/`（跨境电商规则引擎）、`models/`（中转站与模型路由引擎） | main、renderer |
| appservice | `src/appservice/` | Application Service：`/.sage/*` 路由骨架、DTO 合同、准入内核、命令管线、unavailable-first 组合 | main |
| renderer | `src/product/app/` | Sage 自有 React 界面；只经 `/.sage/*` 合同取数；不被 main 依赖（[ADR-0556](adr/ADR-0556.md)）；`desktop/` 的业务文件住模块子目录，见 3.1.1 | Electron renderer |
| main | `src/main/` | Electron 主进程：窗口与启动、Host 进程管理、Application Service 的 provider 接线、本地 store、会话通道与各产品能力；业务文件住模块子目录，见 3.1.1 | Electron main |

### 3.1.1 `main/` 与 `desktop/` 的模块目录

模块目录名与允许留在顶层的文件名单的唯一事实源是 `scripts/gates/sage-architecture-rules.mjs` 的 `MODULE_ROSTERS`（[ADR-0560](adr/ADR-0560.md)）；本表只写职责。新文件必须放进一个模块目录；顶层只留组合根、接线、入口与跨模块共用件。

| 模块 | `src/main/` 里的职责 | `src/product/app/desktop/` 里的职责 |
| --- | --- | --- |
| （顶层） | `index.ts` 组合根、`app-service*` 与 `main-*` 接线、本地系统 runner、进程入口（MCP server、preload）、共用存储原语 | `main.tsx` 入口、`page.tsx` 页面壳、首页与侧栏壳、样式表、跨模块动作 |
| `shell/` | 窗口、启动序、进程环境、Sanbao surface | — |
| `runtime/` | Host 运行时与进程、运行时清单、代际、兼容 publication | — |
| `authority/` | 身份、授权、组织策略、OIDC、trial、凭证 | — |
| `session/` | 会话通道、提示准入链、审批、澄清、计划、排程、队列与会话旁的 store | 会话视图、任务、计划、运行记录、产物与验收 |
| `matter/` | 活跃事项、草稿托管、验收、产物、复核 | 事项页、事项动作、新建事项 |
| `workspace/` | 工作区采纳、文件、变更、规则 | 工作区页与规则 |
| `inbox/`、`notification/` | 消息渠道、投递、通知 | 消息与通知页 |
| `memory/`、`knowledge/` | 记忆、知识库、图谱、进化提案、Playbook | 协作、知识、图谱、搜索、监测 |
| `extensions/`、`market/` | 插件、技能、MCP、专家目录、市场 | 扩展目录、插件、MCP、预设技能、市场 |
| `commerce/` | 电商算子、计费、领域数据 | — |
| `domain/` | 自动化与领域能力的来源与引擎 | — |
| `source/` | 来源准入与选取 | — |
| `settings/` | 设备设置、模型配置、读数、诊断 | 设置各页、模型路由、用量与计费、引导 |
| `observability/` | 运行日志、监控、遥测、路由指标 | — |
| `composer/` | — | 输入区、附件、编辑草稿、参数、快速开始 |
| `experts/` | — | 专家、团队、编排 |
| `automation/` | — | 自动化表单与运行面板 |
| `client/` | — | `/.sage/*` 请求客户端与读数解析 |
| `ui/` | — | 跨模块的界面原语与文案工具 |

### 3.2 结构图

图面由 Mermaid 承载，放在 `docs/diagrams/`，本页只给入口不复述内容：

- [Sage 组件级架构图](diagrams/sage-architecture-components.md)：运行拓扑、`LAYER_RULES` 依赖方向、写路径准入链、治理与出货面。
- [Sage 功能地图与模块映射](diagrams/sage-product-capabilities.md)：能力域地图、首单黄金路径、能力域到模块与路由段的映射。

两张图的数字均为 2026-12-11 实测读数。源文件与本页冲突时以源文件为准。
