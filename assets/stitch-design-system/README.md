# Stitch Design System Assets (`SageOS_APP_V2.0` · v2.7)

本目录保存由 Google Stitch V2 Canvas（`/mcp/v2`）与 `@google/design.md@0.4.0` 同步沉淀的设计系统资产。页面结构与左侧栏拓扑的唯一权威仍为 Figma `dnmr3E1NLP19pX3X3ZSRxo`（见 [ADR-0631](../../docs/adr/ADR-0631.md)）；颜色、字体、四层圆角（`6 / 10 / 14 / 999 px`）、模态框解剖结构与视觉工艺单点契约见 [apps/sage-shell/DESIGN.md](../../apps/sage-shell/DESIGN.md)（v2.7）与 [ADR-0642](../../docs/adr/ADR-0642.md)。

## 目录清单

- [tokens.dtcg.json](tokens.dtcg.json)：从 [apps/sage-shell/DESIGN.md](../../apps/sage-shell/DESIGN.md) v2.7 导出的 W3C DTCG 令牌文件（32 色板、8 级排版、4 级圆角、6 级间距、36 项组件契约）。
- [tokens.css](tokens.css)：从 [apps/sage-shell/DESIGN.md](../../apps/sage-shell/DESIGN.md) v2.7 导出的标准 CSS Custom Properties 令牌表（`--format css-vars`）。
- [tailwind.config.js](tailwind.config.js)：Stitch V2 画布工作区同步生成的令牌映射配置。
- [metadata.json](metadata.json)：Stitch V2 项目 `SageOS_APP_V2.0`（`projects/11167952065278097692`）、根级 `DESIGN.md` 画布节点（`node_7051428679362049440`）与桌面重设计画屏索引。
- [screens/sage-task-home.png](screens/sage-task-home.png)：桌面任务主页视觉参考图。
- [screens/sage-rounded-dialog-system.html](screens/sage-rounded-dialog-system.html) / [screens/sage-rounded-dialog-system.png](screens/sage-rounded-dialog-system.png)：Stitch 2.7 `14px` 圆角模态对话框与高风险确认框体系（`node_4377864920773457872`）。
- [screens/sage-editorial-rounded-session.html](screens/sage-editorial-rounded-session.html) / [screens/sage-editorial-rounded-session.png](screens/sage-editorial-rounded-session.png)：Stitch 2.7 `14px` 圆角会话画布、高风险审批坞与底部输入区体系（`node_15036800567861827009`）。

## 复现与校验命令

1. 校验 `DESIGN.md` 契约合规性（要求 `0 errors / 0 warnings`）：

   ```bash
   pnpm run design:lint
   ```

2. 从 `DESIGN.md` 重新导出 DTCG 与 CSS 令牌：

   ```bash
   npx --yes @google/design.md@0.4.0 export apps/sage-shell/DESIGN.md --format dtcg > assets/stitch-design-system/tokens.dtcg.json
   npx --yes @google/design.md@0.4.0 export apps/sage-shell/DESIGN.md --format css-vars > assets/stitch-design-system/tokens.css
   ```

3. 校验 `DESIGN.md` 与 [theme-tokens.ts](../../apps/sage-shell/src/product/theme-tokens.ts) 同步性：

   ```bash
   pnpm --dir apps/sage-shell exec vitest run test/product-app/desktop-design-md-sync.spec.ts
   ```

## 安全边界

- 本目录禁止写入任何 API Key、Token、账号凭证或个人隐私信息。
- 本目录内容仅作为设计系统对照与令牌导出产物；运行时构建与离线打包不依赖外网访问 Stitch 服务。
