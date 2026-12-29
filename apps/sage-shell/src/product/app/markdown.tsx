import { memo, useMemo, useState, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import HighlightJs from 'highlight.js/lib/core'
import type { Emitter, HighlightResult, HLJSOptions, LanguageFn } from 'highlight.js'
import { toText } from 'hast-util-to-text'
import { visit } from 'unist-util-visit'
import type { Element, ElementContent, Root } from 'hast'
import { Icon } from './desktop/ui/icons.js'
import { parseMermaidDiagram, type MermaidDiagramLayout } from '../../base/mermaid-svg.js'
import {
  DeliverableFileCapsule,
  EditableDeliverableDraftCard,
  ExpertRelayHairline,
  InlineCitationFootnote,
  MultimodalChartCard,
  MultimodalCodeBlock,
  MultimodalDataTable,
  ProactiveClarificationCard,
  ToolCallPill,
  VisualAnnotationStage,
  type ClarificationCardData,
  type EditableDraftData,
  type ExpertRelayData,
  type InlineCitationMeta,
  type MultimodalChartData,
  type MultimodalTableData,
  type VisualAnnotationStageData,
} from './desktop/session/multimodal/index.js'
// T7: `rehype-highlight` is the maintained plugin for this job, but it imports `common` from
// lowlight — whose index re-exports `all` (~190 grammars, >1 MB of bundle input) and declares
// no `sideEffects`, so the inlined-bundle byte budget cannot carry it. The plugin below keeps
// the same hast-in/hast-out shape over highlight.js core and registers only the mainstream
// grammars a chat session actually carries.
import bash from 'highlight.js/lib/languages/bash'
import diff from 'highlight.js/lib/languages/diff'
import ini from 'highlight.js/lib/languages/ini'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import markdownLang from 'highlight.js/lib/languages/markdown'
import plaintext from 'highlight.js/lib/languages/plaintext'
import python from 'highlight.js/lib/languages/python'
import pythonRepl from 'highlight.js/lib/languages/python-repl'
import shell from 'highlight.js/lib/languages/shell'
import sql from 'highlight.js/lib/languages/sql'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'

const HL_LANGUAGES: Readonly<Record<string, LanguageFn>> = {
  bash, diff, ini, javascript, json, markdown: markdownLang,
  plaintext, python, 'python-repl': pythonRepl, shell, sql, typescript, xml, yaml,
}

/** Hast-building emitter in the shape highlight.js's `__emitter` hook expects — the same
 *  strategy as lowlight's HastEmitter: scope hooks push/pop `<span class="hljs-*">` nodes into
 *  `root`, so the result is an element tree, never an HTML string. */
class HastEmitter implements Emitter {
  readonly root: Root = { type: 'root', children: [] }
  private readonly stack: Array<Root | Element> = [this.root]
  constructor(private readonly options: Readonly<Partial<HLJSOptions>>) {}
  addText(value: string): void {
    if (value === '') return
    const current = this.stack[this.stack.length - 1]!
    const tail = current.children[current.children.length - 1]
    if (tail !== undefined && tail.type === 'text') tail.value += value
    else current.children.push({ type: 'text', value })
  }
  startScope(rawName: string): void { this.openNode(rawName) }
  endScope(): void { this.closeNode() }
  __addSublanguage(other: Emitter, name: string): void {
    const current = this.stack[this.stack.length - 1]!
    const results = (other as HastEmitter).root.children as ElementContent[]
    if (name !== '') {
      current.children.push({ type: 'element', tagName: 'span', properties: { className: [name] }, children: results as ElementContent[] })
    } else {
      current.children.push(...results)
    }
  }
  private openNode(name: string): void {
    // First class gets the prefix; later classes get a repeated underscore suffix
    // (highlight.js 51806aa / lowlight#43).
    const className = name.split('.').map((part, i) => i === 0 ? `${this.options.classPrefix ?? 'hljs-'}${part}` : `${part}${'_'.repeat(i)}`)
    const child: Element = { type: 'element', tagName: 'span', properties: { className }, children: [] }
    this.stack[this.stack.length - 1]!.children.push(child)
    this.stack.push(child)
  }
  private closeNode(): void { this.stack.pop() }
  finalize(): void {}
  toHTML(): string { return '' }
}

// Lazy highlight.js initialization: avoid compiling 14 language RegExp grammars eagerly at app boot.
let hlInstance: ReturnType<typeof HighlightJs.newInstance> | null = null
const registeredLanguages = new Set<string>()
const HL_ALIASES: Readonly<Record<string, string>> = {
  js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript',
  sh: 'bash', zsh: 'bash', yml: 'yaml', md: 'markdown', py: 'python',
  html: 'xml', svg: 'xml', liquid: 'xml', toml: 'ini', excel: 'ini', formula: 'ini', text: 'plaintext', txt: 'plaintext',
}

function resolveHighlighter(lang: string): { readonly hl: ReturnType<typeof HighlightJs.newInstance>; readonly resolved: string } | null {
  const key = lang.toLowerCase()
  const canonical = Object.hasOwn(HL_LANGUAGES, key)
    ? key
    : (Object.hasOwn(HL_ALIASES, key) ? HL_ALIASES[key]! : null)
  if (canonical === null) return null
  if (hlInstance === null) {
    hlInstance = HighlightJs.newInstance()
    hlInstance.configure({ __emitter: HastEmitter, classPrefix: 'hljs-' })
  }
  if (!registeredLanguages.has(canonical)) {
    const grammar = HL_LANGUAGES[canonical]
    if (grammar === undefined) return null
    hlInstance.registerLanguage(canonical, grammar)
    registeredLanguages.add(canonical)
  }
  return { hl: hlInstance, resolved: canonical }
}

/** The rehype step: `pre > code` with a `language-*` class gets its children replaced by the
 *  highlighted element tree. Auto-detection is never attempted — a fence with no language, an
 *  unregistered language, or a broken grammar keeps its plain code. */
function rehypeSageHighlight(): (tree: Root) => void {
  return (tree: Root): void => {
    visit(tree, 'element', (node: Element, _index, parent) => {
      if (node.tagName !== 'code' || parent === null || parent === undefined
        || parent.type !== 'element' || parent.tagName !== 'pre') return
      const className = node.properties?.className
      const langClass = Array.isArray(className)
        ? className.find((entry): entry is string => typeof entry === 'string' && entry.startsWith('language-'))
        : undefined
      const lang = langClass === undefined ? '' : langClass.slice('language-'.length)
      if (lang === '') return
      const resolved = resolveHighlighter(lang)
      if (resolved === null) return
      let children: ElementContent[]
      try {
        const result = resolved.hl.highlight(toText(node, { whitespace: 'pre' }), { ignoreIllegals: true, language: resolved.resolved }) as HighlightResult & { _emitter: HastEmitter }
        if (result.errorRaised !== undefined) return
        children = result._emitter.root.children as ElementContent[]
      } catch {
        return
      }
      node.children = children
      node.properties = { ...node.properties, className: ['hljs', `language-${lang}`] }
    })
  }
}

/** UI-T14 (T-W3-01): model-authored actionable links are cut at the AST stage.
 *
 *  A reply may write `[一键改价](app://exec)` or `javascript:…`; main owns the one controlled
 *  external-link path and would refuse the scheme, but the renderer must not even propose a
 *  clickable surface. Only document schemes survive as links: everything with an explicit
 *  non-http(s) scheme becomes inert text plus a visible circuit-breaker note. Relative links
 *  (`#anchor`, `./doc`) carry no scheme and keep their existing controlled handling. */
interface MdastLinkNode {
  type: string
  url?: string
  title?: string | null
  children?: MdastLinkNode[]
  value?: string
  data?: Record<string, unknown>
}

const EXPLICIT_SCHEME = /^([a-z][a-z0-9+.-]*):/iu
const DOCUMENT_SCHEMES = new Set(['http', 'https', 'mailto'])

function walkActionLinks(node: MdastLinkNode): void {
  const url = typeof node.url === 'string' ? node.url.trim() : ''
  if (node.type === 'link' && url !== '') {
    const match = EXPLICIT_SCHEME.exec(url)
    const scheme = match?.[1]?.toLowerCase()
    if (scheme !== undefined && !DOCUMENT_SCHEMES.has(scheme)) {
      // hName/hProperties turn the mdast link into a plain `span` in the hast tree: no href,
      // no handler, no navigation proposal — and the degradation is visible, not silent.
      node.url = ''
      delete node.title
      node.data = {
        ...(node.data ?? {}),
        hName: 'span',
        hProperties: {
          className: ['md-link-blocked'],
          'data-action-link-blocked': scheme,
          title: '操作链接已熔断，请使用受控行动按钮',
        },
      }
      node.children = [...(node.children ?? []), { type: 'text', value: '（操作链接已熔断）' }]
    }
  }
  for (const child of node.children ?? []) walkActionLinks(child)
}

function remarkActionLinkCircuitBreaker(): (tree: unknown) => void {
  return (tree: unknown): void => {
    if (tree === null || typeof tree !== 'object') return
    walkActionLinks(tree as MdastLinkNode)
  }
}

/** Batch C / T11: one external citation a paragraph actually linked. */
interface CiteRef {
  readonly url: string
  readonly label: string
}

function collectCiteLinks(node: Root | Element, out: CiteRef[]): void {
  for (const child of node.children) {
    if (child.type !== 'element') continue
    const href = child.properties?.href
    if (child.tagName === 'a' && typeof href === 'string' && /^https?:\/\//u.test(href)) {
      const label = toText(child).trim()
      out.push({ url: href, label: (label === '' ? href : label).slice(0, 80) })
      continue
    }
    collectCiteLinks(child, out)
  }
}

/** Batch C / T11: paragraph-aligned citations. After every top-level block that linked an
 *  external source, insert a `cite-strip` element carrying that block's links with a stable
 *  document-order number (first-seen order — the same URL keeps its number across blocks).
 *  This is the alignment the flat tail chip row cannot express: a citation sits beneath the
 *  paragraph that cited it. */
function rehypeCitations(initialOrder?: ReadonlyArray<readonly [string, number]>): (tree: Root) => void {
  return (tree: Root): void => {
    const order = new Map<string, number>(initialOrder ?? [])
    const children: Root['children'] = []
    for (const child of tree.children) {
      children.push(child)
      if (child.type !== 'element') continue
      if (child.tagName !== 'p' && child.tagName !== 'blockquote' && child.tagName !== 'ul' && child.tagName !== 'ol') continue
      const links: CiteRef[] = []
      collectCiteLinks(child, links)
      if (links.length === 0) continue
      const seen = new Set<string>()
      const cites: { readonly n: number, readonly url: string, readonly label: string }[] = []
      for (const link of links) {
        if (seen.has(link.url)) continue
        seen.add(link.url)
        let n = order.get(link.url)
        if (n === undefined) { n = order.size + 1; order.set(link.url, n) }
        cites.push({ n, url: link.url, label: link.label })
      }
      children.push({
        type: 'element',
        tagName: 'cite-strip',
        properties: { 'data-cites': JSON.stringify(cites) },
        children: [],
      })
    }
    tree.children = children
  }
}

export function normalizeCiteUrl(raw: string): string {
  const trimmed = raw.trim()
  try {
    const u = new URL(trimmed)
    const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/u, '') : u.pathname
    return `${u.protocol.toLowerCase()}//${u.host.toLowerCase()}${path}${u.search}`
  } catch {
    return trimmed.replace(/\/+$/u, '')
  }
}

