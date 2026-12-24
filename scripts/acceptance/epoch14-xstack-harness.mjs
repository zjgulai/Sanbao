/**
 * Reusable cross-stack Epoch 1.4 acceptance harness base.
 *
 * Every repository path is discovered dynamically (import.meta.url + git rev-parse) and every
 * random value comes from node:crypto. No third-party dependencies and no shell interpolation:
 * child processes are always spawned with argument arrays and without a shell.
 *
 * All exported lifecycle APIs are async and composable. Each resource registers an idempotent
 * stop function; `cleanupAll()` stops registered resources in reverse creation order and removes
 * only temporary paths owned and tracked by this process (never unknown pre-existing directories).
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import {
  createHash, createSign, generateKeyPairSync, randomBytes, randomUUID,
} from 'node:crypto'
import {
  chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync,
  writeFileSync,
} from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  DEFAULT_AUDIENCE, DEFAULT_CLIENT_ID, DEFAULT_DJANGO_PORT_WAIT_MS, DEFAULT_EXTRACT_DEST,
  DEFAULT_OIDC_ISSUER, DEFAULT_PG_DB, DEFAULT_PG_DIR, DEFAULT_PG_PORT, DEFAULT_SCOPE,
  EVIDENCE_DIR, PG_READY_TIMEOUT_MS, SAGE20_BRANCH, SELFTEST_EVIDENCE_PATH, TMP_ROOT, XSTACK_DEFAULTS,
  assertAllowedPort, assertSafeTempPath, buildDjangoEnv, cleanupAll, execCapture, getFreePort,
  httpJson, isPidAlive, isPortListening, makeIdempotentStop, markOwnedDir, parseResultMarker,
  pgBin, resolvePythonExecutable, resolveSage20Root, tailText, trackOwnedFile, trackResource, waitFor,
} from './epoch14-xstack-support.mjs'

export { XSTACK_DEFAULTS, cleanupAll, getFreePort, pgBin, resolvePythonExecutable }

const seededContexts = new Map() // userId -> { dest, dbName, port }

// ---------------------------------------------------------------------------
// 1. extractSage20
// ---------------------------------------------------------------------------

/**
 * Extract a clean snapshot of the Sage-2.0 branch tip into a temporary directory.
 * The destination is always replaced (rm -rf) to guarantee a clean copy of the latest HEAD.
 * @param {{ dest?: string }} [options]
 * @returns {Promise<{ dest: string, headSha: string }>}
 */
export async function extractSage20({ dest = DEFAULT_EXTRACT_DEST } = {}) {
  const target = assertSafeTempPath(dest, 'extractSage20.dest')
  const sage20Root = resolveSage20Root()
  const headSha = execCapture(['git', '-C', sage20Root, 'rev-parse', SAGE20_BRANCH], {
    label: `resolve ${SAGE20_BRANCH} head`, timeoutMs: 15_000,
  }).trim()
  if (!/^[0-9a-f]{40}$/u.test(headSha)) {
    throw new Error(`extractSage20: unexpected git head value for ${SAGE20_BRANCH}: ${headSha}`)
  }
  rmSync(target, { recursive: true, force: true })
  mkdirSync(target, { recursive: true })
  const tarPath = `${target}.archive-${randomBytes(6).toString('hex')}.tar`
  try {
    execCapture(['git', '-C', sage20Root, 'archive', '--format=tar', '-o', tarPath, headSha], {
      label: 'git archive Sage-2.0', timeoutMs: 180_000,
    })
    execCapture(['tar', '-xf', tarPath, '-C', target], {
      label: 'extract Sage-2.0 archive', timeoutMs: 240_000,
    })
  } catch (error) {
    rmSync(target, { recursive: true, force: true })
    throw error
  } finally {
    rmSync(tarPath, { force: true })
  }
  if (!existsSync(join(target, 'manage.py')) || !existsSync(join(target, 'backend', 'settings.py'))) {
    rmSync(target, { recursive: true, force: true })
    throw new Error(`extractSage20: archive of ${headSha} did not yield a Sage-2.0 tree at ${target}`)
  }
  markOwnedDir(target, 'sage20 archive extraction')
  return { dest: target, headSha }
}

// ---------------------------------------------------------------------------
// 2. startTempPg16
// ---------------------------------------------------------------------------

function readPostmasterPid(dir) {
  try {
    const firstLine = readFileSync(join(dir, 'postmaster.pid'), 'utf8').split(/\r?\n/u)[0].trim()
    const pid = Number(firstLine)
    return Number.isSafeInteger(pid) && pid > 0 ? pid : null
  } catch {
    return null
  }
}

async function terminatePid(pid, { graceMs = 3000, label = 'process' } = {}) {
  if (!isPidAlive(pid)) return
  try { process.kill(pid, 'SIGTERM') } catch { /* ESRCH handled by liveness check */ }
  const goneAfterTerm = await waitFor(() => !isPidAlive(pid), graceMs, 100)
  if (goneAfterTerm) return
  try { process.kill(pid, 'SIGKILL') } catch { /* ignore */ }
  const goneAfterKill = await waitFor(() => !isPidAlive(pid), 3000, 100)
  if (!goneAfterKill) {
    throw new Error(`${label}: pid ${pid} is still alive after SIGKILL`)
  }
}

/**
 * Initialize and start an isolated PostgreSQL 16 cluster on 127.0.0.1.
 * Refuses to touch an existing directory (live postmaster or otherwise) unless `reset: true`
 * is explicitly passed by the owning caller.
 * @param {{ port?: number, dir?: string, dbName?: string, reset?: boolean }} [options]
 * @returns {Promise<{ port: number, dir: string, dbName: string, dsn: string, stop: () => Promise<any> }>}
 */
export async function startTempPg16({
  port = DEFAULT_PG_PORT,
  dir = DEFAULT_PG_DIR,
  dbName = DEFAULT_PG_DB,
  reset = false,
} = {}) {
  assertAllowedPort(port, 'startTempPg16.port')
  const target = assertSafeTempPath(dir, 'startTempPg16.dir')
  if (typeof dbName !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,62}$/u.test(dbName)) {
    throw new Error(`startTempPg16: invalid dbName ${JSON.stringify(dbName)}`)
  }
  if (await isPortListening('127.0.0.1', port)) {
    throw new Error(`startTempPg16: port ${port} is already accepting connections; refusing to start a second instance`)
  }
  if (existsSync(target)) {
    const livePid = readPostmasterPid(target)
    if (livePid !== null && isPidAlive(livePid)) {
      throw new Error(
        `startTempPg16: ${target} already has a live postmaster (pid ${livePid}); refusing to touch it`,
      )
    }
    if (!reset) {
      throw new Error(
        `startTempPg16: ${target} already exists; refusing to delete an unowned directory (verify ownership and pass reset: true to replace)`,
      )
    }
    rmSync(target, { recursive: true, force: true })
  }
  const logPath = `${target}.server.log`
  const pgCtl = pgBin('pg_ctl')
  const initdb = pgBin('initdb')
  const createdb = pgBin('createdb')
  const pgIsready = pgBin('pg_isready')
  rmSync(logPath, { force: true })
  mkdirSync(dirname(target), { recursive: true })
  mkdirSync(target, { recursive: true, mode: 0o700 })
  const stop = makeIdempotentStop(async () => {
    const pid = readPostmasterPid(target)
    let pgCtlFailure = null
    try {
      execFileSync(pgCtl, ['-D', target, '-m', 'immediate', 'stop'], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000,
      })
    } catch (error) {
      pgCtlFailure = error
    }
    if (pid !== null && isPidAlive(pid)) {
      await terminatePid(pid, { graceMs: 3000, label: `startTempPg16 (${target})` })
    }
    if (pid !== null && isPidAlive(pid)) {
      throw new Error(`startTempPg16 stop: postmaster pid ${pid} still alive: ${pgCtlFailure?.message ?? 'unknown error'}`)
    }
    if (await isPortListening('127.0.0.1', port)) {
      const livePid = readPostmasterPid(target)
      if (livePid !== null && isPidAlive(livePid)) {
        await terminatePid(livePid, { graceMs: 2000, label: `startTempPg16 (${target})` })
      }
      if (await isPortListening('127.0.0.1', port)) {
        throw new Error(`startTempPg16 stop: port ${port} is still accepting connections after stop`)
      }
    }
    return { stopped: true, port, dir: target }
  })
  try {
    execCapture([initdb, '-D', target, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-locale'], {
      label: 'initdb (PostgreSQL 16)', timeoutMs: 60_000,
    })
    execCapture([
      pgCtl, '-D', target,
      '-o', `-p ${port} -k ${TMP_ROOT} -c listen_addresses=127.0.0.1`,
      '-l', logPath,
      'start',
    ], { label: 'pg_ctl start (PostgreSQL 16)', timeoutMs: 45_000 })
    const ready = await waitFor(() => {
      const result = spawnSync(pgIsready, ['-h', '127.0.0.1', '-p', String(port)], {
        stdio: 'ignore', timeout: 3000,
      })
      return result.status === 0
    }, PG_READY_TIMEOUT_MS, 150)
    if (!ready) {
      let logTail = ''
      try { logTail = tailText(readFileSync(logPath, 'utf8'), 2000) } catch { /* log may not exist */ }
      throw new Error(`startTempPg16: pg_isready timed out on 127.0.0.1:${port}${logTail ? `; server log: ${logTail}` : ''}`)
    }
    execCapture([createdb, '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', dbName], {
      label: 'createdb (PostgreSQL 16)', timeoutMs: 15_000,
    })
  } catch (error) {
    let stoppedCleanly = true
    try {
      await stop()
    } catch {
      stoppedCleanly = false
    }
    if (stoppedCleanly) {
      try {
        rmSync(target, { recursive: true, force: true })
        rmSync(logPath, { force: true })
      } catch { /* best-effort cleanup of partial resources we created */ }
    }
    throw error
  }
  trackResource(stop)
  trackOwnedFile(logPath, 'postgres server log')
  markOwnedDir(target, 'postgres 16 data directory')
  const dsn = `postgresql://postgres@127.0.0.1:${port}/${dbName}`
  return { port, dir: target, dbName, dsn, stop }
}

// ---------------------------------------------------------------------------
// 3. startDjango
// ---------------------------------------------------------------------------

function appendTailBuffer(limit) {
  let text = ''
  return {
    append(chunk) {
      text += String(chunk)
      if (text.length > limit) text = text.slice(-limit)
    },
    read() {
      return text
    },
  }
}

/**
 * Run migrations and start Django (`runserver --noreload`, detached process group) against the
 * temporary PostgreSQL 16 database, then wait until GET /api/desktop/account returns
 * 401 `desktop-bearer-required`. Callers must pass SAGE_DESKTOP_OIDC_ISSUER and
 * SAGE_DESKTOP_OIDC_JWKS_URI through `env`, otherwise Django answers 503 desktop-auth-unconfigured.
 * @param {{ dest: string, port?: number, dbName: string, env?: Record<string, string>, dbPort?: number, dbHost?: string, dbUser?: string }} options
 * @returns {Promise<{ baseUrl: string, port: number, stop: () => Promise<any> }>}
 */
export async function startDjango({
  dest, port, dbName, env = {}, dbPort = DEFAULT_PG_PORT, dbHost = '127.0.0.1', dbUser = 'postgres',
} = {}) {
  if (typeof dest !== 'string' || dest.trim() === '') {
    throw new Error('startDjango: dest is required')
  }
  const target = resolve(dest)
  const managePy = join(target, 'manage.py')
  if (!existsSync(managePy)) {
    throw new Error(`startDjango: manage.py not found in ${target}; extract Sage-2.0 first`)
  }
  if (typeof dbName !== 'string' || dbName.trim() === '') {
    throw new Error('startDjango: dbName is required')
  }
  assertAllowedPort(dbPort, 'startDjango.dbPort')
  const actualPort = (port === undefined || port === null || port === 0) ? await getFreePort() : port
  assertAllowedPort(actualPort, 'startDjango.port')
  const python = resolvePythonExecutable()
  const djangoEnv = buildDjangoEnv({ dest: target, dbName, dbPort, dbHost, dbUser, env })

  // Migrate synchronously before spawning the long-lived server.
  execCapture([python, managePy, 'migrate', '--noinput'], {
    label: 'Django migrate --noinput', cwd: target, env: djangoEnv, timeoutMs: 240_000, maxBuffer: 32 * 1024 * 1024,
  })

  const child = spawn(python, [managePy, 'runserver', `127.0.0.1:${actualPort}`, '--noreload'], {
    cwd: target,
    env: djangoEnv,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const logTail = appendTailBuffer(16_384)
  let exitInfo = null
  let spawnError = null
  child.stdout?.setEncoding('utf8')
  child.stderr?.setEncoding('utf8')
  child.stdout?.on('data', (chunk) => logTail.append(chunk))
  child.stderr?.on('data', (chunk) => logTail.append(chunk))
  child.once('error', (error) => { spawnError = error })
  child.once('exit', (code, signal) => { exitInfo = { code, signal } })
  child.unref()

  const stop = makeIdempotentStop(async () => {
    const pid = child.pid
    if (Number.isSafeInteger(pid) && pid > 0) {
      if (exitInfo === null && isPidAlive(pid)) {
        try { process.kill(-pid, 'SIGTERM') } catch (error) {
          if (error?.code !== 'ESRCH') {
            try { process.kill(pid, 'SIGTERM') } catch { /* liveness rechecked below */ }
          }
        }
        await waitFor(() => exitInfo !== null || !isPidAlive(pid), 5000, 100)
        if (exitInfo === null && isPidAlive(pid)) {
          try { process.kill(-pid, 'SIGKILL') } catch (error) {
            if (error?.code !== 'ESRCH') {
              try { process.kill(pid, 'SIGKILL') } catch { /* liveness rechecked below */ }
            }
          }
          await waitFor(() => exitInfo !== null || !isPidAlive(pid), 3000, 100)
        }
      }
      if (isPidAlive(pid)) {
        throw new Error(`startDjango stop: process ${pid} is still alive after SIGKILL`)
      }
    }
    const released = await waitFor(async () => !(await isPortListening('127.0.0.1', actualPort)), 5000, 100)
    if (!released) {
      throw new Error(`startDjango stop: port ${actualPort} is still accepting connections`)
    }
    try { child.stdout?.destroy() } catch { /* ignore */ }
    try { child.stderr?.destroy() } catch { /* ignore */ }
    return { stopped: true, port: actualPort, pid: pid ?? null }
  })

  try {
    let last = null
    const ready = await waitFor(async () => {
      if (spawnError !== null) {
        throw new Error(`startDjango: failed to spawn Django: ${spawnError.message}`, { cause: spawnError })
      }
      if (exitInfo !== null) {
        throw new Error(
          `startDjango: runserver exited before ready (code=${exitInfo.code}, signal=${exitInfo.signal})${logTail.read() ? `; log: ${tailText(logTail.read(), 2000)}` : ''}`,
        )
      }
      try {
        const response = await httpJson({
          port: actualPort, path: '/api/desktop/account', timeoutMs: 5000,
        })
        const code = response.json && typeof response.json.code === 'string' ? response.json.code : null
        last = { status: response.status, code, body: tailText(response.text, 300) }
        if (response.status === 401 && code === 'desktop-bearer-required') return true
      } catch (error) {
        last = { error: error.message }
      }
      return false
    }, DEFAULT_DJANGO_PORT_WAIT_MS, 250)
    if (!ready) {
      const log = logTail.read()
      throw new Error(
        `startDjango: readiness probe timed out after ${DEFAULT_DJANGO_PORT_WAIT_MS}ms on port ${actualPort}; last=${JSON.stringify(last)}${log ? `; log: ${tailText(log, 2000)}` : ''}`,
      )
    }
  } catch (error) {
    await stop().catch(() => {})
    throw error
  }
  trackResource(stop)
  return { baseUrl: `http://127.0.0.1:${actualPort}`, port: actualPort, stop }
}

// ---------------------------------------------------------------------------
// 4. startOidcJwks
// ---------------------------------------------------------------------------

function b64urlJson(value) {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

/**
 * Start a local RS256 OIDC JWKS server backed by an in-memory RSA-2048 keypair.
 * Returns a mintToken(claims) helper that produces RS256 JWS tokens. Private key material is
 * never written to disk, logged, or returned.
 * @param {{ port?: number, issuer?: string, audience?: string, clientId?: string }} [options]
 * @returns {Promise<{ issuer: string, jwksUri: string, audience: string, clientId: string, kid: string, port: number, mintToken: (claims?: Record<string, any>) => string, stop: () => Promise<any> }>}
 */
export async function startOidcJwks({
  port,
  issuer = DEFAULT_OIDC_ISSUER,
  audience = DEFAULT_AUDIENCE,
  clientId = DEFAULT_CLIENT_ID,
} = {}) {
  const requestedPort = (port === undefined || port === null || port === 0) ? await getFreePort() : port
  assertAllowedPort(requestedPort, 'startOidcJwks.port')
  if (typeof issuer !== 'string' || issuer.trim() === '') {
    throw new Error('startOidcJwks: issuer must be a non-empty string')
  }
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicExponent: 0x10001,
  })
  const exportedJwk = publicKey.export({ format: 'jwk' })
  if (exportedJwk.kty !== 'RSA' || typeof exportedJwk.n !== 'string' || typeof exportedJwk.e !== 'string') {
    throw new Error('startOidcJwks: RSA public key JWK export failed')
  }
  const kid = `xstack-rsa-${randomBytes(8).toString('hex')}`
  const jwk = {
    kty: 'RSA',
    use: 'sig',
    alg: 'RS256',
    kid,
    n: exportedJwk.n,
    e: exportedJwk.e,
  }
  const jwksBody = Buffer.from(JSON.stringify({ keys: [jwk] }), 'utf8')
  if (jwksBody.length >= 65_536 || jwksBody.length === 0) {
    throw new Error(`startOidcJwks: JWKS body size ${jwksBody.length} exceeds bounds`)
  }
  const server = http.createServer((req, res) => {
    let pathname = ''
    try { pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname } catch { pathname = '' }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const body = Buffer.from(JSON.stringify({ error: 'method_not_allowed' }), 'utf8')
      res.writeHead(405, {
        'Content-Type': 'application/json', 'Content-Length': body.length, Allow: 'GET, HEAD',
      })
      res.end(req.method === 'HEAD' ? undefined : body)
      return
    }
    if (pathname !== '/jwks.json') {
      const body = Buffer.from(JSON.stringify({ error: 'not_found' }), 'utf8')
      res.writeHead(404, { 'Content-Type': 'application/json', 'Content-Length': body.length })
      res.end(req.method === 'HEAD' ? undefined : body)
      return
    }
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Content-Length': jwksBody.length,
      'Cache-Control': 'no-store',
    })
    res.end(req.method === 'HEAD' ? undefined : jwksBody)
  })
  try {
    await new Promise((resolvePromise, rejectPromise) => {
      const onError = (error) => {
        server.removeListener('listening', onListening)
        rejectPromise(new Error(`startOidcJwks: listen failed on 127.0.0.1:${requestedPort}: ${error.message}`, { cause: error }))
      }
      const onListening = () => {
        server.removeListener('error', onError)
        resolvePromise()
      }
      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(requestedPort, '127.0.0.1')
    })
  } catch (error) {
    try { server.close() } catch { /* ignore */ }
    throw error
  }
  const actualPort = requestedPort
  const jwksUri = `http://127.0.0.1:${actualPort}/jwks.json`
  const mintToken = (claims = {}) => {
    if (claims === null || typeof claims !== 'object' || Array.isArray(claims)) {
      throw new Error('startOidcJwks.mintToken: claims must be an object')
    }
    const now = Math.floor(Date.now() / 1000)
    const payload = {
      iss: issuer,
      aud: audience,
      client_id: clientId,
      scope: DEFAULT_SCOPE,
      iat: now,
      exp: now + 600,
      jti: randomUUID(),
      ...claims,
    }
    for (const key of ['iss', 'client_id', 'sub', 'scope']) {
      if (typeof payload[key] !== 'string' || payload[key].length === 0) {
        throw new Error(`startOidcJwks.mintToken: claim ${key} must be a non-empty string`)
      }
    }
    if (typeof payload.sub !== 'string' || payload.sub.length > 255) {
      throw new Error('startOidcJwks.mintToken: claim sub must be at most 255 characters')
    }
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
      throw new Error('startOidcJwks.mintToken: claim exp must be a number')
    }
    const audOk = (typeof payload.aud === 'string' && payload.aud.length > 0)
      || (Array.isArray(payload.aud) && payload.aud.length > 0
        && payload.aud.every((item) => typeof item === 'string' && item.length > 0))
    if (!audOk) {
      throw new Error('startOidcJwks.mintToken: claim aud must be a non-empty string or string array')
    }
    const header = { alg: 'RS256', typ: 'JWT', kid }
    const signingInput = `${b64urlJson(header)}.${b64urlJson(payload)}`
    const signer = createSign('RSA-SHA256')
    signer.update(signingInput, 'ascii')
    signer.end()
    const signature = signer.sign(privateKey)
    return `${signingInput}.${signature.toString('base64url')}`
  }
  const stop = makeIdempotentStop(async () => {
    server.closeAllConnections?.()
    await new Promise((resolvePromise, rejectPromise) => {
      server.close((error) => {
        if (error && error.code !== 'ERR_SERVER_NOT_RUNNING') {
          rejectPromise(new Error(`startOidcJwks stop: ${error.message}`, { cause: error }))
          return
        }
        resolvePromise()
      })
    })
    return { stopped: true, port: actualPort }
  })
  trackResource(stop)
  return {
    issuer, jwksUri, audience, clientId, kid, port: actualPort, mintToken, stop,
  }
}

