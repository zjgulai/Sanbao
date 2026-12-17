/** @vitest-environment node */
/**
 * P0: the all-pages sweep.
 *
 * This is the only instrument in the repo that answers "do the shipped pages actually render?"
 * with an exit code instead of an argument. `scripts/sage-route-wiring-coverage.mjs` counts
 * whether a route is *reachable* from the renderer; it cannot tell you whether clicking the
 * sidebar row draws anything. That gap is exactly where a page can be "wired" and still blank.
 *
 * The probe boots the real Electron main process over a fresh 0700 root, clicks each sidebar
 * entry by its own `aria-label`, and records per page: whether it rendered text, which
 * `/.sage/*` responses it produced, and whether any of them came back >= 400.
 *
 * Deliberately NOT asserted here:
 *   - that every page is `ok`. On a fresh trial root most pages legitimately render named
 *     refusals (no matter, no session, no workspace). Asserting otherwise would demand a
 *     fixture-shaped product and the gate would go red for the wrong reason.
 * What IS asserted: the probe ran, reported once, walked every page, and produced a
 * determinate outcome. A silently skipped page or a probe that never wrote its result fails.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { chmod, mkdtemp, rm, stat } from 'node:fs/promises'
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { expectNoOrphans } from './support/orphan-processes.js'

import { buildProductionLibrary } from './support/build-production-library.js'

const shellRoot = fileURLToPath(new URL('..', import.meta.url))
const probe = fileURLToPath(new URL('./support/all-pages-sweep-probe.mjs', import.meta.url))
const prefix = 'SAGE_ALL_PAGES_SWEEP_RESULT '
const MATERIALIZE_TIMEOUT_MS = 180_000
const KILLER_TIMEOUT_MS = 465_000
const TEST_TIMEOUT_MS = 660_000

interface SweepPage {
  readonly page: string
  readonly group: string
  readonly kind: string
  readonly empty?: boolean
  readonly refused?: boolean
  readonly anchor?: string
  readonly anchorFound?: boolean
  readonly routes: readonly { readonly pathname: string; readonly status: number }[]
  readonly failedRoutes: readonly { readonly pathname: string; readonly status: number }[]
}

interface SweepResult {
  readonly startedAt: string
  readonly outcome: string
  readonly pages: readonly SweepPage[]
  readonly badPages?: readonly string[]
  readonly bootRoutesSeen?: boolean
  readonly consoleErrors: readonly string[]
  readonly observedResponses: number
  readonly error?: string
  readonly watchdog?: boolean
}

/**
 * The pages the sweep must visit, read from the Stitch SageOS 2.7 surface contract (ADR-0653).
 * The probe reads the same file, so the two cannot drift; and neither of them is allowed to derive
 * the list from the sidebar as shipped — that is how 通用 / 站点 / 运行模式 stayed green after
 * ADR-0438 retired them.
 */
const surfaceContract = JSON.parse(
  readFileSync(new URL('../../../docs/specs/2026-12-12-stitch-27-surface-contract.json', import.meta.url), 'utf8'),
) as { readonly sweepPages: readonly string[] }
const EXPECTED_PAGES = surfaceContract.sweepPages

async function freshRoot(label: string): Promise<string> {
  const parent = realpathSync(tmpdir())
  const path = await mkdtemp(join(parent, `sage-sweep-${label}-`))
  await chmod(path, 0o700)
  return path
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

function runProbe(root: string, out: string): Promise<{ code: number | null; signal: NodeJS.Signals | null; result: SweepResult; stderr: string }> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, SAGE_ROOT: root, SAGE_SWEEP_ROOT: root, SAGE_SWEEP_OUT: out, SAGE_TRIAL_MODE: '1' }
    delete env.ELECTRON_RUN_AS_NODE
    const child = spawn(process.execPath, [probe, `--sage-probe-root=${root}`], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    // One layer above the probe's own 440 s watchdog + 10 s forceExit; vitest timeout is outermost.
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
        reject(new Error(`sweep probe did not report once (code=${String(code)}, signal=${String(signal)}):\n${stdout}\n${stderr}`))
        return
      }
      try {
        resolve({ code, signal, result: JSON.parse(lines[0]!.slice(prefix.length)) as SweepResult, stderr })
      } catch (error) { reject(error) }
    })
  })
}


