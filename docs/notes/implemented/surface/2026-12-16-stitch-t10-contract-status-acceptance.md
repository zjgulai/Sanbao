---
title: T-10 逐屏 contract.status 验收口径（门禁读数 + owner 只对 waived 签字）
doc_type: architecture
module: architecture
topic: stitch-t10-contract-status-acceptance
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
---

# T-10 逐屏 contract.status 验收口径（门禁读数 + owner 只对 waived 签字）

- 依据：[ADR-0379](../../../adr/ADR-0379.md) D3（本 Note 修订 D3）、T-10 票据；[P-02](../../../pitfalls-playbook.md)（仪器假绿）
- 上游：[T-09 视觉对比门禁与视口台账](2026-12-16-stitch-t09-visual-parity-gate-and-viewport-manifest.md)、[T-09 全量基准渲染与 13 页实机对比](2026-12-16-stitch-t09-full-baseline-and-13-page-comparison.md)
- 门禁：[stitch-visual-parity.mjs](../../../../scripts/gates/stitch-visual-parity.mjs) + [stitch-visual-parity.test.mjs](../../../../scripts/gates/stitch-visual-parity.test.mjs)

## Problem

T-09 之后，基线索引里的 `contract.status` 仍全部为 `pending`、`contract.verdict` 全为 `null`：

1. **验收口径未定**：ADR-0379 D3 要求 `visualAcceptance` 由 owner 逐行签字；133 屏逐屏人工签字
   不可持续，而 compare v2 + 阳性对照的门禁读数已经存在，却没有规则说明读数如何进入 `contract.status`。
2. **索引状态可与读数脱节**：五屏试点已有 compare 读数，索引仍写 `pending` 也没有门禁会说话（P-02）。
3. **导航页配对不等于状态级验收**：13 个实机导航页在 fresh root 下只到页面默认/空态；画板是设计稿的
   具体状态。`appPageMatch` 只是导航同名配对，不能证明画板状态与实机页面一致；此前把 `page` 级别
   当作验收证据会把空态读数误计为 verified。
4. **例外无签字载体**：需要 waived 的屏没有字段承载 owner 签字，无法区分「门禁读数通过」与「owner 接受的例外」。

## Decision

### 1) 验收原则：门禁读数即验收，owner 只对 `waived` 签字

逐屏 `contract.status` 进入 133 屏索引分母（`counts` 由现场状态聚合守恒），验收规则写入
`scripts/gates/stitch-visual-parity.mjs`：

1. **只有 `appPageMatch === 'exact'` 的读数构成验收证据**：`page`（导航同名页）与 `approximate`
   只证明采集链路，不构成状态验收结论。当前五屏试点 5 项与十三页 13 项均不是状态级 exact 读数。
2. **最近读数生效**：每屏取最近一次有效（exact）读数（按 summary `createdAt` 实际时间比较；
   缺失/非法/未来时间判红），`contract.verdict` 必须等于该读数的 verdict；没有有效读数时为 `null`。
3. **`verified` 由门禁读数成立**：只有最近有效读数 `verdict === 'passed'` 才能置 `verified`；
   缺 exact passed 读数而写 `verified` 判红。门禁不强制把 pending 自动晋级为 verified。
4. **`waived` 必须 owner 签字**：`contract.status === 'waived'` 时，`contract.waiver.owner` 与
   `contract.waiver.reason` 必须非空，且 `contract.waiver.decisionRef` 必须指向仓库内已有的
   决定记录；缺任一项判红（owner 只对例外签字，AI 不能自造例外）。
5. **失败/无效读数不自动通过**：`failed` / `invalid` 读数写入 `contract.verdict`，状态保持
   `pending`（或 `implementing` / `blocked`），不会成为 `verified`。

### 2) 门禁判据（`stitch-visual-parity.mjs`）

- **分母绑定**：viewport manifest ↔ 基线索引 133 屏双向一致；十三页 suite 屏序必须与
  [出货壳层契约](../../../specs/2026-12-12-stitch-27-surface-contract.json) 的 `sweepPages` 一致；
  试点与十三页 summary 必须覆盖固定 suite 全量屏（删页/多页/重复/改 `appPage` 或 `appPageMatch` 均判红）。
- **全量基准渲染读数**：schema `sage.stitch-t09-baseline-render.v1`；133 屏全部存在、无重复、
  无 error、`counts.failed === 0`；每屏尺寸等于 manifest；`sourceSha256` 必须等于索引 `rawSha256`；
  `sha256` 64 位十六进制、`pngBytes > 0`；`createdAt` 合法。
- **图片真实**：每屏 baseline / candidate / control PNG 必须存在，按 `decodePngStrict` 实际解码后
  尺寸、字节数与 sha256 必须等于 summary 记录；compare 三个 `path` 字段必须与 summary 一致；
  baseline 的 `sha256` 必须等于全量渲染 summary 记录；control PNG 的 `sha256` 必须等于全量渲染
  中对应对照屏的 `sha256`。
