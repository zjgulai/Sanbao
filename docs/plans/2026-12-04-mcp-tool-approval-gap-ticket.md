---
title: MCP 工具调用缺失逐次审批入口
doc_type: other
module: security
topic: mcp-tool-approval-gap
status: review
created: 2026-12-04
updated: 2026-12-04
owner: self
source: human+ai
---

# DEF-MCP-01 · MCP 工具调用缺失逐次审批入口

> 本票不进 BR-01–78 台账：`scripts/gates/billing-desktop-reuse-admission.mjs:85` 把两张台账的 `### BR-NN ·` 块钉为 BR-01–78 连续唯一，新增 BR-79 会判红。故用独立缺陷票登记，由 BR-56 交叉引用。

## Problem

BR-56 的「MCP 逐次调用审批腿」在真实环境实测无法通过：第三方 stdio MCP 工具调用不进入审批瀑布，只有静态 sandbox profile 生效。

## Evidence（2026-12-04，隔离 `SAGE_ROOT`、生产 Logto 登录、实例 API Key 已存、真实 agent 回合）

| # | 动作 | 沙箱结果 | 审批卡 |
| --- | --- | --- | --- |
| ① | `read_probe` 读对照文件与隔离根 | 对照可读；隔离根 `EPERM` | 无 |
| ② | `write_probe` 写仓库内可写路径 | 成功 | 无 |
| ③ | `write_probe` 写 `$HOME` | `EPERM` | 无 |

- ② 不构成敏感动作：沙箱 profile 显式 `allow file-write* (subpath ".../Sage")`。
- ③ 是关键：越界动作只得到沙箱拒绝，没有任何用户决策。
- 调用日志：`tmp/outputs/br56-call-log-20261204*.jsonl`（实验材料，未晋升 `docs/evidence/`）。

## Root cause

1. `@deepseek-ai/dsh-user-approval` 的 `ask` 策略由 tools pipeline 判定「sensitive action」时触发（该包 README）。
2. `apps/sage-shell/src/profile/layout.ts:29` 只组合了 `host/approval-relay.js`（应答侧），没有把 `mcp__*` 调用交给审批的路径。
3. 因此应答者存在，但没有任何 asker 为 MCP 工具发起请求。

## Tasks

1. 判定基座 MCP 工具是否支持「逐次 ask」声明（读 `dsh-mcp-client` 与 tools pipeline 的权限模型）。
2. 若支持：在 `apps/sage-shell/src/main/extensions/mcp.ts` 行装配处接入该声明。
3. 若不支持：在 Host 侧为 `mcp__*` 调用增加审批中间层，并写明它与沙箱静态规则的关系。
4. 重跑 BR-56 审批腿（批准执行 / 拒绝不执行 / 拒绝后不触达受保护根）。

## Red → Green

- Red：现状三次实测均无审批卡。
- Green：合成探针两态均通过——批准后执行且有服务端调用日志；拒绝后无调用日志、受保护路径未被读取或写入。

## 停止／回退

- 需改 pin 或改基座即停并上送裁决；不得以放宽沙箱换取审批可见性。
- 回退＝撤销接入，保留既有沙箱静态规则。

## Consequences

- BR-56 保持 blocked，依赖本票。
- 风险：若基座不支持逐次 ask，本票升级为架构级改动（Host 中间层 + 证据链重做）。