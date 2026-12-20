/**
 * T-W4-02-WIRE: the live 用户情绪分析 section on the 工作流 page.
 *
 * The section owns no business fact: every estimate, quote, run, deliverable URL and draft
 * verdict comes from the main-owned personal-cloud transport. When the cloud store is not
 * configured or the session is offline the section renders an honest `StatePanel` with the
 * refusal code in `data-reason` and user language from `explainRefusal()`; it never renders a
 * mocked success.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

import {
  appealStoreRun,
  estimateStoreSentiment,
  exportStoreDraft,
  quoteStoreSentiment,
  readStoreDeliverables,
  readStoreDrafts,
  readStoreRun,
  startStoreRun,
} from './store-run-client.js'
import { StoreRunPanel } from './store-run-panel.js'
import type { StoreDraftView, StoreEstimate, StoreHandoffView, StoreQuoteView, StoreRunView } from './store-run-contract.js'
import { StatePanel } from '../ui/state-panel.js'
import { explainRefusal, recordRefusal } from '../ui/reason-copy.js'

const EMPTY_ESTIMATE: StoreEstimate = { state: 'unavailable' }
const POLL_MS = 4000

const REFUSAL_TITLE: Readonly<Record<string, string>> = {
  'cloud-not-configured': '本机还没有配置云端 Store 地址',
  'cloud-signed-out': '需要先登录 Sage 账号',
  'cloud-unreachable': '这次没有连上云端 Store',
  'cloud-session-stale': '登录状态已更新，请重新打开本页',
  'cloud-generation-stale': '数据根状态已变更，请重新打开本页',
  'store-account-unavailable': '这个账号还没有可用的计费账户',
  'store-account-selection-required': '这个账号有多个个人计费账户，当前版本暂不支持选择',
}

/** Only these refusals mean the Store cannot be used at all. A run-history read that fails for
 *  another reason must not hide the quote form; each action reports its own refusal.
 *  Sage-2.0 desktop-auth codes (`desktop-token-*`, `desktop-account-*`, …) pass through main
 *  unchanged, so they are matched by prefix. */
const CONNECTION_REFUSALS: ReadonlySet<string> = new Set([
  ...Object.keys(REFUSAL_TITLE), 'cloud-root-closed', 'ACCOUNT_REQUIRED', 'ACCOUNT_UNAVAILABLE',
  'desktop-bearer-required', 'desktop-auth-unconfigured', 'desktop-jwks-unavailable',
])

function isConnectionRefusal(code: string): boolean {
  return CONNECTION_REFUSALS.has(code) || code.startsWith('desktop-token-') || code.startsWith('desktop-account-')
}

function refusalTitle(code: string): string {
  if (Object.hasOwn(REFUSAL_TITLE, code)) return REFUSAL_TITLE[code]!
  if (code === 'desktop-token-scope-denied') return '这个 Sage 账号没有使用云端 Store 的权限'
  if (code.startsWith('desktop-token-') || code === 'desktop-bearer-required') return '登录状态已失效，请重新登录 Sage 账号'
  if (code.startsWith('desktop-account-')) return '这个 Sage 账号还不能使用云端 Store'
  if (code === 'ACCOUNT_REQUIRED' || code === 'ACCOUNT_UNAVAILABLE') return '计费账户状态已变化，请重新打开本页'
  if (code === 'desktop-auth-unconfigured' || code === 'desktop-jwks-unavailable') return '云端登录服务暂时不可用'
  return '用户情绪分析暂时不可用'
}

export interface StoreWorkflowSectionProps {
  /** Opens the expert page on the selected handoff seat. Absent keeps the button disabled. */
  readonly onOpenExpert?: (expertId: string) => void
  /** Opens 成果 once deliverables are ready. */
  readonly onOpenDeliverables?: () => void
}

