---
title: Seed profile drops the unreachable LibreOfficeKit WASM engine and the unused libreoffice-kit@0.1.5 direct dependency
doc_type: architecture
module: sage-shell
topic: seed-profile-libreoffice-slimming
status: stable
created: 2026-12-17
updated: 2026-12-17
owner: self
---

# Seed profile 裁掉不可达的 LibreOfficeKit WASM 引擎与未使用的 libreoffice-kit@0.1.5

> [!IMPORTANT]
> **ADR 号位待定**：仓库 ADR 时间线当前止于 `ADR-0678`；`ADR-0679` 由未合入的
> `origin/feat/store-cross-repo-alignment` 占用。本 Note 先承载完整决策，待该分支合入 `main`
> 后与 [线上视觉权威 Note](../surface/2026-12-16-stitch-online-visual-authority.md) 等欠账一起
> 连续补号（0680 起）。

- 依据：[ADR-0527](../../../adr/ADR-0527.md)（精确平台投影与纯 arm64 矩阵重封）、
  [ADR-0391](../../../adr/ADR-0391.md)（开发与打包共享单一 post-install 归一化）、
  [ADR-0326](../../../adr/ADR-0326.md)（跨代重观测重发）、[P-67](../../../pitfalls-playbook.md)
  （不按目录名裁第三方包）、[P-04 / P-09](../../../pitfalls-playbook.md)（写了没跑到 / 死指针）
- 关联：[打包首启 in-stage remint Note](2026-12-16-packaged-first-launch-in-stage-remint.md)
  （首启拷贝的就是这棵树）

## Problem

materialize 出的代际约 969MB / 43,555 文件，打包模板原样进入 `Sage.app`。最大的三个二进制都在
LibreOfficeKit 链上，互不重复，去重无收益：

1. `@deepseek-ai/libreoffice-kit-wasm@0.2.3`（约 145M）。`libreoffice-kit@0.2.3` 的
   `resolveEngine` 只在 native 包**缺失**时回退 WASM；native 损坏直接抛错，不回退。上游
   `dsh-office-kit` README 同样写明：有 native 的目标打包不选 WASM。darwin-arm64 已装 native。
2. seed 顶层直接依赖 `@deepseek-ai/libreoffice-kit@0.1.5` 及其嵌套 native 包（约 149M）。它自
   P0 基线起作为 CLI 冒烟依赖存在，[office preview Note](../contract/2026-11-14-office-artifact-preview.md)
   记载它「未进入任何产品路径」。唯一 JS 消费者 `dsh-office-kit` 从自身目录解析 Kit，命中嵌套
   0.2.3；Sage `src/` 零引用。

另一个缺口：ADR-0527 记载的重录 owner 流程（`inventory-probe.mjs` +
`refresh-session-matrix.mjs`）在 `ef6c332ab`（2026-12-06）被当作死脚本删除，此后任何改变安装
字节的工作都无法按 ADR-0326 重录 `artifactSetDigest` 与兼容矩阵。

## Decision

1. **D1（依赖图层排除 WASM，不做装后删除）**：seed `pnpm-workspace.yaml` 加
   `ignoredOptionalDependencies: ["@deepseek-ai/libreoffice-kit-wasm"]`。这是 pnpm 官方设置，
   记入 lockfile；安装树始终是一棵完整的 pnpm 安装，不需要在 normalization 里新增删除规则。
2. **D2（移除未使用的直接依赖）**：seed `package.json` 删除 `@deepseek-ai/libreoffice-kit@0.1.5`，
   重解 lockfile（`+3 / -73` 行）。0.2.3 由 `dsh-office-kit/node_modules` 提升到顶层；
   `LIBREOFFICE_KIT_PLATFORM_PROJECTION.physicalPackagePaths` 原本就覆盖两种位置，投影照常执行。
3. **D3（恢复重录 owner 流程并挂到可执行入口）**：从 `ef6c332ab^` 还原两个脚本；
   `refresh-session-matrix.mjs` 的能力面推导改用生产 `buildCapabilityDescriptors`（原
   `capabilityFaceOf` 所在模块已删，公式相同）。`apps/sage-shell/package.json` 新增
   `reobserve:probe` / `reobserve:matrix`；`compareArtifactSetDigest` 的失配提示直接给出三条命令。
4. **D4（按 ADR-0326 重录）**：干净 0700 根 materialize → `reobserve:probe` → `reobserve:matrix
   --write`，重录 `test/support/reobs-runtime-inventory.json` 与
   `publications/session-prompt.compatibility-matrix-bundle.json`，同步
   `session-prompt-compatibility.spec.ts` 的矩阵/bundle 钉值（ADR-0527 D2 同型）。

## Alternatives considered

| 方案 | 结论 |
| --- | --- |
| 在 `installed-profile-normalization.ts` 加 exact projection 删除 WASM 目录 | 否决。可行且有 ADR-0527 先例，但整包排除在依赖图层更干净：不留「manifest 声明了、目录被删了」的半棵树，也不增加装后删除规则（P-67）。 |
| normalization 与 `produce-inputs` 双处裁剪 | 否决。`produce-inputs` 已调用 `normalizeInstalledProfile`；其 reflink 裁剪作用于 `pnpm-runtime` 而非 profile 树。双处裁剪会让同一事实有两个家（P-07）。 |
| 同批裁掉 voice-input / inspector 实验插件链（约 65M） | 推迟。它们不在任何 bundle cordis patch 中，但 `dsh` CLI 是否动态加载未证伪；单独一批。 |
| 手改 recorded digest 而不重观测 | 否决。等于伪造录制；必须走 owner 流程。 |

## Consequences

- 已验证（2026-12-16/17 本机实测）：
  - seed `node_modules` 998M → 704M；干净根 materialize 代际 968M / 43,555 → 675M / 42,711 文件。
  - 新 `artifactSetDigest = sha256:b9b118cf…`；重录后再次 materialize 不再报失配。
    fixture 差异只在 `artifactDigest` 与派生实例字段，overlay 与 capability 面不变。
  - 重录前正对照：恢复的脚本对旧 fixture 重算出的矩阵与已发布版本逐字节一致；改用生产推导、
    清空旧 `lib` 重建后，对新 fixture 的 dry-run 与写入结果逐字节一致。
  - 瘦身代际内经 `dsh-office-kit` 同款解析：`backend: native`；docx→odt 转换与 docx→pdf 渲染
    （1 页、`missingFonts: []`）成功。
- 兼容：只影响 darwin-arm64 出货（ADR-0527 纯 arm64）。若将来出 x64/Linux，需要重新评估 WASM
  排除（Linux 依赖 WASM）。
- 回退：还原 seed 三文件并按 D4 重录即回到原树。
- 观察：`test:electron` 的多个真机冷启动用例在高 IO 负载下轮流超时（每次一个不同用例，单跑
  均通过）；更小的 profile 降低每个冷启动根的复制量，是否消除该现象未验证。
