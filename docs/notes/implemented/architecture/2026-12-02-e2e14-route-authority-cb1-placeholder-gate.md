---
title: E2E-14 六条 violation 路由清零、CB1 完备化与未登记占位文案硬门禁实施记录
doc_type: note
lifecycle: implemented
class: architecture
created: 2026-12-02
updated: 2026-12-02
---

# E2E-14 六条 violation 路由清零、CB1 完备化与未登记占位文案硬门禁实施记录

- 对应决策：[ADR-0607](../../../adr/ADR-0607.md)（承接 [ADR-0590](../../../adr/ADR-0590.md) `E2E-14` 与 [ADR-0175](../../../adr/ADR-0175.md) / [ADR-0266](../../../adr/ADR-0266.md)）
- 对应票据：[全页面待接线与未闭环功能执行票据](../../../plans/2026-12-01-unwired-features-e2e-closure-tickets.md)（`E2E-14`）

## Problem

1. **`route-authority-matrix.json` 遗留 6 条 `violation` 路由与 `CB1` 未收口**：
   - `GET /.sage/login` 与 `POST /.sage/logout` 尚未纳入显式 `auth-lifecycle` 边界准入；`POST /.sage/draft/prepare-confirm`、`POST /.sage/draft/kickoff-plan`、`POST /.sage/playbook` 与 `POST /.sage/edit-drafts/create` 尚缺完整前序准入事实或 `protectedAdmission` 合规登记。
   - `CB1`（`verifySageServiceCaller`）处于 `partial` 态，缺少 `origin-required`、`frame-ready`、`active-session`、`read-policy` 4 项绑定检查。
2. **Electron 43.3.0 / Chromium 150 自定义协议同源头实测发现**：
   - `dsh-app` 以 `corsEnabled: false` 注册特权协议后，实测真实 `BrowserWindow` 主帧发起的同源 `fetch('/.sage/state')`（`GET`）与 `fetch('/.sage/actions')`（`POST`）在到达 `protocol.handle('dsh-app', request)` 时均**不携带 `Origin` 或 `Referer` 请求头**，仅靠 `request.headers` 判 `origin-required` 会将全部主进程直连路由误拒为 HTTP `403`。
3. **残余未纳管 `'即将推出'` 硬编码文案**：
   - UI 与复制目录中仍残留未纳入 [feature-gate.ts](../../../../apps/sage-shell/src/product/feature-gate.ts) 的硬编码 `'即将推出'` 字符串，且产品边界门禁尚未对此实施阻塞检查。

## Decision

1. **主进程独占 `webRequest` Caller Gate + 完备 `CB1`（`verifySageServiceCaller`）**：
   - 在已登记的 `main/shell` 子目录新建无 `electron` 运行时值的鸭子类型门禁模块 [caller-gate.ts](../../../../apps/sage-shell/src/main/shell/caller-gate.ts)（`installSageCallerGate`）：在 `onBeforeRequest` 校验唯一受信任 `BrowserWindow`、`webContents`、`Session`、`mainFrame`、`frame.origin === 'dsh-app://app'`、`!detached && !isDestroyed()`、`parent === null && top === frame` 与 `resourceType === 'xhr'`（不满足直接 `{ cancel: true }`，阻断 `session.fetch` / 子帧 / 异窗 / opaque 帧 / 顶层导航），并铸造单次 TTL Nonce；在 `onBeforeSendHeaders` 剥除任何调用方伪造的 `x-sage-caller-proof` 后注入主进程签发 Nonce；`resolveVerifiedOrigin(request)` 单次消费校验并销毁过期条目。
   - 在 [contracts.ts](../../../../apps/sage-shell/src/appservice/contracts.ts) 扩展 `CallerBinding` 可选字段 `frameGeneration?`、`sessionRef?`、`readPolicyBound?`；在 [appservice-binding.ts](../../../../apps/sage-shell/src/main/appservice-binding.ts) 补齐 `CB1` 全部 6 项检查（`sage-service-url`、`origin-required`、`frame-ready`、`frame-not-contaminated`、`active-session`、`read-policy`），并在 [main/index.ts](../../../../apps/sage-shell/src/main/index.ts)（`1,654 < 1,680` 行）与 [sage-fixture-projection-probe.mjs](../../../../apps/sage-shell/test/support/sage-fixture-projection-probe.mjs) 接线注入 `readVerifiedOrigin`、`readActiveSession` 与 `hasReadPolicy`（[app-service.ts](../../../../apps/sage-shell/src/main/app-service.ts) 同步核验 `CallerBinding` 一致性）。
