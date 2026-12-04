---
title: BR-76/77/78 实现切片：维护事务、回退兼容与激活装配
doc_type: architecture
module: security
topic: migration-rollback-activation
status: implemented
created: 2026-12-03
updated: 2026-12-03
owner: self
source: human+ai
---

# BR-76/77/78 实现切片：维护事务、回退兼容与激活装配

- 对应决策：[ADR-0543](../../../adr/ADR-0543.md)
- 票据：[BR-76](../../../plans/2026-11-26-sage-root-ownership-tickets.md)、[BR-77](../../../plans/2026-11-26-sage-root-ownership-tickets.md)、[BR-78](../../../plans/2026-11-26-sage-root-ownership-tickets.md)
- 授权：用户 2026-12-03 授权 BR-67–78 实施

## Problem

根守卫剩余三项没有实现：映射删除的顺序与残留语义、官方回退目标的守卫兼容判据、以及把已完成的分类/锁/owner 组件按固定顺序装配成激活计划。缺少它们时，删除可能先清密文留下无主根，回退可能落到不理解归属记录的旧版本，激活可能凭不完整证据打开业务根。

## Decision

1. **BR-76 `shell/root-migration.ts`**：`planMappingDeletion` 固定先写不含原始主体的锁定记录、再清密文；同 revision 重入幂等，且只补剩余步骤；密文已清但锁定记录缺失 → `recovery-required`，不补写记录（可能掩盖篡改）。`decideControlledRecovery` 要求同时持有根锁与独立于备份的归属证明。
2. **BR-77 `shell/rollback-guard.ts`**：`decideRollbackTarget` 只在目标声明读取 `root-owner` 记录且持有根独占时判 `compatible`；版本 marker 不构成证据；缺失项逐个具名返回。
3. **BR-78 `shell/root-activation.ts`**：`planRootActivation` 只装配已实现决策，顺序固定为 `acquire-lock → require-owner-or-bind → activate-eligibility`；`migration-required`、`mixed`、`invalid` owner、以及无有效 owner 的非空旧根一律具名拒绝。模块不含临时放行开关，也不回退旧无守卫路径。

## Alternatives considered

- **先删密文再补锁定记录**：间隙内产生无 owner 的非空根，正是规格 §6.2 禁止的顺序，否决。
- **用版本号或 marker 判断回退兼容**：旧二进制不读 marker，marker 可能被伪造，否决。
- **激活时按目录名或「看起来是 Sage 根」猜归属**：违反 BR-67「不按目录名猜」，否决。

## Consequences

- 正面：三项契约各有正反例（定向 `6/6`），删除顺序、回退拒绝与激活拒绝都可单元验证。
- 代价：三模块均为纯决策切片，尚未接入真实维护入口、`safe-mode` 与启动序列。
- 未覆盖：真实迁移操作批准、签名 App 上的回退演练、启动装配接线、组合 E2E、`gate:full`。票保持 blocked。

## 追加：启动取锁接线（2026-12-03，用户授权后）

- 新增 `shell/root-lock-startup.ts`：`acquireStartupLock` 在业务装配前取 canonical 根锁；被占或残留时返回具名问题与锁文件路径。
- `main/index.ts` 在 `app.whenReady()` 后、`main()` 前取锁；失败弹窗后 `app.exit(2)`。应用只按 quit 路径释放（`releaseStartupLock`）；启动失败也释放，因为业务尚未激活。
- 规格要求的残留锁手动恢复：只拒绝并提示，不自动删锁（用户 2026-12-03 裁决）。
- 未接：owner 记录闸门。现有数据根没有 `root-owner.json`，此时强制会拒绝所有现存安装；该闸门随迁移 UX 切片接入。
- 定向 `root-lock` `7/7`（新增持有/释放与残留拒绝两例）。

## 追加：本地设备归属绑定（2026-12-03，用户裁决）

- 新增 `shell/root-owner-bootstrap.ts`：正式根首次启动写入 `root-owner.json`，身份为本地设备（`device:<uuid>`，只落 OS 密文）。
- 不可读或 mixed 记录 refuse 并保持字节不变；不覆盖、不猜。
- 签名打包版无 OS 密封即 refuse；未签名开发版记为 `deferred`，避免拒绝每次启动。
- 模式由根决定：有效 trial marker 写 `mode: trial`，否则 `formal`；已有记录模式不同即拒绝（`root-mixed-state`），不静默接受。
- 定向 `root-owner-bootstrap` `4/4`；`desktop-send` 探针复跑通过（首轮红因 trial 根被按 formal 写入）。
- 未接：跨设备迁移与显式升级路径（BR-76 维护入口）、登出后重开生命周期。
