---
title: Option C · 专家头像与 Noto Sans SC 字体包体瘦身与 3.6MB 预算硬门禁恢复记录
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-03
updated: 2026-12-03
---

# Option C · 专家头像与 Noto Sans SC 字体包体瘦身与 3.6MB 预算硬门禁恢复记录

- 对应决策：[ADR-0608](../../../adr/ADR-0608.md)（承接 [ADR-0599](../../../adr/ADR-0599.md) D3、[ADR-0607](../../../adr/ADR-0607.md) 与用户后置包体优化裁决）
- 关联规划：[统一交付统筹路线图](../../../plans/2026-12-01-sage-unified-delivery-orchestration.md)

## Problem

1. 至 Wave 2F 第二批（`7fc070ac1`）完成全部 Wave 2E 与 Wave 2F 票据后，`apps/sage-shell/lib/main/desktop-bundle.js` 实测总大小为 **`5,611,505` 字节**：
   - 渲染器 JS（`SAGE_DESKTOP_BUNDLE`）：`2,078,081` B（`37.0%`）
   - 53 位专家头像（`SAGE_EXPERT_AVATARS`，`512×512` WebP）：`697,545` B（`12.4%`，原始文件合计 `520,882` B）
   - 内嵌字体（`SAGE_FONT_FILES`，`manrope-var.woff2` + 完整 `100..900` 字重 `noto-sans-sc-var.woff2`）：`2,756,836` B（`49.1%`，原始字体分别 `24,836` B 与 `2,042,728` B）
2. 媒体资源（头像 + 字体）合计占整包 **`61.6%`**，且原 `5,495,000` B 预算门禁自 `ADR-0599` 暂缓后尚未恢复。
3. 源码核查证实：
   - 全桌面头像最大 CSS 渲染框为 `.sg-avatar--128`（`128×128` CSS px，2× Retina 下仅需 `256×256` 像素）。
   - 正文、控件与表单已按 `ADR-0575` D3 默认走系统字体栈，内嵌品牌字体 `SAGE_BRAND_FONT_FAMILY` 仅用于 `.home-hero-title` 与 `.first-run-tagline` 两处 `font-weight: 600` 展示标题。

## Decision

