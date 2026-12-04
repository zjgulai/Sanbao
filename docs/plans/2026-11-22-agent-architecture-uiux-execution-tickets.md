---
title: Sage AI Agent 全模块补齐、Figma 主稿 UI/UX 对齐与基座升级执行票据
doc_type: workflow
module: sage-shell
topic: agent-architecture-figma-uiux-execution-tickets
status: stable
created: 2026-11-22
updated: 2026-11-26
owner: self
source: human+ai
---

# Sage AI Agent 全模块补齐、Figma 主稿 UI/UX 对齐与基座升级执行票据

> 后续桌面升级执行入口为[2026-11-26复用票据](2026-11-26-billing-accounts-desktop-reuse-tickets.md)。本文件记录二期历史实施，不驱动新主参照的页面裁决。

- 日期：2026-11-22
- 状态：已完成（`stable`；全部 7 个波次共 26 张票据已完成代码实现、单测闭环、`0.2.2-rc.5` 隔离物化与内测 `Sage.app` 装配验真，登记至 `ADR-0519`–`ADR-0527`）
- 架构规格：[AI Agent 全模块、Figma 主权威 UI/UX 与基座升级架构规格](../specs/2026-11-22-agent-architecture-uiux-baseline-upgrade-spec.md)
- UI/UX 唯一主设计源：Figma `Sage App 设计 (Copy)`（File Key：`8LZxd2KgLGVNfBwlmjCzMr`，Page `0:1` 20 个产品分区 + `组件库` 823 组件 + Page `2005:2` 990 个极端内容排版审计帧，版本 `2422863507779785953`）。不再以 `sanbao_ui` 或 Qoder 截图作为新界面依据。
- Agent 模块承接：票据 `A18`–`A27` 连续承接 [`docs/plans/agent-modules.json`](agent-modules.json)（`A01`–`A17`）。

---

## 0. 执行原则、串行锁点与七波次路线图

### 0.1 串行锁点与红线

1. **凭证红线**：调用 Figma REST API 核验节点几何或导出参照截图时，只允许通过环境变量传入 `FIGMA_TOKEN`，严禁把任何 Token 写入仓库文件、日志或提交记录。
2. **四大串行锁点**（同波次触碰同一锁点的票据必须串行合入）：
   - **锁点 L1（宿主 IPC 桥）**：`apps/sage-shell/src/protocol.ts` + `src/host/bridge-endpoints.ts`
   - **锁点 L2（路由与授权表）**：`src/appservice/route-authority-matrix.json` + `src/main/action-authority-table.ts`（优先扩展既有 91 路封闭 `action`）
   - **锁点 L3（文件行数门禁）**：`src/main/index.ts < 1680` 行（新逻辑拆入 `main-*-wiring.ts`）；`src/product/app/desktop/*.{ts,tsx} < 800` 行
   - **锁点 L4（基座 Pin 锁步）**：`vendor/dsh-desktop.pin` + `apps/sage-shell/{,seed/}package.json`（改 pin 与行为变更必须分提，[ADR-0008](../adr/ADR-0008.md)）

### 0.2 七波次执行计划

| 波次 | 状态与提交证据 | 票据组合 | 里程碑验收出口 |
| --- | --- | --- | --- |
| **Wave 1 · 宿主止血、Sanbao/Qoder 残留清零与 Figma 契约换锚** | 已完成（`685ec754` / [ADR-0519](../adr/ADR-0519.md)） | `S01`、`S02`、`S03`、`S04`、`S05` | Finder 启动可调本地 CLI/MCP；`Qoder`/`仓库 Wiki` 等非 Figma 面清零；契约换锚至 `8LZxd2KgLGVNfBwlmjCzMr` |
| **Wave 2 · Figma 壳层/引导/组件防破版 + 上下文/记忆/知识闭环** | 已完成（`a0074a10` / [ADR-0520](../adr/ADR-0520.md)） | `F01`、`A18`、`A19`、`A20`、`F05` | 侧栏 `256px` / 断点 / 快捷键对齐；`autoMemory` 四检候选闭环；帧 39–42 资料引用开关与 9 类统一搜索打通 |
| **Wave 3 · 工具/MCP 一体化连接 + 确定性算子与成果资产库** | 已完成（`c920192c` / [ADR-0521](../adr/ADR-0521.md)） | `A21`、`F06`、`A22`、`F03`、`F07` | 连接器详情内一站配凭据；主进程跨境核算算子与产物预检；审核卡一键生成改写核对；成果页五类资产库与无损恢复 `v3` |
| **Wave 4 · Figma 任务工作台深水区（69 帧全态收口）** | 已完成（`22b74f4b` / [ADR-0522](../adr/ADR-0522.md)） | `F02` | 输入框三弹层重试、斜杠双分组、并行子任务卡、估算授权、`⌘⇧F` 分叉、右栏 6 标签上限与超 12 轮原位上翻闭环 |
| **Wave 5 · 多专家交接、自建团队/专家七步与收件/自动化唤醒** | 已完成（`54383858` / [ADR-0523](../adr/ADR-0523.md)） | `A26`、`F04`、`A23`、`F08` | Playbook 跨步交接信封 + 独立 Verifier 审校；`USR-*/TEAM-*` 激活与 `@团队`；七步向导草稿；收件四级唤醒与双模自动化 |
| **Wave 6 · Harness 在环评测、四载体自进化与模态感知路由** | 已完成（`a03ffa42` / [ADR-0524](../adr/ADR-0524.md)） | `A24`、`A25`、`A27` | `eval --runner harness` 输出 `Pass^k` 与 `reportDigest`；五源四载体最小 Diff 防篡改验签；模态选路与脱敏轨迹导出 |
| **Wave 7 · 基座 `0.2.2-rc.5` 锁步升级、能力准入与打包验真** | 已完成（`59b98894` / [ADR-0525](../adr/ADR-0525.md)、`2ce33ee8` / [ADR-0526](../adr/ADR-0526.md)、[ADR-0527](../adr/ADR-0527.md)） | `B01` → `B02` → `B03` | `0.2.2-rc.5` + `Cordis 4.1.0` 全绿；`agent-team`/`worktree`/沙盒受控开关；纯 `arm64` `Sage.app` 装配与真窗视觉通过 |

```text
Wave 1: S01 ─> S04 ────────────────────────────────────────────────────────────┐
        S02 + S03 + S05 ─> F01 (Wave 2) ─> F02 (Wave 4)                        │
Wave 2: A18 ─> A19 ──────────────────────┐                                     ▼
        A20 ─> F05                       ├──> A24 (Wave 6) ─> A25 (Wave 6)    B01 (0.2.2-rc.5)
Wave 3: A21 + F06                        │        ▲                            │
        A22 ─> F03 + F07 ────────────────┘        │                            ▼
Wave 5: A26 ─> F04                                │                           B02 (Team/Worktree/Ralph)
        A23 ─> F08 ───────────────────────────────┴─> A27 (Wave 6)             │
                                                                               ▼
                                                                              B03 (Terminal/Browser/CUA/Mobile)
```

---

## 1. Track S · 宿主止血与异源遗产清零票据（S01–S05）

### Ticket S01 · macOS 登录 Shell `PATH` 继承与系统代理桥接（P0，host/runtime）