// ---------------------------------------------------------------------------
// 5. seedDesktopIdentity / eraseAccount
// ---------------------------------------------------------------------------

const SEED_SCRIPT = `
import json
import os
import sys
import uuid

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'backend.settings')
import django
django.setup()

from django.contrib.auth import get_user_model
from django.db import transaction
from backend.models import BillingAccount, ExternalIdentity, Membership

params = json.loads(sys.argv[1])
issuer = params['issuer']
subject = params['subject']
email = params.get('email') or ''
email_verified = bool(params.get('emailVerified', True))
desired_email = email if email_verified else ''
User = get_user_model()

with transaction.atomic():
    identity = ExternalIdentity.objects.select_related('user').filter(
        issuer=issuer, subject=subject).first()
    if identity is None:
        display = email.split('@', 1)[0] if email else subject
        user = User.objects.create_user(
            username='xstack-' + uuid.uuid4().hex,
            first_name=display[:150],
            email=desired_email,
        )
        identity = ExternalIdentity.objects.create(issuer=issuer, subject=subject, user=user)
    else:
        user = identity.user
        if user.email != desired_email:
            user.email = desired_email
            user.save(update_fields=['email'])
    account = BillingAccount.objects.filter(kind='personal', personal_owner=user).first()
    if account is None:
        account = BillingAccount.objects.create(
            kind='personal', name='\\u4e2a\\u4eba\\u8d26\\u6237', personal_owner=user)
    membership = Membership.objects.filter(account=account, user=user).first()
    if membership is None:
        Membership.objects.create(account=account, user=user, role='owner', is_active=True)
    elif membership.role != 'owner' or not membership.is_active:
        membership.role = 'owner'
        membership.is_active = True
        membership.save()
    result = {
        'userId': str(user.pk),
        'accountId': str(account.pk),
        'billingAccountId': str(account.pk),
    }

print('__XS_RESULT__=' + json.dumps(result))
`.trim()

