/**
 * Shared low-level support for the cross-stack Epoch 1.4 acceptance harness.
 *
 * Contains dynamic toolchain/repository discovery, isolated temporary-path ownership,
 * resource stop tracking, local HTTP helpers and cleanupAll(). All paths are discovered
 * dynamically; only resources created and tracked by this process are ever removed.
 */
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const TMP_ROOT = '/private/tmp'
const DEFAULT_EXTRACT_DEST = join(TMP_ROOT, 'sage20-h4-wire')
const DEFAULT_PG_PORT = 55433
const DEFAULT_PG_DIR = join(TMP_ROOT, 'sage_pg16_xstack_55433')
const DEFAULT_PG_DB = 'sage_xstack_h4'
const FORBIDDEN_PORTS = new Set([55432])
const EVIDENCE_DIR = join(TMP_ROOT, 'sage-batch4-evidence')
const SELFTEST_EVIDENCE_PATH = join(EVIDENCE_DIR, 'xstack-harness-selftest.json')

const SAGE20_BRANCH = 'fix/stage2-audit-20261223'
const DEFAULT_OIDC_ISSUER = 'https://auth.sage-xstack.test/oidc'
const DEFAULT_AUDIENCE = 'https://api.sagegogo.com'
const DEFAULT_CLIENT_ID = 'sage-desktop'
const DEFAULT_SCOPE = 'desktop.commerce.read'

const DEFAULT_DJANGO_PORT_WAIT_MS = 45_000
const PG_READY_TIMEOUT_MS = 30_000

/** Shared constants for callers that want to avoid duplicating default values. */
export const XSTACK_DEFAULTS = Object.freeze({
  extractDest: DEFAULT_EXTRACT_DEST,
  pgPort: DEFAULT_PG_PORT,
  pgDir: DEFAULT_PG_DIR,
  pgDb: DEFAULT_PG_DB,
  oidcIssuer: DEFAULT_OIDC_ISSUER,
  audience: DEFAULT_AUDIENCE,
  clientId: DEFAULT_CLIENT_ID,
  scope: DEFAULT_SCOPE,
  evidenceDir: EVIDENCE_DIR,
  selfTestEvidencePath: SELFTEST_EVIDENCE_PATH,
})

// Resources created by this process (used by cleanupAll). Only tracked items are ever removed.
let ownedDirs = [] // [{ path, label }]
const ownedFiles = new Map() // path -> label
const activeStops = new Set() // idempotent stop functions, in creation order

let cachedSage20Root = null
let cachedPython = null
let cachedPgBinDir = null

// ---------------------------------------------------------------------------
// Small generic helpers
// ---------------------------------------------------------------------------

function tailText(value, limit = 3000) {
  if (value === undefined || value === null) return ''
  const text = String(value).trim()
  return text.length > limit ? `...${text.slice(-limit)}` : text
}

function wrapCommandError(label, argv, error) {
  const status = error && typeof error.status === 'number' ? ` status=${error.status}` : ''
  const signal = error && error.signal ? ` signal=${error.signal}` : ''
  const parts = [`${label} failed: ${error?.message ?? String(error)} (argv: ${argv.join(' ')})${status}${signal}`]
  const stderr = tailText(error?.stderr)
  const stdout = tailText(error?.stdout, 1500)
  if (stderr) parts.push(`stderr: ${stderr}`)
  if (stdout) parts.push(`stdout: ${stdout}`)
  const wrapped = new Error(parts.join(' | '), { cause: error })
  if (error && typeof error.code === 'string') wrapped.code = error.code
  return wrapped
}

function execCapture(argv, { label = argv[0], timeoutMs = 30_000, cwd, env, maxBuffer = 16 * 1024 * 1024 } = {}) {
  try {
    return execFileSync(argv[0], argv.slice(1), {
      cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: timeoutMs, maxBuffer,
    })
  } catch (error) {
    throw wrapCommandError(label, argv, error)
  }
}

function delay(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms))
}

async function waitFor(predicate, timeoutMs, intervalMs = 100) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if (await predicate()) return true
    if (Date.now() >= deadline) return false
    await delay(intervalMs)
  }
}

function isPidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

