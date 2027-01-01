# Wave WF-8B · v0.4.4 原生工作流 UI、交付视图舞台、技能池扩容与中文斜杠检索

- 关联 ADR：[ADR-0741](../../../adr/ADR-0741.md)
- 日期：2027-01-02
- 分支：`feat/v044-native-workflow-ui`
- 基线：`1c79ff42f5d2d61f92ebb5f07205adba66222c02`（`Sage v0.4.3`，[ADR-0740](../../../adr/ADR-0740.md) / [发布 Note](../packaging/2027-01-01-sage-0-4-3-d72-revocation-notarized-ga-release.md)）
- 前序 CI 备注：基线 `main` 前序 Run `53180167902` 实测 `completed / failure`（`https://github.com/zjgulai/Sanbao/actions/runs/53180167902`），本波不补推 `fix/stage2-audit-20261223`。

## Problem

在 `Sage v0.4.3` 基线上，三项影响原生工作流闭环的关键能力尚未打通：

1. **动态工作流目录与连接器水合缺口（`wf-commerce`）**：仅 `8` 条静态商店工作流与 `3` 条特化表单可直接执行，第 9–40 条工作流缺少 Draft 2020-12 `$ref` 表单归一化、`wf_table` `.csv`/`.xlsx` 安全校验上传、`inputs` 报价透传、`Cmd+K` 全量按需搜索，以及 `tool_service` Ed25519 `.sagepack` 连接器描述符水合。
2. **结构化交付视图截断与舞台缺失（`deliverable-stage`）**：`session-channel-fold.ts` 与 `tool-results.ts` 对工具结果统一施加 `8192 B` 截断，无法承载多积木交付视图，且缺少同时兼容直出态与云端 `view_template + data` 指针态的 `GUARD-1..5` 归一化、8 类零渐变积木舞台、`INV-01` 不可隐藏证据护照及危险可执行扩展名拒止。
3. **大规模技能池截断与中文斜杠检索缺失（`skills-slash`）**：host 技能快照与本地合并上限过小（`100`），同名合并未回填中文 `displayName`，输入框 `/` 预过滤仅匹配英文命令前缀，导致中文检索无法召回技能。

## Decision

由 `wf-commerce`、`deliverable-stage`、`skills-slash` 三路正交研发并由 `gate-verifier` 统一构建终验，在严守 `packaging-sage/product.json` 保持 `"0.4.3"`、全部冻结锚点与四大热点 `0 B` diff、Renderer 包体 `<= 3,635,000 B` 的约束下以单一原子提交落盘（共 `35` 个修改文件 + `10` 个新建源码/测试路径，另有本波 `4` 份 ADR/Note 索引文件）：

