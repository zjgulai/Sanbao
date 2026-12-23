/**
 * SAGE-W5-04: zero-telemetry gate.
 *
 * The product claim is narrow and testable: Sage ships no third-party analytics/telemetry SDK and
 * contacts no analytics host. Two layers:
 *
 *   A. Static scan of every shipped source file under `apps/sage-shell/src`, the packaging
 *      scripts/definition under `packaging-sage/`, and the built renderer bundle when present
 *      (`lib/main/desktop-bundle.js`). Any analytics host string or analytics SDK import specifier
 *      is a violation. The scan refuses an empty file list (P-02), so a mis-rooted run cannot pass
 *      by scanning nothing.
 *   B. `checkObservedLifecycleRequests(requests)`: accepts the URL hosts observed during a cold
 *      start (a 30s idle observation recorded by the Electron probe into the observation file)
 *      and fails on any analytics host. A missing, malformed, short, or empty observation is a
 *      violation (P-02), never a passed runtime proof.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

export const ZERO_TELEMETRY_OBSERVATION_SCHEMA = 'sage.zero-telemetry.observation.v1'
export const ZERO_TELEMETRY_OBSERVATION_PROBE = 'zero-telemetry-cold-start-probe'
export const ZERO_TELEMETRY_MIN_IDLE_MS = 30_000
export const ZERO_TELEMETRY_OBSERVATION_REL_PATH = join('tmp', 'outputs', 'zero-telemetry-cold-start-observation.json')

export function zeroTelemetryObservationPath(repoRoot) {
  const override = typeof process.env.SAGE_ZERO_TELEMETRY_OBSERVATION_FILE === 'string'
    && process.env.SAGE_ZERO_TELEMETRY_OBSERVATION_FILE.trim() !== ''
    ? process.env.SAGE_ZERO_TELEMETRY_OBSERVATION_FILE.trim()
    : null
  return override ?? join(repoRoot, ZERO_TELEMETRY_OBSERVATION_REL_PATH)
}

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
  // 国内遥测/统计分析/APM 域名（SANBAO-38）：按具体域名后缀匹配，避免误伤业务域名。
  /hm\.baidu\.com/iu,
  /tongji\.baidu\.com/iu,
  /mta\.qq\.com/iu,
  /pingjs\.qq\.com/iu,
  /beacon\.qq\.com/iu,
  /umeng(?:cloud)?\.com/iu,
  /talkingdata\.(?:com|net)/iu,
  /growingio\.com/iu,
  /sensorsdata\.(?:cn|com)/iu,
  /cnzz\.com/iu,
  /analysys\.cn/iu,
  /zhugeio\.com/iu,
  /thinkingdata\.(?:cn|io)/iu,
  /snssdk\.com/iu,
  /bytedance\.net/iu,
  /getui\.com/iu,
  /igexin\.com/iu,
  /jiguang\.cn/iu,
  /fundebug\.(?:com|cn)/iu,
  /oneapm\.com/iu,
  /tingyun\.com/iu,
])

export const TELEMETRY_SDK_IMPORT_RE = /(?:from\s+['"]|require\(\s*['"]|import\(\s*['"])(?:@sentry\/[a-z-]+|posthog-node|posthog-js|mixpanel-browser|amplitude-js|@amplitude\/analytics-browser|@segment\/analytics-node|bugsnag|@bugsnag\/js|firebase\/analytics|sa-sdk-javascript|@sensorsdata\/[a-z0-9-]+|growingio|@growingio\/[a-z0-9-]+|umeng-analytics|@umeng\/[a-z0-9-]+|talkingdata|@talkingdata\/[a-z0-9-]+|thinkingdata|@thinkingdata\/[a-z0-9-]+|zhugeio|fundebug|fundebug-js|oneapm|oneapm-js)['"]/u

const SCAN_EXT_RE = /\.(?:ts|tsx|mjs|js|sh)$/u
const SKIP_DIR_NAMES = new Set(['node_modules', '.git', 'dist', 'coverage'])
const PACKAGING_SKIP_DIR_NAMES = new Set([...SKIP_DIR_NAMES, 'staging', 'release'])

export function collectTelemetryScanFiles(repoRoot) {
  const files = []
  const walk = (dir, skipDirNames = SKIP_DIR_NAMES) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (skipDirNames.has(entry.name)) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full, skipDirNames)
      else if (SCAN_EXT_RE.test(entry.name)) files.push({ path: relative(repoRoot, full), text: readFileSync(full, 'utf8') })
    }
  }
  const srcRoot = join(repoRoot, 'apps', 'sage-shell', 'src')
  if (existsSync(srcRoot)) walk(srcRoot)
  const packagingRoot = join(repoRoot, 'packaging-sage')
  if (existsSync(packagingRoot)) walk(packagingRoot, PACKAGING_SKIP_DIR_NAMES)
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
  let observation = input?.observedRequests
  if (observation === undefined && typeof input?.observationPath === 'string' && input.observationPath !== '') {
    const loaded = readZeroTelemetryObservation(input.observationPath)
    if (loaded.state === 'missing') {
      violations.push(`缺少冷启动运行时观察：观察文件不存在（${input.observationPath}）；先运行 zero-telemetry 冷启动探针`)
    } else if (loaded.state === 'invalid') {
      violations.push(`冷启动运行时观察无效：${loaded.reason}`)
    } else {
      observation = loaded.observedRequests
    }
  }
  let observationNote = 'runtime observation missing'
  if (observation === undefined) {
    violations.push('缺少冷启动运行时观察：未提供观察文件或观测请求；不得只凭静态扫描通过（P-02）')
  } else {
    const observed = checkObservedLifecycleRequests(observation)
    violations.push(...observed.violations)
    observationNote = observed.note
  }
  return {
    passed: violations.length === 0,
    violations,
    note: `scanned ${String(files.length)} shipped source/bundle + packaging-sage files; ${observationNote}`,
  }
}

export function readZeroTelemetryObservation(filePath) {
  if (!existsSync(filePath)) return { state: 'missing' }
  let parsed
  try {
    parsed = JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return { state: 'invalid', reason: '观察文件不是合法 JSON' }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { state: 'invalid', reason: '观察文件不是对象' }
  }
  if (parsed.schemaVersion !== ZERO_TELEMETRY_OBSERVATION_SCHEMA) {
    return { state: 'invalid', reason: `schemaVersion 不是 ${ZERO_TELEMETRY_OBSERVATION_SCHEMA}` }
  }
  if (parsed.kind !== 'zero-telemetry-cold-start') {
    return { state: 'invalid', reason: 'kind 不是 zero-telemetry-cold-start' }
  }
  if (parsed.probe !== ZERO_TELEMETRY_OBSERVATION_PROBE) {
    return { state: 'invalid', reason: `probe 不是 ${ZERO_TELEMETRY_OBSERVATION_PROBE}` }
  }
  if (parsed.completed !== true) {
    return { state: 'invalid', reason: '探针未完成（completed !== true）' }
  }
  if (parsed.observerReachable !== true) {
    return { state: 'invalid', reason: '探针未证明 webRequest 观察者可达（observerReachable !== true）' }
  }
  if (typeof parsed.idleMs !== 'number' || !Number.isFinite(parsed.idleMs) || parsed.idleMs < ZERO_TELEMETRY_MIN_IDLE_MS) {
    return { state: 'invalid', reason: `静置时长不足 ${String(ZERO_TELEMETRY_MIN_IDLE_MS)}ms（实际 ${String(parsed.idleMs)}）` }
  }
  if (!Array.isArray(parsed.observedRequests) || parsed.observedRequests.length === 0) {
    return { state: 'invalid', reason: 'observedRequests 为空：空观察不得判绿（P-02）' }
  }
  if (!parsed.observedRequests.every((entry) => typeof entry === 'string' && entry.trim() !== '')) {
    return { state: 'invalid', reason: 'observedRequests 含非字符串或空条目' }
  }
  return { state: 'read', observedRequests: parsed.observedRequests }
}

/** Accepts the request URLs observed during a cold-start idle window; any analytics host fails.
 *  An empty observation is a failure (P-02), never a vacuous pass. */
export function checkObservedLifecycleRequests(requests) {
  if (!Array.isArray(requests)) return { passed: false, violations: ['observedRequests 必须是数组'], note: 'invalid observation' }
  if (requests.length === 0) {
    return { passed: false, violations: ['空观察必须判红：冷启动探针未观察到任何请求（P-02）'], note: 'observed 0 outbound requests; empty observation rejected' }
  }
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
