---
title: 归档分支先留证再删的锚点施工
doc_type: note
module: process
topic: archive-branch-anchor-and-delete
status: stable
created: 2026-12-11
updated: 2026-12-11
owner: self
source: human+ai
---

# 归档分支先留证再删的锚点施工

- 决策：[ADR-0651](../../../adr/ADR-0651.md)
- 前置裁决：[ADR-0624](../../../adr/ADR-0624.md) 的 D2 与 D5（`docs/adr/ADR-0624.md:45`、`:46`）
- 同族成例：[ADR-0013](../../../adr/ADR-0013.md)（归档出工作树）、[ADR-0016](../../../adr/ADR-0016.md)（bundle 导出并实测可恢复）

## Problem

`ADR-0624` 把 5 个 `archive/*` 分支判为 L3「保留分支引用，不合并不删除」。要清理分支面就必须动这条已 accepted 的裁决。

可达性核查（2026-12-11 实测）：

| 分支 | 是否 main 祖先 | 独有提交 | tag | 远端副本 |
| --- | --- | --- | --- | --- |
| `archive/lute-200-pipeline` | 否 | 3 | 无 | 无 |
| `archive/lute-200-research` | 否 | 4 | 无 | 无 |
| `archive/overseas-skills-files-manifest` | 否 | 1 | 无 | 无 |
| `archive/sage-p0-snapshot-5cdc6f5` | 否 | 1 | 无 | 无 |
| `archive/sage-pre-base-20260927` | 否 | 7 | 无 | 无 |

`git for-each-ref --contains` 显示 4 个 tip 仅被自身分支引用可达；第 5 个额外被 `refs/codex/snapshots/f028f9bb…` 持有，那是工具自动快照，不是治理锚。远端 `origin` 只有 `main` 与两个 `feat/*`。

因此裸删分支会让 16 个提交在任何地方不可达。这与 `ADR-0624` 拒绝该备选方案的判据相同。

## Decision

1. 判定入口与裁决本体分离：`ADR-0624` 要保的是内容可达，分支引用只是手段。本批把手段替换为锚点，方向不变。
2. 每个 tip 先建三重入口再删引用：annotated tag `anchor/archive/<name>`、仓外增量 bundle、仓外 `git format-patch` 副本。
3. 盘外归档目录取 `~/project/_archive/Sage-20261211/`，附 `README.md` 索引与 `MANIFEST-SHA256.txt`，沿用 `ADR-0013` 的索引成例。
4. bundle 逐个 `git bundle verify` 并逐个 `git fetch` 回读，确认返回原 tip SHA 后才认定留证成立。
5. 恢复前提写进索引：bundle 是 `^main` 增量包，3 个前置提交实测为 `main` 祖先；main 若再重写历史，取回入口降级为 tag 与 patch。
6. 删除只用 `git branch -D`，禁止 `git gc --prune=now`，对象继续由 anchor tag 持有。
7. 不推送任何 tag 或分支，不改远端。
8. `codex/sage-gate-hygiene` 不在本批射程：它的环境变量护栏尚未按 `ADR-0624` D6 移植，分支引用仍是唯一入口。

## Alternatives considered

- 直接删除分支引用：否决。16 个独有提交在任何地方不可达，`gc`/`prune` 后不可恢复。
- 只打 tag 不做盘外副本：否决。本地对象库成为唯一样本，与 `ADR-0016` 的盘外副本口径不符。
- 全量 `--all` bundle：否决。对象库实测 675.82 MiB（in-pack），体积与本仓对体积型二进制「删前先证明」的口径冲突。
- 合并进 main 后删除：否决。独有提交指向主干已删除的退役路径（`packaging/`、`dsh-overseas-skills/`、`scripts/ecc/`），合并推翻既有退役裁决。
- 新建一个 squash 归档提交：否决。丢 16 个 SHA 的逐提交边界，且仍留一个分支引用，没解决盘点读表面。

## Consequences

- 本地分支引用 10 → 5；`git branch` 读数不再混入退役归档件。
- 16 个独有提交有三处入口：`anchor/archive/*` tag、`~/project/_archive/Sage-20261211/bundles/`、同目录 `patches/`。
- 实测数字：`bundles/` 1.3 MiB、`patches/` 4.6 MiB、目录合计 5.9 MiB；5 份 bundle 全部 `is okay` 且 fetch 回原 tip，16 份 patch 落盘。
- 归档索引在本机盘外，异机不可达；仓库内的可达入口是 anchor tag。换机接手时按 `ADR-0651` D5 的降级路径处理。
- 本批不改产品代码、不改 main 历史、不动远端，`ADR-0624` 的快进合并结论保持有效。
