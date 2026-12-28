---
title: Wave D8.5 · Atelier 3.0 172/162 屏 Stitch 基线重封、全量像素/结构对账与 10 血管真接线闭环
doc_type: note
module: sage-shell
topic: wave-d85-atelier3-162-parity-and-wiring
status: implemented
created: 2026-12-28
updated: 2026-12-28
owner: self
source: human+ai
---

# Wave D8.5 · Atelier 3.0 172/162 屏 Stitch 基线重封、全量像素/结构对账与 10 血管真接线闭环

对应决策：[ADR-0729](../../../adr/ADR-0729.md)。前置基线：Wave D8（[ADR-0728](../../../adr/ADR-0728.md)）。设计规范：[DESIGN-3.0-ATELIER.md](../../../design/DESIGN-3.0-ATELIER.md)。

## Problem

Wave D8 收口后，线上 Stitch SageOS 项目（`projects/11167952065278097692`）扩展至 172 屏（162 App 屏，新增 `03d / 83b / A08g / A08h / 70b / 69b / 101b`）与 61,656 B 终版 Atelier 3.0 `designMd`，但仓内基线仍停留在 `165/155`；同时界面残留 `T05 x-large`（「按合格实扣」）与 `101b (1024×900)` 左栏 `412px` 输入条（「高阶参数 · 1」）两处微折行以及多余「已就绪」/原始连接器标识/`21` 套娃/机器腔偏差；此外 10 条核心前后端链路存在假按钮或本地状态未落真实 IPC/持久化（含 `70b` 探活、`69b` 持久锁屏与真机验出的 `isKnowledgeWriteOutcome` 拒收 503 + fail-open 绕过漏洞、`A10a` 转独立任务、DSH 5 闭环、`A18` 撤权刷新、`A08g/A08h` 业务卡路由）。

## Decision

1. **172/162 Stitch 基线与 `DESIGN.md` 原子升级**：原子落盘 172 份线上 HTML（165 更新 + 7 新增，0 幽灵文件），更新三份规格索引与无头 Ego Lite 重渲金标证据（172/172 PNG + pilot/app13 对比摘要），同步 `apps/sage-shell/DESIGN.md` 至 `3.0-atelier`（`design:lint` 0 error / 0 warning），补全 `web-harness` 全部 7 张新屏 1:1 可渲染映射并升级 `stitch-baseline-integrity.mjs` 与 `wave-m1/h2/m5/m6/u3` 分母锁至 `172/162`。
2. **162 屏 8 维像素/结构全量对账与视觉修平**：新增 `scripts/acceptance/audit-stitch-vs-sanbao-parity.mjs`（严格复用 `browser-executable.mjs` 仅使用 Ego Lite，零 Chrome、零新依赖），修平 `T05 x-large`（`按合格实扣` `42px/2L -> 21px/1L`）与 `101b (1024×900)` 输入条（`高阶参数 · 1` `44px/3L -> 28px/1L`），清零 59 屏多余「已就绪」、4 屏原始连接器标识泄漏、`21` 实线套娃、5 处机器腔文案与 `02` 模式解析问题，产出 20 组并排对照拼图并达成 `162/162 PASS`（`0 FAIL`）。
3. **10 大全栈血管补焊与真机 P0 根治**：
   - `70b`：新增主进程 `action:'test-draft'` 真实探活 IPC，不落盘草稿 Key，保存后零明文落盘并刷新 `70` 列表。
   - `69b`：新增 `src/main/security/workspace-lock-store.ts`（`0600` salted `scryptSync` + `timingSafeEqual`）；扩展 `app-service-verdicts.ts` 接纳 `workspace-lock` 保存回执与拒止码（消除 `admitLocalSystemWrite` 503）；客户端 `unlockWorkspace` 改为严格 fail-closed，并通过 `/.sage/state` 现有 `runtimeCapabilities.workspaceLock` 实现零额外 mount 请求水合（零回归通过全部 6 份存量单测）。
   - `A10a` / DSH 5 闭环 / `A18` / `48/48b/21` / `A08g/A08h` / `55b/16c` / `03d & 403` / Store V2：全部逐条焊通真实 IPC 与持久化并新增 `apps/sage-shell/test/product-app/wave-d85-fullstack-wiring-closure.spec.tsx`（`10/10 PASS`），静态路由严格保持 `106/106`。
