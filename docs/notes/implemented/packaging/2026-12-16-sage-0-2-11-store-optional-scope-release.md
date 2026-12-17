---
title: Sage 0.2.11 Store 可选权限发布记录
doc_type: note
module: packaging-sage
topic: sage-0-2-11-store-optional-scope-release
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
source: human+ai
---

# Sage 0.2.11 Store 可选权限发布记录

- 决策：[ADR-0680](../../../adr/ADR-0680.md)
- 关联：[ADR-0679](../../../adr/ADR-0679.md)、W1-1 实施票据（本机工作记录，不入仓）
- 发布分支：`release/0.2.11`
- 证据等级：源码与只读运维读数；构建、公证、验收结果待回填

## Problem

`0.2.10` 发布后，W0-4 只读核对确认生产 Store 路由与 0023 迁移已上线，但 Logto 与桌面打包配置均缺 `desktop.store`。用户批准 W1-1 本地实现，并授权后续 scope、staging 与桌面发布。

W1-1 将 `desktop.commerce.read` 保持为登录与 refresh 必需 scope，将 `desktop.store` 作为可选 Store 权限。若直接把新 scope 设为登录必需，会拒绝仅有 Commerce 权限的普通用户。安装包必须重新构建才能申请可选 Store 权限。

生产目录仍全部 `preparing`，beta 白名单为 0，销售开关为 false。本批次只发布权限能力，不开放目录、价格或销售。

## Decision

1. **版本单调递增至 `0.2.11/1`**：同步 `product.json`、`scripts/lib.mjs`、`README.md` 与根归属矩阵默认 DMG 名。
2. **干净冻结源**：release worktree 从 `main` 创建，只快进纳入 ADR-0679 与 W1-1；不包含主工作树其他未提交改动。
3. **可选 Store 权限**：发布包同时申请 `desktop.commerce.read` 与 `desktop.store`；Commerce 必需，Store 可选。
4. **双公证与验收**：按既有发布链完成构建、签名、双公证、更新源、DMG-06、根归属矩阵与证据晋级。
5. **商业状态不变**：不修改目录上架、beta 白名单、价格或销售开关。

## Alternatives considered

- **复用 `0.2.10` 同名产物**：否决。违反单调版本与不可覆写发布契约。
- **只改 Logto，不重打包**：否决。旧安装包不会申请 `desktop.store`。
- **把 Store scope 设为登录必需**：否决。会拒绝普通 Commerce 用户。
- **同批打开目录与销售**：否决。价格仍为占位价，渠道与条款为空，且需单独商业批准。

## Consequences

- `0.2.11` 成为包含 W1-1 可选 Store 权限的候选发布版本。
- staging 与生产的 Store scope 已绑定；staging 已应用 Store 迁移并升级到同代镜像。
- 生产目录与销售状态保持原样。
- 本记录不把候选版本写成已发布；实际提交、公证、验收与产物摘要在构建完成后回填。

## Verification

### 已确认读数（2026-12-16）

- 冻结源提交：`0eafcc38f80e432e4cd76cc9d0c93d5821d51454`（`release/0.2.11`，含 ADR-0679、W1-1、ADR-0680 与打包清单分母修复）。
- 桌面构建：`pnpm --dir apps/sage-shell run build` 退出码 0；`CI=1 bash packaging-sage/produce-inputs.sh --replace` 退出码 0，profile generation `sage-0-2-11-build-1-arm64`，profile 模板 43556 文件、16 个 Mach-O 均 arm64，运行时 2149 文件、2 个 Mach-O 均 arm64。
- 装配：`bash packaging-sage/assemble.sh --app-runtime packaging-sage/staging/input/app-runtime --profile-template packaging-sage/staging/input/profile-template --output packaging-sage/staging/Sage.app --replace` 退出码 0，产出 `Sage 0.2.11 (1) arm64`，45965 文件，bundle identity 与 MCP build capability 校验通过。
- 注入的 OIDC 配置：`SAGE_OIDC_SCOPES=openid profile desktop.commerce.read desktop.store offline_access`，`SAGE_OIDC_RESOURCE=https://api.sagegogo.com`。
- 签名：`bash packaging-sage/sign.sh --app packaging-sage/staging/Sage.app --execute --identity-sha256 9DE5A8E61BF417997A5FD4A62CF3417A4E92492C39B699390156B624545D62E9` 退出码 0，signer 为 `Developer ID Application: Shenzhen Zhongmiao Zhimen Technology Co., Ltd. (KUCMBTLGS8)`（sha256 `9de5a8e61bf417997a5fd4a62cf3417a4e92492c39b699390156b624545d62e9`），签名计划对 45965 文件、33 个 Mach-O 校验通过。
- 公证、DMG、更新源、DMG-06 验收、根归属矩阵与证据晋级：已完成，读数见下。
- 真实 token 联调：未验证（本轮没有可用的已授权用户 token 通道）。
- 生产目录状态：8 项全部 `preparing`，`StoreBetaAccess` 0 行，销售开关 false；本批次未修改。

