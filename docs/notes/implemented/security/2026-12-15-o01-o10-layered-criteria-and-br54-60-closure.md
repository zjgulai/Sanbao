---
title: O01/O10 两层判据修订与 BR-54–60 前置票收口记录
doc_type: note
module: security
topic: o01-o10-layered-criteria-and-br54-60-closure
status: stable
created: 2026-12-15
updated: 2026-12-15
owner: self
source: human+ai
---

# O01/O10 两层判据修订与 BR-54–60 前置票收口记录

- 日期：2026-12-15
- 决策：[ADR-0676](../../../adr/ADR-0676.md)
- 关联：[归属设计](../../../specs/2026-11-26-sage-root-ownership-spec.md)、[BR-03 展开票据](../../../plans/2026-11-26-sage-root-ownership-tickets.md)、[0.2.9 矩阵与复核](2026-12-15-br03-o-matrix-0-2-9-and-br54-60-review.md)、[ADR-0675](../../../adr/ADR-0675.md)、[ADR-0677](../../../adr/ADR-0677.md)
- 证据：[0.2.9 签名 App 根归属矩阵](../../../evidence/2026-12-15-signed-0-2-9-root-ownership-matrix.json)

## Problem

0.2.9 签名 App 根归属矩阵把 `O01`/`O10` 记为 `gap`：签名的全新空根未登录时会自动绑定本地设备 owner、物化设备 profile 并启动设备级 Host，与字面判据「不生成 owner/profile，不启动 Host」不符。矩阵同时观察到未登录业务路径的拒绝行为（`/.sage/bootstrap` 报 `auth.status='signed-out'`，`/.sage/state` 与 `POST /.sage/session/send` 返回 `identity-refresh-unavailable`，`authority/session-vault.sealed.v1` 不存在），但尚未纳入判据与矩阵证据。`BR-54–60` 七张前置票在前一轮复核中全部保持 `blocked`，用户于 2026-12-15 对四项裁决回复：1. 选 A；2. 是；3. 是；4. 同意。

## Decision

1. **O01/O10 按「设备根归属 vs 账号登录」两层修订**（用户裁决 A）：
   - `O01`：新空根未登录允许绑定本地设备 owner、物化设备 profile 并启动设备级 Host，但不得生成账号会话、凭据、业务配置或已认证业务状态；旧未绑定根取消绑定不生成 owner、profile 或业务状态，且不启动 Host。
   - `O10`：未登录启动时业务路由、投影与受保护副作用均拒绝（bootstrap 为 `signed-out`，state/send 返回 `identity-*` 拒绝），不落盘会话 vault 或业务配置，poller/scheduler 不激活已认证业务；设备级 Host 可运行但无已认证业务能力；owner 不匹配时业务读写均拒绝。
   - 规范同步更新 §4 新空根行与 §8 `O01`/`O10` 行并加修订说明；其余 O 判据与 RG 义务映射不变。
2. **`BR-54–60` 逐票收口/保留**（用户确认逐票建议）：
   - `BR-55` → `completed`：按 2026-11-30 已同意的 macOS 范围收口（非 darwin 已登记范围外）；E6 单 profile、真实 bash/PTY 与 danger-full-access 显式逃逸腿 E2E 证据齐备。
   - `BR-57` → `completed`：按 BR-65 main-owned dialog + source token 方案、两条组合应用 E2E 腿与定向 6 spec 105/105 通过接受；Electron 43 `File.path` 不可用，真实 renderer/File.path 探针不再单独运行。
   - `BR-58` → `completed`：按 0.2.9 签名矩阵 `O15`（篡改密文真实 Keychain 解封拒绝、字节/权限保持）与 `O05`（同根冷重启 owner 匹配/复用 profile）、TokenVault 15 项单测及三探针 Keychain 残留不存在收口；真实登录 TokenVault 冷重启轮换未实跑。
   - `BR-60` → `completed`（依赖 BR-58 已 completed）：合同条文已签认，2026-11-30 已选定 `root-migration.ts` 维护入口与逐次具名操作签认载体，BR-76/77/78 已有实施切片与签名证据；合同通过不代替实施票验收。
   - `BR-54` 保持 `blocked`：需签名 App 上 O22 消费者实测（真实根识别/真实 owner 解密/Host/App 接缝）。
   - `BR-56` 保持 `blocked`：需在已鉴权环境重跑一次真实 `mcp__*` 逐次审批腿并留证；不自行读取用户日常根或产生付费调用。
   - `BR-59` 保持 `blocked`：需下一签名 App 补齐 logout/identity-lost/boot-failure 分支崩溃重开完整矩阵。
   - `BR-61` 保持 `awaiting-signoff`；`BR-03` 保持 `blocked`；`BR-47/48/49` 维持 `decision-blocked`。
3. **下一签名构建**：按 [ADR-0678](../../../adr/ADR-0678.md) 升版 `0.2.10`（build 1），在签名 App 矩阵中新增未登录业务拒绝 CDP 探针并复验 [ADR-0675](../../../adr/ADR-0675.md) + [ADR-0677](../../../adr/ADR-0677.md) 的旧根零写入边界；`O01`/`O10` 状态由 0.2.10 实测证据确定。

## Alternatives considered

- **只把 O01/O10 改成已实现现状而不留新证据**：否决；未在签名 App 上验证未登录业务拒绝、vault 不落盘与业务配置缺失，不能关闭 gap。
- **维持字面判据并要求 product 延后 profile/Host 至登录后**：否决（方案 B）；与已签认的本地设备根归属和启动架构冲突。
- **让 BR-54/56/59 随前置票一起 completed**：否决；缺乏真实签名 App O22、真实审批腿与四分支崩溃实证，不能以单测/合成矩阵冒充。

## Consequences

- 规范、ADR 与票据对 `O01`/`O10` 与 `BR-54–60` 状态一致；`BR-55/57/58/60` 台账状态为 `completed`，`BR-54/56/59` 的剩余条件具名可追踪。
- 0.2.10 签名矩阵需要同时验证修订后的 O01/O10 与旧根零写入修复；未达到前 `BR-03` 不翻绿。
- 既有 0.2.9 产物与证据保持原样，不覆写。

## Verification

- `node scripts/test.mjs run test/source-admission.spec.ts test/source-token-store.spec.ts test/skill-install.spec.ts test/knowledge-bases-routes.spec.ts test/appservice-composition.spec.ts test/product-app/desktop-extensions.spec.tsx`（于 `apps/sage-shell`）：BR-65/BR-57 定向 6 files / 105 tests 全部通过。
- `node --test scripts/gates/billing-desktop-reuse-admission.test.mjs`：102/102 通过（含 BR-55/57/58/60 收口后的合同/依赖/漏前置反向用例）。
- 0.2.10 签名 App 矩阵与 O01/O10 实测结果：`docs/evidence/2026-12-15-signed-0-2-10-root-ownership-matrix.json` 记录 `summary={verified:6, partial:16, gap:0}`；`O01`、`O02`、`O04`、`O07`、`O09`、`O15` 为 `verified`；`signedOutBusinessGate.businessDenied=true`（bootstrap 200 `signed-out`，state/send 返回 `identity-refresh-unavailable`，无 `session-vault` 或业务配置落盘）；`preLockZeroWriteGap.observed=false`（陈旧/畸形锁 0 delta；篡改 owner/旧未绑定根在弹窗期间仅持有 `root-lock.json`，无目录/会话写入）。详见 [0.2.10 发布记录](../packaging/2026-12-15-sage-0-2-10-root-gate-o-criteria-packaging.md)。
