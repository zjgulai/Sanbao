/** @vitest-environment jsdom */
/** T-W2-06 / UI-12: the default diagnostic export never puts secrets, tokens, query text or the
 *  conversation into visible copy; raw technical ids live in collapsed details. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DiagnosticsExportSection, scrubDiagnosticText } from '../../src/product/app/desktop/settings/diagnostics-export-section.js'

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
const cleanups: Array<() => void> = []
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals(); document.body.replaceChildren() })

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('T-W2-06 diagnostic export redaction (UI-12)', () => {
  it('scrubs secrets, tokens and query text before rendering collapsed technical detail', async () => {
    const detail = 'upstream failed: api_key=sk-demo-12345678 Bearer token-abcdefgh ?q=private-search-term 会话全文：用户说了很多私密内容'
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/.sage/diagnostics/export') {
        return Response.json({
          generatedAt: '2026-12-12T00:00:00.000Z', appVersion: '0.2.6', platform: 'darwin',
          checks: [{ checkId: 'diag-raw-id-1', label: '本机服务', state: 'fail', detail }],
        })
      }
      return Response.json({ state: 'unavailable', code: 'not-found' }, { status: 404 })
    }))
    const container = await mount(createElement(DiagnosticsExportSection))
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="导出诊断包"]')?.click() })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })

    expect(container.textContent).toContain('默认导出只含检查项与状态')
    expect(container.textContent).not.toContain('sk-demo-12345678')
    expect(container.textContent).not.toContain('token-abcdefgh')
    expect(container.textContent).not.toContain('private-search-term')
    expect(container.textContent).not.toContain('用户说了很多私密内容')

    const details = [...container.querySelectorAll('details')]
    expect(details.length).toBeGreaterThanOrEqual(1)
    expect(details.every((node) => node.open === false)).toBe(true)
    expect(details.some((node) => node.textContent?.includes('diag-raw-id-1'))).toBe(true)
    const renderedDetail = container.querySelector('[data-check-detail="true"]')?.textContent ?? ''
    expect(renderedDetail).toContain('[REDACTED_SECRET]')
    expect(renderedDetail).toContain('[REDACTED_QUERY]')
    expect(renderedDetail).toContain('[REDACTED_CONVERSATION]')
    expect(renderedDetail).not.toContain('用户说了很多私密内容')

    const redacted = scrubDiagnosticText(detail)
    expect(redacted).toContain('[REDACTED_SECRET]')
    expect(redacted).toContain('[REDACTED_QUERY]')
    expect(redacted).toContain('[REDACTED_CONVERSATION]')
    expect(redacted).not.toContain('sk-demo-12345678')
    expect(redacted).not.toContain('private-search-term')
  })

  it('renders and copies scrubbed detail without raw machine paths, secrets or emails', async () => {
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const detail = '/Users/alice/secret-root api_key=sk-demo-12345678 ops@example.com C:\\Users\\bob\\private'
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      generatedAt: '2026-12-12T00:00:00.000Z', appVersion: '2.5.0', platform: 'darwin',
      checks: [{ checkId: 'data-root-readable', label: '数据根可读', state: 'fail', detail }],
    })))
    const container = await mount(createElement(DiagnosticsExportSection))
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="导出诊断包"]')?.click() })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })

    const renderedDetail = container.querySelector('[data-check-detail="true"]')?.textContent ?? ''
    expect(renderedDetail).toContain('~')
    expect(renderedDetail).toContain('[REDACTED_SECRET]')
    expect(renderedDetail).toContain('[REDACTED_EMAIL]')
    for (const forbidden of ['/Users', 'alice', 'bob', 'ops@example.com', 'sk-demo-12345678', 'C:\\Users']) {
      expect(renderedDetail).not.toContain(forbidden)
    }

    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="复制诊断摘要"]')?.click() })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(writeText).toHaveBeenCalledTimes(1)
    const copied = String((writeText.mock.calls[0] as unknown[] | undefined)?.[0] ?? '')
    expect(copied).toContain('[REDACTED_SECRET]')
    expect(copied).toContain('[REDACTED_EMAIL]')
    expect(copied).toContain('~')
    for (const forbidden of ['/Users', 'alice', 'bob', 'ops@example.com', 'sk-demo-12345678', 'C:\\Users']) {
      expect(copied).not.toContain(forbidden)
    }
  })
})