/** The inserted strip: numbered chips beside the paragraph, same controlled external path as
 *  `a` — main owns the scheme allowlist either way. When `verifiedUrls` is non-empty, labels
 *  tool-observed sources as `已核验` and model-only URLs as `模型外链` (UX-W4-1). */
function CiteStrip({ 'data-cites': data, onOpenExternal, verifiedUrls }: {
  readonly 'data-cites'?: string | undefined
  readonly onOpenExternal?: ((url: string) => void) | undefined
  readonly verifiedUrls?: ReadonlySet<string> | undefined
}): ReactNode {
  let cites: readonly { readonly n: number, readonly url: string, readonly label: string }[] = []
  try {
    const parsed: unknown = JSON.parse(typeof data === 'string' ? data : '[]')
    if (Array.isArray(parsed)) {
      cites = parsed.filter((entry): entry is { n: number, url: string, label: string } =>
        typeof entry === 'object' && entry !== null
        && typeof (entry as { n?: unknown }).n === 'number'
        && typeof (entry as { url?: unknown }).url === 'string'
        && typeof (entry as { label?: unknown }).label === 'string')
    }
  } catch {
    cites = []
  }
  if (cites.length === 0) return null
  const classifyTrust = verifiedUrls !== undefined && verifiedUrls.size > 0
  return <div className="md-cites">{cites.map(cite => {
    const trust = classifyTrust
      ? (verifiedUrls.has(normalizeCiteUrl(cite.url)) ? 'verified' : 'unverified')
      : undefined
    const title = trust === 'verified'
      ? `已核验工具来源 · ${cite.url}`
      : trust === 'unverified'
        ? `模型生成外链（请核实） · ${cite.url}`
        : cite.url
    return <button key={cite.n} type="button" className="md-cite-chip" title={title}
      data-cite-trust={trust}
      onClick={onOpenExternal === undefined ? undefined : () => { onOpenExternal(cite.url) }}>
      <Icon name="file" size={12} />[{cite.n}] {cite.label}
      {trust === 'verified'
        ? <span className="md-cite-trust" data-cite-trust="verified">已核验</span>
        : trust === 'unverified'
          ? <span className="md-cite-trust" data-cite-trust="unverified">模型外链</span>
          : null}
    </button>
  })}</div>
}

