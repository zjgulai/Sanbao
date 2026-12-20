import { useState, type ReactNode } from 'react'

import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import type { DesktopReviewFinding, DesktopReviewReport, DesktopReviews } from '../client/client.js'
import type { ContentReviewReportDTO } from '../../../../domain/evo-contracts.js'
import { ContentReviewCard } from './content-review-card.js'
export { ContentReviewCard }
import { postReview } from './review-directory.js'
import { Icon } from '../ui/icons.js'
import { explainRefusal } from '../ui/reason-copy.js'

/** S023 + Wave 3 F03 (Figma 帧 23 · 2294:757..2297:14 内容审核一键改写闭环):
 *  Supports single-finding apply/dismiss/revert AND report-level four-phase rewrite flow:
 *  `应用全部改写` → `正在生成改写版本…` → `改写版本已生成` → `改写版本核对`（对照修订 + 单条撤销）. */

const SEVERITY_CLASS: Readonly<Record<DesktopReviewFinding['severity'], string>> = {
  high: 'review-severity-high',
  medium: 'review-severity-medium',
  low: 'review-severity-low',
}

const SEVERITY_LABELS: Readonly<Record<DesktopReviewFinding['severity'], string>> = {
  high: '高',
  medium: '中',
  low: '低',
}

const STATUS_LABELS: Readonly<Record<DesktopReviewFinding['status'], string>> = {
  pending: '待处理',
  applied: '已应用',
  dismissed: '已忽略',
}

function expertLabel(expertId: string): string {
  const found = EXPERT_REGISTRY.experts.find((expert) => expert.id === expertId)
  return found === undefined ? expertId : `${found.alias} · ${found.title}`
}

function reportTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${String(date.getMonth() + 1)}月${String(date.getDate())}日 ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function FindingRow({ finding, busy, onWrite }: {
  readonly finding: DesktopReviewFinding
  readonly busy: boolean
  readonly onWrite: (body: Record<string, unknown>) => void
}): ReactNode {
  const pending = finding.status === 'pending'
  const applied = finding.status === 'applied'
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copy = () => {
    const text = `${finding.quote}\n\n改写建议：${finding.suggestion}`
    const clipboard = navigator.clipboard
    if (clipboard === undefined) { setCopyState('failed'); return }
    void clipboard.writeText(text).then(
      () => { setCopyState('copied'); setTimeout(() => setCopyState('idle'), 1500) },
      () => setCopyState('failed'),
    )
  }
  return <li className={`review-finding review-finding-${finding.status}`} data-finding-id={finding.findingId}>
    <div className="review-finding-head">
      <span className={`review-badge ${SEVERITY_CLASS[finding.severity]}`}>{SEVERITY_LABELS[finding.severity]}</span>
      <span className="review-category">{finding.category}</span>
      <span className="review-status">{STATUS_LABELS[finding.status]}</span>
    </div>
    <blockquote className="review-quote">{finding.quote}</blockquote>
    <p className="review-suggestion"><strong>改写建议：</strong>{finding.suggestion}</p>
    {finding.basis === null ? null : <p className="review-basis">依据：{finding.basis}</p>}
    <div className="review-finding-actions">
      {pending
        ? <button type="button" className="text-button" disabled={busy}
          aria-label={`应用改写 ${finding.findingId}`}
          onClick={() => onWrite({ action: 'finding-apply', findingId: finding.findingId })}>
          应用改写
        </button>
        : null}
      {applied
        ? <button type="button" className="text-button" disabled={busy}
          aria-label={`撤销改写 ${finding.findingId}`}
          onClick={() => onWrite({ action: 'finding-revert', findingId: finding.findingId })}>
          撤销改写
        </button>
        : null}
      <button type="button" className="text-button" disabled={busy}
        aria-label={`复制 ${finding.findingId}`}
        onClick={copy}>
        {copyState === 'copied' ? '已复制' : copyState === 'failed' ? '复制失败' : '复制'}
      </button>
      {pending
        ? <button type="button" className="text-button" disabled={busy}
          aria-label={`忽略 ${finding.findingId}`}
          onClick={() => onWrite({ action: 'finding-dismiss', findingId: finding.findingId })}>
          忽略
        </button>
        : null}
    </div>
  </li>
}

