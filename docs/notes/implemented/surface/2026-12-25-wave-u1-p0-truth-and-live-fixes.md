---
title: Wave U1 · P0 真实性修复、死按钮清零、Esc 关层与 Electron 实机/视觉口径对齐
doc_type: decision-note
module: sage-shell
topic: wave-u1-p0-truth-and-live-fixes
status: implemented
created: 2026-12-25
updated: 2026-12-25
owner: self
source: human+ai
---

# Wave U1 · P0 真实性修复、死按钮清零、Esc 关层与 Electron 实机/视觉口径对齐

## Problem

Wave U0 法医审计（基准提交 `5b0dd8b076a2eeec73a0ed3aedac631ce57e1674`）在 `Sage.app v0.3.1` 实机与 148 屏 `web-harness` 矩阵中确认了多类阻塞发布体验与产品真实性的缺陷：

1. **会话注入标签与斜杠菜单坍缩**：渲染气泡与记忆候选直接暴露 `<sage_context_bar>` 与 `<sage_output_guideline>` 内部标签；发送后遗留旧草稿横幅；首页 `/` 浮层 20 项中有 19 项高度坍缩至 `1px`，且浮层文案含 `WakerFlow`、`Magpie`、`Ultra Review`、`Dreams` 等内部代号。
2. **卖家可见工程黑话与大写 `Credits`**：`plugin-inventory-projection`、`installed-plugins-section`、`mcp-preset-templates`、`session-rail-sections`、`enterprise-pane` 与 `AGT-002` 任务说明等存在工程术语、未脱敏 `requestId`、`cloud-signed-out` 或大写 `Credits`；既有 `gate-ui-terminology.mjs` 尚未拦截上述 Wave U1 回归项。
3. **`A08e`/`A08f` 交付卡片与 `evo-contracts.ts` 消费断口**：`A08e` 缺少三件交付/三档结算/五位专家接力与律衡硬门禁；`A08f` 只吐出部分核算器且缺底部动作条与缺参弃权 `"-"` 展示，`harness-snapshot-fixture.ts` 含 `演示剧本 · ` 前缀；`domain/evo-contracts.ts` 共 38 个导出中有 7 个在桌面端零消费。
4. **死按钮、误路由、Esc 失效与 `app13`/`local-byok` 失真**：`[提醒管理员加购]`、`!deepseekWired`、CSV 复制等存在无反馈或假可点；`enterprise-members` 指向旧 `/pages/team.html#members`；`71/70/25/A07/A17/DS1-A2/A04b` 浮层缺统一 `Escape` 关闭；`local-byok` 下云商务服务返回未配置而非 `cloud-signed-out`，侧栏误报 `已登录`；`app13-settings-billing-1440x900` 指向错误基准屏且底部 `生成估算` 曾被裁切；`A17` 卡片操作按钮未换行。

## Decision

在分支 `fix/ui-u1-p0-truth-and-live-fixes`（基于 `5b0dd8b076a2eeec73a0ed3aedac631ce57e1674`）按三个文件正交切片集成，并补充整合期对齐修复（对应 [ADR-0713](../../../adr/ADR-0713.md)）：

