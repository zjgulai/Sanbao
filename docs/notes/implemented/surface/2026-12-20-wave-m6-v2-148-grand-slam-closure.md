---
title: Wave M6：SageOS_APP_V2.0（148 App 屏）全矩阵终审闭环、82 剧本脱敏扫频与离线众测包导出契约
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-20
updated: 2026-12-20
adr: ADR-0697
---

# Wave M6：`SageOS_APP_V2.0`（`148` App 屏）全矩阵终审闭环、`82` 剧本脱敏扫频与离线众测包导出契约

关联决策：[ADR-0697](../../../adr/ADR-0697.md)

## Problem

1. Wave M1–M5（`ADR-0692..0696`）已在本地 `main`（至 `7eef9f3f6`）完成全部 6 层能力、视觉精修与 `--use-mock-keychain` 隔离空闲帧探针（`productFrames=0`），但尚缺一份面向 `SageOS_APP_V2.0` 全部 `148` 张 `App端` 屏、`10×4×3 = 120` 组合矩阵与全部 `82` 套 Web Harness 剧本的统一终审验收规范。
2. 现有主计划文档（`docs/plans/2026-12-19-sageos-app-v2-mece-6wave-master-plan.md`）仍停留在 `Wave M1` 完成态，波次归属与实际落地决策（`ADR-0692..0697`）及提交哈希不一致。
3. 离线众测静态包导出（`build-web-harness.mjs --lock-offline`）与签收清单需要明确诚实口径：不得在 `verifier` 实际跑完前预填或虚构测试通过数与压缩包 SHA-256。

## Decision

1. **终审覆盖与矩阵验收契约**：基于基线 `7eef9f3f6` 在分支 `feat/m6-v2-148-grand-slam-closure` 落地独立测试文件 `apps/sage-shell/test/wave-m6-v2-148-grand-slam-matrix.spec.ts`（零生产代码修改），包含三项核验：
   - **`148/148` 覆盖索引与基准 PNG 在线路由校验**：核对 `docs/specs/stitch-27-app125-coverage-map.json`（`148/148`）、`stitch-v2-screens.ts`、`HARNESS_SCENARIO_IDS`（`82` 套预设）及本地基准 PNG 文件完整性，并验证运行态 Web Harness 的全部 `148` 条基准 PNG 路由均返回 `HTTP 200`。
   - **`10×4×3 = 120` 无头 Chrome 视觉矩阵**：遍历 `5` 主题 × `2` 明暗 × `4` 字号 × `3` 视口（`1440×900`、`1024×900`、`800×900`），校验零横向溢出、顶栏 `40..44px @ y <= 2`、侧栏 `255..257px` / `51..53px`、`800px` 按钮中文 `title`/`aria-label`、`x-large` 单行按钮 `>= 36px` 无裁切及禁用按钮 `opacity === '1'`。
   - **`82` 套预设全量扫频（`hud=hidden`, `1440×900`）**：校验零 `console.error`、零 `pageerror`、零外部网络请求，以及 `#sage-desktop-root` 可见文本零命中 `gate-ui-terminology.mjs` 全部 `18` 条 `D04_05_FORBIDDEN_RULES` 与 `A3` `FORBIDDEN_TERMS`、内部实现标识符、本机用户绝对路径模式与已退役幽灵人名。
2. **离线众测包导出契约**：复用 `apps/sage-shell/scripts/build-web-harness.mjs --lock-offline` 生成纯离线静态包（无 `.map`、无外链、默认不打包基准 PNG）与签收清单；精确体积、文件数、压缩包 SHA-256 及终跑读数留待 `verifier` 验收阶段实测盖章。
3. **主计划与 ADR 账本对齐**：同步更新 `docs/adr/README.md`、`docs/adr/decisions.json`（由 `node scripts/gates/adr-agent-records.mjs --write` 生成）与 [六波次主计划](../../../plans/2026-12-19-sageos-app-v2-mece-6wave-master-plan.md)，完整登记 `ADR-0692..0697` 真实提交哈希、Wave M5 Phase A 视觉精修及 `--use-mock-keychain` 探针隔离守卫（`ef19bce37` / `7eef9f3f6`），并诚实标明 Wave M6 终跑待盖章状态。

