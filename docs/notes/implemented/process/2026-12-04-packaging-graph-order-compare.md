---
title: 打包输入校验按目录遍历序比较可达图导致的假红
doc_type: note
lifecycle: implemented
class: process
created: 2026-12-04
updated: 2026-12-04
---

# 打包输入校验按目录遍历序比较可达图导致的假红

## Problem

`packaging-sage/scripts/produce-inputs.sh` 连续以 `app runtime lib contains files outside the reachable production graph` 失败，但两边的文件集合完全相同。

`validate-inputs.mjs` 用 `walkTree()` 的遍历顺序生成 `actualLibFiles`，再与 `collectRuntimeGraph()` 的词法顺序逐项比较。`walkTree` 先目录后文件，因此 `lib/main/commerce/…` 排在 `lib/main/commerce-mcp-server.js` 之前；而可达图按整串排序，`commerce-mcp-server.js` 在前。

该差异自 `commerce-mcp-server.js` 落地后存在，只是此前未再跑打包，才没有被暴露。

## Decision

比较前对 `actualLibFiles` 排序，使其与可达图的比较口径一致。集合校验不变，仍拒绝任何多余或缺失文件。

## Alternatives considered

- 改 `walkTree` 的遍历顺序：影响所有清单产物与既有摘要，代价远大于问题本身。
- 接受集合比较、忽略顺序：会掩盖真实的清单错序，且 `closure.files` 本身要求有序。

## Consequences

- `produce-inputs.sh --replace` 恢复通过；本次产出 `312` 个运行期文件、`43,535` 个 profile 文件。
- 打包输入的字节校验、摘要绑定与拒绝多余文件的语义均未放宽。
- 依赖闭包的链式缺口另行处理：`pnpm-lock` 中 `@types/hast`、`@types/unist` 等离线包缺失时，先在线预热同版本锁文件再离线生成。
