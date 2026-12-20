import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/main/files/excel-diff-window.js', () => ({
  createExcelDiffWindow: () => ({
    open: () => true,
    current: () => null,
    close: () => undefined,
  }),
}))

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createExcelDiffWiring } from '../src/main/files/excel-diff-wiring.js'
import { createExcelDiffReviewRunner } from '../src/main/local-system-runners.js'
import type { DesktopMatterLinks, DesktopMatterList, DesktopWorkspaceEntry } from '../src/product/app/desktop/client/client.js'
import { confirmDesktopExcelDiff, openDesktopExcelDiff } from '../src/product/app/desktop/composer/excel-diff.js'
import { WorkspaceDetailView } from '../src/product/app/desktop/workspace/workspace-detail-view.js'

function buildOoxmlWorkbook(sheetXml: string, sharedStrings: readonly string[]): Buffer {
  const archive: Record<string, Uint8Array> = {
    'xl/workbook.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?>'
      + '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + '<sheets><sheet name="核算表" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?>'
      + '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    ),
    'xl/sharedStrings.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><sst count="${String(sharedStrings.length)}" uniqueCount="${String(sharedStrings.length)}">`
      + `${sharedStrings.map((text) => `<si><t>${text}</t></si>`).join('')}</sst>`,
    ),
    'xl/worksheets/sheet1.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${sheetXml}</sheetData></worksheet>`),
  }
  return Buffer.from(zipSync(archive, { mtime: new Date('2026-06-15T00:00:00.000Z') }))
}

