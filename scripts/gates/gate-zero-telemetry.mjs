/**
 * SAGE-W5-04: zero-telemetry gate.
 *
 * The product claim is narrow and testable: Sage ships no third-party analytics/telemetry SDK and
 * contacts no analytics host. Two layers:
 *
 *   A. Static scan of every shipped source file under `apps/sage-shell/src` and of the built
 *      renderer bundle when present (`lib/main/desktop-bundle.js`). Any analytics host string or
 *      analytics SDK import specifier is a violation. The scan refuses an empty file list (P-02),
 *      so a mis-rooted run cannot pass by scanning nothing.
 *   B. `checkObservedLifecycleRequests(requests)`: accepts the URL hosts observed during a cold
 *      start (a 30s idle observation recorded by the Electron probe when one is available) and
 *      fails on any analytics host. Absent observation is reported as "no runtime observation
 *      input", never as a passed runtime proof.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

export const TELEMETRY_HOST_PATTERNS = Object.freeze([
  /google-analytics\.com/iu,
  /googletagmanager\.com/iu,
  /segment\.io|api\.segment\.com/iu,
  /mixpanel\.com/iu,
  /amplitude\.com/iu,
  /posthog\.com/iu,
  /sentry\.io/iu,
  /bugsnag\.com/iu,
  /datadoghq\.com/iu,
  /doubleclick\.net/iu,
  /hotjar\.com/iu,
  /fullstory\.com/iu,
  /appcenter\.ms/iu,
  /crashlytics\.com/iu,
])

export const TELEMETRY_SDK_IMPORT_RE = /(?:from\s+['"]|require\(\s*['"]|import\(\s*['"])(?:@sentry\/[a-z-]+|posthog-node|posthog-js|mixpanel-browser|amplitude-js|@amplitude\/analytics-browser|@segment\/analytics-node|bugsnag|@bugsnag\/js|firebase\/analytics)['"]/u

const SCAN_EXT_RE = /\.(?:ts|tsx|mjs|js)$/u
const SKIP_DIR_NAMES = new Set(['node_modules', '.git', 'dist', 'coverage'])

export function collectTelemetryScanFiles(repoRoot) {
  const files = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIR_NAMES.has(entry.name)) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (SCAN_EXT_RE.test(entry.name)) files.push({ path: relative(repoRoot, full), text: readFileSync(full, 'utf8') })
    }
  }
  const srcRoot = join(repoRoot, 'apps', 'sage-shell', 'src')
  if (existsSync(srcRoot)) walk(srcRoot)
  const bundle = join(repoRoot, 'apps', 'sage-shell', 'lib', 'main', 'desktop-bundle.js')
  if (existsSync(bundle)) files.push({ path: relative(repoRoot, bundle), text: readFileSync(bundle, 'utf8') })
  return files
}

export function checkZeroTelemetry(input) {
  const files = input?.files ?? []
  if (files.length === 0) {
    return { passed: false, violations: ['空射程必须判红：没有可扫描的源码或产物文件'], note: 'scanned 0 files' }
  }
  const violations = []
  for (const file of files) {
    for (const pattern of TELEMETRY_HOST_PATTERNS) {
      const match = pattern.exec(file.text)
      if (match !== null) violations.push(`${file.path}: 命中遥测/分析域名 ${match[0]}`)
    }
    if (TELEMETRY_SDK_IMPORT_RE.test(file.text)) violations.push(`${file.path}: 引用遥测/分析 SDK`)
  }
  const observation = input?.observedRequests
  let observationNote = 'no runtime observation input (static scan only)'
  if (observation !== null && observation !== undefined) {
    const observed = checkObservedLifecycleRequests(observation)
    violations.push(...observed.violations)
    observationNote = observed.note
  }
  return {
    passed: violations.length === 0,
    violations,
    note: `scanned ${String(files.length)} shipped source/bundle files; ${observationNote}`,
  }
}

/** Accepts the request URLs observed during a cold-start idle window; any analytics host fails. */
export function checkObservedLifecycleRequests(requests) {
  if (!Array.isArray(requests)) return { passed: false, violations: ['observedRequests 必须是数组'], note: 'invalid observation' }
  if (requests.length === 0) return { passed: true, violations: [], note: 'observed 0 outbound requests' }
  const violations = []
  for (const raw of requests) {
    let host = ''
    try { host = new URL(String(raw)).hostname } catch { host = String(raw) }
    if (TELEMETRY_HOST_PATTERNS.some((pattern) => pattern.test(host))) {
      violations.push(`冷启动观察到遥测请求：${host}`)
    }
  }
  return {
    passed: violations.length === 0,
    violations,
    note: `observed ${String(requests.length)} outbound requests; telemetry hits ${String(violations.length)}`,
  }
}
