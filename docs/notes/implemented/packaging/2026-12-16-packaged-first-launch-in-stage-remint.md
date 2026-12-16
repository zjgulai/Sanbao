---
title: Packaged first launch seals the staged template as the remint generation in-transaction
doc_type: architecture
module: sage-shell
topic: packaged-first-launch-in-stage-remint
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
---

# Packaged first launch seals the staged template as the remint generation in-transaction

- 依据：[ADR-0518](../../../adr/ADR-0518.md)（local-patch 代际重封）、[ADR-0332](../../../adr/ADR-0332.md)（打包模板升级原子换装）、[ADR-0335](../../../adr/ADR-0335.md)（boot 安装次序）、[P-52](../../../pitfalls-playbook.md)（症状层修复被当成根除——用户 2026-12-16 裁决：把已打包安装包的首启重封优化立项并落地，不停留在「已知现象」）
- 关联：[体验升级 Note](../surface/2026-12-16-stitch-27-avatar-window-experts-experience-upgrade.md)（未打包链路的同类优化与首启实测）

## Problem

打包链路的第一次启动有一个由两条串行全量拷贝组成的长尾：

1. `installBundledProfileTemplate` 把 969MB / 43,555 文件的签名模板克隆进激活代际；
2. `ensureGenerationPairing` 观察到 `cordis.local.patch.yml` 与「干净模板」不配对，立刻再做一次
   APFS 克隆 + 重新铸 overlay + 重新封 attestation/context/receipt，把代际推进到 remint 名。

两步合起来首启要付两次全树拷贝、两次 receipt 全量走读与两次指针激活。第二次克隆结束前，
第一个 969MB 代际一直是死重（后续 GC 才回收）。开发链路（`materialize.mjs` 预初始化）已消除
这个长尾（见体验升级 Note），打包链路此前没有等价机制——而且不能照搬：打包模板的 patch 字节
在用户数据根才生成，构建期无法预先重封。

## Decision

1. **D1（在事务内封存 remint 代际，一次拷贝）**：`installBundledProfileTemplate` 新增可选
   `finalizeStage` 钩子——staged 树通过全部模板验证（receipt sha、attestation 绑定、
   `verifyRuntimeArtifactAttestation`）之后、`rename` 到代际目录之前，调用方可以在事务内
   改写 staged 树并返回最终代际名与 receipt sha。install/upgrade 两条路径都以钩子返回值
   决定落盘代际与指针内容；旧的无钩子行为逐字节不变。
2. **D2（finalize 即 remint 封存）**：新增 `finalizeBundledTemplateStage`——复用 remint 链的
   全部原语：确定性命名 `remintGenerationName(templateGeneration, patchDigest)`、overlay
   minter（对 staged 字节预测描述符）、attestation 按新代际名重封、`remint-context.json`
   记 `baseGeneration=模板代际`、receipt 行「源行照抄 + 自有行替换」。patch 缺席或 minter
   报 `covered-by-shipped` / 跳过时，保持已验证的普通模板代际——让既有
   `ensureGenerationPairing` 的 covered/refused 语义继续裁决，不新增第二条裁决路径。
3. **D3（打包首启接线）**：`reconcileGenerationPairingAtBoot` 的 packaged 分支把
   `finalizeStage` 接到 `finalizeBundledTemplateStage`，patch 字节仍是用户根现读。install
   完成时激活的已是 in-sync remint 代际；紧随的 `ensureGenerationPairing` 读 context 即
   `in-sync`，不再克隆。
4. **D4（失败语义不变）**：finalize 抛错 = 安装事务照旧清理、零激活；`remint-generation-conflict`
   等拒绝与此前 post-install 路径一致；升级路径的 displaced 回滚仍以指针为界，钩子只在
   rename 前运行，不触碰回滚窗口。
5. **D5（开发链路不改）**：`materialize.mjs` 的预初始化继续按体验升级 Note 的 D5 执行；
   本决策只覆盖 packaged 首启。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| 构建期预生成 remint 模板（把 patch 字节烧进安装包） | 否决。patch 含 `process.execPath`、`sageRoot` 与 MCP server 绝对路径，随安装位置变化；构建期封存必然在装机后失配，回到重封。 |
| 模板内嵌占位符 + 首启字节级替换 | 否决。字面量改动会破坏模板签名 receipt 与 attestation；与 ADR-0518 的「一次 sha256 决定同步」冲突。 |
| 激活后并行启动 remint（不阻塞首窗口） | 否决。`matrix-pair-not-found` 是发送期拒绝，异步重封期间首条任务会撞上拒绝窗口；首启长尾省了，体感换来一条新的最差路径。 |
| 保持 post-install 双拷贝，仅并行化 | 否决。治标不治本（P-52）：第二次克隆与 969MB 死重仍在，只是错峰。 |

## Consequences

- 打包首启从「模板克隆 + remint 克隆」两次全树拷贝变为一次；实测（真实 969MB / 43,555 文件
  模板、真实 patch 字节）：
  - 旧路径 install 25,215ms + pairing remint 31,007ms = **56,222ms**，磁盘落两个代际；
  - 新路径 `reconcileGenerationPairingAtBoot` 总耗时 **18,761ms**，`generationsDir` 只有
    1 个 in-sync remint 代际；第二次 boot `ensureGenerationPairing` = `in-sync`（0ms）。
- 激活代际的 `remint-context.json.baseGeneration` 指向签名模板代际，ADR-0518 D3 的
  「基础代际仍匹配则不回滚升级」语义不变；模板升级走 D2 钩子直接产出新 remint 代际。
- 回归：`generation-remint.spec.ts` 新增两条（首启单拷贝 + 升级直封 remint 代际），
  `bundled-profile` / `profile-reconcile` / `materialize` / `trial-mode` / `desktop-entry`
  源形状断言同步收紧（`finalizeStage` + `finalizeBundledTemplateStage` 必须在 packaged 分支）。
