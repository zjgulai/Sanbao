import { useState, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import HighlightJs from 'highlight.js/lib/core'
import type { Emitter, HighlightResult, HLJSOptions, LanguageFn } from 'highlight.js'
import { toText } from 'hast-util-to-text'
import { visit } from 'unist-util-visit'
import type { Element, ElementContent, Root } from 'hast'
import { Icon } from './desktop/ui/icons.js'
// T7: `rehype-highlight` is the maintained plugin for this job, but it imports `common` from
// lowlight — whose index re-exports `all` (~190 grammars, >1 MB of bundle input) and declares
// no `sideEffects`, so the inlined-bundle byte budget cannot carry it. The plugin below keeps
// the same hast-in/hast-out shape over highlight.js core and registers only the mainstream
// grammars a chat session actually carries.
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import diff from 'highlight.js/lib/languages/diff'
import go from 'highlight.js/lib/languages/go'
import ini from 'highlight.js/lib/languages/ini'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import markdownLang from 'highlight.js/lib/languages/markdown'
import php from 'highlight.js/lib/languages/php'
import plaintext from 'highlight.js/lib/languages/plaintext'
import python from 'highlight.js/lib/languages/python'
import pythonRepl from 'highlight.js/lib/languages/python-repl'
import rust from 'highlight.js/lib/languages/rust'
import shell from 'highlight.js/lib/languages/shell'
import sql from 'highlight.js/lib/languages/sql'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'

const HL_LANGUAGES: Readonly<Record<string, LanguageFn>> = {
  bash, c, cpp, csharp, css, diff, go, ini, java, javascript, json, markdown: markdownLang,
  php, plaintext, python, 'python-repl': pythonRepl, rust, shell, sql, typescript, xml, yaml,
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

const hl = HighlightJs.newInstance()
for (const [name, grammar] of Object.entries(HL_LANGUAGES)) hl.registerLanguage(name, grammar)
hl.configure({ __emitter: HastEmitter, classPrefix: 'hljs-' })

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
      if (lang === '' || !hl.getLanguage(lang)) return
      let children: ElementContent[]
      try {
        const result = hl.highlight(toText(node, { whitespace: 'pre' }), { ignoreIllegals: true, language: lang }) as HighlightResult & { _emitter: HastEmitter }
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
function rehypeCitations(): (tree: Root) => void {
  return (tree: Root): void => {
    const order = new Map<string, number>()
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

/** The inserted strip: numbered chips beside the paragraph, same controlled external path as
 *  `a` — main owns the scheme allowlist either way. */
function CiteStrip({ 'data-cites': data, onOpenExternal }: {
  readonly 'data-cites'?: string | undefined
  readonly onOpenExternal?: ((url: string) => void) | undefined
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
  return <div className="md-cites">{cites.map(cite => (
    <button key={cite.n} type="button" className="md-cite-chip" title={cite.url}
      onClick={onOpenExternal === undefined ? undefined : () => { onOpenExternal(cite.url) }}>
      <Icon name="file" size={12} />[{cite.n}] {cite.label}
    </button>
  ))}</div>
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

function CodeBlockPre({ children }: { readonly children?: ReactNode }): ReactNode {
  const [copied, setCopied] = useState(false)
  const lang = extractCodeLanguage(children)
  const rawCode = extractCodeText(children).replace(/\n$/u, '')
  return <div className="md-code-block">
    <div className="md-code-header">
      {lang !== null ? <span className="md-code-lang">{lang}</span> : null}
      <button type="button" className="text-button md-copy-btn" aria-label="复制代码"
        onClick={() => {
          if (typeof navigator !== 'undefined' && navigator.clipboard !== undefined) {
            void navigator.clipboard.writeText(rawCode).then(() => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }).catch(() => {})
          }
        }}>{copied ? '已复制' : '复制代码'}</button>
    </div>
    <pre>{children}</pre>
  </div>
}

/** ADR-0299: one markdown renderer for assistant text — the durable reply and the live stream
 *  share it, so a heading or list renders identically whether it is still arriving or finished.
 *  Raw HTML is never rendered (react-markdown escapes it by default).
 *
 *  Links are buttons, not anchors: main owns the one controlled external-link path, and it also
 *  owns the scheme allowlist. Rendering a real `<a href>` would let the renderer propose a
 *  navigation main never admitted, so the click goes through `onOpenExternal` and the answer is
 *  reported back to the caller. When no handler is supplied the link stays inert text. */
export function MarkdownText({ text, onOpenExternal }: {
  readonly text: string
  readonly onOpenExternal?: (url: string) => void
}): ReactNode {
  return <ReactMarkdown
    remarkPlugins={[remarkGfm]}
    // T7: fenced code blocks get hljs token spans (registered languages only — no
    // auto-detection, so a code fence never invents a language claim). The `pre` override
    // below still wraps the result, so copy keeps the raw text.
    // T11: `rehypeCitations` must run after highlight (order is irrelevant between them, but it
    // only inspects top-level blocks — no code path inside `pre` can introduce a link).
    rehypePlugins={[rehypeSageHighlight, rehypeCitations]}
    components={{
      a: ({ children, href }) => (onOpenExternal === undefined || typeof href !== 'string' || href === ''
        ? <span className="md-link">{children}</span>
        : <button type="button" className="md-link md-link-button" onClick={() => { onOpenExternal(href) }}>{children}</button>),
      'cite-strip': (props: { readonly 'data-cites'?: string | undefined }) => <CiteStrip data-cites={props['data-cites']} onOpenExternal={onOpenExternal} />,
      table: ({ children }) => <div className="md-table-wrap"><table>{children}</table></div>,
      pre: ({ children }) => <CodeBlockPre>{children}</CodeBlockPre>,
    } as Components & Record<'cite-strip', (props: { readonly 'data-cites'?: string | undefined }) => ReactNode>}
  >{text}</ReactMarkdown>
}
