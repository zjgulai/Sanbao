/**
 * SAGE-W4-04: connected Downloads report sniffer pill.
 *
 * Polls the read-only scan route while the composer is in a draft/active-matter state, then
 * posts the opaque token to the write route. Every filesystem, identity, scope and privacy
 * decision stays in main; this component only presents the candidate and asks.
 */
import { useEffect, useState, type ReactElement } from 'react'
import { DownloadsReportSnifferPill } from './downloads-report-pill.js'

interface IntakeCandidate {
  readonly token: string
  readonly fileName: string
  readonly kind: string
  readonly sizeBytes: number
  readonly ageMs: number
}

export interface DownloadsIntakePillProps {
  readonly matterRef: string | undefined
  readonly hasSession: boolean
  readonly onRefreshState?: (() => void) | undefined
}

export function DownloadsIntakePill(props: DownloadsIntakePillProps): ReactElement | null {
  const { matterRef, hasSession, onRefreshState } = props
  const [candidates, setCandidates] = useState<readonly IntakeCandidate[]>([])
  const [importingName, setImportingName] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set())
  const [lastImportMessage, setLastImportMessage] = useState<string | null>(null)
  useEffect(() => {
    if (matterRef === undefined || hasSession) { setCandidates([]); return }
    let cancelled = false
    const poll = async () => {
      try {
        const res = await fetch('/.sage/matter/intake/scan')
        if (!res.ok) return
        const body: unknown = await res.json()
        if (cancelled || typeof body !== 'object' || body === null || (body as { state?: string }).state !== 'read') return
        const list = (body as { candidates?: readonly IntakeCandidate[] }).candidates ?? []
        setCandidates(list.filter((c) => !dismissed.has(c.fileName)))
      } catch { /* offline / refused */ }
    }
    void poll()
    const timer = setInterval(poll, 15_000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [matterRef, hasSession, dismissed])
  const handleImport = async (fileName: string) => {
    const hit = candidates.find((c) => c.fileName === fileName)
    if (hit?.token === undefined) return
    setImportingName(fileName)
    try {
      const res = await fetch('/.sage/matter/intake/write', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'downloads-import', token: hit.token }),
      })
      const body: unknown = await res.json()
      if (res.ok && typeof body === 'object' && body !== null && (body as { state?: string }).state === 'imported') {
        const imp = body as { maskedCellCount: number }
        setLastImportMessage(`已导入 ${fileName}（脱敏 ${String(imp.maskedCellCount)} 处）`)
        setDismissed((prev) => new Set([...prev, fileName]))
        onRefreshState?.()
      } else {
        setLastImportMessage(`导入未完成：${String((body as { code?: string })?.code ?? '未知错误')}`)
      }
    } catch {
      setLastImportMessage('导入请求未到达服务。')
    } finally {
      setImportingName(null)
    }
  }
  return <DownloadsReportSnifferPill
    candidates={candidates}
    visible={matterRef !== undefined && candidates.length > 0}
    importingName={importingName}
    lastImportMessage={lastImportMessage}
    onImport={(f) => { void handleImport(f) }}
    onDismiss={() => {
      const dismissedName = candidates[0]?.fileName
      if (dismissedName !== undefined) setDismissed((prev) => new Set([...prev, dismissedName]))
    }}
  />
}
