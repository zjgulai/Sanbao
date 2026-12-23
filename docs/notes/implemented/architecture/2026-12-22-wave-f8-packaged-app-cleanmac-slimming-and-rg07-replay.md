---
title: Wave S2 Sage-Desktop 协议闭环、瘦身与 RG-07 回放实施记录
doc_type: note
module: sage-shell
topic: wave-f8-packaged-app-cleanmac-slimming-and-rg07-replay
status: implemented
created: 2026-12-22
updated: 2026-12-22
owner: Sage
source: docs/adr/ADR-0705.md
---

# Wave S2 Sage-Desktop 协议闭环、瘦身与 RG-07 回放

## Problem

桌面端缺少 Epoch `1.3` 协议协商头、吊销接口、`voc_dataset` 校验和负载瘦身，且 `D04-05 v1.2` 卖家脱敏规则与自测未对齐到 24 条。上一轮还混入了临时脚本与写死的测试凭据，破坏了发版门禁证据链。

## Decision

采用 [ADR-0705](../../../adr/ADR-0705.md)。

- 商业客户端统一通过 `desktop-protocol.ts` 注入 `X-Sage-Desktop-Version` 与 `X-Sage-Contract-Epoch: 1.3`。
- 登出调用 `POST /api/desktop/token/revoke`，并处理 401 `desktop-token-revoked` 与 426 `UPGRADE_REQUIRED`。
- `store-files-and-deliverables.ts` 实现 `voc_dataset` CSV/JSONL 校验、10 MiB 上限与 `REAL_ASIN_RE` 拦截，并接入 `A05c`。
- `produce-inputs.mjs` 在 `normalizeInstalledProfile` 之后、`writeRuntimePackage` 之前调用 `slimPayload(appRuntime)`。
- `seller-sanitization-pipeline.ts`、`gate-ui-terminology.mjs` 与 `gate-wave0-selftest.test.mjs` 对齐 `24/24` 条 `D04-05 v1.2` 规则。
- 通过零 Mock 本地 PG16 `Sage-2.0 @ 8fc775b` 跨栈 E2E 与现网 `0026` 只读握手验证。

## Alternatives considered

- 保留硬编码测试凭据的临时验收脚本：违反凭据不落仓库红线，拒绝。
- 手工模拟后端响应而不连真实 PG16 与 Django：无法证明吊销表与真实迁移行为，拒绝。
- 修改五项发版冻结文件以换取测试通过：违反发版冻结边界，拒绝。

## Consequences

- 协议协商、吊销、上传与瘦身闭环在真实服务栈上验证。
- 五项发版冻结文件保持 0 改动，`106/106` 路由分母守恒。
- 后续变更必须继续通过 5 道串行门禁与跨栈验收。
