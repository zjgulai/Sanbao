---
title: billing-accounts 桌面复用升级执行票据
doc_type: workflow
module: sage-shell
topic: billing-accounts-desktop-reuse-tickets
status: stable
created: 2026-11-26
updated: 2026-11-27
owner: self
source: human+ai
---

# billing-accounts 桌面复用升级执行票据

- 方案已批准；总表53票与[根归属子票据](2026-11-26-sage-root-ownership-tickets.md)25票共78票。BR-01准入、BR-02设计、BR-04组件基座、BR-05导航／搜索、BR-40外观设备偏好、BR-41快捷键同源、BR-18后端最小闭包、BR-19 Native bearer鉴权、BR-20个人商务DTO与BR-52隔离IdP商务scope已完成；BR-03因必需实施片未展开而blocked；其余未实施。loop保持停止。`stable`是文档状态，不是实现状态。
- 决策：[ADR-0542](../adr/ADR-0542.md)；规范：[复用规格](../specs/2026-11-26-billing-accounts-desktop-reuse-spec.md)。
- 页面／画板唯一清单：[surface-map](../specs/2026-11-26-billing-accounts-desktop-surface-map.json)。
- 原型冻结：`lillian-maker/Sage-2.0@aecc23cbe39d7fb6e8e64454ac7a3592fa9e93f7`。只读源，不整分支覆盖当前账号分支或生产镜像。
- Sage基线：`6a519dc3add990429eda88844a3f0303611a0ed9`；账号分支基线：Sage-2.0 `ce7bc0ceed944b324e962bce80c6085f5ab0b6db`。开票时重新核对，不依赖旧dirty候选。
- 初次授权只形成文档；后续BR-01～02执行边界保留在[R0受控loop](2026-11-26-billing-accounts-r0-loop.md)。其提交/推送已经单独授权完成。本次追加授权仅为BR-03前置核对与拆票，不含产品实施、实验、Keychain、迁移、生产、付费、发布或再次提交/推送。

## 0. 每票通用合同

1. 实验、合同、计划或实施票的 `executionFit: fits-one-run` 只对应本票单一结果；若缺少领域能力、需新架构或超过5–7个实际任务，停票拆分。汇总票只验收已完成实现，不承担隐藏实施；未展开义务不视为可执行票，不能靠扩大allowlist继续。
2. `pending`表示未实施；`blocked`表示缺少具名前置；`decision-blocked`表示需后续业务裁决；`awaiting-signoff`表示设计已复核但未获用户签认，不是completed。本文Red/Green全部是**待执行判据**，不是既有通过证据。
3. `P`是60条审计编号的唯一主责。`S`是横切／二次验证，不重复算页面。5条暂缓、1条设计展示板由BR-01负责处置登记，不是补实现。
4. 先查实际源码、依赖、测试和文档，再复用。原型静态按钮、演示adapter、ORM running、安装登记不能替代真实能力。禁止新建平行任务库、知识库、执行器、身份或账本。
5. 允许文件缩写：`P/`＝`apps/sage-shell/src/product/app/desktop/`；`M/`＝`apps/sage-shell/src/main/`；`AS/`＝`apps/sage-shell/src/appservice/`；`T/`＝`apps/sage-shell/test/`；`S2/`＝Sage-2.0仓根。各票同名/同域测试与一篇Note/ADR留痕可随票修改。具体新增文件先在票中登记，不把目录通配符当全目录重构授权。
6. `page.tsx`、`main/index.ts`、`AS/contracts.ts`、路由矩阵、授权表、主题入口、公共组件、Django models/migrations为单writer锁点。票据独立不等于可同时改共享文件。只读评审可并行。
7. 每个数据或行为变更先运行负例，保存Red；实现后运行原负例、正常路径及存量回归。证据含命令、退出码、冻结版本、环境、分母、跳过项；截图必须绑定实际对象与状态。
8. 回退：UI票还原本票差异，不回滚已发生的业务效果；持久化票必须有旧格式读取、原子写入、备份及反向迁移或阻止降级；外部支付／工具操作不能重放。停票不清空数据、不放宽判据。
9. **每票都验证不回退清单**：BYOK、真实SSE、停止／恢复／未知结果、项目工单、终端／后台任务、工具目录、技能文件夹导入、记忆治理、安全文件预览、既有可编辑配置仍可达。
10. 首批准入范围为R0–R4。R1验收完成可作为核心切片候选；R2–R4各自收口后扩大范围。R5不阻塞首批新壳，不得借R2余额读取开放未经验收的托管购买。

### 验证命令与真实作用域

- Sage定向测试从仓根使用`cd apps/sage-shell && node scripts/test.mjs run`，后接该票真实存在的`test/...spec.ts(x)`。新增spec必须先落盘，再把精确命令登记到票据证据。包内test脚本已含run，不要重复传入。
- 类型检查从仓根使用`cd apps/sage-shell && pnpm run typecheck`。提交前在仓根执行`pnpm run gate`；推送前执行`pnpm run gate:full`。不得用旧门禁输出覆盖新diff。
- S2在独立测试配置／数据库下执行`manage.py test`并指定实际模块；先验证数据库目标和外部服务关闭。迁移须同时验证SQLite fixture与PostgreSQL隔离库；没有PostgreSQL证据就不能记迁移验收完成。
- Electron验收优先复用`apps/sage-shell/test/support/`和`packaging-sage/`已有探针。打包前先读ADR-0271及打包记录，另确认该次构建／签名的授权；不自行升级pin、版本或生产安装。
- 新增`/.sage/*`操作必须同步实际路由、台账、分类、授权、防火墙枚举和反向测试。契约中的拟议端口不算实现。
- 文档与source-map校验不代表产品验收。状态路径数不等于实际执行次数。

## 1. 阶段与排期

| 阶段 | 票据 | 交付结果 | 前置／出口 |
| --- | --- | --- | --- |
| R0 准入 | BR-01–02 | 来源、暂缓处置、数据根归属设计 | BR-01通过；BR-02设计已签认，R0结束，不自动进入BR-03 |
| R1 守卫前置 | [BR-54–66](2026-11-26-sage-root-ownership-tickets.md) | 消费端/OS存储实证、生命周期/维护合同、实施展开 | 必需实施票及O01–O22验收均完成才解除BR-03阻塞 |
| R1 本地核心 | BR-03–17 | 首次进入到真实交办、决定、成果验收 | BR-03仅汇总守卫验收；BR-16冷启动闭环＋BR-17带数据回退 |
| R2 个人商务 | BR-18–26、BR-52–53 | bearer资源接口、scope配置、首登建档、main客户端和个人商务页面 | BR-26须先通过BR-17本地验收，再完成跨仓隔离联调；不新增订阅锁或扣费 |
| R3 资源 | BR-27–36、BR-50 | 专家、知识、图谱、扩展和收件来源 | BR-50独立验收，不等待R2或R4 |
| R4 设置与自动化 | BR-37–45、BR-51 | 自动化、提醒、偏好与诊断 | BR-51独立验收；仅等待实际消费的资源前置 |
| 全壳汇总 | BR-46 | 跨阶段一致性回归 | 汇总BR-17、BR-26、BR-50、BR-51证据；不是阶段唯一出口 |
| R5 托管独立验收 | BR-47–49 | 已有托管服务的合规复用与用量结算 | BR-47后续裁决；BR-49不等于生产上线批准 |

主依赖：BR-01→{BR-02→BR-03，BR-04→BR-05}→BR-06→BR-07→BR-08。商务线由BR-18→BR-19分为BR-20资源DTO与BR-52签发配置，两者汇合到BR-21；BR-21→BR-53首登建档恢复→BR-24。BR-18–25、BR-52–53的实施不等待BR-17，但BR-26收口必须等待BR-17及商务前置。所有依赖以每票字段为准，不按票号或表格顺序机械阻塞独立工作。

## 2. R0 · 准入与数据归属

