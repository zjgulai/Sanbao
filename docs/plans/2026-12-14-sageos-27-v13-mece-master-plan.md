---
title: SageOS 2.7 × 单期全量规划 v1.3 四象限 MECE 复核总控方案与 Wave S7 长程执行编排（Master Plan）
doc_type: architecture
module: architecture
topic: sageos-27-v13-mece-master-plan
status: proposed
created: 2026-12-14
updated: 2026-12-14
owner: self
source: human+ai
---

# SageOS 2.7 × 单期全量规划 v1.3 四象限 MECE 复核总控方案与 Wave S7 长程执行编排

- **受控决策**：[ADR-0659](../adr/ADR-0659.md)（[Note](../notes/proposed/architecture/2026-12-14-sageos-27-v13-mece-reconciliation-and-wave-s7.md)）
- **配套规格**：[to-spec · 全栈技术规格书](../specs/2026-12-14-sageos-27-v13-full-alignment-spec.md)
- **执行票据**：[to-ticket · Wave S7 分波次原子票据矩阵](2026-12-14-sageos-27-v13-wave-s7-execution-tickets.md)
- **前序锚点**：分支 `feat/wave0-foundation`，基线提交 `cabde970913f0323456b635f59d2072cffa3d5bd`
- **真源输入（仓外只读）**：
  1. `sage_evo_v5/stitch_sageos/`（3 份 `.md` 真源规范 + `133` 份 `code.html`，共 270 个条目）
  2. `sage_evo_v5/ui_evo_task/`（`01-MASTER-PLAN`、`02-ADR-0652` 草案、`03-SPEC`、`04-TICKETS`）
  3. `sage_evo_v5/规划_单期全量开发_扩展体系工作流知识库_v1.3.html`（30 个工作包 `WP0–WP29` 共 225 项、`X1–X20` 修订单、`A1–A20 / V1–V30`）

---

## §1 审计背景与实测基线快照（截至 `cabde9709`）

截至提交 `cabde9709`，`Wave S1–S6` 已完成 Stitch SageOS 2.7 壳层主干替换与实壳视觉巡检：

1. **已完成波次清单**：`Wave S5A`（`b851120c2`）→ `Wave S5B`（`001b6f816`）→ `Wave S5C-1`（`f4d17f8bd`）→ `Wave S5C-2`（`0e229807a`）→ `Wave S5D`（`8da844484`）→ `Wave S6`（`6494e0921` & `cabde9709`）。
2. **已验证质量基线**：
   - Electron CDP 实壳遍历 `10` 主题表面 × `3` 视口（`1280×840`、`1024×768`、`800×640`）× `11` 顶级页面 + `15` 设置子页（`800×640`），横向溢出 `overflowPx = 0`，运行时异常 `0`，控制台错误 `0`。
   - `pnpm run test:gate` 通过（`483 pass, 2 skipped, 0 fail`）。
   - `pnpm run gate:strict` 通过 **68/68**（`objects: 1070/1070, skipped=0, failed=0`，含 `sage-release-worktree-clean` 与 60s `sage-idle-render` `productFrames=0`）。
   - 主仓产出 `apps/sage-shell/lib/main/desktop-bundle.js` 实测 `2,889,007` 字节（距 `3,600,000` 字节红线尚余 `710,993` 字节）。

---

## §2 原 5 个波次（`Wave S5A–S6`）对四象限诊断的逐项核销与残余复核

本节对先前四象限盘点的全部条目在 `cabde9709` 源码上进行逐项核销，区分「已彻底闭合」与「局部未收口/受 `v1.3` 新增口径影响」。

### 2.1 四象限覆盖率总账（截至 `cabde9709`）

