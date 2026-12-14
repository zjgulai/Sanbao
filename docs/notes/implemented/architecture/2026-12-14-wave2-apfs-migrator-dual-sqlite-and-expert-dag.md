# Wave 2 根封印感知五步 APFS 原子迁移、双 SQLite 物理拆分、三层记忆无损压缩与 53 席三路并发专家 DAG

- 关联 ADR：[ADR-0667](../../../adr/ADR-0667.md)
- 日期：2026-12-14

## Problem

在商业化 GA Wave 1（`ADR-0666`）打通零信任原语、全协议 MCP 沙箱与 4MB 背压回合总线后，桌面端在长周期高价值跨境经营事项中仍面临四项结构性挑战：
1. **真相账本与派生索引耦合及升级风险**：冻结的 `business-matter-v1.sqlite3`（`user_version=1`）不可修改；若新业务事实与全文检索索引混库，或迁移前不校验根封印、不回读断言 `PRAGMA foreign_keys = 1`、按字典序错排 `1.10.0` 与 `1.9.0`，一旦中途异常将污染用户经营账本。
2. **多轮 `/compact` 数字漂移与记忆越权污染**：LLM 自由摘要在连续多轮压缩后会使 `TCPL`、`VAT`、`DOS` 等精确小数指标及待回滚 `ad_id` 漂移丢失；后台蒸馏若能改写平台税率/合规红线或未经确认直接写入召回索引，会造成自我强化的幻觉污染。
3. **53 席连接器全量加载膨胀与多专家并发冲突**：`assets/experts/expert-registry.json` 受 12 字段门禁锁定，若不按席位与事项阶段懒加载连接器 `toolsets`，无关工具将持续侵占上下文；多专家并发若无上限、无上下文隔离或缺乏确定性跨域校验，可能放行“库存覆盖率 `< 90%` 仍扩量广告预算”的危险方案。
4. **产物血缘伪造与知识中心僵尸计数**：数据库或索引若残留已删除、被篡改或伪造指向 `/etc/hosts` 的路径，会导致越权文件读取及知识中心文档计数失真，且预览渲染须彻底断绝外网暗连。

## Decision

1. **双 SQLite 物理拆分与五步 APFS 快照迁移（`SAGE-W2-01`）**：
   - 新增 `apps/sage-shell/src/persistence/ledger-sqlite-store.ts`（`$SAGE_ROOT/data/ledger/ledger-v1.sqlite3`，`0700/0600`），每次建连强制执行并回读断言 `foreign_keys = 1`、`journal_mode = WAL`、`synchronous = FULL`、`busy_timeout = 5000`、`trusted_schema = OFF`，以 `ledger_matters` 外键守护 `ledger_audit_events`（四检查点凝聚写、动态洗密、`>16KB` 拒写）、`verified_business_facts` 与 `pending_rollback_actions`。
   - 新增 `apps/sage-shell/src/persistence/recall-index-sqlite.ts`（`$SAGE_ROOT/data/recall/recall-index-v1.sqlite3`），构建 `recall_documents` + `recall_fts`（`FTS5 unicode61` + CJK 双字元分词增强），支持文件彻底删除后通过 `rebuildRecallIndexFromDisk` 扫描 `$SAGE_ROOT/knowledge/` 与 `$SAGE_ROOT/matters/`（跳过符号链接）100% 重建。
   - 新增 `apps/sage-shell/src/main/migration/seal-aware-migrator.ts`，执行 `Verify Seal`（兼容 `root-owner.ts` 与 HMAC 根封印）→ `APFS Clone Snapshot`（`COPYFILE_FICLONE` 写时复制及自动回退）→ `Deterministic Migrate & Check`（`compareSemVer` 排序、`integrity_check`、`foreign_key_check`、`assertRowConservation`）→ `Re-Seal` → `Instant Rollback`（异常时 `< 50ms` 恢复快照、清理新增 `-wal/-shm`、100% 校验字节 SHA-256 与原根封印并返回中文诊断卡）。