function extractCodeLanguage(node: ReactNode): string | null {
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = extractCodeLanguage(item)
      if (found !== null) return found
    }
    return null
  }
  if (node !== null && typeof node === 'object' && 'props' in node) {
    const className = (node as { readonly props?: { readonly className?: unknown } }).props?.className
    const classes = Array.isArray(className) ? className.join(' ') : typeof className === 'string' ? className : ''
    const match = /\blanguage-([a-z0-9_+.-]+)/iu.exec(classes)
    return match !== null ? match[1]!.toLowerCase() : null
  }
  return null
}

function extractCodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractCodeText).join('')
  if (node !== null && typeof node === 'object' && 'props' in node) {
    const props = (node as { readonly props?: { readonly children?: ReactNode } }).props
    return extractCodeText(props?.children)
  }
  return ''
}

function arrowHeadPoints(x1: number, y1: number, x2: number, y2: number): string {
  const angle = Math.atan2(y2 - y1, x2 - x1)
  const size = 7
  const p1x = (x2 - size * Math.cos(angle - Math.PI / 6)).toFixed(1)
  const p1y = (y2 - size * Math.sin(angle - Math.PI / 6)).toFixed(1)
  const p2x = (x2 - size * Math.cos(angle + Math.PI / 6)).toFixed(1)
  const p2y = (y2 - size * Math.sin(angle + Math.PI / 6)).toFixed(1)
  return `${x2.toFixed(1)},${y2.toFixed(1)} ${p1x},${p1y} ${p2x},${p2y}`
}

