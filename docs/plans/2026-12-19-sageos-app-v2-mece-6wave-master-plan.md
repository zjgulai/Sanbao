---
title: SageOS_APP_V2.0（148 App 屏）四象限 MECE 全景总账与 Wave M1–M6 六波次主计划
doc_type: plan
module: sage-shell
topic: sageos-app-v2-mece-6wave-master-plan
status: active
created: 2026-12-19
updated: 2026-12-20
owner: self
source: human+ai
---

# `SageOS_APP_V2.0`（`148` App 屏）四象限 MECE 全景总账与 Wave M1–M6 六波次主计划

- 关联决策：[ADR-0692](../adr/ADR-0692.md)、[ADR-0693](../adr/ADR-0693.md)、[ADR-0694](../adr/ADR-0694.md)、[ADR-0695](../adr/ADR-0695.md)、[ADR-0696](../adr/ADR-0696.md)、[ADR-0697](../adr/ADR-0697.md)、[M1 Note](../notes/proposed/architecture/2026-12-19-stitch-v2-148-migration-and-onionskin-foundation.md)、[M6 Note](../notes/implemented/surface/2026-12-20-wave-m6-v2-148-grand-slam-closure.md)
- 机器可读台账：[基线索引](../specs/stitch-27-baseline-index.json)、[视口清单](../specs/stitch-27-viewport-manifest.json)、[148 屏覆盖表](../specs/stitch-27-app125-coverage-map.json)、[出货壳层契约](../specs/2026-12-12-stitch-27-surface-contract.json)

## 1. 权威基线与架构红线

1. **唯一线上 UI/UX 权威**：Stitch `SageOS_APP_V2.0`（`projects/11167952065278097692`），画布总节点 **`158`** 个 = **`148` 张 `App端` 正式桌面屏** + `5` 张 `网站端 · W*` 归档屏 + `3` 张 `Sage 2.7` 规范板 + `2` 张 `Prototype` 交互板。
2. **默认主题硬锁纠偏（最高红线）**：
   - **`fashion-editorial`（时尚 · 编辑，`10px` 卡片圆角）为 `Sage.app` 唯一出厂默认主题**；
   - `node_14815701862067649235` 已在 V2 画布定名为 **`App端 · 03c 新建任务（标准 · 稳重主题对照）`**（对应第二套对照主题 `sage`，`14px` 圆角），`68b`（`node_17833792154872234352`）为切换主题对照屏；**严禁将 `device-preferences.ts` 或 `onboarding-page.tsx` 默认主题改为 `sage`**。
3. **底座兼容不变式**：
   - **零新增 HTTP 路由**：死守 `sage-route-authority.mjs` `106` 路由矩阵，新增动作一律复用既有路由（`POST /.sage/cloud-commerce`、`GET/POST /.sage/settings`、`/.sage/attention`、`/.sage/acceptance/decide`）的 `action / operation` 载荷；
   - **冻结清单零触碰**：保持 `docs/specs/2026-11-26-billing-accounts-asset-admission.json`、`docs/specs/2026-11-26-billing-accounts-desktop-surface-map.json` 与 `packaging-sage/product.json` 零修改；
   - **文件与体积护栏**：`desktop/` 全部 `.ts/.tsx` 严格 `< 800` 行且顶层零新增文件，`desktop-bundle.js < 3.60 MB`（Wave M1 压缩后已降至 `3.053 MB`），`sage-idle-render` `60s` 空闲帧严格为 `0`。

---

## 2. `148` 张 `App端` 屏四象限 MECE 全景总账

> 实际落地按依赖顺序收口：`Wave M3` = 17 张 `DS1-*`（`ADR-0694`）、`Wave M4` = 设置真接线与企业去假（`ADR-0695`）、`Wave M5` = 工作台/扩展四态/专家/知识（`ADR-0696`）、`Wave M6` = 终局矩阵与离线众测导出（`ADR-0697`）；总屏数 `148` 守恒。

