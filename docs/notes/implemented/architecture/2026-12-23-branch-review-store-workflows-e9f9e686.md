---
title: 差异审查归档：origin/feat/store-workflows @ e9f9e6865（SB-Q3 Option A）
doc_type: note
module: sage-shell
topic: branch-review-store-workflows
status: stable
created: 2026-12-23
updated: 2026-12-23
owner: self
source: human+ai
---

# 差异审查归档：`origin/feat/store-workflows @ e9f9e6865`（SB-Q3 Option A）

- 决策：[ADR-0709](../../../adr/ADR-0709.md)（D4 · SANBAO-37 / SB-Q3）
- 相关：[ADR-0679](../../../adr/ADR-0679.md)（Store 跨仓产品权威分工与旧分支仅作参考）、[ADR-0687](../../../adr/ADR-0687.md)（AccessPlan 配对闭环）、[Wave H2 过程记录](../process/2026-12-23-wave-h2-desktop-audit-closure.md)

## Problem

审计项 SANBAO-37 / SB-Q3 要求复查远端旧分支 `origin/feat/store-workflows @ e9f9e6865` 相对当前基线的真实差异，并决定是否合入。该分支包含 3 个 2026-12-08 的旧提交（D5.1–D5.6：主进程 Store 客户端、工作流页签、对话内报价/运行/交付/申诉卡、进行中页与账户设置 Credits 面板），但当前基线已自 `7f311886`（2026-12-08，ADR-0642）继续推进 353 个提交，Store 能力已通过后续 Wave F3/F4/F5 与 ADR-0679/0687/0700/0701 独立演进，并建立了 `106/106` 路由权威矩阵。若盲合旧分支，会引入旧 `/.sage/store` 路由与旧分母 `99→100`，与现行 `106/106` 路由权威、主进程安全边界及当前 649 行 `workflows-pane.tsx` 直接冲突。

## Decision

采用 **Option A：归档审查结论，不盲合旧代码**。保留该分支为只读能力参考，不执行 `git merge` / `git cherry-pick` / 推送；任何未覆盖的旧 UI 能力只作为后续票据参考，必须基于现行 `/.sage/cloud-commerce` 契约与 `106/106` 路由基线重新设计。

### 实测命令证据（2026-12-23，基线 `30b9e53c` / 当前 HEAD `17c61c7`）

- `git rev-parse origin/feat/store-workflows`：`e9f9e6865c44960f626e54767c119b6d7e6ecca6`
- `git rev-parse 30b9e53c`：`30b9e53c09cc78a964b5beb4f2e3e4069fa76997`；`git rev-parse HEAD`：`17c61c7a897a2ab02b2ddbc50c8385efa607fc62`
- `git merge-base 30b9e53c origin/feat/store-workflows`：`7f311886ad89b13ad4bf50f30a0b1a7142ac32a3`（`2026-12-08 10:01:59 +0800`，ADR-0642）
- `git rev-list --count 7f311886..30b9e53c`：`353`；`git rev-list --count 7f311886..origin/feat/store-workflows`：`3`
- `git log --oneline 30b9e53c..origin/feat/store-workflows`：
  - `e9f9e6865 feat(sage-shell): Store runs on the 进行中 page and Sage Credits in account settings (D5.5–D5.6)`
  - `1c28e66ea feat(sage-shell): in-conversation Store workflow quote, run, delivery and appeal cards (D5.4)`
  - `21d21e809 feat(sage-shell): Sage Store client in main and the workflows tab (D5.1–D5.3)`
