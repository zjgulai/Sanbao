---
title: Sage 组件级架构图（运行拓扑 / 分层依赖 / 准入链 / 出货治理）
doc_type: architecture
module: process
topic: architecture-component-diagrams
status: stable
created: 2026-12-11
updated: 2026-12-11
owner: self
source: human+ai
---

# Sage 组件级架构图

本页只画结构，不复述结论。所有数字为 2026-12-11 在本仓实测：`git` HEAD `69806403d`，main 分支。口径真值源见文末表格；文字与源文件冲突时以源文件为准。

产品定位一句话：**面向跨境电商经营的桌面 AgenticOS**——单机 macOS 应用，不是服务端平台。全链路无 TCP 端口。

## 1. 运行拓扑（进程与外部边界）

```mermaid
flowchart TB
  subgraph APP["Sage.app 单机进程树，Electron 43.3.0"]
    RD["renderer 层<br/>src/product/app<br/>React 界面，只经 /.sage 合同取数"]
    subgraph MN["Electron main 进程 src/main"]
      CG["shell/caller-gate<br/>CB1 调用方核验"]
      AS["appservice 层<br/>route-skeleton 路由骨架<br/>准入内核族 + command-pipeline"]
      PV["main providers<br/>session / matter / workspace / knowledge<br/>commerce / extensions / settings / authority"]
      RT["main/runtime<br/>Host 进程管理与代际"]
    end
    HS["Host 子进程 src/host<br/>Cordis 运行时 0.2.2-rc.5<br/>受控方法桥、审批与澄清中继、沙箱 provider"]
  end

  DR[("Sage 数据根 SAGE_ROOT<br/>0700 目录树，与 legacy 数据根隔离<br/>76 个注册数据文件，单写者归属")]
  SE[("root-owner.json<br/>0600 封印，启动期归属校验")]
  CR[("Host credentials<br/>MCP 密钥写入不回显<br/>env 登记 38 项，secret 标记 1 项")]
  XS[("仓外服务，不在本仓代码内<br/>模型中转、MCP 端点、OIDC 身份、云商务资源服务器")]

  RD -->|自定义 scheme 请求| CG
  CG --> AS
  AS --> PV
  PV --> RT
  RT -->|请求帧 fd 3| HS
  HS -->|响应帧 fd 4| RT
  PV --> DR
  PV --> SE
  HS --> CR
  HS -->|出网 https| XS
  PV -->|出网 https| XS
```

读图要点：

1. 三个进程：renderer、main、Host 子进程。`protocol.ts` 是壳与 Host 之间帧协议的唯一家（协议版本 5，帧魔数与 fd 3/4/5 常量由 `sage-shell-pin` 门禁冻结）。
2. Host 由 main 以 `spawn(node, [entry, sageRoot, profileDir])` 启动；Host 失败即 fatal，没有重启预算。
3. `src/host` 是唯一允许读 Cordis 服务源码的树；renderer 与 appservice 都不直接碰上游 DOM 或私有运行时。
4. 出网只有两条腿：Host 侧模型与 MCP 流量、main 侧 `cloud-commerce-client.ts` 的商务流量。商务基址只来自注入变量，打包版无默认基址。

## 2. 源码分层与依赖方向

依赖方向的唯一事实源是 `scripts/gates/sage-architecture-rules.mjs` 的 `LAYER_RULES`。下图按该表逐条画边，箭头指向被允许 import 的层。

```mermaid
flowchart BT
  base["base<br/>零依赖原语"]
  protocol["protocol<br/>壳与 Host 帧协议"]
  domain["domain<br/>事项状态机、协作对象"]
  security["security<br/>身份策略、Capability Registry、OIDC 原语"]
  profile["profile<br/>数据根路径、profile 物化、pin 兼容判定"]
  persistence["persistence<br/>数据文件注册表与原子写"]
  product["product<br/>合同、主题 token、专家与技能、商务与模型规则"]
  appservice["appservice<br/>路由骨架、DTO、准入内核、组合根"]
  host["host<br/>Cordis Host 子进程"]
  renderer["renderer<br/>src/product/app 界面"]
  main["main<br/>Electron 主进程"]

  protocol --> base
  domain --> base
  profile --> base
  product --> base
  product --> domain
  security --> base
  security --> domain
  persistence --> base
  persistence --> domain
  persistence --> security
  persistence --> profile
  host --> base
  host --> protocol
  host --> profile
  appservice --> base
  appservice --> protocol
  appservice --> domain
  appservice --> security
  appservice --> product
  renderer --> base
  renderer --> domain
  renderer --> product
  renderer --> appservice
  main --> base
  main --> protocol
  main --> domain
  main --> security
  main --> profile
  main --> persistence
  main --> product
  main --> appservice
```

三条例外与约束（图上看不出的部分）：

1. `renderer → appservice` 只允许 `appservice/contracts` 与 `appservice/action-confirmations` 两个入口，其余判红。
2. 现存唯一豁免：`product/plugin-inventory-projection.ts → product/app/desktop/extensions/extensions-controller`，type-only 引用；豁免表只减不增。
3. 文件级值导入环、规范原语唯一定义、`HOST_LIB_FILES` 对账同样由该项门禁断言，本图未表达。

