---
title: 0.2.9 签名 App 根归属 O01–O22 矩阵与 BR-54–60 前置复核
doc_type: note
module: security
topic: br03-o-matrix-0-2-9-and-br54-60-review
status: stable
created: 2026-12-15
updated: 2026-12-15
owner: self
source: human+ai
---

# 0.2.9 签名 App 根归属 O01–O22 矩阵与 BR-54–60 前置复核

- 日期：2026-12-15
- 关联：[ADR-0543](../../../adr/ADR-0543.md)、[ADR-0645](../../../adr/ADR-0645.md)、[ADR-0673](../../../adr/ADR-0673.md)、[ADR-0675](../../../adr/ADR-0675.md)
- 证据：[0.2.9 签名 App 根归属矩阵](../../../evidence/2026-12-15-signed-0-2-9-root-ownership-matrix.json)
- 脚本：[root-ownership-matrix.mjs](../../../../scripts/acceptance/root-ownership-matrix.mjs)
- 票据：[BR-03 / BR-54–78](../../../plans/2026-11-26-sage-root-ownership-tickets.md)

## Problem

用户授权下一批完成三项：`0.2.9` 同版本 `O01–O22` 签名 App 取证矩阵；`BR-54–60` 前置阻塞复核与裁决清单；修复恢复路径旧根零改动边界。此前 `0.2.8/0.2.9` 只有 `DMG-06` 四阶段证据，0.2.5 的 7 腿签名证据早于当前版本；`BR-54–60` 票面均仍为 `blocked`，`BR-03` 汇总验收不能提前翻绿。

## Decision

### 1. 0.2.9 签名 App 矩阵执行

用 [root-ownership-matrix.mjs](../../../../scripts/acceptance/root-ownership-matrix.mjs) 在全新 OS 临时根上驱动签名 `packaging-sage/staging/Sage.app`，不触碰日常数据根与 Keychain。产物自检：`version=0.2.9`、`build=1`、`arm64`、`source.commit=56b36d2df1048cae625a65adbe503000ab6761ed`（与期望一致且 `relevantTrackedWorktreeClean=true`）、`codesign --strict` 通过、`xcrun stapler validate` 通过、`spctl` 为 `accepted / Notarized Developer ID`；`main/index.js` sha256 `b41eea27780e778427b5550d938540bf8e92273393a214d9c2194e6ab76338a7`，DMG sha256 `5fc278b3eff2684b3fb65b0b8290ed52e91d48e29cd466709d0d52c9787e2652`。

矩阵结果：**verified 3 / partial 17 / gap 2**（22 项）：

- **verified**：`O02`（新空根首启写入 0600 `root-owner.json`，无明文身份，重启复用）、`O09`（正式启动遇 trial marker 具名拒绝 `trial-root-marker-present`，退出码 2，原文件与 owner/marker 字节保持）、`O15`（篡改 sealedIdentity 被真实签名 App Keychain 解封拒绝 `root-owner-invalid: owner-unseal-failed`，owner 字节与 0600 权限保持）。
- **partial**：`O03/O04/O05/O06/O07/O08/O11/O12/O13/O14/O16/O17/O18/O19/O20/O21/O22`。这些行有 0.2.9 同源仓内单测/集成测试支撑（见下），但签名 App 实跑尚未覆盖账号登录/refresh、logout 四分支、诊断导出、受控恢复、安全模式回退、工作区/文件守卫 GUI 等路径。
- **gap**：
  - `O01`：签名 App 在全新空根且未登录时自动写入本地设备 owner、物化 profile 并启动 Host，与 O01 字面「不生成 owner/profile/业务状态，不启动 Host」不一致。
  - `O10`：未登录启动时 Host 仍被拉起（业务投影/读资格由 `rootEligibility`/device auth 门控），与 O10 字面「Host、poller、scheduler 均不激活」不一致。