2. **6 条 `violation` 路由清零与矩阵门禁升级**：
   - 新增纯内核模块 [auth-lifecycle-admission.ts](../../../../apps/sage-shell/src/appservice/auth-lifecycle-admission.ts)（`admitAuthLifecycle`），并在 [composition.ts](../../../../apps/sage-shell/src/appservice/composition.ts) 与 [app-service.ts](../../../../apps/sage-shell/src/main/app-service.ts) 接线 `authLifecyclePorts` 门控 `login`、`logout` 与无活跃事项下的 `playbook` CRUD（有活跃事项时继续走 `admitSessionCorePrecheck`）；为 `prepareEditDraftCreate` 接入 `admitSessionCorePrecheck({ operation: 'edit-drafts.create' })`。
   - 更新 [route-authority-matrix.json](../../../../apps/sage-shell/src/appservice/route-authority-matrix.json) 保持 `99` 路径 / `111` 记录不变，将 `CB1` 设为 `complete`（6 checks / `missing: []`），全部 6 条原 `violation` 路由收口为 `compliant`（全矩阵 `violation = 0`）。
   - 同步更新 [sage-route-authority.mjs](../../../../scripts/gates/sage-route-authority.mjs)、[gate.mjs](../../../../scripts/gate.mjs)、[sage-route-authority.test.mjs](../../../../scripts/gates/sage-route-authority.test.mjs)、[sage-sanbao-state-matrix.test.mjs](../../../../scripts/gates/sage-sanbao-state-matrix.test.mjs)（`a verified Application Service over a violation route fails` 改在内存副本合成 `violation` 样本，避免因线上违例清零而失效）、[route-authority-matrix.spec.ts](../../../../apps/sage-shell/test/route-authority-matrix.spec.ts)、[appservice-binding.spec.ts](../../../../apps/sage-shell/test/appservice-binding.spec.ts)、[app-service-wiring.spec.ts](../../../../apps/sage-shell/test/app-service-wiring.spec.ts) 与新增 [e2e14-route-authority-cb1-gate.spec.ts](../../../../apps/sage-shell/test/e2e14-route-authority-cb1-gate.spec.ts)。
3. **清理残余 `'即将推出'` 硬编码并建立永久阻塞门禁**：
   - 更新 [copy-catalog.ts](../../../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts)（`comingSoon -> featureUnavailable: '当前版本未开放'`；移除未使用的 `usageNotReady`、`enterpriseSoonNote`、`mobileSoonNote`）、[reason-copy.ts](../../../../apps/sage-shell/src/product/app/desktop/ui/reason-copy.ts)（`'当前版本未接入该能力'`）、[settings-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx)、[page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx)、[monitor-and-search-pages.tsx](../../../../apps/sage-shell/src/product/app/desktop/knowledge/monitor-and-search-pages.tsx)、[settings-observed.ts](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-observed.ts) 及对应 UI 单测。
   - 在 [sage-product-boundary.mjs](../../../../scripts/gates/sage-product-boundary.mjs) 新增 `FORBIDDEN_PLACEHOLDER_TOKENS = ['即将推出']` 检查（忽略注释），并在 [sage-product-boundary.test.mjs](../../../../scripts/gates/sage-product-boundary.test.mjs) 增加负向自测用例。

