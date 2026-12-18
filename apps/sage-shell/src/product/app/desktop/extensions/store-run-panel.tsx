/**
 * T-W4-02 A05 / A05b / A08: user-sentiment-analysis quote and result surface.
 *
 * The panel is presentation only. It renders the three-step product confirmation,
 * the estimate reminder, the three deliverables and the sample-band cards. The
 * internal execution ledger has no button, route or label on this surface.
 */
import { useState, type ReactNode } from 'react'

import {
  DELIVERABLE_LABELS,
  appealOpen,
  chargeText,
  estimateReminder,
  sampleNotice,
  copyUnlocked,
  type StoreDraftView,
  type StoreQuoteView,
  type StoreEstimate,
  type StoreHandoffView,
  type StoreRunView,
} from './store-run-contract.js'

export interface StoreRunPanelProps {
  readonly estimate: StoreEstimate
  readonly quote: StoreQuoteView | null
  readonly run: StoreRunView | null
  readonly busy: boolean
  readonly message: string | null
  readonly initialProductRef?: string
  readonly onEstimate: (productRef: string, days: 30 | 90) => void
  readonly onQuote: (productRef: string, days: 30 | 90) => void
  readonly onStart: (quoteId: string) => void
  readonly onWidenTo90Days: () => void
  readonly onAppeal: (runId: string) => void
  readonly drafts?: readonly StoreDraftView[]
  readonly handoffs?: readonly StoreHandoffView[]
  readonly onHandoff?: (key: string, expertId: string) => void
  readonly onCopyDraft?: (draftId: string) => void
  readonly onExportDraft?: (draftId: string, title: string) => void
  readonly onReplaceSafeDraft?: (draftId: string) => void
  readonly onOpenDeliverables?: () => void
}

const ESTIMATE_STATE_TEXT: Record<StoreEstimate['state'], string> = {
  ok: '预估完成',
  unknown: '暂时无法预估评论量',
  unavailable: '本机尚未接通评论量预估',
}

/** A05/A05b/A05c: product → review window → confirmed quote. The estimate never blocks step 3. */
function QuoteSteps({ estimate, quote, busy, message, initialProductRef = '', onEstimate, onQuote, onStart }: StoreRunPanelProps): ReactNode {
  const [productRef, setProductRef] = useState(initialProductRef)
  const [days, setDays] = useState<30 | 90>(90)
  const reminder = estimateReminder(estimate)
  const canQuote = productRef.trim() !== '' && !busy
  return (
    <section className="sage-store-quote" data-testid="store-sentiment-quote">
      <header className="sage-store-quote__head">
        <h2>用户情绪分析 · 主责：听澜</h2>
        <p>三步确认：Amazon 商品（自动变体清洗）→ 评论时间窗 → 报价确认。只有 Amazon 有效评论计入样本。</p>
      </header>
      <ol className="sage-store-quote__steps">
        <li data-step="product" data-complete={productRef.trim() === '' ? 'false' : 'true'}>
          <label>
            <span>第 1 步 · Amazon 商品链接或编码（含变体自动清洗）</span>
            <input
              value={productRef}
              onChange={(event) => { setProductRef(event.target.value) }}
              placeholder="https://www.amazon.de/dp/SYN0000204 或 10 位编码"
              aria-label="Amazon 商品链接或编码"
            />
          </label>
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
          <button
            type="button"
            disabled={!canQuote}
            onClick={() => { onEstimate(productRef.trim(), days) }}
          >
            预估评论量
          </button>
          <p className="sage-store-quote__estimate" data-state={estimate.state}>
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
        </li>
        <li data-step="confirm" data-complete={quote === null ? 'false' : 'true'}>
          <span>第 3 步 · 报价确认</span>
          <button type="button" disabled={!canQuote} onClick={() => { onQuote(productRef.trim(), days) }}>
            生成报价
          </button>
          {quote === null ? null : (
            <div className="sage-store-quote__confirm" data-testid="store-sentiment-quote-summary">
              <p>{quote.summary}</p>
              <p>
                {quote.beta ? '内测白名单：本次不扣费' : `最多 ${String(quote.maxCredits)} credits`}
                {' · '}
                {quote.unitPrice} credits / 份
              </p>
              {quote.blocked && !quote.beta ? (
                <button
                  type="button"
                  className="plugin-uninstall-locked"
                  disabled
                  title="当前非内测白名单账号，正式计费通道准备中"
                >
                  准备中
                </button>
              ) : (
                <button type="button" className="primary-button" disabled={busy} onClick={() => { onStart(quote.quoteId) }}>
                  确认并开始
                </button>
              )}
            </div>
          )}
        </li>
      </ol>
      {message === null ? null : <p className="sage-store-quote__message" role="status">{message}</p>}
    </section>
  )
}

