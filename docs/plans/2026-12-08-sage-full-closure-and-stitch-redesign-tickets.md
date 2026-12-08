---
title: Sage 桌面端全景审计收口与 Stitch 2.7 圆角重设计执行票据（SRG-01 至 SRG-10）
doc_type: workflow
module: sage-shell
topic: sage-full-closure-and-stitch-redesign-tickets
status: stable
created: 2026-12-08
updated: 2026-12-08
owner: self
source: human+ai
---

# Sage 桌面端全景审计收口与 Stitch 2.7 圆角重设计执行票据

- 规范基线：[2026-12-08-sage-full-closure-and-stitch-redesign-spec.md](../specs/2026-12-08-sage-full-closure-and-stitch-redesign-spec.md)
- 架构决策：[ADR-0642](../adr/ADR-0642.md)；决策记录：[Note](../notes/implemented/surface/2026-12-08-sage-full-closure-and-stitch-dialog-redesign.md)
- 关联路线：[UI/UX 工艺波次总计划](2026-12-07-sage-uiux-craft-waves-plan.md)
- 编号约定：统一使用 `SRG-01..SRG-10`（Sage Release & Geometry Closure），避免与既有 `BR-01..78`、`BC-01..22`、`UX-W1..W4`、`MCP-PROD-01..10`、`MEM100-01..08` 碰撞。

---

## 0. 全局工程约束与门禁契约

1. **只读基座红线**：严禁修改 `deepseek-harness`、`vendor/dsh-desktop` 与 `vendor/dsh-desktop.pin`（[ADR-0008](../adr/ADR-0008.md)）。
2. **路由与持久化红线**：保持 `EXPECTED_ROUTES = 99` 零新增路由；渲染端零 `localStorage`；任何 `<SAGE_ROOT>` 文件写入必须走 `persistence/data-files.ts` 已登记唯一写者与 `0600` 原子写。
3. **样式与行宽预算**：
   - `desktop/` 下所有文件 `< 800` 行；`styles-static-surface.ts < 260` 行；`styles-session.ts < 240` 行；`styles-workspace.ts < 240` 行；`ui/styles-craft.ts < 220` 行。
   - 桌面样式表零裸 `font-size: Npx`、零裸 hex/`rgb()`/`hsl()`、零 CSS 注释、零非标圆角（仅允许 `6 / 10 / 14 / 999 px` 与 `var(--sage-radius)`）。
4. **零密钥落盘**：Stitch API Key、模型 API Key、飞书 App Secret 与用户本机绝对路径严禁写入任何仓内文件、测试快照或设计资产。

---

## 1. 波次与票据总览

| 波次 | 票据 | 标题 | 类型 | 状态 | 阻塞前置 |
| --- | --- | --- | :---: | :---: | --- |
| **SRG-W1** | `SRG-01` | Stitch 2.7 四层结构圆角、模态对话框解剖重设计与画布资产沉淀 | 本地实施 | **done** | 无 |
| **SRG-W1** | `SRG-02` | 流式→落盘 `t{N}:answer` `.sage-node-slot` 原地 DOM 对象恒常性 | 本地实施 | **done** | 无 |
| **SRG-W1** | `SRG-03` | `sage.settings.v1` `uiSession` 族：事项草稿、最近命令与侧栏跨冷启持久化 | 本地实施 | **done** | 无 |
| **SRG-W1** | `SRG-04` | `AutomationForm` 空流程智能默认 `instruction` 模式与首页开工卡文案诚实化 | 本地实施 | **done** | 无 |
| **SRG-W2** | `SRG-05` | `packaging-sage/release-update-feed.sh` 公证 `.zip` 与 Squirrel 更新源串联 | 本地实施 | **done** | 无 |
| **SRG-W2** | `SRG-06` | 4 项跨境核心试点技能并入离线精选市场 `CURATED_MARKET_SKILLS` | 本地实施 | **done** | 无 |
| **SRG-W3** | `SRG-07` | `0.2.5` `Sage.app` / DMG 重打包验收与 DeepSeek + 飞书 `BoBo` 多轮在环取证 | 打包取证 | **done** | `SRG-01..06` 合入 |
| **SRG-W3** | `SRG-08` | 随下次基座 pin 升级与兼容矩阵重签裁剪 `dsh-web-app`（预计再降 `-43 MB`） | 基座换代 | **pending** | 下次基座 pin 窗口 |
| **SRG-W4** | `SRG-09` | Gate 1 外部租户实测：`BC-18` 三大业务 MCP 生产租户 `O01–O22` 端到端签认 | 外部联调 | **blocked** | 生产租户业务 Token |
| **SRG-W4** | `SRG-10` | Gate 2 公开发布解锁：`BC-19` 云账号计费、`BC-22` 公网 Webhook 与商标法务终审 | 外部发布 | **blocked** | 云端域名/商户号/法务签字 |

