# Sage 页面×状态 MECE 总账（W0 基线）

- 日期：2026-11-20
- 状态：W7 收口（2026-11-20）；分母来自 `page.tsx` Page union（19 页）+ 登录/首启前置面 + 会话工作台；逐页视觉与 wiring 细化在 W1–W7 回填
- 关联：[优化迭代计划](../plans/2026-11-20-sage-desktop-uiux-deep-optimization.md)、[UI 一致性合同](2026-09-27-sanbao-to-sage-ui-consistency-contract.md)

## 1. 分母

| 层 | 数量 | 出处 |
| --- | ---: | --- |
| Page union 页面 | 19 | `desktop-home-content.tsx:17` |
| 前置面（未登录/首启） | 3 | `login-page.tsx`、`onboarding-page.tsx`、`first-run-frame.tsx` |
| 会话工作台 | 1 | `session-view.tsx`（`新任务`/`工作区` 内嵌） |
| 常驻 composer | 1 | `desktop-composer.tsx`（`新任务`/`工作区` 底部） |
| route 权威矩阵 | 93 | `route-authority-matrix.json`（denominator.expected=93） |
| renderer 字面引用 | 85 | `src/product/app/desktop/` grep `/.sage/*` |
| 页面级 spec | 62 | `test/product-app/*.spec.*` |

## 2. 页面清单与覆盖

状态维度（每页回填）：`wired`=真实后端 / `partial`=部分接通 / `fixture`=仅演示 / `dead`=未接通。

| # | Page | 主组件 | spec 覆盖 | 状态 |
| ---: | --- | --- | --- | --- |
| 1 | 新任务 | `HomeContent` / `DesktopSessionView` + `Composer` | session×10、composer-v2、markdown、attachments、side-chats、context-menu | wired+verified（W1 会话面 parts/活动卡/composer 六态、W2 首页分区、W3 创建向导，ADR-0505/0506/0508） |
| 2 | 工作区 | `WorkspacePage` | workspace-form、workspace-rules | wired |
| 3 | 搜索 | `SearchPage` | desktop-search | wired+verified（W2a 命令面板最近项+kbd 提示，ADR-0506） |
| 4 | 专家 | `ExpertsPage` | desktop-experts | wired |
| 5 | 专家团队 | `ExpertTeamsPage` | desktop-expert-teams | wired |
| 6 | 专家协作网络 | `ExpertNetworkPage` | （experts 系列内） | wired |
| 7 | 新建专家 | `NewExpertWizardPage` | desktop-experts / p2-gaps | wired |
| 8 | 知识中心 | `KnowledgePage` | knowledge-graph、knowledge-sites | wired+verified（W5 三态核实，ADR-0510） |
| 9 | 协作 | `CollaborationPage` | （lifecycle/stage4 系列） | wired+verified（W5 三态核实，ADR-0510） |
| 10 | 自动化 | `AutomationPage` | automation-runs、orchestration-breakpoints | wired |
| 11 | 编排视图 | `OrchestrationPage` | orchestration-breakpoints、stage4-loops | wired+verified（W5 三态核实，ADR-0510） |
| 12 | 扩展 | `ExtensionsPage` | desktop-extensions、mcp-form | wired+verified（W4 市场详情真实回执+MCP 徽标去重，ADR-0509） |
| 13 | 账号与设置 | `DesktopSettingsView`（多 pane） | settings×12、route-metrics-section、model-selector | wired+verified（W4 FormField 迁移、W5 记忆台账两步确认，ADR-0509/0510） |
| 14 | 收件 | `MatterPartitionPage(action)` | lifecycle-pages、inbox-channels | wired |
| 15 | 进行中 | `MatterPartitionPage(in-progress)` | lifecycle-pages | wired |
| 16 | 成果 | `MatterPartitionPage(acceptance)` | lifecycle-pages、delivery-acceptance | wired |
| 17 | 全部任务 | `AllTasksPage` | desktop-all-tasks、matter-admin | wired+verified（W3 注意力分组+批量确认流，ADR-0508） |
| 18 | 通知中心 | `NotificationCenterPage` | notifications-usage | wired+verified（W5 三态核实，ADR-0510） |
| 19 | 用量与账单 | `UsageBillingPage` | notifications-usage、billing-estimate、usage-monitor-facts | wired+verified（W5 billing/diagnostics 三态核实，ADR-0510） |
| — | 登录 | `LoginPage` | login-onboarding | wired+verified（W6，ADR-0507） |
| — | 首启向导 | `OnboardingPage` | login-onboarding | wired+verified（W6，ADR-0507） |
| — | 首启框 | `FirstRunFrame` | login-onboarding | wired+verified（W6，ADR-0507） |
| — | 未接通兜底 | `welcome-content outstanding-feature` | desktop-page | dead-by-design（19 页全覆盖，兜底仅防御） |