## Alternatives considered

- **在文档落盘时预填 `120/120`、`82/82` 实测通过结论或众测包 SHA-256**：否决。提交本 Note 时终跑与打包尚未执行，预填数字违背实证原则。
- **在 Wave M6 终审期间修改生产代码以规避断言**：否决。终审必须锁定 `7eef9f3f6` 产品基线，任何新缺陷须另起修复提交并重跑全套门禁。

## Consequences

- `ADR-0692..0697` 与 `docs/plans/2026-12-19-sageos-app-v2-mece-6wave-master-plan.md` 口径完全统一，无悬空链接、无本机绝对路径、无虚构读数。
- 冻结清单 `2026-11-26-billing-accounts-*.json`、`packaging-sage/product.json`、`apps/sage-shell/DESIGN.md`、`src/main/index.ts` 与 `106` 路由分母零变更，且未执行 `git push`。
- 后续待 `verifier` 合并执行 `wave-m6-v2-148-grand-slam-matrix.spec.ts`、`pnpm run test:gate`、`pnpm run gate:strict` 及 `--lock-offline` 离线众测包导出后，在终局回执中回填精确测试计数与压缩包 SHA-256。

## Wave M6.1 补遗：148/148 零借壳真态映射与五大地标实测

- 契约与实现（分支 `feat/m6-1-true-148-screen-state-and-landmark-parity`，基线 `a35ac6d39`）：
  1. `docs/specs/stitch-27-app125-coverage-map.json` 与 `apps/sage-shell/src/web-harness/stitch-v2-screen-states.ts` 实现 `148/148` 唯一 `(scenario, page, theme, colorMode, scale, viewport)` 元组（`0` 借壳占位，`146` 套剧本，`01b`/`A01b` 解耦，`A16` 归位 `扩展`，`A04`/`98-S5`/`101` 锁定 `1024×900`，`104–110` 锁定 `800×900`）；`HarnessOnionSkinControls` 下拉选择 `refScreen` 时自动同步全部 6 项状态字段。
  2. 真实产品组件精修：`01` 登录卡 `420px/14px` 与 `Sage v0.2.11` 落款、`01b` 安全门控 `560px/14px`、`02` 首次引导 `680px/14px`、`83` 四态 `StatePanel` 卡片、`26` 全局搜索 `680px`、`56` 自动化弹窗 `580px` 内部滚动、`A09` 申诉弹窗 `460px`、`65` 加购弹窗 `460px`、`82` 确认弹窗 `460px`、`A10a` 侧聊抽屉 `400px` 贴右；同步清除 `A04b` 斜杠菜单 `A3:Harness`（主命令改为 `/selfcheck`，兼容旧 `/harness`）与 `task-templates-modal.tsx` 最后 6 处幽灵人名，并修复 `T05` `writeSessionWindowBag` `x-large` 保持。
  3. `wave-m1` 包体积基线由 M1 快照 `3,159,509` B 校准至 `<= 3,180,000` B（实编文件 `3,162,858` B，bundle `3,151,470` B，仍低于 `3.60 MB` 硬顶约 `437 KB`）。
- 实测读数（`671228ae8`）：`wave-m1` `4/4`、`wave-m6` `4/4`（`coverage=148/148 pngRoutes=148/148 matrix=120/120 disabledChecked=1 presets=146/146`；`M61_LANDMARK_SUMMARY total=148/148 noSidebar=4/4 drawers=19/19 modals=10/10 dark=16/16 themeRadius=10/10 settings=23/23`）。终审 4 门禁与重打包离线众测包将在本补遗提交后由 `m61-verifier` 实跑盖章。