- **关键实跑事实**：
  - 新根首启：`profile installed`、`host ready`、产品页 `dsh-app://app/index.html`；`root-lock.json` 为 0600 且 holder pid 等于主进程；`root-owner.json` 0600；干净退出后锁删除。同根冷重启：`profile existing`，owner 哈希与 `createdAt` 不变。
  - 同根第二实例：日志 `sage shell: second instance refused`，退出 0，primary 存活，锁 token 不变。
  - 陈旧死 PID 锁：日志 `holder-stale`（pid 999999），锁与哨兵字节保持；畸形锁：`record-invalid`，锁字节保持；混合态：`trial-root-marker-present`；旧未绑定根：未自动写入 `root-owner.json`、未输出 host ready。
  - **零写入缺口**：0.2.9 签名产物在陈旧/畸形锁拒绝时向旧根新建 11 个条目（`drafts/`、`electron/`、`harness/` 及 `DevToolsActivePort` 等），篡改 owner/旧未绑定根场景新建 15 个条目；既有文件字节 `changedEntries=0`。该缺口已由 [ADR-0675](../../../adr/ADR-0675.md) 在源码修复，0.2.9 已发布产物仍携带旧顺序，需要下一次签名构建复验。
- 同源定向单测：26 个 spec、**177/177 passed**（含 `profile-paths` 11、`main-boot-resilience` 10、`root-lock` 12、`root-lock-recovery` 7、`root-startup-gate` 7、`root-lock-cross-process` 2、`root-owner` 5、`root-owner-bootstrap` 4、`root-drain` 3、`quit-drain` 2、`host-stop` 6、`bc18-root-ownership-wiring` 6、`root-migration` 6、`root-eligibility` 4、`root-identity` 6、`device-auth-facade` 4、`bootstrap-routes` 15、`quit-guard` 18、`fresh-root-policy-absent` 6、`sage-fs` 5、`sage-subprocess` 4、`sage-seatbelt` 9、`token-vault-persistence` 3、`token-vault` 12、`trial-root-marker` 7、`window-recovery-and-safe-mode` 3）。

### 2. BR-54–60 前置复核与建议裁决

| 票 | 票面状态 | 现有证据 | 剩余阻塞 | 建议裁决 |
| --- | --- | --- | --- | --- |
| `BR-54` | blocked | 合成根候选 B 必要条件与完整矩阵通过；2026-12-15 定向 38 项绿（sage-fs 5/5、sage-subprocess 4/4、sage-seatbelt 9/9、root-owner 5/5、root-lock 9/9、root-migration 6/6） | 真实根识别、真实 owner 解密、Host/App 接缝与 O22 签名 App 消费者实测未齐 | 确认是否接受 macOS 合成矩阵 + 仓内接缝证据关闭 BR-54，或补一次签名 App O22 消费者走查 |
| `BR-55` | blocked | E1 被反驳、E6 单 profile 未被反驳；真实 bash/PTY/danger-full-access 消费者实测；2026-11-30 用户同意平台范围限定 macOS，非 darwin 登记为范围外 | 非 darwin（已登记范围外） | 建议按 macOS 范围正式收口关闭 BR-55；若需跨平台另立票 |
| `BR-56` | blocked | 两轮进程边界实验未被反驳；codex hook 腿实测通过；2026-12-15 仓内审批链 92 项定向测试绿；claude-code 同缝等价获接受 | 2026-12-04 修复后真实 `mcp__*` 逐次审批腿未重跑；非 darwin（范围外） | 建议批准一次签名 App/隔离根真实 MCP 逐次审批腿重跑后再关票；或在接受仓内证据基础上显式关票 |
| `BR-57` | blocked | 来源准入候选必要条件 14 例（2 阳性/7 拒绝）；BR-65 文档导入/技能 files[] 实施 | 真实 Electron renderer IPC、File.path、真实受保护根与 Host/App 未验 | 建议明确是授权一次真实 renderer 探针，还是按 BR-65 实施证据接受并关票 |
| `BR-58` | blocked | 2026-12-15 只读清点三探针 Keychain 残留均不存在；0.2.9 签名矩阵 `O15` 验证篡改密文拒启、`O05` 验证 owner 冷重启匹配（TokenVault 轮换为单测） | 真实登录 TokenVault 冷重启轮换与完整 O05/O15 整体验收 | 建议以签名矩阵 + TokenVault 单测收口，或补一次真实登录冷重启探针 |
| `BR-59` | blocked | 合同五段已签认；2026-12-15 根锁/生命周期 16 spec 103 项绿；0.2.9 签名矩阵验证 0600 锁、重复实例拒绝、陈旧锁拒绝、干净退出删锁 | 签名 App 四分支（logout/identity-lost/boot-failure）崩溃重开完整矩阵；0.2.9 未含零写入修复 | 保持 blocked；待下一次签名构建（含 ADR-0675）补四分支验证后再关票 |
| `BR-60` | blocked | 合同条文已签认；2026-11-30 用户选择 `root-migration.ts` 作为维护入口；BR-76/77/78 已有实现与 0.2.5/0.2.8 签名证据 | 依赖 BR-58 未闭环；候选批准载体与官方回退演练仍待确认 | 建议先确认批准载体与 BR-58 收口，再随 BR-76–78 一并关票 |

