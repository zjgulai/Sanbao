---
title: 视觉对比器 v2：退出码契约、阳性对照与平坦区分母
doc_type: architecture
module: architecture
topic: visual-fidelity-comparator-v2
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
source: human+ai
---

# 视觉对比器 v2：退出码契约、阳性对照与平坦区分母

- 同族记录：[P06 外观视觉签字](../surface/2026-10-21-p06-appearance-visual-signoff.md)——v1 的阴性对照同样 16/16 = 1.000，被判为「无区分度，不作为通过依据」
- 同族前科：[复发故障总账](../../../pitfalls-playbook.md) P-02（仪器假绿）
- 门禁：`gate:visual-fidelity-selftest`

## Problem

`scripts/visual-fidelity/compare.mjs` v1 有六个缺陷，每一个都能让「看起来一致」与「真的一致」长得一样：

1. **无条件 `process.exit(0)`** —— 它是读数器，不是判据。ratio 为 0 也退 0。
2. **无阈值判定** —— `alignmentRatio` 算出来没有任何 pass/fail 概念。
3. **尺寸不符照比** —— 1440×900 与 1280×800 按比例切格，位移被「归一化」掉。
4. **丢 alpha** —— 半透明遮罩与禁用态不可见，而 `gate:craft-27` 正守禁用态 opacity。
5. **平坦区当分母** —— 16 格全是深灰也拿 1.000。仓内已存证据
   `assets/sage-reference/screenshots/2026-10-21-p06-appearance/sage-appearance-compare-20261021.json`
   就是这个形态（16/16 = 1.000）。
6. **无阳性对照** —— 仪器无法自证有区分力；签字记录已写明「阴性对照得 1.000，不作为通过依据」。

结论：**一台没有区分力的仪器，它的绿不能证明任何东西**——不管 ratio 多高。

## Decision

1. **D1（退出码即契约）**：pass→0 / fail→1 / invalid→2。v1 的无条件 `exit(0)` 删除。
2. **D2（输入门 fail-closed）**：尺寸必须严格相等；bitDepth=8、colorType∈{2,6}、interlace=0、compression=0、filter 合法；不满足一律 invalid（2），不猜着解。
3. **D3（alpha 参与量化）**：主色键从 `r.g.b` 扩成 `r.g.b.a`（均 16 级量化），半透明与不透明不再混为一谈。
4. **D4（平坦格不计入分母）**：`dominantShare > 0.98` 的格标 `flatRegion` 并从分母排除。全平坦时 ratio = `null`（「没有可比对象」），**不是 1.000**——后者是「一致」，两者不能混同。
5. **D5（方向性边缘密度）**：边缘密度分水平/垂直两路。布局位移主要改变边缘的方向分布，只比总量的仪器看不见。
6. **D6（阳性对照自检）**：每次运行必须同时比一张「同尺寸、已知不同」的对照图。若对照的 ratio **不低于**本次 ratio，本次结果记 `invalid` 并退 2——本次高分只是分辨率不足的假象，仪器无区分力。
7. **D7（纯函数核心与 CLI 壳分离）**：`compare-core.mjs` 只放解码/采样/比较纯函数（可单测），`compare.mjs` 只做参数解析、IO 与退出码。测试直接造 RGBA 像素 Buffer 测纯函数，不经 PNG 编解码——避免把「测试夹具的编码器 bug」误当成「判据缺陷」。
8. **D8（证据 schema）**：JSON 输出声明 `schema: sage.visual-fidelity.compare.v2`，并带 `screenId` 之外的完整口径：`grid`、`threshold`、`regionsScored/regionsMatched/regionsFlat`、`alignmentRatio`、`control.alignmentRatio`、`verdict`。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| 保留 v1，只在调用方加阈值判断 | 否决。v1 无条件 exit 0 且丢 alpha、把平坦区算进分母；在调用方加阈值救不了这些根因。 |
| 复用 `scripts/lib/sage-png.mjs` 的解码器 | 否决（本票）。它只返回统计（不返回像素），且被 `generate-sage-assets.mjs` 消费；扩它会影响既有资产生成门禁。本票在 `visual-fidelity/` 内建独立严格解码器，边界更干净。 |
| 只在 CI 里跑一次阳性对照 | 否决。仪器有无区分力是**每次运行**都要自证的事；只在 CI 跑一次，本地解读仍可能拿假绿当结论。 |
| 用测试夹具自带的 PNG 编码器造图 | 否决（实施中发现）。第一版测试自制编码器有 bug，导致纯函数测试连带失败——把「夹具 bug」误读成「判据缺陷」。改为直接造像素 Buffer，PNG 解码另用仓内真实截图验证。 |
| 把 `visual-fidelity-selftest` 只加进 `CHECKS` | 否决。`gate-scope.test.mjs` 的 `REQUIRED_SAGE_CHECKS` 用 `deepEqual` 比对**顺序**，漏第三处 CI 直接红。 |

## Consequences

- `gate:visual-fidelity-selftest` 进入 `scripts/gate.mjs` 的 `CHECKS`、`SAGE_CHECK_NAMES` 与 `scripts/gate-scope.test.mjs` 的 `REQUIRED_SAGE_CHECKS` **三处**，次序与其他门禁一致。
- 13 条反向自测覆盖：同图绿、1 LSB 绿、纯色标 flat 且 ratio=null、换色红、粗采样位移红、alpha 红、尺寸/非 PNG/截断 invalid、缺对照 invalid、对照无区分力 invalid、真实 PNG 解码、方向性边缘、alpha 量化、平坦分母。
- **仍未做**：把 v2 接入逐屏视觉门禁（`stitch-visual-parity`）。本票只让仪器**有区分力**，不声称任何一屏「已验收」。按审计分层：L0 身份、L1 静态、L2 结构、L3 语义 token 可自动判；L4 几何半自动；L5 像素仅报警不作签字；L6 主观永远 pending，只能人签。**L2 的绿不能升级成 L5，L5 的绿不能升级成 L6。**
- **仍未做**：`docs/specs/stitch-27-viewport-manifest.json`。133 屏自声明视口不统一（7 种），且 HTML 自身只给高度、不给宽度；宽度需外部台账，未验证前不得钉进基线。