function MermaidDiagramSvg({ layout }: { readonly layout: MermaidDiagramLayout }): ReactNode {
  return <svg
    className="sage-mermaid-svg"
    role="img"
    aria-label={layout.kind === 'flowchart' ? 'Mermaid 流程图' : 'Mermaid 时序图'}
    viewBox={`0 0 ${String(layout.width)} ${String(layout.height)}`}
    style={{ width: '100%', maxWidth: `${String(layout.width)}px`, height: 'auto', display: 'block' }}
  >
    {layout.kind === 'flowchart'
      ? <>
          {layout.edges.map((edge, idx) => <g key={`e-${String(idx)}`}>
            <line
              x1={edge.x1} y1={edge.y1} x2={edge.x2} y2={edge.y2}
              stroke="currentColor" strokeOpacity={0.72} strokeWidth={edge.thick ? 2.2 : 1.4}
              {...(edge.dashed ? { strokeDasharray: '4 3' } : {})}
            />
            <polygon points={arrowHeadPoints(edge.x1, edge.y1, edge.x2, edge.y2)} fill="currentColor" fillOpacity={0.82} />
            {edge.label !== '' ? <text x={edge.labelX} y={edge.labelY} textAnchor="middle" fill="currentColor" fillOpacity={0.85} fontSize={11}>{edge.label}</text> : null}
          </g>)}
          {layout.nodes.map((node) => {
            const cx = node.x + node.width / 2
            const cy = node.y + node.height / 2
            const rx = node.shape === 'circle' || node.shape === 'stadium' ? node.height / 2 : node.shape === 'round' ? 10 : 5
            return <g key={node.id}>
              {node.shape === 'diamond'
                ? <polygon
                    points={`${String(cx)},${String(node.y)} ${String(node.x + node.width)},${String(cy)} ${String(cx)},${String(node.y + node.height)} ${String(node.x)},${String(cy)}`}
                    fill="currentColor" fillOpacity={0.06} stroke="currentColor" strokeOpacity={0.65} strokeWidth={1.4}
                  />
                : <rect
                    x={node.x} y={node.y} width={node.width} height={node.height} rx={rx}
                    fill="currentColor" fillOpacity={0.06} stroke="currentColor" strokeOpacity={0.65} strokeWidth={1.4}
                  />}
              <text x={cx} y={cy + 4} textAnchor="middle" fill="currentColor" fontSize={12} fontWeight={500}>{node.label}</text>
            </g>
          })}
        </>
      : <>
          {layout.participants.map((p) => <g key={p.id}>
            <rect x={p.x - 56} y={20} width={112} height={32} rx={6} fill="currentColor" fillOpacity={0.07} stroke="currentColor" strokeOpacity={0.65} strokeWidth={1.4} />
            <text x={p.x} y={40} textAnchor="middle" fill="currentColor" fontSize={12} fontWeight={600}>{p.label}</text>
            <line x1={p.x} y1={52} x2={p.x} y2={layout.lifelineBottomY} stroke="currentColor" strokeOpacity={0.35} strokeDasharray="4 3" />
          </g>)}
          {layout.items.map((item, idx) => item.kind === 'message'
            ? <g key={`m-${String(idx)}`}>
                <line x1={item.x1} y1={item.y} x2={item.x2} y2={item.y} stroke="currentColor" strokeOpacity={0.8} strokeWidth={1.4} {...(item.dashed ? { strokeDasharray: '4 3' } : {})} />
                <polygon points={arrowHeadPoints(item.x1, item.y, item.x2, item.y)} fill="currentColor" />
                {item.label !== '' ? <text x={Math.round((item.x1 + item.x2) / 2)} y={item.y - 6} textAnchor="middle" fill="currentColor" fontSize={11}>{item.label}</text> : null}
              </g>
            : <g key={`n-${String(idx)}`}>
                <rect x={item.x} y={item.y} width={item.width} height={24} rx={4} fill="currentColor" fillOpacity={0.08} stroke="currentColor" strokeOpacity={0.45} />
                <text x={item.x + item.width / 2} y={item.y + 16} textAnchor="middle" fill="currentColor" fontSize={11}>{item.text}</text>
              </g>)}
        </>}
  </svg>
}

