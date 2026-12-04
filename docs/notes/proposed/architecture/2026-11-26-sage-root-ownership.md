---
title: BR-02 单数据根归属设计签认记录
doc_type: architecture
module: security
topic: sage-root-ownership
status: stable
created: 2026-11-26
updated: 2026-11-27
owner: self
source: human+ai
---

# BR-02 单数据根归属设计签认记录

- 日期：2026-11-26
- 生命周期：proposed（设计已签认，产品未实现）
- 决策：[ADR-0543](../../../adr/ADR-0543.md)
- 规范：[单数据根归属设计](../../../specs/2026-11-26-sage-root-ownership-spec.md)
- 状态与验收：[BR-02／BR-03票据](../../../plans/2026-11-26-billing-accounts-desktop-reuse-tickets.md)

## Problem

现有OIDC与本地policy校验提供会话准入，但不证明持久数据根属于谁。root选择与登录无关，Host和部分后台服务也早于登录。若只换账号菜单或清前端缓存，另一主体仍可能接入旧业务根。

用户要求禁止跨主体自动接管，同时保留本地业务与受支持trial。旧根没有可信历史归属时，无法同时承诺自动开放和严格拒绝接管。

## Decision

用户于2026-11-26明确回复“签认设计”。签认对象为已通过独立复核的BR-02源稿，SHA-256 `2ea4a56c86d9688aee61aa110387d7b34818771ac0c2a91090fa1f636e93cae9`。正式规范承接该稿，不增加产品范围；O01–O22原判据保持不变。

采用单根绑定和激活前置核验。持久归属映射、运行时会话、本地policy与商务账户各自分工。具体数据结构、状态表、恢复边界与BR-03前置只在规范面维护。

签认同时接受旧未绑定根不能保证无感升级的代价。确需迁移某一旧根时，仍需具名归属确认和备份；本轮不执行迁移。

## Alternatives considered

- **首次登录认领旧根**：操作最少，但不能排除错误主体。拒绝。
- **全面账号分区和云同步**：能够扩展多用户体验，但超出本期本地业务范围。暂缓。
- **只增加页面守卫**：无法控制登录前Host和后台，也挡不住文件工具绕行。拒绝。
- **使用根内锁定记录承诺通用防回滚**：恢复整个目录会同时恢复记录。拒绝该保证，限定Sage受控恢复。

## Consequences

- BR-02完成的是已签认设计，不是身份隔离实现。
- 原机制中可复用的OIDC、vault CAS、Application Service、policy和trial边界保留。
- BR-03仍需核对启动副作用、根级独占、安全存储平台实测及消费端覆盖；超出一票范围时先拆前置，不借签认开始大重构。
- loop保持停止。未获产品实施、提交、推送或生产操作授权。
- 旧草案转为正式规格链接，不维护平行正文。签认源稿已通过会话文件历史备份。

## Verification

- 源稿摘要与用户签认前版本一致。
- 四处设计问题已独立复核闭合：受控恢复、跨根目录绕行、运行期独占、登出/drain顺序。
- O01–O22为22项待执行场景。尚未运行OS安全存储、并发根锁、Host停止、旧根迁移或真实跨账号隔离测试。
- 文档晋升只改审批时态、元信息与链接，不把已有BR-01 quick门禁结果外推为BR-02运行证据。
- 2026-11-26签认落档校验：543篇ADR索引/互链、1565份文档链接和签认合同命令路径通过；派生账本2123条决策、历史豁免121篇未增加。准入/ADR/文档链接/命令路径自测合计86项通过，退出0。
- 53张票据依赖无环；BR-01与BR-02为completed，BR-03仍pending；60页主责、229帧引用及54/5/1处置不变。当前设计无产品运行测试；完整quick未在本次文档晋升后重跑。
- 签认落档独立复核已完成：未发现正式规格、ADR、Note与票据的实质矛盾；设计完成、运行未实现、22项判据待执行及loop不恢复的边界一致。该复核未运行产品或测试。

## BR-03拆票（2026-11-26）

用户在前置核对后授权“拆分票据”。本次授权只形成有界计划和必要台账校验，不开始产品实施或实验。新增子票正文唯一存于[根归属子票据](../../../plans/2026-11-26-sage-root-ownership-tickets.md)；主表保留BR-03及原下游依赖。设计及O01–O22不变。

### Problem

原BR-03同时要求启动分离、owner事务、跨根文件与进程约束、drain、维护及降级，超过一张有界实施票。前置核对确认：现有工作区只检查当前根；同pin文件/进程沙箱不提供其他Sage根的完整读隔离；Host teardown不汇总main-owned在途写入；OS加密API存在但签名身份连续性未实测。证据来自`8bf91348`的源码与依赖，不是隔离已实现的证明。

### Decision

先登记有限场景的可行性实验、根生命周期/维护合同及实施展开票。BR-03改为仅汇总验收。未知实现只登记必须展开的义务，不预设已验证的接口或给候选大票打fits-one-run。所有义务须展开为具名实施票，且完成同版本验收后，BR-03才能完成；研究、合同与计划完成不能代替产品完成。

### Alternatives considered

- **全量先开实施票**：便于排期，但会把尚未成立的消费边界、停止机制和维护入口写成假就绪。拒绝。
- **只留下几张研究票**：规模小，但研究完成后仍可能绕过未指派实现而解锁BR-03。拒绝无展开义务的版本。
- **先只加owner文件与登录后判断**：不能阻止登录前启动、普通目录绕行或在途写回。拒绝。
- **有界前置＋受阻展开义务**：保留当前可执行的计划粒度，同时强制后续真实实施责任与验收分母。采用。

### Consequences

- 复用OIDC、CAS、tools.guard、Host/subprocess/MCP teardown；不新建第二身份系统或执行器。
- 正式票据不依赖分析草稿、临时探针或仓外配置。实验未授权时blocked，不删除原功能求绿。
- 准入校验读取两个具名票据文件，检查固定编号、无环依赖、无新增P主责及未展开义务阻断BR-03。结构通过不证明运行证据真实。
- 原签认和授权记录保留历史时态。已完成的提交/推送不构成本轮产品、实验或再次提交/推送授权。
- 本轮未执行产品场景。拆票前的7文件61项既有回归仅为基线，不计BR-03验收。

### Verification

