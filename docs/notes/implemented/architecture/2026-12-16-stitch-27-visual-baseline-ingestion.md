---
title: Stitch SageOS 2.7 视觉基线入库与完整性门禁
doc_type: architecture
module: architecture
topic: stitch-27-visual-baseline-ingestion
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
source: human+ai
---

# Stitch SageOS 2.7 视觉基线入库与完整性门禁

- 上游：[T-01 线上权威转移 Note](../surface/2026-12-16-stitch-online-visual-authority.md)（本票是它的执行面）
- 关联：[ADR-0653](../../../adr/ADR-0653.md)（Stitch SageOS 2.7 为唯一视觉权威；其 D1 已由 T-01 取代）
- 同族前科：[复发故障总账](../../../pitfalls-playbook.md) P-02（仪器假绿）、P-01（未验证的事实被钉进出货面）、P-07（一条事实多个家）
- 门禁：`gate:stitch-baseline-integrity` + `gate:stitch-baseline-integrity-selftest`

## Problem

视觉真源转到线上 Stitch 项目后，仓内需要一份**可复现、可核对**的基线，否则「按真源对齐」仍然没有机器判据：

1. 线上导出与本地导出**字节不同**：线上 HTML 内联了两个共享块并带导出标记，本地副本没有。实测 133 屏原始字节 sha256 交集 **0/133**，按归一化口径后交集 **133/133**。不定义归一化口径，「基线」就没有可比形态。
2. 画板 HTML 在仓外（`sage_evo_v5/stitch_sageos/` 被 `.gitignore:18` 整目录忽略），异机取不到——与 T-01 修掉的「权威指向不可达目录」是同一类问题。
3. **唯一存在的像素比较器不可用**：`scripts/visual-fidelity/compare.mjs` 无条件 `exit(0)`、无阈值、无尺寸校验、丢 alpha、无阳性对照，且不在任何门禁里；仓内已存证据显示「16 格深灰 = 1.000」（`assets/sage-reference/screenshots/2026-10-21-p06-appearance/…json`）。

## Decision

1. **D1（归一化口径只有一个家）**：新 `scripts/stitch/stitch-baseline.mjs` 是归一化规则的唯一定义处，同步器与门禁都从这里取。两份规则会漂移，而漂移时没有任何仪器会说话（P-07）。它处理两类导出标记：
   - `data-stitch-original-{src,href}`：共享块来源（`../../tailwind.config.js`、`../../sage-craft.css`）；
   - `data-stitch-vh="A===B"`：视口类被字面量化（`min-h-[1024px]` ← `min-h-screen`）。
   共享块**按导出标记识别**，不按「第一个 `<style>`」——实测每屏有 1–18 个 `<style>`，按位置猜会错。
   归一化**不碰** `data-design-text-token`（设计令牌的追溯链，删它即切断 provenance）。
