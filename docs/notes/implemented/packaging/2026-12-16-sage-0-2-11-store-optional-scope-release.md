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

待回填：冻结源提交、门禁结果、构建命令、签名与公证 submission、DMG-06 验收、根归属矩阵、产物 SHA-256、证据晋级与发布结果。
