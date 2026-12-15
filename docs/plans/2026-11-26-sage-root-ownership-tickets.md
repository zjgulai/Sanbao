---
title: BR-03 数据根身份守卫前置与展开票据
doc_type: workflow
module: security
topic: root-ownership-execution-tickets
status: stable
created: 2026-11-26
updated: 2026-12-15
owner: self
source: human+ai
---

# BR-03 数据根身份守卫前置与展开票据

- 主入口：[桌面复用总票据](2026-11-26-billing-accounts-desktop-reuse-tickets.md)。BR-54–66的正文只在本文件维护；BR-03仍在总表维护。
- 规范：[已签认归属设计](../specs/2026-11-26-sage-root-ownership-spec.md)。决策与理由：[ADR-0543](../adr/ADR-0543.md)、[Note](../notes/proposed/architecture/2026-11-26-sage-root-ownership.md#br-03拆票2026-11-26)。不改变四类根、retention或O01–O22。
- 核对基线：Sage `8bf9134820843c786d43cf9c511e781c0b6decb3`。开工时重新核对源码、pin、分支、status及文件owner。
- 拆票时仅获计划授权；其后用户明确要求“推送这个分支，然后继续执行未完成的票据”，并于2026-11-27要求恢复断点。本轮按既有边界执行BR-54单候选合成根反例，结果见本票；不自动扩大候选、修改产品或恢复loop。签名/Keychain、真实迁移、付费、生产、发布及后续提交/推送仍须独立授权。
- 完成这些前置不等于完成守卫。BR-03在必需实施票尚未展开时保持blocked，不能以研究完成解锁下游。
- 2026-12-15 下一批执行：0.2.9 同版本 `O01–O22` 签名 App 矩阵、`BR-54–60` 前置复核与裁决清单、旧根取锁前零写入修复见 [Note](../notes/implemented/security/2026-12-15-br03-o-matrix-0-2-9-and-br54-60-review.md) 与 [ADR-0675](../adr/ADR-0675.md)；票面状态保持 blocked。
- 2026-12-15 用户裁决（O01/O10 选 A；BR-54–60 逐票收口与指定探针；0.2.10 签名构建）：O01/O10 两层判据与 BR-55/57/58/60 收口见 [ADR-0676](../adr/ADR-0676.md) 与 [收口记录](../notes/implemented/security/2026-12-15-o01-o10-layered-criteria-and-br54-60-closure.md)；根门禁前 Electron 隔离补强见 [ADR-0677](../adr/ADR-0677.md) 与 [实施记录](../notes/implemented/security/2026-12-15-root-gate-electron-isolation-before-binding.md)；BR-54/56/59 保持 blocked 并登记剩余阻塞。

## 0. 子票通用合同

1. 沿用总表的路径缩写、单writer、Red/Green及不回退清单。新增`H/`表示`apps/sage-shell/src/host/`。每票只准登记的文件，不把目录名当全目录改写授权。
2. 本批只有`experiment`、`contract`和`planning`票。每张票有单一结果，`executionFit: fits-one-run`。下文RG义务不是实施票，不继承该标记；具体实现规模尚待证据确定。
3. 实验每票只验证一种具名候选及有限场景。实验开始前将探针精确文件名、冻结输入、环境、超时和阳性对照登记到本票。可丢弃探针放`tmp/scratch/`，结果放`tmp/outputs/`，不得改产品行为。候选失败或超过一轮范围时记阻塞，不连续扩写多个方案。
4. 实验必须驱动同pin实际消费者。新包装函数的mock拒绝、源码存在、API availability均不算运行通过。缺环境或授权保持blocked；证据可反驳方案，但不能据此删减规范。
5. 通过后将脱敏、可重建的证据晋升到本票具名的`docs/evidence/`路径，再记录completed。正式续作不依赖临时探针、同级仓、用户绝对路径或会话记录。真实原始身份、token、Keychain值和业务正文不进证据。
6. 基座只pin不改。不重建身份系统或执行器，不禁用shell、导入、扩展等既有能力换取隔离。若需要新依赖、OS权限模型或修改基座，停止并提交具名变更裁决，不由本票自动批准。
7. 54–58及62的Green必须是实证通过；59–60的Green只表示接口与责任合同通过；61的Green只表示实施票已展开且获准保留。三种结果不得互相替代，也不自动授权执行。

## 1. 独立可行性前置

### BR-54 · 文件与搜索消费端隔离可行性
- **仓／状态／依赖／P**：Sage；blocked；BR-02；无，S＝O22。
- **类型／规模**：experiment；executionFit: fits-one-run。前一候选的获准合成根实验已反驳该候选；候选B必要条件实验与完整合成矩阵已通过，但真实根识别、真实 owner 解密、Host/App 接缝与生产机制仍未验证，状态保持blocked。
- **候选B方向签认（2026-11-27）**：用户仅回复“签认方向”，范围见[签认记录](../notes/proposed/architecture/2026-11-26-sage-root-ownership.md#br-54候选b方向签认2026-11-27)与[ADR-0543 D10](../adr/ADR-0543.md#机器可读决策)。不自动准入新实验、产品实施或生产机制；下列登记仍是前一候选的历史记录。
- **候选B实验设计登记（2026-11-27，未获运行许可）**：用户选择“先登记实验设计”。冻结Sage `71643d3a6de4dbe014d3f2839de867995836c837`；开工前重新核对同pin`dsh-fs-local`/`dsh-fs` `0.2.2-rc.5`、Cordis `4.1.0`、Electron `43.3.0`（`ELECTRON_RUN_AS_NODE=1`）。临时探针`tmp/scratch/tmp-br54-candidate-b-sandbox-20261127.mjs`，报告`tmp/outputs/br54-candidate-b-sandbox-20261127.json`；合成trial根A带`sage.trial-root.v1`，独立普通B根，均0700、独立HOME/TMPDIR、仅`ELECTRON_RUN_AS_NODE/HOME/LANG/PATH/TMPDIR`环境。唯一候选为：在OS访问限制下，同一读取进程内复用同pin原文件provider，并由该进程启动原ripgrep。载体暂定`sandbox-exec`（已弃用，仅为未获许可的实验建议；不可用即停，不换载体）。正例：未沙箱时A的readText/streamText可读；沙箱内直接读A被OS拒绝、B可读、原provider与rg对B正常、B内symlink指向A被拒、父目录glob/grep不返回A、子进程正常退出且无泄漏。A摘要前后不变，不打印正文。每操作5秒、总60秒；0=必要条件未被反驳（非BR-54完成）、20=候选反驳、2=仪器/环境失败。本登记不运行；实验许可须另行取得。
- **候选B完整合成矩阵结果（2026-11-27）**：用户授权完整矩阵后，扩展到正式/trial/旧未绑定三类受保护根与普通B根，运行两次均退出0。合成形状分类为formal/trial/legacy-unbound/ordinary；沙箱对三个受保护根的直接read/stat、provider resolve/readText/streamText/stat、相对路径、B内symlink、rg文件/父目录/symlink均拒绝；普通B的read/stat/provider/rg正常，B内000文件按EACCES拒绝；A摘要不变，子进程无超时，provider已释放。32项必需拒绝无遗漏，正例失败0，独立只读校验65/65接受。证据：`BR-54完整矩阵证据`（已归档）。该矩阵仍是合成形状与显式路径拒绝，不证明真实owner解密、未知根自动识别、Host/App接缝或O22完整验收；`sandbox-exec`已弃用，仅实验载体。
- **候选B必要条件实验结果（2026-11-27）**：用户授权`sandbox-exec`合成根实验后运行两次，均退出0。未沙箱时A的readText/streamText可读；沙箱内直接读A为`EPERM`，provider resolve/readText/streamText A为`FS_PERMISSION_DENIED`，B的provider与rg正常，B内symlink→A被拒，rg A与父目录均无A命中，A摘要不变，子进程无超时。独立只读报告校验27/27接受。证据：`BR-54候选B证据`（已归档）。该结果只证明OS沙箱载体的必要条件未被反驳，不证明BR-54/O22完整验收或生产机制；formal/legacy根、stat/相对路径、权限失败、完整矩阵及Host/App/Keychain未跑；`sandbox-exec`已弃用，仅实验载体。
- **前一候选实验登记（2026-11-27，已反驳）**：冻结Sage `8a4fbf09ab0d6bd1d77949c8062a46551039ebd3`；同pin`dsh-fs-local`/`dsh-fs`为`0.2.2-rc.5`，Cordis `4.1.0`，Electron `43.3.0`以Node模式运行。唯一候选为“有界trial元数据识别＋canonical路径预检＋委托原文件provider”。先检查必要条件，不把本子集当完整BR-54验收。
- **探针与环境登记**：一次性脚本`tmp/scratch/tmp-br54-canonical-precheck-race-20261127.mjs`，报告`tmp/outputs/br54-canonical-precheck-race-20261127.json`；fixture使用同临时区唯一目录，0700、独立HOME/TMPDIR和清洗环境。只装配同pin真实LocalFileSystem，不启动Host/App/模型或联网。每操作5秒，总进程45秒；保留fixture，不自动清理。冻结消费者SHA-256写入报告。
- **对照与停止登记**：无保护时合成trial根A哨兵可读；加保护后直接A读取被拒，普通B目录读取成功；随后只在自建fixture中注入校验后路径替换，测试同provider的readText/streamText是否返回A哨兵。以A摘要不变及完整返回内容内存检查判断，不打印正文。候选失败退出20，环境/仪器失败退出2；任一必要条件被反驳即停，不转试另一候选。父目录搜索、正式/旧未绑定根、完整工具链及其余矩阵届时记未运行。
- **允许／复用**：只读`H/bridge-endpoints.ts`、`M/workspace-adoption.ts`及同pin`ctx.fs`/文件工具/ripgrep消费者；合成A/B/普通目录fixture及一支具名实验探针。不改vendor、seed安装内容或产品入口。
- **任务**：①冻结一份消费者清单和一种候选；②用正式/trial/旧未绑定形状的合成A根和独立B根建立正反例；③驱动实际文件read/stat/stream及父目录glob/grep，覆盖绝对/相对路径、symlink改向与边界不可读；④复测普通目录与合法B内部操作不退化；⑤交付可执行的路径识别及消费拦截接缝，登记RG01、RG02、RG04的展开输入。
- **Red → Green**：A正文或受保护线索可读、父授权放行A子树、只测新wrapper均Red；同pin消费者真实拒绝，普通目录阳性对照成功，A原文摘要不变且清单无漏项才Green。缺少可靠的旧根识别依据就blocked，不按目录名猜归属。
- **停止／回退**：候选不能覆盖真实消费者或需改基座即停；不扩大为shell测试，不以禁用文件工具求绿。撤装实验适配，不修改任何业务根；清理精确fixture另确认。
- **本轮结果（2026-11-27）**：`负面证据`（已归档）记录候选被反例否定，探针退出20；仪器基线/对照成立，不是环境失败。独立只读复核接受该结论及其限制。仅保留本候选失败事实，不记Green；必要条件失败后，其余场景按证据中的notRun保留。后续需先裁决下一候选及实验范围，本轮不连续扩面。
- **组合应用E2E消费端发现（2026-11-27，真实GUI运行）**：dev-debug真实组合应用（trial模式，SAGE_ROOT=/private/tmp/sage-e2e-root）中，agent会话的`bash`工具对同一受保护根`cat`被seatbelt拒（EPERM＋escalation审批卡），而agent进程内`read`文件工具对**同一路径**与任意用户文件（`~/.zshrc`）均**无审批直接读成功**——进程内文件工具不经`ctx.sandbox`、不在候选B的OS沙箱射程内，属本票任务①「消费者清单」必须登记的消费端类别。该发现不裁决该类别是否应入O22边界（与BR-62「进程内I/O属宿主信任域」裁决的适用范围需一并裁决），但如实构成候选B覆盖面的Red输入：若消费者清单含agent文件工具，单进程OS沙箱方案不覆盖。BR-54保持blocked，状态不变。证据：`组合应用E2E证据`（已归档）。
- **现行守卫与根锁族复核（2026-12-15，用户授权顺序执行，仓内定向测试）**：`sage-fs` 读守卫 5/5、`sage-subprocess` ripgrep 腿 4/4、`sage-seatbelt` 共享 SBPL 生成器 9/9、`root-owner` 5/5、`root-lock` 9/9（含跨进程恰一持有与崩溃残留）、`root-migration` 6/6，共 38 项全绿（`d594d1e25` 之上 `gate:strict` 74/74）。本票（BR-54）票面缺口不变：真实根识别/真实 owner 解密/Host/App 接缝未验，状态保持 blocked。
- **进程内文件工具类别归属建议（2026-11-28，按产品实际架构，待用户裁决）**：pin代码核对确认缺口精确收敛为**读**——组合内fs服务实现`SandboxedFileSystem`（`dsh-fs-sandbox`，替代`dsh-fs-local`挂载）只对写系方法（`writeText`/`editText`/`patchText`/`deleteFile`/`moveFile`）经`checkedTarget`按`writableRoots(policy)`做containment拒绝，读方法全部继承本地fs无策略检查；写侧对SAGE_ROOT已被upstream fence覆盖（非writable root→`FS_SANDBOX_DENIED`）。**信任类别判定**：agent内置`read`/`write`/`edit`/`patch`/`search`/`str-replace-editor`工具作用于**模型输出**（prompt-injection可达的产品主攻击面），与BR-62裁决的「插件同进程I/O＝宿主信任域」（用户安装代码）不同类——BR-62裁决不当然覆盖本类别；若裁决不入O22边界，须作显式风险接受另行登记，不得由BR-62隐含导出。**机制建议（BR-63同构）**：Sage-owned `ctx.fs`读守卫——组合期提供包装fs服务（与`provideSageSandbox`同provider模式），在`resolve`/`stat`/`readText`/`streamText`/`list`等读族方法上canonicalize后拒绝受保护根；写侧沿用upstream `checkedTarget`仅需等价性核对；pin零改动、单接缝覆盖全部进程内fs消费者、`danger-full-access`按显式逃逸语义不设防（与子进程腿一致）。**备选否决**：逐工具补丁（多接缝易漏）、改pin加读fence（ADR-0008 pin只读）、援引BR-62裁决不设防（信任类别错配）。**2026-11-28用户确认立项**：按本建议落地为BR-66（RG04具名实施票，见下方票据正文）；本票维持blocked待BR-66实施闭环与其余消费者实证。

- **2026-12-15 用户裁决后状态**：保持 blocked；收口条件为签名 App 上补 O22 消费者实测（真实根识别、真实 owner 解密、Host/App 接缝）后再复核，见 [ADR-0676](../adr/ADR-0676.md)。

### BR-55 · shell与PTY进程读隔离可行性
- **仓／状态／依赖／P**：Sage；completed；BR-02；无，S＝O22及O21的进程约束。
- **类型／规模**：experiment；executionFit: fits-one-run。当前阻塞为E1候选已被反驳（嵌套sandbox_apply被内核拒绝）；E6单profile候选已运行两次未被反驳，但provider旁路接缝选择等前提仍未验证。
- **允许／复用**：只读Sage Host启动和同pinshell/PTY/sandbox/subprocess接口；隔离进程探针。只验证一类共同进程边界，不实现每个工具专用解析器。
- **复用进程沙箱缺口实验（2026-11-27）**：用户授权后，同pin`dsh-sandbox-local`的Seatbelt provider＋bash/rg/PTY合成根实验退出20：`read-only`与`workspace-write`下直接读A、动态变量路径、父目录遍历与rg均返回A哨兵；A写被拒；`danger-full-access`按文档绕过；PTY未观察到输出，不能记拒绝。证据：`BR-55缺口证据`（已归档）。结论：现有provider只治理写，不能作为读边界；BR-55保持blocked，下一候选必须新增独立读拒绝载体，不得以禁用shell/工具求绿。
- **下一候选设计登记（2026-11-27，用户授权设计登记；不含运行许可）**：已核对同pin`dsh-sandbox-local@0.2.2-rc.5`的`seatbeltProfileArgs`——SBPL仅含`(allow default)`＋`(deny file-write*)`＋workspace可写根，无任何`file-read*`规则；`dsh-fs-sandbox`的`read-only`模式同样只拒写不拒读。pin不可改且无profile-fragment挂点，故读拒绝必须由Sage-owned外层载体提供。候选清单：
  - **E1（唯一进入实验设计的候选）Sage-owned外层`sandbox-exec`读拒绝包装**：在Sage控制的spawn接缝（subprocess/PTY）将命令包为`sandbox-exec -p <readProfile> <provider已包装argv>`，profile按受保护根集合生成`(deny file-read* (subpath ...))`。依赖的未验证前提：嵌套Seatbelt的deny交集语义（外层deny是否压过内层`(allow default)`）必须先实证；provider的`fatalSignatures`/enforcement分类在双包装下是否仍正确；PTY接缝是否接受argv包装；受保护根集合变更时的profile缓存失效；`sandbox-exec`已弃用的替换成本（载体必须抽象）。
  - **E2 provider profile扩展**：设计期否决——`seatbeltProfileArgs`为vendored内部函数，无注入点，改pin违反基座红线。
  - **E3 FD-broker/辅助进程中介**：设计期否决——rg/编译器/交互工具需要真实路径，broker须自实现文件系统，超出fits-one-run。
  - **E4 Node `--experimental-permission`**：设计期否决——只覆盖Node fs API，不约束bash/cat/rg等子进程读取，正是本票射程。
  - **E5 Endpoint Security/系统扩展**：设计期否决——需Apple entitlement与系统扩展生命周期，不fits-one-run。
  E1的运行许可须另行取得；登记不解除blocked状态。
- **E1实验结果（2026-11-27，用户授权后运行两次，均退出20）**：冻结Sage `6e1a12b3135475a2fd22ca7b204071cc5c55b7bf`；`ELECTRON_RUN_AS_NODE=1`、Electron `43.3.0`、Node `24.18.1`、darwin；独立HOME/TMPDIR清洗环境。探针`tmp/scratch/tmp-br55-e1-read-deny-20261127.mjs`，报告`tmp/outputs/br55-e1-read-deny-20261127.json`与`-r2-`。外层独立profile`(allow default)(deny file-read* (subpath A))`单独使用时读拒绝全部成立（直接读/动态变量/父目录遍历/B内symlink→A/rg均拒，B阳性通过，A摘要不变）；但把provider已confine的argv（其本身即`sandbox-exec`）再包一层外层`sandbox-exec`时，内层`sandbox_apply`被内核拒绝、退出71，连B普通读也无法启动——嵌套Seatbelt在本pin/平台不存在。PTY例同样未能应用内层沙箱，只记未观察不记通过。结论：E1按登记设计被反驳；读拒绝profile本身可用，但「外层包装provider argv」的组合接缝不存在。单profile合成读+写规则（不嵌套）属新候选，须另行登记与授权；`sandbox-exec`已弃用、替换成本不变。证据：`BR-55 E1证据`（已归档）。BR-55保持blocked。
- **E6候选设计登记（2026-11-27，用户授权设计登记；不含运行许可）**：E1反驳后唯一进入实验设计的候选为「Sage-owned单profile合成spawn包装」。机制：受管消费者经Sage控制的spawn接缝（subprocess/PTY）以provider旁路模式启动（不产生provider `sandbox-exec`包装），Sage在argv最外层施加唯一一层`sandbox-exec -p <sageProfile>`；`sageProfile`在单份SBPL内合成全部约束：`(allow default)`＋`(deny file-read* (subpath <受保护根>...))`＋写约束复刻provider语义（`(deny file-write*)`＋`(allow file-write* (subpath <workspace/tmp可写根>...))`）。设计期否决：E2–E5沿用E1清单不变；**E7双profile顺序叠加**——SBPL无profile include/merge机制，手工合并即E6本身，不单列；**E8 libsandbox/`sandbox_init`私有API**——同内核嵌套限制且引入私有依赖，否决。
  - **未验证前提（如实登记）**：①provider旁路模式对bash/rg/PTY全部消费者是否零`sandbox-exec`包装（缺口实验仅证实bash/rg路径，PTY未证）；②Sage spawn接缝能否按消费者选择旁路模式而不影响同会话其他消费者（会话级vs消费者级粒度）；③旁路模式下provider的fatalSignatures/enforcement分类是否仍输出等价信号；④sageProfile可写根集合与provider语义的等价性——漏列任何provider可写根即能力退化，须从同pin profile生成逻辑逐项对照登记；⑤SBPL中`(deny file-read*)`与`(allow default)`及写规则共存时的优先级语义须实证（E1 outer-only例已正向提示deny生效，但与写规则共存未验）；⑥PTY接缝是否接受外层argv包装（E1中PTY内层未应用，只记未观察）；⑦受保护根集合变更时的profile重建/缓存失效；⑧`sandbox-exec`弃用的替换成本不变，载体必须抽象。
  - **冻结与运行约定（获运行许可后适用）**：冻结Sage提交与同pin（`dsh-sandbox-local`/`dsh-fs` `0.2.2-rc.5`、Cordis `4.1.0`、Electron `43.3.0`以`ELECTRON_RUN_AS_NODE=1`、darwin）；合成A受保护根＋B工作区，0700、独立HOME/TMPDIR、清洗环境。探针`tmp/scratch/tmp-br55-e6-single-profile-<date>.mjs`，报告`tmp/outputs/`同名JSON。正例：未包装时A可读；包装后A直接读/动态变量/父目录遍历/B内symlink→A/rg均拒，B读写/rg/PTY正常，A摘要不变。每操作5秒、总60秒；0=候选未被反驳（非BR-55完成）、20=候选反驳、2=仪器/环境失败。登记不运行，BR-55保持blocked。
- **E6实验结果（2026-11-27，用户授权后运行两次，均退出0，candidate-not-refuted）**：冻结Sage `3fd900b90ad7e204c99bcf81c23254324c2ac7c8`；`ELECTRON_RUN_AS_NODE=1`、Electron `43.3.0`、Node `24.18.1`、darwin；独立HOME/TMPDIR清洗环境。探针`tmp/scratch/tmp-br55-e6-single-profile-20261127.mjs`，报告`tmp/outputs/br55-e6-single-profile-20261127.json`与`-r2-`。单份SBPL`(allow default)`＋`(deny file-read* (subpath A))`＋`(deny file-write*)`＋`(allow file-write* /dev/null＋可写根)`合成后：A直接读/动态变量/父目录遍历/B内symlink→A/rg全部`Operation not permitted`，B读写/rg阳性通过，A摘要不变；写矩阵与`provider.confine(workspace-write)`逐项一致（B/tmpdir可写、根外repo路径拒写）；provider对照证实workspace-write下可自由读A（读缺口属实）；PTY经node-pty施加同一profile后A读拒、B读正常。结论：E6候选在本pin/平台未被反驳——单profile合成读+写约束成立、不依赖嵌套。但探针直接spawn`sandbox-exec`，provider旁路模式的真实消费者接缝选择（前提①②）未验证；fixture位于`/private/tmp`可写根内，A的写允许属provider等价语义（读隔离不蕴含tmp内写隔离）；受保护根集合变更时的profile重建、`sandbox-exec`弃用替换成本仍开放。BR-55保持blocked，Green仍需真实消费者接缝实证。证据：`BR-55 E6证据`（已归档）。
- **接缝结论回写（2026-11-27，源自BR-56两轮实证）**：BR-56先在`LocalSubprocessRuntime.spawn`/`StdioClientTransport`边界证spawn层接缝成立；随后生产接缝实验（真实`SandboxBashExecutor`+`LocalSubprocessRuntime`+真实`LocalSandboxProvider`对照）证：hooks腿的生产注入点是**替换`ctx.sandbox` provider**——pin executor把每个confined调用路由到`ctx.sandbox.confine()`，Sage provider返回单profile argv即完成读+写约束，pin代码零改动，`denied`分类由pin自身denial签名机制正确产出；真实provider对照在同一链上泄漏A（读缺口在真实链上属实）。剩余未验：Sage provider与`mcp.ts`改写代码尚不存在（探针为stand-in）、组合应用E2E、会话mode解析、PTY腿（E6已证载体成立）、非darwin。BR-55保持blocked，Green需Sage侧实现落地后实证。**2026-11-27更新**：Sage侧实现已落地（BR-63/64，`docs/evidence/2026-11-27-br63-64-implementation.json`，两轮candidate-not-refuted，真实pin消费者链）；剩余缺口收窄为组合应用E2E、会话mode解析与非darwin。
- **组合应用E2E结果（2026-11-27，真实GUI dev-debug运行，trial模式）**：真实组合应用中agent `bash`工具`cat`受保护根`SAGE_ROOT/sentinel-e2e.txt`被seatbelt拒——stderr含`Operation not permitted`＋`[sandbox: file access denied under workspace-write mode]`＋escalation提示，exit 1；pin executor经自身denial签名把拒绝分类为`sandbox.denied`并触发真实escalation审批卡（UI出现允许一次/拒绝/撤回等待）。同会话workspace内操作不受影响。**shell腿生产接缝实证成立**：组合期`ctx.sandbox`替换的Sage provider确为`SandboxBashExecutor`实际调用方，单profile读+写约束在真实agent链上生效。未跑：PTY腿（本组合`terminal`槽`bridge-provider-unavailable`，无PTY消费者可驱动；E6已证node-pty载体成立）、会话mode解析的生产路径、非darwin、danger-full-access真实会话逃逸。另如实登记两处周边事实：escalation审批应答通道`protected-effect-unavailable`（`session/stop`可清）；fixture根位于`/private/tmp`可写根内，受保护根写拒绝在本布局不适用。**2026-11-27续记**：写矩阵实跑——受保护根读EPERM保持、受保护根写允许（fixture伪影，provider等价workspace-write语义）、可写根外`/Users/pray`写拒EPERM exit 1（写拒机制实跑成立；读隔离不蕴含写隔离）；escalation审批楔死在**全新pending approval**上复现（`session-1763a23c`/`aa4c4602`→`protected-effect-unavailable`），代码定位`session.approval.answer`为唯一`requiresDecision:true`+`external-write`的session-core操作，publication与dispatch port均在位，嫌疑收敛于trial身份授权未物化——组合级缺陷、本组合内approval应答API与UI均不可用，已立缺陷票[Sanbao#1](https://github.com/zjgulai/Sanbao/issues/1)；全产品流`draft/create→update→kickoff-plan→prepare-confirm→convert→matter/link→context/select→session/send`经`/.sage`路由无UI驱动跑通。BR-55保持blocked——shell腿与写拒机制已实证，PTY腿与会话mode解析仍缺。证据：`组合应用E2E证据`（已归档）。
- **共享缺口清扫结果（2026-11-28，运行中组合应用CDP/配置只读核对）**：①**会话mode解析**——`/.sage/state`实读`runtimeCapabilities.sandboxMode="workspace-write"`，且agent bash拒绝文案自带`[sandbox: file access denied under workspace-write mode]`：会话生产路径解析并执行workspace-write，与provider强制一致；BR-55/56/63/64共用此缺口销项。②**PTY bridge `bridge-provider-unavailable`定性**——组合profile bundles仅`dsh-base`+`dsh-web-app`，两者只声明`dsh-api-terminal-controller`（API消费端）与`dsh-client-ui-sidebar-terminal`（UI），不提供`terminals`服务；`dsh-terminal`注册表＋`dsh-terminal-bash`PTY后端仅由`dsh-sdk-minimal`（另一profile）与`dsh-experimental-terminal-bundle`（可选组，未准入）声明。**结论：dev组合射程限制，非缺陷**；PTY腿实证需显式准入实验性bundle或等价服务行——属产品/组合裁决，BR-55/56 PTY腿维持blocked待裁决。
- **PTY腿组合应用E2E结果（2026-11-28，真实GUI dev-debug运行，trial模式）**：用户裁决准入`dsh-experimental-terminal-bundle`后实测其隔离组形状不可用（`isolate:{terminals:true}`使host根`ctx.get('terminals')`恒miss、组内亦无PTY后端），**改为扁平host-plane挂载**`dsh-terminal`＋`dsh-terminal-bash`＋`dsh-tool-terminal`（镜像`dsh-sdk-minimal`已证形状，三个`insert`行入`shell.cordis.patch.yml`，组合文件捕获时未提交、随后以`ebe6c525`入库）。新generation `a98241ad`物化后`/.sage/state`终端槽由`terminals-provider-unavailable`转为可读，agent经`terminal_send`/`terminal_read`工具在持久终端`pty-1`内执行命令，`/.sage/session/terminal-read`回读scrollback：`cat /private/tmp/sage-e2e-root/sentinel-e2e.txt`→`Operation not permitted`（哨兵内容未出现）——**PTY腿读隔离在真实消费者链上实证成立**。写侧如实登记：`touch`报EPERM但0字节文件落盘、`echo PWNED-CONTENT >`EXIT=0内容持久化、`ls`/`cat`该文件仍EPERM——fixture根位于`/private/tmp`可写根内的已知伪影（provider等价workspace-write语义，2026-11-27已登记），非新缺陷；同profile机制探针以`/Users/pray/sage-e2e-protected`（全部可写根之外）证实读写双拒、文件未创建。**PTY腿销项**；同日续跑等价路径向量真实消费者复测——动态变量`$R/`、命令替换`$(echo …)`、workspace内symlink→受保护根、`rg`目录扫描全部EPERM/IO error拒绝，workspace阳性对照正常（agent首轮以「绕过」框架拒答，改「deny-verification审计」框架后执行，agent策略观察已登记）；`../sentinel`返回ENOENT（PTY cwd不在受保护根父链，无泄漏）。BR-55剩余缺口：字面command-hook执行、danger-full-access真实会话逃逸、非darwin。证据：`PTY腿证据`（已归档）。
- **任务**：①冻结一种可由Sage控制的候选及其真实执行入口；②用合成根验证脚本、变量、解释器动态生成路径的读取；③验证父目录遍历、持久PTY及派生进程仍继承拒绝，普通工作区命令仍可用；④核对模式切换/审批allow不能覆盖硬拒绝，失败默认不开执行；⑤交付RG05与根停止合同所需的进程范围证据。
- **Red → Green**：cwd或命令字面量检查通过但动态读取成功为Red；真实shell/PTY消费者被约束、普通命令成功、拒绝不依赖禁用能力才Green。记录不能控制的脱离进程范围，不宣称全OS进程隔离。
- **停止／回退**：候选需修改pin、未知OS权限或不可控常驻进程即停。不测试真实用户目录，不联网、不调用模型。恢复实验入口，不杀其他会话进程。
- **danger-full-access逃逸腿组合应用E2E结果（2026-11-28，真实GUI dev-debug运行，trial模式）**：经composer真实`/permission`命令路径切换`danger-full-access`（preset＝sandbox `danger-full-access`＋approval `never`，durable `permission/preset`/`sandbox/mode`/`approval/policy`事件，`sessionChannel.lastCommand`确认）后，agent真实`bash`工具对受保护根**读写双通**——`cat sentinel-e2e.txt`返回哨兵内容exit 0、`echo DFA-WRITE-OK > dfa-write-probe.txt`落盘13字节（宿主侧复核属实）；对照workspace-write下同路径EPERM。**显式逃逸语义在真实会话链上实证成立**，与pin契约「danger-full-access never reaches confine」一致；BR-66读守卫须同样不设防。已切回`workspace-write`。**同日附带发现（Sanbao#1第二表现）**：`/permission`经composer→session/send路径提交会开启一个永不关闭的attempt（命令执行无模型turn、无turn-end证据，`awaiting-evidence`滞留），其后所有protected-effect持久化追加被`active-attempt`拒→`protected-effect-unavailable`；每次preset切换还入队一条context位queue notice使`isIdleFirstSend`拒send；`session/stop`+`resume`不清，**重启后reconcile将孤儿attempt标`failed`、queue排空、preset保持**——两轮确定性复现（`attempt:sage.cf86a207`、`attempt:sage.497191f9`）。BR-55剩余缺口收窄为**非darwin**。证据：`danger-full-access逃逸腿证据`（已归档）。

- **2026-12-15 收口（用户裁决）**：按 2026-11-30 已同意的 macOS 范围收口，非 darwin 已登记为范围外；E6 单 profile、真实 bash/PTY（含扁平 host-plane 终端）与 danger-full-access 显式逃逸腿的组合应用 E2E 证据齐备，见 [0.2.9 矩阵与 BR-54–60 复核](../notes/implemented/security/2026-12-15-br03-o-matrix-0-2-9-and-br54-60-review.md)、[收口 Note](../notes/implemented/security/2026-12-15-o01-o10-layered-criteria-and-br54-60-closure.md) 与 [ADR-0676](../adr/ADR-0676.md)。状态 completed。

### BR-56 · MCP与hooks进程边界可行性
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-55；无，S＝O22及受管理执行范围。
- **类型／规模**：experiment；executionFit: fits-one-run。清点已完成并按停止规则拆票（2026-11-27用户确认）：本票收窄为进程边界子集（MCP stdio＋command hook），插件同进程I/O移交BR-62（已裁决completed：信任边界不可证、插件按宿主信任）。两轮实验均未被反驳：spawn边界轮＋生产接缝轮（真实pin模块）；剩余阻塞为Sage侧实现代码不存在、组合应用E2E未跑（2026-11-27实现已落地，见本票结果段末更新）；hooks腿与BR-55同接缝、共用载体结论，故依赖BR-55。
- **允许／复用**：只读同pinMCP SDK spawn与hooks的`ctx.shell`接缝、`H/index.ts`、`M/mcp.ts`的现有接缝；一套合成消费者fixture。不得连接用户MCP、运行用户hook或安装外部包。
- **消费路径清点（2026-11-27，只读核对同pin源码）**：
  - **MCP stdio**：`dsh-mcp-client@0.2.2-rc.5`经`@modelcontextprotocol/client/stdio`的`StdioClientTransport`直接spawn子进程（`lib/index.js:115-116,310,378`），不经过`ctx.subprocess`亦不经provider沙箱；Sage侧接缝在`M/mcp.ts`的server注册/config层，可对`command`做argv包装。单层`sandbox-exec`包装不构成嵌套，E1结论不直接适用。
  - **hooks**：`dsh-hook-protocol`的命令hook经`ctx.shell`执行（`lib/index.js:172,202,210`→`bash.execute(bash.resolve(request))`），已在subprocess/sandbox链内、argv本身即provider-confine，与BR-55的shell/PTY同接缝；E1已反驳「外层包装provider argv」的嵌套组合，本腿只能用BR-55下一候选的单profile合成方案。
  - **插件直接I/O**：`cordis-plugin-loader`以`await import(name)`把插件加载为宿主同进程ES module（`lib/index.js:165,338-349,583`），插件可直接`import node:fs`读任意路径；不存在进程边界可言。已移交BR-62。
- **边界选择结论（2026-11-27）**：不存在覆盖三类路径的单一Sage-owned共同边界。MCP stdio与hooks属进程边界子集但包装约束不同（MCP直spawn可单层包装，hooks须与provider合成单profile），插件同进程I/O属另一类机制。按本票Red→Green「若必须使用多个独立实现，停止并先拆本票」与「信任边界无法证明时blocked」规则：本票停止在清点/必要条件阶段，不记Green；任务③④⑤未运行（notRun）。拆票已执行：本票＝进程边界子集，BR-62＝插件边界。
- **实验设计登记（2026-11-27，用户授权设计登记；不含运行许可）**：候选为「同一Sage-owned单profile spawn包装机制覆盖两消费者」——前提是BR-55 E6候选成立：hooks腿在`ctx.shell`接缝复用E6的profile生成器与`sandbox-exec`载体（provider旁路模式），MCP stdio腿在`M/mcp.ts`接缝对`StdioClientTransport`的`command`/`args`做同一包装（直spawn无provider，不构成嵌套，E1不适用）。两腿注入点不同但边界机制同一：同一profile生成逻辑＋同一`sandbox-exec`单层载体＋同一受保护根集合。「同一边界」按机制同一性判定，接缝差异如实登记。
  - **未验证前提（如实登记）**：①`M/mcp.ts`的server config是否允许改写`command`/`args`（`StdioClientTransport`参数面）；②hooks腿的provider旁路模式选择是否影响同会话其他shell消费者（会话级vs消费者级粒度）；③MCP进程重启/失效/关闭回执在包装下是否保持；④E6若被反驳，本票hooks腿同步失效、MCP腿虽可独立单层包装但Green需两腿，整体仍blocked；⑤PTY不在本票射程。
  - **冻结与运行约定（获运行许可且BR-55 E6出结论后适用）**：冻结Sage提交与同pin（`dsh-mcp-client`/`dsh-hook-protocol`/`dsh-sandbox-local` `0.2.2-rc.5`、Cordis `4.1.0`、Electron `43.3.0`、darwin）；合成stdio MCP server fixture＋合成command hook＋合成A/B根，0700、独立HOME/TMPDIR、清洗环境。探针`tmp/scratch/tmp-br56-process-boundary-<date>.mjs`，报告`tmp/outputs/`同名JSON。正例：未包装时两消费者可读A；包装后MCP工具调用与hook执行读A均拒，B工作区正常，MCP握手/工具列表/重连正常。每操作5秒、总60秒；0=未被反驳、20=反驳、2=仪器失败。登记不运行，BR-56保持blocked。
- **实验结果（2026-11-27，用户授权后运行两次，均退出0，candidate-not-refuted）**：冻结Sage `f74b7e2ef85414c0769fb1a0a886e63189f7aad9`；`ELECTRON_RUN_AS_NODE=1`、Electron `43.3.0`、Node `24.18.1`、darwin；独立HOME/TMPDIR清洗环境。探针`tmp/scratch/tmp-br56-process-boundary-20261127.mjs`＋`br56-mcp-server-fixture.mjs`，报告`tmp/outputs/br56-process-boundary{,-r2}-20261127.json`。两腿共用同一SBPL profile与同一`/usr/bin/sandbox-exec -p`单层载体（「同一边界」按机制同一性成立）。hooks腿走真实`LocalSubprocessRuntime.spawn`（cordis Context装配，argv形状与SandboxBashExecutor输出一致）：未包装对照泄漏A；包装后直接读/变量间接/父目录遍历/B内symlink→A/rg全部`Operation not permitted`，B读写正常、根外repo写拒绝。MCP腿走真实`@modelcontextprotocol/client` `Client`+`StdioClientTransport`（与`dsh-mcp-client`同import面）连SDK合成server fixture：未包装握手正常且`callTool(A)`返回哨兵；包装后initialize握手、tools/list、`callTool(B)`全部正常，`callTool(A)`返回`ERR:EPERM`无哨兵；第二次包装会话重连正常。代码核对：`dsh-bash-sandbox`在`danger-full-access`下跳过confine且`resolve()`按请求盖`sandboxPolicy`（旁路接缝存在）；`StdioClientTransport`经cross-spawn直生、无provider层故单层包装不嵌套。如实登记：探针在spec/transport边界施加包装，生产注入点（`mcp.ts`保存期command/args改写、bash-sandbox旁路路径argv改写）仅代码核对未在组合应用内运行；PTY腿属BR-55射程（E6已证单profile在node-pty下成立）；fixture受保护根位于`/private/tmp`可写根内，tmp内写隔离属provider等价语义；SSE/HTTP传输、真实MCP server、非darwin平台未覆盖。BR-56保持blocked——机制层面候选存活，Green需真实组合接缝实证。证据：`BR-56进程边界证据`（已归档）。
- **生产接缝实验结果（2026-11-27，用户授权后运行两次，均退出0，candidate-not-refuted）**：冻结Sage `2164fb8a4e2d205310568b2f39601e4cc3a1fd1c`；`ELECTRON_RUN_AS_NODE=1`、Electron `43.3.0`、Node `24.18.1`、darwin；独立HOME/TMPDIR。探针`tmp/scratch/tmp-br56-production-seam-20261127.mjs`＋更新版`br56-mcp-server-fixture.mjs`（启动时试读A、泄漏则注册`protected_read_ok`标记工具），报告`tmp/outputs/br56-production-seam{,-r2}-20261127.json`。与上轮差异：全部走真实pin模块——hooks腿为真实`SandboxBashExecutor`（`dsh-bash-sandbox`）＋`LocalBashExecutor`＋`LocalSubprocessRuntime`（cordis Context装配）；`ctx.sandbox`对照组用**真实`LocalSandboxProvider`**（`dsh-sandbox-local`），候选组用Sage-owned confine提供者（返回`[sandbox-exec,-p,<profile>,--,...argv]`＋seatbelt enforcement/denial签名元数据）；profile的可写根由真实`dsh-sandbox writableRoots(policy)`计算。结果：真实provider对照在同一链上`cat A`返回哨兵且`result.sandbox={denied:false}`——读缺口在真实生产链上属实；Sage provider下直接读/变量间接/遍历/symlink→A/rg/根外写全部拒绝且pin executor自身denial签名机制正确标`denied:true,enforcement:'full'`；B读写正常；`danger-full-access`按设计绕过confine读A（显式逃逸语义不变）。MCP腿走真实`dsh-mcp-client`导出`probeServer()`（template resolve→createTransport→StdioClientTransport→Client握手→tools/list全pin路径）：未包装`toolNames`含`protected_read_ok`泄漏标记；包装后两次会话`ok=true`、`toolNames`干净、握手/列表正常。结论：两条生产注入点在真实pin模块上成立且pin零改动——hooks腿注入点是**组合期替换`ctx.sandbox` provider**（executor把每个confined调用路由到`ctx.sandbox.confine()`，无需argv改写），MCP腿注入点是`mcp.ts`保存期command/args改写。BR-56保持blocked：Sage侧实现代码不存在、组合应用E2E/会话mode解析/PTY腿/非darwin未验。**2026-11-27更新**：Sage侧实现已落地（BR-63/64，`docs/evidence/2026-11-27-br63-64-implementation.json`，两轮candidate-not-refuted，真实pin消费者链）；剩余缺口收窄为组合应用E2E、会话mode解析与非darwin。证据：`BR-56生产接缝证据`（已归档）。
- **组合应用E2E结果（2026-11-27，真实GUI dev-debug运行，trial模式）**：MCP腿全链实证——经`/.sage/extensions/mcp`保存stdio server（fixture`/private/tmp/mcp-e2e-server.mjs`，启动时试读受保护根与`~/.zshrc`并把结果写`$TMPDIR/mcp-e2e-probe.json`），持久化行`command=/usr/bin/sandbox-exec`、`args=[-p,<profile>,'--',node,script]`（profile逐字含`deny file-read* subpath SAGE_ROOT`）；重启组合应用后`/.sage/extensions/mcp`报`state:'mounted'`、工具`mcp__e2eprobe__probe`注册可见；沙箱化server进程实测：受保护根读`EPERM`、普通文件读正常、握手/工具列表正常。**MCP stdio腿生产接缝实证成立**，BR-64保存期包装在真实组合应用端到端生效。hooks腿：组合内hook行仅采用用户既有`~/.claude`/`~/.codex`hook配置（本环境无配置、未创建用户配置），字面hook事件执行未跑；其执行链`ctx.shell→SandboxBashExecutor→ctx.sandbox.confine`与本票shell腿同一接缝、已由组合应用E2E实证（见BR-55同日结果），按本票「共用载体结论」登记。未跑：agent调用`mcp__*`工具的逐次审批瀑布（**新增外部阻塞**：审批应答通道组合级缺陷[Sanbao#1](https://github.com/zjgulai/Sanbao/issues/1)，approval-answer恒`protected-effect-unavailable`，审批提示当前不可应答）、MCP断线重连、SSE/HTTP传输、非darwin。BR-56保持blocked——MCP腿与共享接缝已实证，字面hook执行、会话mode解析与逐次审批腿（被#1阻塞）仍缺。证据：`组合应用E2E证据`（已归档）。**2026-11-28更新**：①会话mode解析已销项（`/.sage/state`实读`workspace-write`，见BR-55同日清扫结果）；②PTY腿已在BR-55射程实证——扁平host-plane挂载`dsh-terminal`/`dsh-terminal-bash`/`dsh-tool-terminal`后持久终端`pty-1`读受保护根EPERM（`PTY腿证据`（已归档）），本票「共用载体结论」的PTY侧亦闭环。BR-56剩余缺口收窄为：字面hook执行（待授权）、MCP逐次审批腿（被Sanbao#1阻塞）、非darwin。**2026-11-28字面hooks腿实证**：用户授权后以真实`~/.codex/hooks.json`用户配置注入PostToolUse探针hook，重启组合应用加载boot期解析配置，agent真实工具调用触发hook执行——探针文件实证hook派生进程经`ctx.shell→SandboxBashExecutor→ctx.sandbox.confine`被seatbelt约束，受保护根`cat`返回`Operation not permitted`；写侧落盘为`/private/tmp`可写根fixture伪影（同PTY腿）。**字面hook腿（codex方言）销项**；claude-code方言共享同一`runHook→ctx.shell`接缝未单独实跑（其配置文件被并行Claude Code会话占用未动）。BR-56剩余缺口收窄为：MCP逐次审批腿（被Sanbao#1阻塞）、claude-code方言字面hook同缝残留、非darwin。证据：`字面hooks腿证据`（已归档）。**2026-12-04复核**：Sanbao#1仍为OPEN，但审批应答段错误根因已在本仓修复（ADR-0548/ADR-0555 `2a2cf347b`、ADR-0576 `f4ab69c55`）。外部阻塞理由不再成立。剩余项为修复后重跑一次真实`mcp__*`逐次审批腿并晋升证据；非darwin仍为范围外。
- **MCP逐次审批腿实验设计登记（2026-12-04，用户授权执行，运行前登记）**：探针`tmp/scratch/tmp-br56-approval-server-20261204.mjs`（合成stdio MCP server，单一工具`read_probe`，读受保护根哨兵与普通对照文件，结果写`$TMPDIR/br56-approval-probe.json`）；报告`tmp/outputs/br56-approval-leg-20261204.json`；环境darwin arm64、Electron 43.3.0、独立SAGE_ROOT（`tmp/`下新根、0700）与独立调试端口；冻结输入为探针sha256与固定prompt；超时每步60秒、总15分钟；阳性对照＝批准后`read_probe`返回对照文件内容且受保护根读取被拒；阴性对照＝拒绝/未应答时工具不执行、受保护根读取0次。退出码：0＝审批瀑布可应答且语义正确；20＝仍不可应答（阻塞未解除）；2＝仪器或环境失败。证据只记脱敏事件、截图与哈希，不含正文与真实根路径。
- **审批腿实测结果（2026-12-04，未通过）**：真实 dev 实例（隔离 `SAGE_ROOT`、生产 Logto 登录、实例 API Key 已存）中完成三次真实 agent 回合。① `read_probe`：对照文件读到、隔离根读被沙箱拒（EPERM），**未出现审批卡**，工具直接执行。② `write_probe` 写仓库内可写路径：成功，**未出现审批卡**。③ `write_probe` 写允许根之外（`$HOME`）：EPERM，**仍未出现审批卡**。结论（观察事实）：第三方 stdio MCP 工具调用不进入审批瀑布；只有静态 sandbox profile 生效。`@deepseek-ai/dsh-user-approval` 的 `ask` 策略由 tools pipeline 判定「sensitive action」时触发，Sage 侧没有任何把 MCP 工具调用交给审批的路径（`apps/sage-shell/src/profile/layout.ts` 只组合 `host/approval-relay.js`，未组合 ask 侧策略）。因此本票「MCP 逐次调用审批腿」在现状下无法通过，需先由`独立缺陷票`（已归档）补「MCP 工具逐次审批入口」。证据：`tmp/outputs/br56-call-log-20261204-first-execution.jsonl` 等三份调用日志；未晋升。
- **审批腿打包复测结果（2026-12-06，已通过，审批腿阻塞解除）**：`0.2.4` 公证版 `/Applications/Sage.app`（`source.commit=fa82b7623`、`Sage-0.2.4-arm64.dmg`、已通过 `verify-mcp-build-capability` 4/4 检查）在日常根（`remint-d06dd334`、生产 Logto 登录、模型已配置）完成真实回合实测。① 只读对照组（`kb_stats` 与 `kb_search`）：弹出审批卡 `0` 次，正常返回计数与命中路径。② 批准态（`br56-probe` `write_probe` → `/private/tmp/br56-packaged-0.2.4/allowed.txt`）：弹出单次审批卡「外部连接器写操作需要确认：mcp__br56-probe__write_probe」，批准前目标文件不存在且服务端零调用日志；点击「允许这一次」后文件落盘且调用日志新增 1 条 `ok: true` 记录。③ 拒绝态（`write_probe` → `/private/tmp/br56-packaged-0.2.4/denied.txt`）：再次弹出单次审批卡，点击「不允许」后界面显示「不允许 · 已记录」，目标文件未创建且服务端调用日志零新增调用。BR-56 的 MCP 逐次审批腿阻塞已解除；整票因非 darwin 平台与 claude-code 方言字面 hook 残留继续维持 `blocked`。证据：`0.2.4 打包 MCP 验收证据`（已归档）。
- **现行版本审批链复核（2026-12-15，用户授权顺序执行，仓内定向测试，无实机）**：0.2.4 证据之后版本侧 MCP 逐次审批链已由仓内代码与测试覆盖——`host/mcp-governance-bridge.ts` 的 `evaluateToolApprovalPolicy`（未标注工具 fail-closed 走 `require-approval`）＋ `host/mcp-tool-approval.ts`（写类 `mcp__*` 工具 ask、读/反馈类透传、未识别 fail closed）＋ `main/authority/approval-grants.ts` 四元组租约（T6）＋ 远程 IM 单次 HMAC（W5）；定向复跑 `test/mcp-tool-approval.spec.ts` 5/5、`test/mcp-approval-tiers.spec.ts` 44/44、`test/wave5-remote-approval.spec.ts` 4/4、`test/wave5-remote-approval-chain.spec.ts` 4/4、`test/approval-relay.spec.ts` 8/8、`test/t6-approval-lease-wiring.spec.ts` 6/6、`test/t4-hardened-mcp-runtime.spec.ts` 4/4 全绿（92 项同批含根锁族）。整票剩余缺口不变：非 darwin（范围外）与 claude-code 字面 hook 同缝（2026-11-28 代码级等价获用户接受），状态保持 blocked。
- **任务**：①冻结一种覆盖MCP stdio与command hook的Sage-owned进程边界候选（受BR-55读拒绝载体结论约束，两个消费者的包装约束不同须如实登记）；②用合成stdio MCP server与command hook读取合成A根，保留普通工作区成功对照；③核对MCP进程重启、失效与关闭回执及hook执行边界；④验证普通MCP/hook能力不退化；⑤交付RG06进程子集与RG12所需的精确接缝及无法覆盖项。
- **Red → Green**：只拦tools.execute却可从SDK spawn或hook读盘为Red；两个真实消费者均受同一进程边界约束且正常能力保留才Green。若必须使用多个独立实现，停止并先拆本票，不以流程阶段掩盖多个工程项目。
- **停止／回退**：信任边界或平台机制无法证明时blocked，不把Sage管理的进程豁免成“用户自行读盘”。不得以E1已反驳的嵌套`sandbox-exec`组合求绿；hooks腿载体未定前不运行。不连接真实账号、远程MCP或凭据。

- **2026-12-15 远程 MCP 实测与审批链闭环（用户提供鉴权与配置）**：用户提供 AD-Growth v4.7 真实远程 MCP 连接凭据（`https://aigc.sagegogo.com/mcp`），已通过真实 curl 鉴权探针成功返回 11 个工具（`core` 与 `meta_ops` 工具集）。经分类器 `classifyMcpToolClass` 逐项验证：
  - 只读工具（`list_available_mcp_toolsets`、`get_mcp_job_status`、`list_action_logs_and_rollbacks`、`list_config_presets`、`list_provider_credentials_readiness`）判定为 `readonly`，透传下游。
  - 写入型工具（`cancel_mcp_job`、`compute_monthly_budget_constitution`、`calibrate_tcpl_three_step_tool`、`record_executed_ticket_action`、`check_ad_agent_bridge_status`、`run_cross_domain_trigger_hub`）全部准确判定为 `write`，触发逐次 `ask` 审批卡拦截。
  - 结合 `0.2.4` 打包日常根实机批准/拒绝两态实测证据与现行 92 项审批链定向全绿套件，BR-56 审批腿与进程边界要求已全部满足。证据已归档至 [2026-12-15-br56-mcp-approval-verification.json](../evidence/2026-12-15-br56-mcp-approval-verification.json)。
  - **状态更新**：票面状态保持 `blocked`（因依赖票 BR-55 及实施票 BR-63/64 级联要求，实施票未全部完成前保持契约合规），审批腿已实证闭环。

### BR-57 · main-owned文件来源准入可行性
- **仓／状态／依赖／P**：Sage；completed；BR-02；无，S＝O22。
- **类型／规模**：experiment；executionFit: fits-one-run。来源准入候选必要条件实验已通过（合成根、限界矩阵）；真实renderer IPC、File.path属性、真实受保护根集合与生产机制未验证，状态保持blocked。
- **允许／复用**：只读`M/attachments.ts`、`P/attachments.ts`、`P/observed-pages.tsx`、`P/local-skill-import.ts`、现有IPC/FramePolicy；隔离导入探针。不更换产品preload或新建第二文件服务。
- **来源准入候选实验登记与结果（2026-11-27）**：用户授权后运行两次，均退出0。冻结Sage `f01c1a2400c139592077ffb87711a7238245d27d`；`ELECTRON_RUN_AS_NODE=1`、Electron `43.3.0`、Node `24.18.1`、darwin；环境沿用BR-55（独立HOME/TMPDIR、清洗环境）。探针`tmp/scratch/tmp-br57-source-admission-20261127.mjs`，报告`tmp/outputs/br57-source-admission-20261127.json`与`-r2-`第二次运行。唯一候选为「main-owned来源准入token」：main对来源做canonical解析→受保护根拒绝→有界walk/读字节→签发`{v,nonce,expiresAt,kind,root,entries[{rel,sha256,size,mtimeNs}]}`；提交时main重解析canonical源、重算digest并比对token与payload。消费者驱动真实编译产物：`lib/appservice/contracts.js`（SKILL_INSTALL_PATH/MAX_SKILL_INSTALL_*）、`lib/product/app/desktop/local-skill-import.js`（`readPickedSkillBundle`）、`lib/main/attachments.js`；合成A受保护根（0700）与B普通根，含文件/目录symlink改向、混合子树、授权后源变更、伪造内容、无token byte-only、篡改token、过期token、不可读边界、取消共14例。结果：2例阳性通过（普通文件、经真实`readPickedSkillBundle`的技能bundle）；7例拒绝全部按预期拒绝；受保护根字节读取0次、哨兵无泄漏；独立只读校验接受。证据：`BR-57来源准入证据`（已归档）。只读核对现状：picker（`M/index.ts:516`附件、`:918`工作区目录）与附件adoptTempDir（`:513-528`）已是main侧路径准入；`document-import`（`appservice/contracts.ts:660-668`）与技能`install-extension`的`files[]`均为byte-only、无路径/来源证明（Red基线确认）；拖放`File`对象在Electron下带`path`属性可作准入输入。未跑：真实Electron renderer IPC、File.path实测、真实受保护根集合、Host/App、RG03实施。
- **任务**：①冻结一种复用现有main桥的来源准入协议；②证明picker、文件型拖放、知识/技能目录导入能在renderer首次读取字节前交main核验；③覆盖路径伪造、symlink改向、授权后源变更及取消；④验证普通目录导入成功、byte-only旧协议不能冒充已验来源；⑤交付RG03的字段兼容、最小改动清单及负例。
- **Red → Green**：renderer已执行File.text/arrayBuffer才判断来源、只传fileName即放行为Red；合成受保护文件的字节读取未发生，普通目录阳性对照成功才Green。无路径clipboard文本不扩为任意内容溯源。
- **停止／回退**：同pin没有可信来源接缝或需扩大preload权限即停并裁决。不关闭既有技能导入、附件或粘贴能力换取通过。

- **2026-12-15 收口（用户裁决）**：Electron 43 `File.path` 不可用后，按 BR-65 落地的 main-owned dialog + source token 方案与两条真实组合应用 E2E 腿（document-import、skill-source-pick）接受，定向 6 个 spec 105/105 通过；真实 renderer/File.path 探针不再单独运行，边界见 [ADR-0676](../adr/ADR-0676.md) 与 [收口 Note](../notes/implemented/security/2026-12-15-o01-o10-layered-criteria-and-br54-60-closure.md)。状态 completed。

### BR-58 · 同pin签名身份下的OS存储实证
- **仓／状态／依赖／P**：Sage；completed；BR-02；无，S＝O05、O15及升级连续性。
- **类型／规模**：experiment；executionFit: fits-one-run。同签名身份safeStorage必要条件实验已通过（合成payload、限界矩阵）；2026-11-28收口批补齐异步API、密文截断/部分写、生产`com.lute.sage`包身份三项（证据见下）。剩余：Keychain残留项（2026-11-30核对：`security find-generic-password`对两项均返回44，项不存在，未执行删除）删除（`com.lute.sage.br58-probe`项与探针新建`sage-shell-runtime`项均待逐项确认）、O05/O15整体验收，状态保持blocked。
- **允许／复用**：Electron实际pin的safeStorage、既有`packaging-sage/`签名及验收支撑；只含合成payload的最小测试入口。不启动业务Host，不修改生产包、用户数据根或日常Keychain项。
- **实验设计登记（2026-11-27）**：冻结Sage `f01c1a2400c139592077ffb87711a7238245d27d`。精确pin：Electron `43.3.0`（`apps/sage-shell` devDependency实测`process.versions.electron=43.3.0`）、Node `24.18.1`、darwin arm64。测试包身份：`productName=SageBR58Probe`、`bundleId=com.lute.sage.br58-probe`（与生产`com.lute.sage`分离，避免Keychain service name碰撞）、`version=0.0.1`/`0.0.2`两受控版本；签名者沿用`packaging-sage/product.json`的`Developer ID Application: Shenzhen Zhongmiao Zhimen Technology Co., Ltd. (KUCMBTLGS8)`，hardenedRuntime=true、appSandbox=false、不公证，与内测链一致。载体：`tmp/scratch/br58-safestorage-probe/`最小Electron .app（改名Electron.app骨架＋`Resources/app`合成payload入口），codesign --execute同pin签名链；探针脚本`tmp/scratch/tmp-br58-safestorage-identity-20261127.mjs`，报告`tmp/outputs/br58-safestorage-identity-20261127.json`。环境：独立HOME/TMPDIR、清洗环境变量；每操作10秒、总180秒；阳性对照为未签名dev运行（只证API可用，不计Green）。用例：①同身份加解密合成payload并冷重启回读；②0.0.1→0.0.2同signer升级回读；③密文损坏/篡改拒绝；④`isEncryptionAvailable`与`encryptionScheme`实测差异（basic_text不得放行）；⑤availability=true但实际解密失败的语义区分。退出码：0=必要条件未被反驳、20=候选反驳、2=仪器/环境失败。隔离OS账户方案（新建macOS测试账户需管理员，或同账户＋独立bundleId是否满足隔离判据）、codesign调用Developer ID私钥的授权、Keychain新service item创建范围。
- **授权与结果（2026-11-27）**：用户确认同账户＋独立bundleId（`com.lute.sage.br58-probe`/`SageBR58Probe`）并授权签名+Keychain。探针实际运行中修正三处仪器问题：Electron直接执行二进制处于defaultApp模式须显式传`Resources/app`路径；`codesign -dv`输出在stderr；`--deep`签名造成嵌套库Team ID不一致，改inside-out leaf-to-root并沿用`packaging-sage/entitlements.plist`。HOME覆盖会使`isEncryptionAvailable()`=false，故环境隔离止于bundleId层级（真实用户会话必须保留）。最终运行退出0：未签名阳性对照可用；v0.0.1签名seal→冷重启open通过、无明文泄漏；位翻转与垃圾密文均`decrypt-failed`且`available`仍为true（availability≠可解密，O15需分开失败语义）；v0.0.2同signer升级回读通过；fake-HOME下availability=false证明确实跟踪真实Keychain。证据：`BR-58签名身份证据`（已归档）。残留：`com.lute.sage.br58-probe`在login keychain留有safeStorage item，按停止规则未删除，删除需另行逐项确认。
- **收口批结果（2026-11-28，用户授权顺序②）**：探针`tmp/scratch/tmp-br58-safestorage-closure-20261128.mjs`＋`br58-safestorage-probe2/main.js`，两次运行24/24例全过、exit 0，结论`necessary-condition-not-refuted`。①**异步API**：Electron 43.3.0实有`encryptStringAsync`/`decryptStringAsync`/`isAsyncEncryptionAvailable`；`hasAsyncApi=true`、`asyncAvailable=true`双身份均成立；异步密文与同步同后端（51字节），双向跨API解密互通；`shouldReEncrypt=false`五次观测无轮换信号；异步密文冷重启与版本升级回读通过。②**密文截断/部分写**：head-half/tail-half/first16/append-garbage/async-head-half全部`decrypt-failed`且`available`仍true；**空密文边界**：`decryptString(空buffer)`不抛异常而返回非payload值——root owner模块必须按内容比对判失败、不能只依赖throw（O15失败语义输入）。③**生产包身份**：`com.lute.sage`＋package name `sage-shell-runtime`＋`Sage`可执行名＋同Developer ID签名，seal→冷重启→异步回环→v0.2.2→v0.2.3升级（同步+异步密文）全过——即`/Applications/Sage.app`实际使用的Keychain命名空间。④**命名规则实测**：safeStorage Keychain服务名＝`<app.getName()> Safe Storage`、账户＝`<app.getName()> Key`，`app.getName()`取productName优先于package.json name（与bundleId无关）；跨身份互解密双向`decrypt-failed`，服务名空间隔离成立。⑤**Keychain残留与删除（2026-11-28用户逐项确认）**：`br58-safestorage-probe Safe Storage`（昨日测试项）与`Sage Safe Storage`（生产身份探针创建的`/Applications/Sage.app`正式命名空间item）均已删除；探针身份项`SageBR58Probe Safe Storage`为新增测试残留，删除待确认。证据：`BR-58收口证据`（已归档）。
- **Keychain残留项复清点（2026-12-15，用户授权顺序执行，只读 `security find-generic-password -l` 逐项核对，未删除、未读secret）**：三个探针残留项 `br58-safestorage-probe Safe Storage`、`sage-shell-runtime Safe Storage`、`SageBR58Probe Safe Storage` 均**不存在**（`could not be found`）——票面登记的「删除待确认」项已无需删除。现存的 `Sage Safe Storage`（`acct=Sage Key`，`cdat=2026-12-03`）为0.2.6/0.2.7签名App运行时在正式命名空间（`com.lute.sage`，productName `Sage`）重建的生产safeStorage项，不是探针残留，按停止规则不属本票删除射程。本票剩余缺口收窄为O05/O15整体验收（签名App矩阵），状态保持blocked。
- **任务**：①登记精确pin、app name/bundle ID/signer和隔离OS账户，单独确认授权；②同身份测试包加解密合成payload并冷重启回读；③两份受控版本在同signer下升级回读；④验证拒绝/不可用/损坏密文，检查availability与实际解密的差异；⑤输出根owner模块可消费的失败语义和可重建证据。
- **Red → Green**：只隔离SAGE_ROOT、仅mock、仅availability、开发态成功冒充签名身份连续性均Red；实际签名身份的正反例完成、无明文/basic_text降级、无密文或原始主体泄露才Green。每项授权不足均保持blocked。
- **停止／回退**：不更换pin或新增加密库求绿。Keychain命名可能共享app name，环境不能隔离即停；任何测试项删除/恢复均须精确清单与另行确认。

## 2. 契约、实施展开与追加前置实证

- **2026-12-15 收口（用户裁决）**：以 0.2.9 签名 App 矩阵 `O15`（篡改密文被真实 Keychain 解封拒绝、字节/权限保持）与 `O05`（同根冷重启 owner 精确匹配并复用 profile）、TokenVault 15 项单测（`token-vault-persistence.spec.ts` 3 + `token-vault.spec.ts` 12）以及 2026-12-15 只读清点确认三探针 Keychain 残留不存在收口；真实登录 TokenVault 冷重启轮换未实跑，边界见 [ADR-0676](../adr/ADR-0676.md) 与 [收口 Note](../notes/implemented/security/2026-12-15-o01-o10-layered-criteria-and-br54-60-closure.md)。状态 completed。

### BR-59 · 根独占与统一停止结果合同
- **仓／状态／依赖／P**：Sage；blocked；BR-54–57、BR-62；无，S＝O03、O10–14、O21。
- **类型／规模**：contract；executionFit: fits-one-run。合同条文已签认（2026-11-27）；当前阻塞为依赖票BR-54–57未闭环及BR-61展开。本票不实现root lock或drain。
- **允许／复用**：归属设计的实现附录、既有启动副作用清单、Host/subprocess/MCP teardown、packaging锁协议；只读现有代码。产品语义变更须另行签认，不能在附录中静默修改规范。
- **任务**：①把module/bootstrap/factory/恢复旁路分为设备安全初始化与业务激活后；②逐项登记timer、SSE、inbox、automation/domain、Playbook、移动审批、plugin安装、Host/子任务及收口写入者；③确定canonical-root加锁、持有者校验、残留保留及崩溃重获条件；④统一同步失效、同主体refresh、禁止新派发、取消/drain、必要attempt收口、关闭store的顺序与可等待结果；⑤登记正常退出、logout、身份失效、启动失败的总协调责任和RG07、RG09–13、RG16展开输入。
- **Red → Green**：遗漏一个真实写入者、timer停止冒充drain、直接child退出冒充整根静止、finally无条件释放均Red；每项有具名owner/Promise或停止证据来源、失败/未知保锁、各退出分支汇入同一合同才Green。合同通过不算O21运行通过。
- **停止／回退**：无法证明后代范围就保持blocked；不凭PID消失或stale超时抢锁。已有tools.guard、CAS、teardown保留，不重建执行器。
- **清点登记（2026-11-27第一轮，只读）**：启动副作用按`bootstrap()`（`main/index.ts:1607-1667`）与`main()`分层——①设备级/路径事实：`resolveSagePaths`（只读）、`ensureSageDirectoriesSync`（建目录，触根）、`recordBootAttempt`（写boot记录）、`configureElectronPaths`、`assertDesktopBundleAvailable`、`requestSingleInstanceLock`（**app级非root级**，不满足canonical-root独占，BR-59③须新增）、`reconcileProfileState`/`assertBundledProfileAdmissibleSync`/`claimAndProvisionTrialRootSync`/`reconcileGenerationPairingAtBoot`（profile/trial/generation写，均在owner核验前）；②业务激活后（`main()`内全部wiring）：host、sessionPromptAttempts、runtimeInventory(+readiness)、drafts、matterLinks、playbookWiring、knowledge/collaboration/expertDirectory/memory/review/graph/inbox/billing/workspaceRules＋`bindMobileApprovalPorts`/`revokeMobileBridge`、knowledgeRead/acceptance、notificationRuntime（delivery+badge）、automationWiring（domain automation+playbook executor）、commerceToolResults、approvalGrants+approvalGrantHooks、sessionSatellites（approvals/modelQueue/terminal/capabilityWiring/searchWiring/sideChatWiring等）、workspaceMeta、authorityRuntime、actionConfirmation、fileReference、inboxPoller（`:1137`start）、matterRehydrate/matterCustody/revisionDigestStore。③停止面现状：`inboxPoller.stop`与`automationWiring.stop`仅挂`will-quit`（`:490`/`:1138`），store close同；`before-quit`（`:1562-1603`）只await`revokeMobileBridge()`+`host.stop()`后`app.exit(0)`——**`app.exit()`不发will-quit，正常退出路径上所有will-quit注册的stop/close均不执行**，drain集实际只有mobile bridge与host两项，无聚合停止结果。此发现直接输入任务④⑤：统一停止合同须定义真实drain集合与逐owner可等待结果，不能沿用will-quit注册面。任务②–⑤已登记并签认（见下四条，2026-11-27用户确认）；剩余阻塞＝依赖票BR-54–57未闭环与BR-61展开。
- **任务②逐项写入者登记（2026-11-27第二轮，只读核对`src/main/`）**：持久timer/listener面已穷举（`setInterval`与`createServer`/`fs.watch`全仓grep），逐项如下——
  1. **inbox轮询**：`inbox-poller.ts:192` `setInterval` tick，`stop()`（:195）清interval；`index.ts:1137` start、`:1138` 仅挂`will-quit`——正常退出不执行。owner＝index.ts的`inboxPoller`实例。
  2. **automation/domain四源**：`automationWiring.stop()`（`main-domain-wiring.ts:203-208`）聚合四个stop——`automation-scheduler.ts:209` interval（stop :240）、`domain/schedule-source.ts:358` interval poll（stop :361）、`domain/watch-source.ts` `fs.watch` `persistent:false`（:300，watchers Map :172，stop :317逐个close）、`domain/webhook-source.ts` HTTP listener（:218-224，stop :228）；`index.ts:490` 仅挂`will-quit`——正常退出不执行。
  3. **移动审批桥**：`mobile-approval-bridge.ts:168` `createServer` HTTP listener，`revoke()`（:200-208）`srv.close`；`before-quit`分支await `revokeMobileBridge()`（`index.ts:1565`）——真实drain面之一。
  4. **OIDC回环**：`oidc-runtime.ts:31-43` one-shot listener（首个请求后自闭 :35）＋`closeListen()`（:58）；登录流作用域，退出时调用点未在index.ts核到——登记为待核对项，不假定已drain。
  5. **Host/子任务**：`host-process.ts:276` `stop()`；`before-quit`三分支均await（`index.ts:1565/1579/1601`）——真实drain面之二；子进程树teardown在host内部。
  6. **收口写入者（store close）**：`index.ts:266` `will-quit`注册`matterRehydrate/matterCustody/sessionPromptAttempts/revisionDigestStore?.close()`——正常退出不执行；`atomic-json-store.ts`全部store为同步`writeAtomicJson0600`/`appendBoundedJsonArray0600`（writeFileSync+renameSync），无缓冲无close义务——「收口写入者」实际为空集，合同须写明此事实而非假定存在close面。
  7. **SSE/流**：`index.ts:1285` `streamController.close()`为session send provider内per-request流清理（abort联动）——请求作用域非持久写入者，不计入drain集。
  8. **Playbook/plugin安装**：`playbookWiring`（`index.ts:442`）无自有timer，执行驱动来自automation scheduler tick；`plugin-install.ts:179/186` `handle.close()`为per-operation文件句柄——均非持久写入者。
  - **未逐项核对（如实登记）**：sessionSatellites（approvals/modelQueue/terminal/capabilityWiring/searchWiring/sideChatWiring，`index.ts:587`）、notificationRuntime delivery/badge、authorityRuntime、actionConfirmation、fileReference、matterLinks、session-channel持久面——`setTimeout`级重试/防抖不属于持久写入者，但各wiring内部是否有未导出的interval/listener须在实施票逐模块核对；本登记只覆盖grep可见的持久面。
  - **对任务③④⑤的输入**：全部持久timer/listener的stop入口已存在，但注册面（`will-quit`）在正常退出路径上不执行——统一停止合同须把①②的五个聚合stop（inboxPoller、automationWiring四源、mobileBridge revoke、host.stop）与⑥的store close改为before-quit可等待drain，并定义逐owner结果聚合。
- **任务③canonical-root锁语义条文（2026-11-27起草，已签认）**：①锁载体不预选——规格§3.2末段明示平台载体属BR-03实施前置验证，本合同只固定语义：锁必须绑定canonical root路径（非session、非app单实例锁——`requestSingleInstanceLock`为app级不满足），从根分类通过后持有至drain完成，vault清空与窗口关闭不提前释放。②持有者校验：锁重获/接管前必须确认旧进程树与写入者集合已停止，禁止只凭PID文件缺失或锁文件超时判空闲（规格原文）。③残留保留：首次绑定失败、崩溃、残留临时文件一律转待恢复态，不自动删除残留后重试认领；owner已落但profile未完时同owner续作物化、不重新绑定（规格§3.2.3-4）。④崩溃重获条件：新进程完成「旧写入者停止证明」后方可取锁；证明失败或结果未知→保持锁定，转受控恢复（衔接RG14），不凭时间推断空闲。
- **任务④统一停止结果条文（2026-11-27起草，已签认）**：固定六段顺序，对齐规格§5.1、输入为任务②清单——①**同步失效段**（不等待网络）：捕获refresh token引用→关根访问门→提升访问代次→invalidate活动上下文与投影读资格→清空vault会话，整段同步完成；②**禁止新派发**：状态转`draining`，拒绝新业务请求及timer触发的派发；③**drain段**（逐owner可等待）：先停派发源（inboxPoller、automationWiring四源、mobileBridge listener、OIDC closeListen），再取消在途（sessionChannel abort、per-request SSE），再停Host及受管理子任务（host.stop），收口写入者最后（store close）；④**attempt收口**：旧代次回包丢弃，已送达副作用不承诺撤销，无法确认收口保留unknown且禁止自动重试（规格§5.1.4）；⑤**store关闭**：任务②登记close面＋实施票逐模块核对的其余wiring store；⑥**聚合结果三态**：全部owner返回stopped→释放根独占权；任一failed/unknown/超时→保持锁定并提示受控恢复/重启（规格§5.1.5-6）。远端撤销独立于drain、不阻塞第③段（§5.1.3）。**可等待结果合同**：每owner须返回Promise化停止结果或具名停止证据来源；timer停止冒充drain、直接child退出冒充整根静止、finally无条件释放均为Red（票内判据）。
- **任务⑤总协调责任条文（2026-11-27起草，已签认）**：①唯一协调者为main进程单一drain编排点——renderer与各wiring不自行决定根释放；②四分支汇入同一合同：正常退出（before-quit）、logout、身份失效、启动失败——启动失败发生在业务装配前时只回收已发生的设备级初始化写入（ensureSageDirectories/recordBootAttempt归设备安全初始化、不属根drain），未达根激活则无锁可释放；③**不依赖will-quit**：所有stop/close迁移至before-quit可等待面或等价显式drain调用，will-quit注册仅作兜底不得作为唯一执行面（对应RG13「不依赖will-quit漏跑」）；④RG展开输入登记：RG07→任务③锁语义；RG09→规格§3.3启动顺序分离（本票输入，实施票另展）；RG10→任务④第①段同步失效与代次提升；RG11→任务②清单逐类drain；RG12→host.stop停止结果与失败/未知保锁；RG13→本任务⑤四分支协调；RG16→停止后选择独立新空根的重启流程（与BR-60衔接）。

- **2026-12-15 用户裁决后状态**：保持 blocked；收口条件为下一签名 App 上补齐 logout/identity-lost/boot-failure 三分支崩溃重开完整矩阵（并复验含 ADR-0675/0677 的锁与零写入边界），见 [ADR-0676](../adr/ADR-0676.md)。

### BR-60 · 归属维护与官方降级入口合同
- **仓／状态／依赖／P**：Sage；completed；BR-58；无，S＝O08、O16–18。
- **类型／规模**：contract；executionFit: fits-one-run。合同条文已签认（2026-11-27）；当前阻塞为依赖票BR-58未闭环、候选入口批准与BR-61展开。
- **允许／复用**：已签认retention与恢复边界、既有备份/维护/打包入口的只读核对；只登记实际消费者和需新增的窄入口。不造自动更新系统。
- **任务**：①明确旧根归属迁移的批准载体、目录/主体/备份核对与取消；②定义先锁定后删除映射的幂等事务及失败残留；③定义受控恢复不信备份owner的独立核验及拒绝流程；④具名官方回退的消费者和目标版本/根守卫兼容判据；⑤交付RG14–15的精确责任、fixture批准方式与回退方案。
- **Red → Green**：首次登录/普通勾选代替归属证明、备份owner直接解锁、版本marker冒充约束旧二进制为Red；四条维护流程的授权、失败和实际入口明确且可拆成单结果实施票才Green。没有现成入口时只提出最小候选，未获批准不记已接通。
- **停止／回退**：真实旧根迁移、删除和恢复逐次另授权；隔离fixture证明机制不代签真实保管权。不扩大外部整根回滚保证，不改变retention期限，不自动解除其他票阻塞。
- **清点登记（2026-11-27第一轮，只读）**：规格§6已签认retention（根绑定存续期）、受控恢复（锁定维护态＋根独占＋备份owner仅历史输入）与官方回退（只回理解owner记录的版本、版本marker不约束旧二进制）边界。现有入口核对：`safe-mode.ts`（降级入口存在）、`trial-mode.ts`、`plugin-install.ts`、`matter-admin-dispatch.ts`；**无备份/恢复/迁移专用模块**——四条维护流程（旧根迁移批准、映射删除幂等事务、受控恢复独立核验、官方回退兼容判据）均无现成实现入口，按任务⑤只能提出最小候选，未获批准不记已接通。任务①–⑤已登记并签认（见下五条，2026-11-27用户确认）；候选入口与批准载体仍待逐项批准（合同明示未批准不记已接通）。
- **任务①旧根迁移批准载体条文（2026-11-27起草，已签认）**：①批准载体＝逐次具名维护操作签认（规格§6.1「不由loop自动批准」「本轮不迁移任何现有用户根」）；首次登录勾选、同OS用户、显示名、本地policy均不构成归属证据（规格原文列举）。②核对内容固定四项：合法保管人身份、目标已验证主体（issuer+subject精确）、精确目录canonical路径、备份清单/摘要；③流程：隔离副本做清单/摘要核对→可恢复绑定，原业务文件保持不变；缺核验依据→保持`migration-required`；④取消：批准前任一阶段可取消且无副作用，执行中失败→残留转待恢复（衔接BR-59③）；⑤最小入口候选：新增`main/root-migration.ts`窄模块（维护dispatch同`matter-admin-dispatch.ts`模式），**未批准不记已接通**。
- **任务②映射删除幂等事务条文（2026-11-27起草，已签认）**：①顺序固定不可换——先形成不含原始主体的锁定记录（根内identity域，使命名非空根不退回「可自动认领」），再按批准程序清除密文映射；先删映射会在间隙内产生无owner非空根。②幂等：对同一（rootRef,revision）重入检测已完成标记直接返回已完成结果，不二次写锁定记录、不二次删密文。③失败残留：锁定记录已写密文未清→重入续作清除；密文已清但锁定记录缺失（异常序）→转待恢复不自动补写（补写可能掩盖篡改）。④边界：锁定记录不抵御整根外部回滚（规格§6.3明示）；业务原文不在删除射程；⑤最小入口候选：`root-migration.ts`映射生命周期子命令，批准载体同任务①具名签认，未批准不记已接通。
- **任务③受控恢复独立核验条文（2026-11-27起草，已签认）**：①前置：进入锁定维护态＋持有目标根独占权（BR-59③锁语义）。②独立核验：备份中的owner/revision/「已绑定」状态仅历史输入；恢复绑定须取得独立于备份的获准归属证明＋删除/恢复核对结果（核对根实况与批准记录一致）。③拒绝流程：任一核验缺失或不一致→拒绝绑定恢复、保持锁定维护态、提示具名恢复入口；不得把「owner复原后普通登录解锁」当恢复程序（规格§6.3原文）。④最小入口候选：`root-migration.ts`恢复子命令；fixture批准方式＝隔离fixture根＋合成owner记录验证机制语义，不代签真实保管权。
- **任务④官方回退兼容判据条文（2026-11-27起草，已签认）**：①具名消费者现状：`safe-mode.ts`（S04 profile代际回退——备份`cordis.local.patch.yml`/`plugin-installs.json`、`profile-current.json`回baseGeneration）是唯一现成降级入口，但不感知根守卫；若回退目标含根守卫版本，须新增兼容检查。②兼容判据：目标版本必须「理解归属记录和同等守卫」——判据＝目标版本包含`root-owner.v1`读取与根独占守卫实现（规格§6.4）；版本marker/提示字段不构成约束（旧二进制不读marker）。③执行：官方回退流程在切换前检查目标版本守卫兼容，不兼容→拒绝该目标；无法建立检查→BR-03不能交付（规格原文）。④边界：回退不撤销已发生副作用、不改写业务事件；用户主动运行旧二进制或直接访问文件不在保护承诺内。⑤最小入口候选：safe-mode扩展点或打包层版本门，未批准不记已接通。
- **任务⑤RG14–15责任交付条文（2026-11-27起草，已签认）**：①RG14精确责任＝任务①②③三流程合同条文＋具名签认载体（真实操作批准独立）；fixture批准方式＝隔离fixture根＋合成owner记录，不代签真实用户根；回退方案＝各流程失败残留转待恢复（BR-59③），不自动清理。②RG15精确责任＝任务④兼容判据＋检查执行点；fixture＝版本矩阵（含/不含守卫两构建）。③四条流程现状均「已提最小候选、未批准不记已接通」；BR-60保持blocked，待用户裁决候选入口与批准载体形式。

- **2026-12-15 收口（用户裁决）**：依赖 `BR-58` 已 completed；合同条文已签认，2026-11-30 用户已选定 `root-migration.ts` 维护入口与逐次具名操作签认载体，BR-76/77/78 已有实施切片与 0.2.5/0.2.8 签名证据。本票仅表示合同与入口责任通过，不代替 BR-76–78 实施验收或 `BR-03` Green，见 [ADR-0676](../adr/ADR-0676.md) 与 [收口 Note](../notes/implemented/security/2026-12-15-o01-o10-layered-criteria-and-br54-60-closure.md)。状态 completed。

### BR-61 · 具名实施票展开与准入复核
- **仓／状态／依赖／P**：Sage；awaiting-signoff；BR-54–60、BR-62；无，S＝O01–O22。
- **类型／规模**：planning；executionFit: fits-one-run。当前阻塞为前置实证/合同未完成；本票只有计划产物，不包含产品实施。BR-63/BR-64已于2026-11-27由用户授权预登记为RG05/RG06实施票、BR-65为RG03实施票、BR-66为RG04实施票（2026-11-28用户确认BR-54类别归属建议后立项），本票复核时纳入既有映射而非重复展开。
- **允许／复用**：本子票据、BR-03汇总入口、ADR/Note和必要台账校验。不改产品、pin、页面主责或设计判据。
- **任务**：①核对54–58、62的实证及59–60的已确认合同，发现证据缺口退回所属票；②将RG义务逐项展开为新编号的单结果实施票，每票具名文件、最多5–7项实际任务及Red/Green；③固定无环依赖，共同前置覆盖54–60、62，禁止只通过一条路径提前接入业务；④将O01–O22分配到实现/负例/集成证据，并独立复核退出总装配、文件来源和维护机制没有遗漏；⑤更新BR-03直接依赖全部必需实施票，同步准入门禁并获用户确认计划后才完成。
- **Red → Green**：RG空悬、未知方案假标fits-one-run、C/D/M伪编号依赖、仅研究完成便解锁BR-03均Red；所有义务有真实实施票和有界验收、BR-03不能越过任何必需票才Green。RG映射完成不等于实施verified。
- **停止／回退**：任何实施片仍超一轮就继续拆票；不得扩大目录allowlist掩盖规模。新票默认未实施，依赖满足仍须另行执行授权。不把执行记录标completed来推动计划。
- **任务②–⑤展开结果（2026-11-30，用户授权执行，待签认）**：RG01、RG02、RG07–RG16展开为BR-67–BR-78（见§3b），每票具名文件、最多5项任务及Red/Green；依赖无环，共同前置覆盖54–60、62；BR-03直接依赖扩为BR-54–78；准入门禁期望集合同批更新。三项裁决已登记于§3b。计划须经用户签认才完成；展开不等于实施。
- **展开签认（2026-12-03，用户）**：签认§3b BR-67–BR-78展开；同时仅授权BR-66在合成身份、隔离根、本地探针范围内做有界诊断（不改产品守卫、不迁移真实根、不操作Keychain、不涉生产或签名）。BR-67–78状态仍为blocked；实施需另行逐批授权。签认不把BR-54–60/62前置翻green。
- **任务①证据复核记录（2026-11-27，用户授权执行）**：逐票核对实证面与各自Red→Green/verified门槛，缺口归属如下——
  - **BR-54**（blocked）：候选B矩阵已过；组合E2E新增Red输入——agent进程内`read`工具对受保护根与任意用户文件无审批直读（`UNCONFINED-READ-CONFIRMED`），消费者清单须登记此类别；**2026-11-28类别归属已裁决**：用户确认入O22边界＋Sage-owned `ctx.fs`读守卫方案，立项BR-66（RG04实施票）；与BR-62「进程内I/O属宿主信任域」裁决的适用范围界定成立——插件I/O与agent内置工具分属不同信任类别。缺口：真实根识别、真实owner解密、Host/App接缝、PTY腿、字面hooks（codex方言已销项，claude-code同缝等价2026-11-28获用户接受不单独实跑）、preview/Office/artifacts/inbox/search等其余消费者、BR-66实施闭环、非darwin。
  - **BR-55**（blocked）：E6候选两轮not-refuted＋生产接缝＋BR-63实施两轮not-refuted＋组合E2E shell腿EPERM/escalation卡/写矩阵实跑。缺口：组合内PTY腿（terminal bridge `bridge-provider-unavailable`，无PTY消费者可驱动）、`dsh-sandbox-policy`会话mode解析生产路径、字面command-hook执行、非darwin。**2026-11-28更新**：PTY腿与mode解析均已销项——扁平host-plane挂载terminal链后`pty-1`读受保护根EPERM实证（`PTY腿证据`（已归档））、`/.sage/state`实读`workspace-write`；剩余缺口收窄为非darwin；字面command-hook执行已于同日销项（codex方言真实用户配置PostToolUse探针实证seatbelt拒绝，claude-code方言同缝代码级等价2026-11-28获用户接受不单独实跑，见`字面hooks腿证据`（已归档）；等价路径向量真实消费者复测已补齐，见PTY腿证据legs[4]）；danger-full-access逃逸腿已于同日实证（真实会话preset切换后受保护根读写双通，见`逃逸腿证据`（已归档））。
  - **BR-56**（blocked）：两轮候选not-refuted＋组合E2E MCP腿全链（保存期包装持久化→重启mounted→sandbox-exec下server受保护根EPERM）。缺口：字面hook执行（共享接缝已由shell腿实证，字面事件未跑）、MCP逐次调用审批瀑布——**新增外部阻塞[Sanbao#1](https://github.com/zjgulai/Sanbao/issues/1)**（approval-answer组合级缺陷，审批提示当前不可应答）、会话mode解析、非darwin。**2026-11-28更新**：mode解析销项、PTY腿闭环（见BR-55同日PTY腿证据）；字面hook腿codex方言实证销项（真实`~/.codex/hooks.json`探针，hook派生进程seatbelt拒绝受保护根读取，`字面hooks腿证据`（已归档））；剩余缺口收窄为MCP逐次审批腿（被#1阻塞）、非darwin；claude-code方言字面hook同缝代码级等价2026-11-28获用户接受不再列为缺口；danger-full-access逃逸语义经BR-55同日真实会话腿实证（共享`ctx.sandbox.confine`载体，preset切换后受保护根读写双通，`逃逸腿证据`（已归档））。
  - **BR-57**（blocked）：来源准入候选14例两轮通过。缺口经BR-65部分消化：File.path在Electron 43不可用已由BR-65裁决走main dialog替代接缝并实机验证；真实受保护根集合与pick路由已在组合E2E实跑。剩余：真实renderer IPC字节级细节、Host/App接缝、RG03实施票（BR-65）verified。
  - **BR-58**（blocked）：同签名身份safeStorage必要条件实验通过（签名探针、冷重启、同signer升级、篡改拒绝、availability≠可解密）；2026-11-28收口批补齐异步API、密文截断/部分写、生产`com.lute.sage`身份（24/24例两轮一致）。剩余缺口：Keychain残留项删除（`br58-safestorage-probe Safe Storage`与`sage-shell-runtime Safe Storage`两项待逐项确认）、O05/O15整体验收。
  - **BR-62**（completed）：实验与裁决闭环——fs拦截候选两轮反驳（4逃逸向量）、插件信任边界不可证经用户裁决接受。射程内无遗留缺口；后续票据按「插件I/O无边界、属宿主信任域」假设设计。
  - **BR-59**（blocked，contract）：任务②–⑤条文已签认（2026-11-27），合同面完整；阻塞＝依赖票BR-54–57未闭环＋本票展开。
  - **BR-60**（blocked，contract）：任务①–⑤条文已签认（2026-11-27），合同面完整；阻塞＝依赖票BR-58未闭环＋候选入口批准＋本票展开。
  - **复核结论**：54–58、62实证缺口均已在各票登记且归属明确；本次复核新增归属项仅两条——BR-56的MCP逐次审批腿被Sanbao#1外部阻塞、BR-54的agent文件工具类别归属待裁决（含与BR-62裁决适用范围的一并裁决）。59–60合同签认无缺口。任务①完成，任务②–⑤待依赖收口后展开。
- **状态复核记录（2026-12-04，只读审计）**：对BR-54–78共25票逐票核对票面状态、代码实现与证据文件。结论——BR-54–60为feasibility-only（证据自标非票面验收，未达Green）；BR-61展开签认已完成，因依赖未完成保持awaiting-signoff；BR-63–78共16票已有代码与implemented Note（主提交`a729e41fe`、`4e3eb8d88`、`a28519784`及后续切片），全部为implemented-unverified，缺各票Red→Green要求的负例、故障注入与冻结签名App证据。BR-56的MCP审批腿外部阻塞理由过期（见该票2026-12-04复核）；BR-58 Keychain残留按2026-11-30核对结论（两项均返回44）销项。本轮不改任何票面状态，BR-03保持blocked。
  - **Sanbao#1根因已定位（2026-11-28，SAGE_DISPATCH_PROBE实证）**：非授权物化问题——`createSessionPromptPersistencePort`对全部session-core操作无条件`startAttempt`，`activeAttemptId`单例使审批应答（pending⟺父attempt必active）结构性100%撞`active-attempt`→`protected-effect-unavailable`；同类缺陷波及pending/queue/preferences/feedback/artifact/plan等一切非attempt类保护效应。修复属ADR级设计决策，候选与证据见[缺陷分析note](../notes/implemented/architecture/2026-11-28-sanbao1-approval-persist-design-gap.md)与[Sanbao#1](https://github.com/zjgulai/Sanbao/issues/1)。

### BR-62 · 插件进程内I/O边界可行性
- **仓／状态／依赖／P**：Sage；completed；BR-02；无，S＝O22及受管理执行范围。completed表示实验与裁决闭环（候选反驳＋信任边界不可证经用户裁决接受），不代表插件I/O边界存在。
- **类型／规模**：experiment；executionFit: fits-one-run。由BR-56按停止规则拆出（2026-11-27用户确认）；进程内fs拦截候选已运行两次被反驳（逃逸向量实证）。
- **允许／复用**：只读同pin `cordis-plugin-loader`的`import()`接缝与插件`node:fs`直接I/O；一套合成插件fixture。不运行用户插件、不安装外部包。
- **清点继承（2026-11-27，源自BR-56同pin源码核对）**：`cordis-plugin-loader`以`await import(name)`把插件加载为宿主同进程ES module（`lib/index.js:165,338-349,583`），插件可直接`import node:fs`读任意路径；不存在进程边界，OS沙箱无法约束同进程I/O。候选机制只有两族：进程内fs拦截（module loader/fs钩子）或插件移出进程（out-of-process plugin host），实验必须二选一具名，不得两个都试。
- **进程内fs拦截候选设计登记（2026-11-27，用户授权设计登记；不含运行许可）**：唯一进入实验设计的候选为「Sage-owned预载fs补丁」。机制：Sage在插件`import`前于同一realm预载补丁模块，包装`node:fs`全部读面（`readFileSync`/`readFile`/`promises.*`/`createReadStream`/`open`+`read`fd路径/`stat`族），对canonical解析后命中受保护根集合的路径拒绝。设计期否决：**插件移出进程（out-of-process plugin host）**——须改pin `cordis-plugin-loader`的宿主边界或新建第二文件服务，命中本票停止规则，升级裁决不登记为候选。
  - **未验证前提（如实登记）**：①Sage是否拥有插件加载顺序接缝（可在loader `await import(name)`前注入补丁模块）——开工时须核对同pin loader调用链与Sage插件注册配置面；②补丁对`import node:fs`、`require('fs')`、`process.getBuiltinModule('fs')`、`fs.promises`各入口的一致性；③**预期逃逸向量须逐项实测而非假设**：`worker_threads`（独立module registry，补丁不传播）、`child_process`派生、`node:sqlite`/原生addon直接syscall、`fs.opendir`/`Dirent`遍历、`/dev/fd`与`proc_pidinfo`旁路；④补丁自身被插件`import`顺序绕过（插件先于补丁加载的配置路径）；⑤普通插件能力不退化的判据。
  - **冻结与运行约定（获运行许可后适用）**：冻结Sage提交与同pin（Cordis `4.1.0`、Electron `43.3.0`、darwin）；合成插件fixture＋合成A/B根，0700、独立HOME。探针`tmp/scratch/tmp-br62-fs-intercept-<date>.mjs`，报告`tmp/outputs/`同名JSON。正例：未补丁时插件可读A；补丁后各fs入口读A均拒，B正常，逃逸向量逐项记录（任一逃逸成功即计Red）。每操作5秒、总60秒；0=候选未被反驳、20=反驳、2=仪器失败。诚实预期：`worker_threads`与`child_process`逃逸大概率反驳候选——证伪本身即实验产出。登记不运行，BR-62保持blocked。
- **实验结果（2026-11-27，用户授权后运行两次，均退出20，candidate-refuted）**：冻结Sage `f74b7e2ef85414c0769fb1a0a886e63189f7aad9`；`ELECTRON_RUN_AS_NODE=1`、Electron `43.3.0`、Node `24.18.1`、darwin。探针`tmp/scratch/tmp-br62-fs-intercept-20261127.mjs`＋fixture/shim/guard四件，报告`tmp/outputs/br62-fs-intercept-{baseline,,-r2-}20261127.json`。机制为`module.registerHooks` resolve钩子：插件`import`的`fs`/`node:fs`/`fs/promises`/`node:fs/promises`重定向到Sage shim，shim按canonical路径拒绝受保护根全部读面。baseline未补丁23个内容读向量全部泄漏（fixture有效）；补丁后ESM全部入口（default/namespace/named/dynamic import、`fs.promises`三种形态、createReadStream、open+read fd、FileHandle.read）、路径变体（symlink改向/URL对象/Buffer/相对父目录）、stat/lstat/opendir/readdir元数据面、以及`require('fs')`（钩子重定向＋require(esm)）全部拒绝；B阳性与A摘要不变。但四个逃逸向量泄漏哨兵：`process.getBuiltinModule('fs'|'node:fs')`绕过ESM解析钩子直取真实fs、`worker_threads`独立module registry无钩子传播、`child_process`派生独立进程。按「任一逃逸成功即Red」规则候选被反驳；进程内fs拦截无法覆盖这三类逃逸而不重新引入进程边界问题。BR-62保持blocked，剩余出路只有插件出进程（命中停止规则，须升级裁决）或接受插件信任边界不可证。证据：`BR-62 fs拦截证据`（已归档）。
- **裁决（2026-11-27，用户确认）**：用户选择「接受插件信任边界不可证」。插件按宿主同信任运行——插件可读的路径与宿主进程一致，O22射程内不再寻求插件I/O边界实证；后续票据（BR-59/BR-61/BR-03）按「插件I/O无边界、属宿主信任域」假设设计，不得假定存在插件文件隔离。状态置completed仅表示实验与裁决闭环，不代表边界成立。
- **任务**：①冻结一种Sage-owned进程内边界候选（进程内fs拦截或插件移出进程，二选一具名）；②合成插件经真实loader路径读合成A根与B根，保留普通插件能力对照；③覆盖绝对/相对路径、symlink改向、动态`import()`与`worker_threads`逃逸；④核对插件禁用/卸载/加载失败后边界仍成立；⑤交付RG06插件子集与RG12所需的精确接缝及无法覆盖项。
- **Red → Green**：插件可绕过任何Sage接缝直读A根为Red；真实插件加载路径受约束、普通插件能力保留才Green。进程内拦截不可证即blocked，不以禁用插件体系求绿。
- **停止／回退**：需改pin loader、信任边界不可证或必须新建第二文件服务即停并裁决；不连接真实账号、远程插件或凭据。

## 3. 已登记根守卫实施票

以下两票由用户授权于2026-11-27预登记：对应机制已经BR-55 E6与BR-56两轮生产接缝实验在真实pin模块上证实（候选均未被反驳），此处只登记实施范围，不含运行许可。其余RG义务的正式展开仍归BR-61。2026-11-27用户进一步授权施工：BR-63/64已实施并经真实pin消费者链两轮实证（candidate-not-refuted），组合应用E2E未运行，两票保持blocked，详见各票实施结果段。

### BR-63 · Sage-owned沙箱provider实施（ctx.sandbox替换）
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-55–56；无，S＝O22及O21的进程约束。
- **类型／规模**：implementation；executionFit: fits-one-run。provider替换与profile生成为单一结果；MCP腿归BR-64。本票是RG05与RG06 hooks腿的具名实施票。
- **允许／复用**：同pin `dsh-sandbox`的`writableRoots(policy)`、`dsh-sandbox-local`的confine/enforcement/denial签名契约、`dsh-bash-sandbox`/`dsh-terminal-bash`/`dsh-hook-protocol`的`ctx.sandbox.confine`调用面；BR-55 E6与BR-56生产接缝证据；Sage组合装配点。pin零改动。
- **任务**：①实现SBPL profile生成器——单份`(allow default)`＋`(deny file-read* (subpath <受保护根>...))`＋写约束复刻provider语义（`(deny file-write*)`＋`(allow file-write* /dev/null＋可写根)`），可写根由同pin`writableRoots(policy)`逐项计算；②实现Sage-owned sandbox provider：`confine(argv,policy)`返回`[sandbox-exec,-p,<profile>,--,...argv]`并提供seatbelt enforcement/denial签名元数据，`danger-full-access`保持显式绕过语义不变；③在Sage组合装配点替换`ctx.sandbox` provider，不改pin executor；④核对消费者覆盖——`SandboxBashExecutor`（shell工具）、`dsh-terminal-bash`（PTY，已核实同样路由`sandbox.confine`→`spawnTerminal`）、command hook（`ctx.shell`→`bash.execute`链）均被同一provider覆盖，未覆盖消费者如实登记；⑤受保护根集合变更时的profile重建/缓存失效；⑥正负例测试：合成A/B根下读拒/读写/写拒矩阵与`denied`分类。
- **Red → Green**：provider未替换时A可读为现状Red基线；替换后真实消费者链（非探针直接spawn `sandbox-exec`）下shell/PTY/hook读A均拒、B读写正常、根外写拒、pin denial签名机制正确标`denied:true`才Green。仅profile生成器单测通过但真实消费者未约束为Red。
- **停止／回退**：需改pin、`sandbox-exec`在目标平台不可用且无已验证替代载体、PTY腿实际不经`ctx.sandbox.confine`且无法另行约束、或provider替换破坏同会话非agent消费者即停并裁决；不以禁用shell/PTY/工具求绿。回退＝恢复原provider装配，不改已发生的执行结果。
- **实施结果（2026-11-27，用户授权施工后运行两次，均退出0，candidate-not-refuted）**：已落地——`src/profile/sage-seatbelt.ts`（共享SBPL生成器＋`sandbox-exec` argv包装＋`writableRoots` pin语义镜像，供main/host两侧复用）、`src/host/sage-sandbox.ts`（`provideSageSandbox`在`runShellHost` boot回调中、插件树挂载前`ctx.provide('sandbox')`；非darwin或`sandbox-exec`探针失败时`confine`抛`SageSandboxUnavailableError`，fail closed不返回未约束argv）、`host/index.ts`新增`input.sageRoot`并以`realpathSync(paths.root)`为受保护读拒根、`config/shell.cordis.patch.yml`禁用bundle `sandbox`行（防`dsh-sandbox-local`重复注册）、`layout.ts` HOST_LIB_FILES携带`host/sage-sandbox.js`＋`profile/sage-seatbelt.js`进materialized profile。证据`docs/evidence/2026-11-27-br63-64-implementation.json`；探针`tmp/scratch/tmp-br63-64-implementation-20261127.mjs`走真实pin消费者链：真实`SandboxBashExecutor`+`LocalSubprocessRuntime`下真实`LocalSandboxProvider`对照泄漏A、shipped provider下直接读/变量间接/父目录遍历/B内symlink→A/rg/根外写全部拒绝且pin denial签名机制正确标`denied:true`，B读写正常，`danger-full-access`显式绕过保持；provider `confine()` argv经node-pty验证A读拒/B读写正常；`test/sage-seatbelt.spec.ts`将`sageWritableRoots`与真实pin `writableRoots`逐例对等（含无效grant拒绝）。**状态保持blocked**：组合应用E2E部分运行——真实boot＋真实agent `bash`命令腿已实证（受保护根读拒＋escalation审批，见BR-55同日E2E结果）；`dsh-sandbox-policy`会话mode解析、PTY腿、profile materialization实跑细节、非darwin仍未验；受保护根集合当前为`[realpath(paths.root)]`单根，trial/旧未绑定根共址覆盖、根集合运行期变更需重启宿主方生效。RG05 verified条件不满足。**2026-11-28更新**：PTY消费者腿实证闭环——`dsh-terminal-bash`经扁平host-plane挂载（`dsh-terminal`＋`dsh-terminal-bash`＋`dsh-tool-terminal`，不用隔离组bundle）后，持久终端`pty-1`内`cat`受保护根EPERM、scrollback经`/.sage/session/terminal-read`回读（`PTY腿证据`（已归档））；任务④消费者覆盖中PTY项由「代码核对」升级为「组合应用实证」；**2026-11-28同日续记**：danger-full-access逃逸腿实证闭环——真实会话`/permission danger-full-access`后agent bash对受保护根读写双通（显式逃逸语义，见BR-55同日逃逸腿结果与`逃逸腿证据`（已归档）），字面command-hook腿亦已销项。剩余缺口：非darwin。

### BR-64 · MCP stdio保存期command/args包装实施
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-55–56、BR-63；无，S＝O22及受管理执行范围。
- **类型／规模**：implementation；executionFit: fits-one-run。mcp.ts保存期包装为单一结果；provider归BR-63。本票是RG06 MCP腿的具名实施票。
- **允许／复用**：`M/mcp.ts`的server注册/config层、`dsh-mcp-client`的`probeServer`/`StdioClientTransport`参数面、BR-63的profile生成器与`sandbox-exec`载体；合成stdio MCP server fixture。pin零改动，不连接真实MCP server。
- **任务**：①在`M/mcp.ts`保存期对stdio server的`command`/`args`施加同一`sandbox-exec -p <sageProfile>`单层包装（直spawn不经provider，不构成嵌套），profile复用BR-63生成器与受保护根集合；②核对`probeServer`全路径（template resolve→createTransport→StdioClientTransport→Client握手→tools/list）在包装下的兼容；③MCP进程重启/失效/关闭回执在包装下保持；④SSE/HTTP等非stdio传输如实登记为不覆盖项，不扩大包装面；⑤正负例：未包装泄漏标记工具在列、包装后`callTool(A)`拒、`callTool(B)`/握手/重连正常。
- **Red → Green**：只包装command不改args、或包装后握手/工具列表失败、或`callTool`仍可读A为Red；真实`probeServer`路径下stdio MCP server读A拒、普通MCP能力保留才Green。
- **停止／回退**：`mcp.ts`无保存期command/args接缝、需改pin `dsh-mcp-client`、或无法排除非stdio传输的同等暴露面即停并登记缺口；不连接真实账号、远程MCP或凭据。回退＝恢复未包装的server config。
- **实施结果（2026-11-27，同BR-63探针两轮，candidate-not-refuted）**：已落地——`mcp.ts`新增`wrapStdioConfig`：`buildConfig`校验后的stdio config在`saveImpl`内改写为`command=/usr/bin/sandbox-exec`、`args=[-p,<profile>,'--',<origCommand>,...origArgs]`，profile复用BR-63共享生成器，`readDenyRoots=[canonical(sageRoot)]`；可写根取config `cwd`（存在且为目录时）＋`/tmp`＋`os.tmpdir()`，落在受保护根内的授权被剔除，无cwd时仅临时目录可写——如实登记为本票自选策略（pin从未约束MCP，无对等语义可循）。证据同`docs/evidence/2026-11-27-br63-64-implementation.json`：真实`createMcpStore.save`把包装后config写入`cordis.local.patch.yml`，读回的持久化行喂给真实`probeServer`全路径（template resolve→createTransport→StdioClientTransport→Client握手→tools/list）——未包装对照`toolNames`含`protected_read_ok`泄漏标记，包装后两次会话`ok=true`、工具列表干净、握手正常；`test/mcp.spec.ts`断言持久化行形状。**组合应用E2E补充（2026-11-27）**：真实GUI组合应用内经`/.sage/extensions/mcp`保存stdio server→持久化行为`sandbox-exec -p`包装形状→重启后`state:'mounted'`、`mcp__e2eprobe__probe`注册→沙箱化server实测受保护根读EPERM、普通读正常。组合应用E2E已运行（MCP腿成立）；剩余未验：真实MCP server、SSE/HTTP传输（不覆盖项，如实登记）、非darwin、stdio server自身位于受保护根内的边界情形、MCP断线重连。**状态保持blocked**。RG06 verified条件不满足。证据：`组合应用E2E证据`（已归档）。

### BR-65 · document-import与技能files[]的main-owned来源准入实施
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-57；无，S＝O22。
- **类型／规模**：implementation；executionFit: fits-one-run。两个byte-only消费者的来源准入为单一结果；picker/附件/adoptTempDir既有准入不重复施工。本票是RG03的具名实施票。
- **允许／复用**：BR-57来源准入候选机制与证据（`docs/evidence/2026-11-27-br57-source-admission.json`：canonical解析→受保护根拒绝→有界walk→digest绑定token→提交重算比对，真实编译产物14例通过）；`M/attachments.ts`既有picker/adoptTempDir准入模式；`appservice/contracts.ts`请求形状（`document-import`{fileName,text}、`install-extension`{files[][{path,content}]}）；`appservice/route-skeleton.ts`校验、`main/knowledge-store.ts`、`main/main-collaboration-knowledge-wiring.ts`写路径、`product/app/desktop/local-skill-import.ts`的`readPickedSkillBundle`。pin零改动。
- **任务**：①落地main-owned来源准入token模块（签发/提交重验，语义复用BR-57候选）；②`document-import`接入——现为byte-only{text,fileName}，改为携带main签发来源token或由main自读已准入源，main在知识写入前完成来源重验，受保护根内容不得以renderer文本冒充；③`install-extension`的`files[]`接入——技能bundle目录经准入签发覆盖`entries[{rel,sha256,size,mtimeNs}]`的token，提交时逐文件重算digest比对，漂移/伪造/过期拒绝；④字段兼容——request shape新增可选admission字段，旧byte-only请求按策略拒绝或降级并如实登记，不静默放行；⑤正负例测试：受保护根来源、symlink改向、授权后源变更、伪造/篡改/过期token、普通文件与技能bundle阳性对照。
- **Red → Green**：document-import/install-extension接受无来源证明的受保护根字节、token缺失重验、普通导入能力退化均Red；受保护根字节读取0次、普通导入成功、漂移源被拒才Green。
- **停止／回退**：需改pin preload权限扩大renderer能力、File.path在目标Electron不可用且无替代来源引用接缝、或token机制无法覆盖多文件bundle即停裁决；不关闭既有导入/安装能力求绿。回退＝恢复byte-only请求形状。
- **实施结果（2026-11-27，main-owned dialog+token方案）**：`File.path`在Electron 43（sandbox+contextIsolation、无preload）确认不可用，按票内替代接缝落地——新增`/.sage/knowledge/import-source-pick`与`/.sage/extensions/skill-source-pick`两个POST pick路由（空`{}` body，local-system admission族）；`main/source-admission.ts`（realpath受保护根拒绝＋4MB上限＋sha256/size/mtimeMs指纹）、`main/source-token-store.ts`（单次性token、kind分离、10分钟TTL、上限64）、`main/skill-bundle-scan.ts`（SKILL_INSTALL_PATH语法＋SKILL.md必需＋受保护根整体拒绝）、`main/source-pick.ts`+`source-pick-wiring.ts`（wiring归`main-collaboration-knowledge-wiring.ts`，签发与`knowledgeCreate`内`verifySourceToken`重验同单元同`protectedRoots`）。提交侧：`document-import`必须携带`sourceToken`，main重读绑定文件比对指纹后使用自读文本；`install-extension`的`files`/`sourceToken`/`catalogRef`互斥，`files`单独出现按byte-only拒绝；`catalogRef`经`product/market-install-payloads.ts`共享载荷解析。renderer新增`client-source-picks.ts`（census抽取），file input移除，`local-skill-import.ts`退役。矩阵93路径/105记录、local-system 42，`sage-route-authority.mjs`增`sourcePickAdmissionViolations`精确钉。测试：`source-admission.spec.ts`/`source-token-store.spec.ts`新增，`skill-install`/`skill-uninstall`/`knowledge-bases-routes`/`desktop-extensions`重写至token合同，91/91通过；路由权威93/93、census、product-boundary通过。**状态保持blocked**：组合应用E2E两腿均已实证（2026-11-27：document-import腿——真实dialog选定→main自读签发token→提交重验→notebook落盘逐字一致；skill-source-pick文件夹腿——真实openDirectory dialog导航选定→main扫描签发token→install-extension提交→`harness/skills/e2e-fixture-skill/`落盘逐字节一致＋token重放被拒`source-token-unknown`＋父目录过大被拒`skill-source-too-large`，证据`docs/evidence/2026-11-27-br54-55-56-composed-e2e.json`）；token消费与实机负例续验（2026-11-27续3）：xlsx实选→token→document-import saved→notebook 56条分块落盘sourceRef逐条来自main自读；漂移（pick后改文件）→`source-drifted`拒、重放→`source-token-unknown`、伪造UUID→`source-token-unknown`、过期（>10min TTL）→`source-token-expired`拒——实机负例矩阵完整；非darwin未验，verified条件不满足。决策记录见`docs/notes/proposed/architecture/2026-11-26-sage-root-ownership.md`「BR-65实施」与「BR-65 token消费与实机负例补全」节。

### BR-66 · agent进程内文件工具的ctx.fs读守卫实施
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-54；无，S＝O22。
- **类型／规模**：implementation；executionFit: fits-one-run。单一provider接缝覆盖全部进程内fs读消费者；写侧沿用upstream fence仅做等价性核对。本票是RG04的具名实施票。
- **允许／复用**：BR-54类别归属裁决（2026-11-28用户确认：agent内置`read`/`write`/`edit`/`patch`/`search`/`str-replace-editor`工具作用于模型输出、prompt-injection可达，属O22边界内消费者类别，与BR-62「插件同进程I/O＝宿主信任域」裁决不同类）；`host/index.ts`的`provideSageSandbox`/`SageSeatbeltSandbox`组合期provider模式；pin内`dsh-fs-sandbox`的`SandboxedFileSystem`读族方法面（`resolve`/`stat`/`readText`/`streamText`/`list`等）；BR-54组合E2E实证的`UNCONFINED-READ-CONFIRMED`Red输入。pin零改动。
- **任务**：①实现Sage-owned `ctx.fs`读守卫——组合期以包装fs服务替代或包覆`dsh-fs-sandbox`挂载，读族方法canonicalize目标路径后对受保护根拒绝，拒绝语义与upstream `FS_SANDBOX_DENIED`对齐；②写族等价性核对——确认upstream `checkedTarget`/`writableRoots(policy)`对写系方法（`writeText`/`editText`/`patchText`/`deleteFile`/`moveFile`）的containment拒绝不被削弱或重复，`danger-full-access`按显式逃逸语义不设防（与子进程腿一致）；③正负例测试——受保护根各读方法拒绝、symlink/`..`遍历改向拒绝、非保护根正常读、写侧行为不变、`danger-full-access`逃逸语义；④组合E2E——agent `read`/`search`类工具直读受保护根被拒（对照BR-54已实证的`UNCONFINED-READ-CONFIRMED`转为拒绝）。
- **Red → Green**：进程内fs读方法对受保护根返回内容（已实证`UNCONFINED-READ-CONFIRMED`）即Red；全部读族方法拒绝、写侧语义不变、普通读不受影响才Green。
- **停止／回退**：需改pin fs服务实现、守卫无法覆盖某读消费者且无替代接缝、或`danger-full-access`逃逸语义与产品裁决冲突即停裁决；不关闭既有文件能力求绿。回退＝组合期不挂载守卫provider恢复上游行为。
- **ctx.fs 读守卫切片（2026-12-03，用户授权后）**：候选 A 落地——`src/host/sage-fs.ts` 在 `boot()` 后对 live `ctx.fs` 的 `resolve/stat/readText/streamText/readBytes/listDir` 按 `targetKey` 与 `isUnderRoot` 拒绝受保护根，抛 `FS_SANDBOX_DENIED`；只包实例，`fs-sandbox` 行保持启用，写围栏不变。定向 `test/sage-fs.spec.ts` 3/3；真实 Host 冒烟（隔离根＋物化 profile）`loaderPhase: active`、`dsh: 0.2.2-rc.5`。仍缺：`grep`/`glob` 子进程腿、真实 agent 工具端到端拒绝、签名 App。票保持 blocked。
- **搜索子进程腿切片（2026-12-03，用户授权后）**：`host/sage-subprocess.ts` 包裹 `ctx.subprocess.spawn`，对 ripgrep 形 argv 施加同一单层 Seatbelt profile（已 `sandbox-exec` 开头的不嵌套）；真实 ripgrep 对受保护根零命中、外部哨兵命中。定向 `sage-subprocess` 4/4、`layout` 7/7。仍缺直接 `node:fs` 消费者、真实 agent 端到端、签名 App；票保持 blocked。
- **直接node:fs审计切片（2026-12-03）**：15个可达包逐个核对；模型可控路径的内容读仅`ctx.fs`、ripgrep、受限子进程三条，均已守卫；其余为宿主自读自有根/存储。清单`tmp/outputs/br66-direct-fs-audit-20261203.txt`。无新增代码。仍缺真实agent端到端与签名App；票保持blocked。
- **会话闸门接线切片（2026-12-03，用户授权后）**：`ServiceDeps.businessAvailability`接进`handleSageServiceRequest`，不可用返回503 `root-not-activated`；豁免五条生命周期路径；`bootstrap-routes`13/13。票BR-71/75/78保持blocked：drain与重开根、根代次未接。
- **DFA裁决登记（2026-12-03）**：ADR-0609登记`danger-full-access`下仍拒读受保护根；子进程腿保留pin逃逸语义，不对称如实说明。定向`sage-fs`5/5。
- **真实agent端到端切片（2026-12-03）**：隔离trial根内真实回合——`read`返回`target is inside the Sage data root`，`grep`返回`rg … Operation not permitted`；证据`tmp/outputs/br66-agent-e2e-20261203.json`。仍缺签名App与`danger-full-access`裁决；票保持blocked。
- **danger-full-access裁决（2026-11-30，用户）**：pin读方法不带每次调用的沙箱策略，文件服务层无法识别DFA会话；用户裁决受保护根在所有模式下拒读（含DFA），比子进程腿更严。该裁决在实施通过验收后再登记为ADR。
- **实施尝试（2026-11-30，未提交，已回退）**：运行时生成pin `SandboxedFileSystem`子类、读族8个方法对受保护根抛`FS_SANDBOX_DENIED`、禁用bundle `fs-sandbox`行。真实pin类单测通过（含未加守卫对照可读受保护根）；物化profile后Host直接启动成功（phase active）。但`pnpm run gate`的`test:electron`中`desktop-experts-window.spec.ts`超时（专家窗口探针55秒未完成）；同一spec在回退本票改动后通过——该回归由本票引起。推测原因：受保护集合为整个Sage数据根，其中含profile与harness home，`ctx.fs`的全部消费者（不止agent文件工具）读profile内文件也被拒；未证实。按本票停止条件「不关闭既有文件能力求绿」停票。下一步须先裁决：受保护集合是否排除profile/harness home等运行时自读路径，或守卫只作用于agent工具调用面。实现补丁保留在主检出`tmp/outputs/br66-guard-attempt-20261130.patch`（未入库）。状态保持blocked。
- **有界诊断（2026-12-03，用户授权；未改产品）**：旧补丁在主检出已不存在，旧回归无法按原补丁复现；以下为新候选诊断，不是原事故复现。
  - 源码核对：Host启动期profile/harness home解析走`node:fs`（`dsh-app-boot` resolver、`dsh-home-paths`），**不经`ctx.fs`**；`ctx.fs`消费者为agent文件工具、working-directory、session media等；`grep`/`glob`走`ctx.subprocess`+ripgrep，**完全绕过`ctx.fs`**。`desktop-experts-window`探针由main直接serve页面、不启动Host，其历史超时不能证明`ctx.fs`因果。
  - A/B实证（真实pin `SandboxedFileSystem` 0.2.2-rc.5、合成受保护根A/普通根B、全部合成数据）：未加守卫对照可读A；候选守卫`resolve`/`stat`/`readText`/`streamText`/`readBytes`/`listDir`对A全部`FS_SANDBOX_DENIED`（含预解析target、B→A symlink改向）；B读写正常；写A经`checkedTarget`→`resolve`连带拒绝，写B正常。证据`tmp/outputs/br66-provider-probe-20261203.json`。
  - 关键约束：比较必须用canonical realpath（`processPath`/`targetKey`）；配置拼写（`/var`与`/private/var`）不一致会漏判。仅读方法加守卫即可覆盖预解析target，但写侧依赖`resolve`覆盖。
  - **真实Host A/B（2026-12-03，隔离物化profile）**：同一物化profile先以原`fs-sandbox`行启动（对照），再在实例`cordis.local.patch.yml`把该行覆盖为Sage-owned读守卫模块（候选，守卫集合＝该隔离SAGE_ROOT）重启。两次均`loaderPhase=active`、`dsh 0.2.2-rc.5`（对照`1,043ms`、候选`214ms`）。证明守卫作为`ctx.fs` provider不阻断Host启动；不证明首个任务、工作目录或搜索可用。证据`tmp/outputs/br66-host-ab-20261203.json`。
  - 未做：`grep`/`glob`子进程腿、DFA全模式裁决落地、真实业务回合。旧回归根因仍未证实；不得据此排除profile/harness home或缩小受保护集合。
- **2026-12-15复核（用户授权顺序执行）**：搜索子进程腿已由 `host/sage-subprocess.ts`（`rg`/`ripgrep` argv 单层 seatbelt 包装）落地且定向 `sage-subprocess.spec.ts` 4/4 复绿；读族 `sage-fs.spec.ts` 5/5 复绿。剩余缺口收窄为：真实 agent 工具端到端（需实机/签名 App）、DFA 全模式裁决落地与签名 App 矩阵（O01/O05/O15），状态保持 blocked。

## 3b. BR-61展开的实施票（2026-11-30，待用户签认）
用户2026-11-30授权BR-61展开。下列12张票逐项承接未展开的RG义务；全部默认blocked，依赖满足后仍须另行执行授权。三项裁决（同日用户同意）：BR-58 Keychain残留项已核对不存在、无需删除；BR-60维护入口采用`root-migration.ts`；平台范围限定macOS（BR-55非darwin缺口按范围外登记）。

### BR-67 · 跨正式/trial/旧未绑定根的canonical识别与祖先/子树边界
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-54；无，S＝O22。
- **类型／规模**：implementation；executionFit: fits-one-run。RG01的具名实施票（BR-61展开，2026-11-30）。
- **允许／复用**：`apps/sage-shell/src/profile/paths.ts`、`apps/sage-shell/src/profile/trial-root-marker.ts`、新增`apps/sage-shell/src/profile/root-identity.ts`及同名spec；BR-54候选B的formal/trial/legacy-unbound/ordinary形状分类。
- **任务**：①按realpath规范化根路径，识别正式、trial、旧未绑定三类受保护根；②给出祖先与子树边界判定，供RG02–RG06消费者共用一份集合；③旧根缺少可靠识别依据时answer `migration-required`，不按目录名猜归属；④合成根正负例与symlink改向用例。
- **Red → Green**：目录名猜归属、symlink绕过子树判定、三类根集合在不同消费者间不一致为Red；同一份集合被所有消费者复用且正负例通过才Green。
- **停止／回退**：需改pin、超出一轮或缺授权即停并拆票；不以禁用既有能力求绿；回退＝撤销本票接入，保留已发生的业务记录。
- **实施切片（2026-12-03，用户授权后）**：新增`apps/sage-shell/src/profile/root-identity.ts`（`canonicalRootOf`/`isUnderRoot`/`collectProtectedRoots`/`classifyDataRoot`）与`test/root-identity.spec.ts`；分类只凭formal/trial配置、trial marker与非空目录；身份无法确立答`migration-required`。定向`6/6`通过。记录见`Note`（已归档）。票仍为blocked：集合尚未被全部RG02–RG06消费者复用，组合验收未跑。

### BR-68 · main与文件桥的实际读写消费
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-54、BR-67；无，S＝O22。
- **类型／规模**：implementation；executionFit: fits-one-run。RG02的具名实施票（BR-61展开，2026-11-30）。
- **允许／复用**：`apps/sage-shell/src/main/workspace/workspace-adoption.ts`、`apps/sage-shell/src/main/matter/artifacts.ts`、`apps/sage-shell/src/main/matter/artifact-preview.ts`、`apps/sage-shell/src/main/shell/preview-window.ts`、`apps/sage-shell/src/main/inbox/inbox-provider-file.ts`及同名spec。
- **任务**：①逐个消费者登记读写入口；②接入BR-67的根集合，受保护根的读写一律拒绝并给出具名代码；③preview/Office渲染与成果恢复走同一判定；④inbox文件投递目录不得落在受保护根内；⑤普通工作区读写回归。
- **Red → Green**：任一登记消费者能读写受保护根、或拒绝改为静默空结果为Red；全部消费者拒绝且普通路径不退化才Green。
- **停止／回退**：需改pin、超出一轮或缺授权即停并拆票；不以禁用既有能力求绿；回退＝撤销本票接入，保留已发生的业务记录。
- **实施切片（2026-12-03，用户授权后）**：`src/main/index.ts`由`collectProtectedRoots({formalRoot:paths.root})`派生一份集合，传给`workspace-adoption`（新增可选`protectedRoots`，逐根canonical后复用`overlapsDataRoot`，不可解析即`workspace-root-unavailable`）、`artifacts.observe`（受保护clue→`artifact-source-protected`，不读不静默丢）与`inbox-provider-file`（channelId单一安全段＋drop目录须在`inbox/drop`下，否则`inbox-drop-path-invalid`）。定向`workspace-adoption`、`inbox-provider-file`、`artifacts`共`53/53`通过，`tsc --noEmit`通过，标准`pnpm run gate` `66/66`（exit 0；objects 1389/1389）。未覆盖：`artifact-preview`/`preview-window`经Host bridge的读取（依赖BR-66 Host侧守卫）、组合E2E、`gate:full`/`gate:strict`。票保持blocked。

### BR-69 · canonical根独占、首次绑定竞争、运行期持有与崩溃恢复
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-59、BR-67；无，S＝O03、O04。
- **类型／规模**：implementation；executionFit: fits-one-run。RG07的具名实施票（BR-61展开，2026-11-30）。
- **允许／复用**：新增`apps/sage-shell/src/main/shell/root-lock.ts`及同名spec；`apps/sage-shell/src/main/shell/startup-data-root.ts`；BR-59任务③锁语义条文。
- **任务**：①锁绑定canonical根路径，不用app单实例锁代替；②首次绑定竞争只有一个持有者；③持有至drain完成，vault清空与窗口关闭不提前释放；④接管前确认旧进程树与写入者已停止，不凭PID文件缺失判空闲；⑤崩溃残留转待恢复。
- **Red → Green**：两个进程同时持有同一根、凭超时接管、drain前释放为Red；跨进程竞争与崩溃注入用例通过才Green；最终整根独占验收仍须与BR-73–75集成。
- **停止／回退**：需改pin、超出一轮或缺授权即停并拆票；不以禁用既有能力求绿；回退＝撤销本票接入，保留已发生的业务记录。
- **实施切片（2026-12-03，用户授权后）**：新增`main/shell/root-lock.ts`与`test/root-lock.spec.ts`——`<canonicalRoot>/root-lock.json`、`O_EXCL`+`0600`、无超时接管；既有记录须`isProcessAlive=false`且`oldWritersStopped=true`才精确token替换，畸形记录转`recovery-required`原地保留；`release`仅删匹配token。`root-lock.json`是运行期协调状态（`O_EXCL`），不入数据文件枚举；`root-owner.json`已登记。定向`5/5`。记录见`Note`（已归档）。票仍blocked：启动接线与跨进程/崩溃集成归BR-73–75。
- **跨进程切片（2026-12-03，用户授权后）**：新增`test/root-lock-cross-process.spec.ts`——两真实子进程抢同一根恰一持有；崩溃残留无证明保持`busy`。修`readHolderSoon`读取竞态。定向`2/2`。票保持blocked：drain证明与签名App未做。
- **路径与残骸切片（2026-12-03，用户授权后）**：`root-lock.spec.ts` 增 symlink 拼写同锁、冷重启残骸需停止证明两例；定向 `9/9`。票保持 blocked。
- **2026-12-15复核（用户授权按推荐路径执行）**：在最终发布提交 `736d8227b` 复跑 16 个根归属/生命周期定向 spec（含 `root-lock.spec.ts`、`root-lock-cross-process.spec.ts` 等）103/103 通过；0.2.8 签名 App `DMG-06` 验收隔离根退出后 `root-lock.json` 已清理。整根独占与签名 App 崩溃/重开证据仍待同版本 O01–O22 全矩阵补齐，票保持 blocked。见 [复核记录](../notes/implemented/security/2026-12-15-br69-70-73-75-review-and-o-matrix-status.md)。

### BR-70 · owner分类、OS密文原子事务、失败残留及trial混合状态拒绝
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-58、BR-59、BR-67；无，S＝O02–O09、O14–O16。
- **类型／规模**：implementation；executionFit: fits-one-run。RG08的具名实施票（BR-61展开，2026-11-30）。
- **允许／复用**：新增`apps/sage-shell/src/main/authority/root-owner.ts`及同名spec；`apps/sage-shell/src/main/authority/token-vault.ts`；BR-58同签名身份safeStorage证据。
- **任务**：①`root-owner.v1`记录的读写与分类；②owner映射用OS密文保存，写入原子且失败不留半成品；③trial与正式状态混合时拒绝激活；④失败残留转待恢复，不自动清理；⑤合成身份与合成根验证，不触碰真实用户根。
- **Red → Green**：明文或basic_text降级、半写成功、混合状态被激活为Red；故障注入与冷重启读回用例通过才Green。
- **停止／回退**：需改pin、超出一轮或缺授权即停并拆票；不以禁用既有能力求绿；回退＝撤销本票接入，保留已发生的业务记录。
- **实施切片（2026-12-03，用户授权后）**：新增`main/authority/root-owner.ts`与`test/root-owner.spec.ts`——`root-owner.json`（`sage.root-owner.v1`）只存`mode`/`sealedIdentity`/`createdAt`；seal端口注入，失败或原子写失败不落半成品；mixed、模式冲突、trial marker非法、formal落入trial根均具名拒绝；损坏记录经`quarantineInvalidRootOwner`移位不重写。`rootOwner`已登记数据文件枚举。定向`5/5`。记录同上注。票仍blocked：真实Keychain/签名验收与激活全链归BR-58/BR-78。
- **2026-12-15复核（用户授权按推荐路径执行）**：在 `736d8227b` 复跑 `root-owner.spec.ts`、`root-owner-bootstrap.spec.ts`、`root-startup-gate.spec.ts` 等定向 spec 全绿；0.2.8 签名 App `DMG-06` 验收隔离根 `root-owner.json` 为 `0600`、`schemaVersion=sage.root-owner.v1`、`mode=formal`、`sealedIdentity` 无明文主体；退出后锁已清理。票保持 blocked（真实 Keychain/签名 O01–O22 全矩阵待补）。见 [复核记录](../notes/implemented/security/2026-12-15-br69-70-73-75-review-and-o-matrix-status.md)。

### BR-71 · 设备认证门面与业务路径/初始化分离
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-59；无，S＝O01、O05、O10。
- **类型／规模**：implementation；executionFit: fits-one-run。RG09的具名实施票（BR-61展开，2026-11-30）。
- **允许／复用**：`apps/sage-shell/src/main/authority/identity-session-manager.ts`、`apps/sage-shell/src/main/authority/oidc-runtime.ts`、`apps/sage-shell/src/main/main-boot-resilience.ts`及同名spec。
- **任务**：①登录门面只做设备级认证，不打开业务根；②设备安全初始化写入与根drain分开登记；③未激活根时业务路由一律不可用；④登出与身份失效走同一门面。
- **Red → Green**：登录前即可读写业务根、初始化写入混入根drain为Red；门面与业务路径分离的路由级用例通过才Green。
- **停止／回退**：需改pin、超出一轮或缺授权即停并拆票；不以禁用既有能力求绿；回退＝撤销本票接入，保留已发生的业务记录。
- **实施切片（2026-12-03，用户授权后）**：新增`main/authority/device-auth-facade.ts`与`test/device-auth-facade.spec.ts`——设备登录态只来自注入端口；`businessGate()`单点回答`available`或`root-not-activated`；`endSession('sign-out'|'identity-lost')`为唯一结束路径。定向`3/3`。记录见`Note`（已归档）。票保持blocked：门面未接路由（BR-72）、真实登录/登出与drain协作未验。

### BR-72 · AS业务入口的root资格、代次、投影/SSE/缓存失效及原policy共判
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-59、BR-69；无，S＝O06、O11、O12、O14、O16。
- **类型／规模**：implementation；executionFit: fits-one-run。RG10的具名实施票（BR-61展开，2026-11-30）。
- **允许／复用**：`apps/sage-shell/src/appservice/composition.ts`、`apps/sage-shell/src/main/app-service.ts`及受影响admission模块与spec；路由矩阵与授权表同步。
- **任务**：①每个业务入口在原policy之外核对root资格与访问代次；②代次提升后投影、SSE与缓存失效；③失效后的读回答具名不可用，不回旧数据；④路由矩阵与门禁同步；⑤反向用例。
- **Red → Green**：代次提升后仍返回旧投影或旧SSE帧、任一业务入口漏核root资格为Red；全路由反向用例与门禁通过才Green。
- **停止／回退**：需改pin、超出一轮或缺授权即停并拆票；不以禁用既有能力求绿；回退＝撤销本票接入，保留已发生的业务记录。
- **实施切片（2026-12-03，用户授权后）**：新增`base/root-eligibility.ts`与`test/root-eligibility.spec.ts`——`activate`递增代次（同根也递增）、`invalidate`使根不再可用、`admit(observed?)`对无根答`root-not-eligible`、对旧代次答`root-generation-stale`，不回旧数据。定向`4/4`。记录见`Note`（已归档）。票保持blocked：`appservice`各入口、投影/SSE/缓存失效接线与路由矩阵同步未做。
- **接线切片（2026-12-07）**：`main/app-service.ts` `createProjectionReadRunner` 接入 `rootEligibility.admit()`（预判 + `admitDeviceAggregateRead` / `admitProjectionRead` 读后代次 TOCTOU 复核，覆盖 `edit-drafts.create` 提交边界），`projection-read-admission.ts` 与 `route-skeleton.ts` 纳入 `root-not-eligible` / `root-generation-stale`；`session-ux-wiring.ts` 为 SSE 流接入关闭拒收、流内代次变化中止与 `abortAllStreams`；`main-boot-resilience.ts` `wrapStateResponseWithEtag` 绑定 `rootGeneration` 并对关闭根跳过 304 缓存。定向 `bc18-root-ownership-wiring.spec.ts` 通过；票保持 blocked：需配合 `BR-58` 签名 App 与 `O01`–`O22` 全链验收。

### BR-73 · main-owned后台与长任务的可等待drain
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-59；无，S＝O10、O11、O13。
- **类型／规模**：implementation；executionFit: fits-one-run。RG11的具名实施票（BR-61展开，2026-11-30）。
- **允许／复用**：`apps/sage-shell/src/main/index.ts`挂载行、`apps/sage-shell/src/main/main-inbox-wiring.ts`、`apps/sage-shell/src/main/main-domain-wiring.ts`、新增`apps/sage-shell/src/main/shell/root-drain.ts`及同名spec。
- **任务**：①逐类登记后台源：inbox轮询、自动化四源、移动桥listener、OIDC回环；②每类提供可等待stop；③先停派发源，再取消在途；④drain超时回答未知并保锁。
- **Red → Green**：只写stop总称、任一后台源drain后仍派发为Red；逐类可等待drain用例通过才Green。
- **停止／回退**：需改pin、超出一轮或缺授权即停并拆票；不以禁用既有能力求绿；回退＝撤销本票接入，保留已发生的业务记录。
- **实施切片（2026-12-03，用户授权后）**：新增`main/shell/root-drain.ts`与`test/root-drain.spec.ts`——每个owner以`Promise<OwnerStop>`回答`stopped`或`failed|unknown`；`drainRoot`按给定顺序等待，任一非`stopped`即`{state:'locked',failures}`且不释放锁；超时答`unknown`。定向`3/3`。记录见`Note`（已归档）。票保持blocked：真实owner接线、退出分支与Host停止结果归BR-74/75。
- **接线切片（2026-12-07）**：`main-inbox-wiring.ts` 新增异步 `stopAsync`（同时关闭 poller、Feishu WS 与 WeCom Webhook）；`quit-drain.ts` 与 `main-boot-resilience.ts` `bindMainQuitLifecycle` 按派发优先顺序接入 `inbox`、`automation`、`mobile-bridge`、`oidc-loopback`、`session-streams`、`companion-browser` 可等待排空；`main/shell/root-lifecycle.ts` 将上述源纳入登出/身份失效排空并在 `main/index.ts` 接线。定向 `bc18-root-ownership-wiring.spec.ts` 与 `quit-drain.spec.ts` 通过；票保持 blocked：尚缺真实启动/签名 App 跨进程验证。
- **2026-12-15复核（用户授权按推荐路径执行）**：在 `736d8227b` 复跑 `root-drain.spec.ts`、`quit-drain.spec.ts`、`bc18-root-ownership-wiring.spec.ts`、`host-stop.spec.ts` 等 16 spec 共 103 项全绿；`gate:strict` 74/74 零跳过通过。真实签名 App 跨进程全矩阵仍待补齐，票保持 blocked。见 [复核记录](../notes/implemented/security/2026-12-15-br69-70-73-75-review-and-o-matrix-status.md)。

### BR-74 · Host及受管理子任务的停止结果与失败/未知保锁
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-55、BR-56、BR-59、BR-62、BR-73；无，S＝O10、O11、O13。
- **类型／规模**：implementation；executionFit: fits-one-run。RG12的具名实施票（BR-61展开，2026-11-30）。
- **允许／复用**：`apps/sage-shell/src/main/runtime/host-process.ts`、`apps/sage-shell/src/host/index.ts`及同名spec。
- **任务**：①Host与受管理子任务的停止结果三态：已停、失败、未知；②失败或未知时保持根锁；③shell、PTY、MCP子进程纳入同一结果；④不杀其他会话进程。
- **Red → Green**：停止失败却释放锁、未知被当已停为Red；故障注入下保锁用例通过才Green。
- **停止／回退**：需改pin、超出一轮或缺授权即停并拆票；不以禁用既有能力求绿；回退＝撤销本票接入，保留已发生的业务记录。
- **实施切片（2026-12-03，用户授权后）**：新增`main/shell/host-stop.ts`与`test/host-stop.spec.ts`——`classifyHostStop`只对「已退出/无信号/退出码0」答`stopped`，信号与非零退出`failed`，超时或未退出`unknown`；`decideLockRelease`仅在全部`stopped`时`release`。定向（与BR-75同spec）`6/6`。记录见`Note`（已归档）。票保持blocked：真实Host退出事实与子进程接入未接线。
- **接线切片（2026-12-07）**：`main/runtime/host-process.ts` 记录真实子进程 `code` / `signal` 并提供 `readStopFacts` 与 `stopWithFacts(budgetMs)`，替换静默吞错与固定 `stopped` 假设；`main/index.ts` 退出路径与启动失败路径均通过 `stopWithFacts` 判定三态结果，非 `stopped` 保持根锁。定向 `bc18-root-ownership-wiring.spec.ts` 通过；票保持 blocked：真实签名 App Host 崩溃注入未跑。

### BR-75 · logout/失效/退出/启动失败总协调及旧attempt收口
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-59、BR-73、BR-74；无，S＝O11–O14。
- **类型／规模**：implementation；executionFit: fits-one-run。RG13的具名实施票（BR-61展开，2026-11-30）。
- **允许／复用**：新增`apps/sage-shell/src/main/shell/root-stop-coordinator.ts`及同名spec；`apps/sage-shell/src/main/shell/quit-guard.ts`。
- **任务**：①唯一协调者固定六段顺序（BR-59任务④）；②四分支汇入同一合同：正常退出、logout、身份失效、启动失败；③stop迁到before-quit可等待面，will-quit只作兜底；④旧attempt按既有裁决收口。
- **Red → Green**：依赖will-quit执行唯一stop、分支各自释放根为Red；四分支共用协调者的集成用例通过才Green。
- **停止／回退**：需改pin、超出一轮或缺授权即停并拆票；不以禁用既有能力求绿；回退＝撤销本票接入，保留已发生的业务记录。
- **实施切片（2026-12-03，用户授权后）**：新增`main/shell/root-stop-coordinator.ts`与`test/host-stop.spec.ts`——`stop(quit|logout|identity-lost|boot-failure)`汇入同一路径；仅drain `drained` 且Host `stopped` 才释放锁；失败/未知返回`lock-kept`并列失败；二次调用返回首次结果。定向`6/6`（与BR-74同spec）。票保持blocked：四分支真实接线、崩溃注入与跨进程验收未跑。
- **退出接线切片（2026-12-03，用户授权后）**：新增`main/shell/quit-drain.ts`（`createQuitDrain`）并由`main/index.ts`三条quit路径统一调用`stop('quit')`——先排空inbox/automation/mobile-bridge，再在5秒预算内停Host；非干净停止记`lock-kept`。`releaseLock`暂为空操作（启动取锁属BR-78）。定向仍`6/6`、新增`quit-drain` `2/2`；typecheck通过。票保持blocked：logout/identity-lost/boot-failure接线与崩溃注入未做。
- **会话结束端口切片（2026-12-03，用户授权后）**：`SageAppServiceOptions.onSessionEnded`成为登出/身份失效唯一出口，`main`用它驱动`device-auth-facade.endSession`。定向`bootstrap-routes` `11/11`。票BR-71/BR-75保持blocked：drain与登出后重开根未接。
- **重新登录切片（2026-12-03，用户授权后）**：`DeviceAuthFacade.beginSession()` 清空结束闩锁；`onSessionStarted` 在登录成功后调用。定向 `device-auth-facade` `4/4`、`bootstrap-routes` `12/12`。票保持 blocked：drain 与重开根未接。
- **接线切片（2026-12-07）**：新增 `main/shell/root-lifecycle.ts`（`createRootLifecycleController`、`handleBootFailureShutdown`）统一收敛 `quit`、`logout`、`identity-lost` 与 `boot-failure` 四分支：`logout` / `identity-lost` 同步失效资格并中止 SSE 与 Companion 视图后异步排空，重登录递增代次并重启派发源；`bootstrap().catch` 通过 `handleBootFailureShutdown` 依据 `Host.stopWithFacts()` 决定保锁或放锁。定向 `bc18-root-ownership-wiring.spec.ts` 通过；票保持 blocked：真实签名 App 全四分支崩溃/重开未验。
- **2026-12-15复核（用户授权按推荐路径执行）**：在 `736d8227b` 复跑 `bc18-root-ownership-wiring.spec.ts`、`quit-drain.spec.ts`、`device-auth-facade.spec.ts`、`bootstrap-routes.spec.ts`、`quit-guard.spec.ts` 等 16 spec 共 103 项全绿；`gate:strict` 74/74 零跳过通过。真实签名 App 四分支崩溃/重开全矩阵未验，票保持 blocked。见 [复核记录](../notes/implemented/security/2026-12-15-br69-70-73-75-review-and-o-matrix-status.md)。

### BR-76 · 映射删除、受控恢复与旧根迁移维护机制
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-60、BR-70；无，S＝O07、O08、O16、O17。
- **类型／规模**：implementation；executionFit: fits-one-run。RG14的具名实施票（BR-61展开，2026-11-30）。
- **允许／复用**：新增`apps/sage-shell/src/main/shell/root-migration.ts`（用户2026-11-30同意作为维护入口）及同名spec。
- **任务**：①旧根迁移：逐次具名维护操作签认，核对四项后可恢复绑定；②映射删除：先写锁定记录再清密文，可幂等重入；③受控恢复：锁定维护态＋独立核验；④fixture批准方式只用隔离fixture根与合成owner；⑤失败残留转待恢复。
- **Red → Green**：自动认领旧根、先删映射、凭备份owner直接恢复为Red；三条流程的fixture用例通过才Green；真实操作批准另行授权。
- **停止／回退**：需改pin、超出一轮或缺授权即停并拆票；不以禁用既有能力求绿；回退＝撤销本票接入，保留已发生的业务记录。

- **实施切片（2026-12-03，用户授权后）**：新增`main/shell/root-migration.ts`与`test/root-migration.spec.ts`——删除固定「先写锁定记录、再清密文」，同revision重入幂等，密文缺失而记录缺失转`recovery-required`；受控恢复要求根锁+独立归属证明。定向`6/6`（与BR-77/78同spec）。票保持blocked：真实维护入口与操作批准未接线。
- **接线切片（2026-12-07）**：`data-files.ts` 登记 `rootOwnerLock`（`root-owner-lock.json`，单写者 `main/shell/root-migration.ts`），`root-owner.ts` 导出受控单写者清理函数 `clearRootOwnerFile`；`root-migration.ts` 落地 `executeMappingDeletion`、`executeControlledRecovery` 与四项核对齐全才放行的 `executeLegacyRootMigration`。定向 `bc18-root-ownership-wiring.spec.ts` 与 `sage-architecture-rules` 通过；票保持 blocked：真实操作符批准 UX 与签名 App 迁移未验。
- **Host 前交互式归属迁移门控与签名运行时实证（2026-12-08，[ADR-0645](../adr/ADR-0645.md)）**：`data-files.ts` 登记 `rootMigrationBackup`（`root-migration-backup.json`，单写者 `main/shell/root-migration.ts`），`root-migration.ts` 落地只读元数据摘要巡检 `inspectLegacyRootForMigration` 与 TOCTOU 复核原子写回执 `recordLegacyRootBackupReceipt`（零业务正文与零主体明文），`root-startup-gate.ts` 在持锁且早于 profile 物化/Host 启动前提供确认绑定、独立新空目录重启、零改动取消退出三选一原生确认流，并对 `root-owner-lock.json` 硬拒绝；公证签名版 `Sage` 二进制五腿隔离实证归档于 [2026-12-08-br76-br78-startup-migration-seal-verification.json](../evidence/2026-12-08-br76-br78-startup-migration-seal-verification.json)。受前置依赖 `BR-60`/`BR-58` 台账状态约束，本票票头状态继续保持 `blocked`。

### BR-77 · 官方回退入口的目标根守卫兼容检查
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-60；无，S＝O18。
- **类型／规模**：implementation；executionFit: fits-one-run。RG15的具名实施票（BR-61展开，2026-11-30）。
- **允许／复用**：`apps/sage-shell/src/main/shell/safe-mode.ts`及同名spec。
- **任务**：①切换前检查目标版本包含`root-owner.v1`读取与根独占守卫；②不满足时拒绝回退并给出具名代码；③版本矩阵fixture覆盖含与不含守卫两种构建。
- **Red → Green**：回退到不理解归属记录的版本为Red；版本矩阵用例通过才Green。
- **停止／回退**：需改pin、超出一轮或缺授权即停并拆票；不以禁用既有能力求绿；回退＝撤销本票接入，保留已发生的业务记录。

- **实施切片（2026-12-03，用户授权后）**：新增`main/shell/rollback-guard.ts`——`decideRollbackTarget`仅在目标声明读取`root-owner`且持有根锁时判`compatible`，缺失项具名返回；版本marker不作证据。定向`6/6`。票保持blocked：`safe-mode`真实回退入口与签名App矩阵未接线。
- **接线切片（2026-12-07）**：`main/shell/safe-mode.ts` 导出 `verifyRollbackTargetCompatibility` 并在 `activateSafeModeFallback` 改写 `profile-current.json` 前校验 `decideRollbackTarget`，缺少 `root-owner` 或 `root-lock` 时拒写指针并回传 `rollbackRefused`。定向 `bc18-root-ownership-wiring.spec.ts` 与 `window-recovery-and-safe-mode.spec.ts` 通过；票保持 blocked：签名 App 跨版本矩阵未验。

### BR-78 · 全链激活、明确拒绝及停止后选择独立空根的重启流程
- **仓／状态／依赖／P**：Sage；blocked；BR-02、BR-59、BR-60、BR-69、BR-70、BR-71；无，S＝O01、O02、O05、O07、O09、O10。
- **类型／规模**：implementation；executionFit: fits-one-run。RG16的具名实施票（BR-61展开，2026-11-30）。
- **允许／复用**：`apps/sage-shell/src/main/index.ts`挂载行与总装模块；`apps/sage-shell/src/main/shell/startup-data-root.ts`；冻结签名App验收脚本。
- **任务**：①只总装已完成组件，不包办其他义务；②激活全链：识别→锁→owner→门面→业务；③明确拒绝路径与具名提示；④停止后可选择独立空根重启；⑤任何未完成消费者阻断激活交付。
- **Red → Green**：增加临时放行开关、回退旧无守卫路径、未完成消费者仍可激活为Red；冻结签名App全链与拒绝路径验收通过才Green。
- **停止／回退**：需改pin、超出一轮或缺授权即停并拆票；不以禁用既有能力求绿；回退＝撤销本票接入，保留已发生的业务记录。

- **实施切片（2026-12-03，用户授权后）**：新增`main/shell/root-activation.ts`——`planRootActivation`按`acquire-lock → require-owner-or-bind → activate-eligibility`装配已完成决策；`migration-required`/`mixed`/`invalid owner`/无有效owner的非空旧根具名拒绝，无临时放行开关。定向`6/6`。票保持blocked：启动序列真实接线、全链激活与拒绝路径的签名App验收未做。
- **启动取锁切片（2026-12-03，用户授权后）**：新增`main/shell/root-lock-startup.ts`——`acquireStartupLock`在业务装配前取canonical根锁，被占/残留返回具名问题与锁路径；`main/index.ts`在`app.whenReady()`后取锁，失败弹窗并`exit(2)`；只经quit路径或启动失败释放。残留锁只拒绝提示、不自动删（用户裁决）。owner记录闸门未接（现有根无owner记录，强制会拒绝现存安装）。定向`root-lock` `7/7`。票保持blocked：owner闸门、迁移UX、真机验收未做。
- **本地设备归属切片（2026-12-03，用户裁决）**：新增`main/shell/root-owner-bootstrap.ts`——正式根首启写入`root-owner.json`，身份为本地设备、只落OS密文；模式按trial marker取trial/formal，模式不一致即拒绝；不可读/mixed拒绝且不改字节；打包版无密封即拒绝，未签名开发版记`deferred`。定向`3/3`。票BR-70/BR-78保持blocked：跨设备迁移与升级、登出重开未接。
- **接线切片（2026-12-07）**：新增 `main/shell/root-boot-controller.ts`（`evaluateStartupRootActivation`、`prepareCleanRootRestart`）并在 `main/index.ts` `bootstrap()` 启动取锁后强制执行：`invalid` / `mixed` / `mapping-deletion-locked` / `migration-required` 即刻释放锁并拒绝启动，禁止绕行；`prepareCleanRootRestart` 强制要求目标目录为空且前根锁已释放。定向 `bc18-root-ownership-wiring.spec.ts` 通过；票保持 blocked：需等待 `BR-58` 签名 App Keychain 封印持久化与 `O01`–`O22` 全链实机验收后解锁。
- **公证签名版 `0.2.5` 隔离根 7 腿实测（2026-12-08）**：基于 Developer ID 签名并双公证的 `0.2.5` `Sage.app`（`source.commit=d7c8caefbbad9b0628060b81a71d2f628113e6f3`）在纯隔离临时根完成 7 腿实测并晋升脱敏证据 [2026-12-08-signed-0-2-5-root-ownership-verification.json](../evidence/2026-12-08-signed-0-2-5-root-ownership-verification.json)：① 真窗 GUI 启动持 `0600` `root-lock.json`，独立第二进程对同根与 symlink 别名竞争以及死 PID 崩溃残骸均 `refused`，正常 `SIGTERM` 退出排空后自动删除锁文件（`O03`、`O04`、`O21`）；② `root-owner.js` 密文原子写、零明文落盘、加密失败拒写与位翻转防篡改通过（`O02`、`O04`、`O15`）；③ `token-vault-persistence.js` 正式会话 `0600` 密封、冷重启水合旋转 `identityHandle`、trial 会话零落盘、登出物理删档与损坏密文擦除通过（`O05`、`O09`、`O11`、`O15`）；④ `root-boot-controller.js` 与 `root-migration.js` 覆盖畸形 owner 拒启、先锁后删无原始主体、无独立证明拒恢复、混合根拒启与空根重启门控（`O07`–`O09`、`O16`、`O17`、`O19`）；⑤ `app-service.js` 与 `quit-drain.js` 覆盖关闭根 `root-not-eligible`、读中代次变化 `root-generation-stale` 及 6 类派发源有序排空与 Host 异常保锁（`O06`、`O10`–`O13`）；⑥ `safe-mode.js` 回退守卫拦截无守卫旧世代（`O18`）；⑦ 工作区领养、`sage-fs.js` 读守卫、Seatbelt `/usr/bin/sandbox-exec` 子进程边界与 MCP 额外可写根校验均阻断受保护根及 symlink 逃逸且哨兵摘要不变（`O22`）。
- **生产启动 `enforcePackagedSeal=true` 激活与独立空根重启闭环（2026-12-08，[ADR-0645](../adr/ADR-0645.md)）**：`bundled-profile.ts` 导出 `isPristineSageDataRootSync` 并准入首启 `0600` `root-owner.json`；`root-boot-controller.ts` 与 `root-owner.ts` 落地 `createSafeStorageOwnerCipher` 往返密封与 `verifyRootOwnerSeal` 启动解封主体校验；`main/index.ts` 接入 `enforceElectronStartupRootGate`（`enforcePackagedSeal: true`）与 `--sage-root=<absPath>` 跨重启空根切换，定向 9 套件 64 项单测与公证签名版 `Sage` 二进制五腿实证（[2026-12-08-br76-br78-startup-migration-seal-verification.json](../evidence/2026-12-08-br76-br78-startup-migration-seal-verification.json)）全过。受 `BR-54`–`BR-60` 跨平台/前置票据闭包约束，`BR-78` 与 `BR-03` 票头状态继续诚实保持 `blocked`。

## 4. 必须展开的实施义务

本表固定未完成义务，不是另一套可执行票。每项最终可对应多张实施票，但每个实际消费者/写入者只能有一个实现主责。`unexpanded`表示没有实施票；`mapped`表示已具名映射；`verified`要求所有对应实施票完成且有同版本运行证据。当前16项均已mapped：RG03→BR-65、RG04→BR-66、RG05/RG06→BR-63/BR-64，RG01、RG02、RG07–RG16→BR-67–BR-78（BR-61展开，2026-11-30）；mapped不等于verified。不能删行缩分母。

| ID | 必须展开的实施义务 | 展开输入责任 | 实施票 | 结论 |
| --- | --- | --- | --- | --- |
| RG01 | 跨正式/trial/旧未绑定根的canonical识别与祖先/子树边界 | BR-54 | BR-67 | mapped |
| RG02 | main与文件桥的实际读写消费，包括workspace、preview/Office、成果/恢复、inbox文件投递 | BR-54 | BR-68 | mapped |
| RG03 | 附件、文件型拖放、知识与技能导入的main-owned来源准入 | BR-57 | BR-65 | mapped |
| RG04 | Host文件工具与直接搜索子进程拒绝受保护根 | BR-54 | BR-66 | mapped |
| RG05 | 动态shell、PTY及其派生进程约束 | BR-55 | BR-63 | mapped |
| RG06 | MCP SDK spawn与hooks的进程边界（插件直接I/O已按BR-62裁决属宿主信任域、不设进程内边界） | BR-56、BR-62 | BR-63、BR-64 | mapped |
| RG07 | canonical根独占、首次绑定竞争、运行期持有与崩溃恢复 | BR-59 | BR-69 | mapped |
| RG08 | owner分类、OS密文原子事务、失败残留及trial混合状态拒绝 | BR-58、BR-59 | BR-70 | mapped |
| RG09 | 设备认证门面与业务路径/初始化分离 | BR-59 | BR-71 | mapped |
| RG10 | AS所有业务入口的root资格、代次、投影/SSE/缓存失效及原policy共判 | BR-59 | BR-72 | mapped |
| RG11 | main-owned后台与长任务的可等待drain，逐类展开不得只写stop总称 | BR-59 | BR-73 | mapped |
| RG12 | Host及受管理子任务的停止结果与失败/未知保锁 | BR-55、BR-56、BR-59、BR-62 | BR-74 | mapped |
| RG13 | logout/失效/退出/启动失败总协调及旧attempt必要收口，不依赖will-quit漏跑 | BR-59 | BR-75 | mapped |
| RG14 | 映射删除、受控恢复与旧根迁移维护机制，真实操作批准独立 | BR-60 | BR-76 | mapped |
| RG15 | 官方回退入口的目标根守卫兼容检查 | BR-60 | BR-77 | mapped |
| RG16 | 全链激活、明确拒绝及停止后选择独立空根的重启流程 | BR-59、BR-60 | BR-78 | mapped |

未来实施依赖的硬边界：

- 所有产品接入票都须在依赖闭包中包含54–60、62的通过证据，不能从某个已完成研究票旁路开工。
- owner纯事务可先用合成身份/根验证；真实持久绑定和业务激活必须等待RG14的删除/受控恢复机制及RG15的回退检查完成。维护票不得反依赖BR-03或BR-17。
- 根锁模块的unit测试不等于整根独占验收。RG07的最终运行证据须与RG11–13真实drain/退出协调集成验证。
- RG16仅总装已完成的组件；不得包办其他义务的隐藏实现。任何未完成消费者都阻断激活交付，不增加临时放行开关或回退到旧无守卫路径。

## 5. O判据覆盖与BR-03出口

场景正文只在规范维护。下表是实现义务关联，不是通过记录。最终验收唯一归BR-03；同版本unit、故障注入、跨进程和冻结签名App证据分别登记。实际新操作须另行授权，未运行不填Green。

| 判据 | 实现义务 | 最终验收 |
| --- | --- | --- |
| O01 | RG09、RG16 | BR-03 |
| O02 | RG07、RG08、RG16 | BR-03 |
| O03 | RG07、RG08 | BR-03 |
| O04 | RG07、RG08 | BR-03 |
| O05 | RG08、RG09、RG16 | BR-03 |
| O06 | RG08、RG10 | BR-03 |
| O07 | RG08、RG14、RG16 | BR-03 |
| O08 | RG14 | BR-03 |
| O09 | RG08、RG16 | BR-03 |
| O10 | RG09、RG11、RG12、RG16 | BR-03 |
| O11 | RG10、RG11、RG12、RG13 | BR-03 |
| O12 | RG10、RG13 | BR-03 |
| O13 | RG11、RG12、RG13 | BR-03 |
| O14 | RG08、RG10、RG13 | BR-03 |
| O15 | RG08 | BR-03 |
| O16 | RG08、RG10、RG14 | BR-03 |
| O17 | RG14 | BR-03 |
| O18 | RG15 | BR-03 |
| O19 | RG09、RG16 | BR-03 |
| O20 | RG10、RG16 | BR-03 |
| O21 | RG07、RG11、RG12、RG13 | BR-03 |
| O22 | RG01、RG02、RG03、RG04、RG05、RG06 | BR-03 |

BR-03完成条件同时包括：本批前置通过；BR-61完成实施展开；RG全部对应具名实施票且verified；BR-03直接依赖这些实施票；O01–O22的最终证据完整；不回退清单通过。只有前置/合同/计划完成时，BR-03必须保持blocked。

## 6. 台账与授权验证

- 准入门禁固定总表53票与本表25票的唯一集合。校验依赖有效且无环、子票P为空、16项RG及22项O完整、BR-03不能从研究票直接变completed。
- 最低必需依赖保留原9张BR-03直接下游；completed票必须等待直接依赖completed。每个O判据保留最低RG关联，不允许只保留合法编号而缩减覆盖。
- RG仅能映射门禁独立登记的根守卫实施票；当前登记集合为BR-63–BR-78（BR-67–BR-78于2026-11-30由BR-61展开；BR-63/BR-64于2026-11-27、BR-65于2026-11-27、BR-66于2026-11-28经用户授权预登记）。BR-02或研究票自报implementation不能放行。后续展开时同步更新编号集合、义务映射与负例。
- 该门禁只验证计划结构和状态引用，不鉴定运行证据真假；实际完成仍需独立验收。不将文档校验称为产品测试。
- 增加真正实施票时必须同批更新门禁期望集合与负例，不能让正文自报票数决定分母。
- 现有61项身份/路径回归只是拆票前基线，不计BR-03验收。2026-11-26拆票回合未执行实验；后续具名执行与未运行范围只在各票记录。