- `git diff --shortstat 30b9e53c...origin/feat/store-workflows`：`47 files changed, 4665 insertions(+), 49 deletions(-)`
- `git diff --shortstat 30b9e53c..origin/feat/store-workflows`（两点分叉规模）：`2126 files changed, 16051 insertions(+), 401971 deletions(-)`；盲合会与现行基线大面积回退/冲突。
- 47 个分支触及路径中，28 个在当前 HEAD 已存在且 blob 哈希与分支全部不同，19 个为分支独有新路径。
- 路由权威冲突：分支 `route-authority-matrix.json` 的 `denominator.expected` 为 `100`（`routes=113`、`unique=100`），`scripts/gates/sage-route-authority.mjs` 为 `EXPECTED_ROUTES = 100`，并在 `route-skeleton.ts` 新增 `SAGE_STORE_PATH = '/.sage/store'`；当前基线为 `denominator.expected = 106`（`routes=119`、`unique=106`，`EXPECTED_ROUTES = 106`），Store 能力走 `/.sage/cloud-commerce` 与 `main/commerce/*`。
- 关键 blob 哈希（分支 → 当前 HEAD / absent）：
  - `apps/sage-shell/src/appservice/store-contracts.ts`：`7b837cd06042` → absent（基线 `cloud-commerce-contracts.ts` 689L）
  - `apps/sage-shell/src/main/store/store-service.ts`：`fab040f694bf` → absent（基线 `desktop-store-client.ts` 1102L、`cloud-commerce-session-service.ts` 784L）
  - `apps/sage-shell/src/main/store/store-wiring.ts`：`e6070253c1dc` → absent
  - `apps/sage-shell/src/appservice/route-authority-matrix.json`：`57bcbff030b5` → `b43c1ee805c6`
  - `apps/sage-shell/src/appservice/route-skeleton.ts`：`d2f3fa7d9e8e` → `14a393b7d2a9`
  - `apps/sage-shell/src/product/app/desktop/extensions/workflows-pane.tsx`：`9427a268e35d`（322L）→ `e9d5d0530fa8`（649L）
  - `apps/sage-shell/src/product/app/desktop/extensions/store-run-client.ts`：`bd6c8ecbd7fd` → `bbcb7d2ad234`
  - `scripts/gates/sage-route-authority.mjs`：`7a547bf42654` → `2b19053eed12`
  - `scripts/gates/sage-architecture-rules.mjs`：`a1d580e98f66` → `2ac09397b828`
- 关键安全/契约抽样：分支 `store-service.ts` 硬编码 `STORE_DEFAULT_ORIGIN = 'https://sagegogo.com'` 并允许 `SAGE_STORE_ORIGIN` 指向 loopback HTTP，`account` 由 renderer 传入且未接 `X-Billing-Account` / `activeBillingAccountId` / `owner-envelope.ts` / SSRF 校验；`store-wiring.ts` 仅取 `vault.refreshMaterial()?.accessToken` 与 `identitySession()?.identityHandle`，不满足现行主进程单一权威与多账户/企业账户契约。分支 `sage-architecture-rules.mjs` 向 `main` 模块名单追加 `'store'`，而基线已采用 `'commerce'` 模块与准入清单。

### 逐文件评估（47/47）

