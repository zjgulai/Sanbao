/** Wave U3 (ADR-0715): DS3-A05d (quote_expired) & DS3-A05e (topup_ready_resume) session quote cards. */
import { useState, type ReactNode } from 'react'
import { StatusDot } from '../ui/atelier-primitives.js'
import { Button } from '../ui/button.js'
import { Icon } from '../ui/icons.js'

export type QuoteClosureOpResult = void | { readonly ok: boolean; readonly message?: string }
type NoteState = { readonly tone: 'status' | 'error'; readonly text: string } | null
const Kv = ({ rows }: { readonly rows: readonly (readonly [string, ReactNode])[] }) => (
  <div className="u3-kv-list">{rows.map(([k, v]) => <div key={k} className="u3-kv-row"><span>{k}</span>{v}</div>)}</div>
)
const Note = ({ note }: { readonly note: NoteState }) => note && <p className="control-note" role={note.tone === 'error' ? 'alert' : 'status'}>{note.text}</p>
function useQuoteOp<K extends string>() {
  const [pending, setPending] = useState<K | null>(null)
  const [note, setNote] = useState<NoteState>(null)
  const run = async (k: K, fn?: () => QuoteClosureOpResult | Promise<QuoteClosureOpResult>) => {
    if (pending || !fn) return
    setPending(k); setNote(null)
    try {
      const r = await fn()
      if (r && r.ok === false) setNote({ tone: 'error', text: r.message ?? '操作未完成。' })
      else if (r?.message) setNote({ tone: 'status', text: r.message })
    } catch (e) { setNote({ tone: 'error', text: e instanceof Error && e.message ? e.message : '操作未完成。' }) }
    finally { setPending(null) }
  }
  return { pending, note, run }
}

export interface SessionQuoteExpiredProps {
  readonly workflowTitle: string
  readonly leadExpert?: string
  readonly generatedAtLabel: string
  readonly expiredAtLabel: string
  readonly accountLabel: string
  readonly previousEstimateLabel: string
  readonly latestRulesLabel: string
  readonly cachedFiles: readonly string[]
  readonly busy?: boolean
  readonly onRequoteSameAccount?: () => QuoteClosureOpResult | Promise<QuoteClosureOpResult>
  readonly onSwitchAccountAndRequote?: () => QuoteClosureOpResult | Promise<QuoteClosureOpResult>
  readonly onDefer?: () => void
}

export function SessionQuoteExpiredCard({
  workflowTitle,
  leadExpert = '律 · 律衡',
  generatedAtLabel,
  expiredAtLabel,
  accountLabel,
  previousEstimateLabel,
  latestRulesLabel,
  cachedFiles,
  busy = false,
  onRequoteSameAccount,
  onSwitchAccountAndRequote,
  onDefer,
}: SessionQuoteExpiredProps): ReactNode {
  const op = useQuoteOp<'same' | 'switch'>()
  const locked = busy || op.pending !== null

  return (
    <section
      className="sage-chat-card-l2 sage-quote-card u3-closure-card voucher-card-s2"
      data-quote-state="quote_expired"
      data-ds3-screen="ds3-a05d"
      data-tone="warning"
      aria-label="报价已过期"
    >
      <div className="u3-tone-strip" data-tone="warning" role="status">
        <strong><StatusDot tone="warning" /> 原报价已过期（超过 30 分钟未确认，原预留已释放）</strong>
        <span className="ds1-num">{`生成于 ${generatedAtLabel} · 已于 ${expiredAtLabel} 失效`}</span>
      </div>

      <div className="sage-chat-card-head">
        <strong><Icon name="clock" size={14} />{` ${leadExpert} · ${workflowTitle}`}</strong>
        <span className="u3-status-pill" data-tone="warning">报价已过期</span>
      </div>

      <p className="control-note">原预留已释放，需按当前规则重新核价。</p>

      <div className="voucher-finance-well ds1-num">{previousEstimateLabel}</div>

      <Kv rows={[
        ['当前计费账户', <strong className="ds1-num">{accountLabel}</strong>],
        ['原估算消耗', <span className="ds1-num">{previousEstimateLabel}</span>],
        ['最新规则依据', <span>{latestRulesLabel}</span>],
        ['输入素材状态', <span className="ds1-num">{`${cachedFiles.length} 张原图已缓存，免重传`}</span>],
      ]} />

      {cachedFiles.length > 0 && <div className="u3-chip-row" aria-label="已保留会话缓存文件">{cachedFiles.map((f) => <span key={f} className="u3-file-chip">{f}</span>)}</div>}

      <div className="u3-card-foot">
        <div className="ds1-quote-actions">
          {onDefer && <Button variant="ghost" disabled={locked} onClick={onDefer}>暂缓任务</Button>}
          <Button variant="secondary" busy={op.pending === 'switch'} busyLabel="提交中…" disabled={locked || !onSwitchAccountAndRequote} onClick={() => { void op.run('switch', onSwitchAccountAndRequote) }}>切换计费账户后重算</Button>
          <Button variant="primary" busy={op.pending === 'same'} busyLabel="提交中…" disabled={locked || !onRequoteSameAccount} onClick={() => { void op.run('same', onRequoteSameAccount) }}>按原账户重新获取报价</Button>
        </div>
      </div>

      <Note note={op.note} />
    </section>
  )
}