### BR-01 · 来源准入与页面处置台账
- **仓／状态／依赖／P**：Sage；completed；无；08、43、56–59。S＝全部60路由及4组全局面。
- **允许／复用**：surface-map、现有页面总账、UI契约、`DESIGN.md`、相关门禁与selftest；原型route/source清单。只为本升级治理，不改变当前导航期望。
- **任务**：核验冻结blob与60/229分母；逐frame登记实现／测试／暂缓／不适用及理由；登记素材来源与保留能力；把5个暂缓页、展示板及demo纳入禁止误开放的准入判据。
- **Red → Green**：遗漏或重复一条route/frame必须红；60条唯一主责、229帧具名归属、无临时路径依赖后绿；未验收状态仍pending。
- **停止／回退**：无法取得来源或授权、需推定第三方权利、计划删除未裁决能力时停；恢复本票文档与判据，不降低旧门禁。
- **首轮Red（2026-11-26）**：冻结源blob与60路由/229帧逐字段核对通过；准入Red为229/229帧缺独立implementation/verification记录及继承处置计划，且专用准入判据不存在，检查退出1。该Red只表示准入未就绪，不表示229个产品状态均未实现。随后素材取证曾触发硬停点；该停点经下述用户补证解除。
- **权利前置核查**：固定ref的tree为 `6297d09b453fc4e76bb290de77c40669e386f36c`。字体127个WOFF2属于6个家族，六族均有OFL 1.1正文。`app/src/assets/manifest.json`（blob `ef6ece106d7b04dee83ccc106f2b46e2b782a6a8`）的672条记录对应538个唯一文件且均存在；实际PNG/SVG共539个，`app/src/assets/icons/grid--639-238.svg`未登记。该manifest有node/名称/颜色等来源映射，无作者或许可字段。
- **补证结果（2026-11-26）**：用户已确认上述图标、PNG、头像与品牌素材“全部自有原创”；依据和范围只存[Note的素材归属补证](../notes/proposed/architecture/2026-11-26-billing-accounts-desktop-reuse.md#素材归属补证2026-11-26)。六族字体仍按OFL处理。该权利前置已解除；遗漏SVG在本仓来源清单登记，不改合作仓。准入Red后续修复与复验见下条记录，不能把声明当作逐帧实现或测试通过。
- **续作文件登记**：除既有surface-map外，新增 `docs/specs/2026-11-26-billing-accounts-asset-admission.json`（路径/摘要/权利依据，不复制二进制）、`scripts/gates/billing-desktop-reuse-admission.mjs`及`.test.mjs`；挂入 `scripts/gate.mjs` 的Sage准入检查和自测，连带更新scope自测的真实分母。只修改准入判据，不改变现行UI契约或产品代码。
- **实现与定向复验**：935个素材路径及6份OFL摘要与冻结源核对一致；229帧显式implementation/verification为pending，责任和处置按所属计划继承。专用CLI退出0，60 routes/229 frames、verified=0。独立复核发现权利scope可扩张、顶层status可假完成；补5个负例后先得到34 pass/5 fail（退出1），修复后专用39项＋现行Figma14项共53/53通过（退出0）。完整quick门禁旧回合因代码修订主动停止，不计通过；修复后的独立复核39/39通过，并用撤除约束的5个失败负例确认两处遗漏已闭合。`pnpm run gate`完整quick于2026-11-26退出0：63/63，objects 1250/1250，skipped=0；仅full/strict的工作树干净与空闲渲染2项未覆盖。BR-01完成只表示离线准入台账合格；229帧迁移验收仍pending，未证明产品运行或发布。

### BR-02 · 数据根归属设计与迁移合同
- **仓／状态／依赖／P**：Sage；completed；BR-01；无，S＝01、48、55。
- **允许／复用**：身份跨仓契约、identity/policy相关Note/ADR；只读现有`M/identity-*`、custody、数据根与trial机制。
- **任务**：区分新空根、A已绑定根、旧未绑定根、受支持试用；确定可恢复的隐私最小化绑定与撤销方案；定义A登出后B的读写拒绝、旧响应及在途执行收口；登记旧数据显式归属流程和降级边界。
- **Red → Green**：首次登录即可认领旧数据、试用默认接管A数据为反例；四种根状态和重启／换主体／取消流程都有判据并获设计签认才绿。
- **停止／回退**：无法证明归属则阻断认领，不能锁死旧用户后自动迁移；需要完整多账号分区或原始subject进入业务事件时停。本票不改运行行为。
- **设计签认（2026-11-26）**：用户明确回复“签认设计”；签认源稿SHA-256为 `2ea4a56c86d9688aee61aa110387d7b34818771ac0c2a91090fa1f636e93cae9`。已晋升[正式设计](../specs/2026-11-26-sage-root-ownership-spec.md)，决策登记[ADR-0543](../adr/ADR-0543.md)及其Note。旧草案仅保留转正链接，不再作为执行依赖。completed仅表示BR-02设计阶段完成，不授权BR-03。
- **设计复核**：现有identity/session、启动次序、trial与policy已做只读核查；双方向评审发现4处缺口，设计已修复受控恢复边界、跨数据根访问、运行期独占和登出/drain顺序。定向独立复核确认4项闭合。O01–O22共22个设计判据连续唯一，转正时逐字保留；没有执行这些产品场景，未迁移用户数据或读取Keychain。BR-03保持pending，loop保持停止。

## 3. R1 · 本地核心垂直切片

### BR-03 · 数据根身份守卫
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-54–78；无，S＝01、48、55。
- **类型／规模**：summary；仅汇总验收，不承担产品实现。子票完成不自动解除未展开实施义务。
- **允许／复用**：[根归属子票据](2026-11-26-sage-root-ownership-tickets.md)、已签认设计O01–O22、具名实施票证据与既有验收支撑；不在本票捎带修产品。
- **任务**：核对前置实证与实施展开；将全部必需实施票纳入直接依赖；逐项核对同版本unit负例、故障注入、跨进程和冻结签名App证据；验证不回退清单；仅在全部义务verified和最终判据完成后收口。
- **Red → Green**：研究/合同/计划完成冒充守卫完成、遗漏一个消费者或写入者、仅renderer隐藏均Red；所有展开义务和O01–O22证据完整才Green。前置通过但实施未展开或未完成时继续blocked。
- **停止／回退**：覆盖、平台或停止证明不足即停；发现缺陷回所属实施票，不扩大本票allowlist。不得用不安全旧版本回退、清空数据或放宽已签认判据解除阻塞。

### BR-04 · 可复用基础组件与主题适配
- **仓／状态／依赖／P**：Sage；completed；BR-01；无，S＝所有页面、确认／撤销及基础异常态。
- **允许／复用**：既有主题tokens、字体／头像／图标资产、`P/`共享组件与styles、`DESIGN.md`及设计尺度测试；冻结原型34个组件目录按实际依赖择取。
- **任务**：清点同源组件和资产并去重映射；复用Button/Modal/States/输入选择等而不引入第二ThemeProvider；保留语义tokens与高级偏好；验证focus/Esc/reduced-motion、长内容与部署字节预算。
- **Red → Green**：重复主题权威、焦点逃逸、空闲无限动画须红；已选组件在light/dark及880/1024/1280/1440样本可用；原始生成输入缺失不得称已可再生。
- **停止／回退**：素材授权不明或需整包迁入无用字体时停；组件按小批原子迁入，不删除旧消费者仍使用的实现。
- **首片实现（2026-11-27）**：冻结原型`app/src/components/`清点为34个目录。现有Sage已有`sg-button`/`sg-button-secondary`/`text-button`/`danger-button`、`icon-button`、`sg-dialog-backdrop`/`sg-dialog`、`FormField`和`StatePanel`；首片只补缺口，不迁入原型CSS或第二主题。新增`P/button.tsx`（Button、IconButton）、`P/dialog.tsx`（Modal、ConfirmDialog）、`P/choice-controls.tsx`（Checkbox、SegmentedControl）、`P/styles-ui.ts`；`state-panel.tsx`改用共享Button且保持原类名；`styles.ts`接入新样式表；`desktop-design-scale.spec.ts`与`theme-tokens.spec.ts`把新样式表纳入既有尺度/单一token owner判据。组件测试在`test/product-app/desktop-ui-primitives.spec.tsx`。
- **第二批（输入族，2026-11-27）**：新增`P/field-controls.tsx`（TextField、TextArea、Select、Switch、ChoiceChip）及对应样式。Select保留原生菜单与键盘模型，`label`映射为`aria-label`；Switch用`role="switch"`；ChoiceChip由调用方声明radio/checkbox。测试发现并修正了Select把`label`透传成未知属性的契约缺口。
- **第三批（展示族，2026-11-27）**：新增`P/display.tsx`（Card、CardHeader、PageHeader、InlineNotice、CountBadge、Kbd）。Card复用现有`.sg-card`，`flush`供带CardHeader的卡片贴边；PageHeader标题用DESIGN.md的20px页标题级；通知error为alert、其余为status。
- **合并证据**：定向`node scripts/test.mjs run test/product-app/desktop-ui-primitives.spec.tsx test/product-app/desktop-design-scale.spec.ts test/theme-tokens.spec.ts --maxWorkers=3`为33/33通过；三轮`pnpm run gate`均退出0，最终为63/63、objects 1256/1256、skipped=0（仅full/strict的`sage-release-worktree-clean`、`sage-idle-render`未覆盖）。这些是组件级证据，不是BR-04完成证据。
- **未完成**：Avatar、BackLink、IconTile、Menu、PersonRow、SearchField、StatusDot、StepMarker、Tabs、Tag、ActionBar及AppSidebar/Composer等页面专属组件尚未映射迁入；light/dark×880/1024/1280/1440浏览器样本已完成。未迁入组件由后续消费票按实际依赖择取，不再计入本票分母。
- **验收结果（2026-11-27）**：[组件样本证据](../evidence/2026-11-27-br04-component-gallery.json)。同一Electron 43.3.0渲染真实组件与CSS：light/dark×880/1024/1280/1440共8组，`scrollWidth`等于视口宽、零越界元素、组件计数一致、双主题背景分别为`rgb(255,255,255)`与`rgb(15,21,28)`；880与1440双主题已目视检查，动作按钮换行缺陷已修正。定向测试33/33，完整quick门禁63/63。截图与可重放HTML保存在`assets/sage-reference/screenshots/2026-11-27-br04-component-gallery/`。
- **预算裁决（2026-11-27）**：用户回复“放宽预算”。按[ADR-0544](../adr/ADR-0544.md)将DESIGN.md包体预算由5,400,000上调至5,410,000字节，并新增`build-renderer.mjs`构建期硬校验。实际产物5,404,302字节，余量5,698；去掉新样式表的同批基线为5,395,864，新增净增8,438。超限不再依赖人工读数；后续上调须新增ADR。BR-04按新预算完成。

### BR-05 · 壳导航与全局搜索
- **仓／状态／依赖／P**：Sage；completed；BR-04；无，S＝侧栏／菜单／搜索全局面。
- **允许／复用**：`P/desktop-sidebar-shell.tsx`、`page.tsx`、搜索/命令控件、styles；当前UI契约与其门禁同票；保留main原生窗口控制。
- **任务**：把原型route语义映射既有页面与对象上下文；接可逆展开、任务树及返回位置；复用全局搜索查询／命令导航；同票同步目标导航期望与反向测试，保持暂缓入口不可达。
- **Red → Green**：收起后无展开、搜索后丢来源上下文、放宽FramePolicy才通均红；鼠标和键盘可返回，分页搜索无漏项，窗口控件可用，原有高级入口保留。
- **停止／回退**：不创建第二运行壳、不复制原型模拟交通灯；依赖新URL信任范围则停；回退本票契约与UI须同版本。
- **首片实现（2026-11-27）**：侧栏导航按新主参照定序为搜索→专家→知识中心→扩展→收件→成果→自动化，进行中移到分隔线后；移除「工作／资源」分组标题。`docs/specs/2026-11-09-figma-final-surface-contract.json`的`navigation`与`belowDivider`同步，门禁文案改引ADR-0542 D1/BR-05，旧顺序断言同步更新。搜索用页内`searchOpen`状态保留来源页：⌘K 与侧栏搜索只打开浮层；Esc与新增「返回」按钮回到来源页，不再固定落「新任务」。`page.tsx`保持798行，未触800行上限。
- **首片证据**：定向`node scripts/test.mjs run test/product-app/desktop-page.spec.tsx test/product-app/desktop-p2-gaps.spec.tsx test/product-app/desktop-lifecycle-pages.spec.tsx test/paper-tiger-census.spec.ts --maxWorkers=3`为211/211；导航契约自测14/14；`pnpm run gate`为63/63、objects 1256/1256、退出0。三次门禁失败均已定位并修复：旧顺序断言两处、`page.tsx`超800行。
- **搜索浮层（2026-11-27）**：新增`SearchOverlay`，复用BR-04的Modal与`.search-dialog`样式；`navigate('搜索')`只打开浮层，源页保持挂载；Esc、背景点击与「返回」按钮关闭；选择页面命令或事项时先关浮层再导航；模态关闭不抢焦点，返回任务输入时显式聚焦输入框。旧内联搜索页分支已移除，`page.tsx`保持798行。浮层位于`main.product-surface`内，Electron全页扫描可读到「执行搜索」锚点。
- **浮层证据**：定向单元204/204（搜索、页面、行数上限）；Electron `all-pages-sweep` 1/1、62秒；完整quick门禁63/63、objects 1256/1256、退出0。
- **分页实现（2026-11-27）**：Host`session/search`改走`sessionQuery.searchSessions`，接受`limit`（1–50，默认20）与`cursor`并返回`nextCursor`；保留可见会话（cwd已解析）与`remoteAccess.allows`过滤，snippet仍截断240码点。main透传cursor与`nextCursor`，本地事项匹配移除20条静默上限。客户端`searchDesktop(query,cursor)`；浮层新增「加载更多会话结果」，按sessionId去重合并，末页移除按钮。`remoteAccess`已登记到`sage-service-consumption.json`（26条字面量服务）。
- **分页证据**：定向`test/host-bridge-endpoints.spec.ts test/search.spec.ts test/product-app/desktop-search.spec.tsx test/paper-tiger-census.spec.ts`为196/196；`pnpm run typecheck`退出0；完整quick门禁63/63、objects 1256/1256、退出0。游标传递、可见性/授权过滤、snippet上限、去重合并与末页隐藏均有正反例。侧栏与浮层未单独截图，Electron全页扫描已覆盖搜索锚点。

### BR-06 · 登录与首次引导
- **仓／状态／依赖／P**：Sage；pending；BR-03、BR-05；01、02。
- **允许／复用**：`P/login-page.tsx`、`first-run-frame.tsx`、`onboarding-page.tsx`、settings controller；已有Logto、凭证控制器及相关tests。
- **任务**：复用新布局但保留系统浏览器PKCE；保留受支持trial与BYOK接通步骤；分开主题预览和保存；统一首页／账号身份事实并保留清楚的拒绝路径。
- **Red → Green**：设置已登录而首页误称未登录、离开预览仍保存错误主题为Red；隔离空根完成登录/受支持trial→引导→可测BYOK配置并重启恢复为Green。
- **停止／回退**：新登录方式、Google启用、持久token或云引导标记超出本票；不改G6/G7认证清退状态。

### BR-07 · 新任务输入与开工确认
- **仓／状态／依赖／P**：Sage；pending；BR-06；03。
- **允许／复用**：`P/desktop-home-content.tsx`、`desktop-composer.tsx`、composer选择器、`use-quick-start.ts`及draft控制器；原型Composer/Kickoff/Picker组件。
- **任务**：迁入输入舱与上下文chips；接真实附件、专家、技能、模型handler；保留draft→prepare-confirm→convert→context→send；切对象保留合适草稿但丢弃旧请求回包。
- **Red → Green**：未确认就执行、按钮无handler、重复确认产生两次执行为Red；一次确认对应一次真实交办，拒绝／未知结果可核对，50条以上候选可访问。
- **停止／回退**：不创建云Task、不绕过Application Service；旧草稿可读，回退不重发已发请求。

### BR-08 · 任务会话与消息来源入口
- **仓／状态／依赖／P**：Sage；pending；BR-07；04、33。
- **允许／复用**：`P/session-view.tsx`、session子组件、`session-transport.ts`、inbox来源卡；真实SSE与现有消息/侧聊控制器。
- **任务**：接新对话、卡片与右栏层级；收件来源映射同一matter；保留工具结果、队列、消息编辑／分叉／侧聊；长历史和停止／恢复／未知结果只读真实事件。
- **Red → Green**：failed→waiting、skipped→done或10秒轮询替代SSE为Red；长会话逐页可读，来源与任务入口同对象，终态、队列和控制回执正确。
- **停止／回退**：不能用ORM状态／ACK补执行事实；消息ID/attempt改写或迁移不明则停；回退保留原事件和回执。

### BR-09 · 任务级编排投影
- **仓／状态／依赖／P**：Sage；pending；BR-08；11。
- **允许／复用**：现有`P/`编排视图、Playbook运行读模型、`M/main-playbook-wiring.ts`；原型节点与详情组合。
- **任务**：绑定matter/session/runRef；将真实DAG与节点来源投影到新布局；保留模板编辑、失败重跑及运行对象选择；未知阶段/费用/进度不猜填。
- **Red → Green**：按序硬分五阶段或选择错run为Red；并行/依赖/失败节点与真实run一致，可回到同一任务并保留编辑入口。
- **停止／回退**：需新DAG引擎或把观察操作变执行即停；图布局改变不修改原运行数据。

### BR-10 · 任务集合与筛选
- **仓／状态／依赖／P**：Sage；pending；BR-03、BR-05；05、10。
- **允许／复用**：`P/all-tasks-page.tsx`、`all-tasks-entry.tsx`、生命周期列表、`M/matter-list.ts`与matter-admin。
- **任务**：接表格／看板和工作区筛选；计数与行状态同一投影；保留项目工单和批量归档回执；处理全分页、空/失败/未知和无总数进度。
- **Red → Green**：只读首50条却称全集、无步数填0%为Red；50条以上可遍历、筛选计数一致、批量部分失败逐项可见。
- **停止／回退**：无共享事实不显示共享给我；不删除旧项目工单入口，数据回退不重放批量操作。

### BR-11 · 本机工作区详情与创建
- **仓／状态／依赖／P**：Sage；pending；BR-03、BR-05；06、09。
- **允许／复用**：`P/workspace-and-matter-pages.tsx`及编辑控件、`M/workspace-adoption.ts`、mutations/files和matter链接；原型主次布局。
- **任务**：接单工作区任务/资料布局；先选目录并确认后登记；保持cwd与授权根；移除登记和磁盘删除分开，成员共享入口按暂缓隐藏。
- **Red → Green**：取消表单仍登记、业务名冒充目录根为Red；目录选择/取消/登记/重启正确，已有任务文件零移动，读失败不伪空。
- **停止／回退**：多目录容器／云workspace／新共享权限不在本票；保留原登记和路径，回退不删目录。

### BR-12 · 工作区规则编辑与版本
- **仓／状态／依赖／P**：Sage；pending；BR-11；07。
- **允许／复用**：`P/workspace-rules-section.tsx`、`workspace-rules.ts`、`M/workspace-rules-store.ts`；原型独立编辑和历史区。
- **任务**：迁入规则布局；保留标题、长正文与逐条版本；接现有规则消费；恢复追加版本，冲突重读而非覆盖。
- **Red → Green**：200字截断旧规则、恢复覆盖旧版为Red；存量长内容摘要不变，修改/恢复/重启及任务规则注入可核对。
- **停止／回退**：不转换成Django整数组版本；不能无损转换则保留旧编辑入口并停票。

### BR-13 · 收件待决定队列
- **仓／状态／依赖／P**：Sage；pending；BR-08；32。
- **允许／复用**：现有收件/approval/acceptance/clarification/domain控件和`M/app-service-inbox-runners.ts`；原型DecidePanel布局，不搬RecoveryDemo。
- **任务**：聚合真实待决ID与来源；默认待决定；接批准/拒绝/验收/补充；旧通知工单迁入同一动作链，外部消息和来源配置分开。
- **Red → Green**：旧待决丢失、重复批准、5xx被当“必未执行”均红；结果未知必须核对，单一决定有单一回执，已读不触发批准。
- **停止／回退**：不删旧台账、不得出货demo；迁移映射不可逆则停，回退不得重放已决定对象。

### BR-14 · 本地跨任务成果库
- **仓／状态／依赖／P**：Sage；pending；BR-08；36。
- **允许／复用**：`P/artifacts.ts`与成果列表、`M/artifacts.ts`的listAllCards、既有AS读取；原型成果导航/表格。
- **任务**：接跨任务来源与类型过滤；独立保留待验收；真实分页与最近打开；隐藏云共享，归档元数据不映射为磁盘删除。
- **Red → Green**：“全部成果”只含当前任务为Red；跨任务结果完整、源任务可追溯、拒绝文件不泄露，重复名称仍按ID区分。
- **停止／回退**：不新建成果存储或改变文件所有权；恢复列表实现不移除原文件。

### BR-15 · 安全成果预览与版本核对
- **仓／状态／依赖／P**：Sage；pending；BR-14；37、38。
- **允许／复用**：`P/artifact-version-browser.tsx`、session-artifact-rail、`M/artifact-preview.ts`、`artifact-versions.ts`及现有恢复操作。
- **任务**：复用顶栏/来源右栏；正文使用现有安全预览；接任意版本对比和非破坏恢复；保留全屏、独立窗、预检及返回来源。
- **Red → Green**：二进制不可比却写相同、恢复覆盖版本为Red；真实原格式可预览，选择错版本被拒，恢复生成新版本且旧版可读。
- **停止／回退**：不退化成JSON blocks、不开放公开链接；无快照如实不可比，不造内容。

### BR-16 · 首次进入至交付的冻结App验收
- **仓／状态／依赖／P**：Sage；pending；BR-06–15；无，S＝本地核心已覆盖页。
- **允许／复用**：已有Electron/packaging验收支撑与证据；本票不捎带修产品，发现缺陷回所属票。
- **任务**：在获授权的冻结App和0700隔离空根跑登录或受支持trial→引导→BYOK→真实交办→审批→成果验收；补长会话、暂停恢复和断网核对；重启验证。
- **Red → Green**：仅UI截图/ACK/seed作执行证据为Red；新增真实turn/end、工具/成果/验收回执与运行身份对应才Green；逐条列跳过。
- **停止／回退**：凭据、模型费用或打包权限未授权即blocked；不改生产根，不以旧安装版混充冻结源码。

### BR-17 · 带业务数据的切片回退演练
- **仓／状态／依赖／P**：Sage；pending；BR-16；无，S＝本地持久化与待决路径。
- **允许／复用**：现有迁移、备份与验收支撑；隔离fixture和证据，不操作真实用户根。
- **任务**：旧版隔离根保存任务/待决/知识/成果；升级后处理一项真实决定并产生新成果；执行受支持回退或验证不兼容时阻断；核对ID、回执、版本、原文摘要。
- **Red → Green**：数据丢失、重复批准、重放工具为Red；旧新数据保留且拒绝不安全降级为Green；外部效果保持原事实。
- **停止／回退**：没有精确备份或需破坏性降级即停；只回退本票隔离环境，不撤销已发生交易。

## 4. R2 · 个人商务接线（不新增计费策略）

### BR-18 · 最小服务集成与迁移图
- **仓／状态／依赖／P**：S2；completed；BR-01；无，S＝个人商务页。
- **允许／复用**：`S2/backend/models.py`、两条0016及必要后续迁移、account/commerce实际依赖与tests；不整包导入workbench Task/知识执行面。
- **任务**：核对当前基线与原型差异，选最小所需字段/服务；若两条0016均纳入则保留原文件并合法merge依赖；登记未纳入的工作台能力；在两种起点隔离库前迁/回退验证。
- **Red → Green**：覆盖任一0016或连带回退payments/wechat为Red；原有身份及商务模型不丢，PostgreSQL迁移与回退数据一致才Green。
- **停止／回退**：最小闭包仍需云业务全量引入时停并裁决；无生产迁移授权；不能靠删旧迁移解决双叶。
- **最小闭包（2026-11-27）**：只纳入S2现有账户/商务模型与`backend/migrations/0016_external_identity.py`（S2）。原型分支的`0016_app_profile_session_audit`只增加应用偏好、会话审计与成员管理字段，属于本地设备偏好、安全页和后续组织管理，不进入个人商务闭包，故不导入、不新建merge迁移；迁移图保持单叶`0016_external_identity`。复用服务：`backend/account.py`资料、`backend/billing.py`、`backend/commerce/{models,billing,subscriptions,refunds,payments}.py`及现有Order/Subscription/Credit/Invoice服务。未纳入：原型工作台Task/知识/执行面、app profile外观与会话审计字段、企业成员管理扩展。
- **证据**：`manage.py check`为0问题；`makemigrations --check --dry-run`输出`No changes detected`。SQLite隔离库：72表→回滚`backend 0015`后71表（只移除`backend_externalidentity`）→再前滚72表；BillingAccount/Membership/AccountProfile/ProductVersion各1行前后不变。PostgreSQL隔离库`sage_br18_<timestamp>`同样72→71→72且行数不变，验证后删除该库。`manage.py test backend.identity_link_tests backend.commerce.tests`为142项通过、12跳过、退出0。未修改S2源码、未提交、未迁移生产。

### BR-19 · Django Native bearer 鉴权
- **仓／状态／依赖／P**：S2；completed；BR-18；无，S＝全部desktop商务请求。
- **允许／复用**：现有OIDC/JWKS依赖、ExternalIdentity和账号校验；`backend/urls.py`、拟议desktop鉴权模块与隔离测试；身份契约补充精确scope。
- **任务**：定资源scope和最小账户DTO，向BR-52交付精确权限/资源/client配置合同；验证issuer/aud/签名/exp/nbf/scope及缓存JWKS；按subject映射并区分未建档与disabled/歧义；拒绝cookie/query/body token。
- **Red → Green**：错误aud/issuer、未知kid、过期、越scope、会话cookie误放行为Red；合法token最小读成功，异常全部fail closed且无token日志。未建档返回具名拒绝，不在资源读取路径自动创建身份映射。
- **停止／回退**：不得重写IdP或放宽主体绑定；scope未配置不得绕过校验，签发与Native配置由BR-52完成；本票不改生产Logto。
- **实现（2026-11-27）**：新增`backend/desktop_auth.py`与`GET /api/desktop/account`（`backend/urls.py`登记在通用`api/<path>`之前）。只接受`Authorization: Bearer`；拒绝cookie、session、query token与body token。JWKS按URI缓存300秒，未知kid只强制刷新一次；支持RS256/384/512与ES256/384/512；逐项校验iss、aud、client_id、scope、exp、nbf（60秒skew）。按`(issuer, subject)`精确查`ExternalIdentity`：无映射返回`desktop-account-not-linked`且不创建映射，disabled/歧义分别拒绝；响应与日志不含原始token。最小DTO只含Django用户id、displayName、email。
- **BR-52合同**：API resource `https://api.sagegogo.com`；client `sage-desktop`；scope `desktop.commerce.read`；资源服务器读取`SAGE_DESKTOP_OIDC_ISSUER`、`SAGE_DESKTOP_OIDC_JWKS_URI`、`SAGE_DESKTOP_OIDC_AUDIENCE`、`SAGE_DESKTOP_OIDC_CLIENT_ID`、`SAGE_DESKTOP_OIDC_SCOPE`。契约已补该行与最小读取说明；issuer/JWKS登记和测试用户授权仍归BR-52，本票未改生产Logto。
- **证据**：`manage.py test backend.desktop_auth_tests`为12/12；合并`backend.desktop_auth_tests backend.identity_link_tests backend.commerce.tests`为154项通过、12跳过、退出0；`manage.py check`0问题。覆盖合法RS/ES token、错误iss/aud/client、过期/未生效、越scope、未知kid刷新一次、篡改签名、cookie/query/body、未映射、disabled、未配置/不可用JWKS与缓存命中。S2改动仅`backend/urls.py`、`backend/desktop_auth.py`、`backend/desktop_auth_tests.py`，未提交。

### BR-20 · 个人商务资源DTO
- **仓／状态／依赖／P**：S2；completed；BR-19；无，S＝44–48。
- **允许／复用**：拟议`/api/desktop/*`路由/序列化、account/profile、commerce余额/订阅/订单及发票状态服务、对应tests。
- **任务**：从身份导出个人账户范围；最小读取余额/订阅/订单/已结算用量；保留分页、金额单位和来源；资料编辑若沿用现有字段则显式PATCH校验，不授权扣费写口。
- **Red → Green**：替换account ID可读他人账本、普通PDF冒充税票为Red；个人范围封闭、空/未知分明、金额与已有服务一致，分页完整。
- **停止／回退**：需重建账本、企业管理或新开票即停；现有网页session API不受影响，可撤下新路由而不改账本事实。
- **实现（2026-11-27）**：新增`backend/desktop_billing.py`与五条只读路由：`/api/desktop/billing`、`/orders`、`/orders/<id>`、`/subscriptions`、`/usage`，在`backend/urls.py`登记于通用`api/<path>`之前。账户一律由已认证身份推导（`kind=personal`且`personal_owner=user`），查询参数出现`account_id`或其他未知键即400。复用`account_summary`（credits/capabilities）、`orders_page`、`order_detail`、`list_subscriptions`、`credit_transactions_page`；订单与用量按`offset`/`next_offset`分页，金额为整数最小单位并带`CNY`，响应标`source=django-commerce`。订单详情附`InvoiceRequest.status`，不返回任何PDF或税票文件。未建档身份返回`desktop-account-not-provisioned`；空列表与拒绝分开。资料编辑不在本票，归BR-24。
- **证据**：`manage.py test backend.desktop_billing_tests`为8/8；合并`desktop_billing_tests desktop_auth_tests identity_link_tests commerce.tests`为162项通过、12跳过、退出0；`manage.py check`0问题。覆盖个人账户范围、55单分页50+5、他人订单404、发票状态读数、用量分页、账户参数拒绝、未建档与无token。S2未提交；未改生产账本或Logto。

### BR-21 · main-owned 商务客户端
- **仓／状态／依赖／P**：Sage；pending；BR-03、BR-20、BR-52；无，S＝44–48。
- **允许／复用**：main token vault、identity代次、AS新窄端口、DTO验证及配套路由/授权/防火墙登记；不让renderer直连Django。
- **任务**：main携BR-52签发链取得的access token请求；超时/大小限制与严格DTO；登出/换主体取消或丢弃旧响应；未建档拒绝映射至BR-53恢复流程且不伪造账户；本机错误语义不变，令牌和完整claims不出main。
- **Red → Green**：renderer可取token、A迟回数据显示给B为Red；合法请求可读、错误scope/注销具名拒绝，刷新后目标权限与资源调用保持正确，日志及快照无凭据。
- **停止／回退**：不靠CORS/cookie解决；不新增订阅锁或改变BYOK准入；停用客户端仍保留本机业务。

### BR-22 · 个人用量与商务摘要
- **仓／状态／依赖／P**：Sage；pending；BR-05、BR-21；44，S＝43额度浮层。
- **允许／复用**：`P/usage-billing-page.tsx`、billing-directory、sidebar额度控件、本机估算区；原型BillingOverview/UsagePopover。
- **任务**：显示个人余额/套餐/账期/更新时间；消费按可信来源聚合；本机估算、Host tokens和Credits分区；未知、零余额、刷新失败独立呈现。
- **Red → Green**：未知归零、重复计费单位、云不可达阻断BYOK为Red；数据与服务一致，无task关联不猜任务归因，四态可验。
- **停止／回退**：不复制原型价格倍率或余额估算为账单；失败时保留本地估算原入口。

### BR-23 · 订单列表与详情
- **仓／状态／依赖／P**：Sage；pending；BR-05、BR-21；45、47。
- **允许／复用**：商务页面窄组件与main受控下载；原型订单表/详情；已存在Order和invoice服务。
- **任务**：以Order ID读取并分页；呈现支付、履约与核对中状态；分清普通账单回执和正式税票；权限/404与下载失败明确反馈。
- **Red → Green**：可访问他人订单或普通PDF标发票为Red；完整分页、角色检查及文件类型来源正确，不由客户端修改付款状态。
- **停止／回退**：不新增开票渠道、金额规则或付款方式管理；下载内容不可信时拒绝而非在renderer执行。

### BR-24 · 个人资料与商务身份说明
- **仓／状态／依赖／P**：Sage；pending；BR-06、BR-21、BR-53；48。
- **允许／复用**：现有账号设置和bootstrap、原型Profile表单、既有profile字段验证；不改本地数据根归属。
- **任务**：展示服务器确认的身份和个人资料；Native已登录但尚未商务建档时使用BR-53的具名提示与官网恢复入口；支持已存在且获准的资料字段编辑；保留设备级偏好；明确登录账号、商务账本、本地工作区不是同一对象。
- **Red → Green**：切账本暗示切走本地任务、敏感字段可改、未建档被显示成登录失败或空账户为Red；建档返回后同一主体可读取个人资料，保存后权威回读，主体变化受BR-03守卫，拒绝不丢草稿。
- **停止／回退**：不新增多账号切换／自动认领／资料云同步扩面；账号删除仍归现有生命周期票。

### BR-25 · 受控官网购买入口
- **仓／状态／依赖／P**：Sage；pending；BR-22、BR-23；46。
- **允许／复用**：原型购买确认层、main受控openExternal、既有官网购买服务；不改支付渠道。
- **任务**：展示个人购买归属；只允许受控官网目标；允许再次登录并要求核对主体/账本；返回重读服务；未验收托管产品保持不可买且不宣传可用。
- **Red → Green**：URL参数可声明支付成功、静默转错账本为Red；外跳/取消/回读不伪造余额，托管未就绪入口仍关闭。使用隔离商户替身，不真实付款。
- **停止／回退**：免登录handoff、真实交易或新价格需另行批准；回退入口不影响已存在订单。

### BR-26 · 个人商务跨仓隔离联调
- **仓／状态／依赖／P**：两仓；pending；BR-17、BR-21–25、BR-52–53；无，S＝44–48。
- **允许／复用**：已有本地/隔离staging测试支撑与证据，冻结Sage.app；不捎带生产部署。
- **任务**：核对BR-17冷启动/带数据回退证据，身份、壳或存储相关输入不同则重跑受影响项；真实Native登录取得商务scope→main资源读取→token刷新后再次读取；无预置ExternalIdentity的新主体→官网建档→返回同一Native主体读取个人账户；补disabled/错误scope/换主体/取消或建档未完成/网络失败；核对分页、单位、回执、无订阅锁及BYOK不新增扣费。
- **Red → Green**：仅mock成功、只测预置映射用户、网页登录当Native签发、跳过BR-17或Sage gate冒充S2测试为Red；两仓各有真实隔离输出，签发/刷新/首次建档恢复闭合，renderer无token且账本权限正确；未运行生产收款明确标注。
- **停止／回退**：G6观察窗、G7清退仍归原票；BR-17未通过、测试IdP/scope配置/隔离环境未授权、法律或注册前置不可用即blocked，不触及生产secret。

## 5. R3 · 专家、知识与扩展

### BR-27 · 专家目录与资料
- **仓／状态／依赖／P**：Sage；pending；BR-03、BR-05；12、13。
- **允许／复用**：`P/experts.tsx`、expert-directory/runtime-state及现有名册；原型卡片、资料标签。
- **任务**：接紧凑卡与完整筛选分页；可运行事实从agentPresets读取；保留直接资料导航、自建编辑删除与真实历史。
- **Red → Green**：published被当可运行、只显示首批专家为Red；名册与运行状态一致，长列表全覆盖，自建旧记录无损可编辑。
- **停止／回退**：不伪造历史或共享角色；原型字段过短不截断旧记录。

### BR-28 · 团队创建与带ID交办
- **仓／状态／依赖／P**：Sage；pending；BR-07、BR-27；15、16。
- **允许／复用**：expert-teams-page、composer-expert-picker、expert-directory-store团队部分；原型TeamCard/成员chips。
- **任务**：新建2–8人和默认主责；核对主责属于成员；已有超限团队可读且不截断；交办传team ID，保留删除及运行语义说明。
- **Red → Green**：@团队空跳、旧成员静默丢失为Red；ID进入草稿和真实上下文，新旧团队约束可解释，经营域不被误当执行团队。
- **停止／回退**：主责字段无法无损落盘或执行上限矛盾即停；不把上下文注入宣传为已运行DAG。

### BR-29 · 专家草稿与身份风格向导
- **仓／状态／依赖／P**：Sage；pending；BR-27；17、18、19、23。
- **允许／复用**：new-expert-wizard-page及expert-directory-store草稿/记录；原型起点、身份、灵魂和确认组合。
- **任务**：模板/空白起点；保存草稿和恢复；结构化风格与自由文本共存；确认页区分保存/可运行/试用；未有真实生成器不开放AI生成。
- **Red → Green**：未完成草稿被当已发布、旧长文本截断为Red；断开/退出后草稿恢复、最终保存可读，用户自由原则不丢。
- **停止／回退**：需要新生成服务或fake回复补齐即停；草稿生命周期必须有兼容读取，不能新建云专家权威。

### BR-30 · 专家技能、工具与知识绑定
- **仓／状态／依赖／P**：Sage；pending；BR-29、BR-31、BR-34；20、21、22。
- **允许／复用**：向导能力步骤、EXPERT_PRESET_BUNDLES、MCP/技能目录、现有上下文与召回消费；原型依赖选择行。
- **任务**：选择真实技能与依赖；连接状态取设备执行连接；绑定本机知识库且发送时重验权限；旧知识说明保留但不伪造库ID。
- **Red → Green**：选择已保存但执行不消费、关闭引用后仍召回为Red；真实任务使用指定技能与许可库，断连/撤权具名拒绝。
- **停止／回退**：无现成消费缝须独立设计后补最小端口，不用云关联或演示adapter冒充；字段迁移不得丢旧说明。

### BR-31 · 知识库列表与文档身份
- **仓／状态／依赖／P**：Sage；pending；BR-03、BR-05；24、25。
- **允许／复用**：observed-pages知识区、knowledge-store/chunk、现有导入与引用；原型库/资料主从表。
- **任务**：保留创建库与沉淀卡；映射原文档与分块identity；完整分页和正文检索；引用失败与计数来源明确。
- **Red → Green**：一文件多chunk计成多文档、只标题匹配称全文为Red；原文档可追溯，长列表完整，失败不消失，当前条目在兼容读中保留。
- **停止／回退**：旧数据无原文档信息则继续标条目，不猜ID；不引入云库或另一个索引器。

### BR-32 · 资料阅读与索引状态
- **仓／状态／依赖／P**：Sage；pending；BR-31；26。
- **允许／复用**：knowledge-document-detail、knowledge-store和现有解析/下载；原型阅读与信息侧栏。
- **任务**：接来源/引用/正文；真实页结构才分页；保留引用开关和权限重验；区分排队、失败、已索引与重试。
- **Red → Green**：上传成功即称可检索、字符块数当页数为Red；导入内容真实检索命中，权限关闭不再召回，下载只取受控原件。
- **停止／回退**：缺解析能力不添加假worker；只读布局回退不改原文档/分块内容。

### BR-33 · 图谱与专家协作证据
- **仓／状态／依赖／P**：Sage；pending；BR-27、BR-31；14、27。
- **允许／复用**：knowledge-graph-view、graph-directory、现有graph-store；原型筛选和来源侧栏，保留现有画布。
- **任务**：映射真实节点/边；区分声明、执行和推荐；保留实体新增/缩放/完整关系；冲突来源并排，未知验收率不显示。
- **Red → Green**：较新日期自动等于正确、所有邻居强制连中心为Red；已知边和来源完整，受限资料不泄露，截断范围具名。
- **停止／回退**：不接账号级云图谱或新图引擎；不通过改事实来适应新布局。

### BR-34 · 已安装扩展与详情
- **仓／状态／依赖／P**：Sage；pending；BR-03、BR-05；28、30、31、54。
- **允许／复用**：现有扩展列表/MCP详情/技能SOP、local-system-runners；原型分类、详情抽屉与解释层。
- **任务**：绑定真实安装/启用/挂载状态；保留技能文件夹导入与使用；按真实权限展示连接步骤；未接通OAuth或auto-update保持不可用。
- **Red → Green**：数据库登记当Host安装、返回authorize_url即称连接为Red；真实已装技能可调用，断连状态正确，既有卸载/配置入口不丢。
- **停止／回退**：不另写安装器或preload；欠缺授权回调停止相关动作，不能减弱凭据保护。

### BR-35 · 统一市场呈现
- **仓／状态／依赖／P**：Sage；pending；BR-34；29。
- **允许／复用**：unified-market-board、当前catalog/install-preview/lifecycle；原型市场卡片和筛选。
- **任务**：映射目录来源与兼容性；保留preview→confirm→receipt；审核/使用数仅按证据显示；来源管理和重载状态可达。
- **Red → Green**：无审核来源却统一背书、一键登记假装安装为Red；测试包真实安装并可核验，确认取消零安装，错误可回退旧世代。
- **停止／回退**：不修改pin、不整包替换市场数据；真实下载执行需既有准入与授权。

### BR-36 · 收件来源引导与设置
- **仓／状态／依赖／P**：Sage；pending；BR-13、BR-34；34、35。
- **允许／复用**：inbox-channels控件、M/inbox-provider-platform、poller/channel-store；原型来源卡与策略层级。
- **任务**：保留文件投放与已支持飞书；范围/规则/主责/诊断分组；通知方式与主动执行字段分离；展示真实阶段计数与断连状态。
- **Red → Green**：来源记录存在就称已连接、通知开关触发执行为Red；注入有界测试消息后计数守恒，未授权外发为零，断连如实可见。
- **停止／回退**：不假开邮箱/Amazon/企微；重排表单不能更改现有已支持主动档位语义，未知新档位需停票裁决。

## 6. R4 · 自动化与设备设置

### BR-37 · 自动化规则与编辑
- **仓／状态／依赖／P**：Sage；pending；BR-08；39、40。
- **允许／复用**：automation-form、现有规则页、automation-store/scheduler及Playbook；原型独立编辑器。
- **任务**：接规则表和双栏编辑；保存草稿与启用分开，存量启用状态不变；保留指令/Playbook来源；未保存离开确认，仅支持现有计划语义。
- **Red → Green**：保存即误启用、切模式丢内容为Red；新建保存不运行、显式启用才调度，重启计划不丢，旧规则继续原时序。
- **停止／回退**：新月末语义、Django第二scheduler需停；回退不重放既有运行。

### BR-38 · 自动化运行记录
- **仓／状态／依赖／P**：Sage；pending；BR-37；41。
- **允许／复用**：automation-runs-panel、playbookRuns和真实runRef；原型历史/详情布局。
- **任务**：关联触发、步骤、耗时和结果；分页与失败首错；保留skipped/failed/aborted/unknown；无结算不展示Credits。
- **Red → Green**：失败/跳过被涂成等待/完成为Red；运行列表与事件终态逐条一致，重启后旧记录仍可查。
- **停止／回退**：demo状态不进入产品，缺运行证据给未知；不改原运行日志。

### BR-39 · 通知中心与提醒偏好
- **仓／状态／依赖／P**：Sage；pending；BR-13；42、50。
- **允许／复用**：notification-center-page、settings-notifications-pane、notification-delivery/store/runtime；原型矩阵与行布局。
- **任务**：待决动作只留收件；被动通知按来源+ID去重；已读回写原权威；区分通知留存与OS提醒/DND，未接通邮件不伪开启。
- **Red → Green**：关闭推送删除通知、已读等于批准为Red；通知中心仍保留记录，勿扰只抑制相应额外投递，待决仍可处理。
- **停止／回退**：不新建通知权威；已有事件无唯一ID需先建立受控映射，不能猜去重。

### BR-40 · 外观设备偏好
- **仓／状态／依赖／P**：Sage；completed；BR-04、BR-05；49。
- **允许／复用**：`P/settings-view.tsx`、`P/styles.ts`、`P/styles-lifecycle.ts`、`scripts/build-renderer.mjs`、`DESIGN.md`及同名测试；原型风格卡，不新增主题存储。
- **任务**：明确旧style与新五风格/明暗/density映射；预览和保存分开；保留高级字体/宽度；窄窗换列与冷启动水合。
- **Red → Green**：点击已选卡强制离开设置、旧偏好丢失为Red；保存后重启一致、取消不保存、880宽无碎列与200%缩放可操作。
- **停止／回退**：映射不可逆需兼容字段或迁移，不默改旧风格；不云同步设备偏好。
- **实现与证据（2026-11-27）**：外观页改为五张原型风格卡（商务·稳重／新锐·电光／时尚·编辑／舒适·易读／极简·专注）＋三档外观模式＋密度分段；点击卡片只预览，不离开设置；新增「取消预览」还原权威快照且不发POST；旧`style=dark`按标准风格＋深色模式显示，保存前不改写存储值。保留语言、字体、宽度、终端、文件图标与图标外观六个原生select。880宽两列、无横向溢出；440宽（200%等效）单列、设置导航改为静态、无溢出。预算按[ADR-0545](../adr/ADR-0545.md)上调至5,420,000字节；BR-40提交树实际5,413,180，余量6,820，含未提交BR-41的工作树读数5,415,444、余量4,556。定向18/18、页面与外观110/110；含BR-41的工作树全量非Electron 4030通过／1跳过、`tsc --noEmit`通过、quick gate 63/63（objects 1256/1256）；BR-40提交树另跑typecheck、构建与143项定向测试。证据：[BR-40记录](../evidence/2026-11-27-br40-appearance.json)。
- **边界**：窗口检查使用开发态Electron，不是签名打包App；打包首启探针已同步新控件但本票未运行；密度保留既有舒适／紧凑，未新增跟随风格值；保存／重启一致由controller单测与权威回读覆盖。

### BR-41 · 快捷键显示与编辑
- **仓／状态／依赖／P**：Sage；completed；BR-05；52。
- **允许／复用**：`P/settings-observed.ts`的命令行表、`P/settings-shortcuts.tsx`的显示/录制、`P/page.tsx`的全局派发、`P/session-window-bag.ts`的发送键兼容及同名测试；原型Kbd与四组15行结构。
- **任务**：显示/编辑/派发同源；保留冲突检查和恢复；测试IME组字、输入焦点和平台修饰键。
- **Red → Green**：保存成功实际不生效为Red；修改后实际键盘动作匹配，冲突被拒，IME不误发送。
- **停止／回退**：不复制静态禁用清单；未知原生快捷键不凭记忆登记。
- **实现与证据（2026-11-27）**：快捷键页按frame 675:2重建为全局／输入框／任务／收件四组15行，默认键用BR-04 `Kbd`。`P/settings-observed.ts`的同一行`command`表同时供显示与`P/page.tsx`派发；只有真实派发命令（新任务／搜索／显示隐藏侧栏／打开设置／查看快捷键／切换编排视图／发送任务）可录制，其余只读显示「内置」。冲突保存不再先写本地；`恢复默认`走`saveShortcuts([])`；录制器与全局派发都跳过IME组字；`发送任务`沿用composer偏好并兼容旧`发送消息`标签。定向101/101、设置族348/348、全量非Electron 4027通过／1跳过、`tsc --noEmit`通过、quick gate 63/63（objects 1256/1256）。证据：[BR-41记录](../evidence/2026-11-27-br41-shortcuts-single-source.json)。
- **边界**：未跑Electron原生键盘；IME、修饰键、冲突与恢复由jsdom覆盖。页面不在启动时预取设置；保存后同一controller立即可派发，冷启动首次打开快捷键页前不加载自定义绑定。原型原文标注「自定义快捷键暂未开放」；本票按票据要求仅对真实派发命令开放编辑。

### BR-42 · 记忆治理呈现
- **仓／状态／依赖／P**：Sage；pending；BR-31；51。
- **允许／复用**：settings-memory-pane与现有item/candidate/proposal/recall端口；原型分类列表和来源。
- **任务**：分组已采纳/候选/提案；保留编辑删除确认与回归证据；引用来源可追踪；召回开关实际消费。
- **Red → Green**：未采纳候选进入召回、普通CRUD跳过晋级为Red；候选确认与提案证据链闭合，删除/关闭后不再召回。
- **停止／回退**：不接云MemoryItem；旧记忆无来源不编造来源，数据格式保持可读。

### BR-43 · 模型选择与高级BYOK
- **仓／状态／依赖／P**：Sage；pending；BR-06；53。
- **允许／复用**：settings-models/model-routes、M/model-config及credentials；原型简单选择布局。
- **任务**：首层只提供已有有效路由；高级provider/key/测试入口保留；模式到路由明确映射；托管未验收关闭且不显示假价格倍率。
- **Red → Green**：profile保存auto/deep却不改变路由为Red；配置可测、模型实际选择匹配、密钥不回显、BYOK不扣Credits。
- **停止／回退**：没有真实模式映射就保留原模型选择，不增网关或价格规则。

### BR-44 · 安全与授权设置
- **仓／状态／依赖／P**：Sage；pending；BR-03、BR-06；55。
- **允许／复用**：现有settings安全/沙盒控件、approval-grants与Logto生命周期读数；原型分组与撤销确认。
- **任务**：登录、设备会话、本机授权、执行安全分组；每项读数标权威；撤销回写相应owner；无MFA/闲置锁执行能力不显示有效开关。
- **Red → Green**：Django会话当全部Logto设备、本机grant被云角色覆盖为Red；真实撤销下次受保护动作被拒，未知会话范围明确。
- **停止／回退**：不引入远端Policy Provider；不同主体的数据根守卫必须保留，不靠回退开放访问。

### BR-45 · 帮助与脱敏诊断
- **仓／状态／依赖／P**：Sage；pending；BR-03、BR-05；60。
- **允许／复用**：现有帮助pane、diagnostics/export及真实版本/连接/索引；原型分组。
- **任务**：显示各自版本与状态；失败给重试/定位入口；技术细节折叠；导出沿用脱敏通道，不包含账号原始ID、token或文件正文。
- **Red → Green**：服务不可达却称已准备好、诊断泄密为Red；状态来源可核对，导出有界脱敏，未接更新/清理不假承诺。
- **停止／回退**：不复制另一preload/更新器或删除数据实现；还原布局不触动数据根。

### BR-46 · 全壳汇总回归验收
- **仓／状态／依赖／P**：Sage；pending；BR-17、BR-26、BR-50、BR-51；无，S＝全部已适配页面与保留能力。
- **允许／复用**：已有tests/probes与每票验收脚本、冻结App证据；不在验收票修产品。
- **任务**：按surface-map逐路由/frame记录已测/待测/暂缓；验证资源到任务消费、自动化重启、设置实效；检查主题/窗口/键盘/空闲；对持久化变更复用BR-17带数据回退。
- **Red → Green**：分母缩水、未跑当通过或某保留入口丢失即红；可交付scope逐项有同版本证据，5暂缓/1展示板不误出货；gate与full按真实结果记录。
- **停止／回退**：关键流程未测不能绿；没有签名/模型调用授权则blocked；发布、安装、生产切换不由本票自动触发。

## 7. R5 · 后续裁决阻塞，不阻塞首批切壳

### BR-47 · 托管复用与商业规则裁决
- **仓／状态／依赖／P**：两仓＋产品；decision-blocked；BR-26；无，S＝44、46、53。
- **允许／复用**：既有托管服务的文档/合同/只读能力清单、commerce接口与本规格；不写运行代码。
- **任务**：取得已有托管服务与可复用能力证明；确定计价单位、价格版本、失败/取消/未知收费；另定订阅到期的功能权益；定义验收环境、数据处理和预算。
- **Red → Green**：自行定价或预设新网关为Red；用户书面裁决与真实服务合同齐备才解除decision-blocked；若无服务另行立项，不伪称纯接线。
- **停止／回退**：未裁决不扣费、不新增本地订阅锁、不售卖托管承诺；本票完成也不批准生产上线。

### BR-48 · 已有托管消费适配
- **仓／状态／依赖／P**：两仓；decision-blocked；BR-47；无，S＝44、46、53。
- **允许／复用**：BR-47批准的现有托管接口、commerce reserve/settle/release；窄适配与隔离测试；具体文件按该合同登记。
- **任务**：绑定可信用量与请求ID；复用预占/结算/释放；结果未知先对账；价格版本固定并与BYOK路径分离。
- **Red → Green**：桌面自报tokens单独决定收费、重试双扣为Red；隔离接口中可信用量闭合、取消释放、重复请求只结算一次。
- **停止／回退**：缺服务能力或需新网关/执行器则停票拆项；回退不改写已结算事实。

### BR-49 · 托管开放前独立验收
- **仓／状态／依赖／P**：两仓；decision-blocked；BR-25、BR-43、BR-48；无，S＝44、46、53。
- **允许／复用**：获批测试服务、冻结App、真实用量对账及现有商务测试；不默认真实付款或生产开放。
- **任务**：获授权预算下真实托管调用；验证失败/取消/未知/重试账本；验证BYOK零新增扣费；仅判定已批准入口的开放前置，不代替发布批准。
- **Red → Green**：余额读取成功当托管完成为Red；真实服务用量、唯一结算、身份/账本归属与错误回收全闭合；收款未测明确未测。
- **停止／回退**：服务、预算、价格或支付授权缺失即blocked；未通过保持托管入口关闭，不能影响BYOK。

## 8. 独立阶段验收（补充编号，不改变页面主责）

### BR-50 · R3资源切片独立验收
- **仓／状态／依赖／P**：Sage；pending；BR-17、BR-27–36；无，S＝R3全部资源入口。
- **允许／复用**：各资源票测试与已有冻结App探针；仅新增本切片验收场景和脱敏证据，不修产品。
- **任务**：核对专家/团队到真实任务上下文；导入检索和引用权限；扩展真实安装/断连及来源计数；对数据变更执行带数据回退，复用各票证据而不重做全壳。
- **Red → Green**：只保存配置未被执行消费、权限关闭仍引用、安装记录代替Host为Red；同版本真实链及回退证据完整才Green，未支持能力仍不可用。
- **停止／回退**：不等待BR-26或R4；模型预算/测试文件权限未获准即blocked；发现缺陷回所属票，不把缺口并入验收实现。

### BR-51 · R4设置与自动化独立验收
- **仓／状态／依赖／P**：Sage；pending；BR-17、BR-37–45；无，S＝R4全部设置与自动化入口。
- **允许／复用**：各设置票测试与既有冻结App/调度验收支撑；仅新增验收场景和脱敏证据。
- **任务**：验证自动化保存/启用/终态/重启；验证通知留存、主题、快捷键、模型路由和安全撤销的实际效果；验证记忆治理和诊断脱敏；复用BR-17对持久化变更回退。
- **Red → Green**：设置保存却不消费、关闭推送删通知、失败变等待为Red；同版本设置实际生效且重启/回退安全才Green。
- **停止／回退**：不等待BR-26或全部R3；仅通过BR-42等待所需BR-31等真实依赖；不启用托管或生产任务。

## 9. R2补充前置（保留既有票号与页面主责）

### BR-52 · 隔离 IdP 商务scope签发与Native配置交付
- **仓／状态／依赖／P**：两仓＋隔离IdP运维；completed；BR-19；无，S＝全部desktop商务请求。
- **允许／复用**：BR-19的scope/资源/client合同、`M/oidc-adapter.ts`的token校验、已有Logto配置机制、`SAGE_OIDC_SCOPES`、`M/oidc-config.ts`与既有打包注入链及测试；仅获授权的隔离tenant配置与非敏感模板，不改生产配置。
- **任务**：在隔离IdP登记最小商务权限及测试用户的显式授权，不批量扩大现有用户权限；更新对应Native授权请求和packaged配置，区分隔离issuer/resource/client；保留现有OIDC和refresh scope，对旧token缺权限提示重新授权而非假补scope；冻结App通过系统浏览器登录，main验签后核对资源aud与实际商务scope，再验证refresh后的权限。
- **Red → Green**：只有服务端scope校验、只改env未进包、缺权限旧token仍当可用、用伪造token替代签发均为Red；已获授权和未获授权测试用户的真实Native签发正反例及refresh均符合最小权限合同，非敏感配置可重建，凭据不出main才Green。完整资源调用由BR-26验证。
- **停止／回退**：隔离IdP或打包配置修改未获授权、权限模型未定即blocked；不删除scope校验求绿，不启用Google或修改生产Logto；回退精确配置并撤销本票测试授权/会话，不牵连既有用户。
- **实现与证据（2026-11-27）**：隔离staging tenant登记`desktop.commerce.read`，创建`Sage desktop commerce reader`角色并只分配给staging测试用户；测试用户真实Native授权码＋PKCE正例签发`aud=https://api.staging.sagegogo.com`、`scope=desktop.commerce.read`，refresh grant同样携带；撤销角色后同一冻结App登录被拒，界面显示「登录未受理：需要先登录」，本地状态不变。`M/oidc-adapter.ts`补齐access token的非OIDC scope全量校验：缺scope登录返回`login-scope-missing`，refresh缺scope返回`identity-refresh-rejected`；定向30/30、OIDC与身份全量122/122通过，`tsc --noEmit`通过。冻结App `packaging-sage/staging/br52b/Sage.app`（0.2.2/1 arm64，Developer ID，internal，未公证，source 8a4fbf09＋dirty）通过系统浏览器登录并显示已登录。角色、API resource token TTL（临时60s，已恢复3600）与App会话已回收。证据：[BR-52记录](../evidence/2026-11-27-br52-isolated-idp-native-scope.json)。
- **边界**：App级刷新计时器未走到——vault会话过期以ID token 1h为锚，短access token TTL只用于协议探针；refresh权限由真实IdP refresh grant与adapter单测覆盖，不宣称App UI过期演练。冻结App为脏工作树构建、internal签名，不是公开发布证据。

### BR-53 · App首登商务建档与返回恢复
- **仓／状态／依赖／P**：两仓；pending；BR-06、BR-20、BR-21；无，S＝01、44–48，资料页主责仍为BR-24。
- **允许／复用**：main受控外跳与商务客户端、共用未建档提示；S2既有官网OIDC回调、`resolve_or_link`、条款与个人账户服务及对应测试；不新增身份服务或Native资源读路径建档。
- **任务**：区分Native已认证与Django未建档，保持无映射资源请求fail closed；提供受控官网完成账户入口，复用既有注册/条款/绑定流程，不用显示名或未验证标识认领；网页完成或用户返回App后，由main用原Native主体重新请求个人账户，不信任URL“完成”或网页cookie；取消、条款不可用、映射歧义和网页登录另一主体时保留未建档/具名拒绝，不接管本地根；已有映射重复进入不得重复开户。
- **Red → Green**：只有预置ExternalIdentity才可用、网页另一账号建档却恢复到原App、首次GET自动开户、取消被当成功均为Red；无预置映射的新测试主体经真实官网建档后，同一Native主体可读唯一个人账户；返回/重试幂等，失败不清除合法Native会话、不以商务缺档取消既有本地授权。
- **停止／回退**：注册/法律前置未具备、需跳过条款或放宽绑定即blocked；不以本票开放生产注册、不做免登录handoff。回退撤下恢复入口，但保留已建立的合法账户与映射，不删除用户或改写本地数据归属。

## 10. 页面归属与暂缓说明

每条主责映射存于surface-map的`primaryTicket`；本票P字段必须与之完全一致。54条适配页、08/56–59五条暂缓、43一条设计资产恰好覆盖60条。4组全局面的owner也在清单中，不增加路由分母。

- 企业成员、部门、额度、策略、离职只保留后续复用线索，不在R0–R4实现。需要官网入口时也先核对线上能力，不从原型推断已部署。
- 暂缓页不得偷偷用本机policy填云角色；公开分享、AI头像、未接入SSO等子能力服从规格的隐藏／不可用规则。
- 新根归属机制、托管规则若需要进一步裁决，只阻塞依赖它的票。不得把问题甩给用户查源码或用空配置冒充完成。
- G6生产观察窗、G7清退、SMS、DMG promote、安装和生产回滚仍归[账号统一票据](2026-11-25-account-unification-logto-tickets.md)，本计划不改变它们的状态。

## 11. 认领与完成记录

认领前记录当前两仓commit、status、文件owner、依赖证据及测试环境。共享文件的在途变更不明就停。每票完成后在本票追加实际命令和输出摘要、Note/ADR链接、截图／日志位置、未覆盖项及回退结果；未运行的判据不能填Green。正式证据不得依赖临时副本或用户机器绝对路径。

R0已完成。BR-03前置核对已转为[BR-54–66及必需展开义务](2026-11-26-sage-root-ownership-tickets.md)。先按子票取得具名授权与前置实证，再展开实施票；BR-03只汇总，不凭设计签认或研究完成自动施工。
