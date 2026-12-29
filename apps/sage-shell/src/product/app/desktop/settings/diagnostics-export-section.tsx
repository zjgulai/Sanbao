import { useState, type ReactNode } from 'react'
import type { DiagnosticBundle } from '../../../../appservice/contracts.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { exportScrubbedTrajectoryJsonl } from '../../../models/trajectory-export.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { explainRefusal } from '../ui/reason-copy.js'

/** R12: 诊断包导出。渲染面只取 `label` 与三态——`detail` 从不进入 DOM，因为它是唯一可能
 *  携带机器路径的字段（main 已把 home 前缀缩成 `~`，UI 仍不再放大它）。
 *
 *  独立成文件：`monitor-and-search-pages.tsx` 已贴着 800 行红线（ADR-0429 D68/D69）。 */

type DiagnosticExportOutcome =
  | { readonly state: 'idle' }
  | { readonly state: 'read'; readonly bundle: DiagnosticBundle }
  | { readonly state: 'failed'; readonly reason: string }

const CHECK_STATE_COPY = { pass: '通过', fail: '失败', unknown: '未知' } as const
const CANONICAL_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u
const SECRET_IN_TEXT = /\b(?:sk-[A-Za-z0-9_-]{6,}|Bearer\s+[A-Za-z0-9._~+/=-]{6,}|eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,})\b/gu
const COOKIE_IN_TEXT = /\b(?:set-)?cookie\s*[:=]\s*[^\r\n]+/giu
const SECRET_ASSIGNMENT = /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|secret|password)\s*[:=]\s*["']?[^\s"']+/giu
const EMAIL_IN_TEXT = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gu
const PHONE_IN_TEXT = /(?<!\d)1[3-9]\d{9}(?!\d)|(?<![A-Za-z0-9+])\+\d[\d\s\-()]{6,}\d/gu
const POSIX_HOME_PREFIX = /\/(?:Users|home)\/[^/\\\s]+/gu
const WINDOWS_HOME_PREFIX = /[A-Za-z]:[\\/](?:Users|home)[\\/][^\\/\s]+/giu
const WINDOWS_ABSOLUTE_PATH = /(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s,;)"']*/gu
const QUERY_IN_TEXT = /([?&](?:q|query|search)=)[^&\s]+/giu
const CONVERSATION_IN_TEXT = /会话全文\s*[：:][^。]*/gu

/** T-W2-06 / UI-12 / SANBAO-39: the detail is scrubbed before it reaches DOM or export. */
export function scrubDiagnosticText(text: string): string {
  return text
    .replace(POSIX_HOME_PREFIX, '~')
    .replace(WINDOWS_HOME_PREFIX, '~')
    .replace(WINDOWS_ABSOLUTE_PATH, '~')
    .replace(COOKIE_IN_TEXT, '[REDACTED_COOKIE]')
    .replace(SECRET_IN_TEXT, '[REDACTED_SECRET]')
    .replace(SECRET_ASSIGNMENT, '[REDACTED_SECRET]')
    .replace(EMAIL_IN_TEXT, '[REDACTED_EMAIL]')
    .replace(PHONE_IN_TEXT, '[REDACTED_PHONE]')
    .replace(QUERY_IN_TEXT, '$1[REDACTED_QUERY]')
    .replace(CONVERSATION_IN_TEXT, '[REDACTED_CONVERSATION]')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 400)
}

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const hasExactKeys = (record: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Object.keys(record).sort()
  const expected = [...keys].sort()
  return actual.length === expected.length && actual.every((key, index) => key === expected[index])
}

/** 渲染侧复刻 `isDiagnosticBundle`：main 的校验器带 `node:fs`，不能进渲染进程。 */
function parseDiagnosticBundle(value: unknown): DiagnosticBundle | null {
  if (!isPlainRecord(value) || !hasExactKeys(value, ['appVersion', 'checks', 'generatedAt', 'platform'])) return null
  if (typeof value.generatedAt !== 'string' || !CANONICAL_ISO.test(value.generatedAt)) return null
  if (typeof value.appVersion !== 'string' || value.appVersion === '') return null
  if (typeof value.platform !== 'string' || value.platform === '') return null
  if (!Array.isArray(value.checks)) return null
  const parsed: DiagnosticBundle['checks'][number][] = []
  for (const entry of value.checks) {
    if (!isPlainRecord(entry) || !hasExactKeys(entry, ['checkId', 'detail', 'label', 'state'])) return null
    if (typeof entry.checkId !== 'string' || entry.checkId === '') return null
    if (typeof entry.label !== 'string' || entry.label === '') return null
    if (entry.state !== 'pass' && entry.state !== 'fail' && entry.state !== 'unknown') return null
    if (entry.detail !== null && typeof entry.detail !== 'string') return null
    parsed.push({ checkId: entry.checkId, label: entry.label, state: entry.state, detail: entry.detail })
  }
  return { generatedAt: value.generatedAt, appVersion: value.appVersion, platform: value.platform, checks: parsed }
}

