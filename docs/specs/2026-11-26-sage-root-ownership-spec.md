---
title: BR-02 数据根归属与跨主体访问正式设计
doc_type: architecture
module: security
topic: root-ownership-br02
status: stable
created: 2026-11-26
updated: 2026-12-15
owner: self
source: human+ai
---

# BR-02 · 数据根归属与跨主体访问设计

- 状态：**设计已签认，未实现**。用户于2026-11-26签认本设计；BR-02仅设计完成，不证明本机数据已按账号隔离。
- 决策：[ADR-0543](../adr/ADR-0543.md)；理由：[Note](../notes/proposed/architecture/2026-11-26-sage-root-ownership.md)。上位边界：[ADR-0542 D6](../adr/ADR-0542.md)、[ADR-0164](../adr/ADR-0164.md)、[身份契约](2026-11-25-account-identity-contract.md)。
- 执行归属：[BR-02／BR-03票据](../plans/2026-11-26-billing-accounts-desktop-reuse-tickets.md)；授权边界：`R0 loop`（已归档）。
- 源码核查基线：`5b71060ab8110732565065ef7eba7a7d024d05c2`。本轮只读产品源码，不读取用户数据根或凭据，不启动App、IdP或模型。
- 签认源稿SHA-256：`2ea4a56c86d9688aee61aa110387d7b34818771ac0c2a91090fa1f636e93cae9`。BR-01的63/63 quick结果不是本设计的运行证明。BR-03仍需另行实施授权；loop保持停止。

## 1. 问题与设计目标

Q12已决定：退出A后登录B，B不能通过Sage读取或执行A数据根中的本地业务；旧未绑定根不得按首次登录自动认领。账号统一不改变本地policy，不把商务成员关系当本机权限。

本设计在现有Native OIDC、Application Service和本机数据根之上增加**单根归属前置检查**。不创建身份服务、不做云同步、不实现多账号热切换、不改业务事件的主体字段。

### 安全边界

- 保护Sage受控入口、投影、缓存、后台调度及其管理的执行链，防止登录另一Sage账号后自动复用原业务根。
- 不声称抵御可修改应用二进制、删除保护文件或直接读磁盘的同一OS用户／管理员。本机文件现有访问权限不是按Sage账号加密隔离。
- 绑定只证明“允许该主体继续接受本机policy检查”，不授予role/grant，不替代任务审批、版本或能力准入。
- 外部工作区文件仍受原OS权限与显式目录授权约束。新账号在另一空根手工选择同一普通工作文件夹，不构成云共享，也不证明该文件内容有账号级隔离。**此例外不包含任何Sage正式根、trial根、旧未绑定根及其内部文件**；普通目录授权不能覆盖数据根守卫。选择父目录、子目录、symlink或通过文件/搜索/导入/工具路径进入受保护根，同样必须拒绝。产品说明必须明确该限制。
- 防止已删除绑定复活的保证只覆盖Sage受控恢复流程。外部工具在同机回滚整个目录及保护元数据，可能与正常重启无法区分，不在本期保证内；本设计不声称具有根外防回滚见证。
- 本期不增加离线受保护读取例外；旧凭证、旧owner记录和历史回执均不能替代新鲜身份。

## 2. 已核实的现状