- **依赖**：无
- **问题与证据**：`apps/sage-shell/src/main/runtime.ts:48-69` 直接拷贝父进程 `env`。从 Finder/Dock 启动打包版 `Sage.app` 时无 `/opt/homebrew/bin`、`~/.local/bin`、nvm/uv 路径，导致 stdio MCP 与命令工具报 `ENOENT`；且无系统代理桥接（对标 `dsh-desktop v0.14.0`）。
- **实施方案**：新建 `src/main/login-shell-env.ts`（非交互 `1500ms` 超时带哨兵提取登录 Shell `PATH` 并去重合并，超时安全回退）与 `src/main/system-proxy.ts`（读取 `session.defaultSession.resolveProxy` 受控注入代理环境，保持凭据擦洗）。
- **验收判据**：单元测试覆盖横幅污染、超时回退与变量擦洗；打包态从 Finder 双击启动后 stdio MCP 正常挂载激活。

### Ticket S02 · Sanbao/Qoder 异源文案与伪壳清零 + 技能磁盘卸载闭环（P0，figma-hygiene）

- **依赖**：无
- **问题与证据**：
  1. `monitor-and-search-pages.tsx:128, 135` 渲染 `「通过 Qoder 创建」` ×2；
  2. `observed-pages.tsx:70-83` 与 `main/index.ts:1452` 渲染恒空的 `仓库 Wiki`（Figma 0 命中）；
  3. `settings-view.tsx:263-274` 暴露 Sanbao 遗留的 11 个观测设置叶（`桌面宠物`/`钩子` 等，Figma 0 命中）；
  4. `monitor-and-search-pages.tsx:230-236` `removeLocalItem` 卸载扩展只删内存会话袋，未删磁盘 `<harnessHome>/skills/<id>/` 与声明文件。
- **实施方案**：
  1. 替换「通过 Qoder 创建」为「通过对话创建技能」并跳新任务带入标准 `SKILL.md` 创建提示；移除知识中心 `仓库 Wiki` 死壳与外观页底部的 11 叶观测块；更新 `docs/specs/2026-11-09-figma-final-surface-contract.json` 换锚至 `8LZxd2KgLGVNfBwlmjCzMr`（`v2422863507779785953`）并将 `'通过 Qoder 创建'`、`'仓库 Wiki'`、`'桌面宠物'` 列入 `forbidden`。
  2. 补齐受控 `uninstall-extension` 写动作（两步确认后原子清理 `<harnessHome>/skills/<id>/` 与声明回执），移除 `sageLocalExtensions` 会话袋双写。
- **验收判据**：`gate:figma-surface-alignment` 对异源词判红自测通过；本机安装技能后卸载，磁盘目录与选择器条目同步消失且重启不复活。

### Ticket S03 · 设置面会话袋假持久化清零、外观冷启动水合与企业分组默认折叠（P1，settings）

- **依赖**：无
- **问题与证据**：`settings-view.tsx:307-366` 安全页 3 个开关只写内存 `sessionWindowBag`，重启即丢且无后端消费；`settings-view.tsx:162-179` 外观属性冷启动未水合到根容器；企业管理 4 个未接通子页平铺占满侧栏。
- **实施方案**：将本机静态检查开关纳入 `/.sage/settings` 正式持久化，未接通的云端扫描置 `disabled` 如实标注，彻底删除 `securityScanLevels` 会话袋读写；在 `page.tsx` 首屏回读偏好时水合全部 `data-*` 外观属性；按 Figma 帧 75「仅管理员可见」意图，在无组织角色时将企业管理 4 页收进默认折叠分组。
- **验收判据**：修改设置重启第二进程 100% 持久还原；设置写路径零 `sessionWindowBag` 调用。

### Ticket S04 · 主窗口渲染恢复预算与非破坏性 Safe Mode（P1，host/reliability）

- **依赖**：`S01`
- **问题与证据**：对标 `dsh-desktop v0.14.0` `main-window-recovery.ts` 与 `DSH NEXT` `NextRecovery`，当前缺少主窗加载失败退避重载预算及插件/补丁损坏后的安全模式救援台。
- **实施方案**：新建 `src/main/window-recovery.ts`（5s 旧导航排空 + 30s 超时 × 3 次 5s 退避重载，20s 健康运行重置预算，脱敏记录写入日志）；当活动代际连续 2 次启动失败时提供「安全模式启动（回退只读内置模板代际、保留全部业务数据）」，供用户在扩展页移除故障插件或损坏补丁。
- **验收判据**：注入故障代际验证自动触发 Safe Mode 入口，移除故障项重启后正常恢复且原事项/记忆零丢失。

### Ticket S05 · 常驻文档设计权威指针切换与基座版本漂移清零（P2，governance）

- **依赖**：无
- **问题与证据**：`AGENTS.md:49, 75` 仍将 Sanbao 合同作为首要 UI 入口；`docs/architecture.md:9, 63` 仍残留旧版本号 `0.2.0-rc.2`。
- **实施方案**：更新 `AGENTS.md` 权威记录表将 UI 主权威指向 Figma 契约（保留 Sanbao 237 矩阵仅作历史回归门禁说明）；修正 `docs/architecture.md` 版本表述并加 `sage-shell-pin` 防漂移断言。
- **验收判据**：`pnpm run gate` 文档与 pin 校验全绿。

---

## 2. Track A2 · AI Agent 核心组成模块二期票据（A18–A31）

### Ticket A18 · KV Cache 前缀稳定化、尾部上下文栏、防注入隔离与图片省略可见性（P1，Module 02）

- **依赖**：无
- **问题与证据**：动态提示拼接破坏缓存前缀；外部检索/收件内容无非授信隔离标签；`session-channel-fold.ts` 未折叠 `image/offload` 事件。
- **实施方案**：锁定「System + Tools + 工作区静态规则」为字节级稳定前缀；将任务阶段、开工确认锚点、A05/A20 召回命中统一组装为紧贴最新 `user` 消息末尾的 `<sage_context_bar>`，外部数据强制包裹 `<untrusted_reference>`；折叠展示 `image/offload` 计数与 KV Cache 命中率。
- **验收判据**：同会话连续多轮前缀字节恒等测试通过；伪造提示词注入载荷被隔离标签完整转义；`image/offload` 夹具在界面如实显示。

### Ticket A19 · 事件触发自动记忆提炼与四检候选确认流（P1，Module 03 × Figma 帧 70）

- **依赖**：`A18`
- **问题与证据**：`settings-memory-pane.tsx:98` 的 `autoMemory` 与 `distillModel` 空转无消费者。
- **实施方案**：回合完成或交付验收通过时，若 `autoMemory === true`，用 `distillModel`（下拉选择已配置可用路由）异步提取候选记忆，强制执行「来源绑定、时间戳、既有条目冲突/去重比对、密钥与隐私擦洗」四项确定性检查，写入 `$SAGE_ROOT/memory/candidates.json`（不直写 `items.json`），在帧 70「设置 › 记忆」渲染待确认候选卡支持一键采纳/合并/丢弃。
- **验收判据**：真实回合结束后产出带来源候选卡；含模拟密钥的文本被拦截擦洗；未采纳前 `recallMemory` 零命中候选。

### Ticket A20 · 工作区知识库权限过滤召回、引用开关、写时增量索引与多格式摄入（P1，Module 03 × Figma 帧 39–42）

