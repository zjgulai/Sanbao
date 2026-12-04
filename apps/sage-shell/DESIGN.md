---
title: Sage 桌面端设计规则
doc_type: other
module: sage-shell
topic: design-system
status: stable
created: 2026-11-16
updated: 2026-11-26
owner: self
source: human+ai
---

# Sage 桌面端设计规则

规则、数值和理由写在同一处。现行实现基线来源：[ADR-0491](../../docs/adr/ADR-0491.md)、工作区双视图决策 [ADR-0587](../../docs/adr/ADR-0587.md) 与静态页全域 MECE 决策 [ADR-0589](../../docs/adr/ADR-0589.md)（Wave 2D 落地：[ADR-0594](../../docs/adr/ADR-0594.md)、[ADR-0595](../../docs/adr/ADR-0595.md)、[ADR-0596](../../docs/adr/ADR-0596.md)、[ADR-0597](../../docs/adr/ADR-0597.md)、[ADR-0598](../../docs/adr/ADR-0598.md)）。

本次升级的目标参照与复用边界见 [ADR-0542](../../docs/adr/ADR-0542.md) 及[桌面复用规格](../../docs/specs/2026-11-26-billing-accounts-desktop-reuse-spec.md)。以下数值继续约束未迁移实现；各切片与代码、UI 契约、测试同批更新，不提前宣称已对齐新原型。

## 定位

Sage 是任务型产品界面。界面服务于「交办一件事并看到结果」。精确和克制优先于装饰。

## 话术

- 每条状态文案回答三件事：发生了什么、对用户意味着什么、下一步点哪里。
- 机器原因码不进入可见句子。写动作的拒绝走 `explainRefusal`；只读态放 `data-reason`。理由：用户读不懂原因码，但排查需要它。
- 不使用内部术语：Host、Matter、Session、Playbook、Trigger、回读、投影。
- 界面只陈述已交付的事实。未接通的能力写「即将支持」或隐藏。

## 字号

七级：11 / 12 / 13 / 14 / 16 / 20 / 28 px。

| 用途 | 字号 |
| --- | --- |
| 徽标、键位提示 | 11 |
| 辅助说明 | 12–13 |
| 正文、控件 | 14 |
| 区块标题 | 16 |
| 页面标题 | 20 |
| 首页问候、首启标题 | 28 |

理由：此前有 19 种字号，标题与正文拉不开层级。头像内的首字不属于文字层级，随头像尺寸缩放。

## 圆角

四级：6（控件）/ 10（卡片内的块）/ 14（卡片）/ 999（胶囊）px。

卡片级圆角走 `var(--sage-radius)`（标准主题下为 14px），让四种命名视觉样式的半径身份继续生效；控件与卡片内的块用上表字面量。命名样式的半径是 Figma 实测身份值（18 / 3 / 12 / 7px），不受本表约束。

## 间距与栅格

