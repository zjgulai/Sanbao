import {
  parseCommerceDiagnosticsDTO,
  parseContentReviewReport,
  type CommerceDiagnosticsDTO,
  type ContentReviewReportDTO,
  type MetricCell,
  type ReviewProposal,
} from '../../domain/evo-contracts.js'
import { COMPLIANCE_RULES } from './overseas-commerce-engine.js'

/**
 * Wave S2B structured card DTO builders extracted from overseas-commerce-engine.ts
 * to keep shared product-logic files under the 800-line threshold (ADR-0429 D68).
 */
export function buildCommerceDiagnosticsDTO(text: string): CommerceDiagnosticsDTO | null {
  if (!/诊断|经营分析|店铺表现|roas|广告花费|访客|conversion|cvr|gmv/iu.test(text)) return null
  const sessionsMatch = text.match(/(?:访客(?:数)?|流量|sessions?)\s*[:=：]?\s*(\d+(?:\.\d+)?)/iu)
  const cvrMatch = text.match(/(?:转化率|cvr|conversion(?:\s*rate)?)\s*[:=：]?\s*(\d+(?:\.\d+)?)\s*%?/iu)
  const adSpendMatch = text.match(/(?:广告(?:费|花费|支出)|ad\s*spend)\s*[:=：]?\s*\$?(\d+(?:\.\d+)?)/iu)
  const revMatch = text.match(/(?:销售额|gmv|营收|revenue)\s*[:=：]?\s*\$?(\d+(?:\.\d+)?)/iu)
  if (sessionsMatch === null && cvrMatch === null && adSpendMatch === null && revMatch === null) return null

  const periodLabel = '本轮输入'
  const sessions: MetricCell = sessionsMatch !== null
    ? { state: 'ok', value: Number(sessionsMatch[1]), periodLabel }
    : { state: 'missing', periodLabel }
  const conversionRatePct: MetricCell = cvrMatch !== null
    ? { state: 'ok', value: Number(cvrMatch[1]), periodLabel }
    : { state: 'missing', periodLabel }
  const adSpendVal = adSpendMatch !== null ? Number(adSpendMatch[1]) : null
  const revVal = revMatch !== null ? Number(revMatch[1]) : null
  const adSpend: MetricCell = adSpendVal !== null
    ? { state: 'ok', value: adSpendVal, currency: 'USD', periodLabel }
    : { state: 'missing', periodLabel }
  // 查算分离：缺广告花费或销售额时 ROAS 必须保持 missing，严禁补 0。
  const roas: MetricCell = adSpendVal !== null && revVal !== null && adSpendVal > 0
    ? { state: 'ok', value: Math.round((revVal / adSpendVal) * 100) / 100, periodLabel }
    : { state: 'missing', periodLabel }

  const derivedInsights = roas.state === 'missing'
    ? [{ hypothesisId: 'hyp-roas-gap', statement: '当前缺少完整广告花费或销售额数据，暂无法计算真实 ROAS；请先补充投放账单或订单流水。' }]
    : [{
        hypothesisId: 'hyp-roas-eval',
        statement: roas.value < 2
          ? `当前表观 ROAS 为 ${String(roas.value)}x，建议复核落地页转化承接与高花费否定词。`
          : `当前表观 ROAS 为 ${String(roas.value)}x，处于正向回流区间，可由广告专家继续排查边际放量空间。`,
      }]

  return parseCommerceDiagnosticsDTO({
    coreMetrics: { sessions, conversionRatePct, adSpend, roas },
    derivedInsights,
    actions: [
      {
        actionId: 'diag-save-report',
        label: '保存为成果文件',
        intent: 'save_deliverable',
        availability: 'ready',
        payload: { summary: '跨境店铺经营诊断卡片已存档' },
      },
      {
        actionId: 'diag-dispatch-expert',
        label: '指派专家复核',
        intent: 'dispatch_expert',
        availability: 'ready',
        payload: { expertId: 'agt-ad', prompt: '请结合上述核心指标与缺口继续给出可执行优化建议' },
      },
    ],
  })
}

export function buildListingContentReviewReport(text: string): ContentReviewReportDTO | null {
  const lines = text.split('\n')
  const proposals: ReviewProposal[] = []
  let seq = 0
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const lineText = lines[lineIdx]!
    for (const rule of COMPLIANCE_RULES) {
      const matched = lineText.match(rule.pattern)
      if (matched === null || matched[0].trim() === '') continue
      seq += 1
      proposals.push({
        proposalId: `prop-${String(seq)}`,
        occurrenceRef: {
          filePath: 'listing-input.md',
          revisionId: 'rev-1',
          startLine: lineIdx + 1,
          endLine: lineIdx + 1,
          exactQuote: matched[0],
        },
        replacementText: rule.replacement,
        ruleCitation: rule.category,
      })
      if (proposals.length >= 20) break
    }
    if (proposals.length >= 20) break
  }
  if (proposals.length === 0) return null
  return parseContentReviewReport({
    baselinePackageRevisionId: 'rev-1',
    coverageState: 'complete',
    riskSummary: 'has_risk',
    operationState: 'idle',
    proposals,
  })
}
