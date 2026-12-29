/**
 * Wave D9.7 (ADR-0734): Lightweight multi-Sheet `.xlsx` & Chromium-native `.pdf` stage preview
 * adapter plus Finder reveal / system-app open / startDrag helpers. Zero heavy PDF/XLSX deps.
 */
import { useEffect, useState, type ReactNode } from 'react'

import { handleTablistKeyDown } from '../../ui/tablist.js'

const NATIVE_ACTION_ENDPOINT = '/.sage/diagnostics/open-crash-dumps?d97=native-file-action'
const XLSX_SHEETS_ENDPOINT = '/.sage/diagnostics/export?d97=xlsx-sheets&path='

export interface D97OfficeSheetData {
  readonly name: string
  readonly rows: readonly (readonly string[])[]
}

export interface D97OfficePreviewAdapterProps {
  readonly fileName: string
  readonly filePath?: string | undefined
  readonly sheets?: readonly D97OfficeSheetData[] | undefined
  readonly pdfSrc?: string | undefined
  readonly onStatusNote?: ((note: string) => void) | undefined
}

export function detectOfficePreviewKind(fileName: string): 'xlsx' | 'pdf' | null {
  const lower = fileName.trim().toLowerCase()
  if (lower.endsWith('.xlsx')) return 'xlsx'
  if (lower.endsWith('.pdf')) return 'pdf'
  return null
}

/** Allow only `blob:`, `dsh-app:`, or same-origin relative paths; reject `javascript:` / `data:` / `//`. */
export function resolveSafePdfEmbedSrc(raw: string | undefined): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed === '' || /[\u0000-\u001f]/u.test(trimmed)) return null
  const lower = trimmed.toLowerCase()
  if (lower.startsWith('blob:') || lower.startsWith('dsh-app:')) return trimmed
  if (trimmed.startsWith('//')) return null
  if (trimmed.startsWith('/') || trimmed.startsWith('./')) return trimmed
  return null
}

export async function triggerD97NativeFileAction(
  op: 'reveal' | 'open' | 'start-drag',
  filePath: string,
): Promise<{ readonly ok: boolean; readonly error?: string }> {
  if (typeof fetch !== 'function' || filePath.trim() === '') return { ok: false, error: '路径不可用' }
  try {
    const res = await fetch(NATIVE_ACTION_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op, path: filePath }),
    })
    const body = (await res.json().catch(() => null)) as { readonly ok?: boolean; readonly error?: string } | null
    if (!res.ok || body?.ok === false) {
      return { ok: false, error: typeof body?.error === 'string' ? body.error : '操作未完成' }
    }
    return { ok: true }
  } catch {
    return { ok: false, error: '本地文件操作通道暂不可用' }
  }
}

export function OfficeStageFileActions({
  filePath,
  onNote,
}: {
  readonly filePath: string
  readonly onNote?: ((note: string) => void) | undefined
}): ReactNode {
  const [busy, setBusy] = useState<'reveal' | 'open' | null>(null)
  const run = (op: 'reveal' | 'open'): void => {
    if (busy !== null) return
    setBusy(op)
    void triggerD97NativeFileAction(op, filePath).then((res) => {
      setBusy(null)
      onNote?.(res.ok ? (op === 'reveal' ? '已在 Finder 中显示。' : '已调用系统应用打开。') : (res.error ?? '操作未完成'))
    })
  }
  return (
    <span className="office-stage-file-actions">
      <button type="button" className="text-button" data-action="reveal-in-finder" disabled={busy !== null} onClick={() => run('reveal')}>
        在 Finder 中显示
      </button>
      <button type="button" className="text-button" data-action="open-with-system-app" disabled={busy !== null} onClick={() => run('open')}>
        用系统应用打开
      </button>
    </span>
  )
}

export function OfficePreviewAdapter({
  fileName,
  filePath,
  sheets: initialSheets,
  pdfSrc,
}: D97OfficePreviewAdapterProps): ReactNode {
  const kind = detectOfficePreviewKind(fileName)
  const [fetchedSheets, setFetchedSheets] = useState<readonly D97OfficeSheetData[] | null>(null)
  const [loadState, setLoadState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [activeIdx, setActiveIdx] = useState(0)

  const sheets = initialSheets ?? fetchedSheets

  useEffect(() => {
    if (kind !== 'xlsx' || initialSheets !== undefined || !filePath || typeof fetch !== 'function') return undefined
    const controller = new AbortController()
    setLoadState('loading')
    fetch(`${XLSX_SHEETS_ENDPOINT}${encodeURIComponent(filePath)}`, { method: 'GET', cache: 'no-store', signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('load-failed'))))
      .then((data: unknown) => {
        const list = (data as { readonly sheets?: unknown } | null)?.sheets
        if (Array.isArray(list)) {
          setFetchedSheets(list as readonly D97OfficeSheetData[])
          setActiveIdx(0)
          setLoadState('idle')
        } else {
          setLoadState('error')
        }
      })
      .catch(() => { if (!controller.signal.aborted) setLoadState('error') })
    return () => controller.abort()
  }, [kind, initialSheets, filePath])

  if (kind === 'pdf') {
    const safePdfSrc = resolveSafePdfEmbedSrc(pdfSrc)
    if (safePdfSrc === null) {
      return <p className="office-preview-note" role="status">PDF 预览地址无效或已被安全策略拦截。</p>
    }
    return (
      <div className="office-preview-adapter" data-office-kind="pdf">
        <embed className="office-pdf-embed" type="application/pdf" src={safePdfSrc} aria-label={`${fileName} PDF 预览`} />
      </div>
    )
  }

  if (kind !== 'xlsx') return null
  if (sheets === null) {
    return (
      <p className="office-preview-note" role="status">
        {loadState === 'loading' ? '正在解析工作表…' : loadState === 'error' ? '未能读取工作表内容，请用系统应用打开。' : '当前暂无可预览的工作表数据。'}
      </p>
    )
  }
  const safeIdx = Math.min(activeIdx, Math.max(0, sheets.length - 1))
  const currentSheet = sheets[safeIdx]
  const rows = currentSheet?.rows ?? []
  const header = rows[0] ?? []
  const body = rows.slice(1)

  return (
    <div className="office-preview-adapter" data-office-kind="xlsx">
      <div className="office-sheet-scroll" role="tabpanel" aria-label={currentSheet?.name ?? '工作表'}>
        {rows.length === 0 ? (
          <p className="office-preview-note" role="status">当前工作表为空。</p>
        ) : (
          <table className="office-sheet-table">
            <thead>
              <tr>{header.map((cell, colIdx) => <th key={colIdx} scope="col">{cell}</th>)}</tr>
            </thead>
            <tbody>
              {body.map((row, rowIdx) => (
                <tr key={rowIdx}>
                  {header.map((_, colIdx) => <td key={colIdx}>{row[colIdx] ?? ''}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="office-sheet-tablist" role="tablist" aria-label="工作表切换" onKeyDown={handleTablistKeyDown}>
        {sheets.map((sheet, idx) => (
          <button
            key={`${sheet.name}-${String(idx)}`}
            type="button"
            role="tab"
            aria-selected={idx === safeIdx}
            tabIndex={idx === safeIdx ? 0 : -1}
            className={idx === safeIdx ? 'office-sheet-tab is-active' : 'office-sheet-tab'}
            onClick={() => setActiveIdx(idx)}
          >
            {sheet.name}
          </button>
        ))}
      </div>
    </div>
  )
}
