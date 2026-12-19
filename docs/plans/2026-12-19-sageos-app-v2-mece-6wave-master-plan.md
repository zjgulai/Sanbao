---
title: SageOS_APP_V2.0（148 App 屏）四象限 MECE 全景总账与 Wave M1–M6 六波次主计划
doc_type: plan
module: sage-shell
topic: sageos-app-v2-mece-6wave-master-plan
status: active
created: 2026-12-19
updated: 2026-12-19
owner: self
source: human+ai
---

# `SageOS_APP_V2.0`（`148` App 屏）四象限 MECE 全景总账与 Wave M1–M6 六波次主计划

- 关联决策：[ADR-0692](../adr/ADR-0692.md)、[M1 Note](../notes/proposed/architecture/2026-12-19-stitch-v2-148-migration-and-onionskin-foundation.md)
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

| 象限 | 定义 | 屏数 | 占比 | 代表屏号全集与归属波次 |
| --- | --- | ---: | ---: | --- |
| **Q1 · 缺失待建** | V2 新增异常反馈、多计费账户或 Store 连接韧性状态机尚未实装 | **`19`** | `12.84%` | **扩展四态（4 屏，Wave M3）**：`A14b`、`A14c`、`A20b`、`A21b`<br>**`DS1-A` 多计费账户与企业报价拦截（9 屏，Wave M4）**：`DS1-A2`、`DS1-A3`、`DS1-A4`、`DS1-A5a`、`DS1-A5b`、`DS1-A5c`、`DS1-A6a`、`DS1-A6b`、`DS1-A6c`<br>**`DS1-B` Store 连接韧性（6 屏，Wave M4）**：`DS1-B1a`、`DS1-B1b`、`DS1-B2a`、`DS1-B2b`、`DS1-B4`、`DS1-B5` |
| **Q2 · 走样或半成品待重塑** | 界面已存在，但双栏几何/卡片密度不符，或前端开关落盘后主进程未消费/残留前端假内存列表 | **`31`** | `20.95%` | **壳层/外观/加购与预警（7 屏，Wave M2）**：`02`、`25`、`25b`、`65`、`68`、`68b`、`A13`<br>**工作台五微断路（8 屏，Wave M3）**：`48`、`54`、`55`、`55b`、`A01`、`A01b`、`A01c`、`39b`<br>**Store 权限异常分流（2 屏，Wave M4）**：`DS1-B3a`、`DS1-B3b`<br>**设置真主进程接线与企业诚实门控（11 屏，Wave M5）**：`69`、`70`、`71`、`72`、`74`、`77`、`78`、`79`、`80`、`81`、`99`、`106`（其中 `106` 随 `77/79–81` 同源收敛，计入 11 项，另有专家 3 屏见下）<br>**专家向导与扁平三元拓扑（3 屏，Wave M6）**：`32`、`32b`、`33` |
| **Q3 · 灵魂仓与底座独有护城河** | `Sage-Native-soul D-86 / UD-29` 与本仓独有安全门控、确定性算子、证据分级与撤销堆栈（严禁在 UI 迭代中回退） | **`13`** | `8.78%` | `01b`、`16c`、`A08b`、`A08c`、`A08d`、`A08f`（换绑 `node_3373369438450972353`）、`A20c`（换绑 `node_13241942479274263746`）、`98-S1`、`98-S2`、`98-S3`、`107`、`108`、`109`（Wave M1 全部锁定零回归） |
| **Q4 · 已 1:1 咬合封存** | DOM 骨架、5 主题 × 明暗、`03c` 标准稳重对照、800px 极窄响应式与主进程数据流均已闭环 | **`85`** | `57.43%` | `01`、`03`、`03b`、`03c`（`fashion-editorial` 默认确立后 `03c` 作为 `sage` 对照屏封存）、`04..24`、`26..31`、`34..39`、`40..47`、`48b`、`49..53`、`56..64`、`66..67`、`73`、`75..76`、`82..98`、`98-S4`、`98-S5`、`100..105`、`110`、`A02..A12`（除 Q1/Q2 单列项）、`T01..T09`（Wave M1 锁定 V2 视口基线） |
| **MECE 合计** | 覆盖 `11167952065278097692` 全部 `App端` 屏 | **`148`** | **`100.00%`** | `19 + 31 + 13 + 85 = 148`（不重不漏） |

---

## 3. Wave M1–M6 可执行波次票据（每波独立通关 `81/81 gate:strict`）