2. **三层记忆金字塔、情景分叉与账本锚定无损压缩（`SAGE-W2-02`）**：
   - 新增 `apps/sage-shell/src/main/memory/tiered-memory-vault.ts`，冻结 `L0` 宪法规则（写/改/删一律抛 `ERR_CONSTITUTIONAL_MEMORY_READONLY`），为 `L1` 过期事实自动打标 `EXPIRED_REQUOTE_NEEDED`，并将 `L2` 蒸馏限制为待审差异卡（禁止 `agent`/`distiller` 自动批准，仅人工批准可晋升入 `RecallIndexSqlite`）。
   - 新增 `apps/sage-shell/src/main/session/scenario-fork-projector.ts` 支持 `parentMessageId` DAG 分叉推演与毛利/保本 ROAS/库存 DOS 并排对比；新增 `apps/sage-shell/src/main/session/ledger-pinned-compactor.ts` 输出 `<= 500` 字 `<narrative_process_summary>` 与直读 `ledger-v1.sqlite3` 的 `<ledger_pinned_anchor>` JSON。
3. **53 席声明式连接器挂载与三路并发专家 DAG（`SAGE-W2-03`）**：
   - 新增零依赖 `apps/sage-shell/src/base/expert-connector-bundles.ts` 覆盖全部 53 席专家的按需连接器与 `toolsets` 映射（未挂载连接器 `0` Token 占用），接入 `host/progressive-tool-disclosure.ts` 并同步 `profile/layout.ts` `HOST_LIB_FILES`。
   - 新增 `apps/sage-shell/src/domain/deterministic-merger.ts` 与 `apps/sage-shell/src/main/session/expert-dag-coordinator.ts`，硬限 `MAX_EXPERT_DAG_LANES = 3`，并发执行深冻结快照子任务、剥离 100% 中间工具对话噪音、验签产物回执，并确定性捕获扩量与低库存、上线与 P0 合规否决、定价跌破毛利底线三类冲突。
4. **防伪造产物血缘、1:1 实体计数对账与零网络缩略图（`SAGE-W2-04`）**：
   - 新增 `apps/sage-shell/src/main/knowledge/artifact-lineage-registry.ts`（每次读取/晋升强制调用 `verifySignedArtifactReceipt`，拦截 `/etc/hosts` 越界与磁盘篡改；`reconcileKnowledgeAndMatterCounts` 实时清理缺失/被篡改僵尸条目保持 1:1 真实计数；支持审批门控的 `ad_growth__propose_winning_card_to_ad_agent_staging` 提案）与 `offscreen-thumbnail-worker.ts`（`CSP: default-src 'none'; style-src 'unsafe-inline'; img-src data:`、`sage-preview` 分区、`0600` 缩略图缓存）；所有新增 JSON 路径统一登记于 `persistence/data-files.ts`。

## Alternatives considered

- 在 `recall-index-sqlite.ts` 引入外部原生中文分词 npm 扩展：违背零新增 npm 依赖与跨机零重编红线，否决；采用内置 `node:sqlite` `FTS5 unicode61` 叠加索引期/查询期一致的 CJK 双字元增强，零依赖实现中英文与 SKU 毫秒级精确召回。
- 允许专家 DAG 无上限扇出并将各子任务工具调用原始流拼接回主会话：会导致上下文迅速爆炸并冲刷财务锚点，否决；硬限 `<= 3` 路隔离执行且仅回传强类型 `ExpertLaneDeliverable` 与签名回执。

## Consequences

- 受保护文件（`vendor/`、`packaging-sage/product.json`、`main/index.ts`、`shell.cordis.patch.yml`、`business-matter-event-store.ts`、`assets/experts/expert-registry.json`）保持 100% 零改动。
- 全部 11 个新增生产源文件与 2 个验收测试文件均严格满足 `<= 380` 行架构约束，并通过双套自动化验收测试与全量仓库门禁验证。
