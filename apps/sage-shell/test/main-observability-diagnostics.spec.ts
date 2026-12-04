import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import {
  createMainLogger,
  listCrashDumpInventory,
  listMainLogInventory,
  pruneCrashDumps,
  sanitizeMainLogLine,
} from '../src/main/observability/main-logger.js'
import { createDiagnosticBundle, isDiagnosticBundle } from '../src/main/settings/diagnostics-bundle.js'

const tempDirs: string[] = []
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('NA-06: main-process 0600 rotating logger, crash dump retention & 4-key diagnostics inventory', () => {
  it('writes 0600 log files, rotates when maxBytes exceeded, and keeps at most maxFiles', () => {
    const dir = tempDir('sage-na06-rot-')
    const logsDir = join(dir, 'electron', 'logs')
    let tick = 0
    const logger = createMainLogger({
      logsDir,
      maxBytes: 180,
      maxFiles: 3,
      now: () => `2026-12-01T03:00:0${String(tick++)}.000Z`,
    })

    for (let i = 0; i < 8; i += 1) {
      logger.write(`boot diagnostic event #${String(i)} ${'x'.repeat(60)}`)
    }

    const activeFile = join(logsDir, 'main.log')
    expect(existsSync(activeFile)).toBe(true)
    expect(statSync(activeFile).mode & 0o777).toBe(0o600)
    expect(existsSync(join(logsDir, 'main.1.log'))).toBe(true)
    expect(existsSync(join(logsDir, 'main.2.log'))).toBe(true)
    expect(existsSync(join(logsDir, 'main.3.log'))).toBe(false)
    expect(statSync(join(logsDir, 'main.1.log')).mode & 0o777).toBe(0o600)

    const inv = listMainLogInventory(logsDir)
    expect(inv.exists).toBe(true)
    expect(inv.entries.length).toBeLessThanOrEqual(3)
    expect(inv.entries.map((entry) => entry.name)).toContain('main.log')
  })

  it('redacts credentials, bearer tokens, emails, home paths, and prompt/context fences from main logs', () => {
    const sanitized = sanitizeMainLogLine(
      'auth fail sk-1234567890abcdefghijklmnop Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig '
      + 'for ops@example.com at /Users/alice/Library/Application Support/Sage/secret.json\n'
      + '<sage_context_bar>SECRET_USER_PROMPT</sage_context_bar> '
      + '<untrusted_reference source="memory">PRIVATE_MEMORY</untrusted_reference>',
    )
    expect(sanitized).not.toContain('sk-1234567890')
    expect(sanitized).not.toContain('eyJhbGciOiJIUzI1NiJ9')
    expect(sanitized).not.toContain('ops@example.com')
    expect(sanitized).not.toContain('/Users/alice')
    expect(sanitized).not.toContain('SECRET_USER_PROMPT')
    expect(sanitized).not.toContain('PRIVATE_MEMORY')
    expect(sanitized).not.toContain('\n')
    expect(sanitized).toContain('{{REDACTED_SECRET_')
    expect(sanitized).toContain('Bearer [REDACTED]')
    expect(sanitized).toContain('[REDACTED_EMAIL]')
    expect(sanitized).toContain('~/Library/Application Support/Sage/secret.json')
  })

  it('prunes crash dumps to the newest 10 files across direct and completed/ Crashpad layouts', () => {
    const dir = tempDir('sage-na06-dumps-')
    const crashDumpsDir = join(dir, 'electron', 'crash-dumps')
    const completedDir = join(crashDumpsDir, 'completed')
    mkdirSync(completedDir, { recursive: true })

    for (let i = 0; i < 14; i += 1) {
      const target = i % 2 === 0
        ? join(completedDir, `crash-${String(i).padStart(2, '0')}.dmp`)
        : join(crashDumpsDir, `crash-${String(i).padStart(2, '0')}.dmp`)
      writeFileSync(target, `DUMP_PAYLOAD_${String(i)}`, 'utf8')
      const mtime = new Date(Date.UTC(2026, 10, 1, 0, i, 0))
      utimesSync(target, mtime, mtime)
    }

    const pruned = pruneCrashDumps(crashDumpsDir, 10)
    expect(pruned).toEqual({ kept: 10, removed: 4 })

    const inv = listCrashDumpInventory(crashDumpsDir, 10)
    expect(inv.exists).toBe(true)
    expect(inv.entries).toHaveLength(10)
    // Oldest 4 (`00`..`03`) were deleted; newest (`13` down to `04`) kept
    const names = inv.entries.map((entry) => entry.name)
    expect(names.some((name) => name.includes('crash-00'))).toBe(false)
    expect(names.some((name) => name.includes('crash-03'))).toBe(false)
    expect(names.some((name) => name.includes('crash-13'))).toBe(true)
    expect(names.some((name) => name.includes('crash-04'))).toBe(true)
  })

  it('extends createDiagnosticBundle checks while strictly keeping 4 outer keys and zero dump/log content', () => {
    const dir = tempDir('sage-na06-bundle-')
    const dataRoot = join(dir, 'Users', 'alice', 'SageRoot')
    const logsDir = join(dataRoot, 'electron', 'logs')
    const crashDumpsDir = join(dataRoot, 'electron', 'crash-dumps')
    mkdirSync(logsDir, { recursive: true })
    mkdirSync(crashDumpsDir, { recursive: true })

    const logger = createMainLogger({ logsDir })
    logger.write('boot marker LINE_CONTENT_MUST_NOT_EXPORT')
    writeFileSync(join(crashDumpsDir, 'crash-latest.dmp'), 'RAW_MINIDUMP_BINARY_SECRET_TOKEN', 'utf8')

    const bundle = createDiagnosticBundle({
      generatedAt: '2026-12-01T03:00:00.000Z',
      appVersion: '0.1.11',
      platform: 'darwin',
      snapshot: { kind: 'active', harnessVersion: '2.0.10', hostProtocolVersion: '1.0.0' },
      dataRoot,
      logsDir,
      crashDumpsDir,
    })

    // Exact 4-key closed contract preserved
    expect(Object.keys(bundle).sort()).toEqual(['appVersion', 'checks', 'generatedAt', 'platform'])
    expect(isDiagnosticBundle(bundle)).toBe(true)

    const logCheck = bundle.checks.find((c) => c.checkId === 'main-log-files')
    const dumpCheck = bundle.checks.find((c) => c.checkId === 'crash-dump-inventory')
    expect(logCheck).toMatchObject({ checkId: 'main-log-files', state: 'pass' })
    expect(logCheck?.detail).toContain('main.log')
    expect(dumpCheck).toMatchObject({ checkId: 'crash-dump-inventory', state: 'pass' })
    expect(dumpCheck?.detail).toContain('crash-latest.dmp')

    const serialized = JSON.stringify(bundle)
    expect(serialized).not.toContain('LINE_CONTENT_MUST_NOT_EXPORT')
    expect(serialized).not.toContain('RAW_MINIDUMP_BINARY_SECRET_TOKEN')
    // Raw written log content exists only on disk under logsDir
    expect(readFileSync(join(logsDir, 'main.log'), 'utf8')).toContain('LINE_CONTENT_MUST_NOT_EXPORT')
  })

  it('wires POST /.sage/diagnostics/open-crash-dumps with POST-only, unavailable-first admission', async () => {
    const unwired = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/diagnostics/open-crash-dumps', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }),
      { callerBinding: { correlation: 'na06-unwired' }, providers: createUnavailableFirstService(null) },
    )
    expect(await unwired.json()).toMatchObject({ code: 'diagnostics-unavailable', stage: 'local-system' })

    const providers = createSageAppServiceProviders({
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1, trustedOrigin: 'dsh-app://app' }),
      callerBinding: { correlation: 'na06-wired' },
      diagnosticsOpenCrashDumps: async () => ({ state: 'opened' }),
    })

    const getWrongMethod = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/diagnostics/open-crash-dumps', { method: 'GET' }),
      { callerBinding: { correlation: 'na06-wired' }, providers },
    )
    expect(getWrongMethod.status).toBe(405)

    const ok = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/diagnostics/open-crash-dumps', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }),
      { callerBinding: { correlation: 'na06-wired' }, providers },
    )
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ state: 'opened' })
  })
})

describe('O16 data governance: the diagnostics bundle carries no identity facts', () => {
  it('scrubs the home root and rejects any identity-, token- or owner-bearing field', () => {
    const bundle = createDiagnosticBundle({
      generatedAt: '2026-12-03T00:00:00.000Z',
      appVersion: '0.2.2',
      platform: 'darwin',
      snapshot: { kind: 'unavailable' },
      dataRoot: '/Users/alice/Library/Application Support/Sage',
      logsDir: '/Users/alice/Library/Logs/Sage',
      crashDumpsDir: '/Users/alice/Library/Logs/Sage/crash',
    })
    const text = JSON.stringify(bundle)
    expect(text).not.toContain('/Users/alice')
    expect(text).toContain('~')
    for (const forbidden of ['https://auth.sagegogo.com/oidc', 'Bearer ', 'refresh_token', 'root-owner', 'sage.root-owner', 'sealedIdentity']) {
      expect(text).not.toContain(forbidden)
    }
    expect(isDiagnosticBundle({ ...bundle, identity: { issuer: 'https://auth.sagegogo.com/oidc', subject: 'abc' } })).toBe(false)
  })
})
