---
title: 打包态 remint lineage 重启保留 bundled profile existing 就绪标记
doc_type: note
module: sage-shell
topic: packaged-remint-existing-profile-launch-marker
status: stable
created: 2026-12-15
updated: 2026-12-15
owner: self
source: human+ai
---

# 打包态 remint lineage 重启保留 `bundled profile existing` 就绪标记

- 日期：2026-12-15
- 决策：[ADR-0672](../../../adr/ADR-0672.md)
- 关联：[ADR-0518](../../../adr/ADR-0518.md)、[ADR-0662](../../../adr/ADR-0662.md)、[ADR-0671](../../../adr/ADR-0671.md)

## Problem

0.2.8 `accept-dmg` 四阶段验收在 restart 阶段报 `AssertionError: Host ready appeared before the bundled profile state (0 !== 1)`。重启日志有 `sage shell: profile reconcile unchanged` 与 `sage shell: host ready, dsh 0.2.2-rc.5`，但缺少 `sage shell: bundled profile existing`；首启日志则显示 `bundled profile installed` 后紧跟 `generation reminted for local patch`。原因：Stage 1 默认启用 `commerceOperatorsMcpEnabled` 后在 bundled profile 安装前写入 `cordis.local.patch.yml`，首次配对即 remint；重启时 `inspectGenerationPairing` 返回 `kind: 'remint'`（base generation 仍等于模板 generation），按 ADR-0518 D3 跳过 `installBundledProfileTemplate`，连带丢失 `existing` 日志标记。

## Decision

在 `apps/sage-shell/src/main/runtime/generation-remint.ts` 的 `reconcileGenerationPairingAtBoot` 中，打包分支 `pairing.kind === 'remint'` 且 `!templateMoved` 时：
- 继续跳过 `installBundledProfileTemplate`，保持 remint generation 不被升级回模板；
- 输出 `sage shell: bundled profile existing\n`，保持与普通已安装 profile 相同的 `accept-dmg` 就绪契约。

## Alternatives considered

- 在 remint 分支直接调用 `installBundledProfileTemplate`：会把 remint lineage 升级/切回出场模板，违反 ADR-0518 D3，否决。
- 修改 `packaging-sage/scripts/accept-dmg.mjs` 放宽 `classifyLaunchLog`：会弱化包装验收对 `existing` + `host ready` 顺序的断言，否决。

## Consequences

- 打包态 remint lineage 重启输出 `sage shell: bundled profile existing` 且在 `host ready` 之前；`accept-dmg` restart 阶段可观察到原契约标记。
- 不改写任何 profile 指针、attestation 或业务数据；仅恢复可观测性标记。

## Verification

- `cd apps/sage-shell && ./node_modules/.bin/tsc --noEmit`：退出码 0。
- `node scripts/test.mjs run test/generation-remint.spec.ts test/desktop-entry.spec.ts test/trial-mode.spec.ts test/bundled-profile.spec.ts`：4 个文件、97 项全部通过（含新增 remint 启动标记用例）。