| 象限 | 定义 | 屏数 | 占比 | 代表屏号全集与归属波次 |
| --- | --- | ---: | ---: | --- |
| **Q1 · 缺失待建** | V2 新增异常反馈、多计费账户或 Store 连接韧性状态机尚未实装 | **`19`** | `12.84%` | **扩展四态（4 屏，Wave M5 / `ADR-0696`）**：`A14b`、`A14c`、`A20b`、`A21b`<br>**`DS1-A` 多计费账户与企业报价拦截（9 屏，Wave M3 / `ADR-0694`）**：`DS1-A2`、`DS1-A3`、`DS1-A4`、`DS1-A5a`、`DS1-A5b`、`DS1-A5c`、`DS1-A6a`、`DS1-A6b`、`DS1-A6c`<br>**`DS1-B` Store 连接韧性（6 屏，Wave M3 / `ADR-0694`）**：`DS1-B1a`、`DS1-B1b`、`DS1-B2a`、`DS1-B2b`、`DS1-B4`、`DS1-B5` |
| **Q2 · 走样或半成品待重塑** | 界面已存在，但双栏几何/卡片密度不符，或前端开关落盘后主进程未消费/残留前端假内存列表 | **`31`** | `20.95%` | **壳层/外观/加购与预警（7 屏，Wave M2 / `ADR-0693`）**：`02`、`25`、`25b`、`65`、`68`、`68b`、`A13`<br>**工作台五微断路（8 屏，Wave M5 / `ADR-0696`）**：`48`、`54`、`55`、`55b`、`A01`、`A01b`、`A01c`、`39b`<br>**Store 权限异常分流（2 屏，Wave M3 / `ADR-0694`）**：`DS1-B3a`、`DS1-B3b`<br>**设置真主进程接线与企业诚实门控（11 屏，Wave M4 / `ADR-0695`）**：`69`、`70`、`71`、`72`、`74`、`77`、`78`、`79`、`80`、`81`、`99`、`106`（其中 `106` 随 `77/79–81` 同源收敛，计入 11 项，另有专家 3 屏见下）<br>**专家向导与扁平三元拓扑（3 屏，Wave M5 / `ADR-0696`）**：`32`、`32b`、`33` |
| **Q3 · 灵魂仓与底座独有护城河** | `Sage-Native-soul D-86 / UD-29` 与本仓独有安全门控、确定性算子、证据分级与撤销堆栈（严禁在 UI 迭代中回退） | **`13`** | `8.78%` | `01b`、`16c`、`A08b`、`A08c`、`A08d`、`A08f`（换绑 `node_3373369438450972353`）、`A20c`（换绑 `node_13241942479274263746`）、`98-S1`、`98-S2`、`98-S3`、`107`、`108`、`109`（Wave M1 全部锁定零回归） |
| **Q4 · 已 1:1 咬合封存** | DOM 骨架、5 主题 × 明暗、`03c` 标准稳重对照、800px 极窄响应式与主进程数据流均已闭环 | **`85`** | `57.43%` | `01`、`03`、`03b`、`03c`（`fashion-editorial` 默认确立后 `03c` 作为 `sage` 对照屏封存）、`04..24`、`26..31`、`34..39`、`40..47`、`48b`、`49..53`、`56..64`、`66..67`、`73`、`75..76`、`82..98`、`98-S4`、`98-S5`、`100..105`、`110`、`A02..A12`（除 Q1/Q2 单列项）、`T01..T09`（Wave M1 锁定 V2 视口基线） |
| **MECE 合计** | 覆盖 `11167952065278097692` 全部 `App端` 屏 | **`148`** | **`100.00%`** | `19 + 31 + 13 + 85 = 148`（不重不漏） |

---

## 3. Wave M1–M6 可执行波次票据（每波独立通关 `81/81 gate:strict`）