| 象限 | 定义 | 原盘点总量 | `Wave S5A–S6` 已闭环 | 残余未闭环 / `v1.3` 新增缺口 | 遗漏编号 |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **象限一** | `133 UI 有，Sage 没有` | 5 屏 + 10 本地子功能 | **14 项**（`01b`、`32b_6`、`65`、`69`、`70`、`71`、`72`、`74`、`77`、`78`、`a13`、`79–81` 诚实门控、工作流 5 卡片） | **1 项局部未对齐**：工作流目录未按 `v1.3` 10 类全列与细分/平台筛选对齐 | `GAP-02` |
| **象限二** | `133 UI 有，Sage 有` | 118 桌面屏 + 10 参考/归档 | **113 桌面屏 + 10 参考/归档** | **15 项业务口径/入口缺口**：工作流分类、市场官方源去 `来源` 页签与去确认弹窗、专家「常参与场景/工作台」、知识第 4 层改名与 A3 词表 | `GAP-02`、`GAP-03`、`GAP-04`、`GAP-05`、`GAP-07` |
| **象限三** | `133 UI 没有，Sage 没有` | 6 类系统级空白与新需求 | **4 项**（10×3 CDP、通用 Diff 保持 KISS、`computer-use` 门控、云商务诚实门控、严禁擅改 DMG 流程） | **3 项本地可建空白**：①《经营场景对应表》真源（`WP29`）；② 四类对象接入标准与 Store 放行守卫（`WP20`）；③ 全仓英文包 `i18n.english-pack`（原定 `S5D` 仅完成 16/49 文件） | `GAP-01`、`GAP-06`、`GAP-08` |
| **象限四** | `133 UI 没有，Sage 有` | 18 个 Sage 独有界面 | **11 个完整升级** | **7 处残余未收口**：2 处仍用 `<input type="checkbox">`（`settings-sandbox-companions-pane.tsx`、`schedule-panel.tsx`）；5 个面板 `S5D` 未完整重排/去内联样式/接 `useDesktopCopy()`（`inbox-triage-and-funnel.tsx`、`session-history-banner.tsx`、`expert-teams-page.tsx`、`external-kb-scope-edit.tsx`、`appearance-live-preview.tsx`）；17/18 未接入 `useDesktopCopy()` | `GAP-08` |

### 2.2 源码级实证清单（8 项 MECE 残余与增量缺口）

1. **`GAP-01`（`WP29.1–29.4, 29.6–29.8` / `X15`）**：[evo-registry.ts](../../apps/sage-shell/src/domain/evo-registry.ts) 中 `STORE_BUSINESS_SCENARIOS` 仍为空名单占位且 `hideEmptyCategories: true`，缺少 `10 类 × 52 细分 × 15 平台标签 × 中英名 × 专家映射` 单一真源。
2. **`GAP-02`（`WP1.4–1.7` / `WP19.4–19.5` / `X6` / `X17`）**：[workflows-pane.tsx](../../apps/sage-shell/src/product/app/desktop/extensions/workflows-pane.tsx) 硬编码 `合规与风控`、`视觉与内容创作`、`广告与流量增长` 非标准分类，未实现 10 类全列（空类显示 `即将开放 · 和专家一起做`）、二级细分与平台筛选，未纳入 Store 完整工作流与 VOC 双形态。
3. **`GAP-03`（`WP29.5` / `WP11.4` / `X16, X19`）**：App 四处场景入口尚未闭环——`03` 首页（[desktop-home-content.tsx](../../apps/sage-shell/src/product/app/desktop/desktop-home-content.tsx)）无「从一个经营场景开始」；[session-empty-state.tsx](../../apps/sage-shell/src/product/app/desktop/session/session-empty-state.tsx) 仍显示「常用场景示例」；[knowledge-access.ts](../../apps/sage-shell/src/domain/knowledge-access.ts) 与 `knowledge/` 5 个视图对外仍显「业务场景」；`15/15b` 任务列表缺「经营场景 · 细分」标签。
4. **`GAP-04`（`WP6.2–6.8` / `M4`）**：[unified-market-board.tsx](../../apps/sage-shell/src/product/app/desktop/extensions/unified-market-board.tsx) 仍渲染 `['sources', '来源']` 页签与安装确认框并写出 `'扩展 › 插件'`；[plugin-market.tsx](../../apps/sage-shell/src/product/app/desktop/extensions/plugin-market.tsx) 卡片裸露 `{entry.name}` 包名；[extensions-market.tsx](../../apps/sage-shell/src/product/app/desktop/extensions/extensions-market.tsx) 仍保留 `Plugins/Skills/Connectors` 标题与泛办公分类。
5. **`GAP-05`（`WP8.4–8.5` / `WP23` / `WP24.5`）**：[expert-profile-view.tsx](../../apps/sage-shell/src/product/app/desktop/experts/expert-profile-view.tsx) 面包屑仍写「员工资料」，缺「常参与的经营场景」与三大独立工作台（`AD 广告` / `VOC 洞察` / `内容审核`）受控入口；[experts.tsx](../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx) 缺按 10 类经营场景筛选。
6. **`GAP-06`（`WP20.1–20.6, 20.10` / `WP11.10` / `A19`）**：缺少四类对象接入标准（`workflow / expert / automation / extension`）、工作流步骤知识库声明、安装位置自动识别与 Store 放行声明纯函数守卫。
7. **`GAP-07`（`WP13.5` / `X18` / `A3`）**：[gate-ui-terminology.mjs](../../scripts/gates/gate-ui-terminology.mjs) 未拦截场景内部词 `经营流`、`价值流`、`CVS`、`FLOW-`、`SCN-`、`九场景`、`业务场景`。
8. **`GAP-08`（`Wave S5D` 尾项 / `BC-21` / `WP29.4` / `X20`）**：象限四 2 处 checkbox 与 5 个面板残余；[feature-gate.ts](../../apps/sage-shell/src/product/feature-gate.ts) `i18n.english-pack` 仍为 `deferred`，全仓仅 16 个文件走 `useDesktopCopy()`、33 个文件仍静态读取 `DESKTOP_COPY.*`。

