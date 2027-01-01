/**
 * T-W4-02-WIRE & Wave F3 (TKT-F3-03): Live Store workflow quote, run, cancel,
 * accept, and 1000-character appeal section on the 工作流 page.
 *
 * The section owns no business fact: every estimate, quote, run, deliverable URL and draft
 * verdict comes from the main-owned personal-cloud transport. When the cloud store is not
 * configured or the session is offline the section renders an honest `StatePanel` with the
 * refusal code in `data-reason` and user language from `explainRefusal()`.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { BillingAccountProjection } from '../../../../domain/billing-account-state.js'
import {
  acceptRun,
  appealStoreRun,
  applyStoreReviewReplacement,
  cancelRun,
  confirmStoreReviewReplacement,
  estimateStoreSentiment,
  exportStoreAuditXlsx,
  exportStoreDraft,
  materializeStoreRunDeliverables,
  openStoreWebsite,
  parseLocalSentimentReviewSample,
  quoteStoreWorkflow,
  readStoreBillingAccounts,
  readStoreDeliverables,
  readStoreDrafts,
  readStoreRun,
  selectStoreBillingAccount,
  startStoreRun,
  uploadAndQuoteContentReview,
  uploadStoreVocDatasetFile,
  type StoreUploadableImageBlob,
} from './store-run-client.js'
import {
  DRAFT_LOCKED_TOOLTIP,
  canonicalStoreWorkflowSlug,
  copyUnlocked,
  validateAppealInput,
  type StoreDraftView,
  type StoreEstimate,
  type StoreHandoffView,
  type StoreOccurrenceReplacementView,
  type StoreQuoteFormInput,
  type StoreQuoteView,
  type StoreRunView,
} from './store-run-contract.js'
import type { StoreOccurrenceReplacementRequest } from './store-run-lifecycle-cards.js'
import { StoreRunPanel, type StoreRunnableWorkflowOption } from './store-run-panel.js'
import {
  STORE_CANONICAL_WORKFLOWS,
  deriveStoreRunnableWorkflows,
  getDynamicWorkflowCatalogItems,
} from './store-workflow-catalog.js'
import { explainRefusal, recordRefusal } from '../ui/reason-copy.js'
import { StatePanel } from '../ui/state-panel.js'

const EMPTY_ESTIMATE: StoreEstimate = { state: 'unavailable' }
const POLL_MS = 4000

const DEFAULT_RUNNABLE_WORKFLOWS: readonly StoreRunnableWorkflowOption[] = deriveStoreRunnableWorkflows(STORE_CANONICAL_WORKFLOWS)
const DEFAULT_WORKFLOW_SLUG = DEFAULT_RUNNABLE_WORKFLOWS[0]?.slug ?? ''

const REFUSAL_TITLE: Readonly<Record<string, string>> = {
  'cloud-not-configured': '本机还没有配置云端 Store 地址',
  'cloud-signed-out': '需要先登录 Sage 账号',
  'cloud-unreachable': '这次没有连上云端 Store',
  'cloud-session-stale': '登录状态已更新，请重新打开本页',
  'cloud-generation-stale': '数据根状态已变更，请重新打开本页',
  'store-account-unavailable': '这个账号还没有可用的计费账户',
  'store-account-selection-required': '请先选择默认计费账户',
}

const CONNECTION_REFUSALS: ReadonlySet<string> = new Set([
  ...Object.keys(REFUSAL_TITLE), 'cloud-root-closed', 'ACCOUNT_REQUIRED', 'ACCOUNT_UNAVAILABLE',
  'ACCOUNT_CONTEXT_REQUIRED', 'desktop-bearer-required', 'desktop-auth-unconfigured', 'desktop-jwks-unavailable',
])

function isConnectionRefusal(code: string): boolean {
  return CONNECTION_REFUSALS.has(code) || code.startsWith('desktop-token-') || code.startsWith('desktop-account-')
}

function refusalTitle(code: string): string {
  if (Object.hasOwn(REFUSAL_TITLE, code)) return REFUSAL_TITLE[code]!
  if (code === 'desktop-token-scope-denied') return '这个 Sage 账号没有使用云端 Store 的权限'
  if (code.startsWith('desktop-token-') || code === 'desktop-bearer-required') return '登录状态已失效，请重新登录 Sage 账号'
  if (code.startsWith('desktop-account-')) return '这个 Sage 账号还不能使用云端 Store'
  if (code === 'ACCOUNT_REQUIRED' || code === 'ACCOUNT_UNAVAILABLE' || code === 'ACCOUNT_CONTEXT_REQUIRED') {
    return '计费账户状态已变化，请重新打开本页'
  }
  if (code === 'desktop-auth-unconfigured' || code === 'desktop-jwks-unavailable') return '云端登录服务暂时不可用'
  return '云端工作流暂时不可用'
}

export interface StoreWorkflowSectionProps {
  /** Opens the expert page on the selected handoff seat. Absent keeps the button disabled. */
  readonly onOpenExpert?: (expertId: string) => void
  /** Opens 成果 once deliverables are ready. */
  readonly onOpenDeliverables?: () => void
  /** Active workflow slug selected from WorkflowsPane catalog. */
  readonly activeWorkflowSlug?: string
  readonly runnableWorkflows?: readonly StoreRunnableWorkflowOption[]
  readonly onSelectWorkflow?: (slug: string) => void
  readonly billingAccounts?: BillingAccountProjection | null
  readonly onBillingAccountChanged?: (projection: BillingAccountProjection) => void
}

