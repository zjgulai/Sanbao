# Wave v0.4.2-Prep · Contract Epoch 1.6（51/51）对齐与 7 项桌面精细化体验收口

- 关联 ADR：[ADR-0737](../../../adr/ADR-0737.md)
- 日期：2027-01-01
- 基线：`de7da9d5167ac7077e9215428133d4484ab411aa`（`Sage v0.4.1` 之后主干）

## Problem

在进入 `Sage v0.4.2` 下一轮发版前，桌面端仍需闭合两类确定性缺口：
1. **跨仓契约漂移风险**：上游 `Sage-Native-soul` 已升级至 `Contract Epoch 1.6`（`51` 份锁定契约，新增 4 份 Epoch `1.5` SDP-01 schema 与 3 份 `2.0` `identity-provisioning-v2` 契约），而本仓 `contracts-pin.json` 与对应契约单测仍停留在 Epoch `1.4`（`44` 份）。
2. **7 项桌面端鉴权、交互与 `Wave D9.8` P3 观察尾项**：
   - D-72 `401 desktop-token-revoked` 在触发 `onCloudSessionInvalidated` 变更根代际或清会话后，外层 `cloud-commerce-runner.ts` 后置 `admission()` 会把原始撤销码覆写成 `cloud-generation-stale` / `cloud-session-stale`，导致界面无法准确提示撤销重登。
   - OIDC 本地回环 `/callback` 仍返回英文纯文本，缺少商务中文落地页、错误态提示与 HTML XSS 转义。
   - `local-byok`（本机密钥模式）及 `401` / `identity-refresh-*` 失效态在侧栏账号菜单中缺少直达「登录 Sage 账号」/「重新登录 Sage 账号」入口。
   - 账号未关联时的 `window.focus` / `visibilitychange` 自动重查缺少冷却节流，窗口频繁切回易触发重复请求。
   - [Wave D9.8](2026-12-29-wave-d98-devil-chaos-and-ga-preflight-seal.md) 登记的 4 项 P3 观察尾项尚待收口：① 本机直连微标文案未统一为 `本机模型 · 0 credits`；② `styles-atelier-stage.ts` 7 处会话区间距/最小高度未完全对齐 4px 栅格；③ 高负载下点击「停止生成」受慢 `/.sage/state` 拖累导致按钮滞留；④ `CommandPaletteModal` 的 `[data-cmdk-palette="true"]` 缺少导出常量与覆盖层样式选择器锚定。

## Decision

由 `contracts-epoch16`、`auth-commerce-polish`、`d98-p3-polish` 与 `verifier-gate-ci` 四路正交推进，在严格守住全部热点行数、冻结锚点 `0 B` diff 与 `packaging-sage/product.json` 维持 `0.4.1` 的前提下以单一原子提交落盘：

1. **Contract Epoch `1.6`（`51/51`）锁步对齐**：
   - 更新 `contracts-pin.json` 至 `contract_epoch: "1.6"`、`soul_commit: "028c592d33ce38a5acac14a30cf54d27b2302c96"`、`soul_pin_sha256: "35424efddcb97ceb1bd9668a1c50cd0902b08e2c0da9f3112403bca766dab50d"`，保留既有 44 项并按上游顺序追加 4 份 Epoch `1.5` SDP-01 schema 与 3 份 `2.0` `identity-provisioning-v2` 文件（共 `51` 项）。
   - 同步更新 `apps/sage-shell/test/contracts-pin-integrity.spec.ts` 与 `apps/sage-shell/test/wave-f7-epoch13-sanitization-replay-and-window.spec.ts`；确认 `.github/workflows/gate.yml` 动态读取 `contracts-pin.json` 保持 `0 B` diff。
2. **认证、回调与重查节流 4 项精细化收口**：
   - **D-72 `401 desktop-token-revoked` 原样透传**：`cloud-commerce-runner.ts` 拆分 `callerAndFrameAdmission()` 与 `admission()` 并新增 `isSelfInvalidatedAuthResponse`，在不放宽污染 frame 拒止的前提下，对自失效认证拒止与 `billing-accounts` `auth_error`+`token_expired` 保持原始响应透传；`reason-copy.ts` 与 `cloud-account-section.tsx` 统一映射中文文案「当前登录已在其他设备撤销，请重新登录 Sage 账号」并派发 `sage:cloud-auth-invalidated`。
   - **OIDC `/callback` 商务中文 HTML 落地页**：`oidc-runtime.ts` 导出 `escapeOidcCallbackHtml` 与 `renderOidcCallbackHtml`，以纯内联零外链 HTML5（`#F8FAFC` / `#0F172A` / `#396397`、`text/html; charset=utf-8`、`cache-control: no-store`、`x-content-type-options: nosniff`）呈现成功与错误态，并对错误参数做完整实体转义防 XSS。
   - **`local-byok` 与 `401` 直达登录 CTA**：`use-desktop-account-and-lock.ts` 导出 `isAuthInvalidationCode` 并输出 `authStaleCode`，经 `page.tsx` 透传至 `sidebar-account-entry.tsx`；分别在 `local-byok` 模式提供 `[aria-label="登录 Sage 账号"]`、在 `identity-refresh-*` / `desktop-token-revoked` 失效态提供 `[aria-label="重新登录 Sage 账号"]`，点击均直调 `onAction('login')`。
   - **`1500ms` 焦点/可见性重查节流**：`desktop-shell-overlays.tsx` 与 `cloud-account-section.tsx` 统一导出 `ACCOUNT_FOCUS_RECHECK_THROTTLE_MS = 1_500`，首次获焦立即触发，`< 1500ms` 内连续 `focus`/`visibilitychange` 严格节流，`>= 1500ms` 后恢复触发。
