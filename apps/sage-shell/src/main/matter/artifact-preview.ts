/** Ticket 015 (US-032~037/040/042): the one side-preview — open by exact version, guarded against
 *  late results, torn down on close.
 *
 * The container contract is ADR-0178 D3 / design ADR-0001: an independent non-privileged surface
 * (its own session, no preload, no privileged channel) that runs artifact HTML offline. This module
 * owns the state machine and the preview documents; the Electron view factory is injected, so the
 * whole chain is testable without an app run.
 *
 * The invariants the acceptance names:
 *
 * - a card render never creates the container — only an explicit open does, and close destroys it;
 * - every open runs under a generation token: a late completion from an earlier selection is
 *   dropped, and a late completion after close can never resurrect a preview;
 * - an open reads the card's exact version; when the fresh stat disagrees it fails with its own
 *   code and retry re-reads the SAME version — it never silently advances to the newest one, and
 *   nothing ever re-runs a generator.
 */
import type { ArtifactFullscreenOutcome, ArtifactKind, ArtifactOpenOutcome, ArtifactPreviewState, ArtifactWindowOutcome } from '../../appservice/contracts.js'
import type { ArtifactRecord } from './artifacts.js'
import { renderMermaidSvgString } from '../../base/mermaid-svg.js'
import { buildCsvDocument, buildCsvEmptyDocument, CSV_PREVIEW_CAPS, parseCsv } from '../commerce/csv.js'
import { isRecord } from '../../base/record.js'
import { asBridgeAnswer, type BridgeCaller } from '../runtime/bridge-answer.js'

/** What the container is asked to show. `artifact-html` is the artifact's own offline page. */
export type PreviewLoad =
  | { readonly kind: 'document', readonly body: string }
  | { readonly kind: 'pdf', readonly data: string }
  | { readonly kind: 'artifact-html', readonly body: string }

export interface PreviewContainer {
  /** Load one prepared preview; resolves when the container accepted it, rejects with a code. */
  readonly load: (input: PreviewLoad) => Promise<void>
  /** Ticket 033: switch the SAME document between side-panel and full-view layout. */
  readonly setExpanded?: (on: boolean) => void
  /** Release every resource (view, in-memory protocol map); the next open builds a fresh one. */
  readonly destroy: () => void
}

export interface ArtifactPreviewDeps {
  readonly callBridge: BridgeCaller
  /** Called only from an open that has passed every guard; a refusal means no preview surface. */
  readonly createContainer: () => PreviewContainer | { readonly failed: string }
  /** Ticket 044: the separate-window factory. Absent = the surface is a named 未就绪. */
  readonly createWindowContainer?: () => PreviewContainer | { readonly failed: string }
  readonly now: () => string
}

export interface ArtifactPreview {
  readonly open: (record: ArtifactRecord) => Promise<ArtifactOpenOutcome>
  readonly close: () => { readonly state: 'closed' }
  /** Same-version retry: re-runs the open flow for the failed selection, never a new version. */
  readonly retry: () => Promise<ArtifactOpenOutcome>
  /** ADR-0422: ownership facts of the failed preview selection (`{artifactId, matterRef, workspaceRoot}`),
   *  used by the `current-artifact` opaque candidate resolver so `/.sage/artifacts/retry` only runs
   *  when the failed selection still belongs to the fresh active matter and trusted workspace root.
   *  Never exposes path, name, version, or content. */
  readonly failedScope: () => { readonly artifactId: string, readonly matterRef: string, readonly workspaceRoot: string } | undefined
  /** Ticket 033: move the same loaded document between panel and full view — no reload. */
  readonly setExpanded: (on: boolean) => ArtifactFullscreenOutcome
  /** Ticket 044: open the separate window over the ALREADY-loaded version (explicit action only). */
  readonly openWindow: () => Promise<ArtifactWindowOutcome>
  /** Ticket 044: close the separate window — back to the panel layout; the run is never touched. */
  readonly closeWindow: () => ArtifactWindowOutcome
  readonly state: () => ArtifactPreviewState
}