const ERASE_SCRIPT = `
import json
import os
import sys
from datetime import timedelta

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'backend.settings')
import django
django.setup()

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from backend.account import _erase_account
from backend.models import AccountDeletionRequest, DesktopTokenRevocation, ExternalIdentity

params = json.loads(sys.argv[1])
raw_user_id = str(params['userId']).strip()
try:
    user_id = int(raw_user_id)
except ValueError:
    sys.exit('invalid userId: ' + raw_user_id)

User = get_user_model()
with transaction.atomic():
    user = User.objects.filter(pk=user_id).first()
    if user is None:
        sys.exit('user not found: ' + raw_user_id)
    identity_pairs = list(
        ExternalIdentity.objects.filter(user=user).values_list('issuer', 'subject'))
    row = AccountDeletionRequest.objects.filter(user=user).first()
    if row is None:
        row = AccountDeletionRequest.objects.create(
            user=user,
            status='requested',
            policy_version='xstack-harness',
            retain_until=timezone.now() + timedelta(days=30),
        )
    _erase_account(user, row)
    revocations = 0
    for issuer, subject in identity_pairs:
        if DesktopTokenRevocation.objects.filter(
                issuer=issuer, subject=subject, reason='account_deleted').exists():
            revocations += 1
    result = {
        'userId': str(user.pk),
        'erased': True,
        'deletionRequestId': str(row.pk),
        'deletionStatus': row.status,
        'identitiesBefore': len(identity_pairs),
        'desktopTokenRevocations': revocations,
    }

print('__XS_RESULT__=' + json.dumps(result))
`.trim()

