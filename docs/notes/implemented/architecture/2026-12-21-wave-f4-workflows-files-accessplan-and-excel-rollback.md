---
title: Wave F4：情绪分析与工业审图端到端履约、Store 多部分二进制上传、AccessPlan 六类挂载验签闭环与 Excel 写回字节级回滚
doc_type: architecture
module: sage-shell
topic: wave-f4-workflows-files-accessplan-and-excel-rollback
status: accepted
created: 2026-12-21
updated: 2026-12-21
owner: self
source: human+ai
---

- 关联 ADR：[ADR-0701](../../../adr/ADR-0701.md)
- 日期：2026-12-21

## Problem

在完成 Wave F2 主会话按需技能装载与幂等对账（[ADR-0699](../../../adr/ADR-0699.md)）以及 Wave F3 云端五路商务账本、多计费主体持久化与 Store 报价/取消/验收/申诉核心生命周期（[ADR-0700](../../../adr/ADR-0700.md)）后，桌面端与 `Sage-2.0` 跨仓生产履约及本地工作区可逆写回之间仍需闭合四项收口缺口：

1. **用户情绪分析三档梯度结算、三件套成果落盘与服务端权威 `C6` 律衡复核门控未闭环（`TKT-F4-01`）**：作为 [ADR-0679](../../../adr/ADR-0679.md) D4 指定的第一条端到端 Store 工作流，`user-sentiment-analysis` 需以 `amazon.com` 合成基准标识 `SYN0000101` 完整呈现 `<30 / 30-49 / >=50` 三档评论数阶梯结算读数，并在交付后把 `sentiment-report.md`、`reviews.csv` 与 `topic-coding.csv` 三份成果文件原子物化至当前绑定工作区及 `54 成果` / `16c` 文件树；同时，受 `C6` 律衡门禁（[ADR-0690](../../../adr/ADR-0690.md)）约束的对外草稿在未取得服务端 `reviewed_ready`（或返回 `403 REVIEW_REQUIRED`）前，必须阻断客户端自审绕过、实色禁用复制/导出并提供 `[刷新复核状态]` 重查，且 `A08/A08e` 不得暴露越界的 `查看执行台账` 入口。
2. **工业级内容审核缺主进程二进制多部分图片上传、`file_ids` 前置串联与修订版本门控替换（`TKT-F4-02`）**：按 [ADR-0679](../../../adr/ADR-0679.md) D4 与 [ADR-0700](../../../adr/ADR-0700.md) D3 拆分的独立二进制传输切片，`Sage-2.0` `store_runs.py:415` 强制要求 `content-review` 报价与启动前先经 `POST /api/desktop/store/files` 上传图片并提交 `file_ids`；桌面端需在主进程完成二进制 `multipart/form-data` 上传（校验 `png/jpg/jpeg/webp`、`< 20 MB`、`1..20` 张），打通 `A06b → A05 → A07 → A08/23` 全链路与 `.xlsx` 审核汇总表工作区/`54 成果` 落盘，并在 `23` 改写核对面以 `occurrenceRefs + revisionId` 闭环草稿替换（新 `revisionId` 确认前保持 `状态待核定`）。
3. **`AccessPlan` 真实载荷验签拉取与六类本地资源挂载尚未全量接入主进程（`TKT-F4-03` / 最终 P0 `B-04`）**：[ADR-0687](../../../adr/ADR-0687.md) 确立了 `AccessPlan` 配对协议、差异确认与 `partial_blocked` 契约，但确认执行阶段仍需接通 `/artifacts/<slug>` 真实载荷拉取与规范化 JSON SHA-256 / Ed25519 验签（失败必须 fail-closed 且零空壳文件写入），并在主进程落地全部 6 类挂载器（`skill`、`workflow`、Layer-6 `sage_pack` `knowledge_base`、`.sagepack` `extension`、`expert/DutySlot` `seatId` + `profile-current.json` JSON 解析修复、无密钥 `connector` 预注册），配合 7 维就绪门禁与四态 `AccessReceipt` 回传完成最终 P0 `B-04` 收口。
4. **Excel 写回快照堆栈尚未在零新增路由下接通冲突保护与字节级回滚（`TKT-F4-04` / `B-09` 前半）**：[ADR-0668](../../../adr/ADR-0668.md) 与 [ADR-0691](../../../adr/ADR-0691.md) 建立了公式保护写回前快照与 `16c` 撤销写回堆栈视图基座，但尚需在严守 `106/106` 路由分母的前提下复用既有 `/.sage/excel-diff` 与 `/.sage/excel-diff/confirm`，把 `UndoWritebackStack` 快照列表、单元格/行级差异预览、磁盘外部修改冲突拦截以及 SHA-256 逐字节精确 `.xlsx` 原子回滚端到端打通。

## Decision

