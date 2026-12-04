---
title: ADR-0585 会话层 Chat-UI/UX 与动态执行面全维度优化决策记录
doc_type: note
lifecycle: proposed
class: surface
status: proposed
created: 2026-11-30
owner: self
source: human+ai
---

# ADR-0585 会话层 Chat-UI/UX 与动态执行面全维度优化决策记录

- 日期：2026-11-30
- 对应决策：[ADR-0585](../../../adr/ADR-0585.md)
- 优化方案：[全维度优化方案](../../../plans/2026-11-30-chat-ui-ux-dynamic-surface-plan.md)
- 规范文档：[全维度规格](../../../specs/2026-11-30-chat-ui-ux-dynamic-surface-spec.md)
- 执行票据：[全维度执行票据](../../../plans/2026-11-30-chat-ui-ux-dynamic-surface-tickets.md)

## Problem

2026-11-30 上午的 [ADR-0575](../../../adr/ADR-0575.md) 已完成 Sage 桌面端 12 个功能域静态壳的卖家语文案与九轮视觉改造，但任务会话（Chat-UI / UX）动态执行面存在四类结构性断层：

1. **规划与代码双轨割裂**：[ADR-0546](../../../adr/ADR-0546.md) Phase-1 虽已落盘 `session-assembly.ts`、`session-card-registry.tsx` 与 `session-copy.ts`，但 [session-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-view.tsx) 仍走旧 15 块渲染路径，过程事实重复 4–5 处，新原型 45 帧与静态壳九轮视觉语言尚未融合进统一规范。
2. **流式输出断层与闪烁**：[session-controller.ts](../../../../apps/sage-shell/src/product/app/desktop/session/session-controller.ts) 在 SSE 结束 `finally` 时直接清空 `streamingText`，在 2 秒轮询送达耐久结果前造成答案整段消失再闪回；[markdown.tsx](../../../../apps/sage-shell/src/product/app/markdown.tsx) 缺帧合并节流与代码块语言头，内联 `code` 行距失真。
3. **视觉调性与静态壳冲突**：用户气泡沿用实心 `--sage-action` 白字抢占主行动按钮焦点；动态业务卡片混用边框与重阴影；会话控件残留多处非线性字符图标（`⑂`/`⋯`/`▾`/`▸`/`↓`/`×`）；深色模式下 `--sage-warning` 与 `--sage-success` 作深底小字对比度偏低。
4. **动态卡落位分散与工程词残余**：审批/澄清仍在顶栏与工具行夹缝双路径呈现；多张业务卡与气泡下仍露出 `有效上下文指纹`、`unsent`、`toolCallId`、`requestId`、`provider`、`failureCode` 等内部词；且当前渲染包体余量仅约 11.6 KB，并存在 `BR-54–78` 与 `AW-06b` 并行在途文件锁点。

## Decision

经 2026-11-30 六项 `/grill-me` 决策确认，落盘 [ADR-0585](../../../adr/ADR-0585.md)（D1–D6）：

1. **整合升版为统一权威**：基于 [ADR-0546](../../../adr/ADR-0546.md) 与 [G-Design 拍板材料](../../../design-loop/2026-11-28-g-design-session-merge/README.md) 融合 `ADR-0575` 静态视觉语言与流式/动态卡全维度设计，由 `ADR-0585` 承接增量，不另起平行规格体系。
2. **Editorial Task Canvas 静谧编辑风**：用户气泡改用 `--sage-bubble` 轻底与 `--sage-ink` 正文；AI 回复维持开放阅读列；动态卡分三级语义权重（Level 0/1/2），Level 2 仅用单边框 + `3px` 语义左色条 + `color-mix` 浅语义底（仅 Action Dock 保留阴影），深色正文强制 `--sage-ink`/`--sage-muted`，零新增 `theme-tokens.ts` token，全量替换为线性 `<Icon>`。
3. **完整流式闭环**：前端引入 `'settling'` 无缝交接缓冲 + `requestAnimationFrame` 帧合并 + 执行期受控微动效（严守 `sage-idle-render` 零空闲帧）+ `MarkdownText` 语言头与内联行高修正；W3 阶段在 `main` 层 `followLive` 增发轻量 `tool`/`attention` 提示帧（250ms 节流重读，不动 Harness pin、不替代 C2 真相）。
4. **三层空间收口 + 统一注册表**：底部 `Action Dock` 独占阻断拍板（保留草稿，统筹审批/估算 9 态/澄清/额度）；主列单一脊柱经 `renderNode` 渲染核心 5 类与条件业务结果卡（验收 8 态、Playbook 4 态、审核 5 态、并行子任务、排队、失败）；过程级收进 `turn-status` 与右栏「进度」，并预留交付物契约、MGT 顾问与本机 token 告警槽。
5. **侧聊覆层与包体先瘦身**：侧聊改为右栏覆层面板不占 6-Tab 槽位；样式落入独立模块文件 `session/styles-session.ts` 不增 `styles.ts` 行数；Phase B 先删 4 处旧重复过程块瘦身，超限再按 `ADR-0547` 先例独立申请预算 ADR 至 `5,460,000` 字节。
6. **三阶段解耦推进**：Phase A（`CUX-01`–`CUX-07`）立即可做零冲突预制 → Phase B（`CUX-08`–`CUX-11`）待 `BR-03` 解锁后合并 `M1` 与 45 帧验收（保留 `Sanbao#1` 补验条款）→ Phase C（`CUX-12`–`CUX-17`）待 `main`/`L2` 收口推进。

## Alternatives considered

- **废止 ADR-0546 另起独立 2.0 规格**：否决。会丢失既有 `X-C01`–`X-C06` 已落盘成果与 `G-Design` 签认口径。
- **保留实心品牌色用户气泡与卡片重阴影**：否决。与 `ADR-0575` 静态壳视觉冲突且削弱审批/发送主按钮层级。
- **SSE 结束仍等轮询或直接让 SSE 充当工具真相**：前者造成 2 秒断层闪烁，后者破坏 C2 耐久折算与 C3/C8 安全边界，均否决。
- **把全部动态卡内联主消息流或全塞进右栏**：前者使主列再次过载且用户漏看审批，后者导致结果与验收脱离上下文，均否决。
- **无视 `BR-03` 直接修改 `session-view.tsx` 或提前放宽预算到 5.6MB**：违反并行单 writer 纪律与克制包体策略，均否决。

## Consequences

- **正面**：静态产品壳与动态会话面首次形成单一设计语言与统一视觉调性；流式闪烁、工程词残余、审批分散与图标割裂问题获得系统性根除方案；Phase A 可立即零冲突开工。
- **边界与约束**：`CUX-08` 等 Phase B 票据仍需等待 `BR-03` 数据根守卫解锁，审批端到端真机闭环受 `Sanbao#1` 约束需按补验条款推进；若 Phase B 瘦身后仍超 `5,430,000` 字节，须另立预算 ADR 后方可构建通过。
- **本次产出**：仅完成方案、规格、执行票据、本 Note 与 `ADR-0585` 文档落盘，未修改产品源码、未干扰并行会话。