| # | 文件 | 分支变更 | 评估与结论 |
| --- | --- | --- | --- |
| 1 | `apps/sage-shell/src/appservice/composition.ts` | M +5/-0 | 基线已演进（`7b41a8de4f` ≠ `b6aecfae3f`）；旧 store 接线不合入。 |
| 2 | `apps/sage-shell/src/appservice/contracts.ts` | M +5/-0 | 基线已演进（`8ae4458ad2` ≠ `881407ac62`）；`store-unavailable` 旧契约由现行 cloud-commerce 契约替代，不合入。 |
| 3 | `apps/sage-shell/src/appservice/local-system-admission.ts` | M +1/-1 | 旧 `/.sage/store` 错误码接入；基线已演进（`5b75172ea9` ≠ `e6897def7d`），不合入。 |
| 4 | `apps/sage-shell/src/appservice/route-authority-matrix.json` | M +74/-1 | 分支 `expected=100` 且新增 `/.sage/store`；基线 `106/106`（`b43c1ee805` ≠ `57bcbff030`），不合入。 |
| 5 | `apps/sage-shell/src/appservice/route-skeleton.ts` | M +22/-0 | 新增 `SAGE_STORE_PATH`；违反 `106/106` 零新增（`14a393b7d2` ≠ `d2f3fa7d9e`），不合入。 |
| 6 | `apps/sage-shell/src/appservice/store-contracts.ts` | A +215/-0 | 旧 `/.sage/store` DTO（renderer 传 `account`）；已由 `cloud-commerce-contracts.ts`（689L）与 ADR-0679/0687/0700 取代，仅能力参考。 |
| 7 | `apps/sage-shell/src/base/env-registry.ts` | M +10/-0 | 新增 `SAGE_STORE_ORIGIN`；基线环境注册已演进（`9cd70104e8` ≠ `d2cfc57e4e`），不合入。 |
| 8 | `apps/sage-shell/src/main/app-service-options.ts` | M +4/-0 | 旧 `storeServiceRead/Write` 接口；基线已演进（`1aac8aeb52` ≠ `46bec41806`），不合入。 |
| 9 | `apps/sage-shell/src/main/app-service.ts` | M +3/-1 | 旧 store runner 装配；基线已演进（`e7c9a7cb6c` ≠ `5c72b47150`），不合入。 |
| 10 | `apps/sage-shell/src/main/index.ts` | M +2/-0 | 基线已演进（`2389c7fbf1` ≠ `5e7bc34965`）且为 `<= 1,460L` 临界文件；旧 `createStoreWiring` 装配不合入。 |
| 11 | `apps/sage-shell/src/main/local-system-runners.ts` | M +53/-0 | 旧 store read/write runners；基线已演进（`8560b8b476` ≠ `cfc00da446`），不合入。 |
| 12 | `apps/sage-shell/src/main/store/store-service.ts` | A +287/-0 | 旧 main Store 客户端（硬编码默认源、renderer account、无 activeBillingAccountId/owner 信封/SSRF 校验）；基线 `desktop-store-client.ts`/`cloud-commerce-session-service.ts` 取代，不合入。 |
| 13 | `apps/sage-shell/src/main/store/store-wiring.ts` | A +36/-0 | 旧 wiring 仅取 accessToken/identityHandle；未接现行账户与安全边界，不合入。 |
| 14 | `apps/sage-shell/src/product/app/desktop/extensions/store-activity-client.ts` | A +246/-0 | 旧活动客户端；基线已由新的运行/活动链路替代，不合入。 |
| 15 | `apps/sage-shell/src/product/app/desktop/extensions/store-appeal-dialog.tsx` | A +100/-0 | 旧申诉对话框；现行 Wave F3/ADR-0700 已具三态申诉时间线，不合入。 |
| 16 | `apps/sage-shell/src/product/app/desktop/extensions/store-catalog-client.ts` | A +153/-0 | 旧目录客户端；基线 `store-catalog-and-signups.ts` 等已取代，不合入。 |
| 17 | `apps/sage-shell/src/product/app/desktop/extensions/store-run-card.tsx` | A +287/-0 | 旧运行卡片；现行 `store-resilience-views.tsx` 与 Wave F4 视图已演进，不合入。 |
| 18 | `apps/sage-shell/src/product/app/desktop/extensions/store-run-client.ts` | A +300/-0 | 基线同名存在且更新（`bbcb7d2ad2` ≠ `bd6c8ecbd7`），不合入。 |
| 19 | `apps/sage-shell/src/product/app/desktop/extensions/store-run-format.ts` | A +70/-0 | 旧格式化器，绑定旧 DTO；不合入。 |
| 20 | `apps/sage-shell/src/product/app/desktop/extensions/store-run-frame.tsx` | A +32/-0 | 旧运行 frame 组件；不合入。 |
| 21 | `apps/sage-shell/src/product/app/desktop/extensions/store-run-result.tsx` | A +205/-0 | 旧运行结果组件；不合入。 |
| 22 | `apps/sage-shell/src/product/app/desktop/extensions/store-runs-panel.tsx` | A +94/-0 | 旧进行中面板；不合入。 |
| 23 | `apps/sage-shell/src/product/app/desktop/extensions/store-workflow-catalog.ts` | A +184/-0 | 基线同名存在且更新（`1f0e0e2789` ≠ `f1570f0152`），不合入。 |
| 24 | `apps/sage-shell/src/product/app/desktop/extensions/styles-store.ts` | A +100/-0 | 旧样式文件；基线样式壳层/令牌已演进，不合入。 |
| 25 | `apps/sage-shell/src/product/app/desktop/extensions/workflows-pane.tsx` | A +322/-0 | 基线同名已 649L（`e9d5d0530f` ≠ `9427a268e3`）且归 H2 切片 C；盲合会覆盖新实现，不合入。 |
| 26 | `apps/sage-shell/src/product/app/desktop/knowledge/monitor-and-search-pages.tsx` | M +14/-9 | 基线已演进（`2745c87cff` ≠ `a013b04201`），不合入。 |
| 27 | `apps/sage-shell/src/product/app/desktop/page.tsx` | M +1/-1 | 基线已演进（`dbf3e1f3ac` ≠ `a0f248350e`），不合入。 |
| 28 | `apps/sage-shell/src/product/app/desktop/session/session-main-column.tsx` | M +10/-3 | 基线已演进（`66efc038e7` ≠ `fdcda40f4e`），不合入。 |
| 29 | `apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx` | M +2/-0 | 基线已演进（`9237ee01cb` ≠ `e87a204475`），不合入。 |
| 30 | `apps/sage-shell/src/product/app/desktop/settings/store-credits-section.tsx` | A +95/-0 | 旧 Credits 区块；基线设置/计费模块已演进，不合入。 |
| 31 | `apps/sage-shell/src/product/app/desktop/styles-shell.ts` | M +2/-0 | 基线已演进（`597eadf4a0` ≠ `12d980f7ac`），不合入。 |
| 32 | `apps/sage-shell/src/product/app/desktop/ui/copy-catalog-en.ts` | M +233/-0 | 基线已演进（`132c98be85` ≠ `33b9cb5c0f`）且存在旧路由文案风险，不合入。 |
| 33 | `apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts` | M +233/-0 | 基线已演进（`aede4818eb` ≠ `c8e6a2822e`），不合入。 |
| 34 | `apps/sage-shell/src/product/app/desktop/ui/page-secondary-views.tsx` | M +23/-13 | 基线已演进（`ed291b58ba` ≠ `37033be08a`），不合入。 |
| 35 | `apps/sage-shell/test/appservice-composition.spec.ts` | M +3/-0 | 基线已演进（`8b848acf6e` ≠ `8a9fd6d6f0`），不合入。 |
| 36 | `apps/sage-shell/test/product-app/desktop-design-scale.spec.ts` | M +1/-0 | 基线已演进（`d206ee6bb4` ≠ `0c384fffe8`），不合入。 |
| 37 | `apps/sage-shell/test/product-app/desktop-extensions.spec.tsx` | M +3/-3 | 基线已演进（`ae3e75d96d` ≠ `2b7d2945c2`），不合入。 |
| 38 | `apps/sage-shell/test/product-app/desktop-store-activity.spec.tsx` | A +233/-0 | 绑定旧 DTO/旧路由的测试，不合入。 |
| 39 | `apps/sage-shell/test/product-app/desktop-store-run-card.spec.tsx` | A +371/-0 | 绑定旧 DTO/旧路由的测试，不合入。 |
| 40 | `apps/sage-shell/test/product-app/desktop-store-workflows.spec.tsx` | A +207/-0 | 绑定旧 DTO/旧路由的测试，不合入。 |
| 41 | `apps/sage-shell/test/route-authority-matrix.spec.ts` | M +8/-8 | 断言旧分母 `99/100`；基线为 `106/106`，不合入。 |
| 42 | `apps/sage-shell/test/store-routes.spec.ts` | A +297/-0 | 旧 `/.sage/store` 路由测试，不合入。 |
| 43 | `docs/notes/implemented/surface/2026-12-08-store-runs-and-credits-panels.md` | A +44/-0 | 2026-12-08 历史设计草稿；仅归档参考，不合入以免与现行 Notes 重复。 |
| 44 | `docs/notes/implemented/surface/2026-12-08-store-workflow-conversation-cards.md` | A +44/-0 | 2026-12-08 历史设计草稿；仅归档参考，不合入。 |
| 45 | `scripts/gates/sage-architecture-rules.mjs` | M +1/-1 | 向 `main` 模块名单追加 `'store'`；基线采用 `'commerce'` 准入（`2ac09397b8` ≠ `a1d580e98f`），不合入。 |
| 46 | `scripts/gates/sage-route-authority.mjs` | M +25/-3 | 分支 `EXPECTED_ROUTES = 100` 与分类计数；基线 `106`（`2b19053eed` ≠ `7a547bf426`），不合入。 |
| 47 | `scripts/gates/sage-route-authority.test.mjs` | M +5/-5 | 旧 100 路由断言；基线 106，不合入。 |

