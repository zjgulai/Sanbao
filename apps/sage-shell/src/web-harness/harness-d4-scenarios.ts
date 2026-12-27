/** Wave D4 (A08g / A08h): multimodal session scenarios for web-harness (never bundled into Electron desktop-bundle.js). */
import type { HarnessScenarioWireOverrides } from './harness-scenario-presets.js'

export type HarnessD4Scene = '' | 'a08g' | 'a08h'

const D4_AT_1 = '2026-12-27T07:10:00.000Z'
const D4_AT_2 = '2026-12-27T07:10:24.000Z'
const EMPTY_APPROVALS = { state: 'read', pending: [], lapsed: [], receipts: [], activeGrants: [], code: null }

const A08G_MARKDOWN = `\`\`\`sage-inline
{"kind":"tool","label":"已完成德国站 90 天利润与退货核验","status":"done","durationLabel":"0.4s","detail":"样本覆盖 5 款在售商品，缺失广告花费项保持空缺阻断，本次核验未发起任何外部写操作。"}
\`\`\`

已按德国站实测口径完成利润趋势与成本拆解 [^1]，退货原因与毛利敏感度已交叉核对 [^2]。本期全店总净利 €36,480，主推款 SKU-DE-01 贡献净利 €17,794 / 1,842 台（单件净利 €9.66，不含零误差）。以下图表支持切换底层数据表，并在右侧舞台展开全宽视图。

\`\`\`sage-chart
{"kind":"line","title":"德国站净毛利率周趋势","subtitle":"近 6 周实测口径 · 全店总净利 €36,480","unit":"%","colorVar":"var(--sage-d1)","points":[{"label":"W47","value":24.2,"note":"退货率 4.1%"},{"label":"W48","value":25.1,"note":"促销前基线"},{"label":"W49","value":23.6,"note":"海运附加费上浮"},{"label":"W50","value":26.4,"note":"包装降重 80g"},{"label":"W51","value":27.8,"note":"关键词减损"},{"label":"W52","value":28.5,"note":"当前周"}]}
\`\`\`

\`\`\`sage-chart
{"kind":"waterfall","title":"单件毛利成本拆解（SKU-DE-01）","subtitle":"售价 €41.50 · 含 19% 增值税 · 主推款 €17,794 / 1,842 台","unit":"€","steps":[{"label":"售价","delta":41.5,"kind":"start"},{"label":"增值税","delta":-6.63},{"label":"平台佣金","delta":-6.23},{"label":"FBA履约","delta":-5.8},{"label":"广告折算","delta":-3.18},{"label":"头程关税","delta":-4.8},{"label":"采购成本","delta":-5.2},{"label":"单件净利","delta":9.66,"kind":"total"}]}
\`\`\`

\`\`\`sage-table
{"title":"在售商品 5 列盈利明细","subtitle":"全店总净利 €36,480 · 主推款 €17,794 / 1,842 台","filterable":true,"wide":true,"columns":[{"key":"sku","label":"商品编码"},{"key":"site","label":"站点"},{"key":"price","label":"售价","numeric":true,"format":"currency","currencyPrefix":"€"},{"key":"margin","label":"净毛利率","numeric":true,"format":"percent","barColorVar":"var(--sage-d2)"},{"key":"units","label":"30 日销量","numeric":true,"format":"number","barColorVar":"var(--sage-d4)"}],"rows":[{"sku":"SKU-DE-01","site":"德国站","price":41.5,"margin":23.3,"units":1842},{"sku":"SKU-DE-02","site":"德国站","price":24.5,"margin":21.3,"units":980},{"sku":"SKU-FR-03","site":"法国站","price":34.0,"margin":30.2,"units":640},{"sku":"SKU-IT-04","site":"意大利站","price":29.9,"margin":18.7,"units":510},{"sku":"SKU-ES-05","site":"西班牙站","price":27.5,"margin":23.9,"units":430}]}
\`\`\`

\`\`\`excel
=LET(price,41.5,vat,ROUND(price*0.19/1.19,2),fee,ROUND(price*0.15,2),fba,5.8,ads,3.18,freight,4.8,cogs,5.2,price-vat-fee-fba-ads-freight-cogs)
\`\`\`

\`\`\`python
def unit_net_profit(price=41.5, vat_rate=0.19, fee_rate=0.15, fba=5.8, ads=3.18, freight=4.8, cogs=5.2):
    vat = round(price * vat_rate / (1 + vat_rate), 2)
    fee = round(price * fee_rate, 2)
    return round(price - vat - fee - fba - ads - freight - cogs, 2)
\`\`\`

\`\`\`sage-inline
{"kind":"file","name":"德国站Q4利润拆解与定价建议.xlsx","sizeLabel":"42.8 KB","kindLabel":"电子表格","previewSummary":"全店总净利 €36,480 · 主推款 SKU-DE-01 净利 €17,794 / 1,842 台（单件净利 €9.66，零误差闭合），消耗 12 credits。"}
\`\`\`

[^1]: 德国站月度结算对账表 | 覆盖 W47–W52 实测入账数据，已扣除 19% 增值税与退货折损。
[^2]: 售后退货原因抽检记录 | 近 90 天累计 184 笔退货记录，包装破损占比由 18% 降至 7%。`

