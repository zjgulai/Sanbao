/** Wave U3 (ADR-0715): DS3-A05d (quote_expired) & DS3-A05e (topup_ready_resume) session quote cards. */
import { useState, type ReactNode } from 'react'
import { Button } from '../ui/button.js'
import { Icon } from '../ui/icons.js'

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
  readonly onRequoteSameAccount?: () => void | Promise<void>
  readonly onSwitchAccountAndRequote?: () => void | Promise<void>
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
  const [submittingAction, setSubmittingAction] = useState<'same' | 'switch' | null>(null)
  const [statusNote, setStatusNote] = useState<string | null>(null)
  const locked = busy || submittingAction !== null

  const handleSameAccount = async (): Promise<void> => {
    if (locked) return
    setSubmittingAction('same')
    try {
      await onRequoteSameAccount?.()
      setStatusNote(`已按原账户重新获取 30 分钟有效报价（已保留 ${String(cachedFiles.length)} 张原图，无需重传）。`)
    } finally {
      setSubmittingAction(null)
    }
  }

  const handleSwitchAccount = async (): Promise<void> => {
    if (locked) return
    setSubmittingAction('switch')
    try {
      await onSwitchAccountAndRequote?.()
      setStatusNote('已打开计费账户切换并准备按最新规则重算报价。')
    } finally {
      setSubmittingAction(null)
    }
  }

  return (
    <section
      className="sage-chat-card-l2 sage-quote-card u3-closure-card"
      data-quote-state="quote_expired"
      data-ds3-screen="ds3-a05d"
      data-tone="warning"
      aria-label="报价已过期"
    >
      <div className="u3-tone-strip" data-tone="warning" role="status">
        <strong>原报价已过期（超过 30 分钟未确认，原预留已释放）</strong>
        <span className="ds1-num">{`生成于 ${generatedAtLabel} · 已于 ${expiredAtLabel} 失效`}</span>
      </div>

      <div className="sage-chat-card-head">
        <strong><Icon name="clock" size={14} />{` ${leadExpert} · ${workflowTitle}`}</strong>
        <span className="u3-status-pill" data-tone="warning">报价已过期</span>
      </div>

      <p className="control-note">
        原报价预留额度已自动解除，实际扣费需按最新规则库版本与当前计费主体重新核价。
      </p>

      <div className="u3-kv-list">
        <div className="u3-kv-row">
          <span>当前计费账户</span>
          <strong className="ds1-num">{accountLabel}</strong>
        </div>
        <div className="u3-kv-row">
          <span>原估算消耗</span>
          <span className="ds1-num">{previousEstimateLabel}</span>
        </div>
        <div className="u3-kv-row">
          <span>最新规则依据</span>
          <span>{latestRulesLabel}</span>
        </div>
        <div className="u3-kv-row">
          <span>输入素材状态</span>
          <span className="ds1-num">{`${String(cachedFiles.length)} 张原图已保留在会话缓存，无需重新上传`}</span>
        </div>
      </div>

      {cachedFiles.length > 0 ? (
        <div className="u3-chip-row" aria-label="已保留会话缓存文件">
          {cachedFiles.map((file) => (
            <span key={file} className="u3-file-chip">{file}</span>
          ))}
        </div>
      ) : null}

      <div className="u3-card-foot">
        <span className="control-note">点击右侧按钮将即时刷新 30 分钟新报价</span>
        <div className="ds1-quote-actions">
          {onDefer !== undefined ? (
            <Button variant="ghost" disabled={locked} onClick={() => { onDefer(); setStatusNote('已暂缓本任务，原图缓存保留。') }}>
              暂缓任务
            </Button>
          ) : null}
          <Button
            variant="secondary"
            busy={submittingAction === 'switch'}
            busyLabel="提交中…"
            disabled={locked}
            onClick={() => { void handleSwitchAccount() }}
          >
            切换计费账户后重算
          </Button>
          <Button
            variant="primary"
            busy={submittingAction === 'same'}
            busyLabel="提交中…"
            disabled={locked}
            onClick={() => { void handleSameAccount() }}
          >
            按原账户重新获取报价
          </Button>
        </div>
      </div>

      {statusNote !== null ? <p className="control-note" role="status">{statusNote}</p> : null}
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
  readonly onRefreshBalance?: () => void | Promise<void>
  readonly onSwitchAccount?: () => void
  readonly onReject?: () => void
  readonly onConfirmAndStart?: () => void | Promise<void>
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
  const [refreshing, setRefreshing] = useState(false)
  const [starting, setStarting] = useState(false)
  const [statusNote, setStatusNote] = useState<string | null>(null)
  const locked = busy || refreshing || starting

  const handleRefresh = async (): Promise<void> => {
    if (locked) return
    setRefreshing(true)
    try {
      await onRefreshBalance?.()
      setStatusNote(`已刷新余额：当前可用 ${availableCredits.toLocaleString('en-US')} credits。`)
    } finally {
      setRefreshing(false)
    }
  }

  const handleStart = async (): Promise<void> => {
    if (locked) return
    setStarting(true)
    try {
      await onConfirmAndStart?.()
      setStatusNote(`已确认预留 ${String(requiredCredits)} credits，正在从保留的 ${String(cachedFiles.length)} 张原图启动运行。`)
    } finally {
      setStarting(false)
    }
  }

  return (
    <section
      className="sage-chat-card-l2 sage-quote-card u3-closure-card"
      data-quote-state="topup_ready_resume"
      data-ds3-screen="ds3-a05e"
      data-tone="success"
      aria-label="加购到账可继续运行"
    >
      <div className="u3-tone-strip" data-tone="success" role="status">
        <span className="ds1-num">
          {`余额已更新：加购到账 +${topupDeltaCredits.toLocaleString('en-US')} credits，当前可用 ${availableCredits.toLocaleString('en-US')} credits（已满足本次 ${String(requiredCredits)} credits 预留）`}
        </span>
        <Button
          variant="ghost"
          busy={refreshing}
          busyLabel="提交中…"
          disabled={locked}
          onClick={() => { void handleRefresh() }}
        >
          刷新余额
        </Button>
      </div>

      <div className="sage-chat-card-head">
        <strong><Icon name="clock" size={14} />{` ${leadExpert} · ${workflowTitle}`}</strong>
        <span className="u3-status-pill ds1-num" data-tone="success">{`报价剩余有效 ${String(remainingMinutes)} 分钟`}</span>
      </div>

      <p className="control-note">
        检测到你的 credits 已补足，待审图片也已保留在会话中。确认后将立即继续执行。
      </p>

      <div className="u3-kv-list">
        <div className="u3-kv-row">
          <span>当前计费账户</span>
          <span className="sg-row-actions">
            <strong className="ds1-num">{accountLabel}</strong>
            {onSwitchAccount !== undefined ? (
              <button
                type="button"
                className="text-button"
                disabled={locked}
                onClick={() => { onSwitchAccount(); setStatusNote('已切换至企业池账户选项。') }}
              >
                切换企业池
              </button>
            ) : null}
          </span>
        </div>
        <div className="u3-kv-row">
          <span>预计消耗</span>
          <span className="ds1-num">{estimateDetailLabel}</span>
        </div>
        <div className="u3-kv-row">
          <span>已保留素材</span>
          <span className="ds1-num">
            {cachedFiles.length > 0
              ? `${cachedFiles[0]} 等 ${String(cachedFiles.length)} 张原图（免重传）`
              : '已保留原图素材（免重传）'}
          </span>
        </div>
        <div className="u3-kv-row">
          <span>交付与保障</span>
          <span>{protectionNote}</span>
        </div>
      </div>

      <div className="u3-card-foot">
        <span className="control-note">点击右侧按钮立即从报价确认阶段恢复运行</span>
        <div className="ds1-quote-actions">
          {onReject !== undefined ? (
            <Button variant="ghost" disabled={locked} onClick={() => { onReject(); setStatusNote('已暂不启动本次审核。') }}>
              不用了
            </Button>
          ) : null}
          <Button
            variant="primary"
            busy={starting}
            busyLabel="提交中…"
            disabled={locked}
            onClick={() => { void handleStart() }}
          >
            确认并开始运行
          </Button>
        </div>
      </div>

      {statusNote !== null ? <p className="control-note" role="status">{statusNote}</p> : null}
    </section>
  )
}