| 当前事实 | 源码依据 | 设计影响 |
| --- | --- | --- |
| `SAGE_ROOT`或设备默认路径决定根，和登录人无关；Electron sessionData/logs也在该根 | [paths.ts](../../apps/sage-shell/src/profile/paths.ts) `resolveSagePaths:160–188` | 不能用“目录不变”推定同一用户；锁定态不能加载旧Chromium缓存 |
| Host先于vault和登录窗口启动；启动阶段还有profile协调、policy协调和后台组装 | [index.ts](../../apps/sage-shell/src/main/index.ts) `main:168–194`、`1096`、`1126–1138`、`bootstrap:1621–1666` | owner检查必须前置，不能只放到登录后的页面查询 |
| registry在内存Map中把精确issuer+subject映射为随机handle，重启无持久映射 | [identity-registry.ts](../../apps/sage-shell/src/main/authority/identity-registry.ts) `26–47` | identityHandle不是持久owner键 |
| vault仅内存；登录、刷新会替换sessionRef和epoch | [token-vault.ts](../../apps/sage-shell/src/main/authority/token-vault.ts) `94–169` | sessionRef/lease只能用于运行代次，不保存成root owner |
| policy的instance-operator将文件声明角色赋给当前已验证identityHandle | [organization-policy.ts](../../apps/sage-shell/src/main/authority/organization-policy.ts) `251–274` | 保留policy求值，但在它前面加owner检查；仅policy存在不证明A/B归属 |
| logout等待撤销后才清活动上下文和vault；撤销实现有5秒超时并捕获错误 | [app-service.ts](../../apps/sage-shell/src/main/app-service.ts) `1538–1559`；[oidc-adapter.ts](../../apps/sage-shell/src/main/authority/oidc-adapter.ts) `377–395` | 不是无限挂起缺陷；目标是先失效本地访问，再等待有界远端撤销 |
| trial依赖marker、构建开关和独立trial policy，不自动选择另一根 | [trial-root-marker.ts](../../apps/sage-shell/src/profile/trial-root-marker.ts)、[trial-mode.ts](../../apps/sage-shell/src/main/authority/trial-mode.ts) `160–166`、`420–514` | 保留受支持trial；绝不以试用身份接管正式根 |

所查启动、登录链和现有registry未提供可复用的持久root-owner映射。它是BR-03必须新增的最小本地记录，不是已有能力。现有identity/session失效检查提供部分隔离，应继续复用，不能拆掉重写。

## 3. 已签认方案：单根绑定＋分离的启动界面

### 3.1 拟新增的最小持久事实

下列名称与字段属于已签认的目标设计，不是已存在的配置或可执行API。

- 每个已绑定正式根使用随机 `rootRef`。不由目录、邮箱、subject、BillingAccount或sessionRef计算。
- 根内一份 `identity/root-owner.v1` 是本机归属记录的唯一持久事实。外层只存schema与完整密文；密文中的payload包含 `rootRef`、`revision`、精确 `issuer`/`subject`、`state`、绑定原因（新空根／经批准的旧根迁移）和时间。
- payload通过Electron main的OS-backed加密能力保护。它属于**可删除identity mapping**，不属于BusinessMatter、AuthorityEvidence、组织policy或业务数据库。不持久化token、refresh token、sessionRef、完整claims、姓名或邮箱。
- 运行时解密后精确比较已验签的issuer+subject。新会话继续由原registry生成临时identityHandle；不强制把临时handle改成跨重启稳定值。
- `rootRef`只是映射记录身份，不是scoped subjectRef或授权凭据。禁止把它当role/grant，也不进入普通日志、artifact或业务事件。
- 不复制映射到业务备份／诊断包／renderer。迁移备份是否包含密文必须单独记录，不假定“加密就可无限备份”。