const A08H_MARKDOWN = `\`\`\`sage-relay
{"fromSeal":"律","fromName":"律衡","toSeal":"叙","toName":"叙事","fromDomain":3,"toDomain":4,"note":"已完成主图合规初审，进入文案与视觉精修"}
\`\`\`

已定位主图中的 1 处夸大宣传风险框与 1 处合规主主体框，可点击编号框与下方清单双向联动，或切换前后滑杆对比查看精修版。

\`\`\`sage-visual
{"title":"主图合规标注与精修对比","subtitle":"SYN0000101 · 300 ml 保温喷雾瓶","beforeLabel":"原图（待改）","afterLabel":"精修图（合规）","boxes":[{"id":"b1","marker":"①","tone":"risk","label":"医疗功效夸大角标","detail":"左上角「医生推荐 · 100% 有效」易触发平台下架风险，建议删除并改为纯白底。","x":14,"y":14,"w":134,"h":40},{"id":"b2","marker":"②","tone":"pass","label":"瓶身主标识清晰合规","detail":"容量与品名位于安全视觉区，无遮挡且对比度达标，可保留原构图。","x":146,"y":62,"w":98,"h":136}]}
\`\`\`

\`\`\`sage-clarify
{"title":"生成最终上架文案前请确认三项参数","prompt":"点选后立即锁定本次草稿口径，预计消耗 8 credits。","submitLabel":"确认并提交","fields":[{"key":"site","label":"目标站点","options":["德国站","法国站","美国站"],"defaultValue":"德国站"},{"key":"shipping","label":"头程物流","options":["空派双清","海运整柜","铁运专线"],"defaultValue":"空派双清"},{"key":"price","label":"目标售价","options":["€29.90","€31.90","€34.90"],"defaultValue":"€31.90"}]}
\`\`\`

\`\`\`sage-draft
{"title":"商品详情五点草稿（德国站）","channelLabel":"可原地微改 · 仅生成草稿不直写店铺","rows":6,"initialText":"1. 细腻均匀喷雾：300 ml 大容量连续雾化结构，适合居家护理与园艺补水。\\n2. 轻盈顺手握柄：符合人体工学按压曲线，单手操作省力不累。\\n3. 食品级瓶体材质：无异味易清洗，宽口设计方便灌装与日常维护。\\n4. 防漏旋转锁扣：密封垫圈稳固贴合，差旅收纳安心不渗液。\\n5. 简约哑光外观：低饱和温润配色，自然融入现代家居空间。"}
\`\`\``

export function buildD4ScenarioMarkdown(scene: Exclude<HarnessD4Scene, ''>): string {
  return scene === 'a08g' ? A08G_MARKDOWN : A08H_MARKDOWN
}

export function buildD4ScenarioWireState(scene: Exclude<HarnessD4Scene, ''>): HarnessScenarioWireOverrides {
  const userText = scene === 'a08g'
    ? '帮我做一份德国站近 6 周净毛利趋势、单件成本拆解与 5 列盈利明细表，并附上计算公式和导出文件。'
    : '请复核这张新品主图的合规风险并给出前后对比，然后确认参数并生成可编辑的五点文案草稿。'
  const assistantText = buildD4ScenarioMarkdown(scene)
  return {
    execution: 'idle',
    lastTurnEnd: 'completed',
    streamBroken: false,
    transcript: [
      { role: 'user', text: userText, source: 'history', at: D4_AT_1, attachments: [], messageRef: `req-d4-${scene}-1` },
      { role: 'assistant', text: assistantText, source: 'history', at: D4_AT_2, attachments: [] },
    ],
    turns: [],
    toolResults: { state: 'read', results: [] },
    sessionApprovals: EMPTY_APPROVALS,
    suggestions: scene === 'a08g' ? ['展开 5 列盈利宽表', '核对退货预提口径'] : ['在右侧舞台精修五点草稿', '切换前后滑杆对比'],
  }
}

export function createD4ScenarioSseResponse(scene: Exclude<HarnessD4Scene, ''>): Response {
  const encoder = new TextEncoder()
  const text = buildD4ScenarioMarkdown(scene)
  const body = `data: ${JSON.stringify({ text })}\n\n`
  return new Response(encoder.encode(body), {
    status: 200,
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' },
  })
}