---

## §3 `ui_evo_task/` × `规划 v1.3`（`WP0–WP29` + `X1–X20`）× 仓内基线 MECE 衔接矩阵

### 3.1 `ui_evo_task/` 四份外部工程文档与仓内事实冲突消歧表（7 项）

| 冲突域 | `ui_evo_task` 草案口径 | `规划 v1.3` / 仓内真实基线 | `ADR-0659` 唯一裁决 |
| :--- | :--- | :--- | :--- |
| **1. 文档编号与主从** | `02-ADR-0652`（外部草稿） | 仓内已有 `ADR-0652`~`ADR-0658` | 仓内落盘 `ADR-0659` 承接并局部修订 `ADR-0652 D3 / ADR-0656 D3` |
| **2. 源码目录规范** | `03-SPEC` 写 `src/shared/`、`src/domains/` | 仓内实际在 `src/domain/`、`src/main/`、`src/product/app/desktop/`（`sage-architecture-rules`） | **保持仓内既有目录树**，严禁新增顶层目录 |
| **3. 左侧栏「工作」组** | `03-SPEC §1.3` 漏列 `工作流` 与 `成果` | [2026-12-12-stitch-27-surface-contract.json](../specs/2026-12-12-stitch-27-surface-contract.json) 与 `v1.3 X1` 锁定 9 项（工作流置顶无红点） | **严格服从出货壳层契约 9 项拓扑** |
| **4. 扩展市场与来源** | `ui_evo_task` 仅写四标签，未细化去社区源/去弹窗 | `v1.3 WP6.2–6.8` 去 `来源` Tab、去确认框、按 5 扩展点 / 6 系统类 / 10 场景分类 | **卖家 UI 去 `来源` 页签与去弹窗直装**，`main/market/` 保持兼容 |
| **5. `Q4` 契约桩范围** | `03-SPEC` 将知识/Diff/自动化/估算等泛列为 `Q4` 桩 | `cabde9709` 已完整实现 Hybrid RAG v4、Cron/LaunchAgent、CAS 回写、本机估算 | **已实装本地引擎保持真实接线**；仅外部云端（B1/B4）与未部署工作台保持 `Q4` / `FeatureGateNotice` |
| **6. 空场景筛选规则** | `v5_Final` 写 `hideEmptyCategories: true` | `v1.3 Q4 / K17 / X17` 要求工作流 10 类全列、空类显「即将开放 · 和专家一起做」 | **修订 `hideEmptyCategories = false`** |
| **7. VOC 工作流形态** | `v5` 早期写方案 A/B 选一 | `v1.3 M16 / X6` 明确 VOC 两套形态都做 | **桌面目录并行注册两套形态**，未部署执行器显 `准备中` |

### 3.2 `规划 v1.3` 全量 30 个工作包（`WP0–WP29`）MECE 归属矩阵