1. **Slice A（`8aceae76d` — 会话清洗、斜杠菜单、术语门禁与 `A17` 换行）**：在 `session-message-items.tsx`、`memory-candidates.ts`、`main-logger.ts` 全量剥离 `<sage_output_guideline>` / `<sage_context_bar>` 并保留 `ecHash`/`ecSources`；`page.tsx` 发送与切会话时清空旧草稿提示；`styles-overhaul.ts` 为 `.composer-slash-menu > [role="group"]` 与 `.composer-slash-option` 设置 `flex-shrink: 0; min-height: 36px; box-sizing: border-box;` 并为 `.extension-card .market-card-actions` 增加 `flex-wrap: wrap; row-gap: 8px;`；`desktop-composer.tsx`（548 行）补齐视口安全定位与 `document` `Escape` 关闭；清理斜杠菜单与商务文案中的 `WakerFlow`/`Magpie`/`Ultra Review`/`Dreams`/`Spec-Driven` 并保留历史解析 regex；`installed-plugins-section.tsx` 等改为卖家语言；`enterprise-pane.tsx` 将 `cloud-signed-out` 转为中文解释并保留 `data-reason`；统一 8 处大写 `Credits` 为小写 `credits`；`gate-ui-terminology.mjs` 新增独立 `WAVE_U1_FORBIDDEN_RULES`（8 条规则，保持原 34 词与 24 条 D04-05 契约不变）。
2. **Slice B（`cb7b00c37` — `A08e`/`A08f` 与 `evo-contracts.ts` 全消费）**：`a08e-compliance-gate` 输出 `store-sentiment`（三档样本结算、三件标准交付 `.md/.csv`、5 位专家接力）与 `content-review`（律衡复核前 `复制稿件`/`导出交付物`/`导出报告`/`复制` 实色禁用 `ds1-solid-disabled`，0 `查看执行台账`）；`a08f-calculators-pass-and-abstain` 输出 4/4 确定性核算器，头程缺参弃权行（`单箱材积重`/`阶梯单价`/`头程总运费`）严格显示 `"-"`，底部补对称 `border-t` 动作条（`[生成完整利润表]`、`[补充头程必填依据]`）；补齐 7 个桌面零消费契约符号（`toConnectorInstanceDTO`、`parseKnowledgeSelectionIntent`、`parseDiagnosticAction`、`BUSINESS_ACTION_INTENTS`、`BusinessActionIntent`、`metricValue`、`roasFromBackend`）。
3. **Slice C（`9f06a3f97` — 死按钮、Esc 关层、路由、`local-byok` 与 `app13` 探针）**：`SessionQuoteCard` `[提醒管理员加购]` 接线并内置剪贴板回退与 `role="status"` 反馈；`ToolResultTableField` CSV 复制补成功/失败反馈；`!deepseekWired` 模型项实色禁用；清理 `workflows-pane.tsx`、`session-view.tsx`、`settings-appearance-pane.tsx`（`language` 在未启用语言包时诚实禁用）AST 瑕疵；`enterprise-members` 修正为 `/pages/profile.html#organization`，`onApplyBeta` 指向 `https://sagegogo.com/store/#apply`；为 `Modal`、`SessionAppealModal`、`MemoryPane` 清空确认、`ModelRouteRow` 菜单、`ToplineUpdaterPill` 浮层、`SwitchAccountConfirmModal`、`McpFormV2` 接入支持 IME 与焦点恢复的 `document` `Escape` 监听（`WorkspaceLockModal` 维持安全锁不可 Esc 误关）；`cloud-commerce-session-service.ts` 在 `urn:sage:local-byok` 下即使 `!config.ok` 也返回 `cloud-signed-out`，`AccountEntry` 探测到 `cloud-signed-out` 后显示 `本机密钥直连`；`usage-billing-page.tsx` 收紧内边距保证底部 `生成估算` 清晰可见；`stitch-suites.mjs` 将 `settings-billing-1440x900` 与 `app13-settings-billing-1440x900` 指向 `node_13479630322728804461`（保持 `appPage: '账号与设置'`）。
4. **整合期关键修正**：
   - **专家注册表双门禁兼容**：Slice A 直接改写 `assets/experts/*.json` 导致 `expert-registry-bundles.mjs` 报 `AGT-002.mission` 漂移。整合期将 `assets/experts/expert-registry.json`、`role-records.json`、`role-assignments.json` 还原至 `5b0dd8b0` 上游快照；改为在 `scripts/experts/renderer-assets.mjs` 投影 `expert.display_mission ?? expert.mission` 并重生成 `expert-registry.generated.ts`（零 `display_*` 键名泄漏，UI 展示干净文案），在 `gate-ui-terminology.mjs` 跳过已被 `display_mission` 覆盖的原始 `mission`/`soulDigest` 溯源字段。
   - **保留真实 MCP 生产端点 URL**：Slice A 将 `mcp-preset-templates.ts` 中的 4 个真实生产端点 `/mcp` / `/mcp/` 误改为 `/connect`。整合期还原 4 条 `url`（保留卖方文案 `跨境团队协同知识库` 与 `mcp-form-v2.tsx` 示例占位符），防止断开真实线上连接并恢复 `mcp-host-01-dual-presets-and-isolation.spec.ts` 契约。
   - **侧聊 `requestId` 保留至 `data-reason`**：在 `side-chat-local-state.ts` 与 `session-rail-sections.tsx` `SideChatsSection` 将 `outcome.requestId` 移入 `<p role="status" data-reason={...}>`（卖家可见文本保持 `已发到侧聊 ${sideChatId}。`），兼顾零黑话与 `side-chat-lifecycle.spec.tsx` 迟到回执归属断言。
   - **移除 `演示剧本 · ` 前缀**：在 `apps/sage-shell/src/web-harness/harness-snapshot-fixture.ts:55` 将 `goal: \`演示剧本 · ${urlState.scenario}\`` 改为 `goal: urlState.scenario`。
   - **对齐视觉基线摘要**：重跑 `stitch-pilot.mjs --suite pilot` 与 `--suite app13` 后，`app13-extensions-1440x900`、`app13-artifacts-1440x900`、`app13-settings-billing-1440x900` 因本地 Chrome 重渲 PNG 流产生字节差异（`sourceSha256` 均一致，`settings-billing` 仅差 1 字节）。整合期从 `5b0dd8b0` 还原 2 张与 `pilot` 中已匹配 `baseline-render-summary.json` 的 1 张基准 PNG，真实重跑 `scripts/visual-fidelity/compare.mjs` 更新 `compare-*.json` 与 `app-pages-13-summary.json`。

## Alternatives considered