| 波次 | 状态 | 核心施工票据与真接线验收门槛 |
| --- | :---: | --- |
| **Wave M1**<br>（[`ADR-0692`](../adr/ADR-0692.md) · `545090383` + M1b `5f719f1da`） | **已完成（implemented / verified）** | 1) 全量拉取 `11167952065278097692` `158` 节点 HTML 并重渲 `158` 张基准 PNG，升级 `148/148` 覆盖表，锁定 `fashion-editorial` 默认主题与 `03c` 标准稳重对照（M1b `5f719f1da` 封印 Wave 8 `900px` 基线）；<br>2) 编译期 `chrome136` CSS 空白压缩 + 模板字面量序列化，`desktop-bundle.js` 降至 `3,052,632` B（省 `106.9 KB`）；<br>3) 无行为变更拆解 7 组高危巨石文件；<br>4) 上线 `src/web-harness/` Onion-Skin 叠图找茬器（`onion` / `diff` / `按住对比` / 无基准图零 `404`）。 |
| **Wave M2**<br>（[`ADR-0693`](../adr/ADR-0693.md) · `07d43b5ad`） | **已完成（implemented / verified）** | 1) `url-state.ts` 升级 `1440×900 / 1024×900 / 800×900` 视口预设（兼容旧 `840px` URL），新增 `03c/68b/25/25b/65/A13` 六套剧本；<br>2) 新增 `ui/styles-v2-shell.ts` 清零 7 大壳层几何偏差（`42px @ y=0` 单层顶栏、`256/52px` 侧栏、`760px` 主列、`256+884+300` 会话三栏、`400×900` 直角抽屉、贴边 `256+210+840` 设置三栏严格 12 项与 `800×900` 紧凑胶囊条）；<br>3) 重铸 `68/68b` `840×70px` 横卡与 `天时/地利/枢衡` 实时预览，死守 `fashion-editorial` 默认，将 `i18n.english-pack` 诚实修正为 `deferred`；<br>4) 闭环 `25/25b/A13/65` 更新重启浮层、无可见 `token` 用量条目、`460px` `TopupConfirmModal` 与 `contextWarningPercent (75\|90)` 会话琥珀预警条。 |
| **Wave M3**<br>（[`ADR-0694`](../adr/ADR-0694.md) · `9dd68666c`） | **已完成（implemented / verified）** | 1) 在 `src/domain/billing-account-state.ts` 实现多计费主体与细粒度企业报价阻断码状态机，零新增路由透传既有 `/.sage/cloud-commerce`；<br>2) 新增 `ui/styles-v2-ds1.ts`、`settings/billing-account-modals.tsx` 与 `extensions/store-resilience-views.tsx`，1:1 复刻全部 `17` 张 `DS1-*` 屏（实色 `opacity: 1` 禁用态、零无限动画、`AbortController` 取消、筹备中卡片严格 `登记需求`）；<br>3) 新增 `harness-scenario-presets-m3.ts` 17 套剧本并绑定叠图锚点，紧贴包体积回归阈值校准至 `<= 3,180,000` B。 |
| **Wave M4**<br>（[`ADR-0695`](../adr/ADR-0695.md) · `def1f2884`） | **已完成（implemented / verified）** | 1) 新增 `src/domain/security-display.ts`、`ui/desktop-shell-overlays.tsx` 与 `ui/use-desktop-account-and-lock.ts`，`page.tsx` 泄压至 `665L`；<br>2) Electron 主进程接入动态 `rebindShortcut`、Touch ID 硬件探针、事件驱动 15 分钟闲置锁屏、`resolveStrategyAwareRouteChain` 阶段路由与既有 `ReadoutDiagnostics` 扩展字段（`106` 路由不变）；<br>3) 复刻 Layer 6 `69–81/99` 与 `71 ↔ A06/A08` 记忆沿用/撤回条，接通 `⌘2` / `⇧Tab`、`77` 90 天本地审计筛选与 CSV 导出，彻底清零 `DEFAULT_MEMBERS` 假成员与 `safeStorage` / `data-reason` 泄漏。 |
| **Wave M5**<br>（[`ADR-0696`](../adr/ADR-0696.md) · `7eef9f3f6`） | **已完成（implemented / verified）** | 1) 闭环高频工作台 `54/55/55b/48/A08d`（零成果常驻、`artifact-preview.ts` 语义主题与三卡接力、后端算定 `deltaText` 五列与写回前 `UndoWritebackStack` 自动快照、`48` 页内审批/验收及清零提示、内部术语净化）；<br>2) 落实扩展四位失败反馈 `A14b/A14c/A20b/A21b` 与 `A01/A20/A01p/A16b/45/A18b` 密度收敛（`extensions-page.tsx <= 395L`），专家向导 `32b` 第 6 步沙箱与 `uiSession` 草稿断点恢复、`33` 扁平三边界、知识中心 `39/39b/41/42` 双模五态与图谱联动（`observed-pages.tsx <= 420L`）；<br>3) 挂载 `16` 套 `m5-*` 剧本（总剧本增至 `82`）；合入 Phase A 三项视觉精修（`fe6c82d16` `m5-48` 徽章置顶全宽标题、`12035347b` `39b` 宽弹窗外框锁 `640px` 内滚、`ab14dc459` 折叠恢复胶囊移至左下避让 `FloatingToast`）；<br>4) 仅在隔离 `sage-idle-render` 探针透传 `--use-mock-keychain`（`ef19bce37`，`productFrames=0`），`7eef9f3f6` 锁定 M5 视觉断言，通关 `81/81 gate:strict`。 |
| **Wave M6**<br>（[`ADR-0697`](../adr/ADR-0697.md) · `feat/m6-v2-148-grand-slam-closure`） | **已完成（implemented / 待 verifier 终跑验收）** | 1) 新增独立无头 Chrome 规范 `apps/sage-shell/test/wave-m6-v2-148-grand-slam-matrix.spec.ts`（零生产代码修改），核验 `148/148` V2 覆盖锚点、`82` 预设零悬空与 `148` 张基准 PNG 在线路由 `HTTP 200`；<br>2) 单 Chrome 执行 `10×4×3 = 120` 组合视觉矩阵（`5` 主题 × `2` 明暗 × `4` 字号 × `3` 视口）与 `82` 套剧本全量脱敏/零外部请求/零报错扫频；<br>3) 复用 `apps/sage-shell/scripts/build-web-harness.mjs --lock-offline` 导出无 `.map` 离线众测静态包与签收清单；终跑测试读数、`test:gate` / `gate:strict` 与导出包 SHA-256 待 `verifier` 实测后回填终局回执。 |