- **compare 冻结**：compare 输出 schema、`grid === 12`、`threshold === 0.9`、verdict /
  alignmentRatio / 区域计数 / perRegion 分布、`control.regionsScored` 与 summary 全部一致；
  `verdict` 必须由冻结阈值与阳性对照规则重算一致。
- **时间单调与最新证据**：summary `createdAt` 必须为合法 ISO 且不晚于当前时间；较新的
  page / failed 读数可以使较早的 exact 验收失效。
- **T-10 状态一致性**：`contract.verdict !== 最近有效读数 verdict` → 判红；
  `verified` 缺有效 `passed` → 判红；`waived` 缺签字或 `decisionRef` 记录 → 判红。
- 反向自测 **26 项**（25 项内存反例/正例 + 1 项真实仓 smoke）：覆盖 suite 分母、参数/区域分母、
  图片缺失/篡改/路径越界、源摘要与渲染摘要失效、createdAt 缺失/非法/未来、page 不构成验收、
  pending 不强制晋级、waived 签字与既有记录等。

### 3) 索引状态

当前全部读数（五屏试点与十三页）均为 page / approximate 配对，不构成状态级验收证据，因此：

| 项 | 数值 |
| --- | ---: |
| `counts.expected` | 133 |
| `pending` | 133 |
| `verified` | 0 |
| `waived` | 0 |
| `contract.verdict = null` | 133 |

- 十三页对比 summary 仍如实记录 13 项 compare 读数（10 passed / 2 failed / 1 invalid），用于
  证明 13 页实机采集链路已覆盖；但它们不进入 `contract.verdict`，也不置 `verified`。
- 待后续按「某个画板状态 × 对应实机状态」的 exact 配对补齐后，再依本验收规则更新状态。

### 4) ADR-0379 D3 修订方式

- 沿用 ADR-0653 局部 superseded 先例：ADR-0379 头部状态改为 `superseded`（D3 由本 Note 修订，
  D1/D2/D4/D5 仍有效）；正文与机器可读决策块不改；`docs/adr/decisions.json` 用
  `node scripts/gates/adr-agent-records.mjs --write` 重生成；`docs/adr/README.md` 对应行状态同步。
- ADR 号位欠账：main 最大 ADR-0678，`origin/feat/store-cross-repo-alignment` 已签认 ADR-0679 且未合入；
  本修订暂由 Note 承载，状态行指向本 Note，待并行分支合入后补 ADR 编号。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| 继续由 owner 逐屏签字 | 否决。133 屏人工签字不可持续，且门禁读数已能客观判定。 |
| 把 `page` / `approximate` 读数算作验收证据 | 否决。同名导航页与空态配对不证明画板状态一致，会把链路读数当状态验收（P-02）。 |
| 对所有读数（无论 page/exact）一律强制自动晋级 | 否决。非 exact 读数不构成验收；exact 读数通过也只是具备验收资格，索引保持 pending 直到明确回填。 |
| 允许 `verified` 无读数（先写状态后补证据） | 否决。状态不可验证，等于口头验收。 |
| 用 `waived` 承载无签字的失败屏 | 否决。`waived` 是 owner 例外签字且须有既有决定记录；无签字失败屏保持 `pending`。 |
| 只校验 summary 四字段、不读图片 | 否决。两份 JSON 可互相自洽地伪造；必须解码 PNG 核对尺寸/字节/sha256 与基线源摘要。 |
| 新建独立门禁校验 contract.status | 否决。验收口径与证据合同同属 `stitch-visual-parity` 一个事实家。 |
| 直接建新 ADR 抢号 0679 | 否决。并行分支已签认 0679，跳号或抢号违反 `adr-index` 连续性与协作约定。 |

## Consequences

- [基线索引](../../../specs/stitch-27-baseline-index.json) `counts = {expected:133, pending:133, verified:0, waived:0, implementing:0, blocked:0}`；
  `contract.verdict` 全部 `null`（未把 page/approximate 读数计入验收）。
- `gate:stitch-visual-parity` 通过（摘要）：
  `viewport manifest 覆盖 133 屏（与基线索引一致）；contract.status 状态桶守恒；全量基准渲染 133 屏；试点证据 5 屏与 compare 输出一致；十三页证据 13 屏与 compare 输出一致；状态级验收读数覆盖 0 屏（verified 0 / waived 0）`。
- 反向自测 **26/26** 通过；`adr-agent-records` 重生成 678 篇 ADR（557 有决策块 / 121 豁免）。
- **仍未做**：133 屏均无状态级 exact 对比读数，全部保持 `pending` + `verdict: null`；
  十三页 summary 的 10 passed / 2 failed / 1 invalid 只是导航页级采集读数（`appPageMatch: page`），
  不改变验收分母；后续补齐状态级配对须重跑证据与门禁。