3. **`Wave D9.8` 4 项 P3 观察项闭环**：
   - **P3-①**：`composer-runtime-bar.tsx` 导出 `LOCAL_DIRECT_BILLING_MICRO_BADGE = '本机模型 · 0 credits'`，对 `undefined`、`null`、`0` credits 统一显示。
   - **P3-②**：`styles-atelier-stage.ts` 将 `.thinking-trace-rail`、`.thinking-trace-summary`、`p.thinking-trace-summary.unified-turn-trace-pill`、`.thinking-trace-body`、`.reasoning-block`、`.session-scroll-bottom-row`、`.scroll-to-latest-btn`、`.action-dock-levitating` 与 `@starting-style` 位移对齐至严格 4px 栅格，保持 `styles-session.ts`（`223L`）`0 B` diff。
   - **P3-③**：`read-guard.ts` 导出 `abortActiveStateRead()`，`session-controller.ts` 停止时立即中止在途状态读取并解绑流，`session-transport.ts` 为 `POST /.sage/session/stop` 设置 `priority: 'high'` 并在 `200 stopped` 后派发 `SESSION_STOP_SETTLED_EVENT`，`desktop-composer.tsx` 以 `stopAcked` 即时清除停止按钮而保持 `[data-session-state="paused"]` 严格等待权威 `readState` 投影。
   - **P3-④**：`command-palette-modal.tsx` 导出 `CMDK_PALETTE_ATTR` / `CMDK_PALETTE_SELECTOR`，`styles-overhaul.ts` 对齐 `.sg-dialog[data-cmdk-palette="true"]` 与 `[data-cmdk-palette="true"]` 选择器。
4. **综合回归验证与云端 CI 接力**：
   - 新增 `apps/sage-shell/test/product-app/wave-v042-prep-polish-and-epoch16.spec.tsx` 全量钉死上述 7 项不变量；本地仅跑 ~90s Tier 1 快速门禁与 17 份定向 Vitest，完整回归交由 GitHub Actions `gate` 验收。

## Alternatives considered

- **在 `session-controller.ts` 收到 stop `200` 后直接乐观改写 `session.paused = true`**：否决；破坏权威状态投影单一真源原则，改为仅在 `Composer` 层以 `stopAcked` 即时收敛按钮形态，而状态徽标继续以 `readState` 投影为准。
- **在 `cloud-commerce-runner.ts` 中整体跳过后置 `admission()`**：否决；会削弱污染 frame 拦截，改为拆出 `callerAndFrameAdmission()` 始终强制执行，仅对可验证的自失效认证响应放行原错误码。
- **在 OIDC `/callback` 页面引入外链字体或脚本实现自动关闭**：否决；违反零外链与安全离线原则，纯内联 HTML5 + CSS 已满足视觉与安全要求。

## Consequences

- **契约与包体读数**：
  - `node ../Sage-Native-soul/scripts/dev/verify-pin.mjs --consumer-role desktop`：`verify-pin: PASS — 51/51 files (commit-reproducible 028c592d + disk hashes)`。
  - `apps/sage-shell/lib/main/desktop-bundle.js`：`3,613,748 B`（内容 `3,600,825 B`，`<= 3,635,000 B`）。
  - 串行 Tier 1 极速门禁总耗时：`TIER1_ELAPSED = 20s`（15 项门禁校验 `15/15 PASS`、`120/120` 对象 `0 fail`，其中 `sage-route-authority` `106/106`）。
  - 17 份定向 Vitest：`17 passed (17)`、`288 passed (288)`、`0 fail`（`contracts-pin-integrity` `3/3`、`wave-f7` `20/20`、`oidc-runtime` `8/8`、`cloud-commerce-session-service` `17/17`、`sanbao-02` `8/8`、`wave-f8` `11/11`、`wave-u1` `7/7`、`wave-v042-prep-polish-and-epoch16` `7/7`、`cloud-account-section` `16/16`、`desktop-design-scale` `3/3`、`desktop-copy-voice` `6/6`、`wave-d2` `4/4`、`wave-d95` `14/14`、`wave-d96` `7/7`、`wave-d97` `8/8`、`desktop-session` `51/51`、`desktop-page` `98/98`）。
- **热点与冻结守恒**：`apps/sage-shell/src/main/index.ts = 1432L`、`session-channel.ts = 1054L`、`styles-session.ts = 223L`、`session-view.tsx = 780L` 均为 `0 B` diff；`apps/sage-shell/src/product/app/desktop/` 全部 `.ts`/`.tsx` 文件严格 `< 800L`；`packaging-sage/product.json`（`"version": "0.4.1"`）、`shell.cordis.patch.yml`、`DESIGN.md`、`.github/workflows/gate.yml` 及全部冻结契约/锚点均 `0 B` diff；零 `Google Chrome.app` 引用；同级 `../Sage-Native-soul` 与 `../Sage-2.0` 保持 100% 只读干净。
- **后续发版衔接**：本波不升版、不打 `v0.4.2` 标签；云端 GitHub Actions `gate` 绿灯后即可作为 `v0.4.2` 正式发版基线。
