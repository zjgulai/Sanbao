/**
 * BC-11 / B03b+ (ADR-0528, ADR-0633): Controlled Companion Browser Panel backed by Electron `WebContentsView`.
 *
 * Security invariants:
 * - Main window retains strict `frame-src 'none'` CSP; external pages never mount inside `<iframe />`.
 * - Isolated session partition (`persist:sage-companion`) runs with `sandbox: true`, `contextIsolation: true`,
 *   `nodeIntegration: false`, blocking popups and restricting redirects/navigations via `validateCompanionBrowserUrl`.
 * - Extracted webpage content arrives wrapped inside `<untrusted_reference source="companion-browser">` so untrusted
 *   page content cannot inject privileged instructions into the session composer.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'

import type { CompanionBrowserBounds } from '../../../../appservice/contracts.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { Icon } from '../ui/icons.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { openDesktopExternalLink, runCompanionBrowserAction } from './governance.js'

export type CompanionUrlVerdict =
  | { readonly ok: true; readonly normalizedUrl: string }
  | { readonly ok: false; readonly reason: string }

const BLOCKED_HOSTS = new Set(['169.254.169.254', 'metadata.google.internal', '0.0.0.0', '[::]', '[::1]'])

export function validateCompanionBrowserUrl(raw: string): CompanionUrlVerdict {
  const trimmed = raw.trim()
  if (trimmed === '') return { ok: false, reason: '请输入要打开的网页地址。' }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, reason: '网址格式非法，请以 https:// 开头。' }
  }
  const proto = parsed.protocol.toLowerCase()
  const host = parsed.hostname.toLowerCase()
  if (BLOCKED_HOSTS.has(host)) {
    return { ok: false, reason: '目标地址属于受禁用的元信息或保留网段，已拦截。' }
  }
  if (proto === 'https:') {
    return { ok: true, normalizedUrl: parsed.href }
  }
  if (proto === 'http:' && (host === 'localhost' || host === '127.0.0.1')) {
    return { ok: true, normalizedUrl: parsed.href }
  }
  return { ok: false, reason: `协议 ${proto} 不被允许；伴随浏览器仅支持 https:// 或本机 localhost。` }
}

export function fenceCompanionExcerpt(url: string, text: string): string {
  const cleanText = text.replace(/<\/?untrusted_reference[^>]*>/giu, '[tag-stripped]').trim().slice(0, 2000)
  return `<untrusted_reference source="companion-browser" url="${url.replace(/"/gu, '')}">\n${cleanText}\n</untrusted_reference>`
}

function measureSlotBounds(el: HTMLDivElement | null): CompanionBrowserBounds | undefined {
  if (el === null) return undefined
  const rect = el.getBoundingClientRect()
  if (!Number.isFinite(rect.x) || !Number.isFinite(rect.y) || rect.width <= 0 || rect.height <= 0) {
    return undefined
  }
  return {
    x: Math.max(0, Math.round(rect.x)),
    y: Math.max(0, Math.round(rect.y)),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  }
}

const SYNTHETIC_COMPANION_SAMPLE_URL = 'https://www.amazon.de/dp/SYN0000101'

export function SessionCompanionBrowserPanel({
  onInsertExcerpt,
  initialUrl,
  inStage = false,
}: {
  readonly onInsertExcerpt?: ((fencedText: string) => void) | undefined
  readonly initialUrl?: string | undefined
  readonly inStage?: boolean | undefined
}): ReactNode {
  const [address, setAddress] = useState(initialUrl ?? 'https://sellercentral.amazon.com/')
  useEffect(() => {
    if (initialUrl !== undefined && initialUrl.trim() !== '') {
      setAddress(initialUrl)
    }
  }, [initialUrl])
  const [activeUrl, setActiveUrl] = useState<string | null>(null)
  const [pageTitle, setPageTitle] = useState('')
  const [mode, setMode] = useState<'observe' | 'takeover'>('observe')
  const [busy, setBusy] = useState(false)
  const [urlError, setUrlError] = useState('')
  const [excerptDraft, setExcerptDraft] = useState('')
  const [excerptNote, setExcerptNote] = useState('')
  const [captureReceipt, setCaptureReceipt] = useState<{
    readonly width: number
    readonly height: number
    readonly byteLength: number
    readonly capturedAt: string
    readonly excerpt: string
  } | null>(null)
  const slotRef = useRef<HTMLDivElement | null>(null)
  const activeRef = useRef(false)
  activeRef.current = activeUrl !== null

  const navigate = async (targetRaw = address) => {
    const check = validateCompanionBrowserUrl(targetRaw)
    if (!check.ok) {
      setUrlError(check.reason)
      return
    }
    setUrlError('')
    setBusy(true)
    try {
      const bounds = measureSlotBounds(slotRef.current)
      const outcome = await runCompanionBrowserAction({
        action: 'companion-navigate',
        url: check.normalizedUrl,
        ...(bounds === undefined ? {} : { bounds }),
      })
      if (outcome.state === 'ready') {
        setActiveUrl(outcome.url)
        setPageTitle(outcome.title)
        return
      }
      if (outcome.state === 'refused') {
        setUrlError(explainRefusal('受控浏览视图未能加载', outcome.code))
      }
    } finally {
      setBusy(false)
    }
  }

  const closeView = async () => {
    setBusy(true)
    try {
      await runCompanionBrowserAction({ action: 'companion-close' })
      setActiveUrl(null)
      setPageTitle('')
      setCaptureReceipt(null)
      setUrlError('')
    } finally {
      setBusy(false)
    }
  }

  const captureCurrentPage = async () => {
    setBusy(true)
    setUrlError('')
    try {
      const outcome = await runCompanionBrowserAction({ action: 'companion-capture' })
      if (outcome.state === 'captured') {
        setCaptureReceipt({
          width: outcome.width,
          height: outcome.height,
          byteLength: outcome.byteLength,
          capturedAt: outcome.capturedAt,
          excerpt: outcome.excerpt,
        })
        setExcerptNote(`已截取当前画面（${String(outcome.width)}×${String(outcome.height)}），同步写入系统剪贴板。`)
        return
      }
      if (outcome.state === 'refused') {
        setUrlError(explainRefusal('截取当前画面失败', outcome.code))
      }
    } finally {
      setBusy(false)
    }
  }

  const extractCurrentPage = async () => {
    setBusy(true)
    setUrlError('')
    try {
      const outcome = await runCompanionBrowserAction({ action: 'companion-extract' })
      if (outcome.state === 'extracted') {
        setExcerptDraft(outcome.markdown)
        if (onInsertExcerpt !== undefined && outcome.excerpt.trim() !== '') {
          onInsertExcerpt(outcome.excerpt)
          setExcerptNote(`已从「${outcome.title || outcome.url}」提取正文并按防注入围栏填入输入框。`)
        } else {
          setExcerptNote(`已提取「${outcome.title || outcome.url}」正文至下方编辑框。`)
        }
        return
      }
      if (outcome.state === 'refused') {
        setUrlError(explainRefusal('正文提取失败', outcome.code))
      }
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (activeUrl === null || slotRef.current === null || typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(() => {
      const bounds = measureSlotBounds(slotRef.current)
      if (bounds !== undefined) {
        void runCompanionBrowserAction({ action: 'companion-bounds', bounds })
      }
    })
    observer.observe(slotRef.current)
    return () => observer.disconnect()
  }, [activeUrl])

  useEffect(() => () => {
    if (activeRef.current) {
      void runCompanionBrowserAction({ action: 'companion-close' })
    }
  }, [])

  return (
    <div className="companion-browser-panel" aria-label="受控沙盒伴随浏览器" data-companion-mode={mode}>
      <div className="companion-browser-stage-bar">
        <StatusDot tone={mode === 'takeover' ? 'warning' : 'success'} label={mode === 'takeover' ? '人工接管中' : '沙盒运行中'} />
        <span className="companion-browser-url" title={activeUrl ?? address}>{activeUrl ?? address}</span>
        {!inStage
          ? <button
            type="button"
            className="artifact-trigger-cta"
            onClick={(event) => {
              if (typeof window === 'undefined') return
              window.dispatchEvent(new CustomEvent('sage:open-artifact-stage', {
                detail: {
                  kind: 'companion-browser',
                  title: '受控伴随浏览器',
                  subtitle: '独立隔离沙盒 · 零 iframe',
                  summary: activeUrl ?? address,
                  triggerEl: event.currentTarget,
                },
              }))
            }}
          >
            <span>在右侧舞台打开</span>
            <Icon name="right" size={12} />
          </button>
          : null}
        <button
          type="button"
          className="companion-browser-takeover-cta"
          aria-pressed={mode === 'takeover'}
          onClick={() => setMode((prev) => (prev === 'takeover' ? 'observe' : 'takeover'))}
        >
          {mode === 'takeover' ? '退出人工接管' : '人工接管控制'}
        </button>
      </div>
      <div className="companion-mode-bar">
        <span className="sage-tone-badge" data-tone={mode === 'takeover' ? 'warning' : 'brand'}>
          {mode === 'takeover' ? '伴生浏览器：人工接管' : '伴生浏览器：观察模式'}
        </span>
        <div className="sg-segmented" role="group" aria-label="伴生浏览器控制模式">
          <button
            type="button"
            aria-pressed={mode === 'observe'}
            className={mode === 'observe' ? 'sg-segmented-item is-selected' : 'sg-segmented-item'}
            onClick={() => setMode('observe')}
          >
            观察模式
          </button>
          <button
            type="button"
            aria-pressed={mode === 'takeover'}
            className={mode === 'takeover' ? 'sg-segmented-item is-selected' : 'sg-segmented-item'}
            onClick={() => setMode('takeover')}
          >
            人工接管
          </button>
        </div>
        <button
          type="button"
          className="text-button"
          aria-label="截取当前画面"
          disabled={activeUrl === null || busy}
          title={activeUrl === null ? '请先输入网址并前往打开页面后再截图' : busy ? '正在执行浏览器操作，请稍候' : undefined}
          onClick={() => { void captureCurrentPage() }}
        >
          截取当前画面
        </button>
      </div>
      {mode === 'takeover'
        ? <p className="control-note" role="status">
          已切换至人工接管：可在下方浏览视图处理登录、验证码或筛选，完成后切回观察模式。
        </p>
        : null}
      <div className="settings-observed-row">
        <input
          type="url"
          aria-label="伴随浏览器地址"
          placeholder="输入 https:// 店铺后台或竞品页地址"
          value={address}
          onChange={(e) => setAddress(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void navigate() }}
        />
        <button type="button" className="text-button" aria-label="在伴随浏览器打开" disabled={busy}
          title={busy ? '正在加载目标页面，请稍候' : undefined}
          onClick={() => { void navigate() }}>前往</button>
        <button type="button" className="text-button" aria-label="填入示例商品页" disabled={busy}
          title="填入合成示例商品链接（SYN0000101）"
          onClick={() => setAddress(SYNTHETIC_COMPANION_SAMPLE_URL)}>示例 SYN0000101</button>
        <button type="button" className="text-button" aria-label="刷新伴随浏览器" disabled={activeUrl === null || busy}
          title={activeUrl === null ? '当前未打开任何伴随浏览页面' : busy ? '正在执行浏览器操作' : undefined}
          onClick={() => { if (activeUrl !== null) void navigate(activeUrl) }}>刷新</button>
        <button type="button" className="text-button" aria-label="关闭伴随浏览器视图" disabled={activeUrl === null || busy}
          title={activeUrl === null ? '当前未打开任何伴随浏览页面' : busy ? '正在关闭伴随浏览器' : undefined}
          onClick={() => { if (activeUrl !== null) void closeView() }}>停止浏览器</button>
        <button type="button" className="text-button" aria-label="在系统浏览器打开" disabled={busy}
          title={busy ? '正在执行浏览器操作' : undefined}
          onClick={() => { void openDesktopExternalLink(activeUrl ?? address.trim()) }}>系统浏览器</button>
      </div>
      {urlError !== '' ? <p className="page-note" role="alert">{urlError}</p> : null}
      {captureReceipt !== null
        ? <div className="companion-capture-bar" role="status" data-companion-capture="ready">
          <span className="control-note">{`画面快照 ${String(captureReceipt.width)}×${String(captureReceipt.height)}（${String(captureReceipt.byteLength)} 字节）`}</span>
          {onInsertExcerpt !== undefined
            ? <button
              type="button"
              className="text-button"
              aria-label="插入截图引用"
              onClick={() => {
                onInsertExcerpt(captureReceipt.excerpt)
                setExcerptNote('已将画面快照引用按防注入围栏填入输入框。')
              }}
            >
              插入截图引用
            </button>
            : null}
        </div>
        : null}
      <div
        ref={slotRef}
        className="companion-browser-slot"
        data-companion-slot="true"
        data-active={activeUrl !== null ? 'true' : 'false'}
        aria-label="受控网页视图承载区"
      >
        <div className="companion-browser-slot-placeholder">
          {activeUrl !== null
            ? <span>已挂载独立隔离浏览视图（partition: persist:sage-companion）：{pageTitle || activeUrl}</span>
            : <span>点击「前往」在独立 Electron WebContentsView 隔离分区加载网页；主窗口保持零 iframe 暴露。</span>}
        </div>
      </div>
      <div className="companion-excerpt-box" aria-label="受控网页摘录">
        <div className="sg-row-actions">
          <button
            type="button"
            className="text-button"
            aria-label="提取网页正文到输入框"
            disabled={activeUrl === null || busy}
            onClick={() => { void extractCurrentPage() }}
          >
            提取正文并插入引用
          </button>
        </div>
        <textarea
          rows={2}
          aria-label="待摘录的网页文本"
          placeholder="点击上方自动提取正文，或粘贴需要交给专家分析的页面摘录（自动加防注入围栏）…"
          value={excerptDraft}
          onChange={(e) => setExcerptDraft(e.currentTarget.value)}
        />
        <button
          type="button"
          className="text-button"
          aria-label="摘录受控文本到输入框"
          disabled={excerptDraft.trim() === '' || onInsertExcerpt === undefined}
          onClick={() => {
            if (onInsertExcerpt === undefined || excerptDraft.trim() === '') return
            onInsertExcerpt(fenceCompanionExcerpt(activeUrl ?? address.trim(), excerptDraft))
            setExcerptDraft('')
            setExcerptNote('已按防注入围栏格式填入任务输入框。')
          }}>
          摘录到输入框
        </button>
        {excerptNote !== '' ? <small className="page-note" role="status">{excerptNote}</small> : null}
      </div>
    </div>
  )
}
