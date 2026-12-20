/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { StoreDeliverablesSection } from '../../src/product/app/desktop/session/store-deliverables-section.js'

const mounted: Array<() => void> = []
afterEach(() => {
  mounted.splice(0).forEach((dispose) => { dispose() })
  vi.unstubAllGlobals()
})

async function render() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(StoreDeliverablesSection))
    await Promise.resolve()
  })
  mounted.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

const RUNS = [{
  run_id: 'R123456789', workflow: 'user-sentiment-analysis', workflow_name_zh: '用户情绪分析',
  state: 'delivered', finished_at: '2026-12-12T00:00:00Z',
  deliverables: [
    { kind: 'report', filename: 'report.md', size: 10, url: 'https://store.example.test/report' },
    { kind: 'reviews', filename: 'reviews.csv', size: 11, url: 'https://store.example.test/reviews' },
    { kind: 'topics', filename: 'topics.csv', size: 12, url: 'https://store.example.test/topics' },
  ],
}]

describe('T-W4-02-WIRE 55 成果 cloud deliverables', () => {
  it('lists the three files with signed links and no ledger entry', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'read', data: RUNS })))
    const container = await render()
    const kinds = Array.from(container.querySelectorAll('[data-kind]')).map((node) => node.getAttribute('data-kind'))
    expect(kinds).toEqual(['report', 'reviews', 'topics'])
    expect(container.querySelectorAll('a[download]')).toHaveLength(3)
    expect(container.textContent).toContain('用户情绪分析')
    expect(container.textContent).not.toContain('台账')
  })

  it('lists only delivered runs when the account also has queued, failed or cancelled ones', async () => {
    const other = (run_id: string, state: string) => ({ ...RUNS[0], run_id, state, finished_at: null, deliverables: [] })
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      state: 'read',
      data: [other('R000000001', 'queued'), other('R000000002', 'running'), RUNS[0],
        other('R000000003', 'failed'), other('R000000004', 'cancelled')],
    })))
    const container = await render()
    expect(container.querySelector('[data-reason]')).toBeNull()
    expect(Array.from(container.querySelectorAll('[data-store-run]')).map((node) => node.getAttribute('data-store-run')))
      .toEqual(['R123456789'])
  })
  it('shows the link-pending fact instead of hiding a file without a URL', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      state: 'read',
      data: [{ ...RUNS[0], deliverables: [{ kind: 'report', filename: 'report.md', size: 10, url: null }] }],
    })))
    const container = await render()
    expect(container.textContent).toContain('下载链接待核对')
    expect(container.querySelectorAll('a[download]')).toHaveLength(0)
  })

  it('renders an honest unavailable state with the reason code', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'refused', code: 'cloud-not-configured' })))
    const container = await render()
    expect(container.querySelector('[data-reason="cloud-not-configured"]')).not.toBeNull()
    expect(container.textContent).toContain('这不代表没有交付')
  })

  it('separates an empty library from a failed read', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'read', data: [] })))
    const container = await render()
    expect(container.textContent).toContain('还没有云端工作流交付')
    expect(container.querySelector('[data-reason]')).toBeNull()
  })

  it('projects materialized workspace paths and audit_xlsx deliverables in 54 成果', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      state: 'read',
      data: [{
        run_id: 'R987654321',
        workflow: 'content-review',
        workflow_name_zh: '商品内容合规预审',
        state: 'delivered',
        finished_at: '2026-12-21T02:00:00Z',
        deliverables: [{ kind: 'audit_xlsx', filename: 'audit-summary-R987654321.xlsx', size: 3096, url: null }],
        workspace_files: [{
          artifact_id: 'store-R987654321-audit-xlsx',
          kind: 'audit_xlsx',
          filename: 'audit-summary-R987654321.xlsx',
          relative_path: 'deliverables/R987654321/audit-summary-R987654321.xlsx',
          size: 3096,
          sha256: 'b'.repeat(64),
        }],
      }],
    })))
    const container = await render()
    expect(container.textContent).toContain('Excel 审核汇总表')
    expect(container.textContent).toContain('deliverables/R987654321/audit-summary-R987654321.xlsx')
    expect(container.textContent).not.toContain('查看执行台账')
  })
})
