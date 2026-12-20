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
  cancelRun,
  estimateStoreSentiment,
  exportStoreDraft,
  openStoreWebsite,
  quoteStoreWorkflow,
  readStoreBillingAccounts,
  readStoreDeliverables,
  readStoreDrafts,
  readStoreRun,
  selectStoreBillingAccount,
  startStoreRun,
} from './store-run-client.js'
import {
  canonicalStoreWorkflowSlug,
  validateAppealInput,
  type StoreDraftView,
  type StoreEstimate,
  type StoreHandoffView,
  type StoreQuoteFormInput,
  type StoreQuoteView,
  type StoreRunView,
} from './store-run-contract.js'
import { StoreRunPanel, type StoreRunnableWorkflowOption } from './store-run-panel.js'
import { explainRefusal, recordRefusal } from '../ui/reason-copy.js'
import { StatePanel } from '../ui/state-panel.js'

const EMPTY_ESTIMATE: StoreEstimate = { state: 'unavailable' }
const POLL_MS = 4000

const DEFAULT_RUNNABLE_WORKFLOWS: readonly StoreRunnableWorkflowOption[] = [
  { slug: 'user-sentiment-analysis', title: '用户情绪分析' },
  { slug: 'content-review', title: '商品内容合规预审' },
]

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
    () => canonicalStoreWorkflowSlug(activeWorkflowSlug ?? 'user-sentiment-analysis'),
  )
  const [localBillingAccounts, setLocalBillingAccounts] = useState<BillingAccountProjection | null>(
    billingAccounts ?? null,
  )
  const [estimate, setEstimate] = useState<StoreEstimate>(EMPTY_ESTIMATE)
  const [quote, setQuote] = useState<StoreQuoteView | null>(null)
  const [run, setRun] = useState<StoreRunView | null>(null)
  const [drafts, setDrafts] = useState<readonly StoreDraftView[]>([])
  const [handoffs, setHandoffs] = useState<readonly StoreHandoffView[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const lastSentimentRequest = useRef<{ readonly productRef: string; readonly days: 30 | 90 } | null>(null)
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

  const loadDrafts = async (runId: string): Promise<void> => {
    const result = await readStoreDrafts(runId)
    if (result.state !== 'read') return
    setDrafts(result.data.drafts)
    setHandoffs(result.data.handoffs)
  }

  const refusal = (what: string, code: string): string => {
    recordRefusal(what, code)
    return explainRefusal(what, code)
  }

  const switchWorkflow = (slug: string): void => {
    const next = canonicalStoreWorkflowSlug(slug)
    setSelectedWorkflow(next)
    setQuote(null)
    setRun(null)
    setMessage(null)
    onSelectWorkflow?.(next)
  }

  const estimateRun = (productRef: string, days: 30 | 90): void => {
    lastSentimentRequest.current = { productRef, days }
    setBusy(true); setMessage(null)
    void estimateStoreSentiment(productRef, days).then((result) => {
      setBusy(false)
      if (result.state === 'read') { setEstimate(result.data); return }
      setEstimate(EMPTY_ESTIMATE)
      setMessage(refusal('评论量预估没有完成', result.code))
    })
  }

  const executeQuote = (input: StoreQuoteFormInput): void => {
    lastQuoteInput.current = input
    if (input.productRef !== undefined && (input.days === 30 || input.days === 90)) {
      lastSentimentRequest.current = { productRef: input.productRef, days: input.days }
    }
    setBusy(true); setMessage(null)
    void quoteStoreWorkflow(input).then((result) => {
      setBusy(false)
      if (result.state === 'read') { setQuote(result.data); return }
      setMessage(refusal('报价没有生成', result.code))
    })
  }

  const quoteSentimentLegacy = (productRef: string, days: 30 | 90): void => {
    executeQuote({
      workflow: selectedWorkflow,
      productRef,
      days,
      ...(estimate.state === 'ok' ? { estimatedReviews: estimate.estimatedReviews } : {}),
    })
  }

  const handleSelectBillingAccount = (accountId: string): void => {
    setBusy(true); setMessage(null)
    void selectStoreBillingAccount(accountId, true).then(async (res) => {
      if (res.state !== 'read') {
        setBusy(false)
        setMessage(refusal('切换计费账户未完成', res.code))
        return
      }
      setLocalBillingAccounts(res.data)
      onBillingAccountChanged?.(res.data)
      const pendingQuote = lastQuoteInput.current
      if (pendingQuote !== null) {
        const requoted = await quoteStoreWorkflow(pendingQuote)
        setBusy(false)
        if (requoted.state === 'read') {
          setQuote(requoted.data)
          setMessage('已切换计费账户并重新生成报价。')
          return
        }
        setQuote(null)
        setMessage(refusal('已切换计费账户，但重新生成报价未完成', requoted.code))
        return
      }
      setBusy(false)
      setQuote(null)
      setMessage('已切换计费账户。')
    })
  }

  const handleOpenWebsite = (section: 'billing-credits' | 'enterprise-console'): void => {
    void openStoreWebsite(section).then((res) => {
      if (res.state === 'refused') {
        setMessage(refusal('打开官网页面没有成功', res.code))
      }
    })
  }

  const start = (quoteId: string): void => {
    setBusy(true); setMessage(null)
    void startStoreRun(quoteId).then((result) => {
      setBusy(false)
      if (result.state !== 'read') { setMessage(refusal('运行没有开始', result.code)); return }
      setRun(result.data)
      setQuote(null)
      setMessage(result.data.state === 'delivered'
        ? '运行已完成，交付物已生成。'
        : '运行已提交，进度会自动刷新。')
      if (result.data.state === 'delivered') void loadDrafts(result.data.runId)
    })
  }

  const handleCancelRun = (runId: string): void => {
    setBusy(true); setMessage(null)
    void cancelRun(runId).then((result) => {
      setBusy(false)
      if (result.state !== 'read') { setMessage(refusal('取消运行未完成', result.code)); return }
      setRun(result.data)
      setMessage(null)
    })
  }

  const handleAcceptRun = (runId: string): void => {
    setBusy(true); setMessage(null)
    void acceptRun(runId).then((result) => {
      setBusy(false)
      if (result.state !== 'read') { setMessage(refusal('确认验收未完成', result.code)); return }
      setRun({
        ...result.data,
        acceptedAt: result.data.acceptedAt ?? new Date().toISOString(),
        canAccept: false,
        canAppeal: false,
      })
      setMessage('已确认验收。')
    })
  }

  const widen = (): void => {
    const last = lastSentimentRequest.current
    if (last === null) { setMessage('先填写商品并预估评论量。'); return }
    setBusy(true); setMessage(null)
    void quoteStoreWorkflow({ workflow: 'user-sentiment-analysis', productRef: last.productRef, days: 90 }).then((result) => {
      if (result.state !== 'read') { setBusy(false); setMessage(refusal('放宽时间窗没有成功', result.code)); return }
      setQuote(result.data)
      start(result.data.quoteId)
    })
  }

  const submitAppeal = (
    runId: string,
    payload: { readonly reason: string; readonly item: string },
  ): void => {
    const check = validateAppealInput(payload)
    if (!check.ok) {
      setMessage(check.message)
      return
    }
    setBusy(true); setMessage(null)
    void appealStoreRun(runId, check.reason, { item: check.item }).then((result) => {
      setBusy(false)
      if (result.state !== 'read') { setMessage(refusal('申诉没有提交成功', result.code)); return }
      const updated = result.data
      const ensuredAppeal = updated.appeal ?? {
        number: 'A-SUBMITTED',
        state: 'open' as const,
        status: 'appealing' as const,
        units: [],
        item: check.item,
        reason: check.reason,
        createdAt: new Date().toISOString(),
        decisions: null,
        decisionReason: '',
        decidedAt: null,
        refundCredits: 0,
      }
      setRun({
        ...updated,
        canAppeal: false,
        canAccept: false,
        appeal: ensuredAppeal,
        appealStatus: updated.appealStatus ?? ensuredAppeal.status,
      })
      setMessage('申诉已提交，2 个工作日内答复。')
    })
  }

  const copyDraft = (draftId: string): void => {
    setBusy(true); setMessage(null)
    void exportStoreDraft(draftId, 'copy').then(async (result) => {
      setBusy(false)
      if (result.state !== 'read') { setMessage(refusal('草稿还不能复制', result.code)); return }
      try {
        await navigator.clipboard.writeText(result.data.body)
        setMessage('已复制到剪贴板。')
      } catch {
        setMessage('复制没有成功，请重试。')
      }
    })
  }

  const exportDraft = (draftId: string, title: string): void => {
    setBusy(true); setMessage(null)
    void exportStoreDraft(draftId, 'export').then((result) => {
      setBusy(false)
      if (result.state !== 'read') { setMessage(refusal('草稿还不能导出', result.code)); return }
      const safeName = title.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 48) || draftId
      if (typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined') {
        const blob = new Blob([result.data.body], { type: 'text/markdown;charset=utf-8' })
        const href = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = href
        anchor.download = `${safeName}.md`
        anchor.click()
        if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(href)
      }
      setMessage('已导出草稿文件。')
    })
  }

  const workflowOptions = runnableWorkflows !== undefined && runnableWorkflows.length > 0
    ? runnableWorkflows
    : DEFAULT_RUNNABLE_WORKFLOWS
  const activeOption = workflowOptions.find(
    (item) => canonicalStoreWorkflowSlug(item.slug) === selectedWorkflow,
  )
  const sectionLabel = activeOption?.title ?? '用户情绪分析'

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
      onHandoff={(_key, expertId) => { onOpenExpert?.(expertId) }}
      onCopyDraft={copyDraft}
      onExportDraft={exportDraft}
      {...(onOpenDeliverables === undefined ? {} : { onOpenDeliverables })}
    />
  </section>
}

/** Narrow helper for tests: the section never shows a control whose label names the ledger. */
export const STORE_SECTION_FORBIDDEN_LABEL = '查看执行台账'
