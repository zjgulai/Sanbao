---
title: 获准主题颜色的限定用途接线
doc_type: architecture
module: sage-shell
topic: theme-a2-scoped-paints
status: stable
created: 2026-12-05
updated: 2026-12-05
owner: self
source: human+ai
---

# GUI-03-A2 限定颜色接线

- 决策：[ADR-0618](../../../adr/ADR-0618.md)。
- 规格：`§3.2.7`（已归档）。
- 票据：`GUI-03-A2`（已归档）。
- 状态：限定颜色接线、专项回归与标准gate通过；GUI-03-A2工程验收已收口。30项延期颜色与字体、密度、头像不在完成范围内。
- 基线：`b2561211789af9466484b25f1a08f379a310f44f`上的未提交工作树。前序成果和对端文件保留。

## Problem

Figma主按钮action与现行同名token用途不同。现行action还承载消息气泡、代码和状态图形。raised采样只对应附件chip，不能覆盖所有卡片。

新的三级文字与保留嵌套表面混用出现低于4.5的对比度。把新默认按钮文字留在通用hover底上也会新增低对比。

## Decision

1. 在类型化[paint模块](../../../../apps/sage-shell/src/product/theme-paints.ts)维护5风格×浅深的14个批准角色。生产不依赖drafts或本机外部克隆。
2. 全局更新canvas、sidebar、ink、muted、success、warning。新增primary/primary-text、unread/unread-text、attachment、link、field-border、canvas-tertiary隔离局部用途。
3. 外框border、selectionMark、selectedSurface缺少一一对应消费者，共30项延期。140项接线不等于170项全部完成。
4. 保留原action、brand-action、accent、focus、faint和嵌套表面。缺交互态来源时保留原选择器完整旧配对；不把新primary-text带入旧hover底。
5. 首页kicker消费canvas-tertiary。高特异性后序规则同步接线。设置卡示意改为canvas/primary；首启按钮示意改为primary，均与resolver同源。
6. missing/unknown通过媒体查询视觉回落，不修改有效观测。旧dark在两种明暗下保持原输出。偏好保存、取消、拒绝与首启时机不变。

## Alternatives considered

- 直接覆盖所有同名token：拒绝。会扩大局部paint用途。
- 用新tertiary替换全局faint：拒绝。保留深色表面上出现新的低对比组合。
- 补hover/pressed/disabled或调亮颜色：拒绝。没有获准来源。
- 因30项缺消费者阻塞全部接线：拒绝。批准子集可单独验收。

## Consequences

- 本片只接颜色，不接字体、形状、密度与头像。
- 旧交互配对的既有对比度偏差保留，不能宣称全部可访问性达标。
- 原始来源保存在独立[fixture](../../../../apps/sage-shell/test/fixtures/theme-a2-paints.json)。旧兼容 fixture（`theme-a2-compatibility.json`，随 T-08 sage 对齐退役）曾记录改前 resolver，二者不由新生产值反推。
- 左导航只接受批准配色；结构、顺序、布局和交互不变。对端page.tsx、MCP、IPC和预算不变。

## Verification

### Red / Green