`BR-61` 展开签认已完成（2026-11-30），因依赖票未完成继续保持 `awaiting-signoff`；`BR-63–78` 为 implemented-unverified，需待上述前置与完整同版本矩阵后逐票复核，`BR-03` 保持 blocked。

### 3. 待用户裁决事项（2026-12-15 已裁决）

用户于 2026-12-15 回复：1. A；2. 是；3. 是；4. 同意。裁决落地记录见 [O01/O10 两层判据修订与 BR-54–60 收口记录](2026-12-15-o01-o10-layered-criteria-and-br54-60-closure.md) 与 [ADR-0676](../../../adr/ADR-0676.md)；0.2.10 签名构建与矩阵复验见 [0.2.10 发布记录](../packaging/2026-12-15-sage-0-2-10-root-gate-o-criteria-packaging.md)。

1. **`O01/O10` 判据与现行“本地设备 owner 首启绑定”决策的冲突**：建议选 A（更新 O01/O10 判据为「设备根归属 vs 账号登录」两层并用签名 App 补未登录业务拒绝证据）；选 B 维持字面判据并另立产品票把 profile/Host 延后到登录后；选 C 暂不修改、保持 gap。
2. **`BR-54/55/56/57/58/60` 前置票的收口方式**：逐票确认上表建议（接受现有证据 / 补一次签名 App 或真实登录/MCP/renderer 探针 / 维持 blocked）。
3. **下一次签名构建**：是否安排包含 ADR-0675 的下一版本（升版、双公证、`DMG-06` + O 矩阵复验），以关闭零写入缺口与 BR-59 四分支证据。
4. **`BR-47/48/49`**：仍为 `decision-blocked`，待个人商务页托管消费的业务裁决与真实服务合同；`BC-19/SRG-10` 外部条件不变。

## Alternatives considered

- 直接把 `O01–O22` 全部标为 verified 并关闭 `BR-03`：否决；矩阵实测存在 `O01/O10` 字面不符与 17 项 partial，且 `BR-54–60` 仍 blocked。
- 把 0.2.9 的旧根写入缺口只写成文档限制：否决；已用 ADR-0675 源码修复并以门禁+单测+真实 Electron 冒烟验证，下一签名发布复验。
- 用 0.2.5 历史签名证据冒充 0.2.9 同版本证据：否决；产物、签名身份与运行行为均以 0.2.9 新矩阵为准。

## Consequences

- 0.2.9 同版本矩阵与脱敏证据已入库；`BR-03` 解锁路径从“未知缺口”收敛为 2 项判据裁决、17 项补验范围与 7 张前置票裁决。
- 0.2.9 已发布产物仍存在已知零写入缺口；修复已进仓并通过定向测试/真实 Electron 冒烟，待下一签名版本复验。
- 本批未修改 `BR-54–60`/`BR-03` 票面状态，未伪造 Green。

## Verification

- `node scripts/acceptance/root-ownership-matrix.mjs --out docs/evidence/2026-12-15-signed-0-2-9-root-ownership-matrix.json`：退出码 0；`summary={verified:3, partial:17, gap:2}`，`artifactValid=true`，`preLockZeroWriteGap.observed=true`。
- `node scripts/test.mjs run <26 个根归属/权限定向 spec>`：`26 passed (26)` / `177 passed (177)`。
- `cd apps/sage-shell && ./node_modules/.bin/tsc --noEmit`：退出码 0；`pnpm run build` 退出码 0。
- 修复后本地 Electron 陈旧锁拒绝冒烟：观察到 `startup root lock refused (holder-stale: ...)`，隔离根 `created=[] / changed=[] / removed=[]`，`unchanged=true`。
- `node --test scripts/gates/sage-data-isolation.test.mjs`：10/10 passed。
