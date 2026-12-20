import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Page } from '../desktop-home-content.js'
import { Icon } from './icons.js'
import { useDesktopCopy } from './i18n.js'

/** ADR-0493 D13 (A02): the monitor facts the sidebar renders — steps plus optional real usage. */
export interface DesktopMonitorSummary {
  readonly state: 'read' | 'unavailable'
  readonly steps: { readonly state: string; readonly observedRecords: number }
  readonly usage?: {
    readonly uncachedInputTokens: number
    readonly outputTokens: number
    readonly cacheReadTokens: number | null
    readonly cacheWriteTokens: number | null
    readonly at: string
  } | null
  readonly contextUsage?: {
    readonly systemTokens: number
    readonly toolsTokens: number
    readonly messageTokens: number
    readonly at: string
  } | null
}

/** SUI-05 (ADR-0589 D1): compact bottom-sidebar usage entry popover, extracted for sub-720-line budget. */
export function UsageEntry({ page, monitor, onOpenUsage }: { readonly page?: Page; readonly monitor?: DesktopMonitorSummary; readonly onOpenUsage?: () => void } = {}): ReactNode {
  const copy = useDesktopCopy()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const close = () => { setOpen(false); setNote(''); opener.current?.focus() }
  // Navigating away must never leave the popover stuck over the sidebar navigation.
  useEffect(() => { setOpen(false); setNote('') }, [page])
  useEffect(() => {
    if (!open) return
    dialog.current?.focus()
    // Both pointerdown and click: synthetic clicks and pointer-only presses outside the
    // popover must both land on the close path.
    const outside = (event: Event) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) { setOpen(false); setNote('') }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('click', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('click', outside)
    }
  }, [open])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      if (document.querySelector('[aria-modal="true"]') !== null) return
      event.preventDefault()
      const restore = dialog.current?.contains(document.activeElement) === true
      setOpen(false); setNote('')
      if (restore) opener.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])
  const monitorStatus = monitor?.state === 'read' ? `运行监控已读（记录 ${String(monitor.steps.observedRecords)} 条）` : null
  // ADR-0493 D13 / Wave M2 (`app_25b`): real usage and context share without raw `token` jargon.
  const usageLine = monitor?.usage === undefined || monitor.usage === null ? null
    : `本轮用量：输入 ${String(monitor.usage.uncachedInputTokens)} · 输出 ${String(monitor.usage.outputTokens)}${monitor.usage.cacheReadTokens === null ? '' : ` · 缓存读 ${String(monitor.usage.cacheReadTokens)}`}`
  const contextLine = monitor?.contextUsage === undefined || monitor.contextUsage === null ? null
    : `上下文构成：系统 ${String(monitor.contextUsage.systemTokens)} · 工具 ${String(monitor.contextUsage.toolsTokens)} · 消息 ${String(monitor.contextUsage.messageTokens)}`
  const contextTotal = monitor?.contextUsage === undefined || monitor.contextUsage === null
    ? null
    : monitor.contextUsage.systemTokens + monitor.contextUsage.toolsTokens + monitor.contextUsage.messageTokens
  const contextPct = contextTotal !== null && contextTotal > 0
    ? {
        sys: Math.round((monitor!.contextUsage!.systemTokens / contextTotal) * 100),
        tools: Math.round((monitor!.contextUsage!.toolsTokens / contextTotal) * 100),
        msg: Math.round((monitor!.contextUsage!.messageTokens / contextTotal) * 100),
      }
    : null
  const hasFacts = usageLine !== null || contextLine !== null
  return <div className="usage-root" ref={root}>
    <button type="button" ref={opener} className="sidebar-row" aria-label="用量" title="用量" aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? 'sidebar-usage-panel' : undefined}
      onClick={() => { if (open) close(); else setOpen(true) }}><Icon name="chart" />用量</button>
    {open ? <div className="small-menu usage-menu" ref={dialog} tabIndex={-1} role="dialog" aria-modal="false" aria-label="用量"
      id="sidebar-usage-panel" data-usage-monitor={monitor?.state ?? 'unverified'}>
      <div className="usage-menu-head">
        <div className="usage-menu-head-copy">
          <div className="usage-menu-title-row">
            <strong>本期用量</strong>
            <span className="usage-status-pill" data-state={monitor?.state === 'read' ? 'ready' : 'idle'}>
              {monitor?.state === 'read' ? '在线' : '待连接'}
            </span>
          </div>
          {monitorStatus !== null ? <span className="usage-kpi-sub">{monitorStatus}</span> : null}
        </div>
        <button type="button" className="usage-close-btn" aria-label="关闭用量浮层" onClick={close}>
          <Icon name="close" size={14} />
        </button>
      </div>
      {!hasFacts
        ? <p className="usage-row" role="status" data-reason="usage-provider-unavailable">{copy.shell.usagePopoverEmpty}</p>
        : <div className="usage-metric-box">
          <span className="usage-metric-title">当前会话上下文与用量统计</span>
          <div className="usage-metric-grid">
            {monitor?.usage === undefined || monitor.usage === null ? null : <>
              <div className="usage-metric-cell">
                <span className="usage-metric-label">非缓存输入</span>
                <span className="usage-metric-val">{monitor.usage.uncachedInputTokens.toLocaleString('en-US')}</span>
              </div>
              <div className="usage-metric-cell">
                <span className="usage-metric-label">模型输出</span>
                <span className="usage-metric-val">{monitor.usage.outputTokens.toLocaleString('en-US')}</span>
              </div>
              <div className="usage-metric-cell">
                <span className="usage-metric-label">缓存命中读取</span>
                <span className="usage-metric-val">{monitor.usage.cacheReadTokens === null ? '—' : monitor.usage.cacheReadTokens.toLocaleString('en-US')}</span>
              </div>
            </>}
            {contextTotal === null ? null : <div className="usage-metric-cell">
              <span className="usage-metric-label">上下文占用</span>
              <span className="usage-metric-val">
                {contextTotal.toLocaleString('en-US')}
                {contextPct !== null ? <span className="usage-metric-val-pct">{` · 系统 ${String(contextPct.sys)}% / 工具 ${String(contextPct.tools)}%`}</span> : null}
              </span>
            </div>}
          </div>
        </div>}
      {usageLine !== null ? <p className="usage-menu-kv" aria-label="本轮用量">{usageLine}</p> : null}
      {contextLine !== null ? <p className="usage-menu-kv" aria-label="上下文构成">{contextLine}</p> : null}
      <div className="usage-actions">
        <button type="button" className="text-button" aria-label="刷新状态"
          onClick={() => setNote('已触发状态刷新。')}>刷新状态</button>
        <button type="button" className="primary-button" aria-label="用量与账单"
          disabled={onOpenUsage === undefined}
          onClick={() => { if (onOpenUsage === undefined) { setNote(copy.shell.usageDetailUnavailable); return } close(); onOpenUsage() }}>打开用量与账单</button>
      </div>
      {note !== '' ? <p className="usage-row" role="status">{note}</p> : null}
    </div> : null}
  </div>
}
