# 云端生产域名二次握手对齐：专家工作台受控外链、Store MCP 独立域名印章与静态 JSON 更新契约

- 关联 ADR：[ADR-0665](../../../adr/ADR-0665.md)
- 日期：2026-12-14

## Problem

跨仓核对 `Sage` 与 `Sage-2.0` 生产部署现状后，定位三处桌面端与线上真实拓扑不一致的缺口：
1. `AD 广告工作台`（`https://aigc.sagegogo.com`）与 `内容审核工作台`（`https://ca.luteos.com`）线上已可访问，`VOC 洞察工作台` 尚不存在，但 `EXPERT_WORKBENCH_BINDINGS` 仍全部为 `null`，且 `ExpertProfileView` 未接线受控外链打开按钮；
2. 桌面端 `/api/desktop/*` 位于主站 `https://sagegogo.com`，而独立 Store 容器栈位于 `https://store.sagegogo.com`，`sage-build.json` 缺少独立的 Store MCP URL 印章字段；
3. `auto-updater.ts` 以 `serverType: 'json'` 调用 Electron `Squirrel.Mac`，但默认 `updateFeedUrl` 指向裸目录 `https://sagegogo.com/releases`，且 `write-update-manifest.mjs` 未生成 `currentRelease` 与 `releases[].updateTo` 静态清单字段。

## Decision

1. 在 `apps/sage-shell/src/domain/evo-registry.ts` 将 `ad-growth` 设为 `https://aigc.sagegogo.com`、`content-review` 设为 `https://ca.luteos.com`、`voc-workbench` 保持 `null`；在 `apps/sage-shell/src/product/app/desktop/experts/expert-profile-view.tsx` 复用 `openDesktopExternalLink`（`POST /.sage/external-link`）与双语词条 `copy.scenarios.openWorkbenchButton` 打开已部署工作台。
2. 在 `contracts.ts`、`build-stamp.ts`、`packaging-sage/scripts/write-build-metadata.mjs` 增加可选 `cloudStoreMcpUrl`（`SAGE_BUILD_CLOUD_STORE_MCP_URL`），并在 `headless-workflow-executor.ts` 优先读取该签名印章字段。
3. 将 `write-build-metadata.mjs` 与 `auto-updater.ts` 的默认 `updateFeedUrl` 更新为 `https://sagegogo.com/releases/latest-mac.json`，并在 `packaging-sage/scripts/write-update-manifest.mjs` 增补 `currentRelease` 与 `releases: [{ version, updateTo }]` 结构。

## Alternatives considered

- 在渲染进程直接调用 `window.open`：违背 `Ticket 033` 唯一受控外链入口规范，否决。
- 将 `cloudCommerceBaseUrl` 直接指向 `https://store.sagegogo.com`：独立 Store 容器未配置桌面 Bearer 验签（返回 `503 desktop-auth-unconfigured`），否决。

## Consequences

- 已上线工作台可在专家资料页一键通过系统浏览器安全打开，未部署的 VOC 工作台保持诚实状态披露。
- 正式打包可通过 `SAGE_BUILD_CLOUD_COMMERCE_BASE_URL=https://sagegogo.com` 与 `SAGE_BUILD_CLOUD_STORE_MCP_URL=https://store.sagegogo.com/mcp/v1` 精准对应线上双栈，且静态 JSON 自动更新清单与 Electron `Squirrel.Mac` 原生协议完全兼容。
