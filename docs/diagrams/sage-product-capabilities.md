---
title: Sage 功能地图与模块映射
doc_type: architecture
module: product
topic: product-capability-diagrams
status: stable
created: 2026-12-11
updated: 2026-12-11
owner: self
source: human+ai
---

# Sage 功能地图与模块映射

产品主对象是**经营事项**。工作区、会话、项目、浏览器、自动化、专家与模型都是事项的能力或视图，不反向拥有事项生命周期。

状态徽标沿用用户手册 §0.2 的五态口径，不复用为本页自造的等级：

| 徽标 | 含义 |
| --- | --- |
| `[可用]` | 端到端路径跑通，写操作落 `$SAGE_ROOT`，已过单测、门禁与真机验收 |
| `[部分]` | 主路径可用，部分高阶子能力未接通 |
| `[结构]` | 界面可见可交互，未接主进程持久化 provider |
| `[未通]` | 诚实占位入口，点击返回具名未接通原因码 |
| `[射程外]` | 不属于 Sage.app macOS 桌面工作台范畴 |

## 1. 能力域地图

```mermaid
flowchart LR
  ROOT["Sage 桌面工作台<br/>经营事项为主对象"]

  subgraph D1["事项与会话"]
    A1["事项页与三分区名册"]
    A2["Composer 输入区与上下文装配"]
    A3["会话历史、编辑重发、侧聊分支"]
    A4["审批、澄清、队列、计划驱动"]
    A5["运行日志与产物预览"]
  end

  subgraph D2["工作区与文件"]
    B1["工作区采纳与文件变更"]
    B2["工作区规则"]
    B3["附件与文件引用"]
    B4["修改稿原子回写"]
  end

  subgraph D3["垂类专家与技能"]
    C1["53 席跨境电商专家"]
    C2["202 条技能 SOP 简报"]
    C3["专家技能包 agt-NNN 与团队编排"]
  end

  subgraph D4["确定性核算引擎"]
    E1["毛利与保本 ROAS 反推"]
    E2["头程材积重与泡重比核算"]
    E3["Listing 合规与侵权扫描"]
    E4["1688 阶梯 MOQ 与 FOB 报价"]
  end

  subgraph D5["知识、记忆与协作"]
    F1["知识库与知识图谱"]
    F2["记忆条目、候选与提案"]
    F3["Playbook 与 Repo Wiki"]
    F4["协作中心，项目与 Issue 与讨论"]
  end

  subgraph D6["扩展能力"]
    G1["插件与技能与连接器与智能体"]
    G2["MCP 登记与工具 Schema 注入"]
    G3["市场源与获取移除"]
    G4["凭据写入不回显"]
  end

  subgraph D7["消息与通知"]
    H1["消息渠道与收件"]
    H2["应用内、推送、邮件三通道投递"]
    H3["关注与反馈"]
  end

  subgraph D8["自动化与领域来源"]
    I1["自动化定义与运行"]
    I2["排程绑定与监测源"]
    I3["Webhook 来源与工单"]
  end

  subgraph D9["设置、身份与安全边界"]
    J1["设置 24 页签与模型路由"]
    J2["登录登出与授权放行"]
    J3["数据根归属与封印"]
    J4["诊断与运行读数"]
  end

  subgraph D10["云商务"]
    K1["账号、账单、订单、订阅、用量"]
    K2["经 /.sage/cloud-commerce 读取，云端为权威"]
  end

  ROOT --> D1
  ROOT --> D2
  ROOT --> D3
  ROOT --> D4
  ROOT --> D5
  ROOT --> D6
  ROOT --> D7
  ROOT --> D8
  ROOT --> D9
  ROOT --> D10
```

## 2. 首单黄金路径

手册 §1.7 的七步路径，即「一条任务从输入到产出」的主链。

```mermaid
sequenceDiagram
  autonumber
  actor U as 用户
  participant UI as renderer
  participant AS as appservice
  participant PV as main providers
  participant HS as Host 子进程
  participant DR as 数据根

  U->>UI: 配置模型与凭据，绑定工作区与事项
  UI->>AS: 读 /.sage/bootstrap 与 /.sage/state
  AS->>PV: local-system 与 projection-read 准入
  U->>UI: 选专家并一键生成三步计划与交付物模板
  UI->>AS: 写 /.sage/draft 与 /.sage/plans
  AS->>PV: protected-effect 准入，草稿与计划落盘
  PV->>DR: 原子写 matters、sessions、draft 记录
  U->>UI: 补实测数字后发送消息
  UI->>AS: 写 /.sage/session
  AS->>HS: 经帧协议请求会话执行与技能 SOP 注入
  HS-->>UI: 流式回复与工具结果表格
  PV->>DR: 核算结果落 matters/commerce-tool-results
  U->>UI: 侧面板观察文件变化与产物
```