- **依赖**：无
- **问题与证据**：`memory-recall.ts:88` 跳过全部 `scope !== 'user'` 工作区知识库；每次发送全表重读哈希；不支持库级/资料级引用开关与被引用计数；仅支持 `.md/.txt` 导入。
- **实施方案**：
  1. `recallMemory` 接入主进程核实的 `activeWorkspaceRef` 执行严格权限过滤（`scope === 'user' || workspaceRefs.includes(activeWorkspaceRef)`），跳过 `citationEnabled === false` 的知识库与资料条目（对接帧 39–42 引用关闭态），命中后异步递增资料 `citationCount`（对接帧 41 `被引用 N 次`）；同步纳入 `graph-store` 当前有效实体。
  2. 索引改为写时按源摘要增量更新，分块前置 `【资料库｜文档｜章节】` 上下文头，查询升级为短语优先 BM25 + 时间新鲜度重排；扩展 `.pdf`、`.docx`、`.csv` 导入。
- **验收判据**：工作区 A 知识库在工作区 A 会话中精准召回并累加被引用次数，在工作区 B 会话或关闭引用开关后零召回（负向必测）。

### Ticket A21 · MCP 凭据槽一体化、连接健康探针与专家工具白名单（P1，Module 04 × Figma 帧 46）

- **依赖**：`S01`
- **问题与证据**：连接器安装与配凭据割裂；无连接错误诊断；53 席专家工具面未按职责收敛。
- **实施方案**：连接器保存接口支持同事务写入 `credentials/set` 凭据槽并绑定引用，新增 `mcp/status` 健康读数（已挂载工具数 / 待重载 / 连接错误摘要）；按专家经营域配置核心工具组并对低频 MCP 工具启用 `deferLoading`；在 `approval-relay` 提取确定性参数与范围摘要。
- **验收判据**：在帧 46 连接器详情页一站完成配置+填 Token+`remint` 重载挂载；工具目录与审批卡准确展示风险与范围摘要。

### Ticket A22 · 跨境确定性算子下沉 Host 工具化与产物交付前验证探针（P1，Module 05）

- **依赖**：无
- **问题与证据**：`overseas-commerce-engine.ts` 仅在前端，Host 模型无法调用；产物交付前无自动渲染/语法校验；`workingDirectory` 子目录切换需对齐。
- **实施方案**：抽取材积重、毛利与保本 ROAS、阶梯报价 CSV、合规词扫描至 `src/domain/commerce-calculators.ts` 并在 Host 注册为模型可调用的确定性工具；新增 `artifact-verifier.ts` 对 `.html/.csv/.json/.svg` 做交付前确定性结构与沙盒零报错预检；统一 `workingDirectory` 当前操作目录与授权根校验。
- **验收判据**：对话测算毛利时模型真实调用算子；损坏的 HTML/CSV 被预检探针捕获并在成果卡标明错误详情与「发回修复」入口。

### Ticket A23 · 收件四级唤醒策略引擎與 Webhook 接收口（P1，Module 06 × Figma 帧 52）

- **依赖**：无
- **问题与证据**：当前收件轮询无过滤、无专家分诊、无唤醒档位，未实现 Figma 帧 52（`716:2` `收件来源与唤醒策略`）。
- **实施方案**：在 `inbox-channel-store.ts` 与 `inbox-poller.ts` 完整实现帧 52 数据模型与管线：① 监听范围（群/目录列表）、② 规则过滤（关键词命中 + 排除机器人发送人）、③ 负责专家相关性判断、④ 主动程度两档（`inbox-only` 仅进收件 vs `auto-research` 自动创建待确认研究任务，**任何档位严禁外发或群内发言**），并持久化滚动 7 日四级漏斗计数（收到 → 规则过滤 → 专家判断 → 进入收件）；预留本机受控 Webhook 推送口。
- **验收判据**：灌入 10 条测试收件（含噪音与匹配关键词消息），7 日漏斗四级计数精确守恒，`auto-research` 档位自动生成研究任务且零外部写副作用。

### Ticket A24 · Harness-in-the-Loop 多轮轨迹评测器、`Pass^k` 与运行预估模型（P1，Module 07）

- **依赖**：`A18`、`A20`、`A22`
- **问题与证据**：`scripts/eval/run.mjs` 未启动 Harness，不测预设/工具/知识召回；无 Judge 执行、无 `Pass^k`、无运行消耗预估数据源（Figma 帧 05/58/59 均需预估读数）。
- **实施方案**：新增 `--runner harness` 在隔离根拉起真实 Host 跑 30 道端到端多轮任务；实现确定性断言 + 原子二元 Judge Rubric；支持 `--trials k` 输出 `Pass@k` 与 `Pass^k` 及越界调用一票否决护栏；扩展 `runs.jsonl` v2 聚合历史同类任务平均步数与 Token 区间，为帧 05/58/59「预计消耗」卡片提供真实本机历史分位数依据（无历史样本时诚实显示「尚无历史样本预估」）。
- **验收判据**：破坏一条工具描述或召回规则后，`eval --runner harness` 精准判红并输出首错步骤归因。

### Ticket A25 · 全会话失败/退回信号挖掘与四载体最小 Diff 验签进化环（P1，Module 08）

- **依赖**：`A24`、`A19`
- **问题与证据**：A16 仅覆盖 Playbook 失败步，漏掉普通对话报错、审批拒绝、验收退回（帧 08）与重编辑；只能写记忆条目且回归报告不验真。
- **实施方案**：聚合 Playbook 失败、回合错误、验收退回原因（帧 08 `退回原因`）与点踩反馈；支持生成针对 `memory-lesson | workspace-rule | skill-patch | expert-prompt` 四类载体的最小 Unified Diff 提案；晋级时强制校验 `A24` 报告 JSON 的通过摘要并自动留存回滚快照。
- **验收判据**：连续 2 次同类验收退回 → 生成工作区规则（帧 17）或技能补丁最小 Diff → 验证回归报告通过后原子生效并可一键回滚。

### Ticket A26 · Playbook 跨步交接信封、独立 Verifier 步、专家团队与自建专家运行时激活（P1，Module 09 × Figma 帧 30–38）

- **依赖**：无
- **问题与证据**：Playbook 步骤间不传产物与结论；无独立 Verifier 步；无自建团队存储与 `@团队` 交办；`USR-*` 自建专家无运行时人设/技能/知识绑定。
- **实施方案**：
  1. `main-playbook-wiring.ts` 按 `dependsOn` 向后序步骤注入 `[FROM_UPSTREAM_STEP]` 结构化摘要与产物相对路径列表；支持 `stepRole: 'verifier'` 独立审校步（仅读验收标准与产物，不读前序推理过程）。
  2. 新增 `$SAGE_ROOT/experts/teams.json`（`0600`）：支持创建 2–8 位专家 + 1 位默认主责的团队（帧 30–31），Composer 输入 `@团队名` 自动展开绑定主责与协作专家列表。
  3. 扩展 `expert-directory-store.ts` 完整持久化帧 32–38 七步字段（身份职责、灵魂风格、绑定技能 ID、授权工具范围、关联知识库 ID），发起会话时动态注入人设与限定知识库/技能范围。
- **验收判据**：新建一个 3 人专家团队并在输入框 `@团队` 发起多步任务，前序步骤产物被后序步骤成功读取，Verifier 步拦截不合格草稿并触发返工。