/** A08: three deliverables, sample-band card and the 3-day appeal entry. No ledger entry. */
function RunResult({ run, busy, onWidenTo90Days, onAppeal, drafts = [], handoffs = [], onHandoff, onCopyDraft, onExportDraft, onReplaceSafeDraft, onOpenDeliverables }: StoreRunPanelProps & { readonly run: StoreRunView }): ReactNode {
  const notice = sampleNotice(run)
  const open = appealOpen(run, new Date())
  const insufficient = run.state === 'failed' && run.failureCode === 'SAMPLE_INSUFFICIENT'
  return (
    <section className="sage-store-result" data-testid="store-sentiment-result" data-state={run.state}>
      <header className="sage-store-result__head">
        <h2>用户情绪分析结果</h2>
        <p>
          运行 {run.runId} · {run.state === 'delivered' ? '已交付' : run.state === 'failed' ? '未交付' : run.state === 'cancelled' ? '已取消' : '进行中'}
          {' · '}
          {chargeText(run)}
        </p>
      </header>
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
      {run.state === 'delivered' ? (
        <ul className="sage-store-result__deliverables" aria-label="交付文件">
          {run.deliverables.map((item) => (
            <li key={item.kind} data-kind={item.kind}>
              <span>{DELIVERABLE_LABELS[item.kind]}</span>
              <span className="sage-store-result__filename">{item.filename}</span>
              {item.url === null
                ? <span>下载链接待核对</span>
                : <a href={item.url} download={item.filename}>打开</a>}
            </li>
          ))}
        </ul>
      ) : null}
      {run.state === 'delivered' && onOpenDeliverables !== undefined ? (
        <div className="page-tools">
          <button type="button" className="text-button" aria-label="在成果中打开" onClick={onOpenDeliverables}>
            在「成果」中打开
          </button>
        </div>
      ) : null}
      {run.state === 'delivered' && open ? (
        <div className="sage-store-result__appeal">
          <p>交付后 3 天内在结果页申诉，2 个工作日内答复。</p>
          <button type="button" disabled={busy} onClick={() => { onAppeal(run.runId) }}>
            去申诉
          </button>
        </div>
      ) : null}
      {handoffs.length === 0 ? null : (
        <div className="sage-store-result__handoffs">
          <p>5 条后续动作 · 交给对应专家开新会话（本期只出草稿，不发店铺）</p>
          <ul>
            {handoffs.map((handoff) => {
              const draft = drafts.find((item) => item.insightKey === handoff.key)
              return (
                <li key={handoff.key} className="sage-store-handoff" data-key={handoff.key}>
                  <span>{handoff.label}</span>
                  <button type="button" disabled={busy} onClick={() => { onHandoff?.(handoff.key, handoff.expertId) }}>
                    交给 {handoff.expertName}
                  </button>
                  {draft === undefined ? <span className="sage-store-handoff__state">{handoff.gated ? '尚未生成草稿' : '专家接力 · 免复核'}</span> : (
                    <>
                      <span className="sage-store-handoff__state" data-state={draft.state}>
                        {draft.title} · {draft.state === 'reviewed_ready' ? '已通过律衡复核' : draft.state === 'lvh_reviewing' ? '律衡复核中' : '待律衡复核'}
                      </span>
                      <button type="button"
                        className={copyUnlocked(draft) ? 'text-button' : 'plugin-uninstall-locked'}
                        disabled={busy || !copyUnlocked(draft)}
                        title={copyUnlocked(draft) ? undefined : '需合规专家「律衡」复核通过或替换为安全表达后方可复制'}
                        onClick={() => { onCopyDraft?.(draft.draftId) }}>
                        复制
                      </button>
                      <button
                        type="button"
                        className={copyUnlocked(draft) ? 'text-button' : 'plugin-uninstall-locked'}
                        disabled={busy || !copyUnlocked(draft)}
                        title={copyUnlocked(draft) ? undefined : '需合规专家「律衡」复核通过或替换为安全表达后方可导出'}
                        aria-label={`导出文件 ${draft.title}`}
                        onClick={() => { onExportDraft?.(draft.draftId, draft.title) }}
                      >
                        导出文件
                      </button>
                      {!copyUnlocked(draft) && onReplaceSafeDraft !== undefined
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
