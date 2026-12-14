---
title: SageOS 2.7 四源合一演进的 Wave 0 基础合同与真表绑定
doc_type: note
module: architecture
topic: sageos-27-unified-evolution-wave0-foundation
status: draft
created: 2026-12-12
updated: 2026-12-12
owner: self
source: human+ai
---

# SageOS 2.7 四源合一演进的 Wave 0 基础合同与真表绑定

- 决策：[ADR-0652](../../../adr/ADR-0652.md)
- 承接前序：[ADR-0164](../../../adr/ADR-0164.md)（身份与 `safeStorage`）、[ADR-0442](../../../adr/ADR-0442.md) 与 [ADR-0589](../../../adr/ADR-0589.md)（Zones 0–6）、[ADR-0493](../../../adr/ADR-0493.md)（53 专家本机授权）、[ADR-0543](../../../adr/ADR-0543.md) 与 [ADR-0645](../../../adr/ADR-0645.md)（`root-owner.json` 根封印）、[ADR-0646](../../../adr/ADR-0646.md)（`0.2.6` 升版与 `arm64-only`）、[ADR-0651](../../../adr/ADR-0651.md)（分支承接与三重锚点）

## Problem

四份输入（`SageOS-Evo-Task` 96 条需求与 30 张票据、Stitch `SageOS 2.7` 画布、《Sage 单期全量开发规划 v1.1》、《LobsterAI》安全反面教训）在 9 处互相矛盾。`T-W0-01` 需要在不改动任何业务代码的前提下，先把基线读数、真表绑定与底座锁死核验做成可复查的事实。

2026-12-12 只读核查实测到三类与既有假设不符的事实：

1. **票据假设的分支合并场景不存在**。`main` 与 `origin/main` 同步、工作树干净、无 `upstream` 远端、无 `feat/store-workflows` 分支。票据写的「处理 `src/main/index.ts` 单处重叠」没有对应物。
2. **票据假设的临时资产不存在**。`/private/tmp/dsgn/wk/` 不存在；`/private/tmp/dsgn/` 下只有 `r30/shots/`（9 张 PNG）。`AD-Agent` 的 `feat/domain-config` 与合成报表 `b6715e3` 均无本地副本。
3. **规格写的多个落点路径与仓内现实不符**。`src/shared/`、`src/main/security/`、`src/main/migration/` 均不存在；`copy-catalog.ts` 与 `reason-copy.ts` 实际在 `product/app/desktop/ui/`；`input-selections.ts` 实际在 `src/main/session/`，且规格给的行号 `131,160` 落点是 skills snapshot 与 knowledge select，不是「缺模型 Key 报错」。

同时，规格要求的四个主进程安全模块里有三个在仓内已有等价实现：`main/market/safe-fetch.ts` 已完整实现 SSRF 防护，`main/shell/root-startup-gate.ts` 已实现 `01b` 三分支，`main/shell/root-migration.ts` 已实现带 `0600` 备份回执的根迁移。`EVO-T01` 位置规格写 `appservice/contracts`，而 `03-to-ticket.md` 写 `appservice/contracts、ports、Main read model及客户端解析`。

## Decision

