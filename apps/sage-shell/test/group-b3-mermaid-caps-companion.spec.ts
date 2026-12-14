/** @vitest-environment jsdom */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { parseMermaidDiagram, renderMermaidSvgString } from '../src/base/mermaid-svg.js'
import { renderSafeMarkdownHtml } from '../src/main/matter/artifact-preview.js'
import { createArtifacts } from '../src/main/matter/artifacts.js'
import { handleCommerceMcpMessageAsync } from '../src/main/commerce-mcp-server.js'
import { fetchSanitizedPublicWebExcerpt, validateOperatorHttpsUrl } from '../src/main/shell/companion-url-guard.js'
import { MarkdownText } from '../src/product/app/markdown.js'
import { classifyMcpToolClass } from '../src/base/mcp-tool-classifier.js'

describe('Group B3: Offline SVG Mermaid, lifted caps & SSRF-hardened web extract', () => {
  it('renders offline SVG Mermaid flowcharts & sequence diagrams with strict XML escaping and clean unsupported fallback', () => {
    const unlabeled = parseMermaidDiagram('flowchart TD\nA[成本核算] --> B[广告投放]\nB-->C["净利 ($12.40)"]')
    expect(unlabeled?.kind).toBe('flowchart')
    if (unlabeled?.kind === 'flowchart') {
      expect(unlabeled.nodes).toHaveLength(3)
      expect(unlabeled.edges).toHaveLength(2)
      expect(unlabeled.nodes[0]?.label).toBe('成本核算')
    }

    const unicodeFlow = parseMermaidDiagram('flowchart LR\n选品["选品调研"] --> 定价["售价核算"]')
    expect(unicodeFlow?.kind).toBe('flowchart')
    if (unicodeFlow?.kind === 'flowchart') {
      expect(unicodeFlow.nodes).toHaveLength(2)
      expect(unicodeFlow.edges).toHaveLength(1)
    }

    const flowSvg = renderMermaidSvgString('flowchart TD\nA[选品诊断 <script>] -->|利润率达标| B(上架备货)\nB -.-> C{合规审校}')
    expect(flowSvg).not.toBeNull()
    expect(flowSvg).toContain('<svg class="sage-mermaid-svg"')
    expect(flowSvg).toContain('选品诊断 &lt;script&gt;')
    expect(flowSvg).not.toContain('<script>')
    expect(flowSvg).toContain('利润率达标')

    const seq = parseMermaidDiagram('sequenceDiagram\nparticipant U as 卖家\nparticipant S as Sage工作台\nU->>S: 上传清单\nNote over S: 执行合规核算\nS-->>U: 返回风险矩阵')
    expect(seq?.kind).toBe('sequence')
    if (seq?.kind === 'sequence') {
      expect(seq.participants).toHaveLength(2)
      expect(seq.items.length).toBeGreaterThanOrEqual(3)
    }

    expect(parseMermaidDiagram('pie title Unsupported\n"A": 50')).toBeNull()

    const previewHtml = renderSafeMarkdownHtml('```mermaid\ngraph LR\nStart[开始] --> Done[完成]\n```')
    expect(previewHtml).toContain('<figure class="md-mermaid"><svg class="sage-mermaid-svg"')

    // React renderer mounts pure SVG without dangerouslySetInnerHTML
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => {
      root.render(createElement(MarkdownText, {
        text: '```mermaid\nflowchart TD\nA[成本核算] --> B[广告投放]\n```',
      }))
    })
    expect(container.querySelector('svg.sage-mermaid-svg')).not.toBeNull()
    act(() => root.unmount())
    container.remove()
  })

  it('tracks more than 32 artifact clues under the lifted 1000-card cap', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-b3-art-'))
    const ws = join(dir, 'ws')
    mkdirSync(join(ws, 'outputs'), { recursive: true })
    try {
      const pathsList = Array.from({ length: 45 }, (_, i) => {
        const p = join(ws, 'outputs', `report-${String(i)}.md`)
        writeFileSync(p, `# Report ${String(i)}\n`)
        return p
      })
      let idSeq = 0
      const store = createArtifacts({
        filePath: join(dir, 'artifacts.json'),
        callBridge: async (ep, payload = []) => {
          if (ep === 'workspaceFiles/stat') {
            const req = payload[0] as { path: string }
            return { ok: true, result: { version: `v-${req.path}`, size: 128 } }
          }
          return { ok: false, code: 'unsupported' }
        },
        streamCall: async (_ep, _payload, onFrame) => {
          onFrame({ kind: 'ready' })
          for (const p of pathsList) {
            onFrame({ kind: 'change', change: { absolutePath: p, version: `v-${p}` } })
          }
          return { ok: true, result: {} }
        },
        now: () => '2026-12-14T00:00:00.000Z',
        nextId: () => `art-${String(++idSeq)}`,
      })

      const observed = await store.observe({ matterRef: 'm-1', workspaceRoot: ws })
      expect(observed.state).toBe('observed')
      expect(store.cardsFor('m-1')).toHaveLength(45)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('enforces strict HTTPS-only SSRF guard on companion_web_extract and classifies tool as readonly', async () => {
    expect(classifyMcpToolClass('mcp__sage_commerce_operators__companion_web_extract')).toBe('readonly')
    expect(validateOperatorHttpsUrl('https://sellercentral.amazon.com/gp/help').ok).toBe(true)
    expect(validateOperatorHttpsUrl('http://127.0.0.1:8080/internal').ok).toBe(false)
    expect(validateOperatorHttpsUrl('http://localhost:3000').ok).toBe(false)
    expect(validateOperatorHttpsUrl('https://169.254.169.254/latest/meta-data').ok).toBe(false)
    expect(validateOperatorHttpsUrl('https://192.168.1.10/admin').ok).toBe(false)
    expect(validateOperatorHttpsUrl('file:///etc/passwd').ok).toBe(false)

    // Redirect to loopback is blocked
    const redirectBlocked = await fetchSanitizedPublicWebExcerpt('https://public.example.com/start', async () =>
      new Response('', { status: 302, headers: { location: 'http://127.0.0.1/secret' } }),
    )
    expect(redirectBlocked.ok).toBe(false)
    if (!redirectBlocked.ok) expect(redirectBlocked.code).toBe('companion-scheme-refused')

    // Valid HTML response is sanitized inside <untrusted_reference>
    const okFetch = await fetchSanitizedPublicWebExcerpt('https://public.example.com/guide', async () =>
      new Response('<html><head><title>EU EPR</title></head><body><script>evil()</script><p>Register LUCID before shipping.</p></body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
    )
    expect(okFetch.ok).toBe(true)
    if (okFetch.ok) {
      expect(okFetch.excerpt).toContain('<untrusted_reference source="companion-browser"')
      expect(okFetch.excerpt).toContain('Register LUCID before shipping.')
      expect(okFetch.excerpt).not.toContain('evil()')
    }

    const mcpDenied = await handleCommerceMcpMessageAsync({
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: { name: 'companion_web_extract', arguments: { url: 'https://169.254.169.254/latest' } },
    })
    const result = mcpDenied?.result as { isError: boolean; content: Array<{ text: string }> }
    expect(result.isError).toBe(true)
    expect(result.content[0]?.text).toContain('companion-host-refused')
  })
})