function runDjangoPythonScript({ dest, dbName, dbPort, script, payload, label }) {
  const target = resolve(dest)
  const python = resolvePythonExecutable()
  const env = buildDjangoEnv({ dest: target, dbName, dbPort })
  const stdout = execCapture([python, '-c', script, JSON.stringify(payload)], {
    label, cwd: target, env, timeoutMs: 60_000, maxBuffer: 16 * 1024 * 1024,
  })
  return parseResultMarker(stdout, '__XS_RESULT__=', label)
}

/**
 * Idempotently seed User / ExternalIdentity / Membership / BillingAccount in the temporary DB.
 * Seeding before any HTTP call bypasses the unlinked-provisioning rate limits (IP 3/h, 10/d).
 * @param {{ dest: string, dbName: string, port?: number, issuer: string, subject: string, email?: string, emailVerified?: boolean }} options
 * @returns {Promise<{ userId: string, accountId: string, billingAccountId: string }>}
 */
export async function seedDesktopIdentity({
  dest, dbName, port = DEFAULT_PG_PORT, issuer, subject, email = '', emailVerified = true,
} = {}) {
  if (typeof dest !== 'string' || dest.trim() === '') throw new Error('seedDesktopIdentity: dest is required')
  if (typeof dbName !== 'string' || dbName.trim() === '') throw new Error('seedDesktopIdentity: dbName is required')
  assertAllowedPort(port, 'seedDesktopIdentity.port')
  if (typeof issuer !== 'string' || issuer.trim() === '' || issuer.length > 512) {
    throw new Error('seedDesktopIdentity: issuer must be a non-empty string of at most 512 characters')
  }
  if (typeof subject !== 'string' || subject.trim() === '' || subject.length > 255) {
    throw new Error('seedDesktopIdentity: subject must be a non-empty string of at most 255 characters')
  }
  if (typeof email !== 'string') throw new Error('seedDesktopIdentity: email must be a string')
  if (!existsSync(join(resolve(dest), 'manage.py'))) {
    throw new Error(`seedDesktopIdentity: manage.py not found in ${resolve(dest)}`)
  }
  const result = runDjangoPythonScript({
    dest,
    dbName,
    dbPort: port,
    script: SEED_SCRIPT,
    payload: { issuer, subject, email, emailVerified: Boolean(emailVerified) },
    label: 'seedDesktopIdentity',
  })
  if (typeof result.userId !== 'string' || typeof result.billingAccountId !== 'string') {
    throw new Error(`seedDesktopIdentity: malformed python result: ${JSON.stringify(result)}`)
  }
  seededContexts.set(result.userId, { dest: resolve(dest), dbName, port })
  return {
    userId: result.userId,
    accountId: result.accountId ?? result.billingAccountId,
    billingAccountId: result.billingAccountId,
  }
}

/**
 * Erase a seeded account through backend.account._erase_account(user, row), which also writes
 * DesktopTokenRevocation(reason='account_deleted') before deleting the ExternalIdentity.
 * When dest/dbName/port are omitted, the context recorded by seedDesktopIdentity is used;
 * otherwise the standard harness defaults (/private/tmp/sage20-h4-wire, sage_xstack_h4, 55433) apply.
 * @param {{ userId: string | number, dest?: string, dbName?: string, port?: number }} options
 * @returns {Promise<{ userId: string, erased: boolean, deletionRequestId: string, deletionStatus: string, identitiesBefore: number, desktopTokenRevocations: number }>}
 */
