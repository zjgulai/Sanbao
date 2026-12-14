# Wave 3 公式血缘锁定补丁、16.6ms 流式帧凝聚与四元组免审确认坞、生效工具集自愈诊断及双门禁沙箱落地页草稿闭环

- 关联 ADR：[ADR-0668](../../../adr/ADR-0668.md)
- 日期：2026-12-14

## Problem

在商业化 GA Wave 1（`ADR-0666`）与 Wave 2（`ADR-0667`）夯实安全沙箱、双 SQLite 账本与多专家并发底座后，卖家在日常高频交付物修订、流式审阅、连接器运维与跨境专题落地页发布四个界面与服务闭环仍存在关键缺口：
1. **财务表格公式血缘被静态覆写风险**：若补丁直接用静态数字替换 `.xlsx` 中的派生公式单元格（例如 `E2` 的 `=ROUND((C2-D2)/C2, 4)`），工作簿将丧失后续联动核算能力；且写回工作区前若缺少版本快照与 `tmp + fsync + rename` 原子替换，异常中断会损坏原表。
2. **流式表格抖动、吸底抢焦点与确认疲劳/越权两难**：高频 token 流中未闭合的 GFM 表格行会导致列宽反复跳动，用户上滑超过一行查阅历史时被强行拉回底部；纯鼠标点击确认效率低，而若为写操作或已被外部不可信输入污染（`turnTainted`）的回合开放免审期则会导致越权安全事故。
3. **生效工具黑盒、配置抽屉误关丢稿与报错术语晦涩**：卖家需要看清当前专家席位真正挂载的工具清单、参数占用与免审/需审数量；编辑未保存时按 `Esc` 或点遮罩直接关闭会丢失输入；原始错误码直出违反 Stitch 2.7 卖家零术语红线。
4. **落地页广告脱节、P0 合规触雷与线上主主题误覆盖**：欧美英站点若出现首屏价格与广告承诺不符、漏标含 VAT 售价、在欧盟页搬运 `$0 US Insurance` 或宣称 `cures mastitis` 等医疗疗效，将触发封店与监管处罚；预览画布须阻断一切外网请求，Shopify 推送绝不可直接改写 `role: 'main'` 线上在售主题。

## Decision

1. **公式血缘保护与无损 OOXML 表格补丁（`SAGE-W3-01`）**：
   - 新增 `apps/sage-shell/src/main/files/formula-preserving-patcher.ts` 与 `spreadsheet-formula-eval.ts`，同时扫描 `readXlsxWorkbook` 与原始 `xl/worksheets/sheet*.xml` `<f>` 标签（含共享公式 `<f t="shared" .../>`）；凡命中公式单元格且未显式开启 `allowFormulaOverride: true`，100% 返回 `ERR_FORMULA_CELL_PROTECTED` 且零字节改动。
   - 基于 `fflate` 仅更新目标上游输入单元格并保留原样式 `s="..."`、工作表关系及 `<calcPr fullCalcOnLoad="1"/>`，通过无 `eval` 递归下降求值器重算派生缓存 `<v>` 与顶部财务 KPI 变化摘要（如 `预估净毛利率 21.4% → 24.8% (+3.4pp)`），在 `$SAGE_ROOT/matters/<matterId>/artifact-versions/`（`0700/0600`、`assertInsideRoot` 守护）生成快照后原子替换目标 `.xlsx`。