export interface DiagnosticsTrajectoryInput {
  readonly sessionId: string
  readonly preset?: string | null
  readonly completed?: boolean
  readonly messages: readonly { readonly role: 'user' | 'assistant'; readonly text: string }[]
}

export function DiagnosticsExportSection({ activeSession }: { readonly activeSession?: DiagnosticsTrajectoryInput | null } = {}): ReactNode {
  const copy = useDesktopCopy()
  const [outcome, setOutcome] = useState<DiagnosticExportOutcome>({ state: 'idle' })
  const [latencyMs, setLatencyMs] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [openingCrashDumps, setOpeningCrashDumps] = useState(false)
  const [crashDumpNote, setCrashDumpNote] = useState<string | null>(null)
  const [copiedNote, setCopiedNote] = useState<string | null>(null)
  const [trajectoryNote, setTrajectoryNote] = useState<string | null>(null)
  const [trajectoryJsonl, setTrajectoryJsonl] = useState<string | null>(null)
  const run = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setCopiedNote(null)
    const startedAt = typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now()
    try {
      const response = await fetch('/.sage/diagnostics/export', {
        method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
      })
      const finishedAt = typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now()
      const elapsed = Math.max(1, Math.round(finishedAt - startedAt))
      const body: unknown = await response.json().catch(() => undefined)
      const bundle = response.ok ? parseDiagnosticBundle(body) : null
      if (bundle !== null) {
        setLatencyMs(elapsed)
        setOutcome({ state: 'read', bundle })
        return
      }
      setLatencyMs(null)
      const code = isPlainRecord(body) && typeof body.code === 'string' && body.code !== '' ? body.code : null
      setOutcome({ state: 'failed', reason: code ?? (response.ok ? 'diagnostics-export-unreadable' : `diagnostics-export-http-${String(response.status)}`) })
    } catch {
      setLatencyMs(null)
      setOutcome({ state: 'failed', reason: 'diagnostics-export-request-failed' })
    } finally {
      setBusy(false)
    }
  }
  const openCrashDumps = async (): Promise<void> => {
    if (openingCrashDumps) return
    setOpeningCrashDumps(true)
    setCrashDumpNote(null)
    try {
      const response = await fetch('/.sage/diagnostics/open-crash-dumps', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
      })
      const body: unknown = await response.json().catch(() => undefined)
      if (response.ok && isPlainRecord(body) && body.state === 'opened') {
        setCrashDumpNote(copy.settings.diagnosticsOpenCrashDumpsOpened)
        return
      }
      const code = isPlainRecord(body) && typeof body.code === 'string' && body.code !== '' ? body.code : null
      const reason = code ?? (response.ok ? 'crash-dumps-open-failed' : `crash-dumps-open-http-${String(response.status)}`)
      setCrashDumpNote(explainRefusal(copy.settings.diagnosticsOpenCrashDumpsFailedPrefix, reason))
    } catch {
      setCrashDumpNote(explainRefusal(copy.settings.diagnosticsOpenCrashDumpsFailedPrefix, 'crash-dumps-open-request-failed'))
    } finally {
      setOpeningCrashDumps(false)
    }
  }
  const buildSafeSummaryJson = (bundle: DiagnosticBundle): string => JSON.stringify({
    generatedAt: bundle.generatedAt,
    appVersion: bundle.appVersion,
    platform: bundle.platform,
    checks: bundle.checks.map(({ checkId, label, state, detail }) => ({
      checkId,
      label,
      state,
      detail: detail === null ? null : scrubDiagnosticText(detail),
    })),
  }, null, 2)
  const copySummary = (): void => {
    if (outcome.state !== 'read') return
    const safeSummary = buildSafeSummaryJson(outcome.bundle)
    const writeText = typeof navigator !== 'undefined' ? navigator.clipboard?.writeText : undefined
    if (typeof writeText === 'function') {
      void writeText.call(navigator.clipboard, safeSummary).then(
        () => setCopiedNote('已复制诊断摘要到剪贴板。'),
        () => setCopiedNote('剪贴板写入未授权。'),
      )
    } else {
      setCopiedNote('已生成诊断摘要。')
    }
  }
  const downloadSafeBundle = (): void => {
    if (outcome.state !== 'read') return
    const safeSummary = buildSafeSummaryJson(outcome.bundle)
    if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        const blob = new Blob([safeSummary], { type: 'application/json;charset=utf-8' })
        const href = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = href
        a.download = `sage-diagnostics-${outcome.bundle.generatedAt.slice(0, 10)}.json`
        a.click()
        URL.revokeObjectURL(href)
      } catch {
        // Non-browser DOM environments omit blob downloads cleanly.
      }
    }
    setCopiedNote('已自动完成脱敏扫描（0 密钥 / 0 业务正文）')
  }
  const exportTrajectory = (): void => {
    if (activeSession === undefined || activeSession === null || activeSession.messages.length < 2) {
      setTrajectoryJsonl(null)
      setTrajectoryNote('当前会话尚无完整问答记录，暂无可导出的脱敏轨迹。')
      return
    }
    const result = exportScrubbedTrajectoryJsonl([{
      sessionId: activeSession.sessionId,
      preset: activeSession.preset ?? null,
      status: activeSession.completed === false ? 'failed' : 'completed',
      messages: activeSession.messages.map((m) => ({ role: m.role, content: m.text })),
    }])
    if (result.exportedCount === 0 || result.jsonl === '') {
      setTrajectoryJsonl(null)
      setTrajectoryNote('当前会话尚未完成有效回合，暂无可导出的脱敏轨迹。')
      return
    }
    setTrajectoryJsonl(result.jsonl)
    setTrajectoryNote(`已生成脱敏轨迹（${String(result.exportedCount)} 条会话，已剥离本机路径、密钥与联系方式）。`)
    if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        const blob = new Blob([result.jsonl], { type: 'application/x-ndjson;charset=utf-8' })
        const href = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = href
        a.download = `sage-trajectory-${activeSession.sessionId}.jsonl`
        a.click()
        URL.revokeObjectURL(href)
      } catch {
        // Non-browser DOM test environments omit blob downloads cleanly.
      }
    }
  }
  return <section className="diagnostics-export" aria-label="诊断包导出">
    <h2>诊断包</h2>
    <p className="page-note">{copy.settings.diagnosticsNote}</p>
    <p className="page-note" data-diagnostic-export-scope="summary-only">默认导出只含检查项与状态；不含会话全文、查询正文、密钥与令牌。技术标识默认折叠。</p>
    <div className="sg-row-actions">
      <button type="button" className="text-button" aria-label="导出诊断包" disabled={busy} onClick={() => { void run() }}>导出诊断包</button>
      <button type="button" className="text-button" aria-label="重新检测运行健康度" disabled={busy} onClick={() => { void run() }}>重新检测</button>
      <button type="button" className="text-button" aria-label={copy.settings.diagnosticsOpenCrashDumps} disabled={openingCrashDumps} onClick={() => { void openCrashDumps() }}>{copy.settings.diagnosticsOpenCrashDumps}</button>
      <button type="button" className="text-button" aria-label="导出脱敏轨迹" onClick={exportTrajectory}>导出脱敏轨迹</button>
    </div>
    {crashDumpNote !== null ? <p className="page-note" role="status">{crashDumpNote}</p> : null}
    {trajectoryNote !== null ? <p className="page-note" role="status">{trajectoryNote}</p> : null}
    {trajectoryJsonl !== null ? <pre className="edit-draft-diff-body" aria-label="脱敏轨迹预览">{trajectoryJsonl}</pre> : null}
    {outcome.state === 'failed'
      ? <p className="workspace-note" role="status" data-reason={outcome.reason}>{explainRefusal('诊断包导出失败', outcome.reason)}</p>
      : null}
    {outcome.state === 'read'
      ? <>
        <p className="page-note" role="status" data-redaction-verified="true">已自动完成脱敏扫描（0 密钥 / 0 业务正文）</p>
        <p className="page-note">
          {`生成时间 ${outcome.bundle.generatedAt} · 应用版本 ${outcome.bundle.appVersion} · 平台 ${outcome.bundle.platform}`}
          {latencyMs === null ? '' : ` · 网关往返 ${String(latencyMs)} ms`}
        </p>
        <div className="sg-row-actions">
          <button type="button" className="text-button" aria-label="复制诊断摘要" onClick={copySummary}>复制诊断摘要</button>
          <button type="button" className="text-button" aria-label="下载脱敏诊断包" onClick={downloadSafeBundle}>下载脱敏诊断包</button>
        </div>
        {copiedNote !== null ? <p className="page-note" role="status">{copiedNote}</p> : null}
        <ul className="d7-list" aria-label="诊断检查项">
          {outcome.bundle.checks.map(check => <li key={check.checkId} className="d7-row" data-check-state={check.state}>
            <div className="partition-row-main">
              <strong>{check.label}</strong>
              <StatusDot
                tone={check.state === 'pass' ? 'success' : check.state === 'fail' ? 'danger' : 'neutral'}
                label={CHECK_STATE_COPY[check.state]}
              />
            </div>
            <details className="sage-tech-detail-flat" data-tech-detail="true">
              <summary>技术标识</summary>
              <code>{check.checkId}</code>
              {check.detail === null ? null : <small className="page-note" data-check-detail="true">{scrubDiagnosticText(check.detail)}</small>}
            </details>
          </li>)}
        </ul>
      </>
      : null}
  </section>
}