export async function eraseAccount({
  userId, dest, dbName, port,
} = {}) {
  const key = String(userId ?? '').trim()
  if (!/^[0-9]+$/u.test(key)) {
    throw new Error(`eraseAccount: userId must be a numeric Django user id, got ${JSON.stringify(userId)}`)
  }
  const context = seededContexts.get(key)
  const targetDest = dest ?? context?.dest ?? DEFAULT_EXTRACT_DEST
  const targetDb = dbName ?? context?.dbName ?? DEFAULT_PG_DB
  const targetPort = port ?? context?.port ?? DEFAULT_PG_PORT
  if (typeof targetDest !== 'string' || targetDest.trim() === '') {
    throw new Error('eraseAccount: dest must be a non-empty path')
  }
  if (typeof targetDb !== 'string' || targetDb.trim() === '') {
    throw new Error('eraseAccount: dbName must be a non-empty string')
  }
  assertAllowedPort(targetPort, 'eraseAccount.port')
  if (!existsSync(join(resolve(targetDest), 'manage.py'))) {
    throw new Error(`eraseAccount: manage.py not found in ${resolve(targetDest)}`)
  }
  const result = runDjangoPythonScript({
    dest: targetDest,
    dbName: targetDb,
    dbPort: targetPort,
    script: ERASE_SCRIPT,
    payload: { userId: key },
    label: 'eraseAccount',
  })
  seededContexts.delete(key)
  return result
}

// ---------------------------------------------------------------------------
// 6. makeTempEd25519SagepackKey
// ---------------------------------------------------------------------------

/**
 * Generate a temporary Ed25519 keypair under /private/tmp (0700 dir, 0600 files).
 * Returns only the private key path and public key PEM; private key bytes are never logged.
 * @param {{ dir?: string }} [options]
 * @returns {Promise<{ privateKeyPath: string, publicKeyPath: string, publicKeyPem: string, kid: string, cleanup: () => Promise<any> }>}
 */
export async function makeTempEd25519SagepackKey({ dir } = {}) {
  const target = dir === undefined || dir === null || dir === ''
    ? join(TMP_ROOT, `sagepack-ed25519-${randomBytes(8).toString('hex')}`)
    : assertSafeTempPath(dir, 'makeTempEd25519SagepackKey.dir')
  const createdDir = !existsSync(target)
  if (createdDir) {
    mkdirSync(target, { recursive: true, mode: 0o700 })
  } else if (!statSync(target).isDirectory()) {
    throw new Error(`makeTempEd25519SagepackKey: ${target} exists and is not a directory`)
  }
  chmodSync(target, 0o700)
  const privateKeyPath = join(target, 'sagepack-ed25519.private.pem')
  const publicKeyPath = join(target, 'sagepack-ed25519.public.pem')
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' })
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' })
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' })
  const kid = `xstack-ed25519-${createHash('sha256').update(spkiDer).digest('hex').slice(0, 16)}`
  try {
    writeFileSync(privateKeyPath, privateKeyPem, { mode: 0o600 })
    chmodSync(privateKeyPath, 0o600)
    writeFileSync(publicKeyPath, publicKeyPem, { mode: 0o600 })
    chmodSync(publicKeyPath, 0o600)
  } catch (error) {
    try {
      rmSync(privateKeyPath, { force: true })
      rmSync(publicKeyPath, { force: true })
      if (createdDir) rmSync(target, { recursive: true, force: true })
      else { try { rmSync(target, { recursive: false, force: true }) } catch { /* non-empty caller dir */ } }
    } catch { /* best-effort rollback of partially written key files */ }
    throw new Error(`makeTempEd25519SagepackKey: failed to write key files in ${target}: ${error.message}`, { cause: error })
  }
  const cleanup = makeIdempotentStop(async () => {
    rmSync(privateKeyPath, { force: true })
    rmSync(publicKeyPath, { force: true })
    if (createdDir) rmSync(target, { recursive: true, force: true })
    else {
      try { rmSync(target, { recursive: false, force: true }) } catch { /* leave caller dir contents intact */ }
    }
    return { cleaned: true, dir: target }
  })
  trackResource(cleanup)
  return {
    privateKeyPath, publicKeyPath, publicKeyPem, kid, cleanup,
  }
}

// ---------------------------------------------------------------------------
// Self-test entrypoint
// ---------------------------------------------------------------------------

function sanitizeErrorForEvidence(error) {
  return String(error?.message ?? error).replace(/\s+/gu, ' ').slice(0, 800)
}

function writeSelfTestEvidence(evidence) {
  try {
    mkdirSync(EVIDENCE_DIR, { recursive: true })
    writeFileSync(SELFTEST_EVIDENCE_PATH, `${JSON.stringify(evidence, null, 2)}\n`, { mode: 0o600 })
    chmodSync(SELFTEST_EVIDENCE_PATH, 0o600)
  } catch (error) {
    throw new Error(`selfTest: failed to write evidence ${SELFTEST_EVIDENCE_PATH}: ${error.message}`, { cause: error })
  }
}

/**
 * One-round self-check: extract -> PG16:55433 -> migrate/start Django -> OIDC JWKS -> seed ->
 * real HTTP 401 (no token) and 200 (RS256 bearer token) -> cleanupAll. Writes a sanitized
 * evidence JSON (ports, HTTP status/codes, headSha only; no tokens or private keys).
 * @returns {Promise<object>}
 */
