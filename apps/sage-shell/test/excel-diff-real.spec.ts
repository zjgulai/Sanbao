import { createHash } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { chmod, lstat, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { expectNoOrphans } from './support/orphan-processes.js'
import { buildProductionLibrary } from './support/build-production-library.js'

/**
 * T-W6-02: the real isolated `#excel-diff` window end to end.
 *
 * Wave 5 could only reload the preview window onto the hash, which the frame policy refused as an
 * unowned top navigation (403). This probe instead prepares a real review through the real route,
 * lets main create its own trusted second window with the caller binding, reads the filled panel,
 * captures a PNG, clicks the real confirm button, and verifies the atomic `0600` writeback.
 */

const shellRoot = fileURLToPath(new URL('..', import.meta.url))
const probe = fileURLToPath(new URL('./support/excel-diff-real-probe.mjs', import.meta.url))
const prefix = 'SAGE_EXCEL_DIFF_RESULT '
const MATERIALIZE_TIMEOUT_MS = 180_000
const KILLER_TIMEOUT_MS = 185_000
const TEST_TIMEOUT_MS = 390_000

interface ProbeResult {
  readonly booted: boolean
  readonly open: { readonly status: number, readonly body: unknown } | null
  readonly windowUrl: string | null
  readonly panel: {
    readonly url: string
    readonly title: string
    readonly hasBody: boolean
    readonly changeKinds: readonly string[]
    readonly changeRows: number
    readonly redlines: readonly { readonly state: string, readonly text: string }[]
    readonly confirmDisabled: boolean | null
    readonly confirmText: string | null
    readonly footer: string
  } | null
  readonly written: ProbeResult['panel'] | null
  readonly screenshot: string
  readonly fatal: string | null
}

async function freshRoot(): Promise<string> {
  const parent = realpathSync(tmpdir())
  const root = await mkdtemp(join(parent, 'sage-excel-diff-probe-'))
  await chmod(root, 0o700)
  return root
}

function materialize(root: string): void {
  const result = spawnSync(process.execPath, ['scripts/materialize.mjs'], {
    cwd: shellRoot,
    env: { ...process.env, SAGE_ROOT: root, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    timeout: MATERIALIZE_TIMEOUT_MS,
  })
  if (result.status !== 0) {
    const errCode = (result.error as NodeJS.ErrnoException | undefined)?.code ?? result.error?.message ?? 'none'
    throw new Error(`materialize failed (status=${String(result.status)}, signal=${String(result.signal)}, error=${errCode}):\n${result.stdout}\n${result.stderr}`)
  }
}

async function sha256Of(file: string): Promise<string> {
  return createHash('sha256').update(await readFile(file)).digest('hex')
}

async function runProbe(root: string, workspace: string, screenshot: string): Promise<{ code: number | null, signal: NodeJS.Signals | null, result: ProbeResult, stderr: string }> {
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      SAGE_ROOT: root,
      SAGE_EXCEL_DIFF_PROBE_ROOT: root,
      SAGE_EXCEL_DIFF_PROBE_WORKSPACE: workspace,
      SAGE_EXCEL_DIFF_PROBE_EVIDENCE_PNG: screenshot,
    }
    delete env.ELECTRON_RUN_AS_NODE
    const child = spawn(process.execPath, [probe, `--sage-probe-root=${root}`], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    const killer = setTimeout(() => { child.kill('SIGKILL') }, KILLER_TIMEOUT_MS)
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk
      if (Buffer.byteLength(stdout) + Buffer.byteLength(stderr) > 512 * 1024) child.kill('SIGKILL')
    })
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk })
    child.once('error', (error) => { clearTimeout(killer); reject(error) })
    child.once('close', (code, signal) => {
      clearTimeout(killer)
      const lines = stdout.split(/\r?\n/u).filter((line) => line.startsWith(prefix))
      if (lines.length !== 1) {
        reject(new Error(`excel-diff probe did not report once (code=${String(code)}, signal=${String(signal)}):\n${stdout}\n${stderr}`))
        return
      }
      try {
        resolve({ code, signal, result: JSON.parse(lines[0]!.slice(prefix.length)) as ProbeResult, stderr })
      } catch (error) {
        reject(error)
      }
    })
  })
}

