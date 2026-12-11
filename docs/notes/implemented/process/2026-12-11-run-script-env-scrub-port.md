---
title: run-script 的 undefined 环境变量清洗护栏移植施工
doc_type: note
module: process
topic: run-script-env-scrub-port
status: stable
created: 2026-12-11
updated: 2026-12-11
owner: self
source: human+ai
---

# run-script 的 undefined 环境变量清洗护栏移植施工

- 相关：[ADR-0624](../../../adr/ADR-0624.md)（D6 约定护栏按单提交移植）、[ADR-0651](../../../adr/ADR-0651.md) D8（同法删除 `codex/sage-gate-hygiene`）、[复发故障总账](../../../pitfalls-playbook.md) P-02（仪器假绿）

## Problem

`ADR-0624` D6 记录：`codex/sage-gate-hygiene` 唯一未吸收进主干的代码是 `scripts/lib/run-script.mjs` 的 `undefined` 环境变量清洗护栏。该分支落后 `main` 1118 个提交，合并会把 `run-script.mjs` 回退并删掉主干后来加的机器读数附注，所以只能按单提交移植。

移植前需要回答两个问题：

1. 主干当前实现是否已经有等效护栏。实测没有：`runScript` 与 `runNodeArgsAsync` 各自用 `{ ...process.env, ...extraEnv, PATH: ... }` 组装 env，没有对 `undefined` 值做处置。
2. 该缺陷在当前解释器上是否可复现。实测不可复现：本机 node v22.22.0 与 v24.18.1 都会把值为 `undefined` 的键从子进程 env 丢弃，探针 `test -z "${NAME+x}"` 返回 ABSENT。也就是说，**这批测试移植前后同为绿，不存在 Red 态**。

第 2 点决定验收口径。若直接写「Red→Green」，那是把契约测试冒充成缺陷回归证据，正是 P-02 要拦的形状。

## Decision

1. 护栏落点：新增模块内 `childEnv(cwd, extraEnv)`，把 env 组装收敛成一个家，`runScript` 与 `runNodeArgsAsync` 共用。原分支只改了 `runScript`；`runNodeArgsAsync` 是同一形状的第二个实例，且 `gate.mjs` 在并发模式走的就是它，只修一处等于留一半。
2. 语义：`extraEnv` 中值为 `undefined` 的键显式 `delete`，表示「删除继承值」。JSDoc 同步放宽为 `Record<string, string | undefined>`。
3. 验收改用契约测试 + 突变自测，不用 Red/Green 措辞。新增 3 例真实子进程测试：同步清除、异步清除、字符串值仍覆盖且 PATH 不被清空。
4. 突变自测证明测试会咬人：
   - 把 `delete env[name]` 改成 `env[name] = String(value)` → 同步与异步两例 `not ok`（pass 19 / fail 2）。
   - 去掉 `...extraEnv` 合并 → 字符串覆盖例 `not ok`。
   - 两次突变后都恢复原实现，最终 `node --test` 读数 21 tests / 21 pass / 0 fail。
5. `codex/sage-gate-hygiene` 的分支引用按 [ADR-0651](../../../adr/ADR-0651.md) D8 在同一次施工中锚点后删除；先移植再删，顺序由用户 2026-12-11 确认。

## Alternatives considered

- **合并 `codex/sage-gate-hygiene` 带进护栏**：否决。`ADR-0624` D6 已否决，实测该分支的 2 个独有提交会带回 80 个文件的退役面（`scripts/gates/legacy-*.mjs` 等），其中 `official-conversation-client.js` 单文件 16864 行。
- **原样 cherry-pick `657e20787`**：否决。该提交同时改 `scripts/gate.mjs` 1144 行与整批 legacy 门禁文件，与主干现状冲突，且会回退 `run-script.mjs` 后来加入的 RD-4 机器读数附注。
- **只移植 `runScript` 一条腿**：否决。`runNodeArgsAsync` 有同形状的 env 组装，`gate.mjs` 并发路径正是用它；只修一处会把同一缺陷留下第二次发生的入口。
- **不加测试，只加代码**：否决。没有测试的护栏等于口头承诺，且无法解释「undefined 表示删除」这一约定。
- **把三例写成「移植前 Red、移植后 Green」**：否决。本机两个解释器实测移植前即为绿；这样写是伪造回归证据。改用契约测试 + 突变自测口径。

## Consequences

- `scripts/lib/run-script.mjs` 的 env 组装只有一个家；新增调用方无需重复 spread 与 scrub 逻辑。
- 该护栏是**契约固化**而非现网缺陷修复：它把「undefined 表示删除继承值」写进代码与测试，不再依赖 Node 的 `undefined` 键处置。
- `codex/sage-gate-hygiene` 移植后不再持有主干缺失的代码。其 2 个独有提交仍需按 ADR-0651 D2 三重锚点留证后才删除分支引用，读数记录在该 ADR 的后果段。
- 提交顺序：代码与测试一笔（本 Note 同附），文档与分支处置一笔。
