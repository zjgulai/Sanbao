---
title: Wave F6-A：auto-updater 更新包流式 SHA-256 密码学强校验、篡改即时物理隔离与公证发版环境只读预检
doc_type: note
module: sage-shell
topic: wave-f6a-updater-sha256-and-release-preflight
status: stable
created: 2026-12-21
updated: 2026-12-21
owner: self
source: human+ai
---

# Wave F6-A：`auto-updater` 更新包流式 SHA-256 密码学强校验、篡改即时物理隔离与公证发版环境只读预检

- 决策：[ADR-0703](../../../adr/ADR-0703.md)
- 关联：[ADR-0702](../../../adr/ADR-0702.md)、[ADR-0693](../../../adr/ADR-0693.md)、[ADR-0581](../../../adr/ADR-0581.md)、[ADR-0539](../../../adr/ADR-0539.md)、[ADR-0538](../../../adr/ADR-0538.md)

## Problem

Wave F1–F5（[ADR-0698](../../../adr/ADR-0698.md)–[ADR-0702](../../../adr/ADR-0702.md)）完成桌面核心链路与八场景端到端联调后，正式版自动更新链路仍剩余最后一项安全收口（`TKT-F6-01a` / `B-10`）：

1. 原先 [auto-updater.ts](../../../../apps/sage-shell/src/main/shell/auto-updater.ts) 的 `parseSquirrelManifest` 允许 `latest-mac.json` 省略 `sha256` 字段，且未对大写十六进制摘要做大小写不敏感归一化。
2. Electron 内置 `Squirrel.Mac`（`ShipIt`）直接消费远端 `latest-mac.json` 时不会核验 JSON 中的 `sha256` 字段，下载 `.zip` 后会直接解压并触发 `update-downloaded`，无法在解压或标记 `downloaded` 前拦截传输篡改或截断损坏的更新包。
3. `78` 设置更新面板在错误态固定展示泛化网络文案，未投影更新包完整性拦截原因与显式 `[重试]` 动作。
4. 正式切版前需在不改动 [product.json](../../../../packaging-sage/product.json)（保持 `0.2.11`）、[manifest.json](../../../../assets/sage/manifest.json) 与冻结清单的前提下，只读核验本机 Apple Developer ID（`KUCMBTLGS8`）签名身份及 `notarytool` 公证凭据就绪度。

## Decision

1. **`latest-mac.json` 必填 64 位十六进制 `sha256` Fail-Closed 门禁**：
   - 在 [auto-updater.ts](../../../../apps/sage-shell/src/main/shell/auto-updater.ts) 的 `parseSquirrelManifest` 中强制要求顶层 `sha256` 为合法的 64 位十六进制字符串（大小写不敏感归一化为小写），并校验 `releases[].updateTo.sha256`（若存在）与顶层摘要一致；缺失、空白、格式非法或内外不一致一律返回 `null`，直接拒绝进入下载或安装阶段。
2. **主进程流式 SHA-256 常量时间比对、篡改即时物理删除与 `install` TOCTOU 二次核验**：
   - 主进程先拉取并校验 `latest-mac.json`，将 `Sage-<version>-mac.zip` 以 `0600` 流式落盘至 `$SAGE_ROOT/updates/staging/`，在进入 `downloaded`（驱动 `25` 顶栏 `更新已就绪` 与 `78` 重启安装按钮）或移交原生 `Squirrel.Mac` **之前**，通过 `createReadStream` + `node:crypto` `createHash('sha256')` 流式计算真实文件摘要，核对 `Content-Length` 防截断，并使用 `timingSafeEqual` 执行常量时间比对。
   - 一旦摘要失配或字节流截断，立即调用 `unlinkSync` 物理删除该未验过临时 `.zip` 文件，在 `$SAGE_ROOT/logs/updater-integrity.json`（登记于 [data-files.ts](../../../../apps/sage-shell/src/persistence/data-files.ts) `DATA_FILES.logsUpdaterIntegrity`）写入 `0600` 审计记录，状态机流转为 `error` 并向卖家投影零黑话提示 `更新包完整性校验未通过，已拦截安装，可点击重试`；`install` 执行前再次重算本地已验归档摘要以封闭下载后到重启前的磁盘 TOCTOU 篡改窗口，仅校验通过的本地归档才生成 `file://` 本地清单移交 `Squirrel.Mac`。
3. **`25 / 78` 卖家可读错误投影与一键重试**：
   - 在 [topline-updater-pill.tsx](../../../../apps/sage-shell/src/product/app/desktop/ui/topline-updater-pill.tsx)（`25`）与 [settings-updater-section.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-updater-section.tsx)（`78`）投影上述零黑话提示并将 `78` 主操作切换为 `[重试]`，绝不展示 `更新已就绪` 或重启确认框，点击即可重新触发 `check` 拉取校验。
4. **真实本地 `node:http` 防篡改三态测试与公证环境只读预检**：
   - 新增零 `web-harness` 依赖的 [wave-f6-updater-sha256-and-release-preflight.spec.ts](../../../../apps/sage-shell/test/wave-f6-updater-sha256-and-release-preflight.spec.ts)（仅在显式测试开关 `allowLoopbackHttpFeedForTest: true` 下允许 `http://127.0.0.1` 回环源，生产构建严锁 `https:` 非私网主机），实测篡改 1 字节拦截删除、缺失 `sha256` 零下载拦截、合法 64 位 `sha256` 放行就绪安装三态闭环。
   - 完成 `packaging-sage` 8 步双公证命令链与本机钥匙串只读预检：`Developer ID Application`（Team ID `KUCMBTLGS8`）有效身份 `true`（`1 valid identities found`），`xcrun notarytool`（`1.1.2 (41)`）+ `xcrun stapler` + `sage-notary` Keychain Profile 历史握手 `true`；同时保持 `packaging-sage/product.json`（`0.2.11`）、`assets/sage/manifest.json`、两份 `2026-11-26` 冻结清单与 `DESIGN.md` 零字节改动。

## Alternatives considered

- **继续将远端 URL 直接交给 Electron `autoUpdater.setFeedURL` 并在 `update-downloaded` 后补验 SHA-256**：否决。`Squirrel.Mac` 在发出 `update-downloaded` 前已完成下载与解压，事后校验无法阻止恶意或损坏压缩包被解压落地。
- **把整个数百万至数百兆字节 `.zip` 一次性读入内存计算哈希**：否决。正式更新包约 `350–480 MB`，整包缓冲会造成主进程内存尖峰；流式 `createReadStream` + `createHash('sha256')` 以恒定小内存完成校验。
- **校验失败后保留损坏的临时 `.zip` 供排查**：否决。未验过载荷留在磁盘存在误挂载与空间污染风险，必须立即 `unlinkSync` 物理清除并仅在 `0600` JSON 审计账本记录期望与实际摘要。

## Consequences

- `B-10` 最后尾项收口，`56 / 56` 项桌面功能代码 100% 闭环。
- `106/106` 路由分母、4 大临界热点文件行数预算、冻结清单与 `0.2.11` 打包配置保持零越界与零未授权变更。
