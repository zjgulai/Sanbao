import { useEffect, useMemo, useState, type ReactNode } from 'react'

import type { ContentReviewReportDTO, ReviewProposal } from '../../../../domain/evo-contracts.js'
import { isReviewFullyClear, reviewOperationState } from '../../../../domain/evo-contracts.js'
import { SegmentedControl, type SegmentedOption } from '../ui/segmented-control.js'
import { applyProposalsByOccurrence, type OccurrenceDocument } from './content-review-apply.js'

const COVERAGE_LABEL = { complete: '完整覆盖', partial: '部分覆盖', none: '未覆盖' } as const
const RISK_LABEL = {
  has_risk: '发现风险',
  no_known_risk: '未发现已知风险',
  unverified_risk: '风险未核实',
  empty: '暂无风险结论',
} as const
const OPERATION_LABEL = {
  idle: '待开始',
  awaiting_revision_receipt: '状态待核定',
  saved_pending_recheck: '已保存 · 待复核',
  failed: '写入失败',
} as const
const OPERATION_TONE: Readonly<Record<Exclude<ContentReviewReportDTO['operationState'], 'idle'>, 'warning' | 'success' | 'danger'>> = {
  awaiting_revision_receipt: 'warning',
  saved_pending_recheck: 'success',
  failed: 'danger',
}

export type ReviewProposalCategory = 'policy' | 'regulation' | 'brand' | 'facts'

export const REVIEW_CATEGORY_TABS: ReadonlyArray<{ readonly id: 'all' | ReviewProposalCategory; readonly label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'policy', label: '平台政策' },
  { id: 'regulation', label: '目标市场法规' },
  { id: 'brand', label: '品牌规范' },
  { id: 'facts', label: '事实与数据' },
]

export function classifyReviewProposalCategory(citation: string): ReviewProposalCategory {
  if (/法规|uwg|fda|合规|认证|法律|医疗|ce|epr|weee|安全/iu.test(citation)) return 'regulation'
  if (/品牌|称谓|视觉|规范|语调|文案|主图/iu.test(citation)) return 'brand'
  if (/定价|价格|运费|数据|事实|参数|毛利|税/iu.test(citation)) return 'facts'
  return 'policy'
}

export function buildContentReviewMarkdown(title: string, report: ContentReviewReportDTO): string {
  const lines = [
    `# ${title}`,
    '',
    `- 覆盖率：${COVERAGE_LABEL[report.coverageState]}`,
    `- 风险结论：${RISK_LABEL[report.riskSummary]}`,
    `- 基线版本：${report.baselinePackageRevisionId}`,
    ...(report.newPackageRevisionId ? [`- 新版本回执：${report.newPackageRevisionId}`] : []),
    '',
    `## 改写建议明细（${String(report.proposals.length)}）`,
    '',
  ]
  for (const proposal of report.proposals) {
    lines.push(
      `### ${proposal.occurrenceRef.filePath} · 第 ${String(proposal.occurrenceRef.startLine)}–${String(proposal.occurrenceRef.endLine)} 行`,
      '',
      `- 依据：${proposal.ruleCitation}`,
      `- 原文：${proposal.occurrenceRef.exactQuote}`,
      `- 改为：${proposal.replacementText}`,
      '',
    )
  }
  return `${lines.join('\n')}\n`
}

function visibleRevisionTag(raw: string): string {
  const trimmed = raw.trim()
  if (/^v\d+(?:\.\d+)?$/iu.test(trimmed)) return trimmed
  return 'v1'
}

function downloadMarkdownReport(title: string, report: ContentReviewReportDTO): boolean {
  if (typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return false
  }
  const markdown = buildContentReviewMarkdown(title, report)
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `content-review-${report.baselinePackageRevisionId.slice(0, 12)}.md`
  anchor.click()
  URL.revokeObjectURL(url)
  return true
}

/**
 * UI-T18 (T-W3-03, Stitch 23): content-review anti-false-positive card.
 *
 * The metadata strip separates coverage, the risk conclusion and the baseline revision. A green
 * mark requires `complete + no_known_risk`; `partial + no_known_risk` may only say
 * 已检查范围内未发现. "采用全部" enters an amber 状态待核定 and stays there until the remote
 * returns `newPackageRevisionId` — an HTTP 200 without a revision receipt is not a save.
 */