## 3. 能力域到模块的映射

路由段括号内是 `route-authority-matrix.json` 的实测行数：113 行对应 100 个路径常量，13 条路径有 GET 与 POST 双记录。分类合计 read-only 17 / local-system 46 / protected-effect 48 / personal-cloud 2。

| 能力域 | renderer 模块目录 | main 模块目录 | 代表路由段（行数） | 手册章节与状态 |
| --- | --- | --- | --- | --- |
| 事项与会话 | `matter`、`session`、`composer` | `matter`、`session`、`source` | `session`(21)、`draft`(6)、`edit-drafts`(5)、`plans`(1)、`side-chats`(1)、`context`(1)、`run-log`(1)、`actions`(2) | 第二部 §2.1–§2.7 `[可用]` |
| 事项治理与验收 | `matter` | `matter` | `matter`(1)、`matter-admin`(1)、`reviews`(2)、`acceptance`(1)、`state`(1) | 第四部 §4.1 `[可用]` |
| 工作区与文件 | `workspace` | `workspace` | `workspace`(6)、`workspace-rules`(2)、`artifacts`(8)、`attachments`(5) | §2.7 `[可用]` |
| 垂类专家与技能 | `experts` | `extensions` | `experts`(2)、`teams`(2) | 第三部 §3.1–§3.2 `[可用]` |
| 确定性核算引擎 | `composer`、`session` | `commerce` | 无独立路径段，结果注入 `session` 与 `artifacts` | §3.3 `[可用]` |
| 知识、记忆与协作 | `knowledge` | `knowledge`、`memory` | `knowledge`(6)、`memory`(2)、`playbook`(1)、`search`(1)、`collaboration`(1) | §4.2 `[部分]`，知识条目写入排在第八部 Sprint 2 |
| 扩展能力与市场 | `extensions`、`market` | `extensions`、`market` | `extensions`(7，5 个路径)、`credentials`(1) | 第五部 §5.1–§5.2 `[部分]` |
| 消息与通知 | `inbox` | `inbox`、`notification` | `inbox`(4)、`notifications`(1)、`attention`(1)、`feedback`(1) | 手册未单列 |
| 自动化与领域来源 | `automation` | `domain`、`source` | `automation`(1)、`domain`(1)、`external-link`(1) | 手册未单列 |
| 设置与模型路由 | `settings` | `settings`、`runtime`、`observability` | `settings`(2)、`device-preferences`(1)、`preferences`(1)、`model-config`(1)、`diagnostics`(2)、`bootstrap`(1) | 第六部 §6.1 `[部分]` |
| 身份与授权 | `login-page` | `authority` | `login`(1)、`logout`(1)、`approval-grants`(1) | §1.4–§1.5 `[可用]` |
| 云商务 | `settings`（用量与计费页） | `commerce` | `billing`(2)、`cloud-commerce`(2) | 手册未单列；切片 A 客户端已实现，云端资源服务器上线前保持 pending |

## 4. 诚实边界

1. 语音能力本版未提供：设置页无语音页签、无麦克风入口，后端语音设置族已删除。
2. 设置页「网络 / 钩子 / 记忆 / 索引」等观察结构页只展示结构，不保存设置。
3. `Repo Wiki` 与 `Playbook` 有数据文件登记但无独立路由段，读取挂在 `knowledge` 与 `playbook` 上。
4. 云商务客户端与路由已落地，端到端联调待仓外资源服务器上线；`personal-cloud` 分类不写本地副本，云端为权威。
5. 39 篇 `docs/notes/proposed/architecture/` 记录是设计而非实现，例如 Capability Registry 治理、Host live projection、Runtime artifact attestation、External capability evidence、Compatibility Authority。

## 5. 相关记录

- 组件级架构与依赖方向：[Sage 组件级架构图](sage-architecture-components.md)
- 分层与模块职责真值源：[docs/architecture.md](../architecture.md)
- 用户视角完整操作路径：[Sage 用户手册](../product/product-manual-sage-user-guide-and-closure-roadmap-stable.md)
- 路由准入事实：`apps/sage-shell/src/appservice/route-authority-matrix.json`
- 数据文件与写者归属：`apps/sage-shell/src/persistence/data-files.ts`
