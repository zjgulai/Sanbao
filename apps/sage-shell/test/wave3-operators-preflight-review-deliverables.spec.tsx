/** @vitest-environment jsdom */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { inspectArtifactPreflight } from '../src/main/matter/artifact-preflight.js'
import { createArtifactVersions } from '../src/main/matter/artifact-versions.js'
import { createArtifacts } from '../src/main/matter/artifacts.js'
import { executeCommerceOperatorCall } from '../src/main/commerce/commerce-operator-service.js'
import { mutateReviewStore, readReviewStore } from '../src/main/matter/review-store.js'
import { DeliverablesAssetLibrarySection, classifyDeliverableCategory } from '../src/product/app/desktop/session/deliverables-asset-library.js'
import { ExtensionsMarketView } from '../src/product/app/desktop/extensions/extensions-market.js'
import { ReviewReportsSection } from '../src/product/app/desktop/session/review-reports-section.js'
import { ApprovalPendingCard } from '../src/product/app/desktop/session/session-control-sections.js'
import { resolveExpertToolPolicy, summarizeApprovalRisk } from '../src/product/experts/expert-tool-policy.js'

const tempDirs: string[] = []
const cleanups: Array<() => void> = []
const fetchMock = vi.fn()

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((fn) => fn())
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
  vi.unstubAllGlobals()
})