1. **`wf-commerce`（主进程重校验 + 极简动态表单，保留 `8` 静态 / `3` 特化零回归）**：
   - 新建 `apps/sage-shell/src/main/commerce/store-workflow-schema.ts`（`152 L`）：Draft 2020-12 深度 `<=6` / 属性 `<=64` / 禁原型污染校验、`$ref: "#/$defs/<Name>"` 合并归一化（`TabularUploadSlot`、`*_file_id`、`DecimalString`、`enum`/`oneOf`、`boolean`/`number`/`date`/`textarea`/4 类 `array`）、`sanitizeSellerOutputText()` 脱敏、64 条 5min TTL single-flight LRU 缓存与清理函数。
   - 新建 `apps/sage-shell/src/main/commerce/store-wf-table-upload.ts`（`64 L`）：`wf_table` 仅放行 `.csv`/`.xlsx`（`<= 10_485_760 B`），拒 `.xls`/`.xlsm`/双扩展名/空/超限；`.xlsx` 验 `PK\x03\x04` 拒 OLE 并复用 `readXlsxWorkbook` 防 Zip-Bomb（`>= 1` sheet）；`.csv` 禁 `0x00`、严格 UTF-8、`>= 2` 非空行且首行含 `,`（`voc_dataset` 零改动）。
   - 修改 `cloud-commerce-contracts.ts`、`store-files-and-deliverables.ts`、`desktop-store-client.ts`、`cloud-commerce-session-service.ts`：接入免登录公网只读 `store-workflow-detail`、`wf_table` 分片上限 `12_000`、`STORE_QUOTE_ALLOWED_KEYS` 增 `inputs`（深度 `<=6`、UTF-8 JSON `<= 3072 B`）、`workflows()`/`publicCatalog()` 读取上限提至 `512 KiB`、`catalogDetail`（`redirect: 'manual'`、`credentials: 'omit'`、`10_000ms`、`256 KiB`）；清理会话内存同步清理 schema 缓存。两处门禁锁正则计数均实测 `=== 4`。
   - 修改 `access-plan-contracts.ts`（`+2 L` 纯类型 `displayName?: string`）与 `access-plan-session-handlers.ts`：注入脱敏 `displayName`；XREPO-04 预清洗未签名 `tool_service` 覆盖；对 `signed_sagepack_archive` 调用 `importSagepack` 验签解包读取 `sage.connector_descriptor.v1`（拒 `stdio`/`command`，仅允 `streamable-http` / `sse`，校验 `https://` 或安全相对 `bridge_endpoint` 并提取 `seller_display.title_zh`）。
   - 新建 `apps/sage-shell/src/product/app/desktop/extensions/store-dynamic-form.tsx`（`94 L`，零新增 CSS 类，复用 `explainRefusal` 替代原始错误码插值），同步 `store-run-contract.ts`、`store-run-client.ts`、`store-workflow-catalog.ts`、`store-workflow-section.tsx`、`store-run-quote-steps.tsx`、`access-plan-display.ts` 与 `command-palette-modal.tsx`（`Cmd+K` 仅切入 `cat === 'workflows'` 且未缓存时单次按需 `readStoreWorkflows()`，零污染默认搜索与零轮询）。
   - 新建 `apps/sage-shell/test/wave-v044-store-dynamic-workflows-and-hydration.spec.tsx`（`457 L`，`6` 项用例）。
2. **`deliverable-stage`（`0 B` 类型契约 + 主进程 `GUARD-1..5` + 8 积木舞台）**：
   - 新建纯类型 `apps/sage-shell/src/domain/deliverable-view-types.ts`（`188 L`）；修改 `apps/sage-shell/src/appservice/contracts.ts` 扩展 `ToolResultBusinessCard` 与 `InputSkillView.displayName?: string | null`。
   - 新建 `apps/sage-shell/src/main/session/deliverable-view-normalizer.ts`（`235 L`）：同时兼容直出态与云端 `view_template + data` RFC 6901 指针态及 `INDETERMINATE_MISSING_INPUT` 抑制；落实 8 积木闭集、`1..24` 块、`20×500` 表、`200` 点有限数值图（拒渐变/XSS）、`120×4000` 差异、KPI `missing -> null`（`—`）及单位大写 `credits` 统一归一化为小写 `credits`、`action_board` 强制 `readonly`、`evidence_passport` `INV-01` 不可隐藏并兜底缺口说明、`file_downloads` 白名单与剥离本机用户目录前缀。
   - 修改 `session-channel-fold.ts` 与 `tool-results.ts`：`MAX_DELIVERABLE_VIEW_TEXT = 131_072`，超限返固定哨兵（禁 `.slice` 切碎 JSON，`streamToolPart.resultText` 仍保 `8192`）；修改 `native-file-actions.ts` 与 `wave-d97-main-hooks.ts` 统一复用 `isBlockedExecutablePath` 拒止 `.app/.sh/.command/.dmg/.pkg/.scpt/.exe/.bat/.cmd/.msi`。
   - 新建 `apps/sage-shell/src/product/app/desktop/session/deliverable/deliverable-cards.tsx`（`35 L`）、`deliverable-visuals.tsx`（`61 L`）、`styles-deliverable-view.ts`（`1 L`，挂载 `styles.ts` 并登记 `desktop-design-scale.spec.ts`）；接入 8 个极薄舞台文件（`session-tool-results.ts`、`session-assembly-types.ts`、`session-business-cards.ts`、`session-card-registry.tsx`、`session-view-helpers.ts`、`artifact-stage-pane.tsx`、`stage/artifact-stage-adapters.tsx`、`stage/right-pane-coordinator.ts`）。
   - 新建 `apps/sage-shell/test/product-app/wave-v044-deliverable-view-stage.spec.tsx`（`280 L`，`4` 项用例）。