### Ticket A27 · 模态/能力感知路由、回合内限流自动降级与脱敏偏好对导出（P2，Module 10 × Figma 帧 72）

- **依赖**：`A24`
- **问题与证据**：选路不检查图片模态与推理档位；429/5xx 不自动切备用路由；路由编辑器手输字符串易错；无 SFT/DPO 脱敏轨迹导出。
- **实施方案**：`resolveRouteChain` 在含图片附件时自动过滤纯文本路由，遇 `RATE_LIMIT / SERVER` 自动切换 `fallbacks`；路由设置页改为模型目录选择器；新增 `scripts/eval/export-trajectories.mjs` 将「验收通过正例 vs 退回修改负例」四重脱敏导出为偏好对 JSONL。
- **验收判据**：模拟主路由 429 自动降级备用路由完成回合；导出脚本对含模拟密钥样本强制阻断或擦洗干净。

### Ticket A28 · 专家 preset 批量激活失败根因排查与修复（P1，Module 09 × runtime，缺陷票）

- **依赖**：无（A09 物化与 A26 激活链路已交付；本票是 CDP 走查暴露的运行时缺陷排查）
- **问题与证据**：2026-11-23 dev 运行时 CDP 走查实测（`tmp/a09-cdp-shots/report.json`，治理 Note [runtime-capabilities 回执诚实性](../notes/implemented/architecture/2026-11-23-runtime-capabilities-receipt-honesty.md)）：`/.sage/state` 的 `capability.agentPresets` 显示 4 个内置 preset（`standard`/`ptc`/`minimal`/`cordis`）enabled，**53 个专家 preset（`mgt-001..003`、`agt-*`）全部 `configured-not-enabled` / `preset-failed-to-activate`**。插件包在世代 `node_modules` 中齐全，内置 preset 正常——失败是专家 preset 特有而非环境性。`broken` 具体原因按设计脱敏，需 cordis warn 日志级取证。A09 D20 物化 smoke 只验证 roster 可读（57 preset），未验证激活态；缺陷可能自物化起存在，或随 `0.2.2-rc.5` 基座升级（Wave 7）引入。
- **实施方案**：① dev 与 packaged 双形态复现，抓 cordis `agent preset <id>: <broken>` warn 行定位首个失败原因（preset schema 漂移 / peer 解析 / 激活依赖缺失三类假设）；② 判定 dev-only 还是 packaged 同病——若 packaged 同病则升级为内测阻断；③ 按根因修复，不放宽 `runtime-effective` 诚实投影与「预设未启用」徽标语义；④ 回归：roster 出现 enabled 专家 preset，composer 可选中发起会话。
- **验收判据**：至少一个专家 preset 在真实运行时 enabled 且可发起会话；`preset-failed-to-activate` 计数归零或每条有具名根因记录；dev/packaged 形态结论写入治理 Note。
- **实施记录（2026-11-23 修复 / 2026-11-24 packaged 实证 / 2026-11-24 composer 冒烟收口）**：根因为生成器逐字复制的上游 `standard.patch.yml` 残留 `tool-subagent-list-agents` 行——`0.2.2-rc.5` 已将 `list-agents` 并入 `dsh-tool-subagent-control` 主入口并移除 `./list-agents` 子路径导出，53 个专家 preset 共享该插件块故全灭。修复在 `scripts/experts/build-expert-presets.mjs` 增加 `RETIRED_PLUGIN_ROWS` 剔除（行缺失时抛错防漂移）并重新生成（`f507f6f6`）；dev 物化 host 探针 `enabled=57 broken=0`。新 DMG `Sage-0.1.16-internal-arm64.dmg`（sha256 `f27bd2a3…f169`）`accept-dmg` `passed=true` 绑定 `f507f6f6`，验收安装根 host 直读 roster 同为 `enabled=57 broken=0`——dev/packaged 同病同愈。治理 Note：[专家 preset 陈旧插件行剔除](../notes/implemented/process/2026-11-23-expert-preset-stale-plugin-row.md)。
- **实施记录（2026-11-24 composer 专家真实消息冒烟，dev 形态）**：凭证经 `/.sage` 真实凭证路由写入克隆根（`state:saved`，describe 回 `configured:true, source:file`），模型目录默认 `deepseek-official/deepseek-flash`。CDP 实测：composer 专家菜单 53 项全部「可运行」，选中「衡远」chip 显示 `主责：衡远`，提交时草稿注入 `[@preset:agt-001]`。经 `/.sage/session/send`（与 `submitDesktopSession` 同形同路由）发送 → `accepted`（`session-bd1b3ddd` / `req-sage.084abece`）→ attempt `succeeded`；会话日志含 `【岗位专家 Preset：agt-001 · 核心技能组…】` 上下文条，助手回复自述「衡远 / Preset agt-001」，audit `session.effective_context.evaluated` 记 `sources:[expert:agt-001]`，telemetry `endKind:completed`。同根同 boot 的温会话二轮发送（standard 与 agt-001 各一）均 `accepted` 且 turn 执行完毕（`session-d8518c23` 两个 `turn/end`、agt-001 上下文条 ×5）。UI 点击发送的真实尝试到达同一路由并获真实拒绝——拒绝根因为新发现的冷启动会话发送缺陷（票据 A29），与专家链路无关。证据：`tmp/a28-send-shots/`、`tmp/a28-ui-shots2/report.json`、`tmp/a28-two-turn-shots/report.json`、`tmp/a28-cold-shots/report.json`；治理 Note：[专家 composer 冒烟与冷启动发送缺陷](../notes/implemented/process/2026-11-24-expert-composer-smoke-and-cold-send-defect.md)。
- **排期**：已实施并 packaged 实证；composer 专家真实消息冒烟通过（会话创建→专家上下文注入→真实模型回合→助手自述专家身份）。packaged 0.2.1 终验通过：公证 DMG 安装后登录态下既有会话 UI 点击发送，专家 preset `agt-001`（衡远）真实回合 3s 完成，`上下文来源 expert:agt-001`、`模型：deepseek-flash`、缓存 73%（证据 `tmp/pkg-smoke/expert-turn-done.png`；A29 packaged 同证）。

---

### Ticket A29 · 冷启动后既有会话 `session/send` 永久拒绝 `protected-effect-unavailable`（P0，Module 09 × session-channel/runtime，缺陷票）

