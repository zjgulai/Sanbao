---
title: 领域 Agent 平台、401 守卫与统一评测
doc_type: architecture
module: ad-agent
topic: ad-platform-auth-and-eval
status: stable
created: 2026-12-12
updated: 2026-12-12
owner: self
source: human+ai
---

# T-W4-08 领域 Agent 平台、401 守卫与统一评测

- 决策：[ADR-0655](../../../adr/ADR-0655.md)
- 票据：`T-W4-08`（`WP17` / `WP18`）；暂缓项 `T-W4-07`
- 范围：`AD-Agent`、`Sage-2.0` Store MCP、`Sage` AGT-032 挂载核验

## Problem

`AD-Agent` 只有 `main`，票据提到的 `feat/domain-config`、`f8dbaee`、`09cdb08`、`b6715e3` 不在历史中。
远程 MCP 已有 Bearer 401；Workbench Web 没有鉴权；领域配置写死在代码里；镜像复制整个 KB（含 `raw/`）；
机器人没有 Z01 边界；评测只有检索级题集。`Sage-2.0` 的 `ad-diagnosis` 只有目录行，没有 MCP 工具入口。

## Decision

1. `domains.json` + `domain.py` 加载器：新增领域只改配置；缺字段/重复/未知域 fail-closed。
2. `stage_policy`：`review` → `machine_checked`，内测可见并标「未定稿」；`formal` 只读 `final`。
3. Workbench Web 全端点 Bearer 401；`/api/health` 与 `/mcp` 例外；未配置 token 一律 401。
4. `Dockerfile` 只复制 `cards/`、`qa/` 与治理索引；`.dockerignore` 排除 `raw/`。
5. `guardrails.py`：Z01 主管拒答、答案脱敏、拒答无出处、Markdown 表格保留、P10 参数化。
6. `kb_ops.evaluate`：回答级统一评测，G5 ≥85%，28 题双机器人夹具，fixture 显式标记。
7. `sage_ad_diagnosis`：非白名单 `WORKFLOW_NOT_READY`；白名单零 credits 报价，`sage_run` 仍关闭。
8. AGT-032 只读契约测试：53 席位、AD 技能集合、`kb-agent-qa` 主绑定。

## Alternatives considered

- 继续代码内领域注册：新增领域要改代码，否决。
- 只在反代鉴权：测试客户端可绕过，否决。
- 黑名单式 Z01：漏判，否决；改用内部标记 + 架构语境组合并加负例。
- 白名单直接跑 ad-diagnosis：执行器未就绪，只会伪造，否决。
- 把 fixture 当真实成绩：否决，显式 `fixture: true`。

## Consequences

- `AD-Agent`：249 passed；新增 24 项测试。
- `Sage-2.0`：29 项 Store MCP/Key 测试通过；`manage.py check` 与 `makemigrations --check` 通过。
- `Sage`：AGT-032 契约测试 3 项通过。
- `ad-diagnosis` 对外仍「准备中」；白名单可报价，不可运行。
- 真实 G5 与 28 题成绩待在线模型 Key；本轮只验证运行器与夹具。
- `T-W4-07` 未触碰。

## Verification

- `AD-Agent`：`/tmp/ad-agent-venv/bin/python -m pytest tests -q` → 249 passed，退出码 0。
- `Sage-2.0`：`manage.py test …store_ad_diagnosis_tests` → 29 tests OK，退出码 0。
- `Sage`：`node scripts/test.mjs run test/experts/agt-032-ad-mounts.spec.ts` → 3/3，退出码 0。
- 未运行：真实 G5、28 题真实回归、ADS 人审（均需 Key 或 `T-W4-07`）。
