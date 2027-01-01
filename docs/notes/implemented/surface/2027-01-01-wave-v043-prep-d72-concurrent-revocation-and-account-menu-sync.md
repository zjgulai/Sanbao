# Wave v0.4.3-Prep · D-72 并发撤销收敛与侧栏账号菜单同步

- 关联 ADR：[ADR-0739](../../../adr/ADR-0739.md)
- 日期：2027-01-01
- 基线：`f7428a1e2df135e6259287d21e53c0d1e041be41`（`Sage v0.4.2`，CI Run `53122136266` 已 `completed / success`）

## Problem

在 `Sage v0.4.2`（[ADR-0738](../../implemented/packaging/2027-01-01-sage-0-4-2-epoch16-notarized-ga-release.md)）双公证发布后，进入 `v0.4.3` 预备窗口前仍存在两项确定性认证状态收敛缺陷：

1. **Root Cause A（并发 `401 desktop-token-revoked` 代际穿透与内层降级）**：
   - 设置页或并发读取同时发出 `/api/desktop/account`、`/api/desktop/store/accounts`、`/api/desktop/billing`（及 `/api/desktop/store/workflows`）时，一旦 `/api/desktop/store/accounts` 先返回 `401 desktop-token-revoked` 并触发 `onCloudSessionInvalidated`（`cancelPending()` + 变更 `rootEligibility` / 清空 `vault`），其余在途兄弟请求在中止（`AbortError`）或晚到返回时会被 `cloud-commerce-session-service.ts` 或外层 `cloud-commerce-runner.ts` 后置 `admission()` 降级覆写为 `cloud-generation-stale`、`cloud-session-stale`、`cloud-unreachable` 或 `token_expired`。
   - `billing-account-state.ts` 与 `billing-account-store.ts` 的 `syncErrorKind` 枚举缺少 `'desktop-token-revoked'`，解析与投影时回退至 `'token_expired'`（界面误显「云端登录已过期」）。
   - `readStoreWorkflows` 在 `isDesktopSessionAuthRefusal` 前误回退缓存目录，`readAccountBoundCommerce` 在 `store.accounts()` 返回 `401` 后仍继续请求 `client.billing()`，造成多余 `401` 调用。
2. **Root Cause B（`#sage-account-menu` 展开未刷新、跨页失效未同步与壳层闪烁）**：
   - 首页展开 `#sage-account-menu` 时，在已有静态计费摘要（`hasStaticBilling=true`）的情况下未按节流刷新 `loadMenuBilling()`，用户被踢下线后菜单仍展示旧登录态且无法即时给出 `[重新登录 Sage 账号]`。
   - `sidebar-account-entry.tsx` 的 `useEffect([cloudBilling, monitor?.cloudBilling])` 会被磁盘缓存的无条件 prop 同步清空 `cloudAuthRevokedCode`；`cloud-account-section.tsx`、`settings-profile-pane.tsx` 与 `usage-billing-page.tsx` 未统一向全局派发 `sage:cloud-auth-invalidated`。
   - `use-desktop-account-and-lock.ts` 的 `refreshAccount({ preserveStale: true })` 直接覆写 `accountRead`，当主进程因 `401` 清空 `vault` 返回 `signed-out` 时，外层会卸载当前设置页/菜单并跳回 `<LoginPage>`。

## Decision

由 `auth-commerce`、`account-menu` 与 `verifier-ci` 三路文件正交推进，在严守 `packaging-sage/product.json` 维持 `"0.4.2"`、零 `v0.4.3` 标签、4 处热点与全部冻结锚点 `0 B` diff、以及 `desktop/` 全文件 `< 800L` 的前提下以单一原子提交落盘：

1. **Root Cause A 修复（`auth-commerce`，5 文件）**：
   - `apps/sage-shell/src/domain/billing-account-state.ts`（`L66`、`L386`）与 `apps/sage-shell/src/main/commerce/billing-account-store.ts`（`L63`、`L179`）：为 `BillingAccountProjection['syncErrorKind']`、`parseBillingAccountProjection`、`readProjection` 与 `buildProjectionFromDoc` 新增 `'desktop-token-revoked'`。
   - `apps/sage-shell/src/main/commerce/cloud-commerce-session-service.ts`（`L61-L200`、`L307-L344`、`L478-L492`、`L502`、`L537-L595`、`L643-L683`、`L744-L794`、`L800`、`L845-L899`、`L929-L956`、`L1108`、`L1129-L1130`）：
     - 新增按 `RootEligibility` 与 `TokenVault` 隔离的有界（最多 8 条）`WeakMap` 撤销账本，导出 `recordRevokedCloudGeneration`、`lookupRevokedCloudReason`、`clearRevokedCloudReasonIfNewSession` 与 `stickyPostRevocation` 标志，并在实例化本地同步维护 `revokedGenerationReasons` / `revokedLeaseKeys`；仅当新非撤销租约出现时清零，保证 `abortPending()` 与 `clearSessionMemory()` 不丢失撤销态，且常规 `vault.signOut()` 仍保留公开目录回退。
     - 新增 `revokedResponseForRead`：`billing-accounts`（存在 `billingStore` 时）返回 `{ state: 'read', code: 'desktop-token-revoked', data: billingStore.readProjection({ includeEmpty: true, syncState: 'auth_error', syncErrorKind: 'desktop-token-revoked' }) }`，其余资源返回 `cloudRefusal('desktop-token-revoked')`。
     - 新增 `catchFreshnessRefusal`（`L335-L344`）供 `read()`/`action()` `catch` 出口（`L793-L794`、`L955-L956`）复用，保留 `sage-route-authority` 锁定的 4 处规范 `deps.rootEligibility.admit(root.generation)` 与 `if (!sameLease(lease)` 检查（`L590/595`、`L754/759`、`L896/899`、`L935/938`），确保兄弟并发请求一律收敛至 `desktop-token-revoked` 而非 `cloud-generation-stale` / `cloud-session-stale` / `cloud-unreachable` / `token_expired`。
     - 闭合两处内层 `401` 泄漏：`readStoreWorkflows` 在 `isDesktopSessionAuthRefusal(outcome.code)` 时直接返回 `outcome`；`readAccountBoundCommerce` 在 `store.accounts()` 返回认证拒止时直接返回 `accountsRes`，绝不发起二次 `401` `client.billing()`。
   - `apps/sage-shell/src/main/commerce/cloud-commerce-runner.ts`（`L2-L5`、`L20`、`L27`、`L40-L53`，锚点 `L62`、`L69`）：单向引入上述 3 个 `WeakMap` 辅助函数（零循环依赖），在 `isSelfInvalidatedAuthResponse` 中接受 `syncErrorKind === 'desktop-token-revoked'`，保留 `callerAndFrameAdmission()` 优先检查与两处 `return admission() ?? response` 锚点，在撤销态优先返回 `desktop-token-revoked`，非撤销态正常切根继续返回 `cloud-generation-stale`。
   - `apps/sage-shell/test/wave-f8-cleanmac-spawn-and-soul-rg07-replay.spec.ts`（`L292`）：同步断言 `revokedBody.data.syncErrorKind === 'desktop-token-revoked'`。
