/**
 * Sandboxed Zero-Network Offscreen Thumbnail Worker (`SAGE-W2-04`, `ADR-0667`).
 *
 * Generates deterministic `0600` preview cards under `$SAGE_ROOT/cache/thumbnails/` (`0700` dir)
 * for spreadsheets, HTML battle reports, and Markdown/PDF deliverables under strict CSP
 * (`default-src 'none'; style-src 'unsafe-inline'; img-src data:`) and isolated partition
 * `sage-preview`, with zero top-level Electron imports and `RecallIndexSqlite` binding.
 */
import { chmodSync, mkdirSync, readFileSync } from 'node:fs'
import { basename, extname, join, relative } from 'node:path'

import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import type { RecallIndexSqlite } from '../../persistence/recall-index-sqlite.js'
import { sha256Hex } from '../../profile/digest.js'
import { assertInsideRoot } from '../security/artifact-receipt.js'
import { assertSafePath } from '../security/path-jail.js'

export const OFFSCREEN_THUMBNAIL_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:"
export const OFFSCREEN_THUMBNAIL_PARTITION = 'sage-preview'
export const THUMBNAILS_RELATIVE_DIR = join('cache', 'thumbnails')

export type DeliverablePreviewKind = 'spreadsheet' | 'html-report' | 'markdown-doc' | 'pdf-doc'

export interface OffscreenRenderRequest {
  readonly htmlDocument: string
  readonly csp: typeof OFFSCREEN_THUMBNAIL_CSP
  readonly partition: typeof OFFSCREEN_THUMBNAIL_PARTITION
  readonly width: number
  readonly height: number
}

export interface OffscreenRendererPort {
  renderPreview(request: OffscreenRenderRequest): Promise<{
    readonly bytes: Buffer
    readonly extension: 'svg' | 'png'
  }>
}

export interface ThumbnailGenerationResult {
  readonly kind: DeliverablePreviewKind
  readonly thumbnailAbsPath: string
  readonly thumbnailRelPath: string
  readonly sourceSha256: string
  readonly thumbnailSha256: string
  readonly cspApplied: typeof OFFSCREEN_THUMBNAIL_CSP
  readonly partition: typeof OFFSCREEN_THUMBNAIL_PARTITION
}

function escapeXml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function detectDeliverableKind(filePath: string): DeliverablePreviewKind {
  const ext = extname(filePath).toLowerCase()
  if (ext === '.csv' || ext === '.tsv' || ext === '.xlsx') return 'spreadsheet'
  if (ext === '.html' || ext === '.htm') return 'html-report'
  if (ext === '.pdf') return 'pdf-doc'
  return 'markdown-doc'
}

function stripHtmlTags(rawHtml: string): string {
  return rawHtml
    .replace(/<script[\s\S]*?<\/script>/giu, ' ')
    .replace(/<style[\s\S]*?<\/style>/giu, ' ')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
}

function extractSummaryLines(kind: DeliverablePreviewKind, rawBytes: Buffer, fileName: string): readonly string[] {
  if (kind === DeliverablePreviewKindPdfGuard(kind)) {
    return [
      `PDF Deliverable · ${fileName}`,
      `Size: ${String(rawBytes.byteLength)} bytes`,
      'Zero-network local preview card',
    ]
  }
  const sample = rawBytes.subarray(0, 16 * 1024).toString('utf8')
  if (kind === 'html-report') {
    const clean = stripHtmlTags(sample)
    return [
      clean.slice(0, 46) || fileName,
      clean.slice(46, 92),
      clean.slice(92, 138),
    ].filter((line) => line !== '')
  }
  return sample
    .split(/\r?\n/u)
    .map((line) => line.replace(/https?:\/\/\S+/giu, '[external-url-redacted]').trim())
    .filter((line) => line !== '')
    .slice(0, 4)
    .map((line) => line.slice(0, 48))
}

function DeliverablePreviewKindPdfGuard(kind: DeliverablePreviewKind): 'pdf-doc' {
  void kind
  return 'pdf-doc'
}

function buildDeterministicSvgCard(input: {
  readonly kind: DeliverablePreviewKind
  readonly title: string
  readonly lines: readonly string[]
  readonly width: number
  readonly height: number
}): Buffer {
  const badgeByKind: Readonly<Record<DeliverablePreviewKind, { label: string; bg: string }>> = {
    spreadsheet: { label: 'SHEET', bg: '#0f766e' },
    'html-report': { label: 'BATTLE REPORT', bg: '#1d4ed8' },
    'markdown-doc': { label: 'NOTEBOOK', bg: '#334155' },
    'pdf-doc': { label: 'PDF', bg: '#991b1b' },
  }
  const badge = badgeByKind[input.kind]
  const renderedLines = input.lines
    .map(
      (line, idx) =>
        `<text x="20" y="${String(92 + idx * 24)}" fill="#334155" font-family="system-ui,sans-serif" font-size="12">${escapeXml(line)}</text>`,
    )
    .join('')

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(input.width)}" height="${String(input.height)}" viewBox="0 0 ${String(input.width)} ${String(input.height)}">`,
    `<rect width="100%" height="100%" rx="12" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2"/>`,
    `<rect x="18" y="18" width="116" height="22" rx="6" fill="${badge.bg}"/>`,
    `<text x="26" y="33" fill="#ffffff" font-family="system-ui,sans-serif" font-size="10" font-weight="700">${escapeXml(badge.label)}</text>`,
    `<text x="20" y="64" fill="#0f172a" font-family="system-ui,sans-serif" font-size="14" font-weight="600">${escapeXml(input.title.slice(0, 36))}</text>`,
    renderedLines,
    '</svg>',
  ].join('')

  return Buffer.from(svg, 'utf8')
}

