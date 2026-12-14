---
title: Sage 商业化 Stage 2 多渠道 IM 网关、无头自动派发与打包态云端商务 URL 契约
doc_type: architecture
module: sage-shell
topic: commercial-ga-stage2-im-gateways-and-headless-automation
status: stable
created: 2026-12-14
updated: 2026-12-14
owner: self
source: human+ai
---

# 决策记录：Sage 商业化 Stage 2 多渠道 IM 网关、无头自动派发与打包态云端商务 URL 契约

- 决策：[ADR-0663](../../../adr/ADR-0663.md)
- 范围：`apps/sage-shell`（`appservice` / `main` / `product`）与 `packaging-sage`

## Problem

1. **多端 IM 通道覆盖不完整**：Stage 1 完成桌面主链路硬化，但收件网关仅闭环飞书与企业微信回调接收，缺少企业微信自建应用与群机器人外发回复、钉钉（HMAC-SHA256 回调验签与机器人主动回信）、Telegram（`getUpdates` 游标轮询与 `sendMessage` 回复）及对应的密封凭据槽位与设置表单。
2. **后台事件与冷启动自动化仍需人工或长等待触发**：`watch` / `schedule` / `webhook` 触发源生成的工单固定停留在 `pending` 等待人工点击确认，无法按规则声明式自动派发；同时 `misfirePolicy: 'run-once'` 定时任务在应用关闭期间过期后，冷启动需等待下一轮 30 秒扫描才触发。
3. **打包态云端商务 URL 存在断层**：`resolveCloudCommerceBaseUrl` 在 `isPackaged === true` 时固定返回 `cloud-not-configured` 且 `write-build-metadata.mjs` 未透传构建期显式注入的商业化 API/官网 URL，导致公证正式构建无法连接生产云端。

## Decision

1. **四平台多渠道 IM 网关与统一安全外发回复**：
   - 将 `InboxChannelType`、路由校验（`route-skeleton.ts`）、凭据白名单（`DINGTALK_APP_CREDENTIAL`、`TELEGRAM_BOT_CREDENTIAL`）及前端通道表单/决策台扩展为支持 `feishu`、`wecom`、`dingtalk`、`telegram`。
   - 新增 `apps/sage-shell/src/main/inbox/inbox-platform-reply.ts`，统一承接企业微信（自建应用 `gettoken` + `appchat/send` / `message/send`，以及群机器人 `webhookKey`）、钉钉（HMAC-SHA256 签名机器人 `robot/send`）与 Telegram（`sendMessage`）出站回复；在 `inbox-provider-platform.ts` 落地 Telegram `getUpdates` 游标增量轮询，在 `inbox-provider-wecom-webhook.ts` 落地 `/dingtalk/<channelId>` HMAC-SHA256 + 防重放本地回调。
   - 保持企业微信与钉钉轮询端返回明确 `inbox-provider-not-wired` 边界，外发回复强制经人类审批确认链路并固定指向官方 HTTPS Origin。
2. **触发源无头自动派发与冷启动过期定时立即补发**：
   - 在 `DomainTrigger`、三大触发源持久化/路由/表单（`watch-source.ts`、`schedule-source.ts`、`webhook-source.ts`、`domain-source-mutations.ts`、`DomainSourcesPanel`）新增可选 `autoDispatch?: boolean`（默认关闭保持既有人工确认语义）。
   - `main-domain-wiring.ts` 在 `trigger.autoDispatch === true` 且工单拥有明确 `workspaceRoot` 时调用 `domainEngine.decide(ticketId, 'confirm')` 自动派发执行。
   - `automation-scheduler.ts` 在 `createAutomationWiring` 启动 `scheduler.start()` 后，若启动账本存在 `enabled && misfirePolicy === 'run-once' && nextRunAt <= Date.now()` 的到期任务，立即调用 `scheduler.tick()` 执行补发。
3. **打包态 Cloud Commerce 构建元数据 URL 契约**：
   - 扩展 `ReadoutBuildStamp` 与 `readArtifactBuildStamp` 读取 `sage-build.json` 可选 `cloudCommerceBaseUrl` / `cloudCommerceWebsiteUrl`；无配置时省略字段以保持既有一致性断言。
   - `resolveCloudCommerceBaseUrl` 在 `isPackaged: true` 时严格忽略进程 `env` 并仅信任构建印章写入的 `buildStampBaseUrl`，同时校验 HTTPS、零路径/查询串并拒绝 `api.*.sagegogo.com` 资源标识主机。
   - `packaging-sage/scripts/write-build-metadata.mjs` 支持通过构建环境变量 `SAGE_BUILD_CLOUD_COMMERCE_BASE_URL` / `SAGE_BUILD_CLOUD_COMMERCE_WEBSITE_URL` 在发行构建阶段注入对应 URL；`main/index.ts` 与受保护基座文件零修改。

## Alternatives considered

- 在触发源无 `workspaceRoot` 时猜测默认工作区实现无头自动派发：否决；无绑定工作区的工单不得突破 `executor-unbound` 授权边界。
- 打包态直接放开读取 `process.env.SAGE_CLOUD_COMMERCE_BASE_URL`：否决；打包产物若被运行期环境变量篡改商务端点会破坏传输信任根（维持构建印章单一可信来源）。
- 改动 `apps/sage-shell/src/main/index.ts` 向 `createCloudCommerceSessionService` 传参：否决；`main/index.ts` 处于 `1,664` 行硬门禁边界，由服务内部在打包态直接读取 `process.resourcesPath` 下的 `sage-build.json` 即可闭环。

## Consequences

- 正面：Sage 桌面端同时打通飞书、企业微信、钉钉与 Telegram 的双向收敛、无头规则自动执行、冷启动过期定时秒级补跑以及受签名元数据约束的正式打包商务服务接入路径。
- 正面：`main/index.ts`、`shell.cordis.patch.yml`、`vendor/dsh-desktop` 与 `packaging-sage/product.json` 全部零修改。
- 约束：未通过 `SAGE_BUILD_CLOUD_COMMERCE_*` 显式注入 URL 的本地打包构建仍保持 `cloud-not-configured` fail-closed 行为。
