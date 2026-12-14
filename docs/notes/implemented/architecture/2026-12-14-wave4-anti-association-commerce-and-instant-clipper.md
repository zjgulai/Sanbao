# Wave 4 多店铺物理隔离防关联与只读冻结、零 LLM 即时测算器及磁吸对话框与下载嗅探低摩擦取数

- 关联 ADR：[ADR-0669](../../../adr/ADR-0669.md)
- 日期：2026-12-14

## Problem

在 Wave 1~3（[ADR-0666](../../../adr/ADR-0666.md)、[ADR-0667](../../../adr/ADR-0667.md)、[ADR-0668](../../../adr/ADR-0668.md)）交付零信任底座、双 SQLite 事实账本与公式血缘锁之后，跨境商业化 GA 剩下的结构性风险集中在「卖家账号安全」与「人工取数摩擦」两端，共四项：

1. **多店铺关联封号不可逆**：卖家同时运营多平台多站点店铺。若多个店铺共用同一浏览器分区或同一出口 IP，平台风控可判定关联并批量封店。既有实现只在单一分区里切换账号，Cookie、`localStorage` 与代理凭证明文共存；代理离线时若回退直连，等于用本机 IP 裸连平台。缺的是分区级物理隔离与「代理离线即断网」的确定性保证。
2. **一次误点击即真金白银损失**：经营助手若能点击卖家后台的写按钮（改预算、改价、删 listing、退款），或从主进程发变更类 HTTP，误操作不可回滚。与此同时，Passkey / WebAuthn 登录要求保留真实用户手势与同分区导航，否则凭证作废。「默认只读」与「能正常登录」必须在同一层同时成立。
3. **利润测算不可复现**：判断一个 SKU 能否加广告需要合成体积重、计费重、欧英 VAT 剥离、佣金、FBA、头程、退货损耗与汇率。交给大模型口算会产生不可复现误差，且断网即不可用。
4. **入库摩擦**：原生对话框不磁吸当前事项工作区；卖家要自己从 `~/Downloads` 找平台报表再拖入；`~/Downloads` 同时是隐私最高危目录，无差别预读会把买家 PII 送进模型上下文。

## Decision

1. **`SAGE-W4-01` 物理分区 + 零明文代理金库 + 断网熔断**：
   - 生产环境默认采用 Electron `session.fromPartition` 真实分区驱动（`apps/sage-shell/src/main/commerce/store-electron-partition.ts`），内存驱动移至 `test/support` 仅作显式测试注入。每个店铺绑定独立且不可变的 `persist:sage_store_<storeId>` 物理分区。
   - `main/commerce/store-partition-vault.ts`：`dedicatedProxyUrl` 中的 `user:pass` 明文即时剥离并密封存入主进程安全金库（`proxy_store_<storeId>`）；`commerce/stores.json` 磁盘落盘与接口传输时仅含无凭证的代理规则。支持真实的 `removeStore` 注销动作。
   - `main/shell/store-proxy-killswitch.ts`：专属代理经 Chromium 官方文档规范写入 `proxyBypassRules: '<-loopback>'`（显式减去隐式环回与保留网段绕行规则），每次设置代理规则后调用 `ses.closeAllConnections()` 彻底切断旧连接池复用。TCP 探活失败、直接直连绕行或解析异常时立即触发断网黑洞（`http://0.0.0.0:1`），通过 `webRequest.onBeforeRequest` 取消全部请求并回送中文安全提示。
2. **`SAGE-W4-02` 导航守卫与只读冻结**：
   - `main/shell/commerce-write-freeze.ts`：`evaluateSellerPartitionNavigation` 仅允许同分区同源的用户顶层导航，严禁任何非主框架或弹窗跳出；`CommerceWriteFreezeGuard` 默认处于 `STRICT_READONLY` 模式，100% 拦截脚本（`isTrusted === false`）与高风险破坏性写操作。在主进程侧拦截变更类 HTTP，并对每个拦截事实以 `ERR_SELLER_WRITE_FROZEN` 记录入 `ledger-v1.sqlite3`。
   - `main/commerce/store-data-refresh-pipeline.ts`：只读刷新管线要求 `SESSION_ACTIVE`。订单 CSV 经 `scrubCsvBuyerPii` 严格清洗买家个人信息；产物以 `0600` 原子落盘并输出整数分对账与 90% 库存锁定断言。
3. **`SAGE-W4-03` 离线即时测算与独立浮动窗口**：
   - `product/commerce/instant-clipper-calc.ts` 与 `instant-clipper-parse.ts`：纯数学离线计算，剥离欧英 VAT，按含 COGS 的到手成本推导目标拿货价（保留 `fba*r` 必须项）；快照 DTO 统一收敛于 `appservice/contracts.ts`。
   - `main/shell/matter-clipper-window.ts` 与 `product/app/desktop/windows/standalone-clipper-window.tsx`：提供可编辑输入与实时重算的 HUD 测算窗口，通过全局唯一的 `Alt+Space` 快捷键受控唤起，并在退出时定向释放。
4. **`SAGE-W4-04` 磁吸对话框与前台下载嗅探**：
   - `main/source/magnetic-dialog.ts`：仅在当前事项存在合法工作区绝对路径时磁吸注入 `defaultPath`。
   - `main/workspace/downloads-intake.ts` 与 `downloads-report-sniffer.ts`：识别阶段只读取文件元数据（`readdirSync` + `lstatSync`），文件内容 0 读取；仅对前台活跃事项签发绑定范围的高熵单次令牌（Token）。用户在 `desktop-composer.tsx` 挂载的 `DownloadsReportSnifferPill` 明确点击后，主进程重验文件设备与 inode 指纹及上下文代次，脱敏清洗后以 `0600` 原子导入事项 artifacts。
5. **C06 路由与端到端闭环**：
   - 路由矩阵严格单调递增至 105 个有效路径（新增 `POST /.sage/commerce/stores`、`GET /.sage/matter/intake/scan` 与 `POST /.sage/matter/intake/write`）。
   - 主进程 `main/index.ts` 接入真实组件与清理逻辑，维持行数预算（1697 行），注册窗口进主进程 caller-gate 白名单。

## Alternatives considered

- 保持测试用内存 partition 驱动：否决。未调用真正的 Chromium session 不能保证物理隔离。
- 将入库接口降级为低特权外部链接或宽松的 local-system：否决。事项文件的读取必须完整走完 projection-read 与 session-core 身份、范围及代次校验链。
- 允许用户从前端传入计算好的快照金额：否决。所有毛利率与目标成本必须由主进程根据原文独立重算，杜绝数据伪造。

## Consequences

- 正面：全部新建模块单文件均在 380 行预算之内，受保护基座文件 0 diff；W4 涉及的 4 个自动化用例文件全部通过，包括正规 `pnpm test:electron` 实跑的 Chromium 物理分区隔离与代理黑洞断流验证。
- 约束：代理探活与黑洞规则仅拦截主进程发起的直接请求，不代表物理出口 IP 的终极免关联保证，真实跨国环境依然必须依赖真实的专用代理网络与物理机合规环境。