const SAGE_FENCE_LANGS = new Set([
  'sage-chart',
  'sage-table',
  'sage-inline',
  'sage-visual',
  'sage-clarify',
  'sage-draft',
  'sage-relay',
])

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function renderInlineRichEntry(entry: unknown, key: number, onOpenExternal?: (url: string) => void): ReactNode {
  if (!isObj(entry)) return null
  if (entry.kind === 'tool' && typeof entry.label === 'string') {
    const status = entry.status === 'running' || entry.status === 'error' ? entry.status : 'done'
    return <ToolCallPill key={key} label={entry.label} status={status} durationLabel={typeof entry.durationLabel === 'string' ? entry.durationLabel : undefined} detail={typeof entry.detail === 'string' ? entry.detail : undefined} />
  }
  if (entry.kind === 'file' && typeof entry.name === 'string' && typeof entry.sizeLabel === 'string') {
    return <DeliverableFileCapsule key={key} name={entry.name} sizeLabel={entry.sizeLabel} kindLabel={typeof entry.kindLabel === 'string' ? entry.kindLabel : undefined} previewSummary={typeof entry.previewSummary === 'string' ? entry.previewSummary : undefined} />
  }
  if (entry.kind === 'citation' && typeof entry.index === 'number' && typeof entry.title === 'string' && typeof entry.excerpt === 'string') {
    return <InlineCitationFootnote key={key} citation={{ index: entry.index, title: entry.title, excerpt: entry.excerpt, verified: typeof entry.verified === 'boolean' ? entry.verified : undefined, url: typeof entry.url === 'string' ? entry.url : undefined }} onOpenExternal={onOpenExternal} />
  }
  return null
}

function tryRenderSageFence(lang: string | null, rawCode: string, onOpenExternal?: (url: string) => void): ReactNode | null {
  if (lang === null || !SAGE_FENCE_LANGS.has(lang)) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(rawCode)
  } catch {
    return null
  }
  if (!isObj(parsed)) return null
  if (lang === 'sage-chart') {
    if (parsed.kind === 'line' && Array.isArray(parsed.points) && typeof parsed.title === 'string') {
      return <MultimodalChartCard data={parsed as unknown as MultimodalChartData} />
    }
    if (parsed.kind === 'waterfall' && Array.isArray(parsed.steps) && typeof parsed.title === 'string') {
      return <MultimodalChartCard data={parsed as unknown as MultimodalChartData} />
    }
    return null
  }
  if (lang === 'sage-table') {
    if (Array.isArray(parsed.columns) && Array.isArray(parsed.rows)) {
      return <MultimodalDataTable data={parsed as unknown as MultimodalTableData} />
    }
    return null
  }
  if (lang === 'sage-visual') {
    if (typeof parsed.title === 'string' && Array.isArray(parsed.boxes)) {
      return <VisualAnnotationStage data={parsed as unknown as VisualAnnotationStageData} />
    }
    return null
  }
  if (lang === 'sage-clarify') {
    if (typeof parsed.title === 'string' && Array.isArray(parsed.fields)) {
      return <ProactiveClarificationCard data={parsed as unknown as ClarificationCardData} />
    }
    return null
  }
  if (lang === 'sage-draft') {
    if (typeof parsed.title === 'string' && typeof parsed.initialText === 'string') {
      return <EditableDeliverableDraftCard data={parsed as unknown as EditableDraftData} />
    }
    return null
  }
  if (lang === 'sage-relay') {
    if (typeof parsed.fromSeal === 'string' && typeof parsed.fromName === 'string' && typeof parsed.toSeal === 'string' && typeof parsed.toName === 'string') {
      return <ExpertRelayHairline data={parsed as unknown as ExpertRelayData} />
    }
    return null
  }
  if (lang === 'sage-inline') {
    const items = Array.isArray(parsed.items) ? parsed.items : [parsed]
    const nodes = items.map((entry, idx) => renderInlineRichEntry(entry, idx, onOpenExternal)).filter((n) => n !== null)
    return nodes.length > 0 ? <div className="mm-inline-row">{nodes}</div> : null
  }
  return null
}