/** ADR-0403: the bridge REFUSES by throwing `BridgeCallError`, it does not return `{ok:false}` for
 *  every refusal. Reading only the returned shape meant a missing file escaped as an exception all
 *  the way to the route's bare catch, which answered `artifact-open-failed` — a fallback code that
 *  names no cause — so `artifact-source-absent` was unreachable and the preview could never show
 *  its own failure state. This adapter turns the throw back into the same named refusal. */
async function callAnswer(
  call: () => Promise<unknown>,
): Promise<{ readonly ok: true, readonly result: unknown } | { readonly ok: false, readonly code: string }> {
  try {
    return asBridgeAnswer(await call())
  } catch (error) {
    const code = error !== null && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : 'bridge-host-not-ready'
    return { ok: false, code }
  }
}

function escapeHtml(text: string): string {
  return text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;')
}

function isSafeMarkdownHref(rawHref: string): boolean {
  const trimmed = rawHref.trim().toLowerCase()
  return trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('mailto:')
}

function renderInlineMarkdown(text: string): string {
  const tokens: string[] = []
  const stash = (html: string): string => {
    const id = tokens.length
    tokens.push(html)
    return `\u0000MD${String(id)}\u0000`
  }
  let safe = escapeHtml(text)
  safe = safe.replace(/`([^`\n]+)`/gu, (_m, code: string) => stash(`<code>${code}</code>`))
  safe = safe.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/gu, (_m, label: string, href: string) => (
    isSafeMarkdownHref(href)
      ? stash(`<a href="${href}" rel="noreferrer noopener">${label}</a>`)
      : label
  ))
  safe = safe.replace(/\*\*([^*\n]+)\*\*/gu, '<strong>$1</strong>')
  safe = safe.replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s).,;:!?])/gu, '$1<em>$2</em>')
  return safe.replace(/\u0000MD(\d+)\u0000/gu, (_m, idx: string) => tokens[Number(idx)] ?? '')
}

function isTableSeparatorRow(line: string): boolean {
  const cells = line.trim().replace(/^\|/u, '').replace(/\|$/u, '').split('|')
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/u.test(cell.trim()))
}

function splitTableRow(line: string): readonly string[] {
  return line.trim().replace(/^\|/u, '').replace(/\|$/u, '').split('|').map((cell) => cell.trim())
}

/** Script-free Markdown-to-HTML renderer for offline artifact preview (CSP: no scripts). */
export function renderSafeMarkdownHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n?/gu, '\n').split('\n')
  const blocks: string[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i] ?? ''
    if (line.trim() === '') { i += 1; continue }
    const fenceMatch = /^```([^\s`]*)\s*$/u.exec(line.trim())
    if (fenceMatch !== null) {
      const codeLines: string[] = []
      i += 1
      while (i < lines.length && !/^```\s*$/u.test((lines[i] ?? '').trim())) {
        codeLines.push(lines[i] ?? '')
        i += 1
      }
      if (i < lines.length) i += 1
      const lang = fenceMatch[1] ?? ''
      const source = codeLines.join('\n')
      if (lang.toLowerCase() === 'mermaid') {
        const svg = renderMermaidSvgString(source)
        if (svg !== null) {
          blocks.push(`<figure class="md-mermaid">${svg}</figure>`)
          continue
        }
      }
      const attr = lang === '' ? '' : ` data-lang="${escapeHtml(lang)}"`
      blocks.push(`<pre class="md-code"${attr}><code>${escapeHtml(source)}</code></pre>`)
      continue
    }
    const headingMatch = /^(#{1,6})\s+(.+)$/u.exec(line.trim())
    if (headingMatch !== null) {
      const level = headingMatch[1]!.length
      blocks.push(`<h${String(level)}>${renderInlineMarkdown(headingMatch[2]!)}</h${String(level)}>`)
      i += 1
      continue
    }
    if (/^(?:---+|\*\*\*+)\s*$/u.test(line.trim())) {
      blocks.push('<hr>')
      i += 1
      continue
    }
    if (line.includes('|') && i + 1 < lines.length && isTableSeparatorRow(lines[i + 1] ?? '')) {
      const headers = splitTableRow(line)
      i += 2
      const rows: string[] = []
      while (i < lines.length && (lines[i] ?? '').includes('|') && (lines[i] ?? '').trim() !== '') {
        const cells = splitTableRow(lines[i]!)
        rows.push(`<tr>${headers.map((_h, colIdx) => `<td>${renderInlineMarkdown(cells[colIdx] ?? '')}</td>`).join('')}</tr>`)
        i += 1
      }
      blocks.push(`<table><thead><tr>${headers.map((h) => `<th>${renderInlineMarkdown(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`)
      continue
    }
    if (/^>\s?/u.test(line)) {
      const quoteLines: string[] = []
      while (i < lines.length && /^>\s?/u.test(lines[i] ?? '')) {
        quoteLines.push((lines[i] ?? '').replace(/^>\s?/u, ''))
        i += 1
      }
      blocks.push(`<blockquote>${quoteLines.map((q) => renderInlineMarkdown(q)).join('<br>')}</blockquote>`)
      continue
    }
    if (/^[-*]\s+/u.test(line.trim())) {
      const items: string[] = []
      while (i < lines.length && /^[-*]\s+/u.test((lines[i] ?? '').trim())) {
        items.push(`<li>${renderInlineMarkdown((lines[i] ?? '').trim().replace(/^[-*]\s+/u, ''))}</li>`)
        i += 1
      }
      blocks.push(`<ul>${items.join('')}</ul>`)
      continue
    }
    if (/^\d+\.\s+/u.test(line.trim())) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s+/u.test((lines[i] ?? '').trim())) {
        items.push(`<li>${renderInlineMarkdown((lines[i] ?? '').trim().replace(/^\d+\.\s+/u, ''))}</li>`)
        i += 1
      }
      blocks.push(`<ol>${items.join('')}</ol>`)
      continue
    }
    const paraLines: string[] = []
    while (i < lines.length) {
      const cur = lines[i] ?? ''
      if (cur.trim() === '' || /^(?:#{1,6}\s|```|>\s?|[-*]\s+|\d+\.\s+|---+\s*$|\*\*\*+\s*$)/u.test(cur.trim())) break
      if (cur.includes('|') && i + 1 < lines.length && isTableSeparatorRow(lines[i + 1] ?? '')) break
      paraLines.push(cur)
      i += 1
    }
    blocks.push(`<p>${paraLines.map((p) => renderInlineMarkdown(p)).join('<br>')}</p>`)
  }
  return blocks.join('\n')
}

