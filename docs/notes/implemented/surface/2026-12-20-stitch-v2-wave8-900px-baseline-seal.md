---
title: Stitch SageOS_APP_V2.0 Wave 8 终局封印（158 份黄金 HTML 与 900px 基准 PNG）
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-20
updated: 2026-12-20
owner: self
source: human+ai
---

# Stitch `SageOS_APP_V2.0` Wave 8 终局封印（158 份黄金 HTML 与 `900px` 基准 PNG）

## Problem

Wave M1（`545090383`）封印的 Stitch `SageOS_APP_V2.0`（`11167952065278097692`）基线尚包含第 1–8 轮原位精修前的过期 HTML、`1440×1024 / 1280×1024 / 1440×1063` 混合视口元数据，以及旧 `DESIGN.md` 指纹（`7cda5ed814db1db4c8f66c86549a4ab6d8262a8aa6a0080ce21e78b38d9bda83`，`57560 B`）。`Onion-Skin` 叠图找茬器需要以完成 8 轮精修后的 `1440×900 / 1024×900 / 800×900` 定版原型作为唯一像素对比基准，同时不得提前改动 `apps/sage-shell/src/product/` 业务代码。

## Decision

1. 通过第 8 轮终局 X 光验真（`158` 节点零重影、`148/148` App 屏 HTML 内容级 `H=900` 达标且非元数据缺陷 `= 0`、Layer 8 网站端 `5/5` PASS）。线上元数据因 Stitch 后端跨批回弹仍有 `48` 张 App 屏与 `5` 张归档网站屏标记为 `1440×1024`（`1440×900=95`、`1024×900=3`、`800×900=7`），如实记录不隐瞒。
2. 将全部 `158` 份最新 V2 HTML 同步至 `assets/stitch-design-system/baseline/2.7/`，刷新 `docs/specs/stitch-27-baseline-index.json`（同步 `node_10394297870910960979` 新标题 `Prototype · SageOS 核心全景交互原型（桌面端 1440×900）`，记录 `tailwindConfig` 两个内联变体 `118` + `40` 与统一 `craftCss` `158/158`）与 `docs/specs/stitch-27-viewport-manifest.json`（`1440×900: 143`、`800×900: 7`、`1440×1024: 5` 网站归档、`1024×900: 3`，共 `4` 档视口）。
3. 更新 `DESIGN.md`（`assets/canvas_node_node_7051428679362049440`）新指纹 `a64622433aa7e0cce185032219ebeb2a6f324dc36dd64cca7b09ac63527f4740`（`57843 B`，frontmatter `colors:` 共 `50` 个语义令牌，全文 `54` 个独立 6 位 hex）至 `scripts/gates/stitch-baseline-integrity.mjs`、`docs/specs/stitch-27-app125-coverage-map.json` 与 `docs/specs/2026-12-12-stitch-27-surface-contract.json`。
4. 更新 `apps/sage-shell/src/web-harness/stitch-v2-screens.ts` 全部 `148` 屏尺寸至 `900px` 高度档，同步 `scripts/visual-fidelity/stitch-suites.mjs` 与 `apps/sage-shell/test/wave-m1-v2-baseline-and-onionskin.spec.ts` 合成 PNG 断言高度至 `900`。
5. 以本地无头 Chrome `--force` 全量重绘 `158` 张黄金 `900px` 基准 PNG（`tmp/stitch-baseline-27/`，`rendered: 158, failed: 0`），并重跑 `pilot`（5 屏）与 `app13`（13 屏）Electron 采样证据，清理过期 `1024/1063` 旧文件。

## Alternatives considered

- **保留旧 `1024/1063` 混合视口以迁就 Stitch 后端回弹元数据**：否决。148 张 App 屏 HTML 已全部锁死 `900px`，迁就回弹元数据会导致渲染 PNG 底部出现无意义留白或裁切错位。
- **跳过 `pilot/app13` 重跑**：否决。`stitch-visual-parity` 门禁强制绑定 `baseline-render-summary.json`、`viewport-manifest.json`、`stitch-suites.mjs` 与逐屏 compare PNG/JSON 的 sha256 与尺寸。

## Consequences

- 正面：`Sanbao` 仓内基线、`Onion-Skin` 叠图源与 T-09 对比套件全部切换至精修定版 `900px` 黄金基准，`apps/sage-shell/src/product/` 保持零改动。
- 边界：`contract.status` 仍全量维持 `pending`（`pilot/app13` `appPageMatch` 为 `page` / `approximate`，不构成状态级验收）；后续像素对齐与 `DS1-*` 状态机施工在 Wave M2–M6 按握手蓝图分批落地。
