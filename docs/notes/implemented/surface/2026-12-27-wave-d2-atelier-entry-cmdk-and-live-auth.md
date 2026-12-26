---
title: Wave D2 · Atelier 3.0 Layer 1 入口壳层、物理 Sliding Pill、580px ⌘K 命令面板与 L3-DEFECT-01/02 生产 7/7 闭环
doc_type: note
module: sage-shell
topic: wave-d2-atelier-entry-cmdk-and-live-auth
status: implemented
created: 2026-12-27
updated: 2026-12-27
owner: self
source: human+ai
---

# Wave D2 · Atelier 3.0 Layer 1 入口壳层、物理 Sliding Pill、580px ⌘K 命令面板与 L3-DEFECT-01/02 生产 7/7 闭环

对应决策：[ADR-0722](../../../adr/ADR-0722.md)。前置基线：Wave D1 Atelier 3.0 底座（[ADR-0721](../../../adr/ADR-0721.md)，`285d71ca51917bff0592dc760184da8ce3dddcc1`）与 `main @ 1d6447655f002e444dfa4670a4b6dfc213ad10b5`。设计规范：[DESIGN-3.0-ATELIER.md](../../../design/DESIGN-3.0-ATELIER.md)。

## Problem

Wave D1 建立令牌与原语底座后，仍有两类关键缺口需在 Wave D2 一次性闭环：

1. **Wave L3 生产实测遗留两项认证与冷启缺陷**：
   - `L3-DEFECT-01`：新 OIDC 用户冷启首次登录桌面端时，多个并发云端读请求同时打向 `/api/desktop/billing` 与 `/api/desktop/store/accounts`，未先通过携带 `X-Sage-Oidc-Id-Token` 的 `GET /api/desktop/account` 完成自动建档，触发 `403×4 / 429` 风暴。
   - `L3-DEFECT-02`：纯手机号未关联用户收到服务端 3 键 `403 { state: 'refused', code: 'desktop-account-not-linked', activation_url }` 时，被客户端严格 2 键校验误判为 `cloud-response-invalid`，且进程内存态未联动到 `03` 首页激活横幅。
2. **Layer 1 入口与高频全局壳层尚未完成 Atelier 3.0 工艺落地**：
   - `01/01b/02/03/03b/04/A04b` 仍沿用旧版密度（`03` 首页默认平铺 10 枚场景芯片、输入岛宽 `760px`、`01b` 缺少路径凹槽与状态微点）。
   - `SegmentedControl` 缺少物理滑动滑块（`Sliding Pill`），`⌘K` 仍展示旧版搜索页浮层而非 `580px` Raycast 风格实时命令面板，`82/83` 浮层缺少统一的 `48%` 暖色磨砂遮罩与居中 `S4` Toast 倒计时条。

## Decision

1. **冷启单飞门控、3 键 403 净化与 Canary B 横幅接线（`commerce-auth`）**：
   - 在 `apps/sage-shell/src/domain/billing-account-state.ts` 导出 `sanitizeActivationUrl`（仅放行安全 `/pages/...` 与精确源站 `https://sagegogo.com/...`），并为 `BillingAccountProjection` 增加可选 `activationUrl`。
   - 在 `cloud-commerce-client.ts` 放行 `403` 可选 `activation_url` / `reason` 键、提取净化后 `activationUrl` 并为 `billing` 启用 `X-Sage-Oidc-Id-Token`；在 `desktop-store-client.ts` 为 `GET /api/desktop/store/accounts` 透传 `X-Sage-Oidc-Id-Token`。
   - 在 `cloud-commerce-session-service.ts` 按 `${lease.epoch}:${lease.sessionRef}` 实现单飞冷启门控：并发读先汇聚至唯一一次 `GET /api/desktop/account`，若遇 `desktop-account-not-linked` 则立即熔断后续非 `account` 请求（`0` 额外网络请求），同时经 `billing-account-store.ts` 进程内存态 `ephemeralUnlinkedByOwner`（`0` 磁盘写入）投影 `website_unlinked` 至 `/.sage/state`，并由 `sidebar-account-entry.tsx` 触发单次防重入刷新以在 `03` 首页即时展示 `[data-account-activation-banner="true"]`。