describe('P0 all-pages sweep', () => {
  it('walks every sidebar page in a fresh root and reports a determinate outcome', async () => {
    buildProductionLibrary()
    const root = await freshRoot('root')
    const out = await freshRoot('out')
    try {
      expect((await stat(root)).mode & 0o777).toBe(0o700)
      materialize(root)

      const { code, signal, result, stderr } = await runProbe(root, out)
      // The probe writes its own progress trace; on a hang that file is the only record of which
      // page wedged, because the failure IS the absence of an exception to print.
      let traceText = ''
      try {
        traceText = readFileSync(join(out, 'sweep-trace.log'), 'utf8')
      } catch {
        traceText = '(no trace written)'
      }
      const diagnostics = `\nprobe stderr:\n${stderr}\nsweep trace:\n${traceText}`
      if (process.env.SAGE_SWEEP_EVIDENCE !== undefined) {
        writeFileSync(process.env.SAGE_SWEEP_EVIDENCE, `${JSON.stringify(result, null, 2)}\n`)
      }

      // A probe that crashed before walking anything must not read as "no bad pages".
      expect(result.error, diagnostics).toBeUndefined()
      expect(result.watchdog, diagnostics).toBeUndefined()
      expect(signal, diagnostics).toBeNull()

      // Every page was attempted. `unreached` is not a pass: it means the click target was
      // missing, which is a product regression the sweep exists to surface.
      const visited = result.pages.map((page) => page.page)
      expect(visited).toEqual(EXPECTED_PAGES)
      for (const page of result.pages) {
        expect(page.kind, `${page.page}: ${JSON.stringify(page)}`).toBe('reached')
        expect(page.anchorFound, `${page.page} 缺少页面特有锚点 ${String(page.anchor)}: ${JSON.stringify(page)}`).toBe(true)
      }

      // The probe writes its own result file; a missing file means the write path is broken even
      // when stdout carried the answer.
      const written = JSON.parse(readFileSync(join(out, 'all-pages-sweep-result.json'), 'utf8')) as SweepResult
      expect(written.pages.length).toBe(EXPECTED_PAGES.length)
      expect(written.outcome).toBe(result.outcome)

      // The instrument must not be blind. `failedRoutes` is derived from what the observer saw;
      // an observer that saw NOTHING produces an empty list for every page, which is
      // indistinguishable from "no page failed" and makes every route assertion below dead code.
      // Measured 2026-10-23: `session.webRequest` fired 0 times across the whole walk while CDP
      // saw 58 responses on `dsh-app:` — the shell's privileged custom scheme is not matched by
      // webRequest's URL filter. A zero here is the failure this assertion exists for.
      expect(result.observedResponses, `${diagnostics}\nthe observer saw no responses at all`).toBeGreaterThan(0)
      /**
       * The observer must attach inside `browser-window-created`, before the renderer's first
       * load. Attaching after `whenReady()` polled for the window raced that load: the boot
       * requests could leave the wire first, and the two assertions below then failed on a
       * healthy product (measured 2026-10-23 — green alone, red inside the full electron suite).
       * The assertions below cannot catch that on their own: a late-but-lucky attach passes them
       * and would let the race back in. This one reads the trace of the path actually taken.
       */
      expect(traceText, `${diagnostics}\nthe observer did not attach at window creation`).toContain('boot:observe-early=ok')
      // The renderer's boot necessarily reads at least these before any page can draw. The probe
      // waits (bounded) for the observer to see both instead of sampling a fixed window:
      // `Network.enable` is async and the unbound surface re-reads state every 3 s, so a page
      // window can miss a healthy boot under load (measured 2026-10-24 in the full gate).
      expect(result.bootRoutesSeen, `${diagnostics}\nthe renderer's boot routes were not observed`).toBe(true)

      // `code` is the probe's verdict: 0 when no page failed, 1 when some did. Both are
      // determinate, so assert the agreement rather than a fixed value — a fresh trial root is
      // expected to produce named refusals on most pages, and demanding 0 would demand a fixture.
      const emptyPages = result.pages.filter((page) => page.empty === true).map((page) => page.page)
      expect(result.badPages ?? [], `${diagnostics}\nbadPages=${JSON.stringify(result.badPages ?? [])}`).toEqual([])
      expect(emptyPages, `${diagnostics}\nemptyPages=${JSON.stringify(emptyPages)}`).toEqual([])
      expect(code, `${diagnostics}\nbadPages=${JSON.stringify(result.badPages ?? [])}`).toBe(0)

      await expectNoOrphans([root], 'orphan processes tied to the sweep root')
    } finally {
      await rm(root, { recursive: true, force: true })
      await rm(out, { recursive: true, force: true })
    }
  }, TEST_TIMEOUT_MS)
})
