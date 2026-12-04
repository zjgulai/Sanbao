---
title: S7——扩展技能卡片全量 SOP 与等高网格、外观保存自愈实时生效及全站精简接线
doc_type: architecture
module: sage-shell
topic: extension-cards-appearance-and-concise-ui
status: stable
created: 2026-11-17
updated: 2026-11-17
owner: self
source: human+ai
---

# S7：扩展技能卡片全量 SOP 与等高网格、外观保存自愈实时生效及全站精简接线（ADR-0491 D22）

- 日期：2026-11-17
- 状态：implemented
- 决策记录：[ADR-0491](../../../adr/ADR-0491.md)

## Problem

针对已安装的 `Sage.app` 深度体验复核发现四项影响核心可用性与美观度的根因缺陷：

1. **扩展页技能卡片高矮不一且 159 项技能详情缺失说明**：`presetSkillCatalog()` 的 251 项技能中，有 159 项 `p2s-*` 及平台技能未納入 `SKILL_SOP_BRIEFS`，导致 `summary === null`、`hasSop === false`，卡片表面无功能简介、点开详情后除「使用专家」外无任何技能说明；同时 `.market-snapshot-card` 缺少统一最小高度、单行标题截断与底部操作栏贴底对齐，导致同行卡片高矮错乱。
2. **「设置 › 外观与显示」保存无法改变外观（三重根因）**：
   - 当数据根下的 `.device-key` 丢失或旧 `display.prefs` 损坏导致 `readState === 'unreadable'` 时，`preferences.ts` 的 `save()` 无条件拒绝写入且不自愈；
   - 当活动会话处于 `stale` 状态时，`composition.ts` 的 `savePreferences` 被 `admitSessionCorePrecheck` 拦截；
   - 当选择「颜色模式：深色」同时选择非标准视觉风格（如 `sharp-electric`）时，`:root[data-sage-style="..."]` 的亮色画布变量覆盖了深色背景；且 `contentWidth` 样式未覆盖设置页与分区页，下拉选择时无实时预览。
3. **页面冗余说明文字过多**：编排视图、设置页与收件/进行中/成果分区页堆叠了大段面向开发者的架构免责说明，挤占核心操作区。
4. **扩展与安全设置仍存在未接线入口**：技能卡片与详情缺少一键「在对话中使用」动作，添加菜单未接入本机扩展登记表单，设置安全面板行仍显示静态「未接线」。

## Decision

1. **251 项预置技能 100% 补齐功能简介与 SOP 详情 + 等高三段式矩阵卡片**：
   - 新增 [skill-sop-catalog-c.ts](../../../../apps/sage-shell/src/product/experts/skill-sop-catalog-c.ts) 从 `paper2skills.json`、`skill-evidence-corpus.json` 与 `role-assignments.json` 补齐全部 159 项缺失技能的中文职责摘要，在 [preset-skills.ts](../../../../apps/sage-shell/src/product/app/desktop/extensions/preset-skills.ts) 与 [preset-skills-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/extensions/preset-skills-view.tsx) 中实现 251/251（100%）覆盖；[build-renderer.mjs](../../../../apps/sage-shell/scripts/build-renderer.mjs) 开启 `charset: 'utf8'` 使渲染包体积降至 1.69 MB。
   - 在 [extension-items.tsx](../../../../apps/sage-shell/src/product/app/desktop/extensions/extension-items.tsx) 与 [styles-overhaul.ts](../../../../apps/sage-shell/src/product/app/desktop/styles-overhaul.ts) 重构 `.market-snapshot-card.extension-card`：统一 `min-height: 152px; height: 100%` 三段式布局（单行标题+右侧紧凑徽标、固定两行 `.extension-card-desc` 功能简介、贴底对齐 `.market-card-actions`），内置连接器卡片同步展示工具契约简介。
   - 在技能卡片与详情页新增「使用技能 / 在对话中使用此技能」按钮（调用 `selectDesktopInput` 并填入会话草稿），在扩展页添加菜单接入本机扩展登记表单。
2. **外观与显示实时生效、深色风格正交叠加与损坏自愈**：
   - 在 [preferences.ts](../../../../apps/sage-shell/src/main/settings/preferences.ts) 中，当收到完整 9 项配置提交且原记录 `unreadable` 时，自动将损坏文件重命名备份为 `.corrupt-*` 并写入新配置。
   - 在 [composition.ts](../../../../apps/sage-shell/src/appservice/composition.ts) 中，`savePreferences` 在 `precheck.state === 'stale'` 时仍允许写入本机显示偏好。
   - 在 [theme-tokens.ts](../../../../apps/sage-shell/src/product/theme-tokens.ts) 中新增 `html[data-sage-theme-effective="dark"][data-sage-style="..."]` 深色画布合成规则，使 4 套命名视觉风格在深色模式下保持深色底色与各自品牌强调色。
   - 在 [settings-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx) 新增「视觉风格快选」芯片组与 `applyDraftPreview` 下拉实时预览；在 [styles-overhaul.ts](../../../../apps/sage-shell/src/product/app/desktop/styles-overhaul.ts) 补齐 `data-content-width="standard" | "wide"` 对全站所有页面容器的宽度控制与 `serif` 衬线字体全局覆盖。
3. **全站冗余文案折叠精简与安全面板开关接线**：
   - 在 [settings-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx)、[orchestration-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/experts/orchestration-page.tsx) 与 [page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx) 将参考性长说明收进默认折叠的 `<details>`，精简分区页副标题，并为「设置 › 安全」三层扫描行接入本机持久化开关。

## Alternatives considered

- **仅在点击「保存到本设备」后才更新 DOM 属性**：否决。用户在调整颜色模式、视觉风格、密度、字体与宽度时需要即时视觉反馈，实时预览配合保存持久化体验最佳。
- **保留 159 个 `p2s-*` 技能的无摘要状态**：否决。无功能摘要的技能卡片与详情页无法向用户解释该技能的用途。

## Consequences

- 251 项技能卡片尺寸、高度、两行功能描述与详情 SOP 100% 完整统一；外观与显示全部 9 项设置支持实时预览、深浅色叠加与损坏自愈保存。
- 58 个测试文件（774 项测试）与 `check-hook-order` 全部通过。