2. **Root Cause B 修复（`account-menu`，6 文件，全部 `< 800L`）**：
   - `apps/sage-shell/src/product/app/desktop/settings/cloud-account-section.tsx`（`172L`，`L5`、`L7`、`L14-L16`、`L19-L26`、`L89-L91`）：作为零反向依赖叶模块集中定义 `CLOUD_AUTH_INVALIDATED_EVENT`、`isAuthInvalidationCode`、`dispatchCloudAuthInvalidated`、`resolveProjectionAuthInvalidationCode`（消除与 `use-desktop-account-and-lock.ts -> login-page.tsx -> composer/ -> settings/settings-view.tsx` 的值导入环），并对任意 `isAuthInvalidationCode(read.code)` 统一派发。
   - `apps/sage-shell/src/product/app/desktop/ui/use-desktop-account-and-lock.ts`（`277L`，`L11-L16`、`L80-L85`、`L125-L146`、`L170-L171`、`L235`）：从 `../settings/cloud-account-section.js` 导入并重导出上述 4 项契约；`refreshAccount` 在 `opts?.preserveStale === true` 时保留 `auth: 'signed-in'` 并仅合并 `runtime`/`theme`/`density`/`identityFailure`/`trialActive`；`actOnAccount` 仅在 `'logout' | 'local-byok'` 立即清理 `eventStaleCode`。
   - `apps/sage-shell/src/product/app/desktop/ui/sidebar-account-entry.tsx`（`704L`，`L38`、`L104-L109`、`L111-L145`、`L175-L179`、`L190-L226`、`L346-L352`、`L354-L367`、`L591-L596`）：导出 `ACCOUNT_MENU_REFRESH_THROTTLE_MS = 1_500`；移除被动 prop 同步对 `cloudAuthRevokedCode` 的无条件清空；直听 `CLOUD_AUTH_INVALIDATED_EVENT`；在展开 `#sage-account-menu` 时施加 4 道守卫（`open && signed-in && !isLocalByok && !busy`、`isAuthInvalidatedRef` 阻断 `401` 重试风暴、在途互斥防重叠、`1500ms` 节流）；点击 `[重新登录 Sage 账号]` 时重置节流并允许重登后重新探测。
   - `apps/sage-shell/src/product/app/desktop/settings/settings-profile-pane.tsx`（`606L`，`L24-L29`、`L138`、`L147-L150`、`L160-L188`、`L497-L501`）：从 `./cloud-account-section.js` 引入辅助函数，统一检测 `acctInvalidCode` / `billInvalidCode`（优先 `'desktop-token-revoked'`），派发事件、清空 `liveBilling` 并以 `role="status" data-reason="desktop-token-revoked"` 呈现统一撤销提示。
   - `apps/sage-shell/src/product/app/desktop/settings/billing-account-modals.tsx`（`679L`，`L377-L388`）：为 `syncErrorKind === 'desktop-token-revoked'` 显示 `'当前登录已在其他设备撤销，请重新登录 Sage 账号'`，将 `'云端登录已过期'` 严格留给 `token_expired`。
   - `apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx`（`759L`，`L26`、`L296-L297`、`L329-L341`）：从 `./cloud-account-section.js` 引入辅助函数，引入 `billingAccountsRef` 保持 `loadCloudLedger` 稳定，统一检测/派发失效码并在 `accountsOutcome.kind === 'refused'` 且为 `desktop-token-revoked` 时合成 `auth_error` / `desktop-token-revoked` 投影。
3. **回归锁与验证（`verifier-ci`，5 文件）**：
   - 新增 `apps/sage-shell/test/product-app/wave-v043-d72-concurrent-revocation.spec.tsx`（`6/6` 用例），覆盖：(1a) 3 并发请求 `AbortError` 中止收敛；(1b) 4 并发请求（含 `store-workflows`）延迟晚到与 `rootEligibility.invalidate()` 收敛；(1c) 设置页 `ProfilePane` 对接真实并发 runner 栈渲染统一撤销文案；(2a) `#sage-account-menu` 展开 `1500ms` 节流、防重叠、踢下线显示 `[重新登录 Sage 账号]` 与 3 次反复开合零 `401` 重试风暴；(2b) 设置页 `desktop-token-revoked` 与 `identity-refresh-unavailable` 跨页实时同步并保持 `signed-in` 外壳不跳回登录页；(3) 重新登录清空撤销账本并维持常规切根 `cloud-generation-stale` 拦截。
   - 本波仅运行 Tier 1 快速校验与 13 份定向 Vitest（不跑本地 `gate:strict` / `gate:full`），随后以单一原子提交先后推送 `main`（确认新 `macos-15` CI 启动无早败）并快进同步 `fix/stage2-audit-20261223`。

