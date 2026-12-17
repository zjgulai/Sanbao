---
title: Sage 第 52 周开发执行计划：七维能力事实、用途就绪、接责交班、观察期未结义务与 Store 账户显式选择（2026-12-25 至 2026-12-31）
doc_type: workflow
module: sage-shell
topic: week-52-execution-plan
status: proposed
created: 2026-12-18
updated: 2026-12-18
owner: self
source: human+ai
---

# Sage 第 52 周开发执行计划（2026-12-25 至 2026-12-31）

- **前序回顾**：[第 51 周执行回顾](../notes/implemented/process/2026-12-18-week-51-retrospective.md)
- **受控决策**：[ADR-0679](../adr/ADR-0679.md)、[ADR-0681](../adr/ADR-0681.md)、[ADR-0682](../adr/ADR-0682.md)
- **前置基线**：`main` 已完成 `W51-T01`～`W51-T13`，`pnpm run gate`（`77/77`）与 `CI=1 pnpm run gate:full`（`78/78`）均 `EXIT=0`。

> [!IMPORTANT]
> 本文件为第 52 周计划草案，不构成直接编码授权。按 [ADR-0681](../adr/ADR-0681.md) D2/D3，每个进入编码的工作包必须先具备经独立验收方（李梁）签认 `PASS` 的 `DEV-00` 准入档案，且其记录的前置包已完成验收；制作与独立验收不得为同一人或同一会话。

---

## 1. 本周目标

1. **准入先行（DEV-00）**：推进 `WP-D08-10`、`WP-D08-01` 既有草案获签 `PASS`，并为 Wave-2 工作包 `WP-D03-03`、`WP-D03-07`、`WP-D03-11` 补齐 `DEV-00` 准入档案并完成独立签认。
2. **能力与事项治理闭环**：在隔离合成 fixture 下依次实现 `WP-D08-10`（能力登记七维独立布尔事实）、`WP-D03-07`（按用途就绪检查）、`WP-D03-11`（按范围接责与交班续接）、`WP-D03-03`（事项观察期止日、带未结义务结案、全部结清与受控重开）。
3. **Store 桌面账户选择与旧分支核对**：按 [ADR-0679](../adr/ADR-0679.md) D2 在 `main` 与桌面设置/工作流入口落地会话级显式个人计费账户选择（切换时清理缓存与投影），并按 `ADR-0679` D3 对照已可见的 `origin/feat/store-workflows` 三个业务提交完成能力逐项核对台账。

---

## 2. 原子票据拆分与依赖顺序

| 票据 | 工作包 / 主题 | 前置条件 | 核心交付与判据 |
| --- | --- | --- | --- |
| `W52-T00` | Wave-2 三包 `DEV-00` 档案与准入签认 | `W51-T06` 已入库 | 新增 `docs/evidence/dev-00/WP-D03-03.md`、`WP-D03-07.md`、`WP-D03-11.md`；连同 `WP-D08-10.md`、`WP-D08-01.md` 获李梁签认 `PASS` 后方可启动对应编码票。 |
| `W52-T01` | `WP-D08-10` 能力登记七维独立事实 | `WP-D08-10` `DEV-00` PASS | 在 `apps/sage-shell/src/security/capability-registry.ts` 旁扩展 `CapabilityFactRecord`（7 个独立布尔事实，禁止折叠为单一 `approved` 状态）；未满足目标动作所需事实集合时返回具名拒因；Red→Green→变异。 |
| `W52-T02` | `WP-D03-07` 按用途就绪检查 | `W52-T01`、`WP-D03-07` `DEV-00` PASS | 扩展 `DependencyRef` 的静态 `ready/blocked/unknown` 为绑定具体操作用途（`purpose`）的就绪核验：同一资源对「只读草稿」就绪不代表对「受控执行」就绪；缺用途核验或用途失配 fail-closed。 |
| `W52-T03` | `WP-D03-11` 按范围接责与跨时区交班 | `WP-D03-01` 已完成、`WP-D03-11` `DEV-00` PASS | 在事项事件流新增显式接责与交班事件（记录交出人、接责人、责任范围摘要、未决阻塞项与时间戳，只追加不覆盖历史 `responsibleParty`）；未完成显式接责前非当前主责动作判 `receipt-authority` 拒绝。 |
| `W52-T04` | `WP-D03-03` 观察期、未结义务与受控重开 | `WP-D03-02` 已完成（`1fc258967`）、`WP-D03-03` `DEV-00` PASS | 承接 [ADR-0682](../adr/ADR-0682.md) D4 延后项：为 `delivered-observing` 引入显式观察期止日（`observationEndsAt`）、未结义务列表（`obligations`），支持 `closed-with-obligations` → `fully-settled` 以及带原因码与新修订绑定的受控 `reopened`；新事件使用 `eventSchemaVersion: 2`，保持 SQL 表结构零改动。 |
| `W52-T05` | Store 桌面显式个人账户选择 UI（`ADR-0679` D2） | `W51-T12` 已完成（`1a5f40d89`） | 在 `main` 商务会话层维护用户显式选定的个人 `accountId`（渲染层只读展示候选个人账户并发起受控选择命令，不持有 bearer token）；切换账户时清空 Store/治理客户端缓存与投影；当存在多个 `personal` 账户且未选定时，由 `store-account-selection-required` 引导用户在桌面端显式选定后重试。 |
| `W52-T06` | `origin/feat/store-workflows` 能力逐项核对（`ADR-0679` D3） | 只读核对，不直接合并 | 逐项核对 `21d21e809`（D5.1–D5.3 工作流页）、`1c28e66ea`（D5.4 会话内报价/运行/交付/申诉卡片）、`e9f9e6865`（D5.5–D5.6 进行中页 Store 运行与设置页 Credits）的能力清单与本仓 `/.sage/cloud-commerce` 唯一通路的差距，输出 W2/W3 接线规格；严禁引入第二 `/.sage/store` 路由或 `src/main/store/` 客户端（`ADR-0679` D7）。 |
| `W52-T07` | 联合验收、`CI=1 pnpm run gate:full` 与第 52 周回顾 | `W52-T01`～`T06` | `pnpm run gate` 与 `CI=1 pnpm run gate:full` 均 `EXIT=0`；独立验收签认落盘；输出周回顾与第 53 周计划。 |

---

## 3. 首动作与验证命令

1. **首动作**：完成 `W52-T00` 的 3 份新增 `DEV-00` 档案草稿并核对文档链接门禁：
   ```bash
   pnpm run gate
   ```
2. **编码票通用验收命令**（遵循 `P-93` 官方 Electron 测试入口）：
   ```bash
   cd apps/sage-shell && pnpm typecheck && node scripts/test.mjs run <target-spec>
   CI=1 pnpm run gate:full
   ```

---

## 4. 边界与不做事项

- 不开放真实扣费、外部平台经营写或真实客户数据处理；全部测试继续使用临时 `0700` 根与合成 fixture，费用上限 `0`。
- 不直接 `git merge` `origin/feat/store-workflows`。
- 在 `Sage-Native-soul` 未冻结 `SCN-001`～`SCN-020` 映射数据前，不启动 `WP-D04-04` 编码；在 `Sage-2.0` 未上线只读目录投影 API（S-19）前，不启动 `WP-ST-DISCOVERY` 桌面动态目录切换。