- 台账结构：总表53票加8张前置子票，共61票；2 completed、9 blocked、47 pending、3 decision-blocked。60页P主责与229帧引用未变；16项RG均未展开；O01–O22仍全部待执行。签认规格和产品源码未修改。
- 准入自测先有39/39基线；补子票、无环、分母与展开状态负例后为39 pass/19 fail；修复58/58。再补最低前置与BR-61假完成，58 pass/4 fail后修复62/62。
- 独立审阅提出四类缺口：设计票冒充实施、原下游删BR-03依赖、合同早于实验完成、O判据缩减合法关联。34个突变实跑得到62 pass/34 fail；修复后专用96/96通过。保留“可行性与合同完成，但BR-61/BR-03继续blocked”的阳性对照。
- 合并命令`node --test scripts/gates/billing-desktop-reuse-admission.test.mjs scripts/gates/adr-agent-records.test.mjs scripts/gates/docs-links.test.mjs scripts/gates/loop-command-paths.test.mjs`为143/143，失败/跳过0，退出0。
- `node --test --test-name-pattern 'BR-01 Sage 注册真实执行准入与 selftest' scripts/gate-scope.test.mjs`实跑1项注册检查并通过；该命令只覆盖匹配项，不表示整个scope自测已跑。
- 实际门禁回调：准入、ADR索引、ADR/Note互链、文档链接与合同命令路径全部通过；子票命令路径另行纳入定向校验。派生账本为543篇ADR、2124条决策，历史豁免121篇未增加。
- 独立定向复核确认上述四类修正均闭合，当前台账及“54–60完成、61/03仍blocked”的阳性对照不被误拒绝；该复核只读源码和测试定义，运行读数来自上述实跑。O判据负例逐行删末项或替换单项，未穷举每种关联组合。
- 完整quick/full、产品及平台实验未运行。结构校验不鉴定运行证据真伪，不证明守卫可用。本轮未提交或推送。

## BR-54候选反例（2026-11-27）

### Problem

BR-54需要消费端的真实隔离证据。首个候选在识别trial元数据并校验canonical路径后，仍委托原LocalFileSystem按路径打开文件。文件打开之前的路径替换可能改变实际读取对象，准入结果不能单独证明消费安全。

### Decision

用户已授权推送并继续执行未完成票据，随后要求从断点恢复。只执行本票预登记候选的必要条件反例。实验观察到两个真实provider方法均绕过预检，按本票停止条件保留blocked，不转试第二候选，不改pin或产品行为。

读数、冻结输入、对照、过程和限制唯一保存在[BR-54负面证据](../../../evidence/2026-11-27-br54-canonical-precheck-rejected.json)。票据只链接结果，不复制证据正文。

### Alternatives considered

- **把前置canonical检查当成完整隔离**：真实读取发生在后续异步步骤，已被注入反例否定。拒绝。
- **事后过滤已读取内容**：不满足读取前拒绝要求。未实施。
- **候选失败后立即更换文件实现或加OS隔离**：超出本票单候选实验范围。停止并等待具名后续裁决。

### Consequences

- 该结果只否定“有界trial元数据＋canonical预检＋委托原provider”。不证明其他方案不可能，也不证明已发生真实用户数据泄露。
- search、正式根、旧未绑定根、权限失败和工具注册链未运行。必要条件失败不能缩减BR-54验收分母或解锁BR-03/BR-59。
- 实验仅使用合成数据与清洗环境，不启动Host/App，不读取Keychain或用户profile。原业务文件、基座和pin未修改。夹具保留，未自动删除。
- 独立只读复核接受定向反例结论，并核对输入摘要与两个合成文件的内容摘要。它没有重跑实验；不证明全根metadata不变或其他通道安全。
- 后续必须先确定如何让准入检查约束实际打开对象及搜索遍历，再登记下一候选；不把禁止shell、导入或扩展当作隔离完成。

## BR-54候选B方向签认（2026-11-27）

### Problem

前一候选失败后，文件句柄路线需要替换provider并接管搜索遍历。受限读取进程方向有机会同时保留原provider与原rg，但新增OS读取约束、根识别及进程停止尚未取得运行证据。

### Decision

用户在“是否签认候选B方向，不包含实验许可”的明确边界下回复“签认方向”。签认源稿SHA-256为`b35054de4f0e2997b1982f2dca662d91fd7b2e5d0c83115f6342397dff50620b`。只确认候选B技术方向：在施加OS访问限制后的同一读取进程内复用同pin原文件provider，并由该进程启动原ripgrep消费者。