| WP 区间 | 工作包名称 | 本仓 `Sanbao` 已闭环状态（`cabde9709`） | 本仓 `Wave S7` 收口动作 | 跨仓 / 外部前置或延后口径 |
| :--- | :--- | :--- | :--- | :--- |
| `WP0` | 开工准备与基线 | `0.2–0.3` 已随 `Wave 0–S6` 闭环 | — | `0.4` Amazon 评论源修复属 `data_achieve`；`0.1/0.5` 属 `Sage-2.0 / store` 推送裁决 |
| `WP1` | 导航与工作流页 | `1.1–1.3`、`1.8` 已就位 | **S7B（`T04`）**：`1.4–1.7` 10 类全列、空类「即将开放」、细分/平台筛选、详情结构 | 远端正式报价目录待 `sage-store` 对齐 |
| `WP2` | 用户情绪分析样板 | `A05c` 报价卡与 `A08e` 结果卡已闭环 | **S7B（`T04`）**：补 `2.1` 场景归类至「新品机会与老品改良」；校验 `2.12` 无供应商词 | 远端采集配额与真实扣费 ledger 在 `sage-store` / `data_achieve` |
| `WP3` | 会话卡片与结果页 | `3.1–3.8` 主链路已就位（无台账入口、`3 天申诉`） | —（复检 `3.6` 放宽 90 天文案与双向跳转） | 真实订单扣费回调待云端 |
| `WP4` | 后续动作与律衡复核 | `4.1–4.9` 5 专家接力 + 律衡未复核禁导出已闭环 | — | — |
| `WP5` | 设为定期与自动化 | `5.1–5.8` 默认每月、阈值留空、无单次上限、三路分流已闭环 | — | 定期真实云端工作流执行待云后端 |
| `WP6` | 市场（扩展包/技能/连接器） | `6.1`、`6.4–6.5` 部分就位 | **S7C（`T07`）**：去 `来源` Tab、去安装确认弹窗、隐藏 `dsh-*` 包名、补 5 扩展点 / 6 系统类 / 10 场景分类 | 远端市场签名包发布属云端清单 |
| `WP7` | 扩展管理与连接层 | `7.1–7.5`、`7.8–7.10` 本机存储、多店铺、6 类、无独立 KB 按钮已闭环 | **S7A（`T03`）**：清零残留 `'扩展 › 插件'` 文案 | `7.6–7.7` 真实 Amazon 远端 OAuth/吊销接口待真实开发者凭据验证 |
| `WP8` | 连接引导与专家详情 | `8.1–8.3`、`A07e` 跳转引导、三元组装已闭环 | **S7C（`T08`）**：`8.4`「可访问的工作台」+ `8.5`「常参与的经营场景」+ 面包屑改「专家资料」 | 工作台在线地址由 `WP23` 部署后注入 |
| `WP9` | 原条目归位 | `9.1–9.7` 归位与 `'属于专家 X / 用于工作流 Y'` 已闭环 | — | — |
| `WP10` | 扩展包扩展点框架 | `10.1–10.4` 5 扩展点与 `pending_restart` 提示已闭环 | — | BrowserSkill / ModLens 在线更新流属远端包仓 |
| `WP11` | 知识库与成员归属 | `11.1–11.3`、`11.5–11.9` 六层、不向上冒、三档权限、无权计数已闭环 | **S7A/B（`T01, T02, T06`）**：`11.4` 改「经营场景」+ 10 类筛选；`11.10` 步骤知识库声明 | `11.2–11.3` 企业多租户部门/成员同步属 `Sage-2.0` |
| `WP12` | 权限与登记层 | `12.1–12.5`（`expert-tool-policy`、`c07-ledger`）已闭环 | — | `Sage-2.0` 后端 `Extension.kind` 同步属跨仓 |
| `WP13` | 界面口径与留口子 | `13.1–13.4`（`evo-registry.ts` `WP13_3_HOOKS`）已闭环 | **S7A（`T03`）**：`13.5` 扩展 `gate-ui-terminology.mjs` 拦场景内部词 + 清零 UI `'业务场景'` | — |
| `WP14–WP15` | 技能工作台与评测 | `ADR-0654` 离线管线 + 桌面 `14.6` 不建工作台 + L3 单徽标已闭环 | — | 真实 LLM 批量 B–E 跑分在 `skills-library` / `sage_workflow` |
| `WP16–WP17` | 平台知识库与领域 Agent | `ADR-0655` 架构落地、`AGT-032` 绑定、`Sage 知识包` 第 6 层 | — | ADS 77 / ORG 93 人审与 S3 真数据在 `AD-Agent` / `kb-nativo` |
| `WP18` | 两个飞书机器人回归 | — | — | **明确延后（`M17 / X5`）** |
| `WP19` | VOC 产品形态 | `ADR-0656` 方案 A 口径定稿 | **S7B（`T04`）**：桌面目录并行纳入两套 VOC 形态（`M16 / X6`） | 80 条隐私复判与执行器在 `VOC` / 本机隐私目录 |
| `WP20` | App 接入标准与 MCP 方案 | 缺失守卫 | **S7A（`T02`）**：`src/domain/evo-admission.ts` 四类对象接入与 Store 放行守卫（`A19`） | Store 服务端放行 API 在 `sage-store` / `Sage-2.0` |
| `WP21` | Store 分类/计费/支付 | 桌面侧报价/冻结/申诉 UI 与本机估算已完成 | **S7B（`T04`）**：工作流目录对接 10 类 × 52 细分标准分类 | `sage-store` / `Sage-2.0` 网页分类、计费定稿与支付网关属 LL 侧跨仓 |
| `WP22` | 业务场景链路（内部） | 不进入卖家 UI（只作对应表内部列依据） | **S7A（`T01`）**：对应表结构预留只读内部参考索引（不渲染至卖家界面） | BOS 55 / ANO 20 / 价值流复核在规划仓 |
| `WP23` | 工作台（AD/VOC/审校） | 尚无专家跳转入口 | **S7C（`T08`）**：`EXPERT_WORKBENCH_BINDINGS` 登记三大工作台受控入口与诚实未部署态 | `AD-Growth`、`VOC`、`SH-Agent` 服务端部署属跨仓；`23.6` 驾驶舱延后 |
| `WP24` | 设计统一 | `DESIGN.md v2.7` + 10 主题 3 视口 CDP 实壳通过 | **S7C（`T08`）**：核验 `24.5` 用户头像规则（上传图或首字头像）；**S7E（`T11`）**：双语 CDP 终验 | Stitch 在线评论关闭属 LL 外部评审 |
| `WP25` | 官网与 Store 原型工程 | 保持 Web/Desktop 边界（`w*` 不入桌面壳） | —（仅维持桌面侧对应表对齐） | 官网 10 场景改版、文档页、英文站 `localize_en.py` 在 `Sage-2.0` / `sage-store` |
| `WP26–WP27` | 专家 KB 标准与数据源 API | 一专家一库已在 `33` 渲染 | — | 53 专家库标准化清单与外部数据源采集 Key 盘点在能力底座仓 |
| `WP28` | LobsterAI 后续项 | 主进程安全监狱与渐进披露已部分吸收 | — | `28.4` 去 DSH 依赖 / 跨端移植按 `ADR-0652 C3` 推至 **Post-Evo** |
| `WP29` | 经营场景口径与三端入口 | 尚缺真源与五处入口 | **S7A–S7D（`T01, T04–T06, T08, T10`）**：完整落盘桌面端 `29.3–29.7`（对应表、改名、英文、5 处入口） | `29.1–29.2` 对应表定稿复核及官网/Store 改版在跨仓；`29.8` `SCN-019/020/022` 已隔离 |