4. **独立真机 Electron 全旅程复验**：通过 `agent-desktop 1.4.1`（隔离 `$SAGE_ROOT`，零 Chrome，零 `--headed`）跑穿首页→⌘K→双舞台(`1440/1024` 零折行)→`T05 x-large`(零折行)→`A01`→`48`→`70b`→`69b`(Esc 拦截 + 空口令拒止 + 正确口令真解锁)→`16c`，达成 `9/9 PASS` 并落盘 4 张真机截图。

## Alternatives considered

- 在 `use-desktop-account-and-lock.ts` 挂载时额外发一次 `POST /.sage/knowledge/bases` 水合锁态（否决：破坏 6 份存量单测的零多余首屏请求契约；改由 `/.sage/state` 投影零开销水合）。
- 对 `69b` 解锁在后端返回 `unavailable` 时保留 fail-open 回退（否决：真机实测暴露该分支会把 `503` 变成空口令绕过锁屏漏洞，必须严格 fail-closed）。

## Consequences

| 指标 | Wave D8.5 实测 | 门槛 |
| --- | --- | --- |
| `apps/sage-shell/lib/main/desktop-bundle.js` | `3,509,899 B`（payload `3,497,337 B`） | `<= 3,540,000 B`（硬顶 `3,650,000 B`） |
| `src/main/index.ts` / `styles-session.ts` / `desktop-composer.tsx` | `1431` / `223` / `559` 行 | `<= 1431` / `<= 223` / `<= 561` |
| `page.tsx` / `session-view.tsx` / `styles-overhaul.ts` / `desktop/` 最大文件 | `747` / `770` / `474` / `774` 行 | `<= 750` / `<= 790` / `<= 799` / `< 800` |
| `pnpm run design:lint` | `0 errors, 0 warnings`（56 colors, 57 components） | `0 errors, 0 warnings` |
| `audit-stitch-vs-sanbao-parity.mjs`（无头 Ego Lite） | `exit 0`（`162/162 PASS`，`T05-A13b = PASS`，`20/20` 拼图） | `162/162 PASS` |
| `wave-d85-fullstack-wiring-closure.spec.tsx` | `10/10 PASS` | `10/10 PASS` |
| `agent-desktop 1.4.1` 真机 Electron 全旅程 | `9/9 PASS`（`pageErrors = 0`，`trafficLightOverlaps = 0`，4 图） | `0 FAIL` |
| 20 份永久冻结锚点 / 静态路由 / `verify-pin` | `20/20 OK`（`0 B` diff） / `106/106` / `44/44` | `0 B` / `106/106` / `44/44` |
| Tier 2 完整 6 道串行门禁 | 本提交后在干净工作树上串行实跑验收 | `exit 0` 全绿 |

## Verification

- **合入后前置验收（提交前实测）**：
  - `pnpm --dir apps/sage-shell typecheck && pnpm --dir apps/sage-shell build`：`exit 0`，`desktop-bundle.js = 3,509,899 B`
  - `node scripts/acceptance/audit-stitch-vs-sanbao-parity.mjs`：`exit 0`，`162/162 PASS`，`T05-A13b = PASS`，`sheets = 20/20`
  - `agent-desktop 1.4.1` 真机 Electron 全旅程（`/private/tmp/sage-design-3-d85/d85-electron-journey-report.json`）：`exit 0`，`9/9 PASS`，`pageErrors = []`，`consoleErrors = []`，`trafficLightOverlaps = []`，4 张真机截图落盘 `/private/tmp/sage-design-3-d85/electron-live/`：
    - `d85-01-dual-stage-1024x900.png`（`1136×1012`，`199,695 B`，`52+412+560` 双舞台与输入条零折行）
    - `d85-02-t05-xlarge-1440x900.png`（`1552×1012`，`363,325 B`，`x-large` 动态字号零折行）
    - `d85-03-inbox-48-1440x900.png`（`1552×1012`，`246,813 B`，`48` List-Detail 审批台）
    - `d85-04-lock-69b-1440x900.png`（`1552×1012`，`390,858 B`，`69b` `z-80` 锁屏拦截 `Esc` 与空口令拒止）
- **Tier 2 完整 6 道串行门禁**：本提交入库后立即于干净工作树串行执行并回报真实退出码与读数。