### 双公证与产物摘要

- `.app` 公证：submission `69c7b466-f4ea-47e5-9faf-12981493606d`，Status `Accepted`，stapledAt `2026-12-15T18:41:31.771Z`，targetSha256 `ffb18e72d185e919a1b75ec6351a367a40bca0ebafccf458f4843da0577c4ce0`（`packaging-sage/staging/Sage.app.notarization-receipt.json`）；`xcrun stapler validate` 与 `codesign --verify --deep --strict` 均通过。
- `.dmg` 公证：submission `8165b55a-69b4-4f1e-b4cc-fba787c6b05e`，Status `Accepted`，stapledAt `2026-12-15T20:59:34.521Z`，targetSha256 `8a7dae06b0f4239ae51d6d260fb5c38f49cba4af2e15a4ddf66b59d0d37135c1`（`packaging-sage/release/Sage-0.2.11-arm64.dmg.notarization-receipt.json`）；`xcrun stapler validate` 通过，manifest 已按 staple 后字节重写。
- 产物：
  - `packaging-sage/release/Sage-0.2.11-arm64.dmg`：656,611,002 字节，sha256 `8a7dae06b0f4239ae51d6d260fb5c38f49cba4af2e15a4ddf66b59d0d37135c1`。
  - `packaging-sage/release/Sage-0.2.11-mac.zip`：471,929,702 字节，sha256 `eb42cb736d4f0b0946fd63d3286f14aeabaaa1a048dbe621c963510be06547c2`。
  - `packaging-sage/release/latest-mac.json`：650 字节，`version=0.2.11`，`url=https://sagegogo.com/releases/Sage-0.2.11-mac.zip`，zip sha256 一致。
- DMG-06 验收：`node packaging-sage/scripts/accept-dmg.mjs --dmg packaging-sage/release/Sage-0.2.11-arm64.dmg --evidence packaging-sage/staging/dmg-06-acceptance-0-2-11-20261216-0501 --expect-source-commit 0eafcc38f80e432e4cd76cc9d0c93d5821d51454` 退出码 0，`kind=sage.packaged-acceptance.v1`、`passed=true`；firstLaunch / restart / knowledge / gatekeeper 四阶段齐备，`cleanup.*` 全部为 `true`（进程组已空、CDP 端口已关、镜像已卸载）。
- 证据晋级：`node packaging-sage/scripts/promote-evidence.mjs --dmg packaging-sage/release/Sage-0.2.11-arm64.dmg --acceptance packaging-sage/staging/dmg-06-acceptance-0-2-11-20261216-0501/acceptance-result.json --replace` 退出码 0，写入内容寻址目录 `docs/notes/implemented/packaging/evidence/8a7dae06…-44f4f311b6787146/` 并更新 `current-release-manifest.json`（source commit `0eafcc38f80e432e4cd76cc9d0c93d5821d51454`、appTreeSha256 `ffb18e72d185e919a1b75ec6351a367a40bca0ebafccf458f4843da0577c4ce0`）。
- 签名 App 根归属矩阵复验：`node scripts/acceptance/root-ownership-matrix.mjs --app packaging-sage/staging/Sage.app --out docs/evidence/2026-12-16-signed-0-2-11-root-ownership-matrix.json --expect-source-commit 0eafcc38f80e432e4cd76cc9d0c93d5821d51454` 退出码 0，`summary={verified:6, partial:16, gap:0}`；未登录业务拒绝全部成立（`signedOutConfirmed=true`、`businessRouteDenied=true`、credentialVaultAbsent、businessConfigPathsAbsent），旧根零写入缺口未出现。
- 本机隔离：只写入 `packaging-sage/staging/` 与 `packaging-sage/release/`；未覆盖 `/Applications/Sage.app`，未读写用户日常数据根 `~/Library/Application Support/Sage`，未改动 Keychain 项；`0.2.10` 及更早产物保留。

### 门禁读数（2026-12-16，`pnpm run gate:full`，隔离 worktree）

66/73 通过。失败项分两类：

- 真实回归并已修复：打包契约自测写死 19 个入口与 15 个 pure，新增第 21 个测试后需同步分母；修复提交 `0eafcc38`，自测 6/6 通过。
- 发布链正常前置：`sage-release-evidence` 要求当前清单指向 `Sage-0.2.11-arm64.dmg`，只有本批 DMG 产出并晋级后才成立。
- 环境前置未满足：隔离 worktree 缺 `vendor/dsh-desktop` 检出文件（`expert-registry-bundles`）、缺 Electron 运行时的 `apps/sage-shell/lib` 构建产物（`sage-shell-quality`）、缺冷启动运行时观察（`zero-telemetry`）、产品窗口未在调试端口出现（`sage-idle-render`）。这些不是本批次代码回归；vendor 已按 pin 固定到 `62c600f8` 与 `b830ec95`，Electron 运行时复用同版本 `43.3.0`。