| 波次 | 状态 | 核心施工票据与真接线验收门槛 |
| --- | :---: | --- |
| **Wave M1**<br>（`ADR-0692` · 权威切换、瘦身、拆巨石与叠图器） | **已完成** | 1) 全量拉取 `11167952065278097692` `158` 节点 HTML 并重渲 `158` 张基准 PNG，升级 `148/148` 覆盖表，锁定 `fashion-editorial` 默认主题与 `03c` 标准稳重对照；<br>2) 编译期 `chrome136` CSS 空白压缩 + 模板字面量序列化，`desktop-bundle.js` 降至 `3,052,632` B（省 `106.9 KB`）；<br>3) 无行为变更拆解 7 组高危巨石文件（`274~603` 行）；<br>4) 上线 `src/web-harness/` Onion-Skin 叠图找茬器（`onion` / `diff` / `按住对比` / 无基准图零 `404`）。 |
| **Wave M2**<br>（壳层双栏 `210+840`、更新胶囊、缓存浮层、加购与上下文琥珀水位） | 待启动 | 1) **M2-T1（`68 / 68b / 02`）**：统一设置页 `210px + 840px` 双栏几何，保持 `fashion-editorial` 默认徽标与 `68b` 主题实时预览，将 `6` 处静态 `DESKTOP_COPY` 迁至 `useDesktopCopy()` 并对未完备英文包施加诚实门控杜绝“半英半中”；<br>2) **M2-T2（`25 / 25b`）**：补齐顶栏更新胶囊就绪重启确认弹窗与左下角 `cacheWriteTokens` + 云端 Credits 进度条浮层；<br>3) **M2-T3（`A13 / 65`）**：常驻渲染 `75% / 90%` 上下文预警水位切换卡并跨组件联动会话顶栏琥珀色预警横幅；对齐 `65` 加购官网计费跳转 URL 与诚实会话说明。 |
| **Wave M3**<br>（工作台五大微断路闭合 + 扩展四态失败反馈） | 待启动 | 1) **M3-T1（`A14b / A14c / A20b / A21b`）**：扩展管理首次读失败整板 `StatePanel`（`A14b`）、刷新失败顶条保列表（`A14c`）、市场安装失败右下角 `44px` 危险 `FloatingToast`（`A20b`）与详情抽屉安装按钮下方行内红字（`A21b`）；<br>2) **M3-T2（`54 / 55 / 55b`）**：修复 `54` 无活跃事项时整块消失问题（自动拉取 `scope=all` 跨任务成果）；消除 `artifact-preview.ts` 硬编码暗绿底色并在 `55` 补齐「交译境 / 交律衡 / 沉淀自动化」三接力入口；在 `excel-diff-engine.ts` 覆写前将原表字节推入 `16c` `UndoWritebackStack`；<br>3) **M3-T3（`48 / A01 / A01b / A01c`）**：`48` 收件拍板台并联 `/.sage/attention` 跨事项审批与 `decideDesktopAcceptance` 原地验收推进下一条；`A01/A01b` 收敛页内「我的工作流 \| 市场 · 工作流」双签与 `R1–R4` 四层卡片密度，补齐 `A01c` 多语言 Listing 本地化样板。 |
| **Wave M4**<br>（17 张 `DS1-*` 云计费多账户与 Store 连接韧性状态机） | 待启动 | 1) **M4-T1（`DS1-A2..A5c`，6 屏）**：零改动 `2026-11-26` 冻结清单与 `106` 路由，在 `POST /.sage/cloud-commerce` 扩展多计费账户列表/切换/失效回退动作，落地计费账户展开选择器、首次引导、切换确认弹窗与三态失效/空账户面板；<br>2) **M4-T2（`DS1-A6a..A6c`，3 屏）**：保留云端报价精确阻塞枚举与 `payerRole`，在 `SessionQuoteCard` 分化渲染成员共享封顶、成员遇企业池不足与管理员直通加购；<br>3) **M4-T3（`DS1-B1a..B5`，8 屏）**：补齐 Store 首次不可达整板、中途断网本地只读横幅、刷新失败保列表、无缓存读取失败、角色化登录/关联引导 CTA、加载骨架 + `AbortController` 取消与余额同步失败离线禁写锁。 |
| **Wave M5**<br>（设置真主进程接线 + 企业 `77` 本地审计与 `79–81` 去假内存） | 待启动 | 1) **M5-T1（`69 / 72 / 78`）**：主进程接入 macOS `systemPreferences.promptTouchID`、`powerMonitor` 15 分钟闲置本地锁屏与 `root-owner.json` `0600` 归属回执查看（`69`）；动态重注册用户录制的 `globalShortcut` 与 `⌘2 / ⇧Tab` 快捷键且保持 `0` 空闲帧（`72`）；`auto-updater.ts` 消费 `Stable / Beta` 更新通道（`78`）；<br>2) **M5-T2（`70 / 71 / 74 / 99`）**：`model-routing.ts` 真实消费 `modelRoutingStrategy` 与三阶段模型配置（`70`）；会话流挂载「已带入记忆 / 撤回新记忆」显形回执条（`71`）；个人资料支持市场/品类自定义标签增删与云端只读套餐摘要（`74 / 99`）；<br>3) **M5-T3（`77 / 79 / 80 / 81 / 106`）**：`77` 接入本机 `organization-policy.ts` 只读策略与 `c07-ledger.ts` 90 天落盘审计筛选/导出；遵照 `UD-29` 彻底清除 `79–81` 前端假内存成员列表 `DEFAULT_MEMBERS` 与假写状态，保留纯粹诚实的 `FeatureGateNotice` + 本机只读身份事实。 |
| **Wave M6**<br>（专家向导沙箱试跑、知识双模五态与 `148/148` Onion-Skin 终审合流） | 待启动 | 1) **M6-T1（`32 / 32b / 33`）**：7 步新建专家向导草稿自动断点持久化与第 6 步受限沙箱试跑核验（`32 / 32b`）；`33` 专家资料页拆解并重塑为扁平 `border-tertiary` 三元组装与 90 天交接拓扑流向图；<br>2) **M6-T2（`39b`）**：抽离共享 `ScopeDualModePicker`（多选资源树勾选 + 容器 ID 校验五态徽标）同时赋能外部知识库创建与范围编辑弹窗；<br>3) **M6-T3（终审收官）**：通过 Web Harness Onion-Skin 对 `148/148` `App端` 屏完成逐屏视觉与 `10×4×3` 无头 Chrome 矩阵复验，`81/81 gate:strict` 零跳过满贯闭环。 |