## Alternatives considered

- **在无 `Origin` 头时仅凭 `Referer` 或直接放行 GET 请求**：实测 Chromium 150 对 `dsh-app:`（`corsEnabled: false`）同源 `GET` 与 `POST` 均不附带 `Referer` 或 `Origin`，依赖 `Referer` 会破坏真实窗口协议请求，无条件放行缺失 `Origin` 又会将 `origin-required` 降级为空壳；采用主进程独占 `webRequest` 事件校验 Chromium 不可伪造主帧并签发一次性 Nonce，既兼容实机 `corsEnabled: false` 契约又真正堵死 `session.fetch` 与跨窗口伪造。
- **修改 `registerSchemesAsPrivileged` 将 `dsh-app` 改为 `corsEnabled: true`**：会大面积改变现有特权协议的 Fetch/CSP 边界与历史预检前提（[ADR-0175](../../../adr/ADR-0175.md) / [ADR-0178](../../../adr/ADR-0178.md)），本批不改变协议注册属性。

## Consequences

- `route-authority-matrix.json` 达成 `0 violations`、`CB1.status === 'complete'`，`apps/sage-shell/src/` 源码对 `'即将推出'` 达成零匹配且受提交前门禁持续保护。
- 未改动 `docs/specs/2026-11-26-billing-accounts-desktop-surface-map.json`（保留 `BR-03` 边界）。
- **诚实边界**：
  - 针对 `E2E-14` 本批的单独「6 主题 × 亮暗双密度实机截图巡检与无障碍扫描」**未运行**（既有静态/动态面多主题视觉巡检已于 `Wave 2D` `SUI-10`/`WSX-09` 与 `Wave 2E` `CUX-11` 实测完成）。
  - 含包体预算门禁与闲置渲染巡检的 `pnpm run gate:full` **未运行**（按用户裁决将在本批提交后进入 Option C 包体瘦身专项时收口并实测 `gate:full`）。

## Verification

- `node --test scripts/gates/sage-route-authority.test.mjs scripts/gates/sage-product-boundary.test.mjs`：`80/80` 通过（`72` + `8`）。
- `node --test scripts/gates/sage-sanbao-state-matrix.test.mjs`：`38/38` 通过（`76.98s`）。
- `node scripts/gates/sage-architecture-rules.mjs`、`node scripts/gates/probe-observer-reachability.mjs`（`17/17`）、`node scripts/gates/sage-product-boundary.mjs`、`node scripts/gates/sage-appservice-import-firewall.mjs`：全部通过（`main/index.ts = 1,654` 行 `< 1,680`）。
- `pnpm --dir apps/sage-shell run typecheck` & `pnpm --dir apps/sage-shell run build`：通过（`desktop-bundle.js = 5,611,505` B：`bundle 2,078,081` + `avatars 697,545` + `fonts 2,756,836`）。
- 定向 Vitest（`appservice-binding`、`e2e14-route-authority-cb1-gate`、`route-authority-matrix`、`app-service-wiring`、`playbook-route-admission`）：`5/5` 文件、`46/46` 用例通过。
- 全量 Electron 实窗套件（`pnpm --dir apps/sage-shell run test:electron`）：`11/11` 文件通过（`47 passed | 1 skipped (48)`，`410.23s`）。
- 全量 Node/jsdom Vitest（`cd apps/sage-shell && node scripts/test.mjs run`）：`431/431` 文件通过（`4,364 passed | 1 skipped (4365)`，`50.13s`）。
- `node scripts/gates/adr-agent-records.mjs --write`（`607` 篇 ADR / `486` 决策块 / `121` 豁免）、`node scripts/gates/docs-links.mjs` 与 `pnpm run gate`：提交前全门禁实测通过。
- 单独 6 主题截图/axe 复跑与 `pnpm run gate:full`：**未运行**。
