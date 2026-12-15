---
title: 桌面视觉权威由本地仓外原型转移为线上 Stitch SageOS 项目
doc_type: architecture
module: architecture
topic: stitch-online-visual-authority
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
source: human+ai
---

# 桌面视觉权威由本地仓外原型转移为线上 Stitch SageOS 项目

> [!IMPORTANT]
> **ADR 号位待定**：仓库 ADR 时间线当前止于 `ADR-0678`。`ADR-0679` 已由并行分支
> `origin/feat/store-cross-repo-alignment` 签认占用（Store 跨仓产品权威分工），尚未合入
> `main`。本决策按 ADR-0015 应在 ADR 时间线登记，但 ADR-0015 同时要求编号连续；强行在
> `main` 再建一个不同内容的 `ADR-0679` 会与已签认分支冲突，跳号又会让 `adr-index` 判红。
> 因此本 Note 先承载完整决策，**待 Store 分支合入 main 后另开一篇 ADR（0680 或按当时编号）**
> 并在 ADR-0653 状态行补上链接。此缺口如实登记，不以「纪律」冒充机制。

## Problem

`AGENTS.md:38/49/75`、`docs/architecture.md:15` 与
`docs/specs/2026-12-12-stitch-27-surface-contract.json:7` 把桌面视觉权威指向
`Sage_hub/sage_evo_v5/stitch_sageos/`。实测：

1. 该目录**不在 Sage 仓内**：`Sage_hub` 不是 Git 仓库；Sage 仓 `.gitignore:18` 是 `*`
   默认忽略全部，没有 `!sage_evo_v5/**` 白名单。`git ls-files sage_evo_v5` 为空。
   异机一定取不到这条「唯一权威」。
2. 同一条 `AGENTS.md` 规则后半句写「不得依赖同级 Sanbao / 设计仓目录、旧 worktree、
   仓外恢复集或本机用户配置」——权威指向与规则本身自相矛盾。
3. **无任何门禁会说话**：`docs-link-integrity` 跳过行内代码与代码块（AGENTS.md 里的
   `sage_evo_v5/...` 全在反引号里），`scripts/gates/stitch-surface-alignment.mjs` 全文
   0 处读 `sourceRoot`/`prototypeDirs`。契约指向一个不可达目录，门禁照样绿。
4. 线上才是可授权的权威：实测 `list_projects` 返回项目名 **SageOS**
   （`projects/9802098687329149060`），`list_design_systems` 返回唯一 design system 对象
   `assets/canvas_node_node_7051428679362049440`，其 `theme.designMd` 与仓内
   `apps/sage-shell/DESIGN.md` 曾逐字节一致。
5. 本地原型是**从线上导出下载的快照**（用户 2026-12-16 ），不是并列权威。归一化后
   133 屏与线上 `htmlCode` 逐屏一致（原始字节交集 0/133、归一化后 133/133），可作为
   provenance 与历史读数来源，但不能继续自称权威。

这是 P-07（一条事实多个家）与 P-09（死指针）、P-10（构建机状态当出货源）的合体形态。

## Decision

1. **D1（权威转移）**：桌面端视觉真源改为线上 Stitch **SageOS** 项目的 design system
   对象（designMd + manifestJson）与 133 屏 `htmlCode`。原仓外本地原型
   `sage_evo_v5/stitch_sageos/` 自 2026-12-16 起降级为 provenance 快照，不再作为权威或
   门禁期望值的来源。
2. **D2（原地改契约，不新建第二份契约）**：在
   `docs/specs/2026-12-12-stitch-27-surface-contract.json` 的 `stitch` 块内：
   - 把 `sourceRoot` / `sourceRootRelativeTo` 移入 `history.localSnapshotRoot` 并明确标注
     「非权威、被 `.gitignore:18` 忽略、异机不可取」；
   - 新增 `online` 块，记录实测端点 `https://stitch.googleapis.com/mcp`、项目 id、
     项目名、`designMdNodeId`、仓内 DESIGN.md 的 sha/bytes；
   - `authority` 数组追加 2026-12-16 裁定，**不删** 2026-12-12 历史条目；
   - `evidence` 改成「期望值来自线上；`stitchHits` 仍是 2026-12-13 本地快照实测读数，
     线上复测未完成」。
   - `sidebar` / `forbidden` / `requiredHomeTokens` / `shellFiles` / `sweepPages` /
     `runtimeDecoupling` 的全部期望值**逐字不改**——它们仍是壳层拓扑判据，且门禁读契约。
3. **D3（历史 ADR 只转状态）**：`ADR-0653` 状态改 `superseded`，在状态行与「取代」行指向
   本决策；正文与机器可读决策块**不改写**（沿用 ADR-0631 被 0653 取代时的成例）。
   由于 ADR 号位冲突（见开头），状态行先指向本 Note，待新 ADR 落地后补链。