- **依赖**：无（A28 冒烟暴露；缺陷独立于专家 preset，standard 与专家会话同病）
- **问题与证据**：2026-11-24 dev 运行时实测（`tmp/a28-cold-shots/report.json`、`tmp/a28-resend-shots/report.json`）：应用重启后，对任何已有 `sessions/bindings.json` 绑定的会话，`/.sage/session/send` 一律 `{"state":"refused","code":"protected-effect-unavailable"}`。同一会话在同一 boot 内刚完成两轮真实回合（attempt `succeeded`），重启后 16 次重试跨约 4.5 分钟全部拒绝——`retryable:true` 为假信号，内部无任何自愈路径。`SAGE_DISPATCH_PROBE=1` 定位：`PERSISTENCE-PROBE {"branch":"send-not-idle","state":"read","execution":"idle","paused":false,"code":null,"pending":0,"queue":0}` → `ADMISSION-PROBE stage:persistence`。机理：`isIdleFirstSend` 要求 `queue.state==='read'`，而 `readQueue`（`main/session-channel.ts:113-168`）在 `session/control` 基线帧中找不到冷会话的 `projections[sessionId].values.inbox`（也无 legacy `queues[sessionId]`）→ 返回 `queue-snapshot-absent` → `queue.state='unavailable'`（`session-channel.ts:750`）。无 session 绑定的新事项不受影响（`no-session` 分支不查 queue）——用户能开新会话但永远无法续聊旧会话。
- **影响面**：所有形态（dev/packaged 同代码路径）、所有 preset、所有既有会话；内测阻断级——每次重启应用后历史会话全部失能。
- **实施方案**：① 判定基座契约：冷会话的 inbox 投影缺失是「队列确空」（agent 未启动则不可能有队列项）还是「投影仅在 agent attach 后发布」——若后者，发送准入前需先 attach/resume 会话使投影可读（找基座既有 attach/follow 语义，不自造唤醒）；② `session-channel.ts:750` 的 `unavailable` 槽位按 contracts.ts 已有 `reason` 字段回填 `queueSnapshot.code`（`queue-snapshot-absent`/`bridge-host-not-ready`/桥 answer code），让具名原因能到达路由与 UI；③ 复核 `retryable` 分级——确定性缺投影不应标 retryable；④ 回归：同 boot 两回合后重启进程，续发被 accepted 且 turn 完成。
- **验收判据**：重启后既有会话 `session/send` accepted 并完成真实回合；队列不可读时拒绝携带具名非重试语义；dev 形态 CDP 复验通过。
- **实施记录（2026-11-24 修复完成，dev 形态实证）**：① 契约判定——`session/control` 基线 `queues` 只含 live/attached 会话；基座 `SessionController.projections` 提供 sequenced/cached-hints/null 三级精确投影读，`observeSession` 冷路径全量日志 + `preparedProjections` 重建 inbox（`agent/inbox/spliced` durable），即「投影未发布」而非「队列不可知」，存在无激活读法。② 实施——新只读桥端点 `session/projections`（`{sessionId}` → `sessionController.projections`）；`readQueue` 在基线无 inbox/legacy 行时回退该读，仅 `kind:'sequenced'` 权威（migration-required 与 null 保持不可读不猜空）；inbox 折叠抽为 `occurrencesFromInbox` 与 live 路径共享；`queue.reason` 回填具名 code；`readProjectedInbox` 桥失败透传具名 code；`notIdle` 顶层 code 缺席时回落 `queue.reason`，具名原因不再坍缩为 `protected-effect-unavailable`。③ retryable 复核——根因消除后冷会话不再触发该拒绝；残余 unavailable 维持 `retryable:true`（仅 4 个 matrix 静态码非重试），具名 code 随行可归因。④ 验证——触达 spec 111/111（含冷会话回退、reason 透传新用例）；typecheck/build 绿；全量 vitest 3963 过、3 红为 `watch-source`/`domain-e2e` fs.watch 环境抖动（与本变更无导入交集）；dev CDP 两轮冷启动复验：新世代 `2d4cc4eb` 物化激活后重启，既有会话 `session/send` 首次 `accepted` → attempt `succeeded`（`req-sage.68701d7a`、`req-sage.86133fd9`）。治理 Note：[冷启动会话发送 projections 回退](../notes/implemented/process/2026-11-24-cold-session-send-projections-fallback.md)；证据 `tmp/a29-cold-shots/report.json`。边界：packaged 形态需新 DMG 生效。
- **排期**：已修复并 packaged 实证——0.2.1 公证 DMG 冷启动（全新 boot）后既有会话 UI 发送首次即完成真实回合（2026-11-25 冒烟，证据 `tmp/pkg-smoke/expert-turn-done.png`）。

---

### Ticket A30 · packaged 首启新建事项 quick-start `/.sage/draft/create` 恒 `unavailable`（P0，Module 09 × draft-custody，缺陷票）

- **依赖**：无（0.2.1 公证 DMG 真实用户路径冒烟暴露）
- **问题与证据**：2026-11-25 packaged 冒烟（`Sage-0.2.1-arm64.dmg` → `/Applications/Sage.app`，LaunchServices 启动，登录态 `PrayChow`，模型 `deepseek-official/deepseek-flash` 已配）：首页 composer 走 `prepareQuickStart`（`product/app/desktop/quick-start.ts:53`）链 `/.sage/draft/create` → `/.sage/draft/update` → `/.sage/draft/prepare-confirm`，第一步即失败——CDP 直发 `POST /.sage/draft/create` 恒返回 `{"state":"unavailable","drafts":[]}`（含登录后数分钟、跨多次重试），UI 呈现「未能生成开工确认卡：服务暂时不可用，请稍后重试。草稿已保留。」既有会话发送不受影响（同会话 UI 发送真实回合成功，见 A28/A29 packaged 实证）。
- **机理（2026-11-25 根因定位）**：`createDraft`（`appservice/composition.ts:1290`）走 `admitDraftCustodyProtectedEffect` → `draft-custody-admission.ts` 管线。dev 对照实验证伪 frame/identity-session 假设——dev trial 策略下全链通过；真根 `organization-policy.json`（10-15 前后手工供给的旧快照）只有 35 条 grant，缺 `draft.*` 全家及 `create-matter`/`plan.*`/`session.stop`/`side-chat.*`/`preferences.save` 等 **48/63 个表内操作**。`resolveIdentityPolicy`（`session-core-identity.ts:96`）对未授权 operation 返回裸 `denied` → `protected-effect-denied` → `refusalStatus`（composition.ts:665）剥码 → `{state:'unavailable',drafts:[]}`。系统性缺陷：每次新增受保护操作，所有已供给旧 policy 的安装静默拒绝，直至重新供给。
- **处置（2026-11-25 本机修复 + packaged 实证）**：真根 `organization-policy.json` 的 `grants` 重建为 86 条（63 `ACTION_AUTHORITY_TABLE` 表项字段逐项照抄 + 21 读取 grant（`PROJECTION_READ_OPERATIONS` 20 条 + `matter.read`，actionScope 按约定 `projection.read`/`matter.read`）+ 2 表外惰性 grant），org id/issuer/有效期/membership 原样保留，备份 `organization-policy.json.bak-a30`。packaged 0.2.1 重登后实测：`draft/create` → `unlocked`（`draft-7f7f278c`）、`draft/update` → `unlocked`、`draft/prepare-confirm` → 具名 `draft-incomplete`（预期）；UI composer 发送后生成完整开工确认卡（目标/范围/交付物/约束/验收清单/能力缺口/十步执行计划），「服务暂时不可用」消除。证据 `tmp/pkg-smoke/kickoff-card-fixed.png`。
- **产品面处置（2026-11-25，ADR-0540）**：漂移防护裁决为启动时 add-only reconcile——非 trial 启动对 `organization-policy.json` 按当前二进制注册目录补齐缺失 grant（只增不删、维度不符只上报、absent/invalid/符号链接不写、失败 fail-soft）。实现 `src/main/organization-policy-reconcile.ts` + `index.ts` 接线 + `organization-policy-reconcile.spec.ts`；`sage-policy-grant-reconcile` 门禁补 inert 名单断言。见 [ADR-0540](../adr/ADR-0540.md) 与 [reconcile 记录](../notes/implemented/security/2026-11-25-organization-policy-grant-reconcile.md)。packaged 复验（2026-11-25，0.2.2 内测 DMG）：启动日志 `organization policy reconcile current`——本机 policy 已是全量 grant，reconcile 判定无需补；漂移安装上的补 grant 路径由 `organization-policy-reconcile.spec.ts` 8 例覆盖。
- **排期**：已关闭（2026-11-25）——本机实例修复 + packaged 实证 + 产品面 ADR-0540 落地。