function CodeBlockPre({ children, onOpenExternal }: { readonly children?: ReactNode; readonly onOpenExternal?: ((url: string) => void) | undefined }): ReactNode {
  const [showSource, setShowSource] = useState(false)
  const lang = extractCodeLanguage(children)
  const rawCode = extractCodeText(children).replace(/\n$/u, '')
  const sageNode = useMemo(() => tryRenderSageFence(lang, rawCode, onOpenExternal), [lang, rawCode, onOpenExternal])
  const mermaidLayout = useMemo(() => (lang === 'mermaid' ? parseMermaidDiagram(rawCode) : null), [lang, rawCode])
  if (sageNode !== null) return sageNode
  return <MultimodalCodeBlock
    code={rawCode}
    lang={lang}
    extraHeader={mermaidLayout !== null
      ? <button type="button" className="text-button md-copy-btn" aria-label={showSource ? '渲染图表' : '查看源码'}
          onClick={() => setShowSource((v) => !v)}>{showSource ? '渲染图表' : '查看源码'}</button>
      : undefined}
    renderCopyButton={(state, onClick) => (
      <button type="button" className="text-button md-copy-btn" aria-label="复制代码" data-copy-state={state} onClick={onClick}>
        {state === 'copied' ? '✓ 已复制' : state === 'failed' ? '复制失败' : '复制'}
      </button>
    )}
    bodyOverride={mermaidLayout !== null && !showSource
      ? <div className="md-mermaid-wrap"><MermaidDiagramSvg layout={mermaidLayout} /></div>
      : undefined}
  >{children}</MultimodalCodeBlock>
}

const FOOTNOTE_DEF_RE = /^\[\^([A-Za-z0-9_-]+)\]:\s*(.+)$/gmu
const INLINE_CITE_RE = /(\[\^([A-Za-z0-9_-]+)\]|\[cite:([A-Za-z0-9_-]+)\])/gu

function parseFootnoteMeta(id: string, body: string, fallbackIndex: number): InlineCitationMeta {
  const parts = body.split('|').map((s) => s.trim())
  const num = /^\d+$/u.test(id) ? Number(id) : fallbackIndex
  if (parts.length >= 2) {
    const urlPart = parts[2]
    const validUrl = urlPart !== undefined && /^https?:\/\//u.test(urlPart) ? urlPart : undefined
    return {
      index: num,
      title: parts[0] || `来源 ${String(num)}`,
      excerpt: parts[1] || body,
      verified: parts[3] === 'unverified' ? false : true,
      url: validUrl,
    }
  }
  return { index: num, title: `引用来源 ${String(num)}`, excerpt: body.trim(), verified: true }
}

function extractInlineFootnotes(text: string): ReadonlyMap<string, InlineCitationMeta> {
  const map = new Map<string, InlineCitationMeta>()
  if (!text.includes('[^')) return map
  let seq = 1
  for (const match of text.matchAll(FOOTNOTE_DEF_RE)) {
    const id = match[1]
    const body = match[2]
    if (id === undefined || body === undefined) continue
    map.set(id, parseFootnoteMeta(id, body, seq))
    seq += 1
  }
  return map
}

function transformInlineFootnotes(node: MdastLinkNode): void {
  if (node.type === 'code' || node.type === 'inlineCode') return
  const children = node.children
  if (!Array.isArray(children) || children.length === 0) return
  const next: MdastLinkNode[] = []
  for (const child of children) {
    if (child.type === 'footnoteReference') {
      const id = String((child as unknown as { identifier?: unknown }).identifier ?? '')
      if (id !== '') {
        next.push({
          type: 'html',
          data: { hName: 'mm-footnote', hProperties: { 'data-ref': id } },
        })
        continue
      }
    }
    if (child.type === 'text' && typeof child.value === 'string' && (child.value.includes('[^') || child.value.includes('[cite:'))) {
      let last = 0
      const value = child.value
      for (const m of value.matchAll(INLINE_CITE_RE)) {
        const idx = m.index ?? 0
        if (idx > last) next.push({ type: 'text', value: value.slice(last, idx) })
        const refId = m[2] ?? m[3] ?? ''
        next.push({
          type: 'html',
          data: { hName: 'mm-footnote', hProperties: { 'data-ref': refId } },
        })
        last = idx + m[0].length
      }
      if (last < value.length) next.push({ type: 'text', value: value.slice(last) })
      continue
    }
    transformInlineFootnotes(child)
    next.push(child)
  }
  node.children = next
}

