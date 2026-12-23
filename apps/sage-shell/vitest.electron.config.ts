import { readFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

function readProductVersion(): string {
  const configPath = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'packaging-sage', 'product.json')
  const parsed = JSON.parse(readFileSync(configPath, 'utf8')) as { readonly version?: unknown }
  const version = typeof parsed.version === 'string' ? parsed.version.trim() : ''
  if (!/^\d+\.\d+\.\d+$/u.test(version)) {
    throw new Error(`packaging-sage/product.json version must match SemVer (got ${JSON.stringify(parsed.version)})`)
  }
  return version
}

const ELECTRON_MAX_WORKERS = process.env.CI === 'true' || process.env.CI === '1'
  ? 1
  : Math.max(1, Math.min(4, Math.floor(cpus().length / 2)))

/**
 * The Electron-heavy segment: every spec that boots a real Sage.app / real Host / real window.
 *
 * Why this segment exists (2026-10-23): the gate ran the whole suite as ONE step with a 300 s
 * budget. Measured, the suite takes 227 s — 72 s of headroom — and these eleven specs each spend
 * 30–180 s launching real processes. One slow launch under load pushed the whole step past the
 * budget, and the step then reported all 2829 tests as failed. That is a granularity defect: a
 * 180 s window probe timing out says nothing about the 2818 unit tests beside it.
 *
 * Keep this list in sync with `packaged-first-run` additions. A spec belongs here when it spawns
 * Electron, the Host, or a packaged app bundle — not merely when it is slow.
 */
export const ELECTRON_SPECS = [
  'test/all-pages-sweep.spec.ts',
  'test/artifact-set-recording.spec.ts',
  'test/desktop-experts-window.spec.ts',
  'test/desktop-first-run.spec.ts',
  'test/desktop-send.spec.ts',
  'test/excel-diff-real.spec.ts',
  'test/draft-custody-dispatch.spec.ts',
  'test/packaged-first-run.spec.ts',
  'test/sage-fixture-projection-window.spec.ts',
  'test/sage-frame-policy-window.spec.ts',
  'test/session-control-real.spec.ts',
  'test/wave4-electron-partition.spec.ts',
  'test/zero-telemetry-cold-start.spec.ts',
] as const

export default defineConfig({
  define: { __SAGE_PRODUCT_VERSION__: JSON.stringify(readProductVersion()) },
  test: {
    environment: 'node',
    include: [...ELECTRON_SPECS],
    // Every Electron spec runs against its own mktemp SAGE_ROOT and dynamic ports, while
    // build-production-library.ts serializes builds via Atomics.wait + SHA-256 stamp.
    // Scale worker count by host CPU capacity (1 on 3-core macos-15 CI runners to avoid fseventsd
    // saturation during materialize; up to 4 on local Apple Silicon workstations).
    fileParallelism: ELECTRON_MAX_WORKERS > 1,
    maxWorkers: ELECTRON_MAX_WORKERS,
    testTimeout: 240_000,
    hookTimeout: 240_000,
  },
})