### 3.3 `规划 v1.3` 第 11 节 `v5 修订单 X1–X20` 逐条核销表

- **已闭环（`cabde9709` 已满足）**：`X1`（工作流置顶「工作」组，见 [2026-12-12-stitch-27-surface-contract.json](../specs/2026-12-12-stitch-27-surface-contract.json)）、`X2`（扩展一页四签 `市场/扩展包/连接器/技能`）、`X3`（保留 DSH 锁死、`WP28.4` 后置）、`X5`（`WP18` 延后）、`X7`（不读丢失 `/tmp` 路径）、`X9–X10`（按 `Sanbao` 真实目录树落盘 `src/domain`、`main/security`、`main/migration`、`product/app/desktop/ui/copy-catalog.ts` 等）、`X13`（5×53 专家矢量头像已落地）。
- **需在本轮 `Wave S7` 闭环**：`X6`（VOC 两套形态在 `S7B-T04` 纳管 + 工作台入口在 `S7C-T08`）、`X15`（分类常量由唯一对应表生成而非空占位，`S7A-T01`）、`X16`（知识中心第 4 层显示名改「经营场景」，`S7A-T01 + S7B-T06`）、`X17`（工作流页 10 类全列显即将开放 + 细分 + 平台标签，`S7B-T04`）、`X18`（术语门禁补场景内部词，`S7A-T03`）、`X19`（首页「从一个经营场景开始」+「常用工作」+ 任务场景标签，`S7B-T05/T06`）、`X20`（中英词典统一 `Business scenarios` + 10 类英文名，`S7D-T10`）。
- **外部前置核销（非 `Sanbao` 阻塞）**：`X4`（转 ZJ 执行）、`X8`（LL 未推送提交处置）、`X11`（CVE 引用核实）、`X12`（跨仓工作包 `WP20–27` 对接接口由 `S7A–S7C` 在 App 侧落定）、`X14`（执行器归 Store 侧）。