export function StoreWorkflowSection({
  onOpenExpert,
  onOpenDeliverables,
  activeWorkflowSlug,
  runnableWorkflows,
  onSelectWorkflow,
  billingAccounts,
  onBillingAccountChanged,
}: StoreWorkflowSectionProps): ReactNode {
  const [probe, setProbe] = useState<'loading' | 'ready' | { readonly code: string }>('loading')
  const [selectedWorkflow, setSelectedWorkflow] = useState<string>(
    () => canonicalStoreWorkflowSlug(activeWorkflowSlug ?? DEFAULT_WORKFLOW_SLUG),
  )
  const [localBillingAccounts, setLocalBillingAccounts] = useState<BillingAccountProjection | null>(
    billingAccounts ?? null,
  )
  const [estimate, setEstimate] = useState<StoreEstimate>(EMPTY_ESTIMATE)
  const [quote, setQuote] = useState<StoreQuoteView | null>(null)
  const [run, setRun] = useState<StoreRunView | null>(null)
  const [drafts, setDrafts] = useState<readonly StoreDraftView[]>([])
  const [handoffs, setHandoffs] = useState<readonly StoreHandoffView[]>([])
  const [lockedDraftIds, setLockedDraftIds] = useState<ReadonlySet<string>>(() => new Set())
  const [occurrenceReplacements, setOccurrenceReplacements] = useState<Readonly<Record<string, StoreOccurrenceReplacementView>>>({})
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const lastSentimentRequest = useRef<{ readonly productRef: string; readonly days: 30 | 90; readonly fileIds?: readonly string[] } | null>(null)
  const lastQuoteInput = useRef<StoreQuoteFormInput | null>(null)

  useEffect(() => {
    if (billingAccounts !== undefined) {
      setLocalBillingAccounts(billingAccounts)
    }
  }, [billingAccounts])

  useEffect(() => {
    if (activeWorkflowSlug === undefined || activeWorkflowSlug === '') return
    const next = canonicalStoreWorkflowSlug(activeWorkflowSlug)
    setSelectedWorkflow((prev) => {
      if (prev !== next) {
        setQuote(null)
        setRun(null)
        setMessage(null)
      }
      return next
    })
  }, [activeWorkflowSlug])

  const probeReadyRef = useRef(false)
  const loadLibrary = useCallback(async () => {
    const keepReady = probeReadyRef.current
    if (!keepReady) setProbe('loading')
    const result = await readStoreDeliverables()
    if (result.state === 'read' || !isConnectionRefusal(result.code)) {
      probeReadyRef.current = true
      setProbe('ready')
      if (billingAccounts === undefined) {
        void readStoreBillingAccounts().then((accountsRes) => {
          if (accountsRes.state === 'read') setLocalBillingAccounts(accountsRes.data)
        })
      }
      return
    }
    if (keepReady) {
      setMessage(refusal('刷新云端目录未成功，已保留当前页面内容', result.code))
      return
    }
    setProbe({ code: result.code })
  }, [billingAccounts])

  useEffect(() => { void loadLibrary() }, [loadLibrary])

  useEffect(() => {
    if (run === null || (run.state !== 'queued' && run.state !== 'running')) return
    const timer = setTimeout(() => {
      void readStoreRun(run.runId).then((outcome) => {
        if (outcome.state === 'read') setRun(outcome.data)
      })
    }, POLL_MS)
    return () => { clearTimeout(timer) }
  }, [run])

  const loadDrafts = async (runId: string): Promise<boolean> => {
    const result = await readStoreDrafts(runId)
    if (result.state !== 'read') return false
    setDrafts(result.data.drafts)
    setHandoffs(result.data.handoffs)
    setLockedDraftIds((prev) => {
      if (prev.size === 0) return prev
      const next = new Set(prev)
      for (const d of result.data.drafts) {
        if (copyUnlocked(d)) next.delete(d.draftId)
      }
      return next
    })
    return true
  }

  const refusal = (what: string, code: string): string => {
    recordRefusal(what, code)
    return explainRefusal(what, code)
  }

  const switchWorkflow = (slug: string): void => {
    const next = canonicalStoreWorkflowSlug(slug)
    setSelectedWorkflow(next)
    lastSentimentRequest.current = null
    setQuote(null)
    setRun(null)
    setMessage(null)
    onSelectWorkflow?.(next)
  }

  const runBusy = <T,>(
    p: () => Promise<{ readonly state: 'read'; readonly data: T } | { readonly state: 'refused'; readonly code: string }>,
    errLabel: string,
    onOk: (data: T) => void | Promise<void>,
    onErr?: (code: string) => void,
  ): void => {
    setBusy(true); setMessage(null)
    void p().then(async (r) => {
      if (r.state !== 'read') { setBusy(false); if (onErr) onErr(r.code); else setMessage(refusal(errLabel, r.code)); return }
      try { await onOk(r.data) } finally { setBusy(false) }
    })
  }
  const saveBlob = (data: BlobPart, type: string, name: string): void => {
    if (typeof URL.createObjectURL !== 'function' || typeof Blob === 'undefined') return
    const href = URL.createObjectURL(new Blob([data], { type }))
    const a = document.createElement('a'); a.href = href; a.download = name; a.click()
    URL.revokeObjectURL?.(href)
  }
  const refreshRun = async (runId: string) => { const r = await readStoreRun(runId); if (r.state === 'read') setRun(r.data) }
  const handleDraftRefusal = (draftId: string, label: string, code: string) => {
    if (code === 'REVIEW_REQUIRED') { setLockedDraftIds((p) => new Set([...p, draftId])); setMessage(`${DRAFT_LOCKED_TOOLTIP}。`) }
    else setMessage(refusal(label, code))
  }

  const estimateRun = (productRef: string, days: 30 | 90): void => {
    lastSentimentRequest.current = { productRef, days }
    runBusy(() => estimateStoreSentiment(productRef, days), '评论量预估没有完成', setEstimate, (code) => {
      setEstimate(EMPTY_ESTIMATE); setMessage(refusal('评论量预估没有完成', code))
    })
  }

  const executeQuote = (input: StoreQuoteFormInput): void => {
    const canonical = canonicalStoreWorkflowSlug(input.workflow ?? selectedWorkflow)
    const sampleIds = lastSentimentRequest.current?.fileIds
    const eff = !input.fileIds && sampleIds?.length && ['user-sentiment-analysis', 'voc-nps-estimation', 'voc-opportunity-insight'].includes(canonical)
      ? { ...input, fileIds: sampleIds } : input
    lastQuoteInput.current = eff
    if (eff.productRef !== undefined && (eff.days === 30 || eff.days === 90)) {
      lastSentimentRequest.current = { productRef: eff.productRef, days: eff.days, ...(eff.fileIds ? { fileIds: eff.fileIds } : {}) }
    }
    runBusy(() => quoteStoreWorkflow(eff), '报价没有生成', setQuote)
  }

  const quoteSentimentLegacy = (productRef: string, days: 30 | 90): void => {
    const fileIds = lastSentimentRequest.current?.fileIds
    executeQuote({
      workflow: selectedWorkflow, productRef, days,
      ...(fileIds?.length ? { fileIds } : {}),
      ...(estimate.state === 'ok' ? { estimatedReviews: estimate.estimatedReviews } : {}),
    })
  }

  const handleSelectBillingAccount = (accountId: string): void => {
    runBusy(() => selectStoreBillingAccount(accountId, true), '切换计费账户未完成', async (data) => {
      setLocalBillingAccounts(data); onBillingAccountChanged?.(data)
      if (lastQuoteInput.current === null) { setQuote(null); setMessage('已切换计费账户。'); return }
      const rq = await quoteStoreWorkflow(lastQuoteInput.current)
      if (rq.state === 'read') { setQuote(rq.data); setMessage('已切换计费账户并重新生成报价。') }
      else { setQuote(null); setMessage(refusal('已切换计费账户，但重新生成报价未完成', rq.code)) }
    })
  }

  const handleOpenWebsite = (section: 'billing-credits' | 'enterprise-console'): void => {
    void openStoreWebsite(section).then((res) => { if (res.state === 'refused') setMessage(refusal('打开官网页面没有成功', res.code)) })
  }

  const start = (quoteId: string): void => {
    runBusy(() => startStoreRun(quoteId), '运行没有开始', (data) => {
      setRun(data); setQuote(null)
      setMessage(data.state === 'delivered' ? '运行已完成，交付物已生成。' : '运行已提交，进度会自动刷新。')
      if (data.state === 'delivered') void loadDrafts(data.runId)
    })
  }

  const handleCancelRun = (runId: string): void => {
    if (run !== null && run.runId === runId && run.state !== 'queued' && run.state !== 'running') return
    runBusy(() => cancelRun(runId), '取消运行未完成', (data) => { setRun(data); setMessage(null) })
  }

  const handleAcceptRun = (runId: string): void => {
    runBusy(() => acceptRun(runId), '确认验收未完成', (data) => {
      setRun({ ...data, acceptedAt: data.acceptedAt ?? new Date().toISOString(), canAccept: false, canAppeal: false })
      setMessage('已确认验收。')
    })
  }

  const widen = (): void => {
    const last = lastSentimentRequest.current
    if (last === null) { setMessage('先填写商品并预估评论量。'); return }
    runBusy(
      () => quoteStoreWorkflow({ workflow: 'user-sentiment-analysis', productRef: last.productRef, days: 90, ...(last.fileIds?.length ? { fileIds: last.fileIds } : {}) }),
      '放宽时间窗没有成功',
      (data) => { setQuote(data); start(data.quoteId) },
    )
  }

  const submitAppeal = (runId: string, payload: { readonly reason: string; readonly item: string }): void => {
    const check = validateAppealInput(payload)
    if (!check.ok) { setMessage(check.message); return }
    runBusy(() => appealStoreRun(runId, check.reason, { item: check.item }), '申诉没有提交成功', (updated) => {
      const a = updated.appeal ?? {
        number: 'A-SUBMITTED', state: 'open' as const, status: 'appealing' as const, units: [],
        item: check.item, reason: check.reason, createdAt: new Date().toISOString(),
        decisions: null, decisionReason: '', decidedAt: null, refundCredits: 0,
      }
      setRun({ ...updated, canAppeal: false, canAccept: false, appeal: a, appealStatus: updated.appealStatus ?? a.status })
      setMessage('申诉已提交，2 个工作日内答复。')
    })
  }

  const copyDraft = (draftId: string): void => {
    runBusy(() => exportStoreDraft(draftId, 'copy'), '草稿还不能复制', async (d) => {
      try { await navigator.clipboard.writeText(d.body); setMessage('已复制到剪贴板。') }
      catch { setMessage('复制没有成功，请重试。') }
    }, (code) => handleDraftRefusal(draftId, '草稿还不能复制', code))
  }

  const exportDraft = (draftId: string, title: string): void => {
    runBusy(() => exportStoreDraft(draftId, 'export'), '草稿还不能导出', (d) => {
      const safeName = title.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 48) || draftId
      saveBlob(d.body, 'text/markdown;charset=utf-8', `${safeName}.md`)
      setMessage(d.workspaceFile?.relativePath ? `已导出草稿文件（已落入工作区 ${d.workspaceFile.relativePath}）。` : '已导出草稿文件。')
    }, (code) => handleDraftRefusal(draftId, '草稿还不能导出', code))
  }

  const handleRefreshDrafts = (runId: string): void => {
    setBusy(true); setMessage(null)
    void loadDrafts(runId).then((ok) => { setBusy(false); setMessage(ok ? '已刷新律衡合规复核状态。' : '刷新复核状态未完成，请稍后重试。') })
  }

  const handleUploadAndQuote = (input: { readonly category: string; readonly files: readonly StoreUploadableImageBlob[] }): void => {
    runBusy(() => uploadAndQuoteContentReview(input), '上传待审图片并生成报价未完成', (d) => {
      lastQuoteInput.current = { workflow: 'content-review', category: input.category, fileIds: d.fileIds }
      setQuote(d.quote); setMessage(`已上传 ${d.fileIds.length} 张图片并生成报价。`)
    })
  }

  const handleParseReviewSample = (file: StoreUploadableImageBlob, days: 30 | 90): void => {
    runBusy(() => parseLocalSentimentReviewSample(file, days), '解析本地评论样本未完成', async (d) => {
      let vocFileId: string | null = null
      const lower = file.name.toLowerCase()
      if (lower.endsWith('.csv') || lower.endsWith('.jsonl')) {
        const up = await uploadStoreVocDatasetFile(file)
        if (up.state !== 'read') { lastSentimentRequest.current = null; setMessage(refusal('上传本地评论数据集未完成', up.code)); return }
        vocFileId = up.data.id
      }
      const ref = { productRef: d.productRef, days, ...(vocFileId ? { fileIds: [vocFileId] } : {}) }
      lastSentimentRequest.current = ref
      lastQuoteInput.current = { workflow: selectedWorkflow, ...ref }
      setEstimate({ state: 'ok', estimatedReviews: d.validReviews, tier: d.tier, suggest90Days: d.suggest90Days })
      const tierText = d.tier === 'insufficient' ? '少于 30 条有效评论（按未计费并 100% 退回预留额度处理）'
        : d.tier === 'low' ? '30–49 条有效评论（样本偏少）' : '样本充足（>= 50 条）'
      setMessage(`已解析${vocFileId ? `并上传本地样本（${vocFileId.slice(0, 8)}）` : '本地样本'}：有效评论 ${d.validReviews} 条 · ${tierText}。`)
    })
  }

  const handleMaterializeDeliverables = (runId: string): void => {
    runBusy(() => materializeStoreRunDeliverables(runId), '同步交付物至工作区未完成', async (d) => {
      await refreshRun(runId); setMessage(`已将 ${d.files.length} 份交付文件同步至绑定工作区。`)
    })
  }

  const handleExportAuditXlsx = (runId: string): void => {
    runBusy(() => exportStoreAuditXlsx(runId), '导出 Excel 审核汇总表未完成', async (d) => {
      if (typeof atob === 'function') {
        const raw = atob(d.base64Xlsx)
        const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0))
        saveBlob(bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', d.filename)
      }
      await refreshRun(runId)
      setMessage(d.relativePath ? `已生成并落盘 Excel 审核汇总表（${d.relativePath}）。` : `已导出 ${d.filename}。`)
    })
  }

  const handleApplyReplacement = (req: StoreOccurrenceReplacementRequest): void => {
    runBusy(() => applyStoreReviewReplacement(req), '提交定位替换未完成', (d) => {
      setOccurrenceReplacements((p) => ({ ...p, [req.proposalId]: d }))
      setMessage('已写入本地编辑草稿，当前为「状态待核定」，确认新版本后生效。')
    })
  }

  const handleConfirmReplacement = (draftId: string, expectedRevisionId: string): void => {
    runBusy(() => confirmStoreReviewReplacement(draftId, expectedRevisionId), '确认核定写回未完成', (d) => {
      setOccurrenceReplacements((p) => ({ ...p, [d.proposalId]: d }))
      setMessage(`已完成定位替换写回（新版本 ${d.newRevisionId ?? ''}）。`)
    })
  }

  const workflowOptions = runnableWorkflows !== undefined && runnableWorkflows.length > 0
    ? runnableWorkflows
    : DEFAULT_RUNNABLE_WORKFLOWS
  const activeOption = workflowOptions.find(
    (item) => canonicalStoreWorkflowSlug(item.slug) === selectedWorkflow,
  )
  const selectedCatalogItem = STORE_CANONICAL_WORKFLOWS.find(
    (item) => canonicalStoreWorkflowSlug(item.backendSlug ?? item.slug) === selectedWorkflow,
  )
  const dynamicTitle = getDynamicWorkflowCatalogItems()?.find(
    (item) => canonicalStoreWorkflowSlug(item.slug) === selectedWorkflow,
  )?.nameZh
  const sectionLabel = activeOption?.title ?? selectedCatalogItem?.title ?? dynamicTitle ?? '工作流'

  if (probe === 'loading') {
    return <section className="usage-card sage-store-section" aria-label={sectionLabel}>
      <p className="page-note" role="status">正在连接云端 Store…</p>
    </section>
  }
  if (probe !== 'ready') {
    return <section className="usage-card sage-store-section" aria-label={sectionLabel}>
      <StatePanel
        tone="unavailable"
        icon="refresh"
        title={refusalTitle(probe.code)}
        detail={explainRefusal('用户情绪分析暂时不可用', probe.code)}
        reason={probe.code}
        primary={{ label: '重新连接', ariaLabel: '重新连接云端 Store', onClick: () => { void loadLibrary() } }}
      />
    </section>
  }
  return <section className="usage-card sage-store-section" aria-label={sectionLabel}>
    <StoreRunPanel
      workflowSlug={selectedWorkflow}
      workflowTitle={sectionLabel}
      availableWorkflows={workflowOptions}
      onSelectWorkflow={switchWorkflow}
      estimate={estimate}
      quote={quote}
      run={run}
      busy={busy}
      message={message}
      onEstimate={estimateRun}
      onQuote={quoteSentimentLegacy}
      onQuoteWorkflow={executeQuote}
      onStart={start}
      onCancelRun={handleCancelRun}
      onAcceptRun={handleAcceptRun}
      onWidenTo90Days={widen}
      onAppeal={() => { setMessage(null) }}
      onSubmitAppeal={submitAppeal}
      billingAccounts={localBillingAccounts}
      onSelectBillingAccount={handleSelectBillingAccount}
      onOpenWebsite={handleOpenWebsite}
      drafts={drafts}
      handoffs={handoffs}
      lockedDraftIds={lockedDraftIds}
      onRefreshDrafts={handleRefreshDrafts}
      onHandoff={(_key, expertId) => { onOpenExpert?.(expertId) }}
      onCopyDraft={copyDraft}
      onExportDraft={exportDraft}
      onUploadAndQuoteContentReview={handleUploadAndQuote}
      onParseReviewSample={handleParseReviewSample}
      onMaterializeDeliverables={handleMaterializeDeliverables}
      onExportAuditXlsx={handleExportAuditXlsx}
      occurrenceReplacements={occurrenceReplacements}
      onApplyOccurrenceReplacement={handleApplyReplacement}
      onConfirmOccurrenceReplacement={handleConfirmReplacement}
      onRetryQuote={(nextQuote) => {
        setQuote(nextQuote)
        setRun(null)
        setMessage('已生成免重传重试报价，请确认后继续运行。')
      }}
      onRefreshRun={async (runId) => {
        const refreshed = await readStoreRun(runId)
        if (refreshed.state === 'read') setRun(refreshed.data)
      }}
      onResetToQuote={() => {
        setRun(null)
        setQuote(null)
        setMessage(null)
      }}
      {...(onOpenDeliverables === undefined ? {} : { onOpenDeliverables })}
    />
  </section>
}

/** Narrow helper for tests: the section never shows a control whose label names the ledger. */
export const STORE_SECTION_FORBIDDEN_LABEL = '查看执行台账'