function mount(node: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('Wave 3 closure: A21 + F06 + A22 + F03 + F07', () => {
  it('A21 + F06: enforces role-scoped minimal tool policies, renders approval blast-radius badges, and binds Bearer credentials inline on Frame 46', async () => {
    expect(resolveExpertToolPolicy('MGT-001 首席风控官').profileId).toBe('read-only-advisory')
    // T-W4-05: AGT-008 belongs to 产品与创新, so its explicit group declaration wins over the
    // fixture's old title words (the title no longer selects a permission).
    expect(resolveExpertToolPolicy('AGT-008 跨境财务精算').profileId).toBe('workspace-authoring')
    expect(summarizeApprovalRisk('mcp__github__create_pull_request', 'repo: acme/shop').riskLevel).toBe('high')
    expect(summarizeApprovalRisk('edit', 'docs/plan.md').riskLevel).toBe('medium')

    const approvalDom = mount(createElement(ApprovalPendingCard, {
      card: {
        requestId: 'req-1',
        toolName: 'bash',
        reason: 'rm -rf dist/temp && pnpm build',
        withdrawable: true,
      },
    }))
    expect(approvalDom.querySelector('.approval-card')?.getAttribute('data-risk-level')).toBe('high')
    expect(approvalDom.textContent).toContain('高风险 · 本机命令执行')

    // Frame 46 one-stop connector credential binding
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(init.body as string) as Record<string, unknown> : {}
      return new Response(JSON.stringify({
        state: 'saved',
        server: { id: `mcp-client-${String(body.serverName)}`, serverName: body.serverName, transport: 'streamable-http', state: 'saved', tools: [] },
      }), { status: 200 })
    })
    const marketDom = mount(createElement(ExtensionsMarketView, {
      kind: '连接器',
      onKind: () => {},
      onBack: () => {},
      installedPluginsCount: 0,
    }))
    const viewGithub = marketDom.querySelector<HTMLButtonElement>('button[aria-label="查看 GitHub 详情"]')!
    await act(async () => { viewGithub.click() })
    const tokenInput = marketDom.querySelector<HTMLInputElement>('input[aria-label="连接器访问凭据"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(tokenInput, 'ghp_testSecretValue123')
    act(() => { tokenInput.dispatchEvent(new Event('input', { bubbles: true })) })

    const installBtn = marketDom.querySelector<HTMLButtonElement>('button[aria-label="获取 GitHub"]')!
    await act(async () => { installBtn.click(); await Promise.resolve() })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const sentBody = JSON.parse(fetchMock.mock.calls[0]![1]!.body as string) as Record<string, unknown>
    expect(sentBody).toMatchObject({
      action: 'save',
      serverName: 'github',
      headers: { Authorization: 'Bearer ghp_testSecretValue123' },
    })
    // Secret input scrubbed immediately after submission!
    expect(tokenInput.value).toBe('')
    expect(marketDom.textContent).toContain('已保存并绑定密钥')
  })

  it('A22: executes deterministic cross-border financial/compliance operators and catches broken/ragged artifacts in preflight', () => {
    const margin = executeCommerceOperatorCall({
      operator: 'commerce_margin_calc',
      salePriceUsd: 39.99,
      unitCostCny: 54,
      fxUsdToCny: 7.2,
      firstLegFreightUsd: 1.8,
      fbaFeeUsd: 4.5,
      platformReferralRate: 0.15,
      adAcosRate: 0.15,
      returnAllowanceRate: 0.04,
    })
    expect(margin.ok).toBe(true)
    if (margin.ok && margin.metrics !== null) {
      expect(margin.metrics.cogsUsd).toBe(7.5)
      expect(typeof margin.metrics.netProfitUsd).toBe('number')
      expect(margin.verdict).toBe('利润健康')
    }

    const compliance = executeCommerceOperatorCall({
      operator: 'commerce_compliance_check',
      market: 'DE',
      listingText: 'This supplement is 100% cure and FDA approved!',
    })
    expect(compliance.ok && compliance.metrics.compliant).toBe(false)

    // Artifact preflight checks
    expect(inspectArtifactPreflight({ name: 'empty.md', kind: 'markdown', bytes: 0 }).status).toBe('failed')
    expect(inspectArtifactPreflight({
      name: 'ragged.csv',
      kind: 'csv',
      bytes: 30,
      rawBytes: Buffer.from('SKU,Price,Stock\nA01,19.99\n', 'utf8'),
    })).toMatchObject({ status: 'warning', summary: '表格部分数据行列数与表头不一致' })
    expect(inspectArtifactPreflight({
      name: 'broken.md',
      kind: 'markdown',
      bytes: 25,
      rawBytes: Buffer.from('# Report\n```mermaid\ngraph TD\n', 'utf8'),
    }).status).toBe('warning')
    expect(inspectArtifactPreflight({
      name: 'clean.csv',
      kind: 'csv',
      bytes: 32,
      rawBytes: Buffer.from('SKU,Price\nA01,19.99\nA02,24.99\n', 'utf8'),
    }).status).toBe('passed')
  })

  it('F03: drives Frame 23 one-click review rewrite (report-apply-all → 改写版本已生成 → 改写版本核对 → finding-revert)', async () => {
    const base = mkdtempSync(join(tmpdir(), 'sage-f03-'))
    tempDirs.push(base)
    const root = join(base, 'root')

    const created = mutateReviewStore(root, {
      kind: 'report-create',
      matterId: 'mat-review-1',
      verdict: '建议修改后上架',
      expertIds: ['AGT-001'],
      findings: [
        { category: '合规宣称', severity: 'high', quote: '100%绝对无毒包治百病', suggestion: '采用欧盟 REACH 检测合格材质', basis: '德国反不正当竞争法' },
        { category: '卖点表达', severity: 'medium', quote: '续航很长', suggestion: '单次充满可持续工作 18 小时', basis: '提升转化率' },
      ],
    })
    if (created.state !== 'saved') throw new Error('report create failed')

    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(init!.body as string) as { action: string; reportId?: string; findingId?: string }
      const req = body.action === 'report-apply-all'
        ? { kind: 'report-apply-all' as const, reportId: body.reportId! }
        : { kind: 'finding-revert' as const, findingId: body.findingId! }
      const out = mutateReviewStore(root, req)
      return new Response(JSON.stringify(out), { status: 200 })
    })

    const rerenderWithLatest = (container: HTMLElement) => {
      const snap = readReviewStore(root)
      if (snap.state !== 'read') throw new Error('unreadable')
      return createElement(ReviewReportsSection, {
        matterRef: 'mat-review-1',
        reviews: { state: 'read', capturedAt: snap.capturedAt, reports: snap.reports, findings: snap.findings },
        onChanged: () => {
          const next = readReviewStore(root)
          if (next.state === 'read') {
            act(() => {
              rRoot.render(createElement(ReviewReportsSection, {
                matterRef: 'mat-review-1',
                reviews: { state: 'read', capturedAt: next.capturedAt, reports: next.reports, findings: next.findings },
                onChanged: () => {},
              }))
            })
          }
        },
      })
    }

    const container = document.createElement('div')
    document.body.append(container)
    const rRoot = createRoot(container)
    cleanups.push(() => { act(() => rRoot.unmount()); container.remove() })
    act(() => { rRoot.render(rerenderWithLatest(container)) })

    const applyAllBtn = container.querySelector<HTMLButtonElement>(`button[aria-label="应用全部改写 ${created.id}"]`)!
    expect(applyAllBtn).not.toBeNull()
    await act(async () => { applyAllBtn.click(); await Promise.resolve() })

    expect(container.textContent).toContain('改写版本已生成')
    const inspectBtn = container.querySelector<HTMLButtonElement>(`button[aria-label="改写版本核对 ${created.id}"]`)!
    await act(async () => { inspectBtn.click() })
    expect(container.textContent).toContain('对照修订明细')
    expect(container.textContent).toContain('采用欧盟 REACH 检测合格材质')

    // Revert one finding -> reverts back to pending!
    const revertBtn = container.querySelector<HTMLButtonElement>('button[aria-label^="核对撤销改写 "]')!
    await act(async () => { revertBtn.click(); await Promise.resolve() })
    const afterRevert = readReviewStore(root)
    if (afterRevert.state === 'read') {
      expect(afterRevert.findings.filter((f) => f.status === 'pending')).toHaveLength(1)
    }
  })

  it('F07: classifies 5 deliverable categories and non-destructively restores v1 by minting v3 (preserving v1 & v2)', async () => {
    // T-W1-03 A1: the board's five categories are business semantics, not format extensions.
    expect(classifyDeliverableCategory('markdown', '德国站竞品格局调研报告.md')).toBe('市场分析报告')
    expect(classifyDeliverableCategory('docx', '德语 Listing 文案包.docx')).toBe('Listing 文案包')
    expect(classifyDeliverableCategory('text', 'fix-upload.patch')).toBe('代码补丁包')
    expect(classifyDeliverableCategory('csv', '投流创意表 Q1.csv')).toBe('投流创意表')
    expect(classifyDeliverableCategory('html', '经营数据诊断看板.html')).toBe('数据诊断看板')
    // 兜底：只有格式名的文件不得被强塞进任一业务类。
    expect(classifyDeliverableCategory('markdown', '报告-v3.md')).toBe('其他')
    expect(classifyDeliverableCategory('csv', '选品核算表.csv')).toBe('其他')
    expect(classifyDeliverableCategory('html', '周会经营简报.html')).toBe('其他')

    const base = mkdtempSync(join(tmpdir(), 'sage-f07-'))
    tempDirs.push(base)
    const ws = join(base, 'ws')
    const storeFile = join(base, 'artifacts.json')
    const docPath = join(ws, 'report.md')
    mkdirSyncSafe(ws)

    let currentVersion = 'v1'
    writeFileSync(docPath, '# Version 1\nInitial clean draft.\n', 'utf8')

    const store = createArtifacts({
      filePath: storeFile,
      callBridge: async (_ep) => ({ ok: true, result: { version: currentVersion, bytes: Buffer.byteLength(readFileSync(docPath)) } }),
      streamCall: async (_ep, _payload, onFrame) => {
        onFrame({ kind: 'change', change: { absolutePath: docPath, version: currentVersion } })
        onFrame({ kind: 'ready' })
        return { ok: true, result: {} }
      },
      now: () => '2026-11-22T12:00:00.000Z',
      nextId: () => '001',
    })

    // Observe v1
    await store.observe({ matterRef: 'mat-1', workspaceRoot: ws })
    // Mutate to v2 and observe
    currentVersion = 'v2'
    writeFileSync(docPath, '# Version 2\nEdited second draft.\n', 'utf8')
    await store.observe({ matterRef: 'mat-1', workspaceRoot: ws })

    const cards = store.cardsFor('mat-1')
    expect(cards).toHaveLength(1)
    const artId = cards[0]!.artifactId
    expect(cards[0]!.preflight?.status).toBe('passed')

    // Restore v1 -> MUST mint v3 without deleting v1 or v2!
    const restored = store.restoreVersion!(artId, 'v1')
    expect(restored).toEqual({ state: 'restored', artifactId: artId, version: 'v3', fromVersion: 'v1' })
    expect(readFileSync(docPath, 'utf8')).toBe('# Version 1\nInitial clean draft.\n')

    const versionPorts = createArtifactVersions((id) => store.recordFor(id))
    const vList = versionPorts.artifactVersions({ artifactId: artId })
    expect(vList.state).toBe('read')
    if (vList.state === 'read') {
      expect(vList.versions.map((v) => v.version)).toEqual(['v1', 'v2', 'v3'])
    }
    const diff = versionPorts.artifactDiff({ artifactId: artId, fromVersion: 'v2', toVersion: 'v3' })
    expect(diff.state).toBe('read')
    if (diff.state === 'read') {
      expect(diff.hunks.some((h) => h.kind === 'removed' && h.text.includes('Version 2'))).toBe(true)
      expect(diff.hunks.some((h) => h.kind === 'added' && h.text.includes('Version 1'))).toBe(true)
    }

    // Mount DeliverablesAssetLibrarySection UI
    const libDom = mount(createElement(DeliverablesAssetLibrarySection, {
      artifacts: {
        state: 'read',
        cards: [{ artifactId: artId, name: 'report.md', kind: 'markdown', bytes: 33, state: 'ready', preflight: { status: 'passed', summary: '预检通过' } }],
        preview: { state: 'closed' },
      },
      matterTitle: '德国站选品立项',
    }))
    // T-W1-03 A1: `report.md` carries no business keyword, so it lands in `其他`, not a forced class.
    expect(libDom.textContent).toContain('其他 1')
    expect(libDom.textContent).toContain('市场分析报告 0')
    expect(libDom.textContent).toContain('预检通过')
    expect(libDom.textContent).toContain('来源任务：德国站选品立项')
  })

  it('T-W1-03 A2: batch export selects cards by id and reports the count honestly', () => {
    const dom = mount(createElement(DeliverablesAssetLibrarySection, {
      artifacts: {
        state: 'read',
        cards: [
          { artifactId: 'a1', name: '德国站竞品调研.md', kind: 'markdown', bytes: 10, state: 'ready' },
          { artifactId: 'a2', name: '德语 Listing 文案包.docx', kind: 'docx', bytes: 20, state: 'ready' },
        ],
        preview: { state: 'closed' },
      },
    }))
    const batch = (): HTMLButtonElement => dom.querySelector<HTMLButtonElement>('button[aria-label^="批量下载已选"]')!
    // 零选中时禁用，且不假装能批量导出。
    expect(batch().disabled).toBe(true)
    expect(batch().textContent).toContain('批量下载 0')

    const boxes = [...dom.querySelectorAll<HTMLInputElement>('.deliverable-select input[type="checkbox"]')]
    expect(boxes).toHaveLength(2)
    act(() => { boxes[0]!.click() })
    expect(batch().disabled).toBe(false)
    expect(batch().textContent).toContain('批量下载 1')

    act(() => { boxes[1]!.click() })
    expect(batch().textContent).toContain('批量下载 2')

    // 取消一项回到 1，而不是清除全部选择。
    act(() => { boxes[0]!.click() })
    expect(batch().textContent).toContain('批量下载 1')
    act(() => { boxes[1]!.click() })
    expect(batch().disabled).toBe(true)
  })
})

function mkdirSyncSafe(dir: string): void {
  writeFileSyncSafeDir(dir)
}
import { mkdirSync } from 'node:fs'
function writeFileSyncSafeDir(dir: string): void {
  mkdirSync(dir, { recursive: true })
}