---

## §4 阶段量化目标（`G1`–`G6`）与长程执行编排（`Wave S7A → Wave S7E`）

### 4.1 可量化完成目标（Definition of Done）

| 目标 ID | 目标维度 | 量化验收判据（对应自动检查 `A*` 与实看 `V*`） |
| :--- | :--- | :--- |
| **`G1`** | **133 屏 + 18 独有面 2.7 原语统一** | `0` 个 `<input type="checkbox">` 开关残留在象限四；18 个 Sage 独有面 100% 对齐 2.7 令牌与无内联样式规范 |
| **`G2`** | **《经营场景对应表》与五处入口闭环** | `10` 类（第 3 类「店铺增长与促销」）× `52` 细分 × `15` 平台标签单源落盘；App 5 处入口全通；`A17/A18` 脚本核验 **0 孤儿细分**（`V24–V26`） |
| **`G3`** | **四类对象接入守卫与官方源市场** | `evo-admission.ts` 校验 `workflow / expert / automation / extension` 并过滤未放行能力（`A19 / V27`）；市场 UI `来源` Tab = `0`、安装确认弹窗 = `0`、卡片裸包名 = `0`（`V2`） |
| **`G4`** | **工作流双形态 VOC 与专家工作台** | 工作流目录覆盖 Store 标准项含 VOC 两套形态（`V21 / V25`）；`33 专家资料` 展示三大独立工作台入口与诚实未部署态（`V29`） |
| **`G5`** | **全仓双语 `i18n.english-pack` 解锁** | 桌面层 `useDesktopCopy()` 覆盖率 `100%`（静态 `DESKTOP_COPY.` 直引清零）；`copy-catalog-en.ts` 完整覆盖 10 类/52 细分标准英文；`desktop-bundle.js <= 3,600,000` 字节；`feature-gate.ts` 合法升级为 `'wired'` |
| **`G6`** | **扩展术语清零与严格发版准入** | `gate-ui-terminology.mjs` 新增场景内部词扫描 `0` 违规（`A3 / WP13.5`）；中/英双语 × `10` 主题 × `3` 视口 CDP `0` 溢出；`pnpm run test:gate` + `pnpm run gate:strict` **68/68** 零跳过全绿，正式签认 `ADR-0652` + `ADR-0659` 进入 `0.2.6` DMG 装配 |

### 4.2 长程波次编排拓扑与共享写面串行锁

```mermaid
flowchart LR
  S7A["Wave S7A: 领域真源 + 接入守卫 + 术语门禁 (T01~T03)"]
  S7B["Wave S7B: 工作流10类目录 + 5处场景入口 (T04~T06)"]
  S7C["Wave S7C: 官方源直装市场 + 专家工作台 (T07~T08)"]
  S7D["Wave S7D: 象限四收口 + 全仓英文包解锁 (T09~T10)"]
  S7E["Wave S7E: A17~19/双语CDP + gate:strict 68/68 (T11~T12)"]
  DMG["Post-S7: packaging-sage 0.2.6 DMG 装配与公证"]

  S7A --> S7B --> S7D --> S7E --> DMG
  S7A --> S7C --> S7D
```