1. **基线读数先落盘再动代码**。`T-W0-01` 的产物是 `sage_evo_v5/baselines/wave0-test-baseline.txt`（非 `/tmp`），内容为 `pnpm typecheck`、`pnpm test`、`pnpm run gate` 三条命令的真实退出码与摘要。实测读数见 `## Consequences`。
2. **`EVO-T` 真表以 `SageOS-Evo-Task` 远端 `db9b791` 为准**，按 `03-to-ticket.md` 的依赖总表与 `traceability.json` 的 `tickets[].requirements` 逐条绑定。本地绑定结果落在 `sage_evo_v5/baselines/evo-t-mapping.md`。
3. **底座锁死按读数核验，不按声明核验**。`vendor/dsh-desktop` 与 `deepseek-harness` 的实际 checkout SHA 必须等于 `vendor/dsh-desktop.pin` 的 `lute-sha` 与 `harness-submodule`。嵌套仓 `vendor/dsh-desktop/` 被主仓 `.gitignore:52` 忽略，主仓 `git status` 干净**不构成**底座未改的证明。
4. **嵌套仓既有脏状态不在本轮处理**。` M deepseek-harness`（index 记录 `fb2c4b9e…`、实际 checkout `b830ec95…`）与 `?? vendor/dsh-runtime/0.1.2-rc.1/` 为既有状态，与 pin 一致，本轮不动，择时清理。
5. **既有实现优先复用**。`T-W0-03` 的 `ssrf-guard.ts` 从 `main/market/safe-fetch.ts` 抽取或复用，不另写平行实现；`atomic-migrator.ts` 与 `01b` 三选一核验 `main/shell/` 既有实现后补缺口；`path-jail.ts` 的 `assertSafePath` 在仓内**无**统一等价物（`realpathSync` 散落 18 个文件），属真实缺口。
6. **规格路径以仓内现实为准**。`EVO-T01` 落 `src/shared/evo-contracts.ts` 与 `src/shared/registry.ts`（新建 `src/shared/` 目录）；`T-W0-03` 落 `src/main/security/` 与 `src/main/migration/`；`copy-catalog.ts`、`reason-copy.ts` 按 `product/app/desktop/ui/` 实际位置改；`input-selections.ts` 的 WP13.2 改动先定位真实「缺 Key」分支，不按规格行号硬改。
7. **本地分支推进，不外发**。从干净 `main`（`02f617b6a`）切本地分支 `feat/wave0-foundation`；不推远端、不建 `develop`、不合并 `main`。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| 按规格路径与行号直接改 | 否决。`src/shared/` 不存在，`input-selections.ts:131,160` 不是目标逻辑。照写会产生编译失败或改错分支。 |
| 为 `ssrf-guard.ts` 另写一份内网段判断 | 否决。`main/market/safe-fetch.ts` 已覆盖 loopback、RFC1918、link-local、`169.254.169.254`、未指定地址、IPv4-mapped IPv6 私网与逐跳重定向复检。第二份实现必然分叉，与「一份事实只有一个家」冲突。 |
| 凭 `git status` 干净判定底座未改 | 否决。`vendor/dsh-desktop/` 被主仓忽略，主仓读数看不到它。必须直接读嵌套仓的 checkout SHA。 |
| 在 `/tmp` 重跑测试当基线 | 否决。票据 `T-W0-01` 明确要求非 `/tmp` 持久路径。 |
| 清理 `vendor/dsh-desktop` 的既有脏状态 | 否决。用户 2026-12-12 裁决「暂时不动，择时清理」。 |
| 臆造 `EVO-T02`–`EVO-T30` 编号 | 否决。`01-Sage-Master-Plan-and-Audit-v5-Final.md` 自述 v4 曾把 `EXT-T16`–`T20` 误标为 `EVO-T16`–`T20`。改为只读克隆 `db9b791` 后逐条绑定。 |

## Consequences

- **基线读数（2026-12-12 实测，分支 `feat/wave0-foundation`，commit `02f617b6a098481a02cef4e0a5d08440cd1cb029`，Node `v22.22.0`，pnpm `11.8.0`）**：`pnpm typecheck` 退出码 `0`；`pnpm test` 退出码 `0`，`480` 个测试文件全部通过，`4808` 项通过、`1` 项跳过，用时 `54.64s`；`pnpm run gate` 读数见 `sage_evo_v5/baselines/wave0-test-baseline.txt`。
- **`pnpm test` 不是 Electron 桌面实机验收**。`scripts/test.mjs` 以 `ELECTRON_RUN_AS_NODE=1` 拉起 Vitest，属自动单测。Wave 0 全部改动在实机视觉验收上标为「仅完成自动单测与门禁，待 Electron 实机验收」。
- **底座读数**：`packaging-sage/product.json` 为 `0.2.6` / build `1` / `arm64` / `release` / `notarized: true`；`apps/sage-shell/package.json` 与 `seed/package.json` 共 11 处精确 `0.2.2-rc.5`；`vendor/dsh-desktop` HEAD `62c600f8e5c3f45c69439ed96ce3b51adc630795` 等于 pin `lute-sha`；`deepseek-harness` 实际 HEAD `b830ec950faba0a46dda564be3e2d854afed94f1` 等于 pin `harness-submodule`；`shadows-shipped-ui` 在代码里零 slot 引用，仅作红线文字存在于 `ADR-0087`、`ADR-0372` 与 `docs/architecture.md`。
- **R11 临时资产留底未执行**，因为源不存在。`sage_evo_v5/backup_from_tmp/` 未创建。
- **Wave 0 新增 `src/shared/` 目录**。现有 `src/security/` 语义是 capability registry、identity policy 与 oidc，与新目录无关，不得混用。
- **`docs/adr/decisions.json` 需重新生成**：`node scripts/gates/adr-agent-records.mjs --write`。它是派生面，门禁 `adr-agent-records` 断言与源逐字段一致。