2. **D2（基线入库，存 raw 不存归一化副本）**：133 份**线上原始字节**入库到 `assets/stitch-design-system/baseline/2.7/<screenId>.html`；归一化形态由门禁**现场重算**，不落盘第二份——否则一份内容两个家。索引 `docs/specs/stitch-27-baseline-index.json` 记每屏的 `rawSha256` / `normalizedSha256` / `screenOnlySha256`、共享块指纹、视口与分母计数。
3. **D3（期望值的期望值写在门禁里）**：`scripts/gates/stitch-baseline-integrity.mjs` 的 `PIN` 常量钉住项目 id、端点、designMd 指纹、归一化口径版本与屏数 133。**不从索引自证**（P-07）。改 PIN 必须与内容变更同提交。
4. **D4（门禁守「期望值没被换掉」）**，七条判据：索引可达且形状正确；PIN 对钉；逐屏 raw 存在且字节与 sha 相符；归一化现场重算且幂等；**幽灵文件双向相等**（多一个或少一个都判红）；凭据与机器路径零残留；分母守恒（`counts.expected` = 屏数 = 各状态桶之和）。
5. **D5（反向自测 16 条）**：每条判据都要有能判红的反例，且**红得精准**——改一个资产 1 字节只能红那一个屏，不得牵连其余。反例全在内存里造，不碰真实 checkout。
6. **D6（传输形态写进代码注释）**：本机 `HTTPS_PROXY=http://127.0.0.1:7890`；Node 的 `fetch`（undici）**不读** `HTTPS_PROXY`（实测直连超时 `UND_ERR_CONNECT_TIMEOUT`），而 `curl` 与 Python `urllib` 读代理变量——同一台机器「一边通一边不通」是**仪器差异**不是服务不可用。且该代理**只支持 HTTP 转发、不支持 CONNECT**（隧道请求发出后无响应，表现为 `unsettled top-level await`）。故同步器显式实现「有代理走 HTTP 转发、无代理直连」两条路径，零第三方依赖。
7. **D7（网络瞬时故障必须重试）**：拉 133 屏实测偶发 `HTTP 502`。重试口径：**只重试瞬时故障**（网络错误与 5xx），4xx 不重试（那是请求本身错了）；指数退避，最多 4 次；仍失败则抛出，**不静默产出半份索引**。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| 只入库 hash 索引，HTML 留仓外 | 否决（用户裁定 2=A）。仓内留真源可读副本，异机不依赖仓外目录；HTML 可 diff、可 grep。代价：+7.5 MB 文本（`.git` 已 830 MB，+0.9%），且 133 份全部外链 Tailwind CDN 与 Google Fonts，**入库不等于可离线渲染**。 |
| 入库 133 张基准 PNG | 否决。二进制不可 diff，体积约 44 MB；且画板自声明视口不统一（7 种，`1280x884` 占 108），PNG 基线的几何判据不可信。 |
| 入库归一化后的 HTML（只存一份归一化形态） | 否决。线上原始字节是 provenance（可回溯到线上资源），归一化形态由门禁现场重算——落盘两份等于一份内容两个家。 |
| 归一化规则写在门禁里、同步器复用 | 否决。语义上归一化属于「导出格式的解读」，门禁只是它的消费者；放门禁会让同步器反向依赖判据层。 |
| 用全局 `fetch` 拉取 | 否决。它不读 `HTTPS_PROXY`，在本机与 CI 给出两种结论（P-93 同族：仪器差异被读成产品缺陷）。 |
| 5xx 也当永久失败不重试 | 否决。实测 133 屏拉取必然遇到瞬时 502，不重试等于基线刷新不可靠。 |
| PIN 从索引读取 | 否决。那是「期望值的期望值来自期望值」，等于没有 PIN（P-07）。 |

## Consequences

- 仓内有了 133 屏真源的**可核对副本**与一份机器可读索引；`docs/specs/stitch-27-baseline-index.json` 的分母 133 与契约 `prototypeDirs` 同源。
- 基线锚**已按预期抓到一次真源变更**：同一屏在两次拉取之间 sha256 从 `49cbd773` 变为 `9c6620a4`，差异不是导出器抖动，而是 3 个键从「无」变为「有值」（`#c8c0b4` / `#e8b4bc` / `#25221d`）——即 2026-12-16 上传 6 个暗面键造成的真实内容变更。
- 顺带发现并已修正：仓外本地导出快照是**上传前**的版本，因此此前生成的 per-theme 权威 fixture 带旧值；已改从线上实拉重生成（schema v2），与仓内 `DESIGN.md` 的默认主题明暗**逐值 0 不一致**。
- `gate:stitch-baseline-integrity` 进入 `scripts/gate.mjs` 的 `CHECKS`、`SAGE_CHECK_NAMES` 与 `scripts/gate-scope.test.mjs` 的 `REQUIRED_SAGE_CHECKS` **三处**（漏第三处 CI 直接红；`gate-scope.test.mjs` 用 `deepEqual` 比对**顺序**，故三处次序必须一致）。
- **仍然欠账**：`compare.mjs` 未重写（无条件 `exit(0)`、无阈值、丢 alpha、无阳性对照、不在门禁里）。本票只保证**期望值没被换掉**，不比较像素——像素层是 `stitch-visual-parity` 的射程，且必须先让 `compare.mjs` 有区分力（阴性对照 + 阳性对照 + 变异电池），否则任何 ratio 数字都没有信息量。

## Verification

- `node --test` 三个文件共 **35/35 通过**（`stitch-baseline.test.mjs` 8 条、`sync-baseline.test.mjs` 11 条、`stitch-baseline-integrity.test.mjs` 16 条）。
- 线上实拉 133 屏，索引 133 条、唯一 `normalizedSha256` 133 个、`counts` 守恒（expected = synced = pending = 133）。
- 与仓内 `apps/sage-shell/DESIGN.md` 默认主题明暗逐值交叉核对：**0 不一致**。
