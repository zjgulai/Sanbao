/** Renderer-side write contract for the review route (`/.sage/reviews`, Figma S023).
 *  Reads ride the `/.sage/state` `reviews` slot (see client.ts DesktopReviews);
 *  this module owns only the decision writes the session review card sends. */

import type { ContentReviewReportDTO } from '../../../../domain/evo-contracts.js'

export interface ReviewWriteResult {
  readonly state: string
  readonly id?: string
  readonly code?: string
  readonly message?: string
}

export async function postReview(body: Record<string, unknown>): Promise<ReviewWriteResult> {
  const response = await fetch('/.sage/reviews', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return await response.json() as ReviewWriteResult
}

function reviewVerdictLabel(summary: ContentReviewReportDTO['riskSummary']): string {
  if (summary === 'has_risk') return '发现高危风险项'
  if (summary === 'no_known_risk') return '已覆盖检查未发现风险'
  if (summary === 'unverified_risk') return '存在未核实风险'
  return '暂无审核项'
}

export async function applyContentReviewReport(
  matterRef: string,
  report: ContentReviewReportDTO,
  artifactIdOverride?: string,
): Promise<ContentReviewReportDTO | null> {
  const cleanMatterRef = matterRef.trim()
  if (cleanMatterRef === '') return null
  const artifactId = (artifactIdOverride ?? report.baselinePackageRevisionId).trim()
  if (artifactId === '') return null
  const findings = report.proposals
    .map((proposal) => ({
      category: '内容规范',
      severity: 'medium' as const,
      quote: proposal.occurrenceRef.exactQuote.trim(),
      suggestion: proposal.replacementText.trim(),
      basis: proposal.ruleCitation.trim().slice(0, 500),
    }))
    .filter((entry) => entry.quote !== '' && entry.suggestion !== '')
    .slice(0, 200)
  try {
    const created = await postReview({
      action: 'report-create',
      matterId: cleanMatterRef,
      artifactId,
      verdict: reviewVerdictLabel(report.riskSummary),
      expertIds: ['AGT-001'],
      findings,
    })
    if (created.state !== 'saved' || typeof created.id !== 'string' || created.id === '') return null
    const applied = await postReview({
      action: 'report-apply-all',
      reportId: created.id,
    })
    if (applied.state !== 'saved' || typeof applied.id !== 'string' || applied.id === '') return null
    return {
      ...report,
      operationState: 'saved_pending_recheck',
      newPackageRevisionId: applied.id,
    }
  } catch {
    return null
  }
}
