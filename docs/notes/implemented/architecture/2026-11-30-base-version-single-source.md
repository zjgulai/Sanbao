---
title: 基座版本单一来源化（G-08）
doc_type: note
lifecycle: implemented
class: architecture
status: stable
created: 2026-11-30
owner: self
source: human+ai
---

# 基座版本单一来源化（G-08）

## Problem

「当前基座版本」有 6 类家：package.json pin ×8、profile 常量、生成器私有常量、生成文件再导出、用户可见 copy 字面值 ×6、门禁 pin。基座升级需同步 10 余处，漏一处即静默漂移（P-07）。其中生成文件的再导出是层规则的副产品：常量放 profile 层时 product 层按规则够不到，只能借道生成文件。

## Decision

按 [ADR-0571](../../../adr/ADR-0571.md)：package.json pin 为唯一人工编辑的家；`src/base/dsh-peer-version.ts` 为编译期镜像（放 base 层使每层可达）；运行时代码 import 并插值；生成器与脚本改读 `scripts/base-version.mjs`；新门禁 `base-version-single-source` 核验三方一致并禁止 src 代码字面值回流。扫描中证实的三个同字面值异义事实（emitter 出处、per-package 制品、registry 策展记录）保持独立。

## Alternatives considered

- 生成 base 常量模块：为零人工同步引入生成链，成本高于收益；留作演进。
- 保留生成文件再导出：层通道打通后失去存在理由。
- 合并 registry 的 harnessPeerVersion 与基座事实：策展元数据不应自动跟随基座。

## Consequences

- 迁移：copy 插值 6 处；消费方改道 2 处（plugin-inventory-projection、plugin-market.tsx）；生成器私有常量删除；生成文件再导出删除。
- red-green：门禁引入即抓到 3 处真实违规（install-preview-service 错误 copy、market-install-confirm-dialog 渲染 copy、生成文件残留），修复后转绿。
- 顺带修正：`market-install-confirm-dialog.tsx` 的 copy 在单引号字符串内，插值须先改模板字符串——第一遍替换曾在此出错，tsc 之外的复核抓出。
- 未做：`emitter.mjs` 的 `SOURCE_DSH_VERSION_021` 保留原名原值（出处事实）；registry 条目 peerNote 的策展散文不动。
