# `Sanbao` × Stitch `2.7`（`135` 屏）× `Zero-Fork Web Harness` 技术规格

- 关联 ADR：[ADR-0689](../adr/ADR-0689.md)
- 视觉权威：`SageOS`（`projects/9802098687329149060`），`135` 屏索引 [stitch-27-baseline-index.json](stitch-27-baseline-index.json) 与出货壳层契约 [2026-12-12-stitch-27-surface-contract.json](2026-12-12-stitch-27-surface-contract.json)
- 主题权威：[DESIGN.md](../../apps/sage-shell/DESIGN.md)

## 1. 基线与构成（`135` 屏）

- **全集**：`125` 个 `App端` 屏 + `5` 个 `网站端` 屏 + `2` 个 `Prototype` 屏 + `3` 个规范板 = **`135` 屏**。
- **Wave H0 新增锁定 2 屏**：
  1. `node_4784693639263714198`（`A08f` 会话确定性业务核算卡，`1280×884`）
  2. `node_9717099689750724769`（`A20c` Store 接入计划核验与四态回执抽屉，`1280×1024`）

## 2. Zero-Fork Web Harness 架构规范

1. **资源路径同构（`src/product/asset-url.ts`）**：
   - Electron 运行期未设置 `globalThis.__SAGE_WEB_ASSET_BASE__`，`resolveProductAssetUrl('/assets/...')` 原样返回 `/assets/...`。
   - Web Harness 入口设置 `__SAGE_WEB_ASSET_BASE__ = '.'`，使 `265` 张主题 WebP 头像与 `53` 张回退头像解析为 `./assets/experts/...`，同时兼容站点根路径与任意子路径部署。
   - 静态导出脚本构建 `index.html` 时将头部 `SAGE_FONT_FACE_CSS` 中的 `url(/assets/fonts/` 重写为 `url(./assets/fonts/`，`src/product/fonts.ts` 本身维持 Electron 原始契约不变。
2. **传输层双模拦截（`src/web-harness/harness-transport.ts`）**：
   - 仅拦截 `pathname.startsWith('/.sage/')`，静态资源直通原生 `fetch`。
   - `mode=fixture`（默认离线众测）：提供闭环 DTO 状态机，覆盖 `bootstrap`、`device-preferences`、`settings`、`state`、`cloud-commerce`、`session/stream`（Web `ReadableStream` SSE）等路由，并内置 `9` 套确定性流式/异常/安全剧本。
   - `mode=live`（本地联调）：透传 `/.sage/*` 至同源 `/_live_proxy` 或指定 `?apiOrigin=http://127.0.0.1:...`。
3. **URL Query 状态驱动（`src/web-harness/url-state.ts`，零 `localStorage`）**：
   - 参数：`?mode=&apiOrigin=&theme=&colorMode=&scale=&viewport=&page=&scenario=&hud=&embedded=`。
   - 窄窗断点模拟（`1280×840`、`1024×840`、`800×840`）通过独立同源 `<iframe src="./index.html?embedded=1&...">` 触发真实 CSS `@media` 与 `window.innerWidth` 响应规则。
4. **分层隔离与门禁兼容性**：
   - `scripts/gates/sage-architecture-rules.mjs` 注册 `web-harness` 仅允许单向消费，生产层禁入。
   - 输出目录默认落至 `apps/sage-shell/dist/web-harness/`（已被 `.gitignore` `dist/` 规则忽略），含 `0` `.map` 文件、新增 `0` runtime npm 依赖。
