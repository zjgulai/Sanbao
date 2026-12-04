import { useState, type ReactNode } from 'react'
import type { DiagnosticBundle } from '../../../../appservice/contracts.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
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

export function DiagnosticsExportSection(): ReactNode {
  const [outcome, setOutcome] = useState<DiagnosticExportOutcome>({ state: 'idle' })
  const [busy, setBusy] = useState(false)
  const [openingCrashDumps, setOpeningCrashDumps] = useState(false)
  const [crashDumpNote, setCrashDumpNote] = useState<string | null>(null)
  const [copiedNote, setCopiedNote] = useState<string | null>(null)
  const run = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setCopiedNote(null)
    try {
      const response = await fetch('/.sage/diagnostics/export', {
        method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
      })
      const body: unknown = await response.json().catch(() => undefined)
      const bundle = response.ok ? parseDiagnosticBundle(body) : null
      if (bundle !== null) {
        setOutcome({ state: 'read', bundle })
        return
      }
      const code = isPlainRecord(body) && typeof body.code === 'string' && body.code !== '' ? body.code : null
      setOutcome({ state: 'failed', reason: code ?? (response.ok ? 'diagnostics-export-unreadable' : `diagnostics-export-http-${String(response.status)}`) })
    } catch {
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
        setCrashDumpNote(DESKTOP_COPY.settings.diagnosticsOpenCrashDumpsOpened)
        return
      }
      const code = isPlainRecord(body) && typeof body.code === 'string' && body.code !== '' ? body.code : null
      const reason = code ?? (response.ok ? 'crash-dumps-open-failed' : `crash-dumps-open-http-${String(response.status)}`)
      setCrashDumpNote(explainRefusal(DESKTOP_COPY.settings.diagnosticsOpenCrashDumpsFailedPrefix, reason))
    } catch {
      setCrashDumpNote(explainRefusal(DESKTOP_COPY.settings.diagnosticsOpenCrashDumpsFailedPrefix, 'crash-dumps-open-request-failed'))
    } finally {
      setOpeningCrashDumps(false)
    }
  }
  const copySummary = (): void => {
    if (outcome.state !== 'read') return
    const safeSummary = JSON.stringify({
      generatedAt: outcome.bundle.generatedAt,
      appVersion: outcome.bundle.appVersion,
      platform: outcome.bundle.platform,
      checks: outcome.bundle.checks.map(({ checkId, label, state }) => ({ checkId, label, state })),
    }, null, 2)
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
  return <section className="diagnostics-export" aria-label="诊断包导出">
    <h2>诊断包</h2>
    <p className="page-note">{DESKTOP_COPY.settings.diagnosticsNote}</p>
    <button type="button" className="text-button" aria-label="导出诊断包" disabled={busy} onClick={() => { void run() }}>导出诊断包</button>
    <button type="button" className="text-button" aria-label={DESKTOP_COPY.settings.diagnosticsOpenCrashDumps} disabled={openingCrashDumps} onClick={() => { void openCrashDumps() }}>{DESKTOP_COPY.settings.diagnosticsOpenCrashDumps}</button>
    {crashDumpNote !== null ? <p className="page-note" role="status">{crashDumpNote}</p> : null}
    {outcome.state === 'failed'
      ? <p className="workspace-note" role="status" data-reason={outcome.reason}>{explainRefusal('诊断包导出失败', outcome.reason)}</p>
      : null}
    {outcome.state === 'read'
      ? <>
        <p className="page-note">{`生成时间 ${outcome.bundle.generatedAt} · 应用版本 ${outcome.bundle.appVersion} · 平台 ${outcome.bundle.platform}`}</p>
        <button type="button" className="text-button" aria-label="复制诊断摘要" onClick={copySummary}>复制诊断摘要</button>
        {copiedNote !== null ? <p className="page-note" role="status">{copiedNote}</p> : null}
        <ul className="workspace-list" aria-label="诊断检查项">
          {outcome.bundle.checks.map(check => <li key={check.checkId} className="matter-row partition-row" data-check-state={check.state}>
            <div className="partition-row-main"><strong>{check.label}</strong><small>{CHECK_STATE_COPY[check.state]}</small></div>
          </li>)}
        </ul>
      </>
      : null}
  </section>
}
