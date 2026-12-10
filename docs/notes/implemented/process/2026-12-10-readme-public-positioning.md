---
title: README 业务价值前置与仓库说明对齐
doc_type: note
module: repository
topic: readme-public-positioning
status: stable
created: 2026-12-10
updated: 2026-12-10
owner: self
source: human+ai
---

# README 业务价值前置与仓库说明对齐

- 决策：[ADR-0650](../../../adr/ADR-0650.md)
- 产品事实源：[packaging-sage/product.json](../../../../packaging-sage/product.json)
- 产品定义：[Sage 用户手册](../../../product/product-manual-sage-user-guide-and-closure-roadmap-stable.md)

## Problem

仓库 README 仍以 Sanbao 复刻、Legacy DSH/LUTE 安装和过期发布状态为主。GitHub 仓库说明仍为「三宝出海，货通四方」。外部读者无法从仓库首页快速确认 Sage 的业务用途、当前能力和运行边界。

## Decision

1. README 改为十段结构：一句话定位、业务价值与使用场景、核心能力与产品边界、产品展示、工作原理与仓库结构、快速开始、开发与验收、数据与安全、发布状态与版本策略、路线图与贡献。
2. 业务价值和使用场景置于首屏。Legacy 安装与历史发布内容移到末尾，并链接到决策记录。
3. 当前出货版本只引用 `packaging-sage/product.json` 的 `0.2.6` / build `1`。根包版本与壳包版本明确标注为工程版本。
4. GitHub 仓库说明改为「Sage 是面向跨境电商经营的桌面 AgenticOS，将经营事项、智能协作与业务能力整合在一个桌面工作台。」
5. 未确认的公开下载入口、商店上架和自动更新分发渠道不写成已发布事实。

## Alternatives considered

- 只替换 README 首段：否决。旧安装、旧版本和旧产品线内容仍会干扰外部读者。
- 保留完整 Legacy 安装步骤：否决。这些步骤适用于已退役的 DSH/LUTE DMG，不属于 Sage 当前产品。
- 在 README 承诺公开发布与下载链接：否决。仓库证据只确认 `0.2.6` 双公证批次，未确认产品分发渠道。

## Consequences

- 外部读者可以先理解产品价值，再进入工程细节。
- README 与仓库说明形成统一入口。
- 后续版本、分发渠道或平台范围变化时必须同步更新首页，避免再次出现多套口径。

## Verification

- `node scripts/gates/docs-links.mjs`：退出码 `0`。
- ADR 索引与 ADR–Note 回引定向检查：均 `passed: true`，`violations: []`。
- `node scripts/gates/adr-agent-records.mjs --write`：已生成 `docs/adr/decisions.json`，共 650 篇 ADR、529 篇有决策块、121 篇豁免。
- `git diff --check`：退出码 `0`。
- GitHub 仓库说明回读：与本文决策文本一致。
- 重启 `fseventsd` 后运行 `pnpm run gate`：`62/62` 项通过，`skipped=0`，`failed=0`。本次未覆盖 `sage-release-worktree-clean` 与 `sage-idle-render`，二者仅属于 full/strict。
