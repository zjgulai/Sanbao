---
title: Sage 0.2.2 release 通道公证 DMG 与安装验收修复
doc_type: note
lifecycle: implemented
class: release
created: 2026-12-04
updated: 2026-12-04
---

# Sage 0.2.2 release 通道公证 DMG 与安装验收修复

## Problem

1. `product.json` 仍为 internal、未公证；公证档案不存在。
2. 安装后的应用启动时请求 `safeStorage` 密封归属记录，macOS 弹出钥匙串授权，窗口无法创建，`accept-dmg` 超时。
3. 实窗验收脚本仍按旧偏好模型与旧文案断言，安装版验收连续失败。

## Decision

1. 配置 `notarization.keychainProfile = sage-notary`，通道改 `release`，App 与 DMG 均提交 Apple 公证并 staple。
2. 启动期不再请求钥匙串：归属记录固定按 `deferred` 处理，直到它真正参与授权判定。
3. `desktop-live-check` 只比较界面实际渲染的六个控件；状态文案按产品当前实现断言；引导文案按公证状态渲染正式渠道标题，并去掉未公证构建才需要的拦截说明。

## Alternatives considered

- 保留启动期密封并要求用户点钥匙串授权：无人值守验收与首次启动都会被挡住。
- 让验收脚本接受任意偏好文档形状：会掩盖真实字段漂移，故只对渲染字段断言。

## Consequences

- DMG `Sage-0.2.2-arm64.dmg` 已公证、staple，`accept-dmg` 通过（空根首启、保存、重启、知识库只读）。
- 归属记录暂不落盘：BR-70 的安全语义未生效，后续接入时必须恢复密封。
- 未做：公开发布、自动更新、`gate:strict`。