2. **Layer 1 入口原语、物理 `Sliding Pill` 与 `82/83` 居中 Toast（`primitives-shell` + `tokens-styles`）**：
   - 新增 `apps/sage-shell/src/product/app/desktop/ui/segmented-control.tsx`（`109L`，由 `choice-controls.tsx` 重导出），通过 `useLayoutEffect` + `ResizeObserver` 驱动 `.sg-segmented-thumb`（外圆角 `10px` - 内边距 `3px` = 内滑块 `7px`，`0px` 同心误差）。
   - 升级 `login-page.tsx`（`01` 画廊登录）、`startup-security-gate-modal.tsx`（`01b` `StatusDot` + `.startup-gate-path-well`）、`onboarding-page.tsx`（`02`）、`desktop-home-content.tsx`（`03` 默认严格 4 枚快速胶囊 + 折叠 `[data-action="toggle-more-scenarios"]`、`03b` `ds1-solid-disabled`）、`task-templates-modal.tsx`（`04` `Sliding Pill` + `24px` 矿物印章）、`composer-slash-and-preview.tsx` & `composer-advanced-popover.tsx`（`A04b`）及 `floating-toast.tsx`（`82/83` `.sg-toast-timer-bar` 倒计时条）。
   - 在 `theme-tokens.ts` 为全部 10 表面新增 `'scrim'`（浅色 `0.48` / 深色 `0.62`）与 `'scrim-drawer'`（浅色 `0.24` / 深色 `0.36`），在 `styles-overhaul.ts`、`styles-shell.ts`、`styles-lifecycle.ts`、`styles-ui.ts`、`ui/styles-v2-ds1.ts` 与 `ui/styles-v2-shell.ts` 完成全部样式并去重过期 2.7 规则，使 `compileMinifiedDesktopCss()` 控制在 **`420,353 B`**（`<= 434,500 B`）。
3. **`580px` Raycast 风格 `⌘K` 命令面板（`cmdk-palette`）**：
   - 新增 `apps/sage-shell/src/product/app/desktop/ui/command-palette-modal.tsx`（`240L`，含 `.cmdk-foot`「打开完整搜索页」按钮），支持 5 分类 `Sliding Pill`（`Tab` 循环切换）、`0ms` 实时过滤（53 席专家 `24px` 矿物印章、4 大确定性跨境核算器、最近任务 + 防抖远端搜索、12 项设置与拼音页面直达）、`ArrowDown/Up/Home/End` 键盘选择与 `Esc` 关闭精确还原 `openerRef` / `searchTrigger` 焦点。
   - 在 `desktop-shell-overlays.tsx`（`336L`）与 `page.tsx`（`742L < 755L`）接入 `CommandPaletteModal` 与 `[data-activation-url]`，同时完整保留 `knowledge/monitor-and-search-pages.tsx` 的 `SearchPage` 路由。
4. **工艺验收扩面与单测收口（`acceptance-tests` + `verifier`）**：
   - 扩展 `scripts/acceptance/verify-atelier3-craft.mjs` 覆盖包体/热点行数门禁与全部 Wave D2 无头 Ego Lite 断言。
   - 新增 `apps/sage-shell/test/wave-d2-l3-defect-01-02.spec.ts`（4 用例）与 `apps/sage-shell/test/product-app/wave-d2-atelier-layer1-and-cmdk.spec.tsx`（4 用例），同步 8 份既有单测并确保零削弱任何既有安全、契约或工艺断言。

## Alternatives considered

- 在 `page.tsx` 之外新开路由或在 `src/main/index.ts` 添加新 IPC 通道来传递未关联横幅（否决：违反 `106/106` 静态路由锁定与 `src/main/index.ts === 1431L` 零新增红线；复用 `billingAccountStore` 内存投影经既有 `/.sage/state` 零侵入闭环）。
- 仅在 jsdom 模拟验证 `L3-DEFECT-01/02` 而跳过线上生产复考（否决：线上真实联调暴露了 `sidebar-account-entry.tsx` 与 `sage-readout.ts` 之间真实存在的 Canary B 横幅接线缺口，当场修复并复验至 `7/7 LIVE PASS`）。

## Consequences

### 包体、热点行数与工艺指标