/** A self-contained, script-free viewer document for one text-family page. */
export function buildTextDocument(input: {
  readonly name: string
  readonly kind: ArtifactKind
  readonly text: string
  readonly lines: number
  readonly eof: boolean
  readonly bytes: number | null
}): string {
  const isMarkdown = input.kind === 'markdown'
  const kindLabel = isMarkdown ? 'Markdown（离线渲染预览）'
    : input.kind === 'code' ? '代码' : '纯文本'
  const pageNote = input.eof ? '' : `本页到第 ${String(input.lines)} 行；更后内容未显示（分页后置）。`
  const metaHeader = `<header><h1>${escapeHtml(input.name)}</h1><span>${kindLabel} · ${input.bytes === null ? '字节数未知' : String(input.bytes) + ' 字节'} · 按卡片版本读取</span></header>`
  const bodyHtml = isMarkdown
    ? `<input type="radio" name="md-view" id="md-rendered" checked><input type="radio" name="md-view" id="md-source">
<div class="md-tabs"><label for="md-rendered">渲染预览</label><label for="md-source">原始 Markdown</label></div>
<article class="md-rendered">${renderSafeMarkdownHtml(input.text)}</article>
<pre class="md-source">${escapeHtml(input.text)}</pre>`
    : `<pre>${escapeHtml(input.text)}</pre>`
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(input.name)}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<style>
:root { color-scheme: light dark; --pv-canvas: #fbfaf7; --pv-surface: #ffffff; --pv-raised: #f4f0e8; --pv-ink: #111111; --pv-muted: #4f4a43; --pv-border: #dfd9ce; --pv-accent: #c81e34; --pv-accent-soft: #faeded; }
@media (prefers-color-scheme: dark) { :root { --pv-canvas: #0e0d0c; --pv-surface: #1a1815; --pv-raised: #221f1b; --pv-ink: #f3f0ea; --pv-muted: #bdb6aa; --pv-border: #342f29; --pv-accent: #f25f71; --pv-accent-soft: #2a1919; } }
body { margin: 0; padding: 1.5rem 2rem; background: var(--pv-canvas); color: var(--pv-ink); font: 14px/1.68 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Noto Sans SC", sans-serif; }
header { display: flex; gap: 1rem; align-items: baseline; padding-bottom: .75rem; border-bottom: 1px solid var(--pv-border); margin-bottom: 1.1rem; color: var(--pv-muted); font-size: .78rem; }
header h1 { font-size: 1rem; font-weight: 600; color: var(--pv-ink); margin: 0; }
input[name="md-view"] { position: absolute; opacity: 0; pointer-events: none; }
.md-tabs { display: flex; gap: .5rem; margin-bottom: 1rem; }
.md-tabs label { padding: .25rem .75rem; border: 1px solid var(--pv-border); border-radius: 6px; color: var(--pv-muted); background: var(--pv-surface); font-size: .78rem; cursor: pointer; }
#md-rendered:checked ~ .md-tabs label[for="md-rendered"], #md-source:checked ~ .md-tabs label[for="md-source"] { border-color: var(--pv-ink); color: var(--pv-ink); background: var(--pv-raised); font-weight: 600; }
#md-rendered:checked ~ .md-source { display: none; }
#md-source:checked ~ .md-rendered { display: none; }
.md-rendered { max-width: 74ch; }
.md-rendered h1, .md-rendered h2, .md-rendered h3, .md-rendered h4 { margin: 1.25rem 0 .5rem; color: var(--pv-ink); line-height: 1.35; font-weight: 600; }
.md-rendered h1 { font-size: 1.3rem; padding-bottom: .35rem; border-bottom: 1px solid var(--pv-border); }
.md-rendered h2 { font-size: 1.1rem; }
.md-rendered h3 { font-size: .98rem; }
.md-rendered p { margin: .55rem 0; }
.md-rendered ul, .md-rendered ol { margin: .5rem 0; padding-left: 1.4rem; }
.md-rendered blockquote { margin: .75rem 0; padding: .5rem .9rem; border-left: 3px solid var(--pv-accent); border-radius: 0 6px 6px 0; background: var(--pv-raised); color: var(--pv-muted); }
.md-rendered pre.md-code { margin: .7rem 0; padding: .75rem .9rem; border: 1px solid var(--pv-border); border-radius: 10px; background: var(--pv-raised); overflow: auto; }
.md-rendered figure.md-mermaid { margin: .7rem 0; padding: .6rem; border-radius: 10px; border: 1px solid var(--pv-border); background: var(--pv-surface); overflow: auto; }
.md-rendered code { font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
.md-rendered table { width: 100%; border-collapse: collapse; margin: .9rem 0; font-size: 13px; background: var(--pv-surface); font-variant-numeric: tabular-nums; }
.md-rendered th, .md-rendered td { padding: .48rem .7rem; border: 1px solid var(--pv-border); text-align: left; }
.md-rendered th { background: var(--pv-raised); font-weight: 600; color: var(--pv-ink); }
.md-rendered a { color: var(--pv-accent); text-decoration: underline; }
.md-rendered hr { border: 0; border-top: 1px solid var(--pv-border); margin: 1rem 0; }
pre { margin: 0; white-space: pre-wrap; word-break: break-word; font: 12.5px/1.65 ui-monospace, SFMono-Regular, Menlo, monospace; }
.note { margin-top: 1.2rem; color: var(--pv-muted); font-size: .78rem; }
</style></head>
<body>
${metaHeader}
${bodyHtml}
${pageNote === '' ? '' : `<p class="note">${pageNote}</p>`}
</body></html>`
}

/** A self-contained viewer document for one image, embedded as a data URL (no local reads).
 *  Ticket 033 (US-173): zoom and pan are pure viewer UI — a CSS-only radio switch scales the
 *  image and the stage pans by native scrolling. No script runs here (the CSP keeps
 *  `default-src 'none'` without a script source), nothing is written, and there is no annotation
 *  surface (批注绑定版本与权限，后置). */
export function buildImageDocument(input: {
  readonly name: string
  readonly mime: string
  readonly data: string
  readonly bytes: number
}): string {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(input.name)}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<style>
:root { color-scheme: light dark; --pv-canvas: #fbfaf7; --pv-surface: #ffffff; --pv-raised: #f4f0e8; --pv-ink: #111111; --pv-muted: #4f4a43; --pv-border: #dfd9ce; }
@media (prefers-color-scheme: dark) { :root { --pv-canvas: #0e0d0c; --pv-surface: #1a1815; --pv-raised: #221f1b; --pv-ink: #f3f0ea; --pv-muted: #bdb6aa; --pv-border: #342f29; } }
body { margin: 0; padding: 1.2rem; background: var(--pv-canvas); color: var(--pv-ink); font: 12px/1.6 -apple-system, BlinkMacSystemFont, "Noto Sans SC", sans-serif; display: grid; gap: .8rem; }
header { color: var(--pv-muted); }
.zoom { display: flex; gap: .5rem; align-items: center; color: var(--pv-muted); }
.zoom input { position: absolute; opacity: 0; pointer-events: none; }
.zoom label { padding: .25rem .7rem; border: 1px solid var(--pv-border); border-radius: 6px; background: var(--pv-surface); cursor: pointer; }
.zoom input:checked + label { border-color: var(--pv-ink); color: var(--pv-ink); background: var(--pv-raised); font-weight: 600; }
.zoom input:focus-visible + label { outline: 2px solid var(--pv-ink); outline-offset: 1px; }
.stage { overflow: auto; max-height: calc(100vh - 9rem); border: 1px solid var(--pv-border); border-radius: 10px; background: var(--pv-surface); }
.stage img { display: block; width: 100%; height: auto; }
#zi100:checked ~ .stage img { width: 100%; }
#zi150:checked ~ .stage img { width: 150%; max-width: none; }
#zi200:checked ~ .stage img { width: 200%; max-width: none; }
.note { color: var(--pv-muted); font-size: .72rem; }
</style></head>
<body>
<header>${escapeHtml(input.name)} · 图像 · ${String(input.bytes)} 字节 · 按卡片版本读取</header>
<input type="radio" name="zoom" id="zi100" checked><input type="radio" name="zoom" id="zi150"><input type="radio" name="zoom" id="zi200">
<div class="zoom"><span>缩放</span><label for="zi100">100%</label><label for="zi150">150%</label><label for="zi200">200%</label><span>放大后用滚动平移</span></div>
<figure class="stage" style="margin:0"><img src="data:${input.mime};base64,${input.data}" alt="${escapeHtml(input.name)}"></figure>
<p class="note">查看为纯 UI：缩放与平移不写文件、不修改内容；本版没有批注入口。</p>
</body></html>`
}

const IMAGE_MIME: Readonly<Record<string, string>> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml',
}

export function createArtifactPreview(deps: ArtifactPreviewDeps): ArtifactPreview {
  let generation = 0
  let container: PreviewContainer | null = null
  let windowContainer: PreviewContainer | null = null
  let state: ArtifactPreviewState = { state: 'closed' }
  let lastFailed: ArtifactRecord | null = null
  /** Ticket 044: the ONE prepared document of the current selection — the window loads this exact
   *  reference (no re-stat, no re-read, no generator), so both surfaces share one version value. */
  let lastLoad: PreviewLoad | null = null

  const openRecord = async (record: ArtifactRecord): Promise<ArtifactOpenOutcome> => {
    if (record.kind === 'binary') return { state: 'refused', code: 'artifact-format-unsupported' }
    const mine = ++generation
    state = { state: 'opening', artifactId: record.artifactId, name: record.name }
    const fail = (code: string, retryable: boolean): ArtifactOpenOutcome => {
      if (mine !== generation) return { state: 'refused', code: 'artifact-superseded' }
      lastFailed = record
      state = { state: 'failed', artifactId: record.artifactId, name: record.name, code, retryable }
      return { state: 'opened', preview: state }
    }
    // 1) The exact version must still be the readable one — a moved file is a failure, never a
    //    silent switch to the newest version (US-035).
    const stat = await callAnswer(() => deps.callBridge('workspaceFiles/stat', [{ workspaceRoot: record.workspaceRoot, path: record.path }]))
    if (mine !== generation) return { state: 'refused', code: 'artifact-superseded' }
    if (!stat.ok) {
      return fail(stat.code === 'bridge-file-not-found' ? 'artifact-source-absent' : stat.code, true)
    }
    const statVersion = isRecord(stat.result) && typeof stat.result.version === 'string' ? stat.result.version : null
    if (statVersion === null || statVersion !== record.version) return fail('artifact-version-changed', true)
    // 2) Read the content for this kind through the content port.
    let load: PreviewLoad
    // ADR-0476: Office previews render through `officeToPdf` to PDF; the engine's missing-font
    // report rides the ready state so the surface can warn without re-reading the file.
    let previewMissingFonts: readonly string[] = []
    if (record.kind === 'office') {
      const rendered = await callAnswer(() => deps.callBridge('officeToPdf/render', [{ workspaceRoot: record.workspaceRoot, path: record.path }]))
      if (mine !== generation) return { state: 'refused', code: 'artifact-superseded' }
      if (!rendered.ok) return fail(rendered.code === 'bridge-file-not-found' ? 'artifact-source-absent' : rendered.code, true)
      const data = isRecord(rendered.result) && typeof rendered.result.data === 'string' ? rendered.result.data : null
      const version = isRecord(rendered.result) && typeof rendered.result.version === 'string' ? rendered.result.version : null
      if (data === null || version !== record.version) return fail('artifact-version-changed', true)
      if (isRecord(rendered.result) && Array.isArray(rendered.result.missingFonts)) {
        previewMissingFonts = rendered.result.missingFonts.filter((family): family is string => typeof family === 'string')
      }
      load = { kind: 'pdf', data }
    } else if (record.kind === 'image') {
      const read = await callAnswer(() => deps.callBridge('workspaceFiles/readAll', [{ workspaceRoot: record.workspaceRoot, path: record.path }]))
      if (mine !== generation) return { state: 'refused', code: 'artifact-superseded' }
      if (!read.ok) return fail(read.code === 'bridge-file-too-large' ? 'artifact-too-large' : read.code, read.code === 'bridge-file-too-large')
      const data = isRecord(read.result) && typeof read.result.data === 'string' ? read.result.data : null
      const bytes = isRecord(read.result) && typeof read.result.bytes === 'number' ? read.result.bytes : record.bytes
      const version = isRecord(read.result) && typeof read.result.version === 'string' ? read.result.version : null
      if (data === null || version !== record.version) return fail('artifact-version-changed', true)
      const extension = record.name.slice(record.name.lastIndexOf('.') + 1).toLowerCase()
      load = { kind: 'document', body: buildImageDocument({ name: record.name, mime: IMAGE_MIME[extension] ?? 'application/octet-stream', data, bytes: bytes ?? 0 }) }
    } else if (record.kind === 'pdf') {
      const read = await callAnswer(() => deps.callBridge('workspaceFiles/readAll', [{ workspaceRoot: record.workspaceRoot, path: record.path }]))
      if (mine !== generation) return { state: 'refused', code: 'artifact-superseded' }
      if (!read.ok) return fail(read.code === 'bridge-file-too-large' ? 'artifact-too-large' : read.code, read.code === 'bridge-file-too-large')
      const data = isRecord(read.result) && typeof read.result.data === 'string' ? read.result.data : null
      const version = isRecord(read.result) && typeof read.result.version === 'string' ? read.result.version : null
      if (data === null || version !== record.version) return fail('artifact-version-changed', true)
      load = { kind: 'pdf', data }
    } else if (record.kind === 'html') {
      const read = await callAnswer(() => deps.callBridge('workspaceFiles/readAll', [{ workspaceRoot: record.workspaceRoot, path: record.path }]))
      if (mine !== generation) return { state: 'refused', code: 'artifact-superseded' }
      if (!read.ok) return fail(read.code === 'bridge-file-too-large' ? 'artifact-too-large' : read.code, read.code === 'bridge-file-too-large')
      const data = isRecord(read.result) && typeof read.result.data === 'string' ? read.result.data : null
      const version = isRecord(read.result) && typeof read.result.version === 'string' ? read.result.version : null
      if (data === null || version !== record.version) return fail('artifact-version-changed', true)
      // Offline interactive (design ADR-0001): the artifact's own page runs in the non-privileged
      // container; it reaches no network, no local file, no host capability.
      load = { kind: 'artifact-html', body: Buffer.from(data, 'base64').toString('utf8') }
    } else if (record.kind === 'csv') {
      // Ticket 016: the row cap is requested from the reader (+1 line, so `eof` shows the cut);
      // rows/columns/cells beyond the measured caps are counted cuts, never silent drops.
      const read = await callAnswer(() => deps.callBridge('workspaceFiles/read', [{
        workspaceRoot: record.workspaceRoot,
        path: record.path,
        range: { limit: CSV_PREVIEW_CAPS.maxRows + 1 },
      }]))
      if (mine !== generation) return { state: 'refused', code: 'artifact-superseded' }
      if (!read.ok) return fail(read.code === 'bridge-file-too-large' ? 'artifact-too-large' : read.code, read.code === 'bridge-file-too-large')
      const text = isRecord(read.result) && typeof read.result.text === 'string' ? read.result.text : null
      const version = isRecord(read.result) && typeof read.result.version === 'string' ? read.result.version : null
      if (text === null || version !== record.version) return fail('artifact-version-changed', true)
      const eof = isRecord(read.result) && read.result.eof === true
      const parsed = parseCsv(text, record.name.toLowerCase().endsWith('.tsv') ? '\t' : ',')
      if (parsed.state === 'parse-failed') return fail('artifact-csv-parse-failed', false)
      load = {
        kind: 'document',
        body: parsed.state === 'empty'
          ? buildCsvEmptyDocument({ name: record.name, bytes: record.bytes })
          : buildCsvDocument({ name: record.name, bytes: record.bytes, parsed, eof }),
      }
    } else {
      const read = await callAnswer(() => deps.callBridge('workspaceFiles/read', [{ workspaceRoot: record.workspaceRoot, path: record.path }]))
      if (mine !== generation) return { state: 'refused', code: 'artifact-superseded' }
      if (!read.ok) {
        return fail(read.code === 'bridge-file-too-large' ? 'artifact-too-large'
          : read.code === 'bridge-file-not-text' ? 'artifact-not-text'
            : read.code, read.code === 'bridge-file-too-large')
      }
      const text = isRecord(read.result) && typeof read.result.text === 'string' ? read.result.text : null
      const version = isRecord(read.result) && typeof read.result.version === 'string' ? read.result.version : null
      if (text === null || version !== record.version) return fail('artifact-version-changed', true)
      const lines = isRecord(read.result) && typeof read.result.lines === 'number' ? read.result.lines : 0
      const eof = isRecord(read.result) && read.result.eof === true
      load = { kind: 'document', body: buildTextDocument({ name: record.name, kind: record.kind, text, lines, eof, bytes: record.bytes }) }
    }
    // 3) The container exists only from here on, and only for an open that got this far.
    if (container === null) {
      const created = deps.createContainer()
      if ('failed' in created) return fail(created.failed, true)
      container = created
    }
    try {
      await container.load(load)
    } catch (error) {
      if (mine !== generation) return { state: 'refused', code: 'artifact-superseded' }
      const code = isRecord(error) && typeof error.code === 'string' ? error.code : 'artifact-load-failed'
      return fail(code, true)
    }
    if (mine !== generation) return { state: 'refused', code: 'artifact-superseded' }
    lastFailed = null
    lastLoad = load
    state = { state: 'ready', artifactId: record.artifactId, name: record.name, kind: record.kind, version: record.version, expanded: false, window: false, ...(previewMissingFonts.length > 0 ? { missingFonts: previewMissingFonts } : {}) }
    return { state: 'opened', preview: state }
  }

  return {
    open: openRecord,
    close() {
      // Bump the generation first: whatever is in flight from here on is a late result, and a late
      // result must never reopen what the user closed (US-036). Then release the containers — the
      // separate window (044) shows the panel's document, so one close releases both.
      generation += 1
      lastFailed = null
      lastLoad = null
      container?.destroy()
      container = null
      windowContainer?.destroy() // separate window (044) shares this one close
      windowContainer = null
      state = { state: 'closed' }
      return { state: 'closed' }
    },
    retry() {
      if (state.state !== 'failed' || lastFailed === null) return Promise.resolve({ state: 'refused', code: 'artifact-not-failed' })
      // Same record, same version — retry re-reads it; it never advances and never regenerates.
      return openRecord(lastFailed)
    },
    failedScope() {
      if (state.state !== 'failed' || lastFailed === null) return undefined
      return {
        artifactId: lastFailed.artifactId,
        matterRef: lastFailed.matterRef,
        workspaceRoot: lastFailed.workspaceRoot,
      }
    },
    setExpanded(on) {
      if (state.state !== 'ready') return { state: 'refused', code: 'artifact-preview-not-open' }
      // Layout only: the SAME document moves between panel and full view. No reload, no read.
      state = { ...state, expanded: on }
      container?.setExpanded?.(on)
      return { state: 'ok', preview: state }
    },
    async openWindow() {
      // US-205: the separate window opens ONLY on this explicit action over an already-open
      // preview — a card render, boot or the panel open never creates it.
      if (state.state !== 'ready' || lastLoad === null) return { state: 'refused', code: 'artifact-preview-not-open' }
      if (state.window) return { state: 'opened', preview: state }
      if (deps.createWindowContainer === undefined) return { state: 'refused', code: 'artifact-window-unavailable' }
      const mine = generation
      if (windowContainer === null) {
        const created = deps.createWindowContainer()
        if ('failed' in created) return { state: 'refused', code: created.failed }
        windowContainer = created
      }
      try {
        // The SAME prepared document reference: zero bridge calls, zero generator runs — the two
        // surfaces can never show two authoritative version values.
        await windowContainer.load(lastLoad)
      } catch (error) {
        windowContainer.destroy()
        windowContainer = null
        const code = isRecord(error) && typeof error.code === 'string' ? error.code : 'artifact-window-load-failed'
        return { state: 'refused', code }
      }
      if (mine !== generation || state.state !== 'ready') {
        // A new selection landed while the window was loading: the stale window must never become
        // a second version value — drop it (迟到结果不覆盖当前选择).
        windowContainer.destroy()
        windowContainer = null
        return { state: 'refused', code: 'artifact-superseded' }
      }
      state = { ...state, window: true }
      return { state: 'opened', preview: state }
    },
    closeWindow() {
      // Closing the window returns to the panel layout and touches NOTHING else — the run is not
      // cancellable from here (this module's bridge surface is read-only).
      if (state.state !== 'ready') return { state: 'refused', code: 'artifact-preview-not-open' }
      if (!state.window) return { state: 'refused', code: 'artifact-window-not-open' }
      windowContainer?.destroy()
      windowContainer = null
      state = { ...state, window: false }
      return { state: 'closed', preview: state }
    },
    state: () => state,
  }
}