- 首轮新增12项失败，证明旧resolver缺限定角色且部分风格数值不同。见原始Red `tmp/outputs/theme-a2-20261205-222017/red-tests.log`。
- 独立只读复核确认两处级联缺陷：搜索hover混用新文字与旧bubble；首页kicker被后序muted覆盖。
- 补两项Red，旧实现2失败、14通过。见复核Red `tmp/outputs/theme-a2-20261205-222017/review-red-tests.log`。随后修最终选择器与搜索旧状态配对。
- 逐项核对170个来源值/节点/属性，140项批准值与fixture一致；兼容fixture的12×35项与改前resolver一致。未批准角色、旧dark与对比度门槛均保留。
- 包根运行`node scripts/test.mjs run test/theme-a2.spec.ts test/theme-tokens.spec.ts test/style-matrix.spec.ts test/product-app/desktop-settings-view.spec.tsx test/product-app/desktop-login-onboarding.spec.tsx`：5文件68项通过。见最终测试输出 `tmp/outputs/theme-a2-20261205-222017/green-tests-v3.log`。
- 包根`pnpm run typecheck`、`pnpm run build`均退出0。最终renderer为3,280,179 B，低于3,600,000 B。见构建输出 `tmp/outputs/theme-a2-20261205-222017/build-v3.log` 及各阶段退出码 `tmp/outputs/theme-a2-20261205-222017/final-run-exits.json`。
- 最终CSS与设置矩阵 `tmp/outputs/theme-a2-20261205-222017/window-v2/report.json`：48属性/媒体组合；20组件状态组合包含搜索hover/active/disabled及首页真实层级；浅深各5张设置卡；5张卡逐张滚动后在真实200%缩放下可见且中心命中。console和failedLoad均0。早期window-v1不替代本次最终修正验收。
- 首启实窗 `tmp/outputs/theme-a2-20261205-222017/onboarding-v2-window/report.json`：5风格×浅/深/system，共15个示意；1440/800宽度无水平溢出。console和failedLoad均0。
- Chat与侧聊外围 `tmp/outputs/theme-a2-20261205-222017/chat-regression-v4/report.json`：93呈现检查、56分层组合、7状态、2真实缩放、14侧聊组合、36场景；console和failedLoad均0。

### 证据边界

受控矩阵加载编译产品CSS，并用对应组件结构检查最终级联与强制伪状态。设置与首启检查实际组件。宿主状态与偏好受控，不代表真实服务或安装版验收。

两次额外Agent调用误带worktree选项，均已停止，没有可用复核结果。随后工作树列表未见新增worktree；有效复核来自共享树只读workflow。不得把已取消调用计为通过。

### 标准gate

首轮仓根`pnpm run gate`退出1：65/66，quick对象expected/discovered为1409，checked为1408，failed为1。唯一红项为`sage-shell-quality`中的test阶段。见首轮日志 `tmp/outputs/theme-a2-20261205-222017/standard-gate.log` 与退出码 `tmp/outputs/theme-a2-20261205-222017/standard-gate-exit.json`。

定向复现确认审批描边测试仍将浅深warning都固定为`#9a5b13`。3px、solid与实际warning角色的配对断言均通过，失败的是已批准深色值`#e0a458`与旧常量比较。仅更新该精确颜色期望，保留几何与角色配对断言。复验该文件43项通过，见定向输出 `tmp/outputs/theme-a2-20261205-222017/gate-targeted-green.log`。

完整诊断输出 `tmp/outputs/theme-a2-20261205-222017/full-tests-diagnostic.log` 定位另一项：桌面样式测试的独立token清单缺少新增8个限定角色。该轮448文件通过、1文件失败；4545项通过、1失败、1跳过。仅补已批准的8个角色名，保留几何、禁止硬编码色值、禁止第二套色板及未知token检查。两项均为本批漏同步的旧断言，不归因为高负载。产品源码未再修改；最终实窗仍对应同一构建。

- 两项旧断言修正后，包根运行`node scripts/test.mjs run test/product-app/desktop-session-view.spec.tsx test/product-app/desktop-page.spec.tsx test/theme-a2.spec.ts`：3文件154项通过。与前述68项存在重叠，不相加。见回归输出 `tmp/outputs/theme-a2-20261205-222017/gate-two-regressions-green.log`。
- 再次运行仓根`pnpm run gate`：66/66项通过，退出码0；quick模式expected/discovered/checked均为1409，skipped=0、failed=0。见复验日志 `tmp/outputs/theme-a2-20261205-222017/standard-gate-v2.log` 与复验退出码 `tmp/outputs/theme-a2-20261205-222017/standard-gate-v2-exit.json`。首轮失败证据保留。
- quick未覆盖`sage-release-worktree-clean`和`sage-idle-render`。标准gate不替代真实宿主、安装或全量视觉验收。
- 门禁后仅更新本记录与执行票据。16个源码、测试及fixture文件与门禁前哈希一致；未声称记录更新后再次运行整套门禁。

### 未运行

`gate:full`、真实宿主/MCP服务、安装验收、字体替换、默认密度与五套头像。未提交、推送或打包。125帧原稿仍等待新来源，不重复请求同一file/version。