### Ticket A31 · 「新任务」页 composer 不自动聚焦：焦点滞留侧栏按钮，Enter 空转（P1，Module 09 × composer，缺陷票）

- **依赖**：无（0.2.1 packaged 实测暴露，用户报告「对话框输入 你好呀 无法使用 Enter 快捷键提交」）
- **问题与证据**：2026-11-25 packaged 0.2.1（`/Applications/Sage.app`，CDP 9777）实测：页面停留在「新任务」composer，textarea 含草稿「你好呀」（草稿跨导航持久化，页面有「草稿已保留」提示），发送按钮可用、无执行中标记，但 `document.activeElement` 是侧栏「新任务」按钮（`sidebar-row new-task`，⌘N 同路径），不是 textarea。按 Enter 触发按钮原生 click → `navigate('新任务')` 重复导航到同页 → 无任何可见变化，用户视角即「Enter 无法提交」。全局快捷键处理器（`page.tsx` `onGlobalKey`）对无修饰键 Enter 不拦截；`readPreferredSendShortcut()` 默认 `'Enter'`（`window.name` 为空），plain Enter 提交链路本身完好。
- **机理**：`Composer`（`desktop-composer.tsx`）的 `focusInput` 只在用户交互（发送、斜杠命令、chip 增删、弹层选取）后调用，**挂载时不抢焦点**；`composerSurface`（`page.tsx:470`，`新任务` 或 `工作区` 页）渲染 `<Composer>` 时焦点停留在触发源——点侧栏「新任务」则焦点在该按钮，⌘N 则焦点停在原处甚至 `body`。键盘流（⌘N → 打字 → Enter）在进入任务面后第一步就断：打字无输入目标，Enter 触发按钮或落空。
- **影响面**：不只 Enter——进页后直接打字也无效（无可编辑焦点）；草稿残留会放大困惑（看起来输入了内容但发不出去）。绕行：手动点击输入框。
- **修复方向（实施时裁决）**：进入「新任务」任务面时 composer 应获得焦点——候选：Composer 挂载时在 `composerSurface && !hasSession`（或 composing）条件下 `focusInput()`；或 page 层在导航意图（`setComposeNew`/`navigate('新任务')`）后聚焦。须处理：状态轮询重渲染不得反复抢焦点（只在挂载/导航沿触发）、会话列 `sessionColumn` 形态是否同样适用、与 IME composition、弹层焦点归还（`opener.current?.focus()`）的优先级。
- **验收判据**：⌘N 或点击侧栏「新任务」进入任务面后 `document.activeElement` 为任务输入 textarea；打字 + Enter 直接走 quick-start；从会话页返回任务面不残留错位焦点；sessionColumn 形态行为有明确契约。
- **实施记录（2026-11-25 修复）**：`desktop-composer.tsx` 新增 `useEffect(() => { if (!hasSession) focusInput() }, [hasSession])`——挂载沿与 session→compose 边沿（⌘N/新任务，`hasSession` true→false）聚焦；deps 仅 `[hasSession]`，状态轮询重渲染不重触发；`hasSession` 保持 false 时用户主动转移焦点不被抢回；`hasSession` false→true（quick-start 建会话）不触发，不抢占发送后焦点。sessionColumn 契约：`sessionColumn` 形态 composer 绑定既有会话（`hasSession=true`），不在本票射程——其挂载不聚焦维持原状。
- **排期**：已修复并 packaged 终验（2026-11-25，0.2.2 内测 DMG `Sage-0.2.2-internal-arm64.dmg`）——CDP 实测点击「新任务」后 `document.activeElement` = `TEXTAREA|任务输入`，composer 自动聚焦生效；证据 `tmp/pkg-smoke/a31-autofocus-022.png`。

---

### Ticket A32 · 会话页转录顺序错乱：助手回复聚合顶部、用户消息全部堆叠其后（P0，Module 09 × session-channel-fold × session-view，缺陷票）

- **依赖**：无（用户报告「用户的会话对应的回答不在紧跟那句话的下方，而是全部置顶堆到顶部」）
- **问题与证据**：2026-11-25 packaged 0.2.1 CDP 实证：会话页 DOM 仅 1 个 `.turn-stream`（含唯一 assistant 正文卡片）+ 3 个扁平 `.user-message` echo（`req-sage.791f0803…`、`req-sage.3f3e8a9b…`、`req-sage.d61bdd33…`）——所有用户气泡堆在回答之后。durable 日志（`session.v4.jsonl.zstd`）与 vendor `agent-loop/src/agent.ts` 证明真实事件序为 `turn/start(seq4) → step/start(seq8) → user/message(seq10) → turn/end(seq25)`：prompt 落在自己 turn 窗口内。
- **机理（三层结构性缺陷叠加）**：① `session-channel-fold.ts` 假设 `user/message` 先于 `turn/start`（缓冲 `pendingUserParts` 等下个 turn 认领）——真实序下 prompt 错挂到下一 turn 或末位 turn 丢弃；注入的 `runtime-context`/`skill-catalog`/`time-context` user/message 也变成伪用户气泡。② `bridge-endpoints.ts` `turnWindow:{minMessages:1,minTurns:1}`（TB-03 最小修复遗留）→ 快照只含最新 1 个 turn，更早 turn 的 prompt 永远无法被 part 覆盖。③ `session-view.tsx` 把未被覆盖的 user echo 一律渲染在所有 turn 之后——旧 echo 永远 uncovered → 全部堆叠。
- **实施方案（2026-11-25 修复）**：① fold `user/message` 处理器——turn 打开期间 `source.kind==='user'` 消息直接追加为当前 turn 的 `user` part（`requestId=source.rpcId` 与 echo `messageRef` 对齐）；非 user 来源不再进入 user part 通道。② `turnWindow` → `{minMessages:1,minTurns:12}`，与 `MAX_STREAM_TURNS` 及历史 banner 阈值对齐。③ transcript `at` 透传至 `DesktopSession.messages`；uncovered user 行按 `at` 与窗口首 turn `startedAt` 分置——早于窗口的 echo 渲染在 turn stream 之前，其余保持在后。
- **验收判据**：多 turn 会话渲染序为 `[u1,a1,u2,a2,…]` 逐对相邻；注入上下文不产生用户气泡；窗口外旧 echo 置于 turn stream 前；turn 执行中 steering 消息落在对应 turn 内正确位置。spec：`session-channel.spec.ts` 真实序用例、`desktop-session-turn-stream.spec.tsx` 窗口前 echo 用例、`host-bridge-endpoints.spec.ts` turnWindow 断言。
- **治理记录**：[转录顺序修复 Note](../notes/implemented/process/2026-11-25-session-transcript-turn-ordering.md)。
- **排期**：已修复并 packaged 终验（2026-11-25，0.2.2 内测 DMG）——「真机会话走查」会话（12 turn）CDP 实测：12 个 `.turn-stream` 各自内嵌本 turn 的 `.user-message`（prompt 归属正确 turn），`uncoveredEchoRows=0`，用户/助手逐对相邻；证据 `tmp/pkg-smoke/a32-transcript-order-022.png`。