3. **`skills-slash`（`500 / 1200` 技能池扩容 + 中文分级检索 + 守卫兼容）**：
   - 修改 `bridge-endpoints.ts`（上限 `100 -> 500`）、`input-selections.ts`（`MAX_SKILLS = 500`、`MAX_LOCAL_SKILLS = 1200` 并回填同名中文 `displayName`）、`main-collaboration-knowledge-wiring.ts`（`userSkillRows` 优先）与 `client-workspace-and-inputs.ts`（透传可选 `displayName`）。
   - 修改 `composer-slash-and-preview.tsx`（`MAX_SLASH_VISIBLE = 40`，复用 `SKILL_DISPLAY_TITLES` / `SKILL_SOP_BRIEFS`，分级排序）与 `composer-inputs-entry.tsx`（中文检索并封顶 `60`）；按终验反馈在 `desktop-composer.tsx:242` 恢复紧凑 `SLASH_COMMAND_REGISTRY.filter((i) => ...)`（兼容中文摘要与多斜杠匹配，`469 L`），不改动 `paper-tiger-waves-01-to-68.ts`。
   - 新建 `apps/sage-shell/test/product-app/wave-v044-skills-pool-and-slash-zh.spec.tsx`（`239 L`，`5` 项用例）。
4. **工作树环境修复（`gate-verifier`）**：
   - 发现 worktree 初始化时误生成的 `vendor/vendor/` 嵌套导致缺失 `vendor/dsh-desktop/deepseek-harness`（`cmp` 确认两份 `dsh-desktop.pin` 完全一致）；经协调者授权将 `dsh-desktop` 与 `sanbao-prototype` 移回 `vendor/` 并移除多余 `vendor/vendor/`（均在 `.gitignore` 内，`vendor/dsh-desktop.pin` 零改动），同时确认 `tmp/stitch-baseline-27/baseline-render-summary.json` 路径正确。

## Alternatives considered

- **在 Renderer 执行完整 Draft 2020-12 校验、指针解引用与新增中文词典**：否决；会令 `desktop-bundle.js` 越过 `3,635,000 B` 硬上限，改为全部重逻辑下沉 `src/main/**` 并复用既有词典。
- **修改 `test/support/paper-tiger-waves-01-to-68.ts` 移除字面量断言**：否决；守卫测试不得擅改放宽，改为在 `desktop-composer.tsx:242` 保留紧凑的 `SLASH_COMMAND_REGISTRY.filter(...)` 并支持中文摘要匹配。
- **在 `session-channel-fold.ts` 对超长交付视图执行 `.slice`**：否决；会破坏 JSON 完整性，改为独立 `131_072 B` 无损放行并超限返固定哨兵。

## Consequences

- **构建与包体实测（`pnpm --dir apps/sage-shell build`）**：
  - `tsc && node scripts/build-renderer.mjs`：`exit 0`。
  - `apps/sage-shell/lib/main/desktop-bundle.js`：**`3,634,024 B`**（bundle 内容 `3,621,046 B`，`<= 3,635,000 B`，余量 **`976 B`**，较 `v0.4.3` 基线 `3,616,416 B` 净增 **`+17,608 B`**）。
  - `desktop-assets-avatars.js`：`2,917,973 B`（avatars `2,917,922 B`）；`desktop-assets-fonts.js`：`914,540 B`（fonts `914,493 B`）。
