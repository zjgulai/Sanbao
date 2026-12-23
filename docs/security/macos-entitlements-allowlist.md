# macOS Entitlements 最小权限白名单（`packaging-sage/entitlements.plist`）

本文件是 `packaging-sage/entitlements.plist` 的唯一权限白名单说明，登记每一项 Hardened Runtime entitlement 的最小权限理由。该 plist 仅在 `developer-id` 签名模式下由 `packaging-sage/sign.sh` 传入 `codesign --entitlements`；`local-self-signed` 模式不应用任何 entitlements（见 [ADR-0538](../adr/ADR-0538.md)）。

- 权限真值源：[packaging-sage/entitlements.plist](../../packaging-sage/entitlements.plist)
- 产品签名配置：[packaging-sage/product.json](../../packaging-sage/product.json)（`signing.hardenedRuntime: true`、`signing.appSandbox: false`）
- 相关决策：[ADR-0538](../adr/ADR-0538.md)（Developer ID 签名与三件套）、[ADR-0709](../adr/ADR-0709.md)（Wave H2-Desktop 审计收口）
- 一致性锁定门禁：[scripts/gate-scope.test.mjs](../../scripts/gate-scope.test.mjs)

## 允许清单（Allowlist）

下表与 `packaging-sage/entitlements.plist` 的真实键值逐项 1:1 对应；未列入本表的 entitlement 一律视为越权，不得加入 plist。

| Entitlement key | Value | 最小权限理由 |
| --- | --- | --- |
| `com.apple.security.cs.allow-jit` | `true` | Electron / V8 的 JavaScript 引擎需要 JIT 编译执行；Hardened Runtime 下不显式放行该权限会导致主进程与渲染进程无法正常运行。 |
| `com.apple.security.cs.allow-unsigned-executable-memory` | `true` | V8 的 JIT / WebAssembly 运行时需要可写并可执行的匿名内存页；该权限与 `allow-jit` 配套，属于 Electron Hardened Runtime 必需项。 |
| `com.apple.security.cs.disable-library-validation` | `true` | Sage 随包携带原生 `.node` / `.dylib` 与 Electron framework/helper，其签名 Team ID 与主可执行文件不完全一致；禁用库校验以允许加载随包签名的原生模块。 |

## 明确禁止项（Denylist）

- `com.apple.security.get-task-allow`：禁止出现于 `packaging-sage/entitlements.plist`（发布包不得允许调试器附加）。
- `com.apple.security.app-sandbox`：`packaging-sage/product.json` 约定 `appSandbox: false`，禁止写入本 plist。
- `com.apple.security.cs.allow-dyld-environment-variables`：禁止放行动态链接器环境变量注入。
- 其他任何未在上表登记的 `com.apple.security.*` 键：默认拒绝；如需新增，必须先在本文件逐项登记最小权限理由，并同步更新 `scripts/gate-scope.test.mjs` 的锁定测试。
