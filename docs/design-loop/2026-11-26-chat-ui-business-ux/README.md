# 会话层业务化改版 · 静态原型

- 规格：[会话层业务化改版规格](../../specs/2026-11-26-chat-ui-business-ux-spec.md)
- 决策：[ADR-0546](../../adr/ADR-0546.md)
- 文件：`prototype.html`（单文件，无依赖，假数据）。用浏览器直接打开。
- 切换状态：URL hash `#running`、`#done`、`#approval`、`#failed`、`#empty`；页面底部有切换条。
- 深色：加查询参数 `?theme=dark`。隐藏切换条：`?sw=0`。
- 截图：`shots/{state}.png` 与 `shots/{state}-dark.png`，1440×900，Chrome headless 生成。

## 状态与规格对照

| 状态 | 截图 | 规格条目 |
| --- | --- | --- |
| 运行中 | `shots/running.png` | §5.1 轮次状态条（运行中展开）、§5.4.1 运行中输入框（插话 / 停止） |
| 完成带成果 | `shots/done.png` | §5.1 完成折叠、§5.2 回复操作、§5.3 成果卡、§5.4.2 回执、§5.5 右栏自动预览、§5.7 后续建议 |
| 等待审批 | `shots/approval.png` | §5.4.2 处理卡替换输入框、§5.6 等你处理计数与徽标 |
| 失败 | `shots/failed.png` | §5.1 没有完成、§6.4 失败文案 |
| 空态 | `shots/empty.png` | §5.8 场景模板卡 |

## 原型的限制

- 只表达布局、层级与文案。交互（展开、弹层、抽屉）未实现。
- 颜色与尺寸取自 `apps/sage-shell/src/product/theme-tokens.ts`。实现时以 token 为准，不以原型像素为准。
- 文案为示例。最终文案以 `desktop/session-copy.ts` 为唯一来源。