---

## 2. 本轮立即执行票据明细（`SRG-W1` + `SRG-W2`）

### `SRG-01` · Stitch 2.7 四层结构圆角、模态对话框解剖重设计与画布资产沉淀

- **目标**：彻底根除默认 `fashion-editorial` 主题下对话框、设置弹窗、MCP 配置弹窗、主聊天输入舱、用户气泡、审批坞、菜单与胶囊退化为 `3px` 直角方框的视觉缺陷，统一模态框头/体/底层次并沉淀 Stitch V2 资产。
- **文件范围**：
  - `apps/sage-shell/DESIGN.md`
  - `assets/stitch-design-system/{README.md,metadata.json,tokens.dtcg.json,tokens.css,screens/*}`
  - `apps/sage-shell/src/product/theme-tokens.ts`
  - `apps/sage-shell/src/product/app/desktop/styles.ts`
  - `apps/sage-shell/src/product/app/desktop/styles-overhaul.ts`
  - `apps/sage-shell/src/product/app/desktop/session/styles-session.ts`
  - `apps/sage-shell/src/product/app/desktop/ui/styles-craft.ts`
- **验收判据（Red → Green）**：
  - `pnpm run design:lint` 输出 `errors: 0, warnings: 0`。
  - `resolveSageStyleTokens('fashion-editorial', 'light').radius === '10px'`。
  - Electron 实机 CDP 抽检模态对话框（`.sg-dialog` / `.settings-modal` / `.mcp-form`）、`.composer`、`.sage-chat-user-bubble`、`.sage-action-dock` 计算样式 `borderRadius` 恒为 `14px`，胶囊芯片恒为 `999px`，`overflow=false`、`clipped=0`。

### `SRG-02` · 流式→落盘 `t{N}:answer` `.sage-node-slot` 原地 DOM 对象恒常性

- **目标**：消除 `SessionMainColumn` 流式阶段与落盘阶段容器层级不一致导致的整棵 DOM 卸载重建。
- **文件范围**：
  - `apps/sage-shell/src/product/app/desktop/session/session-main-column.tsx`
- **验收判据**：
  - 单测验证同一轮次从 `hasLiveStream=true` 过渡至 durable `turns` 落盘时，外层 `.sage-node-slot[data-node-kind="answer"]` 与 `.assistant-message.sage-chat-answer` DOM 节点引用保持恒等（`streamSlot === settledSlot`）。

### `SRG-03` · `sage.settings.v1` `uiSession` 族：事项草稿、最近命令与侧栏跨冷启持久化

- **目标**：在不新增路由、不使用 `localStorage` 的前提下，让未发草稿、`commandRecents` 与侧栏展开/收起状态跨应用退出与冷启动无损恢复。
- **文件范围**：
  - `apps/sage-shell/src/appservice/contracts.ts`
  - `apps/sage-shell/src/main/settings/settings.ts`
  - `apps/sage-shell/src/product/app/desktop/session/session-window-bag.ts`
  - `apps/sage-shell/src/product/app/desktop/page.tsx`
- **验收判据**：
  - 旧版不含 `uiSession` 的 `settings.v1` 读取仍为 `readState: 'read'` 且回退空默认；写入超界草稿或畸形字段被清洗/拒绝且绝不破坏其余 6 个设置族。
  - 清空 `window.name` 模拟应用冷重启后，从 `/.sage/settings` 水合可恢复各 `matterRef` 未发草稿、`commandRecents` 与侧栏折叠状态。