function buildSandboxedHtmlWrapper(svgMarkup: string): string {
  return [
    '<!doctype html>',
    '<html><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${OFFSCREEN_THUMBNAIL_CSP}">`,
    '<style>html,body{margin:0;padding:0;background:#f8fafc;overflow:hidden}</style>',
    `</head><body>${svgMarkup}</body></html>`,
  ].join('')
}

function assertZeroExternalUrlInMarkup(markup: string): void {
  const withoutSvgNamespace = markup.replace('http://www.w3.org/2000/svg', '')
  if (/\b(?:https?|wss?|ftp):\/\//iu.test(withoutSvgNamespace)) {
    throw new Error('ERR_THUMBNAIL_NETWORK_URL_FORBIDDEN')
  }
}

export function createOffscreenThumbnailWorker(options: {
  readonly sageRoot: string
  readonly allowedSourceRoots?: readonly string[]
  readonly rendererPort?: OffscreenRendererPort
  readonly width?: number
  readonly height?: number
}) {
  const sourceRoots = options.allowedSourceRoots ?? [options.sageRoot]
  const width = options.width ?? 320
  const height = options.height ?? 180

  const cacheDir = assertSafePath(join(options.sageRoot, THUMBNAILS_RELATIVE_DIR), {
    allowedRoots: [options.sageRoot],
  })
  mkdirSync(cacheDir, { recursive: true, mode: 0o700 })
  chmodSync(cacheDir, 0o700)

  return {
    async generateThumbnail(input: {
      readonly sourceFilePath: string
      readonly title?: string
      readonly docId?: string
      readonly recallStore?: RecallIndexSqlite
    }): Promise<ThumbnailGenerationResult> {
      let canonicalSource: string | null = null
      for (const root of sourceRoots) {
        try {
          canonicalSource = assertInsideRoot(root, input.sourceFilePath)
          break
        } catch {
          // Try next allowed root
        }
      }
      if (canonicalSource === null) {
        canonicalSource = assertInsideRoot(options.sageRoot, input.sourceFilePath)
      }

      const rawBytes = readFileSync(canonicalSource)
      const sourceSha256 = sha256Hex(rawBytes)
      const kind = detectDeliverableKind(canonicalSource)
      const displayTitle = (input.title ?? basename(canonicalSource)).replace(/https?:\/\/\S+/giu, '').trim() || basename(canonicalSource)
      const summaryLines = extractSummaryLines(kind, rawBytes, basename(canonicalSource))

      const fallbackSvgBytes = buildDeterministicSvgCard({
        kind,
        title: displayTitle,
        lines: summaryLines,
        width,
        height,
      })
      const svgText = fallbackSvgBytes.toString('utf8')
      assertZeroExternalUrlInMarkup(svgText)
      const htmlDocument = buildSandboxedHtmlWrapper(svgText)
      assertZeroExternalUrlInMarkup(htmlDocument)

      const rendered = options.rendererPort !== undefined
        ? await options.rendererPort.renderPreview({
          htmlDocument,
          csp: OFFSCREEN_THUMBNAIL_CSP,
          partition: OFFSCREEN_THUMBNAIL_PARTITION,
          width,
          height,
        })
        : { bytes: fallbackSvgBytes, extension: 'svg' as const }

      if (rendered.extension === 'svg') {
        assertZeroExternalUrlInMarkup(rendered.bytes.toString('utf8'))
      }

      const thumbnailAbsPath = assertSafePath(
        join(cacheDir, `${sourceSha256}.${rendered.extension}`),
        { allowedRoots: [options.sageRoot] },
      )
      if (!writeAtomicBytes0600(thumbnailAbsPath, rendered.bytes).ok) {
        throw new Error('offscreen-thumbnail-worker: failed to persist 0600 thumbnail')
      }

      const thumbnailRelPath = relative(options.sageRoot, thumbnailAbsPath).split('\\').join('/')
      if (input.recallStore !== undefined && input.docId !== undefined) {
        input.recallStore.setThumbnailRelPath(input.docId, thumbnailRelPath)
      }

      return {
        kind,
        thumbnailAbsPath,
        thumbnailRelPath,
        sourceSha256,
        thumbnailSha256: sha256Hex(rendered.bytes),
        cspApplied: OFFSCREEN_THUMBNAIL_CSP,
        partition: OFFSCREEN_THUMBNAIL_PARTITION,
      }
    },
  }
}