1. **用户情绪分析三档结算、三件套成果原子物化与服务端权威 `C6` 律衡复核门控（`TKT-F4-01` / `D1`）**：
   - 以 `amazon.com` 合成基准标识 `SYN0000101` 驱动 `user-sentiment-analysis` 报价与运行，精确消费并渲染 `<30`、`30-49`、`>=50` 三档评论量梯度结算读数。
   - 运行完成后由主进程将 `sentiment-report.md`、`reviews.csv` 与 `topic-coding.csv` 三份交付物原子写入当前绑定的本地工作区目录，并即时同步至 `54 成果` 资产库（[ADR-0521](../../../adr/ADR-0521.md)）与 `16c` 工作区文件树，支持直接预览与复查。
   - 严格执行服务端权威 `C6` 律衡 `reviewed_ready` 草稿门控：当草稿状态不等于 `'reviewed_ready'` 或服务端返回 `403 REVIEW_REQUIRED` 时，`A08e` 实色禁用（solid-disabled）复制与导出按钮并呈现 `[刷新复核状态]` 触发器，彻底杜绝客户端自审绕过（zero self-review bypass），且在 `A08` 与 `A08e` 保持零 `查看执行台账` 入口。
2. **工业级内容审核主进程二进制多部分上传、四步履约串联、`.xlsx` 落盘与 `occurrenceRefs + revisionId` 定位替换（`TKT-F4-02` / `D2`）**：
   - 在主进程 `DesktopStoreClient` 实现 `POST /api/desktop/store/files` 二进制 `multipart/form-data` 单文件请求上传（携带 `purpose='input'`、`file` 二进制体与当前激活的 `X-Billing-Account` 请求头），强制前置校验扩展名/MIME 白名单（`png/jpg/jpeg/webp`）、单文件体积 `< 20 MB` 及单批次数量 `1..20` 张，拿到服务端 `file_ids` 后注入 `store-quote` 与运行创建请求，闭合 `Sage-2.0` `store_runs.py:415` 前置契约。
   - 贯通 `A06b`（选图与预检）→ `A05`（含 `file_ids` 报价确认）→ `A07`（运行态进度）→ `A08/23`（交付与改写核对）完整链路，将交付的 `.xlsx` 审核汇总表原子落盘至绑定工作区并在 `54 成果` 立即可见。
   - 在 `23` 审图改写核对面通过 `[提交定位替换]` 精确绑定 `occurrenceRefs + revisionId` 提交替换草稿；在服务端返回并确认新一代 `revisionId` 之前，界面诚实维持 `状态待核定`，禁止本地先行标绿。
3. **`AccessPlan` 零写入预演、`/artifacts/<slug>` 验签拉取、主进程六类挂载器、七维门禁与四态回执（`TKT-F4-03` / `B-04` / `D3`）**：
   - `AccessPlan` 的 `preview` 阶段严格保持零字节磁盘写入（zero-write dry-run）；仅当用户在「扩展 → 市场」显式 `confirm` 后，主进程经结构化共享接口（`getAccessPlanArtifact` / `ArtifactPullCapableStoreClient`）拉取 `/artifacts/<slug>` 真实载荷，执行规范化 JSON SHA-256 摘要与 Ed25519 签名校验——任何摘要失配、验签失败或网络异常一律 fail-closed 中止该项挂载，绝不写入空占位文件。
   - 在主进程完整接线全部 6 类本地资源挂载器：① `skill` 落盘至 `$SAGE_ROOT/harness/skills/`，与 Wave F2 `loadOnDemandSkillBody`（[ADR-0699](../../../adr/ADR-0699.md)）无缝衔接按需读取；② `workflow` 物化至本地工作流存储；③ `knowledge_base` 以 Layer-6 `sage_pack` 真实知识卡片结构入库（[ADR-0695](../../../adr/ADR-0695.md)）；④ `extension` 调用 `.sagepack` 验签解包管线（[ADR-0670](../../../adr/ADR-0670.md)）并如实回报 `success | pending_restart`；⑤ `expert/DutySlot` 绑定标准 `seatId` 并修复 `profile-current.json` 的合法 JSON 解析与持久化；⑥ `connector` 执行零密钥（secretless）连接器预注册。
   - 维持 7 维独立布尔运行就绪门禁校验：任一必选维度未达标即锁定 `partial_blocked` 并阻断自动化派发，最终经持久化队列回传四态 `AccessReceipt`。
4. **复用既有 `/.sage/excel-diff` 路由暴露 `UndoWritebackStack`、外部修改冲突保护与字节级 `.xlsx` 原子回滚（`TKT-F4-04` / `B-09` / `D4`）**：
   - 零新增路由复用既有 `/.sage/excel-diff` 与 `/.sage/excel-diff/confirm` 本地系统路由，在 `16c` 工作区面板暴露 `UndoWritebackStack` 写回历史快照清单及单元格/行级前后差异预览。
   - 在确认回滚前执行磁盘一致性冲突守卫：比对目标 `.xlsx` 当前磁盘 SHA-256 与写回记录的 `afterSha256`（当 `currentDiskSha256 !== afterSha256` 时判定存在外部手工修改冲突并阻断盲覆盖）。
   - 确认无冲突后通过 `tmp+fsync+rename` 原子恢复写回前快照字节流，强制校验回滚后文件摘要 `sha256_rolled_back === sha256_before` 逐字节精确相等。