- **冻结锚点、热点与正则守恒实测**：
  - 四大热点 `git diff --stat`：`0 B`；行数严格 `apps/sage-shell/src/main/index.ts = 1432`、`apps/sage-shell/src/main/session/session-channel.ts = 1054`、`apps/sage-shell/src/product/app/desktop/session/styles-session.ts = 223`、`apps/sage-shell/src/product/app/desktop/session/session-view.tsx = 780`。
  - `apps/sage-shell/src/product/app/desktop/` 全部 `.ts`/`.tsx` 文件均 `< 800 L`（最大 `session-view.tsx = 780 L`、`store-run-contract.ts = 776 L`）。
  - 冻结文件 `git diff --stat`：`0 B`（`contracts-pin.json`、`packaging-sage/product.json = "0.4.3"`、`package.json`、`apps/sage-shell/package.json`、`apps/sage-shell/test/web-harness.spec.ts`）。
  - `apps/sage-shell/src/main/commerce/cloud-commerce-session-service.ts` 门禁锁计数：`deps.rootEligibility.admit(root.generation)` = **`4`**、`if (!sameLease(lease)` = **`4`**。
  - 静态扫描：修改与新增 `src/product/**` 零 `'/api'` 字面量、零本机用户目录绝对路径；新增产品目录零大写 `credits`、`dangerouslySetInnerHTML`、SVG 渐变标签与 `Google Chrome` 字面量。
- **契约与定向单测实测**：
  - `verify-pin.mjs --consumer-role desktop`：`PASS — 51/51 files (commit-reproducible 028c592d + disk hashes)`。
  - 构建后 7 套 Vitest 终验：**`7 passed (7)` / `117 passed (117)`**（`Duration 9.05s`）：
    - `test/product-app/wave-v044-skills-pool-and-slash-zh.spec.tsx`：`5/5`
    - `test/wave-v044-store-dynamic-workflows-and-hydration.spec.tsx`：`6/6`
    - `test/product-app/wave-v044-deliverable-view-stage.spec.tsx`：`4/4`
    - `test/product-app/desktop-orphan-classes.spec.ts`：`2/2`
    - `test/product-app/desktop-design-scale.spec.ts`：`3/3`
    - `test/web-harness.spec.ts`：`3/3`
    - `test/paper-tiger-census.spec.ts`：`94/94`（修复 `desktop-composer.tsx:242` 后转绿）。
  - 首轮 `gate:strict`（`80/81 PASS`，`objects: 1613/1614`，`skipped=0`，`failed=1`）精准拦出 `sage-shell-quality` 下 `709/711` 文件通过、仅 2 文件 8 项回归（`desktop-search.spec.tsx` 7 项与 `desktop-copy-voice.spec.ts` 1 项）；修复 `command-palette-modal.tsx:121`（改为 `cat === 'workflows'` 按需加载）与 `store-dynamic-form.tsx`（复用 `explainRefusal`）后复跑 4 套回归 Vitest：`4 passed (4)` / `34 passed (34)`（`desktop-search` `18/18`、`desktop-copy-voice` `6/6`、`wave-v044-store-dynamic-workflows-and-hydration` `6/6`、`wave-d2-atelier-layer1-and-cmdk` `4/4`）。
- **待核对项与边界**：
  - 完整 `CI=1 SAGE_REQUIRE_CONTRACTS=1 pnpm run gate:strict` 需在最终原子提交干净工作树后复跑至 `exit 0`（`81/81 PASS`），最终字面退出码与读数以本次提交后终验回执为准。
  - `desktop-bundle.js` 仅余 `976 B` 预算缓冲，后续新增 Renderer 功能需同步瘦身或另立 ADR。
  - 主仓 `Sage`（`1c79ff42f5d2d61f92ebb5f07205adba66222c02`）、`Sage-Native-soul` 与 `Sage-2.0` 保持零改动；本波仅推送 `origin/feat/v044-native-workflow-ui`，未触碰 `main` 或 `fix/stage2-audit-20261223`。