export interface SessionTopupResumeProps {
  readonly workflowTitle: string
  readonly leadExpert?: string
  readonly topupDeltaCredits: number
  readonly availableCredits: number
  readonly requiredCredits: number
  readonly remainingMinutes: number
  readonly accountLabel: string
  readonly estimateDetailLabel: string
  readonly cachedFiles: readonly string[]
  readonly protectionNote: string
  readonly busy?: boolean
  readonly onRefreshBalance?: () => QuoteClosureOpResult | Promise<QuoteClosureOpResult>
  readonly onSwitchAccount?: () => void
  readonly onReject?: () => void
  readonly onConfirmAndStart?: () => QuoteClosureOpResult | Promise<QuoteClosureOpResult>
}

export function SessionTopupResumeCard({
  workflowTitle,
  leadExpert = '律 · 律衡',
  topupDeltaCredits,
  availableCredits,
  requiredCredits,
  remainingMinutes,
  accountLabel,
  estimateDetailLabel,
  cachedFiles,
  protectionNote,
  busy = false,
  onRefreshBalance,
  onSwitchAccount,
  onReject,
  onConfirmAndStart,
}: SessionTopupResumeProps): ReactNode {
  const op = useQuoteOp<'ref' | 'start'>()
  const locked = busy || op.pending !== null

  return (
    <section
      className="sage-chat-card-l2 sage-quote-card u3-closure-card voucher-card-s2"
      data-quote-state="topup_ready_resume"
      data-ds3-screen="ds3-a05e"
      data-tone="success"
      aria-label="加购到账可继续运行"
    >
      <div className="u3-tone-strip" data-tone="success" role="status">
        <span className="ds1-num">
          <StatusDot tone="success" />{' '}
          {`余额已更新：加购到账 +${topupDeltaCredits.toLocaleString('en-US')} credits，当前可用 ${availableCredits.toLocaleString('en-US')} credits（已满足本次 ${String(requiredCredits)} credits 预留）`}
        </span>
        <Button variant="ghost" busy={op.pending === 'ref'} busyLabel="提交中…" disabled={locked || !onRefreshBalance} onClick={() => { void op.run('ref', onRefreshBalance) }}>刷新余额</Button>
      </div>

      <div className="sage-chat-card-head">
        <strong><Icon name="clock" size={14} />{` ${leadExpert} · ${workflowTitle}`}</strong>
        <span className="u3-status-pill ds1-num" data-tone="success">{`报价剩余有效 ${String(remainingMinutes)} 分钟`}</span>
      </div>

      <p className="control-note">额度已到账，原图缓存可直接续跑。</p>

      <div className="voucher-finance-well ds1-num">{`${availableCredits.toLocaleString('en-US')} credits`}</div>

      <Kv rows={[
        ['当前计费账户', <span className="sg-row-actions"><strong className="ds1-num">{accountLabel}</strong>{onSwitchAccount && <button type="button" className="text-button" disabled={locked} onClick={onSwitchAccount}>切换企业池</button>}</span>],
        ['预计消耗', <span className="ds1-num">{estimateDetailLabel}</span>],
        ['已保留素材', <span className="ds1-num">{cachedFiles.length ? `${cachedFiles[0]} 等 ${cachedFiles.length} 张原图（免重传）` : '已保留原图素材（免重传）'}</span>],
        ['交付与保障', <span>{protectionNote}</span>],
      ]} />

      <div className="u3-card-foot">
        <div className="ds1-quote-actions">
          {onReject && <Button variant="ghost" disabled={locked} onClick={onReject}>不用了</Button>}
          <Button variant="primary" busy={op.pending === 'start'} busyLabel="提交中…" disabled={locked || !onConfirmAndStart} onClick={() => { void op.run('start', onConfirmAndStart) }}>确认并开始运行</Button>
        </div>
      </div>

      <Note note={op.note} />
    </section>
  )
}
