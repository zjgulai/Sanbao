import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { nodeCommand } from '../lib/real-node.mjs'

/**
 * ADR-0442 / BUI-II-3: "idle draws nothing" as a reading, not a promise.
 *
 * The check boots nothing itself. It starts the Sage preview (which puts a real product window on
 * a CDP port), runs `idle-render-probe.mjs` against it, and turns the probe's JSON into a gate
 * verdict. Three properties matter more than the number:
 *
 *  1. **A missing reading fails.** No probe output, a probe crash, or an unparseable report is a
 *     failure with a named cause. "We could not measure" must never read as "it passed" (P-01).
 *  2. **The port is private.** Each run takes a free port and an isolated temp root, so two runs
 *     cannot measure each other's window, and a leftover instance cannot answer for this one.
 *  3. **The instance is ours to kill.** A booted preview is a real process holding a real port; if
 *     the check returns without stopping it, the next run inherits a contaminated port. The child
 *     is killed in `finally`, not on the happy path only.
 */

const PREVIEW = 'apps/sage-shell/scripts/preview.mjs'
const PROBE = 'apps/sage-shell/test/support/idle-render-probe.mjs'
/** The window must be idle, so this is deliberately longer than any boot transient. */
const WINDOW_SECONDS = 60
const BOOT_TIMEOUT_MS = 90_000

function freePort() {
  // 9600-9899 is outside the ports preview.mjs defaults to, so a developer's own preview on 9463
  // is neither reused nor killed by this check.
  return 9600 + Math.floor(Math.random() * 300)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitForPort(port, deadline) {
  while (Date.now() < deadline) {
    try {
      const pages = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) })
        .then((response) => response.json())
      const product = pages.filter((page) => page.type === 'page' && !page.url.startsWith('devtools:'))
      if (product.length === 1) return true
    } catch {
      // Not listening yet; keep waiting until the deadline.
    }
    await sleep(500)
  }
  return false
}

function run(command, args, options) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8') })
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8') })
    const timer = setTimeout(() => child.kill('SIGKILL'), options.timeoutMs ?? 120_000)
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      resolve({ code, signal, stdout, stderr })
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      resolve({ code: null, signal: null, stdout, stderr: `${stderr}\n${String(error)}` })
    })
  })
}

export async function checkSageIdleRender({ repoRoot }) {
  const preview = join(repoRoot, PREVIEW)
  const probe = join(repoRoot, PROBE)
  for (const required of [preview, probe]) {
    if (!existsSync(required)) {
      return { passed: false, violations: [`治理仪器缺失：${required} 不存在——判据没了，不是判据通过了`] }
    }
  }

  const port = freePort()
  const evidence = mkdtempSync(join(tmpdir(), 'sage-idle-render-'))
  // preview.mjs reads `SAGE_ROOT` (not a HOME variable) and derives its fake HOME as a sibling of
  // that root. Pointing SAGE_ROOT at a private temp dir is what keeps this run out of the
  // developer's real `.sage-preview`: without it the check would reuse — and then kill — the
  // instance they are looking at.
  const isolatedRoot = mkdtempSync(join(tmpdir(), 'sage-idle-root-'))
  let previewChild

  try {
    // `stdio: 'ignore'` is deliberate and load-bearing. The first version piped stdout/stderr and
    // attached listeners with no reader draining them while we awaited the port: the child filled
    // the 64 KiB pipe buffer (Electron is chatty), blocked on write, and never came up — the check
    // hung for 900 s (measured 2026-11-07). A boot log nobody prints is worth less than a probe
    // that returns, so the pipe is dropped entirely rather than half-consumed.
    // ADR-0040: a child started from `process.execPath` is the host Electron under pnpm, and it
    // exits 0 with no output. `nodeCommand()` carries the ELECTRON_RUN_AS_NODE half with it — which
    // is exactly why the pair must travel together and `node-interpreter` checks that it does.
    const { command, env } = nodeCommand()
    previewChild = spawn(command, [preview, '--use-mock-keychain'], {
      cwd: repoRoot,
      detached: process.platform !== 'win32',
      stdio: 'ignore',
      env: {
        ...env,
        SAGE_TRIAL_MODE: '1',
        SAGE_CDP_PORT: String(port),
        SAGE_ROOT: isolatedRoot,
      },
    })

    const ready = await waitForPort(port, Date.now() + BOOT_TIMEOUT_MS)
    if (!ready) {
      return {
        passed: false,
        violations: [
          `空闲渲染无法测量：产品窗口在 ${String(BOOT_TIMEOUT_MS / 1000)} 秒内没有出现在端口 ${String(port)} 上。`
          + '手工复现：SAGE_TRIAL_MODE=1 SAGE_ROOT=<tmp> SAGE_CDP_PORT=<port> node apps/sage-shell/scripts/preview.mjs --use-mock-keychain',
        ],
      }
    }

    const probeRun = await run(command, [probe, evidence, String(port), '--seconds', String(WINDOW_SECONDS)], {
      cwd: repoRoot,
      env,
      timeoutMs: (WINDOW_SECONDS + 60) * 1000,
    })

    const reportPath = join(evidence, 'idle-render.json')
    if (!existsSync(reportPath)) {
      return {
        passed: false,
        violations: [
          `空闲渲染探针没有产出读数（退出码 ${String(probeRun.code ?? 'null')}）——`
          + `「读不到」按失败处理，不是通过。${probeRun.stderr.split('\n').slice(-3).join(' / ')}`,
        ],
      }
    }

    let report
    try {
      report = JSON.parse(readFileSync(reportPath, 'utf8'))
    } catch {
      return { passed: false, violations: ['空闲渲染读数无法解析——按失败处理'] }
    }

    const violations = Array.isArray(report.failures) ? [...report.failures] : []
    if (typeof report.productFrames !== 'number') {
      violations.push('读数缺少 productFrames——判据字段缺失，按失败处理')
    }
    const note = `productFrames=${String(report.productFrames)}（${String(report.windowSeconds)}s 窗口）；`
      + `报告项 style=${String(report.styleDelta)} layout=${String(report.layoutDelta)} cpu=${String(report.taskDeltaMs)}ms`
    return { passed: violations.length === 0, violations, note }
  } finally {
    // Always stop the instance this check started: a surviving preview would keep the port busy
    // and make the next run measure a window it does not own.
    if (previewChild !== undefined && previewChild.exitCode === null) {
      // Kill the entire detached process group so Electron/Host/GPU helpers never leak as orphans.
      const pid = previewChild.pid
      const killTree = (signal) => {
        if (typeof pid === 'number' && process.platform !== 'win32') {
          try { process.kill(-pid, signal); return } catch { /* fall back to direct child */ }
        }
        try { previewChild.kill(signal) } catch { /* already exited */ }
      }
      killTree('SIGTERM')
      await sleep(500)
      killTree('SIGKILL')
      await sleep(300)
    }
    rmSync(evidence, { recursive: true, force: true })
    rmSync(isolatedRoot, { recursive: true, force: true })
  }
}