export interface ContentReviewComplianceGate {
  readonly reviewedByLvheng: boolean
  readonly safeReplaced?: boolean
  readonly onReplaceSafe?: () => void
}

export function ContentReviewCard({ report, onApplyAll, baselineDocument, title = '内容审核报告', complianceGate, inStage }: {
  readonly report: ContentReviewReportDTO
  readonly onApplyAll?: (report: ContentReviewReportDTO) => Promise<ContentReviewReportDTO | null>
  readonly baselineDocument?: OccurrenceDocument
  readonly title?: string
  readonly complianceGate?: ContentReviewComplianceGate
  readonly inStage?: boolean | undefined
}): ReactNode {
  const [local, setLocal] = useState<ContentReviewReportDTO | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [activeCategory, setActiveCategory] = useState<'all' | ReviewProposalCategory>('all')
  const [ignoredIds, setIgnoredIds] = useState<ReadonlySet<string>>(() => new Set())
  const effective = local ?? report
  const operation = reviewOperationState(effective)
  const fullyClear = isReviewFullyClear(effective)
  const riskLabel = fullyClear
    ? '审核通过 · 未发现已知风险'
    : effective.riskSummary === 'no_known_risk'
      ? '已检查范围内未发现'
      : RISK_LABEL[effective.riskSummary]
  const partialClear = !fullyClear && effective.riskSummary === 'no_known_risk' && effective.coverageState === 'partial'
  const exportLocked = complianceGate !== undefined && !complianceGate.reviewedByLvheng && complianceGate.safeReplaced !== true
  const preview = baselineDocument === undefined
    ? null
    : applyProposalsByOccurrence(baselineDocument, effective.proposals)

  useEffect(() => {
    // A revision receipt from the server is the one fact that supersedes a local pending state.
    if (report.newPackageRevisionId !== undefined && report.newPackageRevisionId !== '') setLocal(null)
  }, [report.newPackageRevisionId])

  const categoryCounts = useMemo(() => {
    const counts: Record<ReviewProposalCategory, number> = { policy: 0, regulation: 0, brand: 0, facts: 0 }
    for (const proposal of effective.proposals) {
      counts[classifyReviewProposalCategory(proposal.ruleCitation)] += 1
    }
    return counts
  }, [effective.proposals])

  const visibleProposals = useMemo(() => {
    if (activeCategory === 'all') return effective.proposals
    return effective.proposals.filter(
      (proposal) => classifyReviewProposalCategory(proposal.ruleCitation) === activeCategory,
    )
  }, [effective.proposals, activeCategory])

  const activeNonIgnored = effective.proposals.filter((proposal) => !ignoredIds.has(proposal.proposalId))

  const submitSubset = async (proposals: readonly ReviewProposal[]): Promise<void> => {
    if (onApplyAll === undefined || busy || proposals.length === 0) return
    setBusy(true)
    setNotice(null)
    const submission: ContentReviewReportDTO = {
      baselinePackageRevisionId: effective.baselinePackageRevisionId,
      coverageState: effective.coverageState,
      riskSummary: effective.riskSummary,
      operationState: 'awaiting_revision_receipt',
      proposals,
    }
    // Preserve full proposal list locally while marking awaiting receipt until remote receipt lands.
    setLocal({ ...submission, proposals: effective.proposals })
    try {
      const updated = await onApplyAll(submission)
      if (updated === null) {
        setNotice('提交结果未确认：保持「状态待核定」，请稍后核对。')
      } else {
        setLocal(updated)
        if (reviewOperationState(updated) === 'awaiting_revision_receipt') {
          setNotice('远端已返回，但没有版本回执：保持「状态待核定」。')
        }
      }
    } catch {
      setNotice('写入结果未知：保持「状态待核定」，请稍后核对。')
    } finally {
      setBusy(false)
    }
  }

  const copySuggestion = (proposal: ReviewProposal): void => {
    const clipboard = navigator.clipboard
    if (clipboard === undefined) {
      setNotice('当前环境不支持自动复制，请手动选中改写建议文本。')
      return
    }
    void clipboard.writeText(proposal.replacementText).then(
      () => setNotice(`已复制第 ${String(proposal.occurrenceRef.startLine)} 行改写建议。`),
      () => setNotice('复制改写建议失败，请手动选中复制。'),
    )
  }

  const toggleIgnored = (proposalId: string): void => {
    setIgnoredIds((prev) => {
      const next = new Set(prev)
      if (next.has(proposalId)) next.delete(proposalId)
      else next.add(proposalId)
      return next
    })
  }

  const categoryOptions = useMemo<ReadonlyArray<SegmentedOption<'all' | ReviewProposalCategory>>>(
    () => REVIEW_CATEGORY_TABS.map((tab) => ({
      value: tab.id,
      label: `${tab.label} ${String(tab.id === 'all' ? effective.proposals.length : categoryCounts[tab.id])}`,
    })),
    [effective.proposals.length, categoryCounts],
  )

  return <article className="content-review-card" data-review-operation={operation} data-review-clear={fullyClear ? 'true' : 'false'} data-in-stage={inStage ? 'true' : undefined}>
    <div className="content-review-meta" aria-label="审核元数据">
      <span>{`覆盖：${COVERAGE_LABEL[effective.coverageState]}`}</span>
      <span className={fullyClear ? 'content-review-risk content-review-risk-clear' : partialClear ? 'content-review-risk content-review-risk-warning' : 'content-review-risk'}
        data-tone={fullyClear ? 'success' : partialClear ? 'warning' : 'neutral'}
        data-risk-summary={effective.riskSummary} data-risk-clear={fullyClear ? 'true' : 'false'}>{riskLabel}</span>
      <span className="content-review-baseline" data-baseline-revision={effective.baselinePackageRevisionId}>
        {`基线版本 ${visibleRevisionTag(effective.baselinePackageRevisionId)}`}
      </span>
    </div>
    <div className="content-review-body">
      <div className="content-review-head">
        <strong>{title}</strong>
        <div className="content-review-actions">
          {operation === 'idle' ? null : <span className="sage-tone-badge" data-tone={OPERATION_TONE[operation]}>{OPERATION_LABEL[operation]}</span>}
          {exportLocked && complianceGate?.onReplaceSafe !== undefined
            ? <button type="button" className="text-button" disabled={busy}
              onClick={complianceGate.onReplaceSafe}>一键替换为安全表达</button>
            : null}
          <button type="button"
            className={exportLocked ? 'ds1-solid-disabled plugin-uninstall-locked' : 'text-button'}
            disabled={exportLocked}
            aria-disabled={exportLocked ? 'true' : undefined}
            title={exportLocked ? '需合规专家「律衡」复核通过或替换为安全表达后方可导出' : undefined}
            aria-label="导出审核报告"
            onClick={() => {
              const exported = downloadMarkdownReport(title, effective)
              setNotice(exported ? '已导出 Markdown 审核报告。' : '当前环境无法触发文件下载。')
            }}>导出报告</button>
        </div>
      </div>
      {exportLocked
        ? <p className="content-review-note" role="note" data-compliance-gate="locked">
          需合规专家「律衡」复核完成或点击「一键替换为安全表达」后，才解锁复制与导出文件。
        </p>
        : null}
      {effective.coverageState === 'partial'
        ? <p className="control-note" role="note">
          覆盖率提示：部分维度尚未完成校验，仅展示已核查范围内的发现；未完整覆盖前不展示无风险通过标记。
        </p>
        : effective.coverageState === 'none'
          ? <p className="control-note" role="note">
            覆盖率提示：当前尚未完成任何维度检查，暂不构成无风险结论。
          </p>
          : null}
      {operation === 'awaiting_revision_receipt'
        ? <p className="content-review-note" role="status" data-revision-pending="true">等待新版本保存确认；未取得新版本编号前保持「状态待核定」，不标记为已保存。</p>
        : null}
      {operation === 'saved_pending_recheck'
        ? <details className="sage-tech-detail-flat" data-tech-detail="true">
          <summary>展开原始诊断详情</summary>
          <span>{effective.newPackageRevisionId}</span>
        </details>
        : null}
      {effective.proposals.length > 0
        ? <SegmentedControl
          className="content-review-tabs"
          options={categoryOptions}
          value={activeCategory}
          onChange={setActiveCategory}
          label="审核维度筛选"
          roleMode="tablist"
        />
        : null}
      {effective.proposals.length === 0
        ? <p className="content-review-empty">本报告没有改写建议。</p>
        : visibleProposals.length === 0
          ? <p className="content-review-empty">该维度暂无改写建议。</p>
          : <ul className="content-review-proposals">
            {visibleProposals.map((proposal) => {
              const ignored = ignoredIds.has(proposal.proposalId)
              const category = classifyReviewProposalCategory(proposal.ruleCitation)
              const categoryLabel = REVIEW_CATEGORY_TABS.find((t) => t.id === category)?.label ?? '平台政策'
              return <li
                className="content-review-proposal"
                key={proposal.proposalId}
                data-proposal-id={proposal.proposalId}
                data-proposal-ignored={ignored ? 'true' : 'false'}
              >
                <div className="content-review-location">
                  <span>{proposal.occurrenceRef.filePath}</span>
                  <span data-revision-id={proposal.occurrenceRef.revisionId}>{`修订 ${visibleRevisionTag(proposal.occurrenceRef.revisionId)}`}</span>
                  <span>{`第 ${String(proposal.occurrenceRef.startLine)}–${String(proposal.occurrenceRef.endLine)} 行`}</span>
                  <span className="sage-tone-badge" data-tone="brand">{categoryLabel}</span>
                </div>
                <div className="content-review-diff">
                  <blockquote className="content-review-quote content-review-diff-del">
                    {`- L${String(proposal.occurrenceRef.startLine)} ${proposal.occurrenceRef.exactQuote}`}
                  </blockquote>
                  <p className="content-review-replacement content-review-diff-add">
                    <strong>改为：</strong>{`+ L${String(proposal.occurrenceRef.startLine)} ${proposal.replacementText}`}
                  </p>
                </div>
                <p className="content-review-citation">依据：{proposal.ruleCitation}</p>
                <div className="content-review-proposal-actions">
                  <button
                    type="button"
                    className="primary-button"
                    aria-label={`提交定位替换 ${proposal.proposalId}`}
                    disabled={busy || ignored || onApplyAll === undefined || operation === 'awaiting_revision_receipt'}
                    onClick={() => { void submitSubset([proposal]) }}
                  >
                    提交定位替换
                  </button>
                  <button
                    type="button"
                    className={exportLocked ? 'ds1-solid-disabled plugin-uninstall-locked' : 'text-button'}
                    aria-label={`复制改写建议 ${proposal.proposalId}`}
                    disabled={busy || exportLocked}
                    aria-disabled={exportLocked ? 'true' : undefined}
                    title={exportLocked ? '需合规专家「律衡」复核通过后方可复制' : undefined}
                    onClick={() => copySuggestion(proposal)}
                  >
                    复制
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    aria-label={`忽略建议 ${proposal.proposalId}`}
                    disabled={busy}
                    onClick={() => toggleIgnored(proposal.proposalId)}
                  >
                    {ignored ? '取消忽略' : '忽略'}
                  </button>
                </div>
              </li>
            })}
          </ul>}
      {preview === null
        ? null
        : <details className="sage-tech-detail-flat" data-tech-detail="true">
          <summary>按行号核对改写结果</summary>
          <p className="content-review-note">{`已按行号应用 ${String(preview.appliedProposalIds.length)} 处，跳过 ${String(preview.skippedProposalIds.length)} 处。`}</p>
          <pre className="content-review-preview">{preview.text}</pre>
        </details>}
      {notice === null ? null : <p className="content-review-note" role="alert">{notice}</p>}
      {effective.proposals.length > 0 && (operation === 'idle' || operation === 'failed')
        ? <div className="content-review-actions">
          <button type="button" className="primary-button" disabled={busy || onApplyAll === undefined || activeNonIgnored.length === 0}
            onClick={() => { void submitSubset(activeNonIgnored) }}>采用全部</button>
          {onApplyAll === undefined ? <span className="content-review-note">写入入口尚未接入。</span> : null}
        </div>
        : null}
    </div>
  </article>
}