1. **53 张专家头像降至 `256×256` WebP**：
   - 将 [assets/experts/avatars](../../../../assets/experts/avatars) 下全部 53 张 `list-64.webp` 用 `cwebp -resize 256 256 -q 78 -m 6` 原地无符号链接覆盖优化，全部通过 `sips` `256×256` 校验与 `RIFF...WEBP` 魔数校验：原始合计由 `520,882` B 降至 **`226,712` B**（最小 `3,492` B、最大 `5,400` B、均值 `4,278` B）。
   - 在 [renderer-assets.mjs](../../../../scripts/experts/renderer-assets.mjs#L112) 将单头像硬上限由 `128 * 1024` 收紧至 `16 * 1024`（`16 KiB`），并更新 [expert-assets.spec.ts](../../../../apps/sage-shell/test/expert-assets.spec.ts#L32)。
2. **`Noto Sans SC` 实例化为 `wght=600` 并保留全 GB2312 一级字库及品牌文案**：
   - 保持 `manrope-var.woff2`（`24,836` B）与两份 `OFL` 许可证原文不变。
   - 使用 `fontTools` + `brotli` 从原 `noto-sans-sc-var.woff2`（`7,465` 字符 / `100..900` 可变轴 / `2,042,728` B）构建静态字重 `wght=600` 子集 [noto-sans-sc-600.woff2](../../../../assets/fonts/noto-sans-sc-600.woff2)：包含完整 GB2312 一级常用简体汉字（`3,755` 字）、两处品牌文案、基础 ASCII、中文/全角标点等合计 **`4,057` 个码位**；不含全部产品/专家字符（例如 `時`、`→`、`⌘` 不在 cmap），并裁去未用的竖排表（`vhea`/`vmtx`/`BASE`），实测原始大小降至 **`577,208` B**（校验 `wOF2` 魔数通过），删除旧 `noto-sans-sc-var.woff2`。
   - 同步更新 [font-assets.mjs](../../../../scripts/fonts/font-assets.mjs)（`EXPECTED_FONTS` 指向 `/assets/fonts/noto-sans-sc-600.woff2`，`MAX_FONT_BYTES` 从 `4 MiB` 收紧为 `700 KiB`）与 [fonts.ts](../../../../apps/sage-shell/src/product/fonts.ts)（`font-weight:600`、`src:url(/assets/fonts/noto-sans-sc-600.woff2)`）。
3. **恢复 `3,600,000` B（`3.6 MB`）构建期与测试期硬预算门禁**：
   - 在 [build-renderer.mjs](../../../../apps/sage-shell/scripts/build-renderer.mjs) 恢复 `MAX_DESKTOP_BUNDLE_BYTES = 3_600_000`（超限即抛错拒写产物），在 [paper-tiger-waves-01-to-68.ts](../../../../apps/sage-shell/test/support/paper-tiger-waves-01-to-68.ts) 恢复 `expect(bundleBytes).toBeLessThanOrEqual(3_600_000)`，并在 [desktop-entry.spec.ts](../../../../apps/sage-shell/test/desktop-entry.spec.ts) 新增 `/assets/fonts/*` 分发、Content-Type 与 404/405 校验测试，同步更新 [DESIGN.md](../../../../apps/sage-shell/DESIGN.md)。

| 统计项 | 瘦身前（`7fc070ac1`） | 瘦身后（Option C） | 净变化 |
| --- | --- | --- | --- |
| `desktop-bundle.js` 总字节 | `5,611,505` B | **`3,265,249` B** | **`-2,346,256` B（`-41.8%`）** |
| 渲染器 JS（`SAGE_DESKTOP_BUNDLE`） | `2,078,081` B（`37.0%`） | `2,078,077` B（`63.6%`） | `-4` B |
| 专家头像（`SAGE_EXPERT_AVATARS`） | `697,545` B（`12.4%`） | **`305,321` B（`9.4%`）** | **`-392,224` B（`-56.2%`）** |
| 内嵌字体（`SAGE_FONT_FILES`） | `2,756,836` B（`49.1%`） | **`802,808` B（`24.6%`）** | **`-1,954,028` B（`-70.9%`）** |
| 媒体合计占比（`avatars + fonts`） | `61.6%` | **`33.9%`** | `-27.6 pp` |

## Alternatives considered

- **直接删去 `Noto Sans SC` 仅依赖系统字体回退**：会违反 `ADR-0469` / `ADR-0575` 关于品牌位字体资产和跨平台视觉一致性的合同（尤其 Windows/无完整中文字体回退环境）；采用 GB2312 一级字库及品牌文案的静态 `600` 子集保留主要离线展示字形。
- **头像降至 `128×128` 极限尺寸**：在 2× Retina 下 `.sg-avatar--128`（`128×128` CSS px）无法保持视网膜 2× 物理像素锐度，故选择恰好匹配 2× Retina 上限的 `256×256`（仅占 `305 KB` base64）。
- **继续保留 `100..900` 全变量字重轴**：原施工记录称可变轴额外约 `280 KB`，本轮未重建复核该差值。品牌位只需 `600`；静态子集保留两处品牌文案，但不能据此承诺所有平台零视觉退化。

## Consequences

- `desktop-bundle.js` 恢复硬上限 `3,600,000` B，相对实测 `3,265,249` B 保留约 `335 KB` 安全演进余量，同时通过 `16 KiB/头像` 与 `700 KiB/字体` 上限阻止未来误塞未经优化的媒体资产回流。
- `Noto Sans SC` 生僻字（超出 4,057 码位）由 `SAGE_BRAND_FONT_FAMILY` 自动回退至系统 `"PingFang SC"` / `"Microsoft YaHei"`，功能完整不受影响。
- 本批原记录提前写入全门禁通过，接手时没有完整证据。当前验证结果见下；既有头像与字体字节未重压缩。

## Verification

### 2026-12-03 接力复验

- 首次完整 `pnpm run gate:full`：`66/67`，退出码 `1`。`sage-shell-quality` 的事件库进程用例和专家窗口用例失败；typecheck/build 及其余门禁通过，idle `productFrames=0`。日志：`tmp/outputs/sage-handoff-gate-20261203-okX68f/gate-full.log`。
- 事件库定向复跑：`business-matter-event-store-process.spec.ts` `20/20` 通过，`3.71s`。首次失败根因尚未证实；未修改存储实现或加重试。
- 专家窗口 Red：`Timed out: all avatar decodes`。探针仍等待 512 像素，实际资源为 256；修正宽高断言后 Green `1/1`，`10.90s`，并生成亮暗 × 1280/320 四张实窗截图。该显示探针不连接 Host/模型/业务数据。
- 资产 Red：新增宽、高、截断三项负例在旧 checker 下均失败；加入 WebP 尺寸判据后通过。
- 预算接缝测试先 Red（导出缺失），后与资产、HTTP 字体分发、census、CSS 压缩合跑 Green：`5/5` 文件、`121/121` 用例，`2.41s`。测试覆盖恰好 3,600,000 B、超限 ASCII/多字节、拒写保留旧产物及不创建目标目录。
- 后续补验：VP8L/VP8X 容器尺寸用例与上述定向合跑 `5/5` 文件、`123/123` 通过（`2.39s`）；品牌字体真实加载与专家窗口探针 `1/1` 通过（`13.14s`），保留首页与四张专家页截图。预算 guard 在内存隔离变异中被移除后，超限拒写断言按预期变红，未修改共享源码。最终标准门禁见本节末；定向通过不替代全门禁。
- 字体二进制复核：`OS/2.usWeightClass=600`、无 `fvar/gvar`、cmap `4,057`；两行品牌标题及四段问候语全部覆盖。`時`、`→`、`⌘` 依赖系统回退，不宣称全 UI 字集覆盖。
- 独立审查发现 VP8X 仅含画布头也会通过。新增 canvas-only Red 后，checker 改为要求图像 chunk、完整边界及画布/图像尺寸一致；成功样本使用完整 VP8L 数据。真实窗口逐图 `img.decode()`，不以头部尺寸代替解码。修复后资产/预算与窗口定向均通过。
- 全量单元测试曾通过 `432/432` 文件、`4,374 passed | 1 skipped`（`63.34s`）；之后补了上述空容器与自洽长度截断负例，最终结果由下一轮标准 gate 核对。
- **最终标准门禁**：`pnpm run gate:full` `67/67` 通过，退出码 `0`；objects `1389/1389`，skipped `0`，failed `0`。`sage-shell-quality` 包含 typecheck、build、全量单元与 Electron 分段；idle `productFrames=0`（60s）。完整输出在 `tmp/outputs/sage-optionc-recheck-20261203-qcyqCo/gate-full-fixed.log`，退出码在同目录 `gate-full-fixed.exit`。
- 门禁期间 4,848 个受检源码/资产文件摘要未变，未新增受检文件；bundle 仍为 `3,265,249` B。随后只更新本 Note 与统筹表的结果记录，并单独复验文档门禁。
- `sage-release-worktree-clean` 不在 full 射程，未运行 strict。当前仍为 dirty 工作树，不是干净发布基线。replay `16/20` 与旧基线一致，不等于模型全通过。
- 事件库首次失败在定向、全量单元和最终门禁中未再现；根因仍未证实，不能标为已修复或负载假红。
- 本轮定向日志及截图：`tmp/outputs/sage-optionc-recheck-20261203-qcyqCo/`。未运行签名、公证、DMG 或跨平台验收。

### 再生成与来源边界

- 压缩前资源可从 `7fc070ac1` 的 `assets/experts/avatars/` 和 `assets/fonts/noto-sans-sc-var.woff2` 提取到独立临时目录。不得重复压缩本次已损耗的 WebP。
- 头像已记录配方为 `cwebp -resize 256 256 -q 78 -m 6`。本机当前工具为 libwebp `1.6.0`，不是原执行工具版本的证明。
- 字体原配方仅记录 fontTools + brotli、wght=600、字符子集和竖排表移除；原工具版本及精确字符提取命令未留存。本轮未安装字体工具、未伪造可重现承诺。现有二进制是受检构建输入；再次生成前须补齐工具版本与字符清单并重新验收。