- 桌面标准侧栏宽 `256px`（主稿 `630:3`），窄视口两档断点为 `1100px`（对应主稿 `1024px` 帧 99–101：右栏收为浮层抽屉）与 `860px`（对应主稿 `800px` 帧 102–104：侧栏收为 `52px` 图标轨，`⌘\` 临时展开回 `256px`）。
- 间距采用 4px 基准六级阶梯：`4 / 8 / 12 / 16 / 24 / 32 px`（内联元素间距 `4–8px`，卡片内距 `12–16px`，区块间距 `24–32px`）。

## 密度与列宽

- `data-sage-density="comfortable"`（默认）：侧栏行最小高 `34px`，列表行与表单控件保持宽松呼吸感。
- `data-sage-density="compact"`（紧凑档）：侧栏行最小高收至 `28px`，列表卡片上下内距收紧至 `8–10px`，单屏可扫行数提升约 25%。
- `data-content-width="standard"` 约束阅读主列宽 `780–960px`；`data-content-width="wide"` 放宽主列至 `1200px` 适应宽表与多列比对。

## 动效与空闲不变量

- 动效仅用于解释状态转换（抽屉开合、开关滑块、悬浮显隐），统一走 `var(--sage-motion)`（默认 `150ms ease`）。
- 遇到 `@media (prefers-reduced-motion: reduce)` 时全局过渡与动画时长强制归零（`0.01ms`）。
- 严禁在空闲态运行无限循环 CSS 动画或自驱 `requestAnimationFrame`（门禁 `sage-idle-render`：空闲 60 秒产品帧 `≤ 2`）。

## 极端内容防破版（主稿 Page 2 规范）

- 卡片摘要、技能/连接器描述与动作副文案统一执行两行省略（`display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden`），短内容不预留空白高度。
- 右侧状态徽标、计数与操作按钮统一设 `flex-shrink: 0`，文本主列设 `min-width: 0; overflow-wrap: anywhere`，防止多语言长词或极端数字挤出视口。

## 颜色与层次

- 所有颜色来自 `theme-tokens.ts` 的语义变量。样式表不写字面色值。
- 每屏一个实心主按钮；其余用描边或文字按钮。
- 一个区块只用一种层次手段：边框或阴影，不叠加。

## 状态

- 空态与不可用态使用 `StatePanel`。失败读数不得显示成空列表，并且要带「重试」。
- 技术细节（运行读数、原因码日志）默认折叠，保留在 DOM 中。

## 窗口与安装

- macOS 使用 `hiddenInset` 标题栏；拖拽区内的每个控件显式 `no-drag`。
- DMG 安装窗口的版式是卷名的纯函数，见 [ADR-0492](../../docs/adr/ADR-0492.md)。

## 机制

- `test/product-app/desktop-copy-voice.spec.ts`：原因码插值的逐文件上限，只减不增。
- `test/product-app/desktop-design-scale.spec.ts`：字号与圆角的逐文件上限，只减不增。
- `scripts/css-comment-strip.mjs`：样式表注释不随包发出；[ADR-0608](../../docs/adr/ADR-0608.md)（Option C，2026-12-03）在全部 Wave 2E/2F 票据完成后，将 53 张专家头像（`SAGE_EXPERT_AVATARS`）由 `512×512` 压缩为 `256×256` WebP（`697,545` → `305,321` 字节），并将 `Noto Sans SC` 裁剪为含 GB2312 一级字库＋全产品/专家字符的静态 `wght=600` 子集 `noto-sans-sc-600.woff2`（`SAGE_FONT_FILES` `2,756,836` → `802,808` 字节），总产物 `desktop-bundle.js` 从 `5,611,505` 字节降至 `3,265,249` 字节（`-41.8%`），同步在 `scripts/build-renderer.mjs` 与 `paper-tiger-waves-01-to-68.ts` 恢复 **`3,600,000` 字节**构建期硬预算上限（原机制见 [ADR-0544](../../docs/adr/ADR-0544.md)、[ADR-0545](../../docs/adr/ADR-0545.md)、[ADR-0592](../../docs/adr/ADR-0592.md)、[ADR-0599](../../docs/adr/ADR-0599.md)）。

## 2026-12-02 · Wave 2D 视觉总验（SUI-10 / WSX-09 / ADR-0598）

- **实跑视觉巡检（[capture-sui10-wsx09-visual.mjs](scripts/capture-sui10-wsx09-visual.mjs)）**：在隔离 Electron 窗口实测 `6` 风格 × `light/dark` × `comfortable/compact` × `800/1024/1440px`（`72` 单元 / `864` 次 12 主页检查 + `90` 次 15 设置面板检查 + `6` 二级页），零控制台报错、零失败请求、零横向溢出、Level 1 普通卡片 `box-shadow: none`、非首页页面 H1 全为 `20px`；同步完成 `WSX-09` `10` 帧 × `light/dark` 共 `20` 张 `1440×900` 截图与 `png-content-probe.mjs` 像素核验。
- **视觉实检修正**：修正在 `@media (max-width: 860px)` 之后被后续基础规则覆写的 `52px` 窄侧栏行字体与置顶任务/头像收敛（[styles-lifecycle.ts](src/product/app/desktop/styles-lifecycle.ts)），并补全通用弹窗默认内边距（[styles.ts](src/product/app/desktop/styles.ts)）与工作区接入/编辑名称输入框 `.sg-field` 样式（[styles-workspace.ts](src/product/app/desktop/workspace/styles-workspace.ts)）；构建产物 `desktop-bundle.js` 收敛为 `5,489,978` 字节（`<= 5,495,000`）。

## 2026-12-02 · Wave 2E CUX-11 会话动态面实窗视觉总验（ADR-0600）

- **代码补口（S8 字形收敛与 Frame `761:2` 额度 Dock）**：清理 [composer-context-extras.tsx](src/product/app/desktop/composer/composer-context-extras.tsx) 4 处与 [composer-knowledge-chips.tsx](src/product/app/desktop/composer/composer-knowledge-chips.tsx) 1 处删除按钮上的字面 `×` 为 `<Icon name="close" size={12} />`；在 [session-composer-slot.tsx](src/product/app/desktop/session/session-composer-slot.tsx) 与 [page.tsx](src/product/app/desktop/page.tsx)（`783` 行）接线 `usage` 到 Frame `761:2` 额度耗尽 Dock 态，并在 [cux-phase-b-main-column.spec.tsx](test/product-app/cux-phase-b-main-column.spec.tsx) 锁定静态字符图标防回流断言。
- **实窗视觉巡检（[capture-cux11-visual.mjs](scripts/capture-cux11-visual.mjs)）**：在隔离 `Electron BrowserWindow` 验证 `36` 项场景（`34` 个当前可实窗到达的 audit-04 帧 + `CUX-10-fold` + `CUX-10-empty`）、输出 `12` 张 `1440×900` / `880×600` / `800×900` 截图（`nonBlackRatio=1`）及 `16` 项多维矩阵检查（`6` 风格 × `light`/`dark` × `4` 视口 + `prefers-reduced-motion`），实测 `consoleErrorCount=0`、`failedLoadCount=0`。
- **实窗首拍暴露并根治的 6 项 UI/CSS 缺陷（不触碰 pinned `styles-overhaul.ts` 选择器，统一在 [styles-session.ts](src/product/app/desktop/session/styles-session.ts) `99` 行收口）**：
  1. 修复 `@media (min-width: 1101px)` 以下窄屏带 `preview-open` 时 `.home-composer` 被缩窄与 `.composer-bindings` 溢出边框（加 `flex-wrap: wrap` 并按视口对齐 `.home-composer--session`）。
  2. 将 [session-message-items.tsx](src/product/app/desktop/session/session-message-items.tsx) 用户消息操作区收拢为横向 `.user-message-actions`。
  3. 修正 `.artifact-rail-tabs` 6-Tab 横向溢出裁切与桌面端输入舱和右栏/侧聊抽屉重叠问题，预览标签改为省略号整行收容。
  4. 合并 Frame `761:2` `.sage-action-dock[data-dock-kind="quota"]` 内嵌 `.sage-quota-card` 双框边界，消除双边框叠压。
  5. 隐藏 `.approval-scope-panel > summary` 与 `.sage-tech-detail.rail-thread-tool > summary` 原生三角标记，消除与 `<Icon>` 双箭头重复。
  6. 调整 `.sage-side-chat-drawer` 在 `300px` 窄右栏下的纵向排版与全宽输入框。
- **诚实边界与 Option C 闭环**：`11` 帧诚实延迟（`2273:2` 已于 `CUX-14` 闭环；`2736:*`/`2777:*`/`3311:4118` 10 态用量估算帧待后端服务）；`Sanbao#1` 真机审批续跑与 [surface-map.json](../../docs/specs/2026-11-26-billing-accounts-desktop-surface-map.json)（`BR-03`）保持待解锁；Wave 2E/2F 全部票据完成后已依用户裁决完成 [ADR-0608](../../docs/adr/ADR-0608.md) 包体瘦身专项（`desktop-bundle.js` 由 `5,611,505` B 降为 `3,265,249` B）并恢复 `3,600,000` B 硬预算上限。