## 3. 一次写路径的准入链

矩阵实测：100 个路径常量、113 行方法记录（13 条路径有 GET 与 POST 双记录），分类分布 read-only 17 / local-system 46 / protected-effect 48 / personal-cloud 2；113 行 `currentAuthority.status` 全部 `compliant`。

```mermaid
sequenceDiagram
  autonumber
  participant RD as renderer
  participant CG as caller-gate CB1
  participant AS as appservice 路由骨架
  participant AD as 准入内核
  participant PV as main provider
  participant ST as 数据根或 Host

  RD->>CG: 自定义 scheme 请求一个 /.sage 路径
  CG->>CG: 六项核验，URL、Origin、frame 就绪、frame 未污染、活动会话、读策略
  CG->>AS: 通过则交给路由骨架做方法与字段语法校验
  AS->>AD: 按 classification 选择准入内核
  AD->>AD: unavailable-first，缺证据即拒，返回具名码
  AD->>PV: 放行后调用该路由登记的 provider
  PV->>ST: 写数据根，或经帧协议请求 Host
  ST-->>PV: 结果
  PV-->>RD: DTO 回执，未接线能力显式降级为 unavailable
```

四类准入内核与分类一一对应：`projection-read-admission`（read-only）、`local-system-admission`（local-system）、`protected-effect-admission`（protected-effect）、personal-cloud 走云端授权且不在本地留副本。另有 `identity-route-gate`、`auth-lifecycle-admission`、`matter-governance-admission`、`draft-custody-admission`、`device-instance-config-admission` 与 `action-confirmations` 作为专项闸门。

## 4. 治理与出货面

```mermaid
flowchart LR
  subgraph SRC["仓内活动面"]
    SH["apps/sage-shell<br/>产品壳与宿主"]
    DOC["docs 与 assets<br/>ADR 651 篇、Figma 参照、专家源数据"]
  end

  subgraph GV["治理仪器"]
    GT["scripts/gate.mjs<br/>SAGE_CHECK_NAMES allowlist"]
    GS["scripts/gates<br/>68 个实现文件，列表读数 64 项"]
    EX["exemptions.json<br/>只减不增"]
  end

  subgraph PK["packaging-sage 出货链"]
    P1["produce-inputs"]
    P2["assemble"]
    P3["sign 与 sign-local"]
    P4["dmg"]
    P5["notarize"]
    P6["release-update-feed"]
  end

  VN["vendor/dsh-desktop pin<br/>只读基座参照"]
  SD["apps/sage-shell/seed<br/>npm 精确版本，dsh 0.2.2-rc.5"]
  OUT["Sage.app 0.2.6 build 1<br/>Developer ID 签名与公证产物"]

  SH --> GT
  DOC --> GT
  GT --> GS
  GS --> EX
  VN --> P1
  SD --> P1
  SH --> P1
  P1 --> P2 --> P3 --> P4 --> P5 --> P6
  P5 --> OUT
  GT -->|提交前 quick，推送前 full| P1
```

出货面红线：本机自签或未公证产物只用于受控内测，不构成公开发布证据；`packaging/` 旧发布链已退役，只走 `packaging-sage/`。

## 5. 已实现与仅设计的边界

| 面 | 状态 | 判据 |
| --- | --- | --- |
| 壳层、appservice 准入、数据根归属、扩展与 MCP、云商务客户端 | 已实现且进门禁 | `pnpm run gate` quick 实测 62 项通过、退出码 0 |
| Capability Registry 先治理后接线、Host live projection、Runtime artifact attestation、External capability evidence、Compatibility Authority | 仅设计 | `docs/notes/proposed/architecture/` 39 篇；accepted ADR 不等于实现已进入当前基线 |
| 自动更新分发、商店上架、公开下载入口 | 未确认 | 更新 feed 靠 `SAGE_UPDATE_FEED_URL` 注入，无内置默认值 |

## 6. 口径真值源

| 图形元素 | 真值源 |
| --- | --- |
| 进程与分层职责 | [docs/architecture.md 第 3.1 节](../architecture.md) |
| 依赖方向边 | `scripts/gates/sage-architecture-rules.mjs` 的 `LAYER_RULES` 与 `LAYER_EXCEPTIONS` |
| 帧协议常量 | `apps/sage-shell/src/protocol.ts` |
| Host 启动形态 | `apps/sage-shell/src/main/runtime/host-process.ts` |
| 路由数与准入事实 | `apps/sage-shell/src/appservice/route-authority-matrix.json` |
| 数据根与隔离断言 | `apps/sage-shell/src/profile/paths.ts`、`apps/sage-shell/src/main/authority/root-owner.ts` |
| 数据文件与写者 | `apps/sage-shell/src/persistence/data-files.ts` |
| 环境变量登记 | `apps/sage-shell/src/base/env-registry.ts` |
| 生效语义与同步红线 | [docs/architecture.md 第 1 节末段](../architecture.md) |
| 出货链 | `packaging-sage/README.md` 与同目录脚本 |

功能面与模块映射见 [Sage 功能地图与模块映射](sage-product-capabilities.md)。