export async function selfTest() {
  const startedAt = new Date().toISOString()
  const evidence = {
    schema: 'sage.xstack.harness-selftest.v1',
    startedAt,
    finishedAt: null,
    passed: false,
    headSha: null,
    ports: { pg: null, django: null, oidc: null },
    http: {
      noToken: null,
      withToken: null,
    },
    cleanup: null,
    error: null,
  }
  let failure = null
  let cleanupFailure = null
  try {
    const extracted = await extractSage20({ dest: DEFAULT_EXTRACT_DEST })
    evidence.headSha = extracted.headSha
    const pg = await startTempPg16({
      port: DEFAULT_PG_PORT, dir: DEFAULT_PG_DIR, dbName: DEFAULT_PG_DB,
    })
    evidence.ports.pg = pg.port
    // Pick the OIDC port before startDjango so Django receives the JWKS URI in its environment.
    const oidcPort = await getFreePort()
    const djangoPort = await getFreePort()
    const issuer = DEFAULT_OIDC_ISSUER
    const django = await startDjango({
      dest: extracted.dest,
      port: djangoPort,
      dbName: pg.dbName,
      dbPort: pg.port,
      env: {
        SAGE_DESKTOP_OIDC_ISSUER: issuer,
        SAGE_DESKTOP_OIDC_JWKS_URI: `http://127.0.0.1:${oidcPort}/jwks.json`,
        SAGE_DESKTOP_OIDC_AUDIENCE: DEFAULT_AUDIENCE,
        SAGE_DESKTOP_OIDC_CLIENT_ID: DEFAULT_CLIENT_ID,
        SAGE_DESKTOP_OIDC_SCOPE: DEFAULT_SCOPE,
      },
    })
    evidence.ports.django = django.port
    const oidc = await startOidcJwks({ port: oidcPort, issuer })
    evidence.ports.oidc = oidc.port
    const subject = `selftest-${randomBytes(6).toString('hex')}`
    const email = `${subject}@example.test`
    const seeded = await seedDesktopIdentity({
      dest: extracted.dest,
      dbName: pg.dbName,
      port: pg.port,
      issuer: oidc.issuer,
      subject,
      email,
      emailVerified: true,
    })
    const noToken = await httpJson({
      port: django.port, path: '/api/desktop/account', timeoutMs: 10_000,
    })
    evidence.http.noToken = {
      status: noToken.status,
      code: noToken.json && typeof noToken.json.code === 'string' ? noToken.json.code : null,
    }
    const token = oidc.mintToken({
      sub: subject, email, email_verified: true,
    })
    const withToken = await httpJson({
      port: django.port,
      path: '/api/desktop/account',
      headers: { Authorization: `Bearer ${token}` },
      timeoutMs: 10_000,
    })
    evidence.http.withToken = {
      status: withToken.status,
      state: withToken.json && typeof withToken.json.state === 'string' ? withToken.json.state : null,
      accountIdMatchesSeed: Boolean(
        withToken.json?.account?.id !== undefined
        && String(withToken.json.account.id) === seeded.userId,
      ),
    }
    if (evidence.http.noToken.status !== 401 || evidence.http.noToken.code !== 'desktop-bearer-required') {
      throw new Error(
        `selfTest: expected 401 desktop-bearer-required without token, got ${JSON.stringify(evidence.http.noToken)}`,
      )
    }
    if (evidence.http.withToken.status !== 200 || evidence.http.withToken.state !== 'read') {
      throw new Error(`selfTest: expected 200 read with token, got ${JSON.stringify(evidence.http.withToken)}`)
    }
    if (!evidence.http.withToken.accountIdMatchesSeed) {
      throw new Error('selfTest: seeded identity userId does not match /api/desktop/account account.id')
    }
    evidence.passed = true
  } catch (error) {
    failure = error
    evidence.error = sanitizeErrorForEvidence(error)
  } finally {
    try {
      evidence.cleanup = await cleanupAll()
    } catch (error) {
      cleanupFailure = error
      evidence.passed = false
      evidence.cleanup = { cleaned: false, error: sanitizeErrorForEvidence(error) }
      if (evidence.error === null) evidence.error = sanitizeErrorForEvidence(error)
    }
    evidence.finishedAt = new Date().toISOString()
    try {
      writeSelfTestEvidence(evidence)
    } catch (writeError) {
      if (failure === null && cleanupFailure === null) failure = writeError
      else if (failure === null) failure = writeError
      evidence.passed = false
    }
  }
  console.log(JSON.stringify(evidence, null, 2))
  if (failure !== null) throw failure
  if (cleanupFailure !== null) throw cleanupFailure
  if (!evidence.passed) throw new Error('selfTest: assertions did not pass')
  return evidence
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  selfTest().then((evidence) => {
    process.exitCode = evidence.passed ? 0 : 1
  }).catch((error) => {
    console.error(`xstack-harness self-test failed: ${error?.message ?? String(error)}`)
    process.exitCode = 1
  })
}