function assertAllowedPort(port, label) {
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${label}: port must be an integer in 1..65535, got ${String(port)}`)
  }
  if (FORBIDDEN_PORTS.has(port)) {
    throw new Error(`${label}: port ${port} is reserved by another process and must not be used`)
  }
}

function assertSafeTempPath(target, label) {
  const normalized = resolve(target)
  const home = process.env.HOME ? resolve(process.env.HOME) : null
  if (normalized === '/' || (home !== null && (normalized === home || normalized.startsWith(`${home}/`)))) {
    throw new Error(`${label}: refusing unsafe path ${normalized}`)
  }
  if (!(normalized === TMP_ROOT || normalized.startsWith(`${TMP_ROOT}/`))) {
    throw new Error(`${label}: path must be under ${TMP_ROOT}, got ${normalized}`)
  }
  return normalized
}

function markOwnedDir(target, label) {
  if (!ownedDirs.some((entry) => entry.path === target)) ownedDirs.push({ path: target, label })
}

function trackOwnedFile(path, label) {
  ownedFiles.set(path, label)
  return path
}

function trackResource(stopFn) {
  activeStops.add(stopFn)
  return stopFn
}

function makeIdempotentStop(fn) {
  let promise
  return () => {
    if (promise === undefined) {
      promise = Promise.resolve().then(fn).catch((error) => {
        promise = undefined
        throw error
      })
    }
    return promise
  }
}

function isPortListening(host, port, timeoutMs = 500) {
  return new Promise((resolvePromise) => {
    let settled = false
    const socket = net.connect({ host, port })
    const finish = (value) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolvePromise(value)
    }
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

function httpJson({
  host = '127.0.0.1', port, path = '/', method = 'GET', headers = {}, timeoutMs = 5000, maxBytes = 262_144,
}) {
  return new Promise((resolvePromise, rejectPromise) => {
    let settled = false
    let timer = null
    const done = (ok, value) => {
      if (settled) return
      settled = true
      if (timer !== null) clearTimeout(timer)
      if (ok) resolvePromise(value)
      else rejectPromise(value)
    }
    const req = http.request({
      host,
      port,
      path,
      method,
      headers: { Accept: 'application/json', Connection: 'close', ...headers },
      agent: false,
    }, (res) => {
      const chunks = []
      let total = 0
      res.on('data', (chunk) => {
        total += chunk.length
        if (total <= maxBytes) chunks.push(chunk)
      })
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json = null
        try { json = JSON.parse(text) } catch { /* non-JSON body is preserved in text */ }
        done(true, { status: res.statusCode ?? 0, headers: res.headers, text, json })
      })
      res.on('error', (error) => done(false, new Error(
        `httpJson: response error: ${error.message}`, { cause: error },
      )))
    })
    timer = setTimeout(() => {
      req.destroy(new Error(`httpJson: timeout after ${timeoutMs}ms`))
    }, timeoutMs)
    timer.unref?.()
    req.on('error', (error) => done(false, new Error(
      `httpJson ${method} ${path} on ${host}:${port} failed: ${error.message}`, { cause: error },
    )))
    req.end()
  })
}

// ---------------------------------------------------------------------------
// Dynamic repository / toolchain discovery
// ---------------------------------------------------------------------------

function resolveSage20Root() {
  if (cachedSage20Root !== null) return cachedSage20Root
  const here = dirname(fileURLToPath(import.meta.url))
  const top = execCapture(['git', '-C', here, 'rev-parse', '--show-toplevel'], {
    label: 'discover Sage repository root', timeoutMs: 15_000,
  }).trim()
  const candidate = process.env.SAGE20_ROOT ? resolve(process.env.SAGE20_ROOT) : resolve(dirname(top), 'Sage-2.0')
  const resolvedTop = execCapture(['git', '-C', candidate, 'rev-parse', '--show-toplevel'], {
    label: `discover Sage-2.0 repository root (${candidate})`, timeoutMs: 15_000,
  }).trim()
  cachedSage20Root = resolvedTop
  return cachedSage20Root
}

function resolvePythonExecutable() {
  if (cachedPython !== null) return cachedPython
  const sage20Root = resolveSage20Root()
  const candidate = process.env.SAGE20_PYTHON
    ? resolve(process.env.SAGE20_PYTHON)
    : join(sage20Root, '.venv', 'bin', 'python')
  if (!existsSync(candidate)) {
    throw new Error(`Sage-2.0 python executable not found: ${candidate} (set SAGE20_PYTHON to override)`)
  }
  cachedPython = candidate
  return cachedPython
}

function findOnPath(executable) {
  const dirs = (process.env.PATH ?? '').split(':').filter(Boolean)
  for (const dir of dirs) {
    const candidate = join(dir, executable)
    if (existsSync(candidate)) return candidate
  }
  return null
}

function pgMajorVersion(pgCtlPath) {
  try {
    const versionText = execFileSync(pgCtlPath, ['--version'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000,
    }).trim()
    const match = /\(PostgreSQL\)\s+(\d+)\./.exec(versionText)
    return match ? Number(match[1]) : null
  } catch {
    return null
  }
}

function resolvePg16BinDir() {
  if (cachedPgBinDir !== null) return cachedPgBinDir
  const required = ['initdb', 'pg_ctl', 'createdb', 'pg_isready']
  const candidates = []
  if (process.env.SAGE_PG16_BIN) candidates.push(resolve(process.env.SAGE_PG16_BIN))
  candidates.push(
    '/opt/homebrew/opt/postgresql@16/bin',
    '/usr/local/opt/postgresql@16/bin',
    '/Applications/Postgres.app/Contents/Versions/16/bin',
  )
  for (const cellarRoot of ['/opt/homebrew/Cellar/postgresql@16', '/usr/local/Cellar/postgresql@16']) {
    if (!existsSync(cellarRoot)) continue
    try {
      for (const version of readdirSync(cellarRoot).sort().reverse()) {
        candidates.push(join(cellarRoot, version, 'bin'))
      }
    } catch { /* ignore unreadable Cellar entries */ }
  }
  const pgConfig = findOnPath('pg_config')
  if (pgConfig !== null) {
    try {
      const bindir = execFileSync(pgConfig, ['--bindir'], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000,
      }).trim()
      if (bindir) candidates.push(bindir)
    } catch { /* ignore unusable pg_config */ }
  }
  const seen = new Set()
  for (const dir of candidates) {
    if (seen.has(dir)) continue
    seen.add(dir)
    if (!required.every((name) => existsSync(join(dir, name)))) continue
    if (pgMajorVersion(join(dir, 'pg_ctl')) === 16) {
      cachedPgBinDir = dir
      return dir
    }
  }
  throw new Error(
    `PostgreSQL 16 binaries not found (checked: ${[...seen].join(', ') || 'none'}); set SAGE_PG16_BIN to a PostgreSQL 16 bin directory`,
  )
}

function pgBin(name) {
  return join(resolvePg16BinDir(), name)
}

function baseTestProcessEnv() {
  const keep = [
    'PATH', 'HOME', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ',
    'USER', 'LOGNAME', 'SHELL', 'SSL_CERT_FILE', 'SSL_CERT_DIR',
  ]
  const env = {}
  for (const key of keep) {
    if (process.env[key] !== undefined) env[key] = process.env[key]
  }
  return env
}

function buildDjangoEnv({
  dest, dbName, dbPort, dbHost = '127.0.0.1', dbUser = 'postgres', env = {},
}) {
  const merged = {
    ...baseTestProcessEnv(),
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    PYTHONUNBUFFERED: '1',
    DJANGO_SETTINGS_MODULE: 'backend.settings',
    SAGE_ENV: 'test',
    SAGE_SECRET_KEY: randomBytes(48).toString('base64url'),
    SAGE_ALLOWED_HOSTS: '127.0.0.1,localhost',
    SAGE_DB_NAME: dbName,
    SAGE_DB_USER: dbUser,
    SAGE_DB_PASSWORD: '',
    SAGE_DB_HOST: dbHost,
    SAGE_DB_PORT: String(dbPort),
    SAGE_MEDIA_ROOT: join(resolve(dest), 'tmp', 'avatars'),
  }
  for (const [key, value] of Object.entries(env ?? {})) {
    if (value !== undefined && value !== null) merged[key] = String(value)
  }
  // Never allow Python bytecode writes into the Sage-2.0 checkout or the extracted copy.
  merged.PYTHONDONTWRITEBYTECODE = '1'
  return merged
}

function parseResultMarker(stdout, marker, label) {
  const lines = String(stdout).split(/\r?\n/)
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].trim()
    if (!line.startsWith(marker)) continue
    try {
      return JSON.parse(line.slice(marker.length))
    } catch (error) {
      throw new Error(`${label}: invalid result JSON: ${error.message}`, { cause: error })
    }
  }
  throw new Error(`${label}: result marker ${marker} missing from python output: ${tailText(stdout, 1500)}`)
}


// ---------------------------------------------------------------------------
// 7. getFreePort / cleanupAll
// ---------------------------------------------------------------------------

/**
 * Allocate a free ephemeral TCP port on 127.0.0.1, excluding reserved ports 55432 and 55433.
 * @param {{ host?: string, exclude?: number[] }} [options]
 * @returns {Promise<number>}
 */
export async function getFreePort({ host = '127.0.0.1', exclude = [] } = {}) {
  const forbidden = new Set([55432, 55433, ...exclude.map((value) => Number(value))])
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const port = await new Promise((resolvePromise, rejectPromise) => {
      const server = net.createServer()
      server.once('error', (error) => {
        rejectPromise(new Error(`getFreePort: bind failed on ${host}: ${error.message}`, { cause: error }))
      })
      server.listen(0, host, () => {
        const address = server.address()
        const bound = typeof address === 'object' && address !== null ? address.port : 0
        server.close((closeError) => {
          if (closeError) {
            rejectPromise(new Error(`getFreePort: close failed: ${closeError.message}`, { cause: closeError }))
            return
          }
          resolvePromise(bound)
        })
      })
    })
    if (Number.isSafeInteger(port) && port >= 1024 && !forbidden.has(port)) return port
  }
  throw new Error('getFreePort: unable to allocate a non-reserved ephemeral port')
}

/**
 * Stop every resource started by this module (reverse creation order), then delete only the
 * temporary directories and files that this process created and tracked. Idempotent.
 * @returns {Promise<{ cleaned: boolean, stopped: number, removedFiles: number, removedDirs: number }>}
 */
export async function cleanupAll() {
  const errors = []
  let stopped = 0
  for (const stop of [...activeStops].reverse()) {
    try {
      await stop()
      activeStops.delete(stop)
      stopped += 1
    } catch (error) {
      errors.push(`stop failed: ${error?.message ?? String(error)}`)
    }
  }
  if (errors.length > 0) {
    // Keep owned directories tracked for a later retry when a process is still alive.
    throw new Error(`cleanupAll failed to stop resources: ${errors.join('; ')}`)
  }
  let removedFiles = 0
  for (const [path, label] of [...ownedFiles.entries()]) {
    try {
      rmSync(path, { force: true })
      ownedFiles.delete(path)
      removedFiles += 1
    } catch (error) {
      errors.push(`remove ${label} ${path}: ${error?.message ?? String(error)}`)
    }
  }
  let removedDirs = 0
  for (const entry of [...ownedDirs].reverse()) {
    try {
      assertSafeTempPath(entry.path, `cleanupAll (${entry.label})`)
      rmSync(entry.path, { recursive: true, force: true })
      ownedDirs = ownedDirs.filter((item) => item !== entry)
      removedDirs += 1
    } catch (error) {
      errors.push(`remove ${entry.label} ${entry.path}: ${error?.message ?? String(error)}`)
    }
  }
  if (errors.length > 0) {
    throw new Error(`cleanupAll failed: ${errors.join('; ')}`)
  }
  return {
    cleaned: true, stopped, removedFiles, removedDirs,
  }
}


// Re-exported helpers used by the harness and acceptance entrypoints.
export {
  DEFAULT_AUDIENCE, DEFAULT_CLIENT_ID, DEFAULT_DJANGO_PORT_WAIT_MS, DEFAULT_EXTRACT_DEST,
  DEFAULT_OIDC_ISSUER, DEFAULT_PG_DB, DEFAULT_PG_DIR, DEFAULT_PG_PORT, DEFAULT_SCOPE,
  EVIDENCE_DIR, PG_READY_TIMEOUT_MS, SAGE20_BRANCH, SELFTEST_EVIDENCE_PATH, TMP_ROOT,
  assertAllowedPort, assertSafeTempPath, buildDjangoEnv, delay, execCapture, httpJson,
  findOnPath, isPidAlive, isPortListening, makeIdempotentStop, markOwnedDir,
  parseResultMarker, pgBin, pgMajorVersion, resolvePg16BinDir, resolvePythonExecutable,
  resolveSage20Root, tailText, trackOwnedFile, trackResource, waitFor, wrapCommandError,
}