| 指标 | Wave D1 终值 | Wave D2 实测 | 门槛 |
| --- | --- | --- | --- |
| `apps/sage-shell/lib/main/desktop-bundle.js` | `3,349,274 B` | **`3,351,493 B`**（相对 `main` `-10,924 B`） | `<= 3,358,000 B`（硬帽 `3,365,000 B`） |
| `compileMinifiedDesktopCss()` | `431,771 B` | **`420,353 B`**（`-11,418 B`） | `<= 434,500 B` |
| `src/main/index.ts` / `session/styles-session.ts` | `1431` / `223` 行 | **`1431`** / **`223`** 行（`0` 新增） | `<= 1431` / `<= 223` |
| `composer/desktop-composer.tsx` / `page.tsx` | `548` / — 行 | `548` / `742` 行 | `0` 新增 / `< 755` |
| `styles.ts` / `styles-overhaul.ts` / `styles-craft.ts` / `styles-static-surface.ts` | `427` / `452` / `155` / `221` | `427` / `479` / `155` / `221` 行 | `<= 520` / `< 800` / `< 220` / `< 260` |
| 冻结文件 diff 相对 `main` | `0 B` | **`0 B`** | `0 B` |

### 线上生产复考成绩单（`https://sagegogo.com` + `https://auth.sagegogo.com/oidc`）

| 项目 | 实测结果 |
| --- | --- |
| Canary A（邮箱 + 无 `+` 手机直登） | **PASS**：`GET /api/desktop/account 200 (85 B)` -> `store/accounts 200 (188 B)` -> `billing 200 (642 B)`；`0` 403、`0` 429；PG16 自动创建 `User/ExternalIdentity/AccountProfile/BillingAccount` 各 `1` 行；`hasActiveBillingAccountId=true`、`bannerRendered=false` |
| Canary B（纯手机无邮箱直登） | **PASS**：严格 `1` 次鉴权请求 `GET /api/desktop/account 403 (115 B)`；`0` `billing`/`store/accounts`/`429`/`cloud-response-invalid`；`03` 首页渲染 `[data-account-activation-banner="true"]` 与按钮「打开官网完成首次账号激活 ↗」 |
| 原子清理与容器守恒 | PG16 `remainingCanaryRows === 0`，Logto `remainingCanaryRows === 0`，生产 5 个容器 `prodContainersRestarted === 0`，本机零残留 Electron 进程 |

## Verification

- `pnpm --dir apps/sage-shell typecheck`：exit `0`。
- `pnpm --dir apps/sage-shell build`：exit `0`，`desktop-bundle.js = 3,351,493 B`。
- Wave D2 目标单测：11 套更新/新增单测 **`11/11` 文件、`173/173` 用例 PASS**（含 `wave-d2-atelier-layer1-and-cmdk.spec.tsx` `4/4`、`desktop-orphan-classes.spec.ts` `2/2`），Canary B 横幅修复后复跑 `wave-d2-l3-defect-01-02.spec.ts` + `wave-l3-defect03.spec.tsx` + `desktop-orphan-classes.spec.ts` **`3/3` 文件、`14/14` 用例 PASS**。
- `node scripts/acceptance/verify-atelier3-craft.mjs`（无头 Ego Lite）：exit **`0`** — `03` 顶栏占比 `4.67% <= 15%`、默认 `4` 胶囊 + 折叠展开 `PASS`、`⌘K` `openedViaMetaK=true` / `580px` / `r16px` / 实色 `S4` / `24px` 矿物印章 / `Sliding Pill` 同心误差 `0px` / 实时过滤 / `ArrowDown 0->1` / `Esc` 焦点回归 `PASS`、`82/83` 居中 `S4` Toast（`centerErrPx=0`、`scrimAlpha=0.48`）、`53/53` 矿物印章、`12/12` 设置次栏 + `15 @ 36x22` 开关、`800×900` 零溢出零红绿灯遮挡、**`10/10` 表面 PASS**。
- `agent-desktop 1.4.1` 真实 Electron 三屏验收（隔离 `$SAGE_ROOT`、PID 锁定窗口、`orphanClean=true`）：`01` 画廊登录 `1/1 PASS`，`03` 宣纸首页 + `⌘K` 命令面板 + `1440/1024/800` 烟测矩阵 `11/11 PASS`，零水平溢出、零红绿灯遮挡。
- 生产环境双金丝雀复考：**`7/7 LIVE PASS`**（`overallVerdict: "PASS"`，PG16/Logto 残留 `0`，生产容器重启 `0`）。
- `node scripts/gates/adr-agent-records.mjs --write`、`node scripts/gates/docs-links.mjs` 与 `node scripts/gates/loop-command-paths.mjs` 全部 exit `0`。
