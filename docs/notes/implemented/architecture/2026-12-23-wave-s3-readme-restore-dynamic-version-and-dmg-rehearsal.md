---
title: Wave S3-Desktop 动态版本单一真源、README 法医守卫与本机 DMG 彩排
doc_type: note
module: sage-shell
topic: wave-s3-readme-restore-dynamic-version-and-dmg-rehearsal
status: implemented
created: 2026-12-23
updated: 2026-12-23
owner: Sage
source: docs/adr/ADR-0706.md
---

# Wave S3-Desktop 动态版本单一真源、README 法医守卫与本机 DMG 彩排

## Problem

1. Wave S2 前置口径称根 `README.md` 被误截断 117 行。全 git 历史核查显示根 `README.md` 自 `69806403d` 起所有版本均为 212 行（最长版本），`81dd073b5` 与 `6193a99` 仅 4 行措辞差异，尾部完整；329 行文件实为 `packaging-sage/README.md`，未被截断。
2. `apps/sage-shell/src/` 的 `login-page.tsx`、`settings-profile-pane.tsx`、`desktop-protocol.ts` 回退字符串以及 `packaging-sage/scripts/lib.mjs`、`scripts/acceptance/root-ownership-matrix.mjs`、web-harness 夹具与 `wave-f8` 测试仍硬编码 `0.2.11`，下一波 `Wave S4` 升版（如 `0.3.0`/`0.2.12`）会出现旧版号残留或脚本炸雷。
3. 本波尚未实装构建并跑穿 `.dmg`、`-mac.zip` 与全尺寸更新包 SHA-256 热更新彩排。

## Decision

采用 [ADR-0706](../../../adr/ADR-0706.md)。

- 不虚构 117 行 README 章节；保留经验证的 212 行根 `README.md`，以持久化单测锁死关键章节、`>=200` 行基线、可达相对链接与内部代码 ID 卫生。
- 新增 `apps/sage-shell/src/product/shipped-version.ts` 作为桌面 UI 版本解析单一入口；构建脚本从 `packaging-sage/product.json` 注入 `__SAGE_PRODUCT_VERSION__`，主进程通过 `setDesktopDocumentAppVersion(app.getVersion())` 注入 `<meta name="sage-app-version">`；`login-page.tsx`、`settings-profile-pane.tsx` 与 web-harness 夹具移除 `0.2.11` 硬编码回退。
- `desktop-protocol.ts` 回退值由协议下限元组派生并导出 `resolveDefaultDesktopVersionFrom`；`packaging-sage/scripts/version-policy.mjs` 提供 `^\d+\.\d+\.\d+$` SemVer 校验，`lib.mjs` 改为校验 SemVer 而非写死 `0.2.11/1`；`scripts/acceptance/product-release.mjs` 让 `root-ownership-matrix.mjs` 从 `product.json.version` 派生 DMG 文件名。
- 本波在 `/private/tmp/sage-s3-dmg-rehearsal/` 组装真实 `.dmg` 与 `-mac.zip` 并跑本机验收与全尺寸更新包演练；**不调用 `xcrun notarytool submit`**，五项发版冻结文件保持零字节改动。

## Alternatives considered

- 凭空补写 117 行 README 或把守卫写成 `>=300` 行：与 git 事实矛盾并制造幻觉文档，拒绝。
- 为彩排修改冻结的 `packaging-sage/product.json` 关闭公证：违反发版冻结红线，拒绝。
- 仅改 UI 字符串而保留脚本硬编码：下一波升版仍会在打包/验收链炸雷，拒绝。

## Consequences

- 修改 `packaging-sage/product.json` 的 `version` 后，构建常量、运行时 meta、`01/25/78` UI 文本、协议头、打包配置校验与根归属矩阵 DMG 路径自动联动。
- 当前 `0.2.11` 渲染输出逐字不变；模拟 `0.3.0` 与 `0.2.12` 由 `wave-s3-dynamic-version-and-readme-guard.spec.ts` 锁死。
- 真实公证与正式发版证据仍留待下一波 `Wave S4` 创始人签批锁定。

## Verification

（待本机 DMG 彩排完成后回填实测读数。）