### `SRG-04` · `AutomationForm` 空流程智能默认 `instruction` 模式与首页开工卡文案诚实化

- **目标**：闭合 69 项 UX 审计残余认知摩擦（`#13`、`#67`、`#69`）。
- **文件范围**：
  - `apps/sage-shell/src/product/app/desktop/automation/automation-form.tsx`
  - `apps/sage-shell/src/product/app/desktop/desktop-home-content.tsx`
- **验收判据**：
  - 当 `playbooks=[]` 且新建自动化时，`AutomationForm` 默认激活「运行一段指令」（`aria-pressed="true"`），填写名称与指令后即可直接保存。
  - 首页开工确认卡 7 段草案提示诚实说明草案仅供确认参考、交付物与责任方在上方输入框修改。

### `SRG-05` · `packaging-sage/release-update-feed.sh` 公证 `.zip` 与 Squirrel 更新源串联

- **目标**：闭合发版审计 `F-05`，打通公证后 `Sage.app` 到 `Sage-<version>-mac.zip` + `latest-mac.json` 的原子构建闭环。
- **文件范围**：
  - `packaging-sage/release-update-feed.sh`
  - `packaging-sage/README.md`
  - `apps/sage-shell/test/wave-d-updater-and-i18n.spec.ts`
- **验收判据**：
  - `--plan` 写出明确步骤计划且不触碰发布目录；`--execute` 强制校验 `sage.notarization-receipt.v1`（`status === 'Accepted'`）与 `https://` 无凭据 URL，产出 `.zip` 与匹配的 `sha256` 更新清单；未公证或 HTTP URL 立即 fail-closed 退出非零码。

### `SRG-06` · 4 项跨境核心试点技能并入离线精选市场 `CURATED_MARKET_SKILLS`

- **目标**：闭合发版审计 `W-06`，让跨境核心试点技能在离线环境下可从「扩展 › 技能市场」一键安装至用户数据根。
- **文件范围**：
  - `apps/sage-shell/src/main/market/curated-skills.ts`
- **验收判据**：
  - `CURATED_MARKET_SKILLS` 包含 `ecommerce-quarterly-strategy`、`product-attribute-analyzer`、`ab-test-setup`、`conflict-of-interest-check` 四项完整中文/跨境执行规程载荷，市场目录与一键安装单测全绿。

---

## 3. 后续波次执行契约（`SRG-W3` 与 `SRG-W4`）

1. **`SRG-07`（`0.2.5` 打包与真机在环证据，已完成，[ADR-0643](../adr/ADR-0643.md)）**：基于源提交 `d7c8caefbbad9b0628060b81a71d2f628113e6f3` 完成 `produce-inputs.sh` → `assemble.sh` → `sign.sh` → `notarize.sh --app`（`89bb12e6-0c3a-4b90-978a-b916e85339d5`，`Accepted`）→ `dmg.sh` → `notarize.sh --dmg`（`47a79ac9-3d5f-4c6b-9450-3b1d1ef08e8f`，`Accepted`）→ `release-update-feed.sh`（`Sage-0.2.5-mac.zip` `sha256:ac580f0c759162b3b47aa06b3551bc754bf2942942ecbb4511bc20c6aab8f0d2`）→ `accept-dmg.mjs`（`passed: true`）→ `promote-evidence.mjs`（证据包 `0a580f15654b1628cf6dcadc694de1cea1d7a2ef468c511d6b31b1a551a9e67a-6273f97b5f03d91a`），并在隔离根跑通 DeepSeek 两轮真实对话、冷重启 `uiSession` 草稿恢复与飞书 `BoBo` WebSocket `wss://` 握手重连。
2. **`SRG-08`（`dsh-web-app` `-43 MB` 内存裁剪）**：与下一次基座版本观察窗满 2 周后的 pin 升级同批执行，同步更新 `seed/package.json`、`shell.cordis.patch.yml` 并重录签名兼容矩阵（遵循 [ADR-0634](../adr/ADR-0634.md) D4）。
3. **`SRG-09` & `SRG-10`（外部前置解锁）**：待业务租户生产 MCP Token、Logto/Django/支付回调域名、企微公网 HTTPS 出口与 `assets/sage/manifest.json` 商标法务签字齐备后逐项验收。