4. **D4（本地快照的角色）**：`sage_evo_v5/stitch_sageos/` 继续作为本地导出快照用于
   离线取证，但任何依赖它的验证都标注「本地快照，待线上复测」。不得把它写进新门禁的
   权威路径。
5. **D5（线上名称口径）**：以实测 `list_projects.title = SageOS` 为准。仓内
   `assets/stitch-design-system/metadata.json:13-19` 的 `projectTitle: "Sage2.0"` 与
   `mcpEndpoint: ".../mcp/v2"` 是**过期记录**（实测现行端点是 `/mcp`，并已返回 200），
   本票不改 metadata.json（属资产登记面，另票），但契约不采用它的口径。
6. **D6（与 DESIGN.md 一致性的机制缺口）**：线上 designMd 的 sha/bytes 只在本 Note 与
   契约 `online` 块记录。当前 `desktop-design-md-sync.spec.ts` **不校验** DESIGN.md 与
   线上 sha 相等——它只比对 frontmatter token 与 resolver。真正的「逐字节一致」目前靠
   纪律守（P-08）。基线同步门禁（T-03/T-04）应把线上 designMd sha 纳入 PIN。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| 继续以本地仓外原型为权威，只在 AGENTS.md 里标注机器路径 | 否决。异机不可取；同一条规则自相矛盾；门禁无法发现死指针。 |
| 新建 `2026-12-16-stitch-online-surface-contract.json` | 否决。ADR-0658 D2 明文禁止派生第二份 DTO；且会连带改 `CONTRACT_REL_PATH`、selftest、`gate.mjs` remediation 与 16 处引用。原地改 provenance 字段风险更小。 |
| 立刻按线上 screens 重测 `stitchHits` 13 项读数 | 否决。本轮 `list_screens` 已实测 133 屏存在，但未逐屏重算 13 个中文 token 的命中数；未实测即改数 = P-01。在 `evidence` 与 `stitchHitsNote` 如实标注「快照实测、线上未复测」。 |
| 把 `sourceRoot` 字段直接删掉 | 否决。2026-12-13 的 133 屏读数需要 provenance；改名为 `history.localSnapshotRoot` 并注明非权威更诚实。 |
| 新建 ADR-0679 | 否决（本票）。号位已被并行分支签认占用。见开头说明。 |
| 改 `apps/sage-shell/DESIGN.md:348/632` 的 Figma 表述 | 否决（本票）。DESIGN.md 应与线上 designMd 逐字节一致；改它必须先改线上，且当前 no gate 守这条一致性。另票处理。 |

## Consequences

- 权威路径从「机器本地不可达目录」变成「线上可授权项目」；`AGENTS.md` 三处与
  `docs/architecture.md` 一处同步后，常驻规则不再自相矛盾。
- `stitch-surface-alignment` 门禁的判据与期望值**不变**——它只读契约里的 sidebar/
  forbidden/sweepPages，不读 `sourceRoot`。因此本次权威转移不影响壳层文案门禁。
- `stitchHits` 13 项仍是历史读数，契约已显式标注，不再冒充线上现值。
- `ADR-0653` 转 `superseded`，但**新 ADR 号位欠账**仍在；`adr-index` 目前仍连续
  （0678 是 main 最大值），欠账由本 Note 显式承载，待 Store 分支合入后补 ADR。
- 线上 designMd sha/bytes 在契约与 Note 双写——违反「一份事实只有一个家」。当前选择
  「契约作为机器可读家，Note 作为决策叙述」；后续基线门禁应只读契约，Note 里的值是叙述性
  引用。这个双写点要在 T-04 收口。
- `docs/architecture.md` §0 表仍有三个**当前注册表不存在**的门禁名
  （`sage-progress-taxonomy` / `sage-sanbao-state-matrix` / `figma-surface-alignment`）
  与「125 画板」陈旧数；此表无门禁守，本票顺手修正能消除一处长期漂移。
- `apps/sage-shell/test/excel-diff-real.spec.ts:24` 把 wave6 冒烟证据写进被忽略的
  `sage_evo_v5/handoff/`，约 290 份 JSON 不在 VCS——本票只登记，另票收口。

## Verification

- `python3 -m json.tool docs/specs/2026-12-12-stitch-27-surface-contract.json` → valid。
- `node --test scripts/gates/stitch-surface-alignment.test.mjs` → 19/19 pass。
- `docs-link-integrity` 直跑 → PASS（注：JSON 内的路径不由该门禁扫描，本 Note 已建以防死链）。