**共享写面单 Owner 串行锁**（禁止并发修改冲突）：
1. `apps/sage-shell/src/domain/evo-registry.ts` & `business-scenarios-catalog.ts`：`S7A-T01` 锁定写出，后续波次只读消费。
2. `apps/sage-shell/src/product/app/desktop/desktop-home-content.tsx`：`S7B-T05` 独占改写（守住 `Page` 联合与 `试试这些` 门禁契约）。
3. `apps/sage-shell/src/product/app/desktop/ui/page-secondary-views.tsx`：`S7B-T04/T06` → `S7C-T07` 串行衔接。
4. `apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts` & `copy-catalog-en.ts`：`S7D-T10` 统一收口合流与体积核查。

---

## §5 待用户确认的 6 项决策清单（附最佳推荐）

1. **`D-01` · `ui_evo_task/` 外部规划文档与仓内 `docs/` 真源冲突如何处置**：
   - **选项 A（最佳推荐）**：确立仓内 `ADR-0659` + 本文档套件为单一权威执行源，在仓外 `sage_evo_v5/ui_evo_task/` 保持只读不动（或仅由用户决定是否追加一张指向仓内 `docs/` 的索引说明），避免双重规范漂移。
   - **选项 B**：同步重写仓外 `sage_evo_v5/ui_evo_task/01..04` 文件内容。
2. **`D-02` · 首页「从一个经营场景开始」与现有 `试试这些` 4 张推荐卡如何共存**：
   - **选项 A（最佳推荐）**：保留 `试试这些` 位于首页主入口上方以遵守 [2026-12-12-stitch-27-surface-contract.json](../specs/2026-12-12-stitch-27-surface-contract.json) `requiredHomeTokens` 硬契约，紧接其下方展示「从一个经营场景开始」10 类紧凑入口条（`S7B-T05`），兼顾门禁零回归与 `WP29.5` 要求。
   - **选项 B**：用 10 类经营场景替换 `试试这些`（需同步修改出货壳层契约与 `stitch-surface-alignment` 门禁）。
3. **`D-03` · 扩展市场 `来源` 页签下线范围（`WP6.3` vs `ADR-0532`）**：
   - **选项 A（最佳推荐）**：桌面卖家 UI（`UnifiedMarketBoard`）下线 `来源` Tab、社区源切换与安装二次确认弹窗，卡片隐藏 `dsh-*` 内部包名；保留 `main/market/` SSRF 防护与既有后端契约测试零破坏（`S7C-T07`）。
   - **选项 B**：连带删除 `main/market/` 中的自定义/社区源逻辑并重写 `wave-m2-market-engine.spec.ts`。
4. **`D-04` · 全仓英文包 `i18n.english-pack` 解锁标准（`WP29.4` / `BC-21`）**：
   - **选项 A（最佳推荐）**：纳入 `Wave S7D-T10` 作为本周期收官解锁项，迁移全仓 33 个静态文件与 18 个 Sage 独有面至 `useDesktopCopy()`，按 `7.2` 定稿补充英文词条，在实测 `desktop-bundle.js <= 3,600,000` 字节前提下转为 `wired`。
   - **选项 B**：仅覆盖 `7.2` 经营场景词条，其余面板维持 `deferred`。
5. **`D-05` · `WP20` 接入标准与 `WP23` 三大独立工作台在当前单仓闭环边界**：
   - **选项 A（最佳推荐）**：在 `src/domain/evo-admission.ts` 实现全量校验逻辑、Store 放行裁剪与三大工作台绑定（默认读受控配置 URL；未部署环境诚实显示「独立部署准备中」，`S7A-T02` + `S7C-T08`），待跨仓 `Sage-2.0 / sage-store / AD-Growth / VOC / SH-Agent` 上线后自动点亮。
   - **选项 B**：硬编码内网或本地测试端口地址作为默认工作台链接（不推荐，违背零未验证 URL 红线）。
6. **`D-06` · 执行模式与 `0.2.6` DMG 打包时机**：
   - **选项 A（最佳推荐）**：确认方案后按 `Wave S7A → S7B → S7C → S7D → S7E` 连续自动推进并分波次提交，待 `S7E` `gate:strict 68/68` 全绿后再统一启动 `packaging-sage` `0.2.6` DMG 装配与签名验收。
   - **选项 B**：先冻结当前 `cabde9709` 打一版内测 DMG，将 `Wave S7` 推迟至下一版本周期。
