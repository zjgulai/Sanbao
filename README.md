# Sage

**Sage 是面向跨境电商经营的桌面 AgenticOS。** 它把经营事项、智能协作、本地资料和垂类业务能力放进同一个桌面工作台，让团队从「提出目标」走到「审查交付物」。

当前产品运行于 **macOS Apple Silicon（`arm64`）**。出货版本、签名与公证配置以 [`packaging-sage/product.json`](packaging-sage/product.json) 为唯一机器可读来源。

| 项目 | 当前事实 |
| --- | --- |
| 产品形态 | Electron 桌面应用 + 内嵌 Host 子进程 |
| 产品配置版本 | `0.4.4` / build `1`（正式双公证 GA） |
| 运行平台 | macOS `arm64` |
| 数据根 | `$SAGE_ROOT`，默认 `~/Library/Application Support/Sage` |
| 源码许可 | [MIT](LICENSE) |
| 仓库 | [`zjgulai/Sanbao`](https://github.com/zjgulai/Sanbao) |

## 业务价值与使用场景

Sage 面向需要同时处理商品、供应链、营销、财务和合规的跨境电商团队。它把分散在聊天、表格、文档和本地文件夹中的工作组织成可追踪的**经营事项**，再由 AI 专家和确定性业务工具协助执行。

| 使用者 | Sage 解决的问题 | 获得的交付物 |
| --- | --- | --- |
| 运营与增长团队 | 将竞品资料、产品目标和营销动作放进同一事项，减少上下文反复搬运 | 分析结论、执行计划、Listing 与素材草稿 |
| 采购与供应链团队 | 统一保存供应商资料、报价和箱规数据，并用确定性计算复核成本 | 阶梯报价、材积重与运费测算、毛利核算 |
| 财务与合规团队 | 将财务口径、合规检查和人工审批留在可审计流程中 | 毛利与保本 ROAS 表、合规风险清单、审批记录 |
| 团队负责人 | 按目标、责任角色和交付结果分派工作，随时查看待办与产物 | 事项看板、计划进度、文件修改稿与回写记录 |
| 知识负责人 | 将确认有效的规则、模板和历史资料沉淀到本地知识库 | 可检索知识、可复用模板、带引用的检索结果 |

一次典型工作流：

1. 接入本机业务文件夹并创建经营事项。
2. 绑定目标、交付结果、责任角色和工作区。
3. 选择跨境专家、技能、模型和必要的连接器。
4. 查看执行过程，处理审批或澄清。
5. 审查文件修改稿，确认后原子回写源文件。
6. 将确认有效的结果沉淀到知识中心。

完整产品定义见 [Sage 用户手册](docs/product/product-manual-sage-user-guide-and-closure-roadmap-stable.md)。

桌面左侧栏「工作」分组固定为「工作流 → 进行中 → 收件 → 成果」；「资源」分组固定为「专家 → 知识中心 → 扩展 → 自动化」。工作流置顶，智能体归口「专家」，不再作为扩展页签。

## 核心能力与产品边界

### 核心能力

| 能力 | 当前用途 |
| --- | --- |
| 经营事项 | 以目标、交付结果和责任角色管理业务工作 |
| Agent 会话 | 流式对话、计划、审批、澄清、侧聊与执行记录 |
| 跨境专家 | 53 位岗位专家与三步标准交付模板 |
| 垂类技能 | 94 份内置跨境技能（SKILL.md）与 53 席标准岗位专家，可按事项挂载 |
| 确定性核算 | 毛利与保本 ROAS、头程材积重、Listing 合规、1688 阶梯报价 |
| 本地知识库 | 六层归属：我的 → 组织 → 业务域 → 业务场景 → 公司 → Sage 知识包；本地资料登记、检索、引用与章节结构智能索引 |
| 文件修改稿 | 基于文件版本生成 Diff（含 `.xlsx` 单元格级对比），经确认后原子回写 |
| 扩展与连接器 | 市场 / 扩展包 / 连接器 / 技能；智能体归口专家目录，扩展分类不再保留「插件」页签 |
| 数据与安全 | 本地数据根、OS 凭证加密、身份与授权校验、诊断导出 |

### 明确边界

| Sage 当前是什么 | Sage 当前不是什么 |
| --- | --- |
| 单机 macOS 桌面工作台 | 浏览器-only SaaS |
| 本机优先的数据与执行环境 | 多租户服务端平台 |
| 可连接模型与外部工具 | 内置所有模型和所有业务系统 |
| Electron + Host 进程架构 | 容器编排平台 |
| 运行时保持解包，保留原生模块可见性 | 自定义 ASAR 发行格式 |
| 经营事项与文件交付闭环 | 通用聊天记录堆叠 |

产品架构与数据边界见 [docs/architecture.md](docs/architecture.md)。身份与安全决策见 [ADR-0164](docs/adr/ADR-0164.md)。

## 产品展示

![Sage 桌面工作台](assets/sage-reference/screenshots/2026-11-27-br52-native-scope/br52-frozen-app-signed-in.png)

*Sage 已登录桌面首屏。图片来源：仓内界面验收资产。*

更多界面验收记录见 [docs/design-loop/](docs/design-loop/)。

## 工作原理与仓库结构

Sage 由三层组成：

1. **Electron main**：负责窗口、身份、凭证、路由、权限和数据根。
2. **内嵌 Host 子进程**：提供 Agent runtime、工具执行和插件能力。
3. **React renderer**：通过 `dsh-app://app` 加载产品界面，只消费 main 暴露的受控路由。

```mermaid
flowchart LR
    UI[React renderer] -->|受控路由| MAIN[Electron main]
    MAIN -->|身份 / 授权 / 数据根| LOCAL[本地 Sage 数据根]
    MAIN -->|子进程通道| HOST[Host runtime]
    HOST -->|模型 / 工具 / MCP| EXT[外部能力]
    MAIN -->|safeStorage| OS[macOS 钥匙串]
```

| 目录 | 职责 |
| --- | --- |
| `apps/sage-shell/` | Sage 产品壳、main、renderer、Host 集成、领域模型与测试 |
| `packaging-sage/` | Sage 唯一打包命名空间；构建、签名、公证、DMG 与验收 |
| `scripts/` | BASE 门禁、评测、验收与维护工具 |
| `docs/` | 架构地图、ADR、决策记录、规格、票据与用户手册 |
| `assets/` | 图标、字体与界面验收资产 |
| `vendor/dsh-desktop/` | pin 的只读 Harness 参照；不拥有 Sage 产品 UI |
| `release/` | 历史已发货制品清单，不代表 Sage 当前发布状态 |

运行架构详见 [架构地图](docs/architecture.md)。打包结构详见 [packaging-sage README](packaging-sage/README.md)。

## 快速开始

### 环境要求

| 依赖 | 要求 |
| --- | --- |
| 操作系统 | macOS |
| 架构 | Apple Silicon / `arm64` |
| Node.js | `^22.19.0 || >=24.0.0` |
| pnpm | `11.8.0` |
| 模型 | 至少配置一个可用的模型提供方 |

### 从源码运行

```bash
git clone https://github.com/zjgulai/Sanbao.git
cd Sanbao
pnpm install
cd apps/sage-shell
pnpm dev
```

开发模式会构建 TypeScript 与 renderer，然后启动 Electron。首次使用需要在应用内配置模型与账号。

### 使用打包版

正式版本 `0.4.4` 面向 macOS Apple Silicon（`arm64`），已完成 Developer ID 签名与 Apple 双公证装订。安装包为 `Sage-0.4.4-arm64.dmg`，自动更新包为 `Sage-0.4.4-mac.zip` 与 `latest-mac.json`。

- [官方下载页](https://sagegogo.com/pages/download.html)
- [自动更新源](https://sagegogo.com/releases/latest-mac.json)

历史 Releases 中的 DSH/LUTE 附件不属于 Sage 安装包。维护者的构建与验收入口见 [packaging-sage README](packaging-sage/README.md)。

## 开发与验收

| 命令 | 用途 |
| --- | --- |
| `pnpm run gate` | 提交前 Sage BASE 快速门禁 |
| `pnpm run gate:full` | 推送前 Sage BASE 完整门禁与评测报告 |
| `pnpm run gate:strict` | 完整门禁，并要求无 skip |
| `pnpm run gate:list` | 列出当前 scope 的真实门禁射程 |
| `pnpm run test:gate` | 运行门禁自身的反向测试 |
| `cd apps/sage-shell && pnpm typecheck` | TypeScript 类型检查 |
| `cd apps/sage-shell && pnpm test` | 运行 Sage Shell 测试 |

仓库规则见 [AGENTS.md](AGENTS.md)。门禁契约见 [docs/architecture.md](docs/architecture.md) 第 0 节。

## 数据与安全

| 对象 | 存储与保护方式 |
| --- | --- |
| 业务数据根 | 默认 `~/Library/Application Support/Sage`，可通过 `$SAGE_ROOT` 指定 |
| 本地配置与记录 | Sage-owned JSON 文件，目录 `0700`、文件 `0600`，原子写 |
| 凭证 | Electron `safeStorage` 与 main-owned vault；不进入 renderer、日志或事件账本 |
| 身份 | 统一云端账号（OIDC Authorization Code + PKCE / Desktop Bearer）与本地离线主权只读会话 |
| 业务事件与召回索引 | SQLite 仅用于业务事件账本和评测召回索引 |
| 文件回写 | 基于版本生成修改稿，用户确认后原子替换 |
| 生产数据根 | 打包版启用启动根封印与解封核验 |

安全决策与未完成边界见 [身份与数据治理记录](docs/notes/proposed/architecture/2026-09-28-real-identity-and-authority-data-governance.md)、[ADR-0543](docs/adr/ADR-0543.md) 和 [ADR-0645](docs/adr/ADR-0645.md)。

不要在 Issue、PR、日志或文档中写入 API Key、refresh token、`.p8` 内容或其他凭证。

## 发布状态与版本策略

| 层面 | 当前事实 |
| --- | --- |
| 产品配置版本 | `0.4.4` / build `1`（正式双公证 GA） |
| 唯一版本源 | [`packaging-sage/product.json`](packaging-sage/product.json) |
| 签名配置 | Developer ID（`KUCMBTLGS8`）+ hardened runtime；已签名验证 |
| 公证配置 | `signing.notarized: true`；`.app` 与 `.dmg` 均已通过 Apple 双公证并装订 |
| 正式安装包 | `Sage-0.4.4-arm64.dmg` |
| 正式更新包 | `Sage-0.4.4-mac.zip` + `latest-mac.json` |
| 分发入口 | [官方下载页](https://sagegogo.com/pages/download.html) / [自动更新源](https://sagegogo.com/releases/latest-mac.json) |

根包的 `2.0.0` 是仓库工程版本。`apps/sage-shell/package.json` 的壳包版本与出货版本同步。出货版本以 `packaging-sage/product.json` 为准。

公证发布证据见 [0.4.4 公证发布记录](docs/notes/implemented/packaging/2027-01-02-sage-0-4-4-native-workflow-ui-notarized-ga-release.md)、[0.4.3 公证发布记录](docs/notes/implemented/packaging/2027-01-01-sage-0-4-3-d72-revocation-notarized-ga-release.md)、[0.4.2 公证发布记录](docs/notes/implemented/packaging/2027-01-01-sage-0-4-2-epoch16-notarized-ga-release.md)、[0.4.1 公证发布记录](docs/notes/implemented/packaging/2026-12-29-sage-0-4-1-atelier3-notarized-ga-release.md)、[0.4.0 公证发布记录](docs/notes/implemented/packaging/2026-12-28-sage-0-4-0-atelier3-notarized-ga-release.md)、[0.3.5 公证发布记录](docs/notes/implemented/packaging/2026-12-26-sage-0-3-5-notarized-ga-release.md)、[0.3.4 公证发布记录](docs/notes/implemented/packaging/2026-12-26-sage-0-3-4-notarized-ga-release.md)、[0.3.2 公证发布记录](docs/notes/implemented/packaging/2026-12-25-sage-0-3-2-notarized-ga-and-appui-closure.md)、[0.3.1 公证发布记录](docs/notes/implemented/packaging/2026-12-24-sage-0-3-1-notarized-ga-release.md)、[0.3.0 公证发布记录](docs/notes/implemented/packaging/2026-12-23-sage-0-3-0-notarized-ga-release.md)、[0.2.11 公证发布记录](docs/notes/implemented/packaging/2026-12-19-sage-0-2-11-notarized-release-and-dmg06-evidence.md) 与 [0.2.10 发布记录](docs/notes/implemented/packaging/2026-12-15-sage-0-2-10-root-gate-o-criteria-packaging.md)。

## 路线图、贡献方式与 License

### 当前重点

| 方向 | 目标 |
| --- | --- |
| 端云深度协同 | 打通桌面事项与云端账本、Store 工作流及 AccessPlan 的真实账号、订单与生产环境验收（Wave 2） |
| 多岗位技能扩充 | 在 53 席岗位专家与 94 份内置跨境技能之上扩充多岗位技能与评测基线，保持按事项挂载与证据可核 |
| 企业工作区治理 | 补齐多计费主体、企业工作区授权与组织策略的一致性治理、审计与最小权限边界 |
| 知识与检索 | 补齐知识条目管理、真实文档计数与六层知识权限检索体验 |
| 发布与更新 | 维护 v0.4.x 公证发布、官方下载页与 SHA-256 防篡改自动更新源 |

执行票据见 [后端闭环票据](docs/plans/2026-12-07-backend-closure-knowledge-rag-tickets.md) 和 [用户手册路线图](docs/product/product-manual-sage-user-guide-and-closure-roadmap-stable.md)。

### 贡献方式

1. 先检查现有 Issue、ADR 和票据，避免重复决策。
2. 小步提交，遵循 Conventional Commits。
3. 非机械改动同时提交决策 Note 与 ADR。
4. 提交前运行相关测试与 `pnpm run gate`。
5. 推送前运行 `pnpm run gate:full`。
6. PR 中说明变更、证据、未验证项和回退方式。

### 历史资料

旧 DSH/LUTE 产品线已退役。历史安装说明和旧发布附件不代表 Sage 当前状态。相关边界见 [Tier E 退役记录](docs/notes/implemented/process/2026-11-14-tier-e2b-legacy-scripts-retirement.md)。

### License

Sage 源码采用 [MIT License](LICENSE)。第三方组件与其许可证见 [THIRD_PARTY_NOTICES.md](apps/sage-shell/THIRD_PARTY_NOTICES.md)。