2. **`16.6ms` `rAF` 流式凝聚、四元组 30 分钟免审租约与全键盘确认坞（`SAGE-W3-02`）**：
   - 新增 `apps/sage-shell/src/product/app/desktop/session/stream-frame-coalescer.ts`，按 `16.6ms` 帧预算批量刷新流式文本，自动补齐末尾未闭合 GFM 表格列数且不改动已完成表格与代码块，并以 `24px` 阈值实现上滑即停、回底重吸的磁吸滚动控制。
   - 新增 `apps/sage-shell/src/main/authority/scoped-capability-lease.ts`，对 `(matterId, productSlug, toolName, canonicalWorkspace)` 计算确定性 SHA-256 租约键（默认 `30` 分钟 TTL），在 `destructiveHint === true` 或 `turnTainted === true` 时无条件拒绝签发与放行（`ERR_LEASE_FORBIDDEN_FOR_DESTRUCTIVE_OR_TAINTED`）。
   - 新增 `apps/sage-shell/src/product/app/desktop/session/keyboard-approval-dock.tsx`，支持 `Space` 切换经营影响预演、`⌘+Enter` 单次允许、`⌘+Shift+Enter` 30 分钟免审（高风险或污染态下物理隐藏按钮并禁用快捷键）及 `⌘+Backspace` 聚焦批注与提交驳回。
3. **生效工具集检查器、脏表单拦截与 8 类中文自愈诊断（`SAGE-W3-03`）**：
   - 新增 `apps/sage-shell/src/product/app/desktop/extensions/effective-toolset-inspector.tsx`，输出按席位裁剪后的生效工具、预估参数占用及 `免审直通` / `需人工确认` `tabular-nums` 指标。
   - 新增 `dirty-form-guard.ts` 并兼容接入 `connector-drawer.tsx`，在 `isDirty === true` 时拦截 `Esc` 与背景关闭，提示「当前更改尚未保存：保存修改 / 放弃更改 / 继续编辑」；新增 `connector-self-heal-card.tsx` 覆盖全部 8 类连接异常修复指引与一键重检，将原始错误码收入 `data-tech-detail="true"` 折叠区。
4. **零网络沙箱落地页画布与双否决草稿发布闭环（`SAGE-W3-04`）**：
   - 新增 `apps/sage-shell/src/main/commerce/storefront-compiler.ts` 编译带严格内联 CSP（`default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:`）与 `buildSha256` 的零外链静态 HTML 及标准 Shopify OS 2.0 资产包（`sections/sage-campaign-lp.liquid` + `templates/page.sage-campaign.json`）。
   - 新增 `storefront-service-bridge.ts` 执行广告首屏连续性（含欧英必选含 VAT 标价与禁美区医保横幅）与四项 P0 合规否决双门禁；仅当 `PASS` 且 `humanApproved === true` 时推送至 Shopify `unpublished` 草稿主题（`role === 'main'` 硬拒 `ERR_SHOPIFY_MAIN_THEME_PROTECTED`）或经 `checkSsrfUrl` 守卫的静态预览网关，并将 `buildSha256` 与 `previewUrl` 写入 `ledger-v1.sqlite3`；新增 `workspace/business-canvas-storefront-pane.tsx` 提供 `<iframe sandbox="allow-scripts" srcDoc={...} />` 预览与实色禁用锁定发布面板。

## Alternatives considered

- 新建顶层 `deliverable-studio.html` 独立入口承载表格与落地页审阅：否决；`desktop-document.ts` 对未知顶层 HTML 返回 404，表格侧窗已有隔离的 `excel-diff-window.ts`（`dsh-app://app/index.html#excel-diff/<reviewId>`），落地页预览在工作区 `BusinessCanvasFrame` 沙箱 `srcDoc` 内即可实现零网络隔离。
- 在渲染层直接导入 `node:crypto` 或 `main/commerce/*` 类型：否决；违反 `sage-architecture-rules` 对 `renderer` 层的严格单向依赖防火墙（含 `import type`），渲染层保持纯视图契约与浏览器安全摘要计算。

## Consequences

- `vendor/`、`packaging-sage/product.json`、`apps/sage-shell/src/main/index.ts`、`shell.cordis.patch.yml` 与根/子 `package.json` 保持 100% 零改动，零新增第三方依赖。
- 全部新增源文件与双套自动化验收测试文件均严格小于 `380` 物理行，全面通过 `typecheck`、`build`、`vitest`、`test:electron` 与 Stitch 2.7 / 架构静态门禁。