## Alternatives considered

- **使用进程级全局 Set/Map 记录撤销代际**：否决；会造成跨测试/多实例状态泄漏，改为以 `RootEligibility` 与 `TokenVault` 为键的有界（max 8）`WeakMap` 账本，同时保持 `apps/sage-shell/src/main/index.ts` `0 B` diff。
- **在 `refreshAccount({ preserveStale: true })` 中跳过 `readBootstrap()` 调用**：否决；仍需实时同步 `runtime`/`theme`/`density`/`identityFailure`/`trialActive` 等最新状态，改为仅保留 `auth: 'signed-in'` 防止壳层被误拆解。
- **在展开 `#sage-account-menu` 时忽略失效态持续重查**：否决；会产生 `401` 重试风暴，改为通过 `isAuthInvalidatedRef` 锁定零额外 `401` 请求，直至用户触发重登。

## Consequences

- **契约、构建与单测实测读数**：
  - `node ../Sage-Native-soul/scripts/dev/verify-pin.mjs --consumer-role desktop`：`PASS — 51/51 files (commit-reproducible 028c592d + disk hashes)`。
  - `pnpm --dir apps/sage-shell typecheck && pnpm --dir apps/sage-shell build`：exit `0`；`apps/sage-shell/lib/main/desktop-bundle.js = 3,616,416 B`（内容 `3,603,493 B`，`<= 3,635,000 B`）。
  - 13 份定向 Vitest：`13 passed (13)`、`156 passed (156)`、`0 fail`（`Duration 6.67s`），其中新增 `wave-v043-d72-concurrent-revocation.spec.tsx` `6/6`、`wave-f8-cleanmac-spawn-and-soul-rg07-replay.spec.ts` `11/11`、`wave-v042-prep-polish-and-epoch16.spec.tsx` `7/7`。
  - 15 项官方 Tier 1 门禁（`requireNoSkip: true`）：`15/15 PASS`、`120/120` 对象已核验、`0 skip`、`0 fail`（其中 `sage-route-authority 106/106`）；`node --test scripts/gates/sage-architecture-rules.test.mjs scripts/gates/adr-agent-records.test.mjs`：`55/55 PASS`（`0 fail`、`566.8ms`）；整套串行 Tier 1（`verify-pin` + `typecheck` + `build` + 13 份 Vitest + 15 项门禁 + 2 份 `node --test`）实测 `TIER1_ELAPSED = 28s`。
- **热点与冻结守恒**：
  - `apps/sage-shell/src/main/index.ts`（`1432L`）、`session-channel.ts`（`1054L`）、`styles-session.ts`（`223L`）、`session-view.tsx`（`780L`）及 5 项冻结锚点（`packaging-sage/product.json = "0.4.2"`、`contracts-pin.json`、`apps/sage-shell/config/shell.cordis.patch.yml`、`apps/sage-shell/DESIGN.md`、`.github/workflows/gate.yml`）均严格 `0 B` diff。
  - `apps/sage-shell/src/product/app/desktop/` 全部 `.ts`/`.tsx` 文件严格 `< 800L`（最大 `session-view.tsx = 780L`，本次修改最大的 `usage-billing-page.tsx = 759L`）。
  - 零 `Google Chrome.app` 新增引用，同级 `../Sage-Native-soul` 与 `../Sage-2.0` 保持 `0 B` 改动。
- **发布边界**：本波不升版（维持 `0.4.2`）、不签发 `v0.4.3` 标签、不执行 DMG/公证；前序 `v0.4.2` CI Run `53122136266`（`f7428a1e2df135e6259287d21e53c0d1e041be41`）已实测 `completed / success`。