机器可读决定见[ADR-0543 D10](../../../adr/ADR-0543.md#机器可读决策)。本次不将整份源稿转正。实验许可草案、具体OS载体与实验profile均不因方向签认获得执行许可；签认不表示该方向已可行或已被选为生产机制。

### Alternatives considered

- **重复canonical预检方案**：已有候选反例。拒绝将其再次当完整隔离。
- **立即转为句柄provider与自有搜索遍历**：改动和维护面更大。本轮不选，不判永久不可行。
- **方向签认与实验/生产采用一次批准**：混淆设计选择与运行授权。拒绝。
- **只签认受限读取进程方向**：保留原消费者复用目标，将运行事实交给后续单独获准的实验。采用。

### Consequences

- `sandbox-exec`仍只是未获执行许可的实验载体建议；其弃用状态不能被方向签认覆盖。生产机制未定，签名或entitlement未获批准。
- 完整根识别、路径别名、父目录搜索兼容、FD/流失效及读取进程/rg停止仍待验证。不得由给定fixture路径推导产品已能识别全部根。
- BR-54与BR-03保持blocked。方向签认不改变原O01–O22，不修改pin或产品行为，不恢复loop。
- 本次不批准候选B实验、产品实施、Keychain、真实数据迁移、付费、生产、提交、推送或发布。上一候选的实验授权不延伸到本候选。

### Verification

签认前源稿摘要与用户看到的修订稿一致。独立审阅发现的路径回显分类和真实在途触发判据已在源稿修正；这些只是待执行实验设计，不构成新运行证据。本轮仅落档和校验文档，未运行候选B。

- 定向自测143/143通过，失败与跳过均0；准入、ADR索引/互链、正式及草稿链接、命令路径校验通过。派生账本543篇ADR、2125条决策，历史豁免121篇未增加。
- 独立只读复核确认ADR D10、Note、BR-54和草稿审批时态一致；方向签认没有扩大为实验或生产授权，草稿未成为正式执行依赖。账本D10另由主会话和生成校验核对。
- 正式归属规格、O01–O22、产品源码与上一候选负面证据未变。BR-54/03仍blocked。完整gate未重跑；未运行新实验，未提交或推送。

## 候选B实验结果（2026-11-27）

用户随后授权`sandbox-exec`合成根实验，并进一步授权完整矩阵。必要条件实验两次退出0；完整合成矩阵覆盖formal/trial/legacy三类受保护根与普通B根，39个案例、32项必需拒绝、11条基线，两次退出0，独立只读校验65/65。结果唯一保存在[必要条件证据](../../../evidence/2026-11-27-br54-candidate-b-sandbox.json)与[完整矩阵证据](../../../evidence/2026-11-27-br54-candidate-b-matrix.json)。

该结果只证明OS沙箱载体在合成形状与显式路径拒绝下未被反驳，不证明真实owner解密、未知根自动发现、Host/App接缝或O22完整验收；`sandbox-exec`已弃用，仍仅为实验载体。BR-54/03保持blocked。

## BR-56拆票（2026-11-27）

### Problem

BR-56清点结论为三类消费路径不存在单一共同边界，按其自身Red→Green「若必须使用多个独立实现，停止并先拆本票」规则必须拆票。用户在2026-11-27确认拆票。

### Decision

- BR-56收窄为进程边界子集：MCP stdio（`StdioClientTransport`直spawn，不经provider沙箱）与command hook（`ctx.shell`→provider-confine argv）。两者包装约束不同：MCP可单层`sandbox-exec`包装，hooks须与BR-55共用读拒绝载体结论（E1嵌套组合已于同日被反驳），故BR-56依赖补BR-55。
- 新增BR-62承接插件同进程I/O：`cordis-plugin-loader`以`await import(name)`加载同进程ES module，插件可直接`import node:fs`，无进程边界可言；候选限进程内fs拦截或插件移出进程二选一。
- 门禁同步：票据序列BR-01–62、根票据范围BR-54–62、BR-62类型规则显式列为experiment（编号62超出原<=60 contract段）、BR-56必需依赖补BR-55、BR-59/BR-61/BR-03必需依赖补BR-62、RG06义务文本改写并扩为BR-56、BR-62、RG12展开责任补BR-62、总表票数8→9、共61→62票。
- BR-56与BR-62均保持blocked：实验设计未冻结、运行许可未取得。拆票不改变O01–O22与四类根边界。

### Alternatives considered

- **56a/56b子编号**：门禁要求`BR-\d{2}`连续编号，子编号非法。拒绝。
- **BR-56标记completed作拆票记录**：54–58的Green必须是实证通过，清点结论不等于Green。拒绝，保持blocked。
- **插件票并入BR-59合同**：插件I/O约束是实证问题而非合同问题，先例54–58均为experiment。拒绝。

### Consequences

- BR-55 E1反驳（macOS禁嵌套Seatbelt，`sandbox_apply` EPERM）直接影响BR-56 hooks腿：外层包装provider argv不可行，BR-56实验须等BR-55下一候选（单profile合成）落地。
- MCP stdio腿不受E1结论约束，可独立验证单层包装；但BR-56 Green要求两消费者同一边界，载体未定前不运行。
- BR-62的进程内fs拦截若不可证，插件体系可能整体出局——这是O22射程内的真实风险，已在票内登记。

### Verification

本轮仅落档与门禁契约同步，未运行新实验。门禁`billing-desktop-reuse-admission`期望集合与测试变异已同步扩展；`pnpm`门禁结果以提交前实测为准。

## BR-62裁决与BR-55/56生产接缝实证（2026-11-27）

### Problem

BR-62进程内fs拦截候选两次运行被反驳（`getBuiltinModule`/`worker_threads`/`child_process`三类逃逸），剩余出路「插件出进程」命中pin loader停止规则，按票内规则升级裁决。BR-55 E6与BR-56 spawn边界两轮实验候选均未被反驳，但生产注入点此前只经代码核对。

### Decision

- **BR-62裁决**：用户选择「接受插件信任边界不可证」。插件按宿主同信任运行，O22射程内不再寻求插件I/O边界；后续票据按「插件I/O无边界、属宿主信任域」假设设计。票据置completed仅表实验与裁决闭环，不代表边界成立。
- **BR-56生产接缝实验**：授权后两次运行均退出0。探针以真实pin模块验证两条注入点：hooks腿用真实`SandboxBashExecutor`+`LocalSubprocessRuntime`，`ctx.sandbox`对照组用真实`LocalSandboxProvider`（同链泄漏A、`denied:false`——读缺口在真实链上属实），候选组用Sage-owned confine provider返回单profile argv（全读向量拒绝、pin自身denial机制标`denied:true`、B阳性过、`danger-full-access`显式绕过不变）；MCP腿走真实`dsh-mcp-client probeServer()`全路径，未包装泄漏标记工具在列、包装后两次会话干净。profile可写根由真实`dsh-sandbox writableRoots()`计算。
- **注入点结论**：hooks腿注入点是组合期替换`ctx.sandbox` provider（executor把每个confined调用路由到`ctx.sandbox.confine()`，pin零改动，无需argv改写）；MCP腿注入点是`mcp.ts`保存期command/args改写。两腿共用同一profile与同一`sandbox-exec`载体。

### Alternatives considered

- **hooks腿在spawn/executor层改写argv**：需要区分confined与unconfined spawn（`SubprocessSpawnSpec`无policy字段），会误包非agent调用或与provider confine嵌套（E1已证嵌套不可行）。provider替换方案由pin既有路由天然隔离confined调用，拒绝。
- **BR-62标blocked保留**：票内停止规则「信任边界不可证即停并裁决」的裁决已下达，无遗留实验路径；completed仅为闭环记账，依赖方按裁决文本设计。备选blocked会让BR-59/61/03的依赖检查永远无法满足。

### Consequences

- 插件I/O信任边界正式出局：插件与宿主同信任，受保护根对插件不设防——这是已签认的产品边界决定，后续根归属设计不得假定插件文件隔离存在。
- BR-55/BR-56的Green路径收敛为：Sage侧实现`ctx.sandbox` provider替换与`mcp.ts`保存期改写代码→组合应用E2E实证。`danger-full-access`保留为显式用户逃逸。
- `sandbox-exec`弃用替换成本不变；非darwin平台、PTY腿（BR-55射程，E6已证载体成立）、会话mode解析、真实MCP server均未验。

### Verification

证据[`2026-11-27-br56-production-seam.json`](../../../evidence/2026-11-27-br56-production-seam.json)：两次运行均退出0，14例全过；真实provider对照泄漏证明链上缺口属实。门禁与票据测试以提交前实测为准。未运行组合应用、真实插件、非darwin平台。

## Sage侧实施票登记（2026-11-27）

### Problem

BR-55 E6与BR-56两轮生产接缝实验候选均未被反驳，两条生产注入点已在真实pin模块上证实（hooks腿＝组合期替换`ctx.sandbox` provider；MCP腿＝`mcp.ts`保存期command/args改写），但Sage侧实现代码不存在。按用户指示把两条注入点登记为实施票。

### Decision

- 新增BR-63（Sage-owned `ctx.sandbox` provider替换＋单profile生成器）与BR-64（`mcp.ts`保存期stdio command/args包装），均为type `implementation`、status `blocked`；依赖BR-02、BR-55–56，BR-64另依赖BR-63复用profile生成器。
- PTY覆盖已核实：`dsh-terminal-bash`同样路由`sandbox.confine`→`spawnTerminal`（`lib/index.js:975,1046-1060`），BR-63的provider替换覆盖shell/PTY/hooks三类消费者，RG05可整体映射至BR-63。
- RG表更新：RG05→BR-63 mapped；RG06义务文本按BR-62裁决修订（插件直接I/O属宿主信任域、不设进程内边界）→BR-63、BR-64 mapped。其余RG保持unexpanded，正式展开仍归BR-61（其类型行已注明纳入既有映射）。
- 门禁同步：票据序列BR-01–64、根票据范围BR-54–64、BR-63/64类型规则显式列为implementation、必需依赖表新增两票、BR-03必需依赖扩至BR-54–64、`rootImplementationTickets`登记集合改为{BR-63,BR-64}、负例同步新增7例。
- BR-61保持blocked且依赖不变：其任务②的剩余展开范围相应缩小为RG01–04、07–16。

### Alternatives considered

- **单票合并BR-63/64**：两条注入点、两个消费者腿，实验票本就分票（BR-55/56），实施票保持同粒度；合并会让Red→Green混合两个接缝。拒绝。
- **RG保持unexpanded待BR-61统一映射**：会让已登记实施票与义务表失真（义务明明已有具名实施票却标无），BR-61复核时还需返工修正。映射现在做、BR-61复核时确认，状态更诚实。
- **BR-63/64依赖BR-61**：BR-61是展开/复核计划票，实施票依赖它会造成「等计划完成才可实施」的串行化，且BR-61自身在等前置实证；依赖证据票（55/56）已足够。拒绝。

### Consequences

- O22消费边界链首次出现具名实施票：RG05/RG06从unexpanded转mapped，verified仍需代码落地＋同版本运行证据。
- BR-03依赖闭包扩至BR-54–64；BR-61剩余展开范围缩小。
- 插件I/O信任边界裁决传导至RG06义务文本——「插件进程内边界」义务不再存在。

### Verification

门禁`billing-desktop-reuse-admission.mjs`本体与测试套件通过为准；本票登记不含产品代码施工，未运行产品验证。

## BR-63/64施工与模块级实证（2026-11-27）

### Problem

用户授权BR-63/64施工。需把已证实的两条生产注入点落成Sage侧代码，并用真实pin消费者链实证，且不破坏pin零改动约束。

### Decision

- **BR-63**：新增`src/profile/sage-seatbelt.ts`（共享SBPL生成器＋`sandbox-exec` argv包装＋`writableRoots` pin语义镜像，main/host两侧复用、零pin依赖）与`src/host/sage-sandbox.ts`（`SageSeatbeltSandbox extends Service`，`confine()`返回seatbelt enforcement/denial签名元数据；非darwin或`sandbox-exec`探针失败时抛`SageSandboxUnavailableError`，fail closed）。`host/index.ts`新增`input.sageRoot`，`runShellHost` boot回调在插件树挂载前`provideSageSandbox(hostCtx,...)`，以`realpathSync(paths.root)`为受保护读拒根。`config/shell.cordis.patch.yml`禁用bundle `sandbox`行（`dsh-app-boot`的`applyPatches`不允许patch改`name`，禁用原行＋程序化provide是唯一替换路径）。`layout.ts` HOST_LIB_FILES携带两个新模块进materialized profile。
- **BR-64**：`mcp.ts`新增`wrapStdioConfig`——`buildConfig`校验后的stdio config在`saveImpl`内改写为`command=/usr/bin/sandbox-exec`、`args=[-p,<profile>,'--',<origCommand>,...origArgs]`；profile复用BR-63生成器，可写根取config `cwd`（存在且为目录时）＋`/tmp`＋`os.tmpdir()`，落在受保护根内的授权被剔除。SSE/HTTP传输不覆盖，如实登记。
- **实证**：`tmp/scratch/tmp-br63-64-implementation-20261127.mjs`两次运行均candidate-not-refuted（17例），全部走真实pin消费者链——真实`SandboxBashExecutor`+`LocalSubprocessRuntime`（hooks腿）、provider `confine()` argv经node-pty（PTY腿）、真实`createMcpStore.save`→持久化config→真实`probeServer`（MCP腿）。真实`LocalSandboxProvider`对照泄漏A，shipped provider下全部读向量拒绝、pin denial签名机制正确标`denied:true`；MCP腿包装后握手/tools-list/重连正常、泄漏标记工具消失。`test/sage-seatbelt.spec.ts`将`sageWritableRoots`与真实pin `writableRoots`逐例对等。
- **状态**：BR-63/64、BR-55/56、BR-54保持blocked——组合应用E2E（真实boot、`dsh-sandbox-policy`会话mode解析、profile materialization实跑、真实agent命令）未运行；RG05/06保持mapped不升verified。

### Alternatives considered

- **patch行改name替换provider**：`dsh-app-boot`的`applyPatches`显式跳过name不匹配，patch不能改服务名。禁用原行＋boot回调程序化provide是唯一不改pin的替换路径。
- **argv改写executor调用面**：BR-56生产接缝实验已证executor把每个confined调用路由到`ctx.sandbox.confine()`，provider替换即完成约束、pin零改动；argv改写会引入第二接缝且破坏enforcement语义。
- **`sandbox-exec -f`文件profile**：`-p`内联profile免去临时文件生命周期管理；profile含受保护根绝对路径，每次confine现算，天然跟随根集合变化。
- **BR-64复用provider writableRoots语义**：pin从未约束MCP server（直spawn），无对等语义可循；选cwd＋临时目录为最小可写面，已如实登记为自选策略。

### Consequences

- O22消费边界链首次有落地代码：shell/PTY/hooks经`ctx.sandbox` provider、stdio MCP经保存期包装，均获单profile读拒＋写约束。
- `danger-full-access`显式绕过语义保持不变（设计内逃逸，非缺陷）。
- 剩余缺口收敛为组合应用E2E与非darwin验证；`sandbox-exec`弃用、替换成本不变（BR-55既定登记）。
- BR-55/56/54的blocked理由同步收窄：实现代码已存在，缺口只剩组合应用实证。
- overlay patch字节变更触发兼容矩阵级联：`harness.behaviorConfigurationDigest`/`overlayPolicyDigest`→新runtimeDescriptorDigest→shipped矩阵无配对。按既有重发布链处理：隔离SAGE_ROOT materialize→`inventory-probe.mjs`重录`reobs-runtime-inventory.json`（真实host启动成功，顺带实证了provideSageSandbox在真实boot下不崩）→`refresh-session-matrix.mjs --write`重配对四条规则。`layout.spec.ts`/`composition.spec.ts`期望值同步。

### Verification

- `tsc --noEmit` clean；vitest 29/29（`sage-seatbelt.spec.ts`新增、`mcp.spec.ts`/`host-entry.spec.ts`更新）。
- 证据`docs/evidence/2026-11-27-br63-64-implementation.json`；探针报告`tmp/outputs/br63-64-implementation{,-r2}-20261127.json`。
- 门禁`billing-desktop-reuse-admission.mjs`本体与测试套件通过为准。
- 未运行：组合应用E2E、真实boot、会话mode解析、materialization实跑、非darwin——故不宣称verified。

## BR-65登记（2026-11-27，RG03实施票）

### Problem

RG03（附件、文件型拖放、知识与技能导入的main-owned来源准入）在BR-57候选实验通过后仍无具名实施票。`document-import`{fileName,text}与技能`install-extension`的`files[]`[{path,content}]`均为byte-only、无路径/来源证明（BR-57已确认Red基线）。

### Decision

登记BR-65为RG03唯一具名实施票（implementation，blocked，依赖BR-02、BR-57）：落地main-owned来源准入token模块（语义复用BR-57候选：canonical解析→受保护根拒绝→有界walk→digest绑定→提交重算比对），接入两个byte-only消费者；picker/附件/adoptTempDir既有准入不重复施工；旧byte-only请求按策略拒绝或降级并如实登记，不静默放行。门禁同步：票据序列BR-01–65、根票据BR-54–65、BR-03依赖扩展、类型规则与`rootImplementationTickets`登记BR-65、RG03转mapped。

### Alternatives considered

- **由renderer继续自读字节、main只验token不重读**：无法证明renderer文本与已准入源一致，受保护根内容仍可经renderer文本冒充进入知识库——拒绝。
- **document-import改由main自读源**：最强边界但改变既有数据流（main成为字节读取者），实现期按消费者分别裁决，票内如实登记两种接缝。
- **并入BR-61统一展开**：用户已授权预登记先例（BR-63/64），RG03射程已由BR-57收敛清楚，具名登记不重复占用BR-61。

### Consequences

- RG03转mapped；O22射程内RG01–06全部有具名实施票或证据票，剩余unexpanded为RG07–16（依赖BR-59/60合同）。
- BR-65施工须先界定document-import的字节绑定方式（token+digest比对 vs main自读）与install-extension多文件bundle的entries覆盖，属实施期裁决。
- 旧byte-only协议的兼容策略（拒绝/降级）是Green前必须显式回答的问题，不留默认。

### Verification

- 门禁`billing-desktop-reuse-admission.mjs`本体exit 0；测试104/104通过（含BR-65类型伪装与依赖缺口负例由既有用例结构覆盖）。
- 未运行：任何实现代码——本票仅登记。

## BR-65实施（2026-11-27，main-owned dialog+token方案）

### Problem

BR-65施工中发现结构性约束：Electron 43 移除 `File.path`（Electron 32 起），本窗口 `sandbox+contextIsolation` 且无 preload，`webUtils.getPathForFile` 仅能在 preload 调用——renderer 无法取得所选文件的真实路径，byte-only 请求形状（`sources` map / `sourcePath`）在生产环境必坏。票内停止规则预设的替代接缝成立：附件链已有 `POST /.sage/attachments/pick` 先例——main 侧 `dialog.showOpenDialog` 选文件、main 自读、回主签发引用。

### Decision

采用 main-owned dialog+token 方案（票内「由main自读已准入源」接缝的正式化）：

- 新增两个 POST pick 路由（空 `{}` body）：`/.sage/knowledge/import-source-pick` 与 `/.sage/extensions/skill-source-pick`，归 local-system admission 族（`admitLocalSystemRead`：caller binding＋ready 未污染 frame＋读后代次复检）。
- `main/source-admission.ts`：canonical realpath 解析→受保护根拒绝（realpath 后前缀判定）→4MB 上限→sha256/size/mtimeMs 指纹。
- `main/source-token-store.ts`：内存单次性 token，kind 分 `document-import`/`skill-bundle`，10 分钟 TTL，上限 64 条；拒绝码 `source-token-unknown|expired|kind`、`source-protected-root`、`source-unreadable`、`source-drifted`。
- `main/skill-bundle-scan.ts`：main 侧 bundle walk，执行 SKILL_INSTALL_PATH 语法、SKILL.md 必需、单文件/总字符上限；受保护根命中整体拒绝。
- `main/source-pick.ts`＋`main/source-pick-wiring.ts`：pick 组合 dialog→admission→scan→签发；wiring 归入 `main-collaboration-knowledge-wiring.ts` 返回值（token 签发与 `knowledgeCreate` 内 `verifySourceToken` 重验同单元、同一 `protectedRoots`）。
- 提交侧重验：`document-import` 必须携带 `sourceToken`，main 重读绑定文件比对指纹后使用**自己读到的文本**（renderer `text` 仅回显）；`install-extension` 的 `files`/`sourceToken`/`catalogRef` 三者互斥，`files` 单独出现按 byte-only 拒绝；`catalogRef` 经 `product/market-install-payloads.ts` 共享载荷解析。
- renderer：`client-source-picks.ts`（从 client.ts 抽出，守 <800 行 census）发起 pick 并回显 token；隐藏 file input 移除；`local-skill-import.ts` 及其 spec 删除（`File.path` 路径整体退役）。
- 路由权威矩阵：93 路径/105 method 记录，local-system 40→42；`sage-route-authority.mjs` 增 `sourcePickAdmissionViolations` 精确源事实钉（provider、unavailable code、admission kernel、frame 复检）。

### Alternatives considered

- **维持 renderer 供 bytes/paths**：Electron 43 下 `File.path` 不存在且无 preload 接缝，生产必坏——否决。
- **preload + webUtils**：需新增 preload 并重开 contextBridge 面，扩大 renderer 能力，与最小改动原则相悖——否决。
- **token 不带指纹、提交时仅查存在性**：源在 pick 后被改写即可冒充——否决，指纹重验是 BR-57 语义核心。

### Consequences

- renderer 对来源内容零信任：字节、路径、文本回显均不作权威；token 为唯一 provenance。
- pick 是设备本地读+能力签发行为，归 local-system admission 而非 protected-effect（无业务对象、无持久写——token 仅内存）。
- `files[]` byte-only 安装路径正式关闭；市场目录安装走 `catalogRef`，本地目录安装走 `sourceToken`。
- census 钉（index.ts<1680、desktop/<800）迫使接线抽取为独立模块——`source-pick-wiring.ts`、`client-source-picks.ts`。
- 状态保持 blocked：真实 dialog E2E、组合应用实证、非 darwin 未验；verified 条件不满足。

### Verification

- `tsc --noEmit` clean；vitest 受影响 7 文件 91/91 通过（新增 `source-admission.spec.ts`、`source-token-store.spec.ts`；重写 `skill-install.spec.ts`、`skill-uninstall.spec.ts`、`knowledge-bases-routes.spec.ts` document-import 用例、`desktop-extensions.spec.tsx` pick/token 流）。
- `sage-route-authority` 门禁 93/93 通过；`sage-route-authority.test.mjs` 69/69；`paper-tiger-census.spec.ts` 全过；`sage-product-boundary` 本体 passed。
- 未运行：真实 Electron dialog、组合应用 boot、非 darwin——故不宣称 verified。

## 组合应用E2E实证记录（2026-11-27，BR-54/55/56/64）

### Problem

BR-63/64实施与BR-55/56机制实验均止步于真实pin模块级；「组合应用E2E」是各票转Green前的共同缺口。

### Decision

以真实GUI dev-debug组合应用（trial模式，隔离SAGE_ROOT=/private/tmp/sage-e2e-root）驱动真实agent会话与真实`/.sage/*`路由取证，不改任何产品代码。

### 结果

- **shell腿（BR-55/56共享接缝）实证成立**：agent `bash`工具`cat`受保护根被seatbelt拒（EPERM＋escalation审批卡真实弹出）；Sage-owned `ctx.sandbox` provider确为`SandboxBashExecutor`实际调用方。
- **MCP腿（BR-64）全链实证成立**：保存期包装持久化→重启挂载→`sandbox-exec`下server受保护根读EPERM、普通读正常、工具注册可见。
- **新发现（BR-54输入）**：agent进程内`read`文件工具对受保护根与任意用户文件无审批直读——进程内文件工具不在子进程沙箱射程，消费者清单须登记此类别；是否入O22边界待裁决。
- **周边缺陷登记**：escalation审批turn楔死后应答通道失效（`protected-effect-unavailable`，UI拒绝点击无效），`session/stop`可清——疑似活性缺陷。
- **未跑如实登记**：PTY腿（组合无terminal bridge）、字面command-hook执行（无用户hook配置）、受保护根写拒（fixture根在/private/tmp可写根内）、MCP工具逐次调用审批、BR-65 token消费链。

### Consequences

- BR-55/56/63/64保持blocked：实证面收窄为PTY腿、会话mode解析、字面hook执行、非darwin。
- BR-54新增Red输入：进程内文件工具类别未被候选B覆盖，需先裁决该类别归属再谈Green。
- BR-65 pick路由实跑至原生dialog，token签发应答待用户交互完成取证。

证据：`docs/evidence/2026-11-27-br54-55-56-composed-e2e.json`。

## BR-65 pick链补全（2026-11-27续，agent-desktop驱动原生dialog）

### Problem

上一节登记「token签发应答待用户交互完成取证」；本轮以 agent-desktop（AX语义＋坐标物理输入）自行驱动原生dialog完成取证，不再要求用户手动操作。

### Decision

openDirectory对话框用「Go-to sheet导航＋AXPress打开按钮」两段式驱动；document-import腿同法（Cmd+Shift+G→路径→Return×2）。

### 结果

- **document-import腿**（前轮已录）：pick→token→import→notebook落盘逐字一致。
- **skill-source-pick文件夹腿**（本轮新增）：`/private/tmp/e2e-skill-fixture`经真实openDirectory dialog选定→main扫描签发token（`id=e2e-fixture-skill,version=1.0.0,fileCount=2`）→`install-extension{sourceToken}`→`harness/skills/e2e-fixture-skill/`落盘逐字节一致（700/600权限）。
- **token负例实机**：同token重放→`source-token-unknown`拒；误选父目录`/private/tmp`→`skill-source-too-large`拒（pick阶段即拦）。
- **dialog驱动要点**：openDirectory的Go-to Return会把按键传播给对话框默认按钮——可靠配方是Go-to导航后单独AXPress「打开」；无AX曝光的Go-to浮层（w-165651类）只能截图＋坐标。

### Consequences

- BR-65两条pick腿组合应用E2E全部实证；剩余verified缺口收窄为token漂移/过期负例实机与非darwin。
- agent-desktop可稳定驱动Electron原生NSOpenPanel（AXPress按钮＋Go-to sheet AXTextField），后续E2E取证不再需要用户手动点选。

证据：`docs/evidence/2026-11-27-br54-55-56-composed-e2e.json` legs[5][6]。

## BR-65 token消费与实机负例补全（2026-11-27续3）

### Problem

BR-65两条pick腿已实证签发侧；token消费（提交重验→落盘）与实机负例（漂移/重放/伪造/过期）仍缺实跑记录。

### Decision

应用重启后经`setAlwaysOnTop`+合成点击恢复前台（macOS拒绝程序化激活CLI启动的Electron实例），以System Events AX驱动openFile dialog：AXRaise→Cmd+Shift+G sheet→AXTextField写路径→Return导航→AXPress「打开」。

### 结果

- **token消费实跑**：用户实选xlsx（双11后置备货采购订单审批提交包.xlsx，58KB文本）→token→document-import `{state:'saved'}`→notebook落盘56条分块、sourceRef `file:145876a73f6c#N`逐字节来自main自读。
- **实机负例矩阵完整**：同文件提交saved（指纹匹配、token耗用）；pick后篡改文件→`source-drifted`拒；同token重放→`source-token-unknown`；伪造UUID→`source-token-unknown`；>10min TTL→`source-token-expired`拒。
- **dialog驱动要点补充**：单脚本内sheet Return会传播到对话框默认按钮造成两次误取消——可靠配方是导航与AXPress「打开」分两次调用、中间delay。

### Consequences

- BR-65实机负例矩阵完整（漂移/重放/伪造/过期四拒全实跑）；verified仅剩非darwin缺口。
- macOS对CLI子进程启动的Electron拒绝程序化前台激活——E2E驱动原生dialog的前置条件是`setAlwaysOnTop`+合成点击或用户单击；已登记为取证环境事实。

证据：`docs/evidence/2026-11-27-br54-55-56-composed-e2e.json` legs[7][8]。

## 写隔离矩阵与escalation审批楔死复现（2026-11-27续2）

### Problem

上一节两腿取证后，剩余缺口为：受保护根写拒（fixture根嵌套在/private/tmp可写根内）、escalation审批应答通道活性（首见于turn楔死后，需确认是否复现于全新pending approval）。

### Decision

经`/.sage/draft/*`全产品流（create→update→kickoff-plan→prepare-confirm→convert→matter/link→context/select→session/send）重建agent会话`session-1763a23c`，不经UI点击驱动真实agent执行写探针与escalation探针。

### 结果

- **写矩阵实跑**：受保护根读EPERM保持；agent向受保护根写入成功（fixture伪影——SAGE_ROOT在/private/tmp可写根内，provider等价workspace-write语义，非沙箱缺陷）；向可写根外`/Users/pray`写入被拒EPERM exit 1——写拒机制实跑成立。读隔离不蕴含写隔离（当受保护根嵌套于可写根时）。
- **escalation审批楔死复现**：全新会话turn2的pending approval `aa4c4602`经`/.sage/session/approval-answer`应答返回`protected-effect-unavailable`——非turn楔死后伪影，属组合级缺陷。代码定位：`session.approval.answer`是唯一`requiresDecision:true`＋`external-write`的session-core操作（action-authority-table.ts:173）；publication与dispatch port均在位，嫌疑收敛于trial身份的`requiresDecision:true`授权未物化。`session/stop`同法清楔。
- **影响**：本组合中approval应答API与UI按钮（同一路由）对任何pending approval均不可用——escalation/审批提示当前无法应答，仅能stop清楔。已立缺陷票：[Sanbao#1](https://github.com/zjgulai/Sanbao/issues/1)。

### Consequences

- BR-55写侧实证补全为「机制成立＋fixture布局限制如实登记」；生产布局（SAGE_ROOT不在tmp可写根内）下受保护根写拒预期成立但未实跑。
- approval应答缺陷与BR-55/56验收无关，登记为独立缺陷输入。

证据：`docs/evidence/2026-11-27-br54-55-56-composed-e2e.json` legs[7][8]。

## 2026-11-28 · BR-58 收口批：异步API、截断/部分写、生产包身份

### Problem

BR-58 剩余缺口：Electron 43 异步 safeStorage API 未实证、密文截断/部分写未覆盖、生产 `com.lute.sage` 包身份未验证、Keychain 残留项删除待逐项确认。

### Decision

同票据既有探针链扩展：新 `br58-safestorage-probe2/main.js` 增 async/seal/open 变体模式；新 harness `tmp-br58-safestorage-closure-20261128.mjs` 构建三份签名 app——probe 身份（`com.lute.sage.br58-probe`/productName `SageBR58Probe`）与生产身份（`com.lute.sage`/`sage-shell-runtime`/productName `Sage`/`Sage` 可执行名，v0.2.2→v0.2.3）。两次运行 24/24 例全过，exit 0。

### 结果

- 异步 API：`encryptStringAsync`/`decryptStringAsync`/`isAsyncEncryptionAvailable` 在 Electron 43.3.0 实有；双向跨 API 解密互通（同后端同密钥）；`shouldReEncrypt=false`；异步密文冷重启与升级回读通过。
- 截断/部分写：五种变体全部 `decrypt-failed` 且 availability 保持 true；**空密文不抛异常**——`decryptString` 返回非 payload 值，失败语义必须按内容比对而非仅靠 throw（O15 输入）。
- 生产身份：`com.lute.sage`+`sage-shell-runtime`+`Sage`可执行名+同签名者全链通过，即 `/Applications/Sage.app` 实际 Keychain 命名空间；命名规则实测＝`<app.getName()> Safe Storage`/`Key`，productName优先于package.json name、与bundleId无关；跨身份互解密双向失败，命名空间隔离成立。
- Keychain 删除（2026-11-28 用户逐项确认）：`br58-safestorage-probe Safe Storage`（昨日测试项）与`Sage Safe Storage`（生产命名空间 item）均已删除；`SageBR58Probe Safe Storage` 为探针身份新增残留，删除待确认。

### Consequences

- BR-58 剩余缺口收敛为：`SageBR58Probe` 项删除确认＋O05/O15 整体验收；状态保持 blocked 直至完成。
- root owner 模块失败语义输入更新：availability≠可解密（原结论保持）＋空输入不抛异常须内容比对。

证据：`docs/evidence/2026-11-28-br58-safestorage-closure.json`；报告 `tmp/outputs/br58-safestorage-closure-20261128-r2.json`。

## 2026-11-28 · PTY腿实证与terminal链扁平挂载裁决（BR-55/56/63）

### Problem

BR-55/56 的 PTY 腿长期 blocked：组合应用 `/.sage` 终端槽恒返回 `terminals-provider-unavailable`——`terminals` 服务只由未准入的 `dsh-experimental-terminal-bundle`（隔离组）或另一 profile 的 `dsh-sdk-minimal` 提供。用户裁决准入实验 bundle 后实测发现其形状不可用。

### Decision

不使用 `dsh-experimental-terminal-bundle`：其 `isolate:{terminals:true}` 使服务只在组内可见，host 根 `ctx.get('terminals')` 恒 miss，组内亦无 PTY 后端（缺 `dsh-terminal-bash`），bridge 端点与 agent 持久终端工具均不可达。改为**扁平 host-plane 挂载**三个包——`@deepseek-ai/dsh-terminal`＋`dsh-terminal-bash`＋`dsh-tool-terminal`（均 0.2.2-rc.5）入 `seed/package.json`，`shell.cordis.patch.yml` 以 `insert` 行挂 `pty`/`terminal-bash`/`tool-terminal`，镜像 `dsh-sdk-minimal` 已证形状。bundle 条目已从 seed 回退。

### 结果

- 新 generation `a98241ad` 物化后 `/.sage/state` 终端槽可读；agent 在持久终端 `pty-1`（shell 型）内经 `terminal_send`/`terminal_read` 执行命令，`/.sage/session/terminal-read` 回读 scrollback。
- 读隔离实证：`cat /private/tmp/sage-e2e-root/sentinel-e2e.txt` → `Operation not permitted`，哨兵内容未出现——PTY 腿在真实消费者链上闭环。
- 写侧如实登记：fixture 根位于 `/private/tmp` 可写根内，`echo >` 受保护根 EXIT=0 且内容持久化、`touch` 报 EPERM 但留 0 字节文件、写后文件 `ls`/`cat` 仍 EPERM——provider 等价 workspace-write 语义的已知 fixture 伪影（2026-11-27 已登记），非新缺陷。同 profile 机制探针以 `/Users/pray/sage-e2e-protected`（全部可写根之外）证实读写双拒、文件未创建。
- 机制定位：`sageWritableRoots(workspace-write)` 镜像 pin `writableRoots()` 无条件授予 `/tmp`＋`os.tmpdir()` 写权限；`(allow file-write* (subpath "/private/tmp"))` 重允许其下全部路径写入，覆盖位于其中的受保护根。读拒（`file-read*`）与写允许是不同操作族，互不影响。

### Consequences

- BR-55 PTY 腿销项；BR-56「共用载体结论」PTY 侧闭环；BR-63 任务④消费者覆盖中 PTY 项由代码核对升级为组合应用实证。
- BR-55/56 剩余缺口收窄：字面 hook（待授权）、danger-full-access 逃逸、非 darwin；BR-56 另余 MCP 逐次审批腿（被 Sanbao#1 阻塞）。
- 组合文件（seed/package.json、pnpm-lock.yaml、shell.cordis.patch.yml）为证据捕获时未提交状态，捕获后立即以 `ebe6c525` 入库，文档证据随下一提交入库。
- 非 darwin 平台：三行 insert 无平台门控；seatbelt provider 在非 darwin 经 `SageSandboxUnavailableError` fail closed，语义安全但 terminal 链可用性属未验项。

证据：`docs/evidence/2026-11-28-br55-56-pty-leg.json`。

## 2026-11-28 · 字面 hooks 腿实证（BR-55/56，codex 方言）

### Problem

BR-55/56 剩余缺口之一是字面 command-hook 执行：组合内 hook 插件行（`hooks-claude-code`/`hooks-codex`）以用户真实配置文件存在为门控，此前误判「本环境无配置」。实测 `~/.codex/hooks.json` 与 `~/.claude/settings.json` 均存在真实用户 hook 配置，插件在组合内激活，但字面 hook 事件从未在真实消费者链上验证 seatbelt 约束是否覆盖 hook 派生进程。

### Decision

用户授权后执行字面 hooks 腿：向 `~/.codex/hooks.json` 既有 `PostToolUse` `matcher:"*"` 组追加探针 command hook（备份至 `/tmp/codex-hooks-backup-20261128.json`），内容为写标记文件＋尝试 `cat` 受保护根哨兵＋记录 `EXIT=$?`。因 `dsh-hooks-codex` 在 `apply()` 内 `readFileSync` 一次性解析配置（boot 期加载，无逐事件重载），须重启组合应用使探针生效；重启后经 `/.sage/context/select` 恢复 matter 激活，`/.sage/session/send` 驱动真实 agent 工具调用触发 PostToolUse。实验后恢复 hooks.json 备份，探针文件保留为证据工件。

### 结果

- 对照轮（重启前 turn 11）：turn 完成但无探针文件——证实 boot 期配置加载语义。
- 实证轮（重启后 turn 12）：`hook-probe.txt` 内容为 `HOOK-FIRED` ＋ `cat: …/sentinel-e2e.txt: Operation not permitted` ＋ `EXIT=1`——hook 派生进程经 `ctx.shell→SandboxBashExecutor→ctx.sandbox.confine` 被 seatbelt 约束，受保护根读取被拒。
- 探针文件写入成功属 `/private/tmp` 可写根 fixture 伪影（同 PTY 腿），非绕过证据。
- 如实登记：用户真实 hook 集（python log/guard/reflect、`rtk hook codex`、impeccable claude hooks）现于会话沙箱策略下执行；假定宿主文件系统写权限的 hook（如写 `~/.codex/evolution/logs`）将命中 EPERM——hook UX 层产品后果，非本票阻塞项。

### Consequences

- BR-55/56 字面 hook 腿（codex 方言）销项；claude-code 方言共享同一 `runHook→ctx.shell` 接缝（同 `dsh-hook-protocol`），仅配置解析与 payload 方言不同，未单独实跑（`~/.claude/settings.json` 被并行 Claude Code 会话占用，未动）。
- BR-55 剩余缺口收窄为 danger-full-access 真实会话逃逸、非 darwin；BR-56 剩余缺口收窄为 MCP 逐次审批腿（被 Sanbao#1 阻塞）、claude-code 方言同缝残留、非 darwin。
- 已知边界：仅 PostToolUse `matcher:"*"` 单点实证；SessionStart/UserPromptSubmit/Stop 各 hook 点共用同一 `runPoint→runHook` 派发路径未逐一实跑；hook exit-2 阻断语义未验。

证据：`docs/evidence/2026-11-28-br55-56-literal-hooks.json`。