function remarkInlineFootnotes(): (tree: unknown) => void {
  return (tree: unknown): void => {
    if (tree === null || typeof tree !== 'object') return
    transformInlineFootnotes(tree as MdastLinkNode)
  }
}

/** ADR-0299: one markdown renderer for assistant text — the durable reply and the live stream
 *  share it, so a heading or list renders identically whether it is still arriving or finished.
 *  Raw HTML is never rendered (react-markdown escapes it by default).
 *
 *  Links are buttons, not anchors: main owns the one controlled external-link path, and it also
 *  owns the scheme allowlist. Rendering a real `<a href>` would let the renderer propose a
 *  navigation main never admitted, so the click goes through `onOpenExternal` and the answer is
 *  reported back to the caller. When no handler is supplied the link stays inert text. */
const REMARK_PLUGINS = [remarkGfm, remarkActionLinkCircuitBreaker, remarkInlineFootnotes]
const REHYPE_PLUGINS = [rehypeSageHighlight, rehypeCitations]

type MarkdownComponents = Components & {
  'cite-strip': (props: { readonly 'data-cites'?: string | undefined }) => ReactNode
  'mm-footnote': (props: { readonly 'data-ref'?: string | undefined }) => ReactNode
}

const BLOCK_EXTERNAL_URL_RE = /\]\((https?:\/\/[^\s)]+)\)|<(https?:\/\/[^>\s]+)>|(?:^|[\s(])(https?:\/\/[^\s<>()'"`]+)/gu

function stripCodeForUrlScan(block: string): string {
  const lines = block.split('\n')
  const out: string[] = []
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0
  for (const line of lines) {
    const trimmed = line.trimStart()
    if (fenceChar === null) {
      const open = /^(`{3,}|~{3,})/u.exec(trimmed)
      if (open !== null) { fenceChar = open[1]![0] as '`' | '~'; fenceLen = open[1]!.length; continue }
      out.push(line.replace(/`[^`]*`/gu, ''))
    } else if (trimmed.startsWith(fenceChar.repeat(fenceLen)) && trimmed.slice(fenceLen).trim() === '') {
      fenceChar = null
      fenceLen = 0
    }
  }
  return out.join('\n')
}

function extractBlockExternalUrls(block: string): readonly string[] {
  if (!block.includes('http://') && !block.includes('https://')) return []
  const cleaned = stripCodeForUrlScan(block)
  const urls: string[] = []
  for (const match of cleaned.matchAll(BLOCK_EXTERNAL_URL_RE)) {
    const raw = match[1] ?? match[2] ?? match[3]?.replace(/[.,;:!?]+$/u, '')
    if (raw !== undefined && raw !== '') urls.push(raw)
  }
  return urls
}

interface MarkdownChunk {
  readonly text: string
  readonly citeSeedKey: string
}

/** Split long markdown replies at top-level blank lines outside fenced code blocks so streaming
 *  updates only re-parse the active trailing block (O(1) per chunk instead of O(N^2)).
 *  Pre-computes per-block citation URL offsets so external links keep global [1]..[N] numbering
 *  without falling back to full-document re-parsing; reference-style definitions still use single-pass. */
function splitStableMarkdownBlocks(text: string): readonly MarkdownChunk[] | null {
  if (text.length <= 400 || /^\[[^\]]+\]:/mu.test(text)) return null
  const lines = text.split('\n')
  const blocks: string[] = []
  let buf: string[] = []
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0
  for (const line of lines) {
    const trimmed = line.trimStart()
    if (fenceChar === null) {
      const open = /^(`{3,}|~{3,})/u.exec(trimmed)
      if (open !== null) { fenceChar = open[1]![0] as '`' | '~'; fenceLen = open[1]!.length }
    } else if (trimmed.startsWith(fenceChar.repeat(fenceLen)) && trimmed.slice(fenceLen).trim() === '') {
      fenceChar = null
      fenceLen = 0
    }
    if (fenceChar === null && line.trim() === '' && buf.length > 0) {
      // Do not split list continuations or indented code blocks.
      const prev = buf[buf.length - 1] ?? ''
      if (!/^\s*(?:[-*+]|\d+\.)\s/u.test(prev)) {
        blocks.push(buf.join('\n'))
        buf = []
        continue
      }
    }
    buf.push(line)
  }
  if (buf.length > 0) blocks.push(buf.join('\n'))
  if (blocks.length <= 1) return null
  const seen = new Map<string, number>()
  return blocks.map((block) => {
    const urls = extractBlockExternalUrls(block)
    const citeSeedKey = urls.length > 0 && seen.size > 0
      ? [...seen.entries()].map(([u, n]) => `${String(n)}\t${u}`).join('\n')
      : ''
    for (const url of urls) {
      if (!seen.has(url)) seen.set(url, seen.size + 1)
    }
    return { text: block, citeSeedKey }
  })
}

const MarkdownBlock = memo(function MarkdownBlock({ text, components, citeSeedKey = '' }: {
  readonly text: string
  readonly components: MarkdownComponents
  readonly citeSeedKey?: string
}): ReactNode {
  const rehypePlugins = useMemo(() => {
    if (citeSeedKey === '') return REHYPE_PLUGINS
    const entries = citeSeedKey.split('\n').map((row): readonly [string, number] => {
      const tab = row.indexOf('\t')
      return [row.slice(tab + 1), Number(row.slice(0, tab))]
    })
    return [rehypeSageHighlight, () => rehypeCitations(entries)]
  }, [citeSeedKey])
  return <ReactMarkdown
    remarkPlugins={REMARK_PLUGINS}
    rehypePlugins={rehypePlugins}
    components={components}
  >{text}</ReactMarkdown>
})

/** Strip complete and unclosed internal `<sage_*>` tags (such as `<sage_internal>`,
 *  `<sage_context_bar>`, `<sage_output_guideline>`) before rendering assistant markdown so
 *  internal markers never leak into visible reply text while preserving normal `< 50` prose. */
function stripInjectedSageTagsFromMarkdown(raw: string): string {
  if (!/<\/?sage_/iu.test(raw)) return raw
  return raw
    .replace(/\n?<sage_([a-z0-9_]+)(?:\s[^>]*)?>[\s\S]*?<\/sage_\1>/giu, '')
    .replace(/\n?<sage_([a-z0-9_]+)(?:\s[^>]*)?>[\s\S]*$/giu, '')
    .replace(/\n?<sage_[a-z0-9_]*(?:\s[^>]*)?$/giu, '')
    .replace(/<\/?sage_[a-z0-9_]+(?:\s[^>]*)?>/giu, '')
}

export const MarkdownText = memo(function MarkdownText({ text, onOpenExternal, verifiedUrls }: {
  readonly text: string
  readonly onOpenExternal?: (url: string) => void
  readonly verifiedUrls?: ReadonlySet<string> | undefined
}): ReactNode {
  const sanitizedText = useMemo(() => stripInjectedSageTagsFromMarkdown(text), [text])
  const footnotes = useMemo(() => extractInlineFootnotes(sanitizedText), [sanitizedText])
  const components = useMemo<MarkdownComponents>(() => ({
    a: ({ children, href }: { readonly children?: ReactNode; readonly href?: string }) => (
      onOpenExternal === undefined || typeof href !== 'string' || href === ''
        ? <span className="md-link">{children}</span>
        : <button type="button" className="md-link md-link-button" onClick={() => { onOpenExternal(href) }}>{children}</button>
    ),
    'cite-strip': (props: { readonly 'data-cites'?: string | undefined }) => <CiteStrip data-cites={props['data-cites']} onOpenExternal={onOpenExternal} verifiedUrls={verifiedUrls} />,
    'mm-footnote': (props: { readonly 'data-ref'?: string | undefined }) => {
      const refId = props['data-ref'] ?? ''
      const fallbackIdx = /^\d+$/u.test(refId) ? Number(refId) : 1
      const meta = footnotes.get(refId) ?? { index: fallbackIdx, title: `引用来源 ${String(fallbackIdx)}`, excerpt: '已随当前段落核验', verified: true }
      return <InlineCitationFootnote citation={meta} onOpenExternal={onOpenExternal} />
    },
    section: ({ children, ...rest }: { readonly children?: ReactNode; readonly 'data-footnotes'?: unknown }) => (
      rest['data-footnotes'] !== undefined ? null : <section {...rest}>{children}</section>
    ),
    table: ({ children }: { readonly children?: ReactNode }) => <div className="md-table-wrap stream-table-frame"><table>{children}</table></div>,
    pre: ({ children }: { readonly children?: ReactNode }) => <CodeBlockPre onOpenExternal={onOpenExternal}>{children}</CodeBlockPre>,
  }) as MarkdownComponents, [footnotes, onOpenExternal, verifiedUrls])

  const blocks = useMemo(() => splitStableMarkdownBlocks(sanitizedText), [sanitizedText])
  if (blocks !== null) {
    return <>{blocks.map((block, index) => <MarkdownBlock key={index} text={block.text} citeSeedKey={block.citeSeedKey} components={components} />)}</>
  }
  return <MarkdownBlock text={sanitizedText} components={components} />
})