5. **路由权威守恒、冻结清单、行数预算、渲染层零 Node 隔离与包体积上限校准（`D5`）**：
   - 死守 `106/106` `sage-route-authority` 路由分母守恒（零新增 IPC 或 `/.sage/*` HTTP 路由），原样保留 `cloud-commerce-session-service.ts` 外链跳转、4 处 `deps.rootEligibility.admit(root.generation)` 根代际准入与 4 处 `if (!sameLease(lease)` 租约守卫。
   - 保持 `docs/specs/2026-11-26-billing-accounts-*.json`、`packaging-sage/product.json` 与 `apps/sage-shell/DESIGN.md` 零字节改动（[ADR-0542](../../../adr/ADR-0542.md)）。
   - 严守热点文件与单文件行数预算：`apps/sage-shell/src/main/index.ts <= 1,460L`、`client-readout-parsers.ts <= 620L`、`extensions-page.tsx <= 400L`（[ADR-0696](../../../adr/ADR-0696.md)），所有新增或触碰的非生成文件不超过 `1,000L`。
   - 严格保持渲染层隔离：严禁将任何 Node `fs`、multipart 构建器、OOXML/zip 写入器或 `.sagepack` 解包器引入 `src/product/`；严守 `D-78` 净室红线（统一采用 `amazon.com` + `SYN0000101` 合成基准与动态路径发现，零受限源术语、零真实商品编码、零本机用户绝对路径）。
   - 授权将 `wave-m1`（[ADR-0692](../../../adr/ADR-0692.md)）的 `desktop-bundle.js` 回归阈值上限校准至 `<= 3,310,000 B`（仍留有充足裕度低于 `3.60 MB` / `3,600,000 B` 正式硬顶）。

## Alternatives considered

- **在渲染层直接构造 `FormData` 跨域直传 `/api/desktop/store/files` 或在 `src/product/` 内解包 `.sagepack` / `.xlsx`**：否决。违背 [ADR-0679](../../../adr/ADR-0679.md) D7 令牌与商务传输仅驻留主进程的单一通路边界，且会把二进制归档/文件依赖打入 `desktop-bundle.js` 破坏沙箱与体积预算。
- **`AccessPlan` 拉取 `/artifacts/<slug>` 失败或验签不通过时先写入空壳 `SKILL.md` / 空知识包以让状态显绿**：否决。空壳占位文件会制造「已挂载可用」的假绿并污染 Wave F2 `loadOnDemandSkillBody` 装载链路，必须严格 fail-closed 零字节残留。
- **在客户端本地将 `C6` 律衡草稿或 `23` 定位替换直接标记为已通过而不等待服务端 `reviewed_ready` / 新 `revisionId`**：否决。客户端自审绕过违背服务端权威合规核定原则，必须锁定实色禁用或 `状态待核定` 直至权威状态返回。
- **为 Excel 快照列表与回滚单独新增 `/.sage/excel-rollback` 路由，或不做 `currentDiskSha256` 校验直接覆盖回写**：否决。新增路由破坏 `106/106` 路由权威守恒；跳过磁盘摘要比对则会静默抹除用户在写回后用外部电子表格软件保存的手工修改。

## Consequences

- 正面：`user-sentiment-analysis`（三件套落盘 + `C6` 律衡门控）与 `content-review`（主进程二进制多部分图片上传 + `.xlsx` 汇总 + `occurrenceRefs + revisionId` 替换）两条旗舰 Store 工作流端到端贯通；最终 P0 `B-04`（`AccessPlan` 零写入预演、验签拉取、六类主进程挂载器、七维门禁与四态回执）与 `B-09` 前半（`UndoWritebackStack` 差异预览、冲突保护与 SHA-256 字节级 `.xlsx` 回滚）在 `106/106` 路由守恒下全部收口。
- 边界与约束：冻结清单、`src/main/index.ts <= 1,460L`、`client-readout-parsers.ts <= 620L`、`extensions-page.tsx <= 400L`、`src/product/` 零 Node 二进制/文件系统耦合及 `D-78` 净室红线完整保持；`wave-m1` `desktop-bundle.js` 回归阈值上限经 [ADR-0701](../../../adr/ADR-0701.md) 授权校准为 `<= 3,310,000 B`（低于 `3.60 MB` 硬顶）。
- 后续动作：由 [ADR-0701](../../../adr/ADR-0701.md) 写入机器可读决策账本 `docs/adr/decisions.json`，并在四路并行工作区合入后统一执行跨切片契约对账、协议栈 E2E 与全量门禁终验。