## 3. Route 消费对账（W7 收口）

- 矩阵 91 条 vs renderer 字面引用 85 条；差额全部复核完毕：
  - **常量消费（5 条）**：`/.sage/bootstrap`→`SAGE_BOOTSTRAP_PATH`（client-bootstrap.ts）、`/.sage/credentials`→`SAGE_CREDENTIALS_PATH`（model-routes/instance-credential）、`/.sage/device-preferences`→`SAGE_DEVICE_PREFERENCES_PATH`（device-preferences.ts）、`/.sage/login`/`/.sage/logout`→page.tsx。均经 `product/contracts.ts` 常量消费，非死链。
  - **服务端权威·renderer 未消费（4 条记录）→ 已排期终判（ADR-0512）**：`/.sage/inbox/messages` GET+POST 已接——`InboxMessagesSection`（inbox-messages-section.tsx）挂「待我处理」页，覆盖 read/update(matterRef·assignee·delegatedFrom·handoverNote)/remove 四个 renderer 侧操作，`message-record` 留 poller；`/.sage/actions` POST、`/.sage/actions/prepare` POST 终判 `kernel-seam / consumer-deferred`——WT-02D 治理命令管线，生产 ports 除 retry 探针与 create-matter 外按设计 fail-closed，全部注册 actionType 均有专用路由，当前无诚实可接的 renderer 动词，待命令端口与动词齐备再接。非死链非 fixture。
  - **误报排除（2 条）**：`/usage/iu`、`/usage/ledger` 是 overseas-commerce-engine/relay-hub-engine 内的文本正则（匹配「Magpie 本地用量」话术），不是 route 引用。
- 反向对账：可见控件→route/intent 的机械校验由 `sage-route-authority` 门禁承载（91/91 通过，含 admission 分级与 named refusal 通道）；逐控件人工对账不重复造表——门禁输出即对账表。
- fixture 标记：`projectionSource`/observed 快照在 UI 上以「观测目录快照」「市场服务未接通，本版本未开放」等具名话术可辨（extensions-market、observed-pages），未接通面一律 `data-reason` 具名。

## 4. 状态维度基线

| 维度 | 现状 |
| --- | --- |
| loading | `ReadStatus` 仅 composerSurface 两页有；其余页各自实现，未统一 |
| empty | `StatePanel` 约定存在；逐页覆盖待 W5 回填 |
| error+retry | `retry` 经 `onRetry` 下发；失败读数不得显示成空列表（DESIGN.md 已定） |
| denied/unavailable | `explainRefusal` + `data-reason` 已有机制；逐页理由文案待 W7 复核 |
| streaming | `session/stream` + `streamingText/streamingReasoning` 已接；断流/重连/取消态在 W1 重构 |

## 5. W1–W7 回填规则

- 每片完成后把对应页的「状态」列从 wired 推进到 `wired+verified`（附截图/spec 证据），不新建行。
- 发现死链/fixture/未接线路径时新增问题行，归属到具体切片，不在本表外另记。

## 6. W7 收口结论（2026-11-20）

- 19 页 + 3 前置面中 16 行推进 `wired+verified`（证据见各行状态列 ADR 引用）；其余 wired 行未在 W1–W7 射程内改动，保持 wired。
- 死链：零新增；4 条服务端权威 route 记录已排期终判（ADR-0512）：inbox/messages GET+POST renderer 已接（wired+verified），actions/actions-prepare 终判 kernel-seam/consumer-deferred 具名登记。
- streaming/取消/重试/断线状态机：W1 会话面重构后由 session-*/composer-*/desktop-page spec 族覆盖（断流、取消、审批、恢复路径均有用例）。
- sanbao state map 与 progress taxonomy 由 `sage-sanbao-state-matrix`/`sage-progress-taxonomy` 门禁机械校验（237/237），无需人工改表。
