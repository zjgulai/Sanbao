---
title: Stitch 2.7 体验升级：5×53 高清头像资产源、1440×900 窗口外框、专家页基线与试用引导收口
doc_type: surface
module: sage-shell
topic: stitch-27-avatar-window-experts-experience-upgrade
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
---

# Stitch 2.7 体验升级：5×53 高清头像资产源、1440×900 窗口外框、专家页基线与试用引导收口

- 依据：用户 2026-12-16 确定的七项体验优化裁决、[ADR-0653](../../../adr/ADR-0653.md)（Stitch 2.7 视觉权威）、[T-09 Note](2026-12-16-stitch-t09-full-baseline-and-13-page-comparison.md)、[线上权威 Note](2026-12-16-stitch-online-visual-authority.md)
- 关联：[P-02](../../../pitfalls-playbook.md)（仪器假绿）、[P-07](../../../pitfalls-playbook.md)（一条事实多个家）、[ADR-0371](../../../adr/ADR-0371.md)（试用模式边界）
- 证据目录：[十三页实机对比读数](evidence/2026-12-16-stitch-t09-app-pages-13/app-pages-13-summary.json)、[五屏试点对比读数](evidence/2026-12-16-stitch-t09-pilot/pilot-summary.json)
- 修改代码：`apps/sage-shell/src/product/app/desktop/experts/experts.tsx`、`styles-shell.ts`、`login-page.tsx`、`page.tsx`、`window-state.ts`、`scripts/experts/renderer-assets.mjs` 等

## Problem

体验复核与基线实测暴露了 4 个直接破坏用户体感与工程可信度的短板：

1. **头像资产失真与溯源断裂**：53 位专家的头像未同步上游最新 5×53 头像包（上游 512×512 原图）；仓内缺乏来源 manifest sha 强校验与跨风格全量解码防劣化测试；回退头像与主题头像不同步。
2. **窗口默认尺寸未达标**：主窗口外框未锁定 1440×900 规范尺寸，历史残留为 1280×840；小屏或低分辨率显示器首启时缺少对 workArea 的安全钳位。
3. **专家页未完全对齐 Stitch 2.7 基线（`node_16841272954448933559`）**：页头操作区（搜索框、新建专家、状态胶囊）、筛选标签（带真实计数 pill 的下划线 Tab）、Sage 助手横幅（S 徽标 + 兜底主责）与 3/2/1 列卡片网格（32px 头像、能力标签 pill、操作底栏）未完整接入，视觉对比一度未达通过阈值。
4. **非试用构建免登录试用入口歧义**：非试用模式下显示「先试用，不登录」按钮，点击后因本地无试用身份直接导致连接受限和报错列表；缺乏对 `trialActive` 的严格显隐控制与明确的登录引导文案。

## Decision

1. **D1（头像资产拉取、转码与强校验）**：
   - 方案 A：从 `zjgulai/Sage-2.0/assets/avatars` 拉取最新 5×53 图（photo/iso/collage/flat/line），按 `MGMT-CEO→mgt-001`、`MGMT-CGO→mgt-002`、`MGMT-CGOV→mgt-003`、`AGT-*→agt-*` 映射。
   - 使用 WebP q82 统一转码为 256×256，总 raw 体积 1.88MB（themed 265 图）+ 0.30MB（fallback 53 图），封入 `desktop-assets-avatars.js`（约 2.92MB），严格守住 3.6MB 打包预算。
   - 固化 `assets/experts/avatars-upstream-manifest.json` 与 `avatar-source-manifest.json`；`renderer-assets.mjs` 增加入库校验（校验上游 sha256、53 ID 映射、文件尺寸与派生 sha）；测试追加 265 主题 + 53 回退共 318 张图片在 Chromium 内的 `fetch + createImageBitmap` 全量真实解码断言。
2. **D2（主窗口外框 1440×900 规范与安全钳位）**：
   - `DEFAULT_WINDOW_WIDTH = 1440`，`DEFAULT_WINDOW_HEIGHT = 900`。
   - 首启无持久化配置时，窗口几何自动按当前主显示器 `workArea` 做无损安全钳位（例如 1440×875 时自动适应，不发生越界溢出）。
3. **D3（专家页对齐 Stitch 2.7 基线）**：
   - 重构 `experts.tsx` 与 `styles-shell.ts`：页头 PageHeader 包含搜索与新建专家；新增 `.sg-assistant-card` Sage 助手横幅；卡片改为 3/2/1 列响应式网格（≥1280px 3列，≥768px 2列，<768px 1列）；头像采用 32px 规范；卡片注入 `expert.traits` 标签；重写 tab-order 与键盘交互。
   - 视觉对比评分由 0.889 升至 **0.909**（passed，control 0.864）。
4. **D4（登录门禁与免登录试用收口）**：
   - `LocalSystemBootstrapState` 显式下发 `trialActive: boolean`（仅在 `SAGE_TRIAL_MODE=1` 或试用打包时为 true）。
   - `LoginPage` 仅在 `trialAvailable && onTrial` 成立时展示「先试用，不登录」；非试用构建下如实提示「本机版本不提供免登录试用，请使用 Sage 账号登录；使用自有模型密钥可选择『使用本机密钥直连』」，消除无效点击导致的受限死胡同。
5. **D5（启动性能优化与开发 remint 前置）**：
   - 并行化 `prepareResilientHostEnvironment`（登录 shell 与代理探测）和 `readActiveProfile`；receipt 全树文件校验采用 16 并发 + >2MB 流式计算。
   - 开发数据根在 `materialize.mjs` 执行期间预初始化 capabilities patch 并预重封代际，消除首次冷启在主进程中的二次全量文件拷贝与多重哈希计算；本地未登录首次启动时间从 22.74s 降至 **4.95s**。
   - 已打包安装包的首启同类长尾由 [打包首启 in-stage remint Note](../packaging/2026-12-16-packaged-first-launch-in-stage-remint.md) 单独裁决并落地：模板在安装事务内直接封成 in-sync remint 代际，不再付第二次全树克隆。
6. **D6（视觉对照校准）**：
   - `全部任务` 对照页切换为专家页基线（`node_16841272954448933559`），消除与旧新任务空白页的高相似平坦干扰（control 0.900 < 1.000，passed）。
   - `账号与设置` 映射更新为设置与外观默认页基线（`node_5121386754694372002`），对比评分达 **0.979**（passed）。

## Consequences

- 53 位专家 5 风格全量 265 张头像 + 53 张回退头像 100% 具备来源 sha 强校验与 318 图无损解码保障。
- 主窗口默认以 1440×900 启动，首启在 1920×1080 屏幕上居中呈现 `{x:240, y:86, width:1440, height:900}`，小视口安全钳位。
- 13 页实机对比读数：**12 passed / 1 invalid**（`成果` 0.941 vs control 0.959，平坦区域较多），0 failed。
- 门禁 `pnpm run gate`（quick scope）77 项全部通过。
