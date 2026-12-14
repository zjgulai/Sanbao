# Wave 1 零信任安全底座、全协议 MCP 控制面/数据面硬化、4MB 背压回合总线与技能四层静态 AST 门禁

- 关联 ADR：[ADR-0666](../../../adr/ADR-0666.md)
- 日期：2026-12-14

## Problem

在商业化 GA 演进中，外部 MCP 连接器、第三方技能包与高吞吐流式回合同时进入桌面运行时，存在四类系统性工程风险：
1. 外部 JSON 载荷可能携带 `__proto__`/`constructor`/`prototype` 污染原型链，字符串字典序比较会导致 `1.10.0 < 1.9.0` 版本误判，且 SQLite 或消息中的未验签文件路径可能绕过路径监狱或读取被篡改产物；
2. 用户导入的 `stdio` 连接器可能在 `args` 中夹带明文密钥、通过 `NODE_OPTIONS`/`LD_PRELOAD`/`DYLD_*` 劫持子进程或将 `cwd` 指向 `~/.ssh` 与 `$SAGE_ROOT`，损坏的 `registry.json` 可能阻塞冷启动，且吊销与配置导出缺乏彻底的凭证擦除闭环；
3. Host HTTP/stdio 连接池在默认私网 SSRF 拦截、容器热更新 `Mcp-Session-Id` 失效恢复、`401 WWW-Authenticate` 挑战提取、连续故障快速熔断、多分片 UTF-8 中文帧无损解码、工作区内联 CSV 买家 PII 脱敏、`>18` 工具上下文膨胀折叠与单事项费用硬上限上仍需零妥协硬化；
4. 大体积流式帧若无有界信用窗口会导致内存暴涨，系统上下文注入若争抢用户回合互斥锁会引发假死锁，取消回合若等待后台流排空会阻塞 UI，且导入/内置技能需静态拦截零宽隐写、注释提示注入、敏感路径读取与裸 IP 暗连。

## Decision

1. **零信任基础原语（`SAGE-W1-01`）**：新增 `apps/sage-shell/src/base/safe-json.ts`、`semver.ts`、`redacting-ring-logger.ts` 与 `apps/sage-shell/src/main/security/artifact-receipt.ts`，实现防原型污染 JSON 解析、SemVer 2.0.0 整数元组比较、200 行动态全格式洗密环形日志，以及基于 `realpathSync.native` + `lstatSync` 非符号链接 + SHA-256 + `timingSafeEqual` HMAC-SHA256 的产物回执签发与校验。
2. **主进程连接器控制面（`SAGE-W1-02`）**：在 `secret-scrubber.ts` 拦截命令行密钥、危险环境变量与敏感 `cwd`；在 `connector-registry.ts` 深度冻结 `ad_kb` 与 `ad_growth` 预设，支持损坏 `registry.json` 备份为 `registry.json.corrupt.<ts>.bak`（`0600`）并安全空态恢复，打通携带解密 `Authorization`/`X-MCP-Token` 的 Manifest 探测、三步 `revokeConnector` 擦除与零密钥 `exportSanitizedConnectors`；在 `mac-arm64-runtime-resolver.ts` 改用 `compareSemVer`，并在 `main/runtime/power-blocker-lease.ts` 实现引用计数电源锁。
3. **Host 三态池与治理沙箱（`SAGE-W1-03`）**：新增 `host/mcp-circuit-breaker.ts`、`host/mcp-schema-normalizer.ts` 与 `base/csv-pii-scrubber.ts`，升级 `universal-http-mcp-client.ts`（私网默认封禁、`401` 挑战解析、会话失效透明重握手、3 次失败 60s 熔断、`2500ms` 缓存工具列表降级、`ERR_MCP_JOB_QUEUE_FULL`）、`stdio-mcp-sandbox.ts`（固定 `NODE_OPTIONS=--use-system-ca`、`StringDecoder` 中文分片无损解码、64 行启动横幅剥离、`16MB` 帧上限、`2500ms` 进程组回收、`10m` 空闲惰性重连）、`mcp-governance-bridge.ts` 与 `persistence/mcp-audit-ledger.ts`（`allowedWorkspaces` 租户围栏、Schema 归一化、CSV 买家 PII 自动洗密、`>18` L0 工具折叠至 `sage_search_mcp_tools` / `sage_read_mcp_resource`、整数 `microUsd` `$1.00` 事项预算熔断与 `BLOCKED_VETO` 结构化透传），并同步登记 `profile/layout.ts` 的 `HOST_LIB_FILES`。
4. **背压回合总线与四层技能静态 AST 门禁（`SAGE-W1-04`）**：新增 `main/session/turn-mux-controller.ts`（`4MB` 信用窗口背压、`SYSTEM_CONTEXT_INJECTION` 免锁旁路、`0ms` `ABORTED_TOMBSTONE` 两阶段瞬时中止与 `createSingleFlight`），新增 `base/skill-ast-scanner.ts` 接入 `skill-bundle-scan.ts`（目录与 `.zip` 双入口拦截 `'skill-security-violation'`），并新增门禁 `scripts/gates/gate-skill-and-mcp-security.mjs` 及其反向自测接入 `scripts/gate.mjs`。

## Alternatives considered

- 在 `base/` 模块直接引入 `node:crypto` 或 `node:path`：违背 `sage-architecture-rules` 对 `base` 层零外部/`node:*` 依赖的硬约束，否决；纯算法原语留在 `base/`，文件系统与 HMAC 验签置于 `main/security/`。
- 在连接器配置导出时使用固定口令加密密文：硬编码导出密钥等同于伪安全，否决；采用物理剥离全部密钥与 `secretRef` 占位符的 `exportSanitizedConnectors`。

## Consequences

- 全部受保护基座文件（`vendor/`、`packaging-sage/product.json`、`apps/sage-shell/src/main/index.ts`、`apps/sage-shell/config/shell.cordis.patch.yml`）零改动，且无新增第三方 npm 依赖。
- 51 工具 6 `toolsets` 数字孪生靶场、`32MB` 流式 `4MB` 信用窗口背压与四层静态反投毒门禁均纳入自动化测试与 `pnpm run gate` 常驻守护。