function reportMarkdown(report: DesktopReviewReport, findings: readonly DesktopReviewFinding[]): string {
  const lines = [
    `# 内容审核报告 ${report.reportId}`,
    '',
    `- 判定：${report.verdict}`,
    `- 时间：${report.createdAt}`,
    `- 成果：${report.artifactId ?? '无'}`,
    `- 参与专家：${report.expertIds.map(expertLabel).join('、')}`,
    `- 发现：${findings.length} 条（待处理 ${findings.filter((finding) => finding.status === 'pending').length} 条）`,
    '',
    '## 发现明细',
    '',
  ]
  for (const finding of findings) {
    lines.push(
      `### ${SEVERITY_LABELS[finding.severity]} · ${finding.category} · ${STATUS_LABELS[finding.status]}`,
      '',
      `> ${finding.quote}`,
      '',
      `改写建议：${finding.suggestion}`,
      `依据：${finding.basis ?? '—'}`,
      '',
    )
  }
  if (report.rewrittenText != null && report.rewrittenText !== '') {
    lines.push('## 改写后版本', '', report.rewrittenText, '')
  }
  return `${lines.join('\n')}\n`
}

function downloadReport(report: DesktopReviewReport, findings: readonly DesktopReviewFinding[]): void {
  const blob = new Blob([reportMarkdown(report, findings)], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `review-report-${report.reportId}.md`
  anchor.click()
  URL.revokeObjectURL(url)
}

function ReportCard({ report, findings, busy, generatingReportId, onWrite, onApplyAll }: {
  readonly report: DesktopReviewReport
  readonly findings: readonly DesktopReviewFinding[]
  readonly busy: boolean
  readonly generatingReportId: string | null
  readonly onWrite: (body: Record<string, unknown>) => void
  readonly onApplyAll: (reportId: string) => void
}): ReactNode {
  const [inspectOpen, setInspectOpen] = useState(false)
  const pendingCount = findings.filter((finding) => finding.status === 'pending').length
  const appliedFindings = findings.filter((finding) => finding.status === 'applied')
  const isGenerating = generatingReportId === report.reportId
  const hasRewrittenVersion = !isGenerating && ((report.rewrittenText != null && report.rewrittenText !== '') || appliedFindings.length > 0)
  const synthesizedPreview = report.rewrittenText != null && report.rewrittenText !== ''
    ? report.rewrittenText
    : appliedFindings.map((f, i) => `${String(i + 1)}. 【${f.category}】${f.suggestion}`).join('\n')
  const categoryCounts = new Map<string, number>()
  for (const finding of findings) categoryCounts.set(finding.category, (categoryCounts.get(finding.category) ?? 0) + 1)

  return <article className="review-report sage-chat-card-l2 sage-review-card"
    data-tone="brand"
    data-report-id={report.reportId}
    data-rewrite-phase={isGenerating ? 'generating' : hasRewrittenVersion ? 'ready' : 'idle'}>
    <header className="review-report-head sage-chat-card-head">
      <div>
        <h3><Icon name="eye" size={14} /> 内容审核报告</h3>
        <p className="review-report-meta">
          {report.verdict} · {reportTime(report.createdAt)}
        </p>
        {report.artifactId !== null
          ? <details className="sage-tech-detail" data-tech-detail="true">
            <summary>展开原始诊断详情</summary>
            <span>{`artifact:${report.artifactId}`}</span>
          </details>
          : null}
      </div>
      <div className="review-report-side">
        <span className="review-report-state">{pendingCount === 0 ? '全部处理' : `${String(pendingCount)} 条待处理`}</span>
        {pendingCount > 0
          ? <button type="button" className="primary-button" disabled={busy}
              aria-label={`应用全部改写 ${report.reportId}`}
              onClick={() => onApplyAll(report.reportId)}>
              {isGenerating ? '正在生成改写版本…' : '应用全部改写'}
            </button>
          : null}
        <button type="button" className="text-button"
          aria-label={`导出报告 ${report.reportId}`}
          onClick={() => downloadReport(report, findings)}>
          导出报告
        </button>
      </div>
    </header>
    {isGenerating
      ? <p className="page-note" role="status">正在生成改写版本…</p>
      : hasRewrittenVersion
        ? <div className="settings-observed-row review-rewrite-banner" role="status">
            <span className="settings-row-text">
              <strong>改写版本已生成</strong>
              <small>{`已合并 ${String(appliedFindings.length)} 处修订建议，可展开核对前后差异或逐条撤销。`}</small>
            </span>
            <button type="button" className="text-button"
              aria-label={`改写版本核对 ${report.reportId}`}
              aria-expanded={inspectOpen}
              onClick={() => setInspectOpen((v) => !v)}>
              {inspectOpen ? '收起核对' : '改写版本核对'}
            </button>
          </div>
        : null}
    {inspectOpen && hasRewrittenVersion
      ? <section className="usage-card review-rewrite-inspect" aria-label={`改写版本核对面板 ${report.reportId}`}>
          <h4>对照修订明细</h4>
          <ul className="review-rewrite-diff-list">
            {appliedFindings.map((f) => <li key={f.findingId} className="review-rewrite-diff-item">
              <div className="settings-observed-row">
                <small>{`${SEVERITY_LABELS[f.severity]} · ${f.category}`}</small>
                <button type="button" className="text-button" disabled={busy}
                  aria-label={`核对撤销改写 ${f.findingId}`}
                  onClick={() => onWrite({ action: 'finding-revert', findingId: f.findingId })}>
                  撤销此条
                </button>
              </div>
              <p><del>{f.quote}</del></p>
              <p><ins>{f.suggestion}</ins></p>
            </li>)}
          </ul>
          <h4>合成改写后正文</h4>
          <pre className="knowledge-entry-full">{synthesizedPreview}</pre>
        </section>
      : null}
    <div className="review-experts" aria-label="参与专家">
      {report.expertIds.map((expertId) => <span className="review-expert" key={expertId}>{expertLabel(expertId)}</span>)}
    </div>
    {findings.length === 0 ? null
      : <div className="review-category-counts" aria-label="分类统计">
        {[...categoryCounts.entries()].map(([category, count]) =>
          <span key={category} className="review-category-count">{category} {count}</span>)}
      </div>}
    {findings.length === 0
      ? <p className="review-empty">本报告暂无审核项。</p>
      : <ul className="review-findings">
        {findings.map((finding) => <FindingRow key={finding.findingId} finding={finding} busy={busy} onWrite={onWrite} />)}
      </ul>}
  </article>
}

export function ReviewReportsSection({ matterRef, reviews, onChanged, contentReview, onApplyContentReview }: {
  readonly matterRef?: string | undefined
  readonly reviews?: DesktopReviews | undefined
  readonly onChanged?: (() => void) | undefined
  readonly contentReview?: ContentReviewReportDTO | undefined
  readonly onApplyContentReview?: ((report: ContentReviewReportDTO) => Promise<ContentReviewReportDTO | null>) | undefined
}): ReactNode {
  const [busy, setBusy] = useState(false)
  const [generatingReportId, setGeneratingReportId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const write = async (body: Record<string, unknown>, applyAllReportId?: string) => {
    setBusy(true)
    if (applyAllReportId !== undefined) setGeneratingReportId(applyAllReportId)
    setNotice(null)
    try {
      const outcome = await postReview(body)
      setGeneratingReportId(null)
      setBusy(false)
      if (outcome.state !== 'saved') {
        setNotice(explainRefusal('审核操作未生效', outcome.code ?? 'review-store-unavailable'))
        return
      }
      onChanged?.()
    } catch {
      setGeneratingReportId(null)
      setBusy(false)
      setNotice('审核结果写入失败，请稍后重试。')
    }
  }

  const readReviews = reviews !== undefined && reviews.state === 'read' ? reviews : null
  const scoped = readReviews !== null && matterRef !== undefined
    ? readReviews.reports.filter((report) => report.matterId === matterRef)
    : []

  if (contentReview === undefined) {
    if (reviews === undefined || matterRef === undefined) return null
    if (reviews.state === 'unavailable') {
      return <section className="review-section" aria-label="内容审核">
        <p className="review-note" role="status" data-reason={reviews.code ?? 'review-store-unavailable'}>
          内容审核结果暂时读不出来；这不代表没有审核记录。
        </p>
      </section>
    }
    if (scoped.length === 0) return null
  }

  return <section className="review-section" aria-label="内容审核">
    {contentReview === undefined
      ? null
      : <ContentReviewCard report={contentReview}
        {...(onApplyContentReview === undefined ? {} : { onApplyAll: onApplyContentReview })} />}
    {reviews !== undefined && matterRef !== undefined && reviews.state === 'unavailable'
      ? <p className="review-note" role="status" data-reason={reviews.code ?? 'review-store-unavailable'}>
        内容审核结果暂时读不出来；这不代表没有审核记录。
      </p>
      : null}
    {scoped.map((report) => {
      const reportFindings = readReviews === null ? [] : readReviews.findings.filter((finding) => finding.reportId === report.reportId)
      return <ReportCard
        key={report.reportId}
        report={report}
        findings={reportFindings}
        busy={busy}
        generatingReportId={generatingReportId}
        onWrite={(body) => { void write(body) }}
        onApplyAll={(reportId) => { void write({ action: 'report-apply-all', reportId }, reportId) }}
      />
    })}
    {notice === null ? null : <p className="review-notice" role="alert">{notice}</p>}
  </section>
}