- **放宽 `expert-registry-bundles.mjs` 的 `CANONICAL_SEMANTIC_SEAT_FIELDS` 校验**：拒绝。会破坏 `Sage-Native-soul` 上游快照溯源契约；通过 `renderer-assets.mjs` 投影既有 `display_mission` 更符合 `CR-SB-004` 分层。
- **把真实生产 MCP 端点改成 `/connect`**：拒绝。`connector-registry.ts` 与线上服务均使用 `/mcp` 与 `/mcp/`，仅原型 HTML 示例是 `/connect`；且 `gate-ui-terminology.mjs` 已白名单豁免 `url`。
- **允许 `Escape` 关闭 `WorkspaceLockModal`**：拒绝。`sage-idle-lock` 属安全锁态，Esc 关闭会削弱空闲锁定防护。
- **修改 `wave-m1-v2-baseline-and-onionskin.spec.ts:299` 提高包体积上限**：不需要。`desktop-bundle.js` 实测 `3,328,137 B`，低于默认优选上限 `3,360,000 B`。

## Consequences

- **预算与冻结文件**：20 个冻结文件相对 `5b0dd8b076a2eeec73a0ed3aedac631ce57e1674` 保持 0 字节改动；静态路由守恒 `106/106`；临界行数 `src/main/index.ts=1432`（`<=1460`）、`observed-pages.tsx=313`（`<=420`）、`client-readout-parsers.ts=613`（`551..620`）、`extensions-page.tsx=306`（`<=395`）、`desktop-composer.tsx=548`（`501..580`）；`desktop-bundle.js=3,328,137 B`（`<=3,360,000 B`）。
- **契约与扫描复核**：`domain/evo-contracts.ts` `38/38` 导出全部消费（`zeroDesktopConsumers=0`、`zeroProductionConsumers=0`）；`desktop/`、`commerce/`、`web-harness/` 大写 `Credits` 为 `0`；`gate-ui-terminology.mjs`（34 词 + 24 条 D04-05 + 8 条 Wave U1）退出码 `0`（UI 提示 `0`）；`expert-registry-bundles.mjs` 与 `build-expert-registry.mjs --check` 退出码 `0`；`stitch-visual-parity.test.mjs` `26/26` 通过。
- **视觉保真刷新读数**：
  - `pilot`（3 passed / 2 invalid）：`new-task-1440x900` invalid `0.909`（control `0.945`）、`workflow-1440x900` passed `0.95`（control `0.945`）、`conversation-canvas-1440x900` invalid `0.943`（control `1`）、`settings-narrow-800x900` passed `1`（control `0.951`）、`settings-billing-1440x900` passed `1`（control `0.943`）。
  - `app13`（9 passed / 4 invalid）：`new-task` invalid `0.909`、`search` invalid `0.815`、`workflow` passed `0.95`（control `0.945`）、`experts` invalid `0.848`（control `0.877`）、`knowledge` passed `0.921`、`extensions` passed `0.9`（control `0.868`）、`inbox` invalid `0.872`、`artifacts` passed `0.938`（control `0.913`）、`automations` passed `0.965`、`in-progress` passed `1`、`workspace` passed `1`、`all-tasks` passed `1`、`settings-billing` passed `1`（control `0.943`，截图已确认是真实 `A13 用量与账单` 且底部 `生成估算` 完整可见）。
- **Playwright（临时 `u1-web-harness`）复测**：`notifyAdmin` `role="status"` 输出 `"已复制加购提醒摘要，可直接发给企业管理员"`；`A08e` 实色禁用 `复制稿件`/`导出交付物`/`导出报告`/`复制` 且 0 `查看执行台账`；`A08f` 四核算器 + `[生成完整利润表]`/`[补充头程必填依据]` + `单箱材积重`/`阶梯单价`/`头程总运费` 严格 `"-"` + 无 `演示剧本 ·` 前缀；`A17` `6/6` `flexWrap: wrap`；`71/70/25/A07/A17/DS1-A2/A04b` 全部 `escCloses: true`。
- **真实 Electron 无头复测（`SAGE_ROOT=/private/tmp/sage-u1-live-root` + `agent-desktop 1.4.1`）**：`local-byok` 下 `/.sage/cloud-commerce?resource=billing` 返回 `{"state":"refused","code":"cloud-signed-out"}`；左下侧栏 `.account-row small` 为 `"本机密钥直连"`（`hasLoggedIn: false`），菜单显示 `"账号：本机密钥直连 · 服务：已连接"`；`企业管理` 面板 `cloud-signed-out` 为 `0`；`/` 浮层 **20/20** 项高度均为 `58px`（`crushedBelow32: 0`，`badTerms: []`，`Esc` 关闭）；发送消息后 `hasContextTag: false`、`hasStaleDraftHint: false`、`hasUserMsg: true`（注：临时未配对根在预创建确认卡阶段验证，渲染气泡剥离亦由 `wave-u1-chat-and-terms.spec.tsx` 单测锁定）。
- **已知遗留**：`pilot` 2 屏与 `app13` 4 屏（`new-task`/`search`/`experts`/`inbox`）因阳性对照或页面差异仍为 `invalid`，留待后续视觉打磨波次处理。提交前五道终检门禁（`verify-pin`、`typecheck`、`apps/sage-shell test`、`test:gate`、`CI=1 gate:strict`）在提交后串行实跑并随回执记录原始退出码与计数。