describe('T-W6-02 real isolated excel-diff window', () => {
  it('prepares a real workbook, renders the diff + redlines, and writes back atomically at 0600', async () => {
    buildProductionLibrary()
    const root = await freshRoot()
    const workspace = join(root, 'workspace')
    await mkdir(workspace, { recursive: true })
    await chmod(workspace, 0o700)
    const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
    const customEvidenceRoot = process.env.SAGE_EXCEL_DIFF_EVIDENCE_DIR?.trim()
    const evidenceDir = customEvidenceRoot
      ? join(customEvidenceRoot, `wave6-${stamp}`)
      : join(root, `wave6-${stamp}`)
    await mkdir(evidenceDir, { recursive: true })
    const screenshot = join(evidenceDir, 'excel-diff-filled.png')
    const evidenceJson = join(evidenceDir, 'excel-diff-real.json')
    try {
      const info = await lstat(root)
      expect(info.isSymbolicLink()).toBe(false)
      expect((await stat(root)).mode & 0o777).toBe(0o700)
      materialize(root)

      const { code, signal, result, stderr } = await runProbe(root, workspace, screenshot)
      const diagnostics = `\nprobe stderr:\n${stderr}\nprobe result:\n${JSON.stringify(result, null, 2)}`
      expect(result.fatal, diagnostics).toBeNull()
      expect(result.booted, diagnostics).toBe(true)
      expect(signal, diagnostics).toBeNull()
      expect(code, diagnostics).toBe(0)

      expect(result.open?.status).toBe(200)
      expect(result.open?.body).toMatchObject({ state: 'opened' })
      expect(result.windowUrl, diagnostics).toContain('#excel-diff=')
      expect(result.panel?.hasBody).toBe(true)
      expect(result.panel?.title).toContain('单元格对比')
      // Real value and formula changes are present, not an empty or blocked panel.
      expect(result.panel?.changeKinds).toContain('value-changed')
      expect(result.panel?.changeKinds).toContain('value-and-formula-changed')
      expect(result.panel?.changeRows).toBeGreaterThan(0)
      // The financial red-line rows were evaluated from the sheet labels.
      expect(result.panel?.redlines.length).toBeGreaterThan(0)
      expect(result.panel?.redlines.map((row) => row.text).join('\n')).toMatch(/毛利率|保本 ROAS/u)
      expect(result.panel?.confirmDisabled).toBe(false)
      expect(result.panel?.footer).toContain('确认前原文件不会被修改')

      // Confirm was clicked in the real isolated window and the receipt turned written.
      expect(result.written?.confirmText).toBe('已写回本地文件')
      expect(result.written?.footer).toContain('确认前原文件不会被修改')

      const original = join(workspace, 'quote.xlsx')
      const draft = join(workspace, 'quote.draft.xlsx')
      expect((await stat(original)).mode & 0o777).toBe(0o600)
      expect(await sha256Of(original)).toBe(await sha256Of(draft))

      const screenshotStat = await stat(screenshot)
      expect(screenshotStat.size).toBeGreaterThan(1_000)
      await writeFile(evidenceJson, JSON.stringify({
        schemaVersion: 'sage.wave6.excel-diff-real.v1',
        at: new Date().toISOString(),
        root,
        workspace,
        screenshot,
        originalSha256: await sha256Of(original),
        draftSha256: await sha256Of(draft),
        originalMode: '0600',
        probe: result,
      }, null, 2), { mode: 0o600 })

      await expectNoOrphans([root], 'orphan processes tied to the excel-diff probe root')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }, TEST_TIMEOUT_MS)
})