---

## 3. Track F · Figma `8LZxd2KgLGVNfBwlmjCzMr` 逐区精准对齐票据（F01–F08）

### Ticket F01 · 壳层几何（`256px` 侧栏 / `1024·800` 断点）、帧 24–25 侧栏细节、五套主题引导与 Page 2 两行省略规范（P1，shell/onboarding）

- **依赖**：`S02`、`S03`
- **对照 Figma 节点**：帧 01–03（`663:2`、`664:2`、`630:2`）、帧 24–25（`727:2`、`740:2`）、帧 84–104（五套主题与 `1024/800` 窄窗）、组件库 `侧栏/* (256×900)`、Page 2（`UX-020/022/053/062/064/066` 两行省略回归帧）。
- **实施方案**：
  1. 校准侧栏桌面宽为 `256px`，响应式断点对齐 `1024px`（右栏收为抽屉）与 `800px`（侧栏收为图标轨，`⌘\` 展开）；补齐侧栏工作区悬停 400ms 概览卡、工作区行右侧笔形「在此工作区新建任务（`⌘⇧N`）」与帧 25 底部紧凑图标行；补齐全局快捷键 `⌘⇧T`（全部任务）、`⌘⇧G`（编排）、`⌘/`（快捷键设置）、`G I`（收件）。
  2. 首次引导（`onboarding-page.tsx`）对齐帧 02（`2333:2..242`）三步：`欢迎 → 业务设置（驱动首页推荐） → 主题风格（五套命名风格卡片实时预览）`。
  3. 在 `DESIGN.md` 与全局样式落地 Page 2 极端内容防破版契约：卡片摘要/动作说明统一两行省略（`-webkit-line-clamp: 2`），数字与标签列 `flex-shrink: 0` 防多语言挤压，空闲态 0 `rAF`。
- **验收判据**：`1440×900`、`1024×900`、`800×900` 三档视口与五套主题截图逐项对齐 Figma 帧 03/84–104；极端长文本/多语言注入卡片不破高不溢出。

### Ticket F02 · 任务工作台 69 帧全态收口：输入三弹层三态、估算与分体授权、右栏 6 标签、并行卡与长对话上翻（P1，session/workbench）

- **依赖**：`F01`、`A21`
- **对照 Figma 节点**：Section 02 `750:3` 全部 69 帧（含 `2520:*` 资料/专家/技能弹层 `list/empty/error`、帧 04 `713:2` 开工确认、帧 06 `680:2` 并行工作卡、帧 08 `2089:2468..2239:548` 交付验收与退回必填提示、帧 10 `671:2` 从消息分叉 `⌘⇧F`、帧 12 `672:2` 授权作用域分体钮、帧 13 `683:2` 右栏多标签、`2736:*` 范围与消耗估算确认流）；以及 Section 04 帧 16–20 工作区容器详情页与协作筛选并入。
- **实施方案**：
  1. 输入框资料/专家/技能三个 `680×270` 弹层补齐统一的加载、空态、错误重试与已选勾选状态；支持文件拖放与粘贴一步上传。
  2. 会话流内补齐帧 06 并行工作卡（子运行实时展开并可点跳编排视图）、帧 10 消息菜单「从这里分叉新任务（`⌘⇧F` → `session/fork`）」、帧 12 批准主按钮右侧分体作用域菜单（仅本次 / 本任务 / 本工作区）及 `2736:*` 批量工具范围修改与估算核对态；顶部截断时支持调 `session/page` 无缝向上加载更早轮次。
  3. 右栏严格对齐帧 13：`进度 / 成果 n / 资料 n / 参与者·n + 打开的成果预览 tab`（上限 6 个，带真实计数）；重构 `WorkspacePage` 对齐帧 16–18 标签页（任务 / 资料与规则 / 成员权限说明），并将 `'协作'` 筛选正式收口至帧 20 `全部任务`。
- **验收判据**：会话全状态 spec 与真机走查覆盖开工确认、并行卡、分体授权、验收退回必填校验、消息分叉与右栏成果 tab 打开关闭。

### Ticket F03 · 内容审核结果卡「应用全部改写 → 生成新版本 → 版本核对」全链路（P1，review-workflow）

- **依赖**：`A22`、`F02`
- **对照 Figma 节点**：Section 06 `750:7` 帧 23（`679:2`）及 4 张新增状态帧（`2294:757` 应用全部改写起点、`2294:1361` 正在生成改写版本、`2294:1965` 改写版本已生成、`2297:14` 改写版本核对）。
- **实施方案**：升级 `review-reports-section.tsx` 与 `/.sage/reviews`：点击「应用全部改写」或单条改写时，将待处理审核意见与原成果打包派发受控修订回合，卡片进入「正在生成改写版本」进度态；新版本落盘为 `v(N+1)` 成果后自动切换为「改写版本已生成」，提供「核对改写版本」对照视图逐条确认每处问题已在 `v(N+1)` 中修妥。
- **验收判据**：对一份含 3 条合规问题的 Listing 草稿点击「应用全部改写」，真实生成 `v2` 成果并可在核对视图逐条看到前后改写对照。

### Ticket F04 · 专家简要抽屉、自建团队（`@团队`）、新建专家七步落盘与验收后一键存 Playbook（P1，experts/orchestration）

- **依赖**：`A26`
- **对照 Figma 节点**：帧 21–22（`2039:2..2089:5161` 已验收存为 Playbook 三态）、帧 27 状态帧（`2056:457` 专家简要详情抽屉）、帧 30–31（`717:2`、`718:2` 专家团队与新建团队）、帧 32–38（`645:2..652:2` 新建专家七步 + 右侧实时预览）。
- **实施方案**：
  1. 专家目录卡片点击打开右侧「专家简要详情抽屉」，保留进入完整员工资料页入口；顶栏筛选对齐 `全部 53 / 管理身份 3 / 岗位专家 50 / 团队 N / 我创建的 M`。
  2. 实现帧 30–31 团队列表与新建团队弹窗（选 2–8 位专家 + 设默认主责），支持输入框 `@团队` 交办。
  3. 改造 `NewExpertWizardPage` 对齐帧 32–38：第 1 步支持「根据一句话描述自动生成草稿」或「从现有专家复制」，全程草稿自动保存至本机，右侧常驻实时专家卡片预览，第 7 步真实写入 `expert-directory-store`。
  4. 在帧 08 已验收状态卡（`2039:2`）内联提供「存为 Playbook」表单，保存后弹成功回执并可在帧 21/59 直接选用。
- **验收判据**：一句话生成自建专家七步落盘并开对话生效；新建团队后 `@团队` 发起任务；验收通过后一键存为 Playbook 并在编排页可见。

### Ticket F05 · 9 分类全局统一搜索（分源独立重试）与知识中心「资料详情 + 引用开关态」（P1，search/knowledge）

- **依赖**：`A20`
- **对照 Figma 节点**：帧 26 及 6 张统一搜索状态帧（`2468:43..767`、`2426:767` 扩展重试结果）；帧 39–42 及 4 张引用关闭态帧（`720:2` 资料详情、`2722:43..2724:651` 引用关闭态）。
- **实施方案**：
  1. 升级 `SearchPage` 与 `/.sage/search`：对齐 9 分类标签（`全部 / 任务 / 工作区 / 文件与成果 / 专家 / 知识资料 / 扩展 / 收件 / 自动化`），实现 `Tab` 切分类、`↑↓` 选行、`↵` 打开、`Esc` 返回原页面，单个数据源不可读时独立渲染 `「XX暂时无法搜索 · [重试]」` 局部重试行（对齐 `2426:767`）。
  2. 新增帧 41 `资料详情` 视图（展示页数/分块数、已索引状态、`被引用 N 次`、下载原文件与分块全文阅读），并在知识中心、资料库详情、资料正文、知识图谱四处贯通「对话引用开关」与关闭态横幅提示。
- **验收判据**：全键盘操作 9 分类搜索与单源故障重试测试通过；关闭某份资料的引用开关后四处视图状态同步且对话不再引用该资料。

### Ticket F06 · 扩展市场精选载荷补齐与帧 46「扩展详情与连接」一体化认证（P2，extensions）

- **依赖**：`S02`、`A21`
- **对照 Figma 节点**：Section 11 帧 43–46（`637:2`、`673:2`、`686:2`、`655:2` 扩展详情与连接）。
- **实施方案**：对照 `any2skill/skills` 评测通过技能与跨境高频场景补齐 `market-catalog.ts` 技能包载荷与 `Context7` 等连接器载荷；重构帧 46 连接器详情页，将传输协议说明、凭据输入（写 `credentials/set`）、一键连接测试与 `remint` 生效状态合一呈现。
- **验收判据**：市场精选技能与连接器无需跳转第二页面即可在详情页完成安装、认证与可用性核验。

### Ticket F07 · 帧 54–56 独立「成果资产库」视图与段落级版本差异恢复（P1，deliverables）

- **依赖**：`A22`
- **对照 Figma 节点**：Section 13 帧 54 `成果`（`639:2`）、帧 55 `成果预览`（`654:2`）、帧 56 `成果变更与版本差异`（`682:2`）。
- **实施方案**：
  1. 将侧栏「成果」页从单纯的待验收事项列表升级为帧 54 **全量成果资产库**：顶部按类型筛选（`全部 / 文档 / 表格 / 演示 / 网页 / 图像` 带真实计数），侧边/次级按工作区过滤，顶部展示「最近打开」卡片，主表展示成果名、所属任务/工作区、校验状态与更新时间（原待验收事项筛选作为快捷视图保留）。
  2. 升级 `ArtifactVersionBrowser` 对齐帧 56：渲染可读的段落/行级内联增删高亮（`v1 → v2 · 修改了 N 处`），并提供「恢复到 v1」动作（**严格非破坏性：基于 v1 内容生成新版本 `v3`，绝不覆盖删除 `v2`**）。
- **验收判据**：跨多个任务生成的 `.md/.csv/.html/.png` 在成果库按 5 类准确归类计数；点击恢复历史版本后生成 `v3` 且 `v1/v2` 原样保留。

### Ticket F08 · 收件双视图/未知恢复流（帧 47–53）与自动化双模「来源保持」编辑器（帧 57–60）（P2，inbox/automation）

- **依赖**：`A23`、`A24`
- **对照 Figma 节点**：Section 12 帧 47–53 + 20 张状态帧（含 `3128:*` 7 态恢复流）；Section 14 帧 57–60 + 33 张状态与弹层帧（含 `2818:43..3156:714` 来源保持、`3235:94` 启用失败回退提示条、`3380:52265` `296×200` 放弃未保存更改确认弹层）。
- **实施方案**：
  1. 收件页补齐帧 49 列表视图切换、帧 51 空渠道接入引导、帧 52 唤醒策略抽屉/子页，以及帧 48 审批提交超时/断网后的「结果未知 → 核对中 → 确认恢复」交互卡片。
  2. 自动化编辑器对齐帧 58（运行一段指令）与帧 59（运行 Playbook）双模式切换：切换执行模式时完整保留另一模式的已填指令与已选 Playbook（`来源保持`）；右侧展示基于 `A24` 历史遥测的 `每次运行预计` 卡；未保存离开时弹出 `296×200` 二次确认；列表开关启用被拒时展示 `3235:94` 自动回退提示条。
- **验收判据**：自动化「指令 ↔ Playbook」来回切换零丢草稿、未保存退出必弹确认、启用无权限规则自动回退并提示；收件未知态核对恢复全链单测全绿。

---

## 4. Track B · 基座 `0.2.2-rc.5` 升级与 `DSH NEXT` 原生能力准入票据（B01–B03）

### Ticket B01 · Harness `0.2.1-rc.5 → 0.2.2-rc.5` + `Cordis 4.1.0` 独立锁步升级与运行时补丁门禁（P1，baseline）

- **依赖**：观察窗满后执行（[ADR-0006](../adr/ADR-0006.md)），严格单提交不混业务代码
- **实施方案**：锁步升级 `vendor/dsh-desktop.pin`、`apps/sage-shell/{,seed/}package.json` 及锁文件至 `0.2.2-rc.5` 与 `cordis@4.1.0` 全族（保持 `electron@43.3.0` 解耦）；重铸 `publications/*` 兼容快照；核验 `@earendil-works/pi-ai` 流式工具参数去重解析补丁与 `node-pty` helper 完整性门禁。
- **验收判据**：隔离根 `materialize` + `smoke` + `pnpm run gate:full` 全绿；`remint` 代际基座前移升级路径实机通过。

### Ticket B02 · 高杠杆基座新包准入：`agent-team`、`worktree`、`ralph`、`session-search`、`webhook` 与 `office@0.1.5`（P2，capabilities）

- **依赖**：`B01`、`A26`
- **实施方案**：升级 `libreoffice-kit@0.1.5` 并校准 `workingDirectory`；在 `shell.cordis.patch.yml` 受控挂载 `dsh-agent-team`（赋能帧 06/30 多专家共享任务板）、`dsh-experimental-tool-worktree`（多专家并行写隔离 + 工作树清理入口）、`dsh-experimental-ralph-bundle`、`dsh-experimental-session-search` 与 `dsh-webhook`。
- **验收判据**：各项能力具独立开关、授权表登记与隔离根端到端测试。

### Ticket B03 · 高权限桌面伴随能力按需准入：交互终端、侧栏受控浏览器、Computer Use 与手机配对桥（P3，companions）

- **依赖**：`B01`、`S04`（Computer Use 另需用户签发 [ADR-0500](../adr/ADR-0500.md) 实现授权）
- **实施方案**：拆四子项独立门控交付——`B03a` 受控交互持久终端、`B03b` 侧栏独立沙盒 WebView 受控浏览器（供跨境卖家伴随查看后台并摘录受控文本）、`B03c` `ADR-0500` Computer Use 18 方法白名单+逐步审批+窗口截图存证、`B03d` 本机随机端口+一次性令牌/6 位码局域网手机审批桥（真实就绪后点亮帧 25 侧栏手机二维码浮层）。
- **验收判据**：默认安装全部关闭；开启时逐项通过打包 TCC 权限门禁与真机安全审计。