export function StoreWorkflowSection({ onOpenExpert, onOpenDeliverables }: StoreWorkflowSectionProps): ReactNode {
  const [probe, setProbe] = useState<'loading' | 'ready' | { readonly code: string }>('loading')
  const [estimate, setEstimate] = useState<StoreEstimate>(EMPTY_ESTIMATE)
  const [quote, setQuote] = useState<StoreQuoteView | null>(null)
  const [run, setRun] = useState<StoreRunView | null>(null)
  const [drafts, setDrafts] = useState<readonly StoreDraftView[]>([])
  const [handoffs, setHandoffs] = useState<readonly StoreHandoffView[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [appealFor, setAppealFor] = useState<string | null>(null)
  const [appealReason, setAppealReason] = useState('')
  const lastRequest = useRef<{ readonly productRef: string; readonly days: 30 | 90 } | null>(null)

  const probeReadyRef = useRef(false)
  const loadLibrary = useCallback(async () => {
    const keepReady = probeReadyRef.current
    if (!keepReady) setProbe('loading')
    const result = await readStoreDeliverables()
    if (result.state === 'read' || !isConnectionRefusal(result.code)) {
      probeReadyRef.current = true
      setProbe('ready')
      return
    }
    if (keepReady) {
      setMessage(refusal('刷新云端目录未成功，已保留当前页面内容', result.code))
      return
    }
    setProbe({ code: result.code })
  }, [])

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

  const estimateRun = (productRef: string, days: 30 | 90): void => {
    lastRequest.current = { productRef, days }
    setBusy(true); setMessage(null)
    void estimateStoreSentiment(productRef, days).then((result) => {
      setBusy(false)
      if (result.state === 'read') { setEstimate(result.data); return }
      setEstimate(EMPTY_ESTIMATE)
      setMessage(refusal('评论量预估没有完成', result.code))
    })
  }

  const quoteRun = (productRef: string, days: 30 | 90): void => {
    lastRequest.current = { productRef, days }
    setBusy(true); setMessage(null)
    void quoteStoreSentiment(productRef, days).then((result) => {
      setBusy(false)
      if (result.state === 'read') { setQuote(result.data); return }
      setMessage(refusal('报价没有生成', result.code))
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
        ? '运行已完成，三件交付已进入成果资产库。'
        : '运行已提交，进度会自动刷新。')
      if (result.data.state === 'delivered') void loadDrafts(result.data.runId)
    })
  }

  const widen = (): void => {
    const last = lastRequest.current
    if (last === null) { setMessage('先填写商品并预估评论量。'); return }
    setBusy(true); setMessage(null)
    void quoteStoreSentiment(last.productRef, 90).then((result) => {
      if (result.state !== 'read') { setBusy(false); setMessage(refusal('放宽时间窗没有成功', result.code)); return }
      setQuote(result.data)
      start(result.data.quoteId)
    })
  }

  const submitAppeal = (): void => {
    if (appealFor === null) return
    if (appealReason.trim() === '') { setMessage('请写明申诉理由后再提交。'); return }
    setBusy(true); setMessage(null)
    void appealStoreRun(appealFor, appealReason.trim()).then((result) => {
      setBusy(false)
      if (result.state !== 'read') { setMessage(refusal('申诉没有提交成功', result.code)); return }
      setRun(result.data)
      setAppealFor(null)
      setAppealReason('')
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

  if (probe === 'loading') {
    return <section className="usage-card sage-store-section" aria-label="用户情绪分析">
      <p className="page-note" role="status">正在连接云端 Store…</p>
    </section>
  }
  if (probe !== 'ready') {
    return <section className="usage-card sage-store-section" aria-label="用户情绪分析">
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
  return <section className="usage-card sage-store-section" aria-label="用户情绪分析">
    <StoreRunPanel
      estimate={estimate}
      quote={quote}
      run={run}
      busy={busy || quote?.blocked === true}
      message={quote?.blocked === true ? '当前可用额度不足，先充值或换一个账户再试。' : message}
      onEstimate={estimateRun}
      onQuote={quoteRun}
      onStart={start}
      onWidenTo90Days={widen}
      onAppeal={(runId) => { setAppealFor(runId); setAppealReason('') }}
      drafts={drafts}
      handoffs={handoffs}
      onHandoff={(_key, expertId) => { onOpenExpert?.(expertId) }}
      onCopyDraft={copyDraft}
      onExportDraft={exportDraft}
      {...(onOpenDeliverables === undefined ? {} : { onOpenDeliverables })}
    />
    {appealFor === null ? null : <div className="sage-store-appeal" role="dialog" aria-label="提交申诉">
      <label>
        <span>申诉理由</span>
        <textarea aria-label="申诉理由" rows={3} value={appealReason} disabled={busy}
          onChange={(event) => setAppealReason(event.target.value)} />
      </label>
      <div className="page-tools">
        <button type="button" className="primary-button" disabled={busy} onClick={submitAppeal}>提交申诉</button>
        <button type="button" className="text-button" disabled={busy} onClick={() => setAppealFor(null)}>取消</button>
      </div>
    </div>}
  </section>
}

/** Narrow helper for tests: the section never shows a control whose label names the ledger. */
export const STORE_SECTION_FORBIDDEN_LABEL = '查看执行台账'