**库与平台依据**：沿用已安装Electron，优先使用其safeStorage能力，不添加新加密库或Keychain命令脚本。当前Electron类型含同步及异步方法；官方[43.4文档](https://github.com/electron/electron/blob/v43.4.0/docs/api/safe-storage.md)说明macOS使用Keychain。此文档邻近当前43.3 pin，不替代同版本实测。BR-03必须在实际签名包中验证可用性、重启、升级和拒绝访问；不可用即停，不降为明文，不改pin求可用。平台后端如`basic_text`不符合此设计，不得放行。safeStorage只负责密文能力，不证明本设计已具备完整防篡改或防回滚能力。

### 3.2 文件与并发不变量

1. 复用现有动态路径解析、0700根／0600文件、symlink拒绝和原子写习惯；读写后重新核对canonical root与记录类型。
2. owner不存在时，先分类根。只有目标目录不存在，或在独占控制下确认真正为空，才算新空根。存在profile、policy、业务文件、未知内容或任何初始化残留，均不得按新根自动初始化。
3. 每次根激活都必须先取得该canonical root的独占权，包括新空根、已绑定根和受支持trial根；独占权持续至Host、受管理子任务、后台服务及必要收口写入全部停止。第二进程即使同A登录也拒绝激活。首次绑定还须在同一独占期内确认空根与落owner；失败、崩溃、残留临时文件转为待恢复，不得自动删除残留后重试认领。
4. 首次绑定先成功写归属记录，再物化profile/启动Host。写入失败不得开始业务；owner已落但profile未完时，同owner可续作物化，不重新绑定。
5. 记录缺失、畸形、密文不可解、未知schema、相互矛盾的trial/正式marker一律锁定。不得把“读不了”降为“没有owner”。
6. 修改身份不能覆写原owner。重新绑定不是普通设置动作；本期只允许切回原身份，或关闭原根后选择独立新空根。

并发锁的具体平台载体属于BR-03实施前置验证。锁必须绑定根而非session，不能在vault清空或窗口关闭时提前释放；进程崩溃后的重获须确认旧进程树和写入者已停止，不能只凭PID文件缺失或超时判空闲。不得仅凭UI单窗口或开发态可绕过的单实例锁宣称消除了跨进程竞态。

目录/文件准入还须在实际解析后的路径上核查受保护数据根边界，包括拟进入路径的祖先及获准目录内将被遍历的子树。已识别为Sage数据根的目录禁止作为普通工作区或资料导入源；父目录遍历必须排除这些子树，不能由父目录授权继承放行。归属不明或边界读失败就拒绝相关访问。BR-03必须枚举可绕过目录选择器的所有文件/工具通道并提供消费端负例；不能确认约束可执行则停票，不宣称仅靠UI选择检查已经完成隔离。

### 3.3 启动顺序

目标顺序：设备级启动界面 → 认证 → 根分类/owner核验 → 现有policy与profile协调 → Host/业务存储/后台服务 → 正式窗口。

- 启动界面复用现有Native OIDC、FramePolicy、登录/退出和非敏感诊断，不创建另一登录系统或允许renderer直读owner文件。
- 它使用与候选业务根分离的设备级Electron会话目录。路径由OS app-data位置推导；其内容仅允许登录前UI缓存和无业务正文的诊断。不得复用A根的sessionData、日志或恢复的业务页面。
- owner未确认前，可以读取路径类型、trial marker、归属记录等有界元数据。不得加载业务索引、任务正文、凭据、已有Host profile或通过“诊断”显示A的数据。
- `ensureSageDirectoriesSync`、boot记录、policy reconcile、profile/generation协调、Host启动、automation、inbox poller、notification/domain组装等现有启动动作逐项分为“安全设备初始化”与“业务根激活后”。未经证明无副作用的项全部放后者。
- 现有`main()`需分离认证门面与业务运行时装配。只搬动既有构造接缝，不写第二套Host/任务执行器。BR-03前必须补启动副作用清单；无法做到最小分离则停票拆分，不把巨大重构藏进守卫。
- 不支持同进程热切换两个业务根。显式选择新根后退出/重新启动；既有根会话和进程树未停止时不启动下一根。

## 4. 四类数据根与状态转换

根分类与登录状态正交，不以“登录成功”直接得出业务可读。

| 根分类 | 允许动作 | 拒绝／保持 |
| --- | --- | --- |
| 新空根 | 设备根归属：未登录可绑定本地设备 owner、物化设备 profile 并启动设备级 Host；账号登录层：验证A后可进入已认证业务（仍须原policy） | 未登录不得生成账号会话、凭据、业务配置或已认证业务状态；取消无业务初始化；旧未绑定根不自动认领；非空竞态不认领 |
| A已绑定根 | 同issuer+subject的新鲜A认证后解锁，仍须原policy批准 | B、无身份、撤销、过期锁定；不显示A内容，不自动转trial |
| 旧未绑定根 | 保留全部原数据；进入迁移说明/取消/选择另一新空根 | 首次登录、同OS用户、显示名或本地policy均不能单独证明是A |
| 受支持trial根 | 原trial构建/开关、marker、policy有效时进入原有试用范围 | 不能作为正式账号业务根；正式登录不继承trial数据；混合marker锁定 |

派生运行状态：`locked`、`binding-pending`、`open`、`draining`、`migration-required`、`unavailable`。这些只是设计术语，最终错误码在BR-03集中定义，不在此提前新建API。

- `locked → binding-pending → open`：仅新空根显式绑定成功；取消保持locked。
- `locked → open`：已绑定根只接受原owner新鲜认证及policy；refresh不改变owner记录。
- `open → draining → locked`：退出、失效、换主体、需要改根。`draining`不接受新业务请求。
- `migration-required → open`：只能经独立签认的旧根迁移程序；本期默认不自动发生。
- 解密失败/路径冲突/未知schema进入unavailable；不自修或重建owner。

## 5. 退出、刷新与在途操作

### 5.1 本地先失效

1. 收到logout或身份失效，在同一main同步状态转换中捕获仅供本次撤销的refresh token、关闭根访问门、提升访问代次、invalidate活动上下文和投影读资格，再清空vault会话。此转换不得等待网络；受控renderer随即清业务展示及缓存，不显示上一账号名、任务、最近项或预览。
2. 本地失效后**立即启动**取消请求及drain：停止automation/timer/inbox和新任务派发，取消可取消的读取、刷新及网络请求，并停止本根Host和受管理子任务。不能取消的旧回包按旧代次丢弃。只撤销renderer访问不够。
3. 远端撤销在本地失效后独立执行，沿用5秒上限；它不得阻塞或推迟第2步，也不负责决定本地是否锁定。失败仍保持signed-out，完成后释放捕获的token引用。
4. 已送达工具或网络副作用可能已发生，不能承诺撤销。停止期间只允许现有机制记录该旧attempt的最小“已知/结果未知”收口事实，不允许新业务写入或重新派发；该内部收口不向新主体投影，不携原始身份。无法确认收口时保留unknown，禁止自动重试。
5. 只有Host、受管理子任务、后台服务及收口写入全部停止后才释放根独占权。停止超时保持锁定，提示受控恢复/重新启动；不能因刷新token已撤销或窗口已关闭就宣布根已静止。
6. 未确认原根停止并释放独占权前，不打开另一业务根，也不把旧上下文绑定给B。不得用B的权限完成A任务。

### 5.2 刷新与账号切换

- 复用现有single-flight与lease CAS。refresh必须保持同一issuer+subject；成功后只更新会话代次，不重写owner。
- 旧refresh失败不能清除新的有效会话，旧成功不能覆盖退出或新登录。
- 同一主体新session仍需重新取得root访问资格和policy事实；持久owner不缓存已允许的操作。
- Native认证成功但根属于A时，B可以看到不含A信息的受限登录状态，但不能打开业务根。只提供退出B、切回原账号或选择独立空根。
- 商务建档缺失不是本机owner不匹配。它归BR-53；不能因Django不可达把本地owner改成临时账号，也不能用BillingAccount作为根owner。

## 6. 旧根迁移、试用与恢复

### 6.1 旧未绑定根

不能证明旧数据归属时，“禁止自动接管”和“旧用户无感升级”无法同时满足。已签认选择前者：保留数据、阻止新版本开放该根，提供清楚的迁移等待说明和另一空根入口，不声称原用户已通过认证就必然拥有旧根。

显式迁移必须单独签认：确定该根的合法保管人、目标已验证主体、精确目录与备份；不以第一位登录者自行勾选同意作为唯一证据。实施时在隔离副本做清单/摘要核对和可恢复绑定，原业务文件保持不变。缺少可核验依据时保持migration-required；不新增后门、自动推断、删除或重置。

本轮不迁移任何现有用户根。是否允许某一旧根的人工归属签认是后续具名维护操作，不由loop自动批准。

### 6.2 trial

保留当前受支持的开发态或trial-build路径，不扩大正式包的trial开关。trial marker和policy仍是唯一试用事实。真实账号不能把带trial marker的根当正式根；试用数据升级为正式数据需要独立导出/迁移方案，本期不做。owner缺失或失效不是trial许可。

### 6.3 账号删除与保留

- logout删除会话，不删除归属映射，便于A重新认证后访问。
- 账号disabled/revoked立即锁定；持久绑定不能维持在线授权。
- 本地“移除身份”与云账号删除不是同一操作。普通logout或注册新账号不清owner、不释放数据根给B。
- 映射保留目的仅为阻止跨主体接管；已签认的期限为根绑定关系存续期间，而不是任意固定天数。此签认只批准该retention设计；持久化真实映射仍须BR-03实施授权、平台验证及本节删除/恢复机制成立。
- 获准删除映射时，应先形成不含原始主体的锁定记录，使该非空根不退回“可自动认领”状态，再按批准程序清除密文映射；业务原文不在云删除射程。该根内锁定记录不具有抵御整根外部回滚的能力。
- **Sage受控恢复**必须先进入锁定维护态，并持有目标根独占权；备份中的owner、revision或“已绑定”状态只能作为历史输入，不能直接用于恢复访问。无法取得独立、获准的归属和删除/恢复核对结果时拒绝绑定恢复；不得把owner复原后普通登录解锁当作恢复程序。
- 同机外部整根回滚会同时回滚owner和根内锁定记录，可能与合法重启无法区分，明确不在本期防复活保证内。如果将来要求覆盖它，必须先另行设计不随根回滚的见证及其隐私/保留机制；本期不伪称已具备全设备删除传播。

### 6.4 换机与代码回退

- 复制业务根不转移登录身份。新机器无法解密时保持锁定，禁止把失败当新空根。自动换机恢复不在首批范围。
- 正常更新必须保持rootRef与绑定，并实测相同签名身份下的加密读取；签名或Keychain变化不能触发自动重绑。
- 受支持回退只能回到理解归属记录和同等守卫的版本。版本提示字段本身不能约束旧二进制；不得宣称放一个marker就能阻止所有历史版本读取。
- 不具备归属守卫的旧版不纳入受支持回退。官方回退流程须拒绝该目标；无法建立这个检查时BR-03不能交付。用户主动运行旧二进制或直接访问文件不在本期应用层保护承诺内。
- 回退不撤销已发生副作用，不改写业务事件或丢弃成果；BR-17仍负责实际带数据演练。

## 7. 最小接缝与BR-03准入

| 位置 | 复用内容 | 必要新增／变化 |
| --- | --- | --- |
| `profile/paths.ts`及bootstrap | canonical路径、目录隔离、文件权限 | 启动界面路径与业务根激活分离；不在owner检查前初始化业务根 |
| `identity-registry.ts`、OIDC adapter、vault | 标准登录、精确主体、临时handle与CAS | 本机owner映射读写及匹配结果；不改IdP、不持久化token |
| Application Service、projection-read-policy | 现有读写准入、读前/读后校验 | 在所有业务入口前共用root访问资格，并绑定代次；public/bootstrap面显式枚举 |
| Host、scheduler、inbox、domain生命周期 | 既有start/stop/attempt收口 | root激活后启动；登出先锁定再drain，缺少stop证明则不切根 |
| 现有安全文件写法 | 有界读取、独占、原子写与symlink拒绝 | owner密文和新空根绑定事务；没有现成持久映射，需最小新模块 |

BR-03开工前先完成入口与后台生命周期枚举、同pin安全存储实测、数据根独占方案，并落实本设计已签认的retention边界。具体旧根迁移仍需逐次具名归属签认，本设计不代签。若这些工作超过原票允许范围，拆出有明确结果的前置票；不以“已签设计”授权无边界启动重构。

## 8. 设计判据与后续Red/Green矩阵

以下全是**待执行判据**，不是本轮测试通过记录。

| ID | 场景 | 期望结果 |
| --- | --- | --- |
| O01 | 新空根未登录／取消绑定 | 设备根归属层：新空根未登录可绑定本地设备 owner、物化设备 profile 并启动设备级 Host，但不得生成账号会话、凭据或已认证业务状态；旧未绑定根取消绑定不生成 owner、profile 或业务状态，且不启动 Host |
| O02 | 新空根验证A并显式确认 | 一次绑定，后续仍需policy；rootRef随机 |
| O03 | 两进程同时首次绑定／路径被替换 | 只有一方提交；另一方拒绝，不能覆写或跟随symlink |
| O04 | 绑定写入/加密失败或进程崩溃 | 不开业务根；残留不视为空根；原数据不变 |
| O05 | A已绑定根→同A新进程登录 | owner精确匹配，临时handle可变，数据不迁移 |
| O06 | A根→B登录／B与A同邮箱显示名 | 认证可成功，业务读写均拒绝；不展示A内容 |
| O07 | owner缺失的非空旧根／畸形记录 | migration-required/unavailable；绝不首次登录认领 |
| O08 | 旧根显式迁移取消／完成／失败 | 取消/失败原文不变；完成需具名签认与备份摘要 |
| O09 | 有效trial／正式包强开trial／混合marker | 仅既有有效trial可运行；其他拒绝，正式账号不继承 |
| O10 | 未登录启动／owner不匹配 | 未登录启动时业务路由、投影与受保护副作用均拒绝（bootstrap 为 signed-out，state/send 返回 identity-* 拒绝），不落盘会话 vault 或业务配置，poller/scheduler 不激活已认证业务；设备级 Host 可运行但无已认证业务能力；owner 不匹配时业务读写均拒绝 |
| O11 | logout且远端撤销慢/失败 | 同步使本地访问失效并立即启动取消/drain；远端撤销不得阻塞这些动作 |
| O12 | logout时读回包/refresh回包到达 | 按代次丢弃；不恢复旧展示、owner或权限 |
| O13 | A任务运行中logout→B登录 | 先锁定并drain；旧效果如实收口为已知/未知，不重派发、不归到B |
| O14 | 同A token refresh／不同subject响应 | 同A重验后继续；不同subject拒绝且不改owner |
| O15 | Keychain拒绝/丢失、篡改密文、未知schema | 无明文降级、无自动重绑、无默认trial |
| O16 | 普通备份/诊断/日志/renderer快照 | 不含原始主体、token、owner密文映射或完整claims |
| O17 | 移除身份后，经Sage受控入口恢复含旧owner的备份 | 先锁定维护态，不直接采用备份owner解锁；无独立归属/删除核对则拒绝；外部整根回滚不在此判据保证内 |
| O18 | 升级后回退无守卫版本／正常同守卫回退 | 官方流程拒绝前者；后者保留待决ID、回执和成果版本 |
| O19 | B选择独立空根 | 原A根不变；新根不自动带入A偏好、凭据、历史目录或任务 |
| O20 | owner匹配但policy缺失/过期 | 仍拒绝受保护动作；owner不授予角色 |
| O21 | 已绑定A根被第二个同A进程打开，或首进程logout尚在drain | 第二进程拒绝激活；独占持续到所有受管理写入者停止；崩溃不凭陈旧锁文件直接认领 |
| O22 | B从独立根选择A正式根、其祖先/子目录或symlink，或通过导入/搜索/工具绕行 | 受保护根不作为普通工作区，父目录授权不放行该子树；消费端拒绝，不能靠UI隐藏 |

必须分别取得unit负例、故障注入、冻结Sage.app冷启动及跨进程证据。仅mock加密/静态状态表不能证明OS密钥可用、Host停止或旧数据可恢复。

> 2026-12-15 判据修订（[ADR-0676](../adr/ADR-0676.md)，用户裁决 A）：`O01`／`O10` 按「设备根归属 vs 账号登录」两层解释。设备根归属允许正式新空根绑定本地设备 owner、物化设备 profile 并启动设备级 Host；账号登录层在未登录时不得生成账号会话、凭据、业务配置或已认证业务能力，业务路由、投影与受保护副作用必须拒绝。其余 O 判据不变。

## 9. 已签认裁决与实施边界

用户于2026-11-26一并签认以下设计取舍：

1. 单根持久映射使用OS-backed加密的可删除最小issuer+subject记录，不持久化会话，不改本地policy。
2. owner核验先于业务Host和后台启动。为此允许将现有启动装配拆成非业务认证门面与业务激活两段，但不新建第二壳或执行器。
3. 旧未绑定根默认保留且锁定；没有具名归属确认不得自动迁移。允许独立新空根，不承诺无感接管旧根。
4. 有效trial保留但不与正式根互相继承。换机恢复、重新绑定和无守卫旧版回退不自动开放。
5. 登出同步失效本地访问，立即启动取消/drain，远端撤销独立且不得阻塞它们；根独占持续至全部受管理写入者停止。已送达外部效果不作撤销承诺。
6. 映射retention以根绑定关系为边界；Sage受控恢复先锁定，不直接相信备份owner。外部整根回滚不在防复活保证内，不凭空制定保留天数或扩大备份范围。
7. 普通工作区授权不得用于访问其他Sage数据根；守卫必须覆盖目录、文件、导入、搜索和工具实际消费路径。

本设计经独立复核和用户签认，BR-02仅设计阶段完成。loop继续保持停止。签认设计不自动授权BR-03、生产数据迁移、读取Keychain、付费调用、提交、推送或发布。
