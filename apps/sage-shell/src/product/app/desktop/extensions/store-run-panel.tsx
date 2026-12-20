/**
 * T-W4-02 & Wave F3 (TKT-F3-03): Generalized Store quote, run cancel/accept,
 * 1000-char appeal form (`A09`), and appeal ticket timeline (`A10b`) surface.
 *
 * The panel is presentation only. The internal execution ledger has no button,
 * route or label on this surface.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { BillingAccountProjection } from '../../../../domain/billing-account-state.js'
import {
  CONTENT_REVIEW_CATEGORIES,
  DELIVERABLE_LABELS,
  DRAFT_LOCKED_TOOLTIP,
  STORE_IMAGE_MAX_BATCH,
  SYNTHETIC_BENCHMARK_ASIN,
  SYNTHETIC_BENCHMARK_PRODUCT_URL,
  appealOpen,
  canonicalStoreWorkflowSlug,
  chargeText,
  copyUnlocked,
  estimateReminder,
  isContentReviewWorkflow,
  isSentimentWorkflow,
  sampleNotice,
  validateSelectedImageHeader,
  type StoreDraftView,
  type StoreEstimate,
  type StoreHandoffView,
  type StoreOccurrenceReplacementView,
  type StoreQuoteFormInput,
  type StoreQuoteView,
  type StoreRunView,
} from './store-run-contract.js'
import type { StoreUploadableImageBlob } from './store-run-client.js'
import {
  StoreAppealDialog,
  StoreAppealTimelineCard,
  StoreCancelSettlementCard,
  StoreContentReviewAuditCard,
  StoreQuoteBillingSwitcher,
  StoreQuoteConfirmCard,
  type StoreOccurrenceReplacementRequest,
} from './store-run-lifecycle-cards.js'

export interface StoreRunnableWorkflowOption {
  readonly slug: string
  readonly title: string
  readonly leadAlias?: string
}

export interface StoreRunPanelProps {
  readonly estimate: StoreEstimate
  readonly quote: StoreQuoteView | null
  readonly run: StoreRunView | null
  readonly busy: boolean
  readonly message: string | null
  readonly initialProductRef?: string
  readonly workflowSlug?: string
  readonly workflowTitle?: string
  readonly availableWorkflows?: readonly StoreRunnableWorkflowOption[]
  readonly onSelectWorkflow?: (slug: string) => void
  readonly onEstimate: (productRef: string, days: 30 | 90) => void
  readonly onQuote: (productRef: string, days: 30 | 90) => void
  readonly onQuoteWorkflow?: (input: StoreQuoteFormInput) => void
  readonly onStart: (quoteId: string) => void
  readonly onCancelRun?: (runId: string) => void
  readonly onAcceptRun?: (runId: string) => void
  readonly onWidenTo90Days: () => void
  readonly onAppeal: (runId: string) => void
  readonly onSubmitAppeal?: (
    runId: string,
    payload: { readonly reason: string; readonly item: string },
  ) => void
  readonly billingAccounts?: BillingAccountProjection | null
  readonly onSelectBillingAccount?: (accountId: string) => void
  readonly onOpenWebsite?: (section: 'billing-credits' | 'enterprise-console') => void
  readonly drafts?: readonly StoreDraftView[]
  readonly handoffs?: readonly StoreHandoffView[]
  readonly lockedDraftIds?: ReadonlySet<string>
  readonly onRefreshDrafts?: (runId: string) => void
  readonly onHandoff?: (key: string, expertId: string) => void
  readonly onCopyDraft?: (draftId: string) => void
  readonly onExportDraft?: (draftId: string, title: string) => void
  readonly onReplaceSafeDraft?: (draftId: string) => void
  readonly onOpenDeliverables?: () => void
  readonly onUploadAndQuoteContentReview?: (input: {
    readonly category: string
    readonly files: readonly StoreUploadableImageBlob[]
  }) => void
  readonly onParseReviewSample?: (file: StoreUploadableImageBlob, days: 30 | 90) => void
  readonly onMaterializeDeliverables?: (runId: string) => void
  readonly onExportAuditXlsx?: (runId: string) => void
  readonly occurrenceReplacements?: Readonly<Record<string, StoreOccurrenceReplacementView>>
  readonly onApplyOccurrenceReplacement?: (input: StoreOccurrenceReplacementRequest) => void
  readonly onConfirmOccurrenceReplacement?: (draftId: string, expectedRevisionId: string) => void
}

const ESTIMATE_STATE_TEXT: Record<StoreEstimate['state'], string> = {
  ok: '预估完成',
  unknown: '暂时无法预估评论量',
  unavailable: '本机尚未接通评论量预估',
}

const DATA_COLLECT_PLATFORMS = [
  { id: 'amazon', label: 'Amazon' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'reddit', label: 'Reddit' },
  { id: 'youtube', label: 'YouTube' },
] as const

function parseFileIdsText(raw: string): string[] {
  return raw
    .split(/[\s,，;；]+/u)
    .map((part) => part.trim())
    .filter((part) => part !== '')
}

function resolveHeaderMeta(workflowSlug: string, workflowTitle?: string): {
  readonly title: string
  readonly lead: string
  readonly subtitle: string
} {
  if (isContentReviewWorkflow(workflowSlug)) {
    return {
      title: workflowTitle ?? '商品内容合规预审',
      lead: '律衡',
      subtitle: '三步确认：选择审核品类 → 确认待审图片数量/文件 → 报价确认（首次享免费试用抵扣）。',
    }
  }
  const canonical = canonicalStoreWorkflowSlug(workflowSlug)
  if (canonical === 'data-collect') {
    return {
      title: workflowTitle ?? '多站点商品证据采集',
      lead: '听澜',
      subtitle: '三步确认：选择目标平台 → 填写采集查询与条数上限 → 报价确认（按实际有效条数结算）。',
    }
  }
  if (canonical === 'ad-diagnosis') {
    return {
      title: workflowTitle ?? '广告投放漏斗诊断',
      lead: '精投',
      subtitle: '三步确认：填写诊断对象或活动标识 → 选择统计周期 → 报价确认。',
    }
  }
  if (!isSentimentWorkflow(workflowSlug)) {
    return {
      title: workflowTitle ?? canonical,
      lead: '听澜',
      subtitle: '三步确认：填写目标商品或品类范围 → 选择分析时间窗 → 报价确认。',
    }
  }
  return {
    title: workflowTitle ?? '用户情绪分析',
    lead: '听澜',
    subtitle: '三步确认：Amazon 商品（自动变体清洗）→ 评论时间窗 → 报价确认。只有 Amazon 有效评论计入样本。',
  }
}

/** A05 / A05b / A05c / A06b / DS1-A6a..c: dynamic workflow metering & quote confirmation. */
function QuoteSteps(props: StoreRunPanelProps): ReactNode {
  const {
    estimate,
    quote,
    busy,
    message,
    initialProductRef = '',
    workflowSlug = 'user-sentiment-analysis',
    workflowTitle,
    availableWorkflows,
    onSelectWorkflow,
    onEstimate,
    onQuote,
    onQuoteWorkflow,
    onStart,
    billingAccounts,
    onSelectBillingAccount,
    onOpenWebsite,
    onUploadAndQuoteContentReview,
    onParseReviewSample,
  } = props

  const [productRef, setProductRef] = useState(initialProductRef)
  const [days, setDays] = useState<30 | 90>(90)
  const [category, setCategory] = useState<string>(CONTENT_REVIEW_CATEGORIES[0])
  const [imageCount, setImageCount] = useState<number>(5)
  const [fileIdsText, setFileIdsText] = useState('')
  const [selectedImages, setSelectedImages] = useState<readonly StoreUploadableImageBlob[]>([])
  const [imageValidationError, setImageValidationError] = useState<string | null>(null)
  const [sampleFilename, setSampleFilename] = useState<string | null>(null)
  const [platform, setPlatform] = useState<string>('amazon')
  const [queryText, setQueryText] = useState('')
  const [maxRecords, setMaxRecords] = useState<number>(50)

  const handleSelectImageFiles = async (fileList: FileList | null): Promise<void> => {
    if (fileList === null || fileList.length === 0) {
      setSelectedImages([])
      setImageValidationError(null)
      return
    }
    const files = Array.from(fileList)
    if (files.length < 1 || files.length > STORE_IMAGE_MAX_BATCH) {
      setSelectedImages([])
      setImageValidationError(`单次仅支持上传 1–${String(STORE_IMAGE_MAX_BATCH)} 张图片（当前选择 ${String(files.length)} 张）。`)
      return
    }
    for (const f of files) {
      const headSlice = typeof f.slice === 'function' ? await f.slice(0, 16).arrayBuffer() : await f.arrayBuffer()
      const check = validateSelectedImageHeader(f.name, f.size, new Uint8Array(headSlice).subarray(0, 16))
      if (!check.ok) {
        setSelectedImages([])
        setImageValidationError(check.message)
        return
      }
    }
    setSelectedImages(files)
    setImageCount(files.length)
    setImageValidationError(null)
  }

  const canonical = canonicalStoreWorkflowSlug(workflowSlug)
  const sentimentMode = isSentimentWorkflow(workflowSlug)
  const contentReviewMode = isContentReviewWorkflow(workflowSlug)
  const dataCollectMode = canonical === 'data-collect'
  const header = resolveHeaderMeta(workflowSlug, workflowTitle)
  const reminder = sentimentMode ? estimateReminder(estimate) : null
  const parsedFileIds = parseFileIdsText(fileIdsText)

  const canQuote = !busy && (
    contentReviewMode
      ? category.trim() !== '' && (parsedFileIds.length > 0 || (imageCount >= 1 && imageCount <= 20))
      : dataCollectMode
        ? queryText.trim() !== '' && maxRecords >= 1 && maxRecords <= 500
        : productRef.trim() !== ''
  )

  const buildCurrentQuoteInput = (): StoreQuoteFormInput => {
    if (contentReviewMode) {
      return {
        workflow: 'content-review',
        category,
        imageCount: parsedFileIds.length > 0 ? parsedFileIds.length : imageCount,
        ...(parsedFileIds.length > 0 ? { fileIds: parsedFileIds } : {}),
      }
    }
    if (dataCollectMode) {
      return {
        workflow: 'data-collect',
        platform,
        query: queryText.trim(),
        maxRecords,
      }
    }
    return {
      workflow: canonical,
      productRef: productRef.trim(),
      days,
      ...(sentimentMode && estimate.state === 'ok' ? { estimatedReviews: estimate.estimatedReviews } : {}),
    }
  }

  const triggerQuote = (): void => {
    const input = buildCurrentQuoteInput()
    if (onQuoteWorkflow !== undefined) {
      onQuoteWorkflow(input)
      return
    }
    onQuote(productRef.trim(), days)
  }

  return (
    <section className="sage-store-quote" data-testid="store-sentiment-quote" data-workflow-slug={canonical}>
      <header className="sage-store-quote__head">
        <h2>{`${header.title} · 主责：${header.lead}`}</h2>
        <p>{header.subtitle}</p>
        {availableWorkflows !== undefined && availableWorkflows.length > 1 && onSelectWorkflow !== undefined ? (
          <div className="wf-scenario-chips" role="tablist" aria-label="可报价工作流切换">
            {availableWorkflows.map((wf) => {
              const active = canonicalStoreWorkflowSlug(wf.slug) === canonical
              return (
                <button
                  key={wf.slug}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  disabled={busy}
                  className={active ? 'wf-chip is-active' : 'wf-chip'}
                  onClick={() => onSelectWorkflow(wf.slug)}
                >
                  {wf.title}
                </button>
              )
            })}
          </div>
        ) : null}
      </header>

      <ol className="sage-store-quote__steps">
        {contentReviewMode ? (
          <>
            <li data-step="category" data-complete={category !== '' ? 'true' : 'false'}>
              <label>
                <span>第 1 步 · 选择商品审核品类</span>
                <select
                  aria-label="商品审核品类"
                  value={category}
                  disabled={busy}
                  onChange={(event) => setCategory(event.target.value)}
                >
                  {CONTENT_REVIEW_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </label>
            </li>
            <li data-step="images" data-complete={imageValidationError === null ? 'true' : 'false'}>
              <label>
                <span>第 2 步 · 上传待审本地图片（1–20 张，PNG / JPG / WEBP，单张 &lt; 20 MB）</span>
                <input
                  type="file"
                  multiple
                  accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                  aria-label="上传待审图片文件"
                  disabled={busy}
                  onChange={(event) => { void handleSelectImageFiles(event.target.files) }}
                />
              </label>
              {selectedImages.length > 0 ? (
                <p className="control-note ds1-num" data-testid="store-selected-images-summary">
                  {`已选择 ${String(selectedImages.length)} 张本地图片：${selectedImages.map((f) => f.name).join('、')}`}
                </p>
              ) : null}
              {imageValidationError !== null ? (
                <p className="control-note" role="alert" data-testid="store-upload-validation">
                  {imageValidationError}
                </p>
              ) : null}
              <label>
                <span>待审图片张数（1–20 张）与已上传文件编号</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  className="ds1-num"
                  aria-label="待审图片张数"
                  value={String(imageCount)}
                  disabled={busy}
                  onChange={(event) => {
                    const next = Number(event.target.value)
                    if (Number.isFinite(next)) setImageCount(Math.max(1, Math.min(20, Math.trunc(next))))
                  }}
                />
              </label>
              <label>
                <span>已上传图片文件编号（可选，多个以逗号分隔）</span>
                <input
                  value={fileIdsText}
                  disabled={busy}
                  aria-label="待审图片文件编号"
                  placeholder="例如：file_id_1, file_id_2"
                  onChange={(event) => setFileIdsText(event.target.value)}
                />
              </label>
            </li>
          </>
        ) : dataCollectMode ? (
          <>
            <li data-step="platform" data-complete="true">
              <label>
                <span>第 1 步 · 目标平台</span>
                <select
                  aria-label="采集目标平台"
                  value={platform}
                  disabled={busy}
                  onChange={(event) => setPlatform(event.target.value)}
                >
                  {DATA_COLLECT_PLATFORMS.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </label>
            </li>
            <li data-step="query" data-complete={queryText.trim() !== '' ? 'true' : 'false'}>
              <label>
                <span>第 2 步 · 采集关键词或链接 + 条数上限（1–500）</span>
                <input
                  value={queryText}
                  disabled={busy}
                  aria-label="采集关键词或链接"
                  placeholder="输入关键词或商品链接"
                  onChange={(event) => setQueryText(event.target.value)}
                />
              </label>
              <label>
                <span>最大采集条数</span>
                <input
                  type="number"
                  min={1}
                  max={500}
                  className="ds1-num"
                  aria-label="最大采集条数"
                  value={String(maxRecords)}
                  disabled={busy}
                  onChange={(event) => {
                    const next = Number(event.target.value)
                    if (Number.isFinite(next)) setMaxRecords(Math.max(1, Math.min(500, Math.trunc(next))))
                  }}
                />
              </label>
            </li>
          </>
        ) : (
          <>
            <li data-step="product" data-complete={productRef.trim() === '' ? 'false' : 'true'}>
              <label>
                <span>
                  {sentimentMode
                    ? '第 1 步 · Amazon 商品链接或编码（含变体自动清洗）'
                    : '第 1 步 · 目标商品链接、编码或诊断范围'}
                </span>
                <input
                  value={productRef}
                  onChange={(event) => { setProductRef(event.target.value) }}
                  placeholder={`${SYNTHETIC_BENCHMARK_PRODUCT_URL} 或 10 位编码`}
                  aria-label={sentimentMode ? 'Amazon 商品链接或编码' : '目标商品或诊断范围'}
                />
              </label>
              {sentimentMode ? (
                <div className="page-tools">
                  <button
                    type="button"
                    className="text-button"
                    data-testid="store-fill-benchmark-btn"
                    disabled={busy}
                    onClick={() => { setProductRef(SYNTHETIC_BENCHMARK_PRODUCT_URL) }}
                  >
                    {`填入示例 ${SYNTHETIC_BENCHMARK_ASIN}`}
                  </button>
                </div>
              ) : null}
            </li>
            <li data-step="window" data-complete="true">
              <span>第 2 步 · 评论时间窗</span>
              <div role="radiogroup" aria-label="评论时间窗">
                {([30, 90] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={days === value}
                    className={days === value ? 'sage-store-quote__choice is-active' : 'sage-store-quote__choice'}
                    onClick={() => { setDays(value) }}
                  >
                    近 {String(value)} 天
                  </button>
                ))}
              </div>
              {sentimentMode && onParseReviewSample !== undefined ? (
                <label>
                  <span>可选：导入本地评论样本（CSV / XLSX）</span>
                  <input
                    type="file"
                    accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    aria-label="上传本地评论样本文件"
                    disabled={busy}
                    onChange={(event) => {
                      const picked = event.target.files?.[0]
                      if (picked === undefined) return
                      setSampleFilename(picked.name)
                      if (productRef.trim() === '') setProductRef(SYNTHETIC_BENCHMARK_PRODUCT_URL)
                      onParseReviewSample(picked, days)
                    }}
                  />
                  {sampleFilename !== null ? <small className="control-note">{`已载入样本文件：${sampleFilename}`}</small> : null}
                </label>
              ) : null}
              {sentimentMode ? (
                <>
                  <button
                    type="button"
                    disabled={!canQuote}
                    onClick={() => { onEstimate(productRef.trim(), days) }}
                  >
                    预估评论量
                  </button>
                  <p className="sage-store-quote__estimate ds1-num" data-state={estimate.state}>
                    {estimate.state === 'ok'
                      ? `预计有效评论 ${String(estimate.estimatedReviews)} 条 · ${ESTIMATE_STATE_TEXT[estimate.state]}`
                      : ESTIMATE_STATE_TEXT[estimate.state]}
                  </p>
                  {reminder === null ? null : (
                    <p className="sage-store-quote__reminder" data-tone="warning" role="status">
                      {reminder}
                      {estimate.state === 'ok' && estimate.suggest90Days ? (
                        <button
                          type="button"
                          disabled={productRef.trim() === ''}
                          onClick={() => { setDays(90); onEstimate(productRef.trim(), 90) }}
                        >
                          放宽到近 90 天
                        </button>
                      ) : null}
                    </p>
                  )}
                </>
              ) : null}
            </li>
          </>
        )}

        <li data-step="confirm" data-complete={quote === null ? 'false' : 'true'}>
          <span>第 3 步 · 报价确认</span>
          {billingAccounts !== undefined && billingAccounts !== null && onSelectBillingAccount !== undefined ? (
            <StoreQuoteBillingSwitcher
              projection={billingAccounts}
              disabled={busy}
              onSelectAccount={onSelectBillingAccount}
            />
          ) : null}
          {contentReviewMode && onUploadAndQuoteContentReview !== undefined ? (
            <button
              type="button"
              className="primary-button"
              data-testid="store-upload-and-quote-btn"
              disabled={busy || category.trim() === '' || selectedImages.length === 0 || imageValidationError !== null}
              onClick={() => { onUploadAndQuoteContentReview({ category, files: selectedImages }) }}
            >
              提交资料并生成报价
            </button>
          ) : null}
          <button type="button" disabled={!canQuote} onClick={triggerQuote}>
            生成报价
          </button>
          {quote === null ? null : (
            <StoreQuoteConfirmCard
              quote={quote}
              busy={busy}
              onStart={onStart}
              {...(billingAccounts !== undefined ? { billingAccounts } : {})}
              {...(onSelectBillingAccount !== undefined ? { onSelectBillingAccount } : {})}
              {...(onOpenWebsite !== undefined ? { onOpenWebsite } : {})}
            />
          )}
        </li>
      </ol>
      {message === null ? null : <p className="sage-store-quote__message" role="status">{message}</p>}
    </section>
  )
}

/** A07b / A08 / A09 / A10b: run progress, cancel, accept, deliverables, and appeal timeline. */
function RunResult(props: StoreRunPanelProps & { readonly run: StoreRunView }): ReactNode {
  const {
    run,
    busy,
    message,
    workflowTitle,
    onCancelRun,
    onAcceptRun,
    onWidenTo90Days,
    onAppeal,
    onSubmitAppeal,
    drafts = [],
    handoffs = [],
    lockedDraftIds,
    onRefreshDrafts,
    onHandoff,
    onCopyDraft,
    onExportDraft,
    onReplaceSafeDraft,
    onOpenDeliverables,
    onMaterializeDeliverables,
    onExportAuditXlsx,
    occurrenceReplacements,
    onApplyOccurrenceReplacement,
    onConfirmOccurrenceReplacement,
  } = props

  const [appealDialogOpen, setAppealDialogOpen] = useState(false)
  useEffect(() => {
    if (run.appeal !== undefined && run.appeal !== null) setAppealDialogOpen(false)
    if (run.appealStatus !== undefined && run.appealStatus !== null) setAppealDialogOpen(false)
    if (run.acceptedAt !== undefined && run.acceptedAt !== null) setAppealDialogOpen(false)
    if (run.canAppeal === false) setAppealDialogOpen(false)
  }, [run.acceptedAt, run.appeal, run.appealStatus, run.canAppeal])

  const notice = sampleNotice(run)
  const open = appealOpen(run, new Date())
  const isAccepted = run.acceptedAt !== undefined && run.acceptedAt !== null
  const hasAppeal = (run.appeal !== undefined && run.appeal !== null)
    || (run.appealStatus !== undefined && run.appealStatus !== null)
  const canAcceptNow = run.state === 'delivered'
    && !isAccepted
    && !hasAppeal
    && (run.canAccept ?? open)
  const canCancelNow = (run.state === 'queued' || run.state === 'running')
    && (run.canCancel ?? run.cancelRequested !== true)
  const insufficient = run.state === 'failed' && run.failureCode === 'SAMPLE_INSUFFICIENT'
  const headingTitle = `${run.workflowNameZh ?? workflowTitle ?? '用户情绪分析'}结果`
  const stateLabel = isAccepted
    ? '已验收'
    : run.state === 'delivered'
      ? '已交付'
      : run.state === 'failed'
        ? '未交付'
        : run.state === 'cancelled'
          ? '已取消'
          : '进行中'

  return (
    <section
      className="sage-store-result"
      data-testid="store-sentiment-result"
      data-state={run.state}
      data-acceptance-state={isAccepted ? 'accepted' : 'pending'}
    >
      <header className="sage-store-result__head">
        <h2>{headingTitle}</h2>
        <p className="ds1-num">
          运行 {run.runId} · {stateLabel}
          {' · '}
          {chargeText(run)}
        </p>
      </header>

      {(run.state === 'queued' || run.state === 'running') ? (
        <div className="ds1-quote-meta" role="status" data-testid="store-run-progress">
          {run.progress !== undefined && run.progress !== null ? (
            <p className="ds1-num">{`处理进度：${String(run.progress.done)} / ${String(run.progress.total)}`}</p>
          ) : (
            <p>{run.cancelRequested === true ? '正在取消运行并结算已完成部分…' : '工作流正在执行中…'}</p>
          )}
          {run.unitRows !== undefined && run.unitRows.length > 0 ? (
            <ul className="workspace-list" aria-label="逐图审核进度">
              {run.unitRows.map((unit) => (
                <li key={unit.unitId} className="ds1-num">
                  {`#${String(unit.position)} · ${unit.filename} · ${unit.state}`}
                </li>
              ))}
            </ul>
          ) : null}
          {canCancelNow && onCancelRun !== undefined ? (
            <div className="page-tools">
              <button
                type="button"
                className="sg-button"
                data-testid="store-cancel-run-btn"
                disabled={busy}
                onClick={() => onCancelRun(run.runId)}
              >
                取消运行
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {run.state === 'cancelled' ? <StoreCancelSettlementCard run={run} /> : null}

      {notice === null ? null : (
        <div className="sage-store-result__sample" data-tone={notice.tone} role="status">
          <strong>{notice.title}</strong>
          <p>{notice.detail}</p>
        </div>
      )}

      {insufficient ? (
        <button type="button" disabled={busy} onClick={onWidenTo90Days}>
          一键放宽近 90 天重试
        </button>
      ) : null}

      {(run.state === 'delivered' || (run.state === 'cancelled' && run.deliverables.length > 0)) && run.deliverables.length > 0 ? (
        <ul className="sage-store-result__deliverables" aria-label="交付文件">
          {run.deliverables.map((item) => {
            const wsFile = run.workspaceFiles?.find((f) => f.kind === item.kind || f.filename === item.filename)
            return (
              <li key={item.kind} data-kind={item.kind}>
                <span>{DELIVERABLE_LABELS[item.kind]}</span>
                <span className="sage-store-result__filename">{item.filename}</span>
                {wsFile !== undefined ? (
                  <small className="ds1-num" data-workspace-path={wsFile.relativePath}>
                    {`已落入工作区：${wsFile.relativePath}`}
                  </small>
                ) : null}
                {item.url === null
                  ? (wsFile === undefined ? <span>下载链接待核对</span> : null)
                  : <a href={item.url} download={item.filename}>打开</a>}
              </li>
            )
          })}
        </ul>
      ) : null}

      {run.state === 'delivered' && run.workspaceFiles !== undefined && run.workspaceFiles.length > 0 ? (
        <p className="control-note ds1-num" data-testid="store-workspace-landed-files">
          {`已同步至绑定工作区（${String(run.workspaceFiles.length)} 份）：${run.workspaceFiles.map((f) => f.relativePath).join('、')}`}
        </p>
      ) : null}

      {(isContentReviewWorkflow(run.workflow ?? '') || (run.unitRows !== undefined && run.unitRows.length > 0))
        && (run.state === 'delivered' || run.state === 'cancelled') ? (
        <StoreContentReviewAuditCard
          run={run}
          busy={busy}
          {...(occurrenceReplacements !== undefined ? { replacements: occurrenceReplacements } : {})}
          {...(onExportAuditXlsx !== undefined ? { onExportAuditXlsx } : {})}
          {...(onApplyOccurrenceReplacement !== undefined ? { onApplyReplacement: onApplyOccurrenceReplacement } : {})}
          {...(onConfirmOccurrenceReplacement !== undefined ? { onConfirmReplacement: onConfirmOccurrenceReplacement } : {})}
        />
      ) : null}

      {run.state === 'delivered' && (onOpenDeliverables !== undefined || onMaterializeDeliverables !== undefined || canAcceptNow || isAccepted) ? (
        <div className="page-tools">
          {isAccepted ? (
            <span className="wf-status-pill" data-status="live" data-testid="store-run-accepted-badge">
              {`已验收${run.acceptedAt ? ` · ${run.acceptedAt}` : ''}`}
            </span>
          ) : canAcceptNow && onAcceptRun !== undefined ? (
            <button
              type="button"
              className="primary-button"
              data-testid="store-accept-run-btn"
              disabled={busy}
              onClick={() => onAcceptRun(run.runId)}
            >
              确认验收
            </button>
          ) : null}
          {onMaterializeDeliverables !== undefined ? (
            <button
              type="button"
              className="text-button"
              data-testid="store-sync-workspace-btn"
              disabled={busy}
              onClick={() => onMaterializeDeliverables(run.runId)}
            >
              同步至工作区
            </button>
          ) : null}
          {onOpenDeliverables !== undefined ? (
            <button type="button" className="text-button" aria-label="在成果中打开" onClick={onOpenDeliverables}>
              在「成果」中打开
            </button>
          ) : null}
        </div>
      ) : null}

      {run.state === 'delivered' && open ? (
        <div className="sage-store-result__appeal" data-testid="store-appeal-entry">
          <p className="ds1-num">
            {run.appealDeadline !== null
              ? `交付后 72 小时内在结果页申诉（截止 ${run.appealDeadline}），2 个工作日内答复。`
              : '交付后 3 天内在结果页申诉，2 个工作日内答复。'}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onAppeal(run.runId)
              if (onSubmitAppeal !== undefined) setAppealDialogOpen(true)
            }}
          >
            去申诉
          </button>
        </div>
      ) : null}

      {appealDialogOpen && open && onSubmitAppeal !== undefined ? (
        <StoreAppealDialog
          runId={run.runId}
          busy={busy}
          onSubmit={(targetRunId, payload) => {
            onSubmitAppeal(targetRunId, payload)
          }}
          onCancel={() => setAppealDialogOpen(false)}
        />
      ) : null}

      {hasAppeal ? <StoreAppealTimelineCard run={run} /> : null}

      {message === null ? null : <p className="sage-store-quote__message" role="status">{message}</p>}

      {handoffs.length === 0 ? null : (
        <div className="sage-store-result__handoffs">
          <div className="ds1-quote-row">
            <p>5 条后续动作 · 交给对应专家开新会话（本期只出草稿，不发店铺）</p>
            <button
              type="button"
              className="text-button"
              data-testid="store-refresh-drafts-btn"
              disabled={busy}
              onClick={() => { onRefreshDrafts?.(run.runId) }}
            >
              刷新复核状态
            </button>
          </div>
          <ul>
            {handoffs.map((handoff) => {
              const draft = drafts.find((item) => item.insightKey === handoff.key)
              const unlocked = draft !== undefined && copyUnlocked(draft) && !(lockedDraftIds?.has(draft.draftId) ?? false)
              return (
                <li key={handoff.key} className="sage-store-handoff" data-key={handoff.key}>
                  <span>{handoff.label}</span>
                  <button type="button" disabled={busy} onClick={() => { onHandoff?.(handoff.key, handoff.expertId) }}>
                    交给 {handoff.expertName}
                  </button>
                  {draft === undefined ? <span className="sage-store-handoff__state">{handoff.gated ? '尚未生成草稿' : '专家接力 · 免复核'}</span> : (
                    <>
                      <span className="sage-store-handoff__state" data-state={draft.state}>
                        {draft.title} · {draft.state === 'reviewed_ready' && unlocked ? '已通过律衡复核' : draft.state === 'lvh_reviewing' ? '律衡复核中' : '待律衡复核'}
                      </span>
                      <button
                        type="button"
                        className={unlocked ? 'text-button' : 'ds1-solid-disabled plugin-uninstall-locked'}
                        style={unlocked ? undefined : { opacity: 1 }}
                        disabled={busy || !unlocked}
                        title={unlocked ? undefined : DRAFT_LOCKED_TOOLTIP}
                        aria-label={`复制草稿 ${draft.title}`}
                        onClick={() => { onCopyDraft?.(draft.draftId) }}
                      >
                        复制
                      </button>
                      <button
                        type="button"
                        className={unlocked ? 'text-button' : 'ds1-solid-disabled plugin-uninstall-locked'}
                        style={unlocked ? undefined : { opacity: 1 }}
                        disabled={busy || !unlocked}
                        title={unlocked ? undefined : DRAFT_LOCKED_TOOLTIP}
                        aria-label={`导出文件 ${draft.title}`}
                        onClick={() => { onExportDraft?.(draft.draftId, draft.title) }}
                      >
                        导出文件
                      </button>
                      {!unlocked && onReplaceSafeDraft !== undefined
                        ? <button type="button" className="text-button" disabled={busy}
                          onClick={() => { onReplaceSafeDraft(draft.draftId) }}>一键替换为安全表达</button>
                        : null}
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}

export function StoreRunPanel(props: StoreRunPanelProps): ReactNode {
  return props.run === null
    ? <QuoteSteps {...props} />
    : <RunResult {...props} run={props.run} />
}