## Alternatives considered

- **Option B：直接合并 `origin/feat/store-workflows`**：否决。分支落后基线 353 个提交，两点差异达 `2126 files changed, 16051 insertions(+), 401971 deletions(-)`，会回退当前 649 行的 `workflows-pane.tsx` 与现行 `main/commerce/*` 模块，并把路由分母拉回 `99→100`、新增旧 `/.sage/store`，违反 `106/106` 路由冻结与 ADR-0679 的跨仓权威分工。
- **Option C：按文件挑拣 cherry-pick**：否决（本波不执行）。逐文件核查显示 47 个文件全部绑定旧 `/.sage/store` DTO 或旧路由矩阵；其能力已在基线 `cloud-commerce-contracts.ts`、`desktop-store-client.ts`、`cloud-commerce-session-service.ts`、`store-catalog-and-signups.ts` 等重实现。若后续发现具体 UX 缺失，应另立票据基于新契约实现，而非复活旧代码。
- **Option D：删除远端分支或改写历史**：否决。SB-Q3 只授权归档审查，删除远端分支不属于本切片权限且会破坏历史调查线索。

## Consequences

- `origin/feat/store-workflows` 保持原样，未合并任何旧代码；当前基线的 `106/106` 路由权威矩阵、冻结文件（0 字节改动）与 H2 切片文件正交边界完全不受影响。
- 审查结论、命令实测与 47 文件逐项评估已落入本归档；后续若需要旧分支的交互/文案参考，可按本表定位文件并以 `git show origin/feat/store-workflows:<path>` 只读查阅，不得直接合入。
- 关联总决策见 [ADR-0709](../../../adr/ADR-0709.md) D4；本归档不引入任何测试数字或未实测结论。