function sha256Hex(bytes: Buffer): string {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`
}

const SHARED_STRINGS = ['站点售价', '毛利率', '保本 ROAS', '总营收'] as const

const BEFORE_SHEET = [
  '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>$26.90</v></c></row>',
  '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>24.5%</v></c></row>',
  '<row r="4"><c r="A4" t="s"><v>2</v></c><c r="B4"><v>4.20</v></c></row>',
  '<row r="5"><c r="A5" t="s"><v>3</v></c><c r="B5"><v>100</v></c><c r="C5"><f>B5*2</f><v>200</v></c></row>',
].join('')

const DRAFT_SHEET = [
  '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>$31.90</v></c></row>',
  '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>27.9%</v></c></row>',
  '<row r="4"><c r="A4" t="s"><v>2</v></c><c r="B4"><v>3.56</v></c></row>',
  '<row r="5"><c r="A5" t="s"><v>3</v></c><c r="B5"><v>150</v></c><c r="C5"><f>B5*3</f><v>450</v></c></row>',
].join('')

const EXTERNAL_EDIT_SHEET = [
  '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>$39.99</v></c></row>',
  '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>31.0%</v></c></row>',
  '<row r="4"><c r="A4" t="s"><v>2</v></c><c r="B4"><v>3.10</v></c></row>',
  '<row r="5"><c r="A5" t="s"><v>3</v></c><c r="B5"><v>180</v></c><c r="C5"><f>B5*3</f><v>540</v></c></row>',
].join('')

const cleanups: Array<() => Promise<void> | void> = []

async function flushUi(): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
}

async function mountNode(node: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => { root.render(node) })
  cleanups.push(() => {
    act(() => root.unmount())
    host.remove()
  })
  return host
}

beforeEach(() => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' })
  vi.stubGlobal('window', dom.window)
  vi.stubGlobal('document', dom.window.document)
  vi.stubGlobal('HTMLElement', dom.window.HTMLElement)
  vi.stubGlobal('Node', dom.window.Node)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) {
    await fn()
  }
  vi.unstubAllGlobals()
})

describe('Wave F4 TKT-F4-04: 55b -> 16c Excel isolated writeback, UndoWritebackStack, conflict guard, and byte-exact SHA-256 rollback', () => {
  it('writes back in 55b (sha256_after !== sha256_before) and rolls back one-click in 16c restoring sha256_rolled_back === sha256_before while refreshing file tree and read-only .xlsx preview', async () => {
    const tempBase = await mkdtemp(join(tmpdir(), 'sage-f4-xlsx-e2e-'))
    cleanups.push(() => rm(tempBase, { recursive: true, force: true }))
    const workspaceRoot = join(tempBase, 'workspace-us')
    const dataRoot = join(tempBase, 'sage-root')
    await mkdir(workspaceRoot, { recursive: true })
    await mkdir(join(dataRoot, 'matter-links'), { recursive: true })
    await writeFile(
      join(dataRoot, 'matter-links/workspace-paths.json'),
      JSON.stringify({ 'ws-us-main': workspaceRoot }),
      'utf8',
    )

    const beforeBytes = buildOoxmlWorkbook(BEFORE_SHEET, SHARED_STRINGS)
    const afterDraftBytes = buildOoxmlWorkbook(DRAFT_SHEET, SHARED_STRINGS)
    const targetFile = join(workspaceRoot, 'pricing-model.xlsx')
    await writeFile(targetFile, beforeBytes)
    await writeFile(join(workspaceRoot, 'pricing-model.draft.xlsx'), afterDraftBytes)

    const sha256Before = sha256Hex(beforeBytes)
    const sha256ExpectedAfter = sha256Hex(afterDraftBytes)
    expect(sha256ExpectedAfter).not.toBe(sha256Before)

    const wiring = createExcelDiffWiring({
      dataRoot,
      parentWindow: () => null,
      trustedWorkspaceRoot: (matterRef) => (matterRef === 'm-us-pricing' ? workspaceRoot : undefined),
      artifactOf: () => undefined,
    })
    const providers = createUnavailableFirstService(null, {
      excelDiffReview: createExcelDiffReviewRunner({
        callerBinding: { correlation: 'corr-f4-e2e' },
        framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }) as never,
        excelDiffLocal: wiring.providers.excelDiffLocal,
      }),
      excelDiffConfirm: wiring.providers.excelDiffConfirm,
    })

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.startsWith('/.sage/')) {
        const reqInit: RequestInit = { method: init?.method ?? 'GET' }
        if (init?.headers !== undefined) reqInit.headers = init.headers
        if (init?.body !== undefined && init.body !== null) reqInit.body = init.body
        return handleSageServiceRequest(
          new Request(`dsh-app://app${url}`, reqInit),
          { callerBinding: { correlation: 'corr-f4-e2e' }, providers } as never,
        )
      }
      return Response.json({ state: 'refused', code: 'unhandled-test-route' })
    }))

    // Step 1 (55b): Open review and confirm atomic writeback
    const opened = await openDesktopExcelDiff({ matterRef: 'm-us-pricing', path: 'pricing-model.xlsx' })
    expect(opened.state).toBe('opened')
    if (opened.state !== 'opened') return
    expect(opened.review.originalSha256).toBe(sha256Before)
    expect(opened.review.draftSha256).toBe(sha256ExpectedAfter)

    const confirmed = await confirmDesktopExcelDiff(opened.review.reviewId)
    expect(confirmed).toMatchObject({ state: 'written', draftSha256: sha256ExpectedAfter, ledger: 'recorded' })

    const diskAfterWriteback = await readFile(targetFile)
    const sha256After = sha256Hex(diskAfterWriteback)
    expect(sha256After).toBe(sha256ExpectedAfter)
    expect(sha256After).not.toBe(sha256Before)

    // Step 2 (16c): Mount WorkspaceDetailView on 'files' tab
    const entry: DesktopWorkspaceEntry = {
      workspaceId: 'ws-us-main',
      path: workspaceRoot,
      title: 'US Pricing Workspace',
      sessionCount: 1,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    }
    const matterList: DesktopMatterList = {
      state: 'read',
      code: null,
      counts: { action: 0, inProgress: 1, acceptance: 0 },
      items: [],
    }
    const matterLinks: DesktopMatterLinks = {
      state: 'read',
      code: null,
      links: [{
        matterRef: 'm-us-pricing',
        workspaceRef: 'ws-us-main',
        workspacePath: workspaceRoot,
        linkedAt: '2026-12-01T00:00:00.000Z',
        isDefault: true,
      }],
    }
    const listFiles = vi.fn(async () => {
      const names = (await readdir(workspaceRoot)).filter((n) => !n.endsWith('.tmp')).sort()
      return {
        state: 'read' as const,
        truncated: false,
        entries: names.map((name) => ({ name, path: name })),
      }
    })

    const host = await mountNode(createElement(WorkspaceDetailView, {
      entry,
      activeTab: 'files',
      onSelectTab: vi.fn(),
      onBackToOverview: vi.fn(),
      onNewTaskInWorkspace: vi.fn(),
      onEditWorkspace: vi.fn(),
      onRemoveWorkspace: vi.fn(),
      matterList,
      matterLinks,
      activeMatterRef: null,
      onOpenMatter: vi.fn(),
      listFiles,
    }))
    await flushUi()

    // Open read-only .xlsx preview in 16c and verify post-writeback contents ($31.90, =B4*3, sha256After)
    const previewBtn = host.querySelector<HTMLButtonElement>('button[aria-label="只读预览 pricing-model.xlsx"]')
    expect(previewBtn).not.toBeNull()
    await act(async () => { previewBtn?.click() })
    await flushUi()

    const previewSection = host.querySelector('section[aria-label="文件只读预览"]')
    expect(previewSection).not.toBeNull()
    expect(previewSection?.textContent).toContain(sha256After.replace(/^sha256:/u, '').slice(0, 12))
    expect(previewSection?.textContent).toContain('$31.90')
    expect(previewSection?.textContent).toContain('450 (=B5*3)')

    // Verify UndoWritebackStack loaded the snapshot and previews cell/row diff
    const stack = host.querySelector('section[aria-label="撤销写回堆栈"]')!
    expect(stack.textContent).toContain('1 条可回滚')
    await act(async () => {
      stack.querySelector<HTMLButtonElement>('button[aria-label="切换撤销写回堆栈"]')?.click()
    })
    await flushUi()

    await act(async () => {
      stack.querySelector<HTMLButtonElement>('button[aria-label="预览写回差异 pricing-model.xlsx"]')?.click()
    })
    await flushUi()
    const diffRegion = stack.querySelector('[aria-label="写回差异预览 pricing-model.xlsx"]')
    expect(diffRegion).not.toBeNull()
    expect(diffRegion?.textContent).toContain('$26.90 → $31.90 (+$5.00)')
    expect(diffRegion?.textContent).toContain('200 (=B5*2) → 450 (=B5*3)')

    const listCallsBeforeRollback = listFiles.mock.calls.length

    // Step 3 (16c): Click [一键回滚] -> byte-exact disk restore + immediate file tree & .xlsx preview refresh
    await act(async () => {
      stack.querySelector<HTMLButtonElement>('button[aria-label="一键回滚 pricing-model.xlsx"]')?.click()
    })
    await flushUi()

    const diskRolledBack = await readFile(targetFile)
    const sha256RolledBack = sha256Hex(diskRolledBack)
    expect(sha256RolledBack).toBe(sha256Before)
    expect(diskRolledBack.equals(beforeBytes)).toBe(true)

    expect(listFiles.mock.calls.length).toBeGreaterThan(listCallsBeforeRollback)
    expect(stack.textContent).toContain('已全部回滚（1）')
    const refreshedPreview = host.querySelector('section[aria-label="文件只读预览"]')
    expect(refreshedPreview?.textContent).toContain(sha256Before.replace(/^sha256:/u, '').slice(0, 12))
    expect(refreshedPreview?.textContent).toContain('$26.90')
    expect(refreshedPreview?.textContent).toContain('200 (=B5*2)')
    expect(refreshedPreview?.textContent).not.toContain('$31.90')
  })

  it('protects external edits made after 55b writeback with conflict prompt, preserves edits on cancel, and saves protective backup before byte-exact rollback on confirmed override', async () => {
    const tempBase = await mkdtemp(join(tmpdir(), 'sage-f4-xlsx-conflict-'))
    cleanups.push(() => rm(tempBase, { recursive: true, force: true }))
    const workspaceRoot = join(tempBase, 'workspace-conflict')
    const dataRoot = join(tempBase, 'sage-root')
    await mkdir(workspaceRoot, { recursive: true })
    await mkdir(join(dataRoot, 'matter-links'), { recursive: true })
    await writeFile(
      join(dataRoot, 'matter-links/workspace-paths.json'),
      JSON.stringify({ 'ws-conflict': workspaceRoot }),
      'utf8',
    )

    const beforeBytes = buildOoxmlWorkbook(BEFORE_SHEET, SHARED_STRINGS)
    const afterDraftBytes = buildOoxmlWorkbook(DRAFT_SHEET, SHARED_STRINGS)
    const externalEditBytes = buildOoxmlWorkbook(EXTERNAL_EDIT_SHEET, SHARED_STRINGS)
    const targetFile = join(workspaceRoot, 'forecast.xlsx')
    await writeFile(targetFile, beforeBytes)
    await writeFile(join(workspaceRoot, 'forecast.draft.xlsx'), afterDraftBytes)

    const sha256Before = sha256Hex(beforeBytes)
    const sha256After = sha256Hex(afterDraftBytes)
    const sha256External = sha256Hex(externalEditBytes)

    const wiring = createExcelDiffWiring({
      dataRoot,
      parentWindow: () => null,
      trustedWorkspaceRoot: (matterRef) => (matterRef === 'm-conflict' ? workspaceRoot : undefined),
      artifactOf: () => undefined,
    })
    const providers = createUnavailableFirstService(null, {
      excelDiffReview: createExcelDiffReviewRunner({
        callerBinding: { correlation: 'corr-f4-conflict' },
        framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }) as never,
        excelDiffLocal: wiring.providers.excelDiffLocal,
      }),
      excelDiffConfirm: wiring.providers.excelDiffConfirm,
    })

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const reqInit: RequestInit = { method: init?.method ?? 'GET' }
      if (init?.headers !== undefined) reqInit.headers = init.headers
      if (init?.body !== undefined && init.body !== null) reqInit.body = init.body
      return handleSageServiceRequest(
        new Request(`dsh-app://app${url}`, reqInit),
        { callerBinding: { correlation: 'corr-f4-conflict' }, providers } as never,
      )
    }))

    const opened = await openDesktopExcelDiff({ matterRef: 'm-conflict', path: 'forecast.xlsx' })
    expect(opened.state).toBe('opened')
    if (opened.state !== 'opened') return
    const confirmed = await confirmDesktopExcelDiff(opened.review.reviewId)
    expect(confirmed.state).toBe('written')

    // External spreadsheet editor modifies forecast.xlsx outside Sage after 55b writeback
    await writeFile(targetFile, externalEditBytes)
    expect(sha256Hex(await readFile(targetFile))).toBe(sha256External)

    const entry: DesktopWorkspaceEntry = {
      workspaceId: 'ws-conflict',
      path: workspaceRoot,
      title: 'Forecast Workspace',
      sessionCount: 1,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    }
    const host = await mountNode(createElement(WorkspaceDetailView, {
      entry,
      activeTab: 'files',
      onSelectTab: vi.fn(),
      onBackToOverview: vi.fn(),
      onNewTaskInWorkspace: vi.fn(),
      onEditWorkspace: vi.fn(),
      onRemoveWorkspace: vi.fn(),
      matterList: { state: 'read', code: null, counts: { action: 0, inProgress: 0, acceptance: 0 }, items: [] },
      onOpenMatter: vi.fn(),
      listFiles: async () => ({ state: 'read', truncated: false, entries: [{ name: 'forecast.xlsx', path: 'forecast.xlsx' }] }),
    }))
    await flushUi()

    const stack = host.querySelector('section[aria-label="撤销写回堆栈"]')!
    await act(async () => {
      stack.querySelector<HTMLButtonElement>('button[aria-label="切换撤销写回堆栈"]')?.click()
    })
    await flushUi()
    expect(stack.textContent).toContain('磁盘已被外部修改')

    // First click refuses silently overwriting external edit and prompts user
    await act(async () => {
      stack.querySelector<HTMLButtonElement>('button[aria-label="一键回滚 forecast.xlsx"]')?.click()
    })
    await flushUi()
    expect((await readFile(targetFile)).equals(externalEditBytes)).toBe(true)

    const prompt = stack.querySelector('[aria-label="回滚冲突确认 forecast.xlsx"]')
    expect(prompt).not.toBeNull()
    expect(prompt?.textContent).toContain(sha256After.replace(/^sha256:/u, '').slice(0, 12))
    expect(prompt?.textContent).toContain(sha256External.replace(/^sha256:/u, '').slice(0, 12))

    // Cancel keeps external edit untouched
    await act(async () => {
      stack.querySelector<HTMLButtonElement>('button[aria-label="取消回滚 forecast.xlsx"]')?.click()
    })
    await flushUi()
    expect(stack.querySelector('[aria-label="回滚冲突确认 forecast.xlsx"]')).toBeNull()
    expect((await readFile(targetFile)).equals(externalEditBytes)).toBe(true)

    // Re-trigger and confirm override -> saves protective backup + restores byte-exact original
    await act(async () => {
      stack.querySelector<HTMLButtonElement>('button[aria-label="一键回滚 forecast.xlsx"]')?.click()
    })
    await flushUi()
    await act(async () => {
      stack.querySelector<HTMLButtonElement>('button[aria-label="确认覆盖并回滚 forecast.xlsx"]')?.click()
    })
    await flushUi()

    const restoredBytes = await readFile(targetFile)
    expect(sha256Hex(restoredBytes)).toBe(sha256Before)
    expect(restoredBytes.equals(beforeBytes)).toBe(true)

    const backupsDir = join(dataRoot, 'matters/excel-writeback-backups')
    const backupNames = await readdir(backupsDir)
    const conflictBackup = backupNames.find((n) => n.startsWith(`${opened.review.reviewId}.conflict-`))
    expect(conflictBackup).toBeDefined()
    expect((await readFile(join(backupsDir, conflictBackup!))).equals(externalEditBytes)).toBe(true)
  })
})
