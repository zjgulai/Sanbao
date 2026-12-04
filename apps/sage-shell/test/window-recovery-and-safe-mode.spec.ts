import { EventEmitter } from 'node:events'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  activateSafeModeFallback,
  canOfferSafeMode,
  readBootHealth,
  recordBootAttempt,
  recordBootHealthy,
} from '../src/main/shell/safe-mode.js'
import { surfaceStartupFailure } from '../src/main/shell/startup-failure.js'
import { CHROMIUM_ERR_ABORTED, attachMainWindowRecovery, type RecoveryWebContentsLike } from '../src/main/shell/window-recovery.js'
import { writeActivePointer } from '../src/profile/materialize.js'
import { ensureSageDirectoriesSync, generationProfileDir, readActiveProfilePointer, resolveSagePaths } from '../src/profile/paths.js'
import { REMINT_CONTEXT_FILE } from '../src/profile/remint-context.js'

class FakeContents extends EventEmitter implements RecoveryWebContentsLike {
  destroyed = false
  loading = false
  isDestroyed(): boolean { return this.destroyed }
  isLoading(): boolean { return this.loading }
}

const tempRoots: string[] = []
afterEach(() => {
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('S04: main-window recovery state machine & non-destructive Safe Mode', () => {
  it('ignores ERR_ABORTED and clean-exit, retries up to 3 times, and resets after healthy window', async () => {
    const contents = new FakeContents()
    const logs: string[] = []
    const exhausted = vi.fn()
    let reloads = 0

    const handle = attachMainWindowRecovery({
      contents,
      reloadTrusted: async () => {
        reloads += 1
        contents.emit('did-finish-load')
      },
      writeLog: (line) => { logs.push(line) },
      onExhausted: exhausted,
      drainTimeoutMs: 5,
      backoffMs: 5,
      loadTimeoutMs: 100,
      healthyResetMs: 25,
    })

    // Benign events must never consume budget.
    contents.emit('did-fail-load', {}, CHROMIUM_ERR_ABORTED, 'aborted', 'dsh-app://app/index.html', true)
    contents.emit('render-process-gone', {}, { reason: 'clean-exit' })
    expect(handle.attemptsUsed()).toBe(0)
    expect(reloads).toBe(0)

    // Real crash triggers recovery attempt 1, then healthyResetMs resets counter back to 0.
    contents.emit('render-process-gone', {}, { reason: 'crashed' })
    await new Promise((r) => setTimeout(r, 20))
    expect(reloads).toBe(1)
    expect(handle.attemptsUsed()).toBe(1)

    await new Promise((r) => setTimeout(r, 40))
    expect(handle.attemptsUsed()).toBe(0)
    expect(exhausted).not.toHaveBeenCalled()
    handle.dispose()
  })

  it('exhausts after 3 consecutive failed reloads and invokes onExhausted once', async () => {
    const contents = new FakeContents()
    const exhausted = vi.fn()
    const handle = attachMainWindowRecovery({
      contents,
      reloadTrusted: async () => { throw new Error('renderer-bundle-corrupt') },
      writeLog: () => {},
      onExhausted: exhausted,
      drainTimeoutMs: 2,
      backoffMs: 2,
      loadTimeoutMs: 50,
      healthyResetMs: 500,
    })

    contents.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', 'dsh-app://app/index.html', true)
    await new Promise((r) => setTimeout(r, 60))
    expect(handle.attemptsUsed()).toBe(3)
    expect(exhausted).toHaveBeenCalledTimes(1)
    expect(exhausted.mock.calls[0]?.[0]?.lastReason).toContain('retry-3-renderer-bundle-corrupt')
    handle.dispose()
  })

  it('quarantines local patch into .safe-mode-*.bak, rolls back remint pointer to baseGeneration, and preserves user business data', async () => {
    const base = mkdtempSync(join(tmpdir(), 'sage-safe-mode-'))
    tempRoots.push(base)
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'sage-root') })
    ensureSageDirectoriesSync(paths)

    // User business data must remain untouched.
    const memoryDir = join(paths.root, 'memory')
    mkdirSync(memoryDir, { recursive: true })
    writeFileSync(join(memoryDir, 'items.json'), '{"keep":true}\n')

    // Prepare baseGeneration + broken remint generation + local patch.
    const baseGen = 'gen-template01'
    const remintGen = 'remint-broken01'
    mkdirSync(generationProfileDir(paths, baseGen), { recursive: true })
    mkdirSync(generationProfileDir(paths, remintGen), { recursive: true })
    const baseManifest = '{"schemaVersion":1,"generation":"gen-template01","files":[]}\n'
    writeFileSync(join(generationProfileDir(paths, baseGen), 'profile-manifest.json'), baseManifest)
    const baseSha = createHash('sha256').update(baseManifest).digest('hex')
    const remintCtxBody = `${JSON.stringify({ schemaVersion: 1, localPatchSha256: 'f'.repeat(64), baseGeneration: baseGen })}\n`
    writeFileSync(join(generationProfileDir(paths, remintGen), REMINT_CONTEXT_FILE), remintCtxBody)
    const remintCtxSha = createHash('sha256').update(remintCtxBody).digest('hex')
    const remintManifest = `${JSON.stringify({ schemaVersion: 1, generation: remintGen, files: [{ path: REMINT_CONTEXT_FILE, sha256: remintCtxSha }] })}\n`
    writeFileSync(join(generationProfileDir(paths, remintGen), 'profile-manifest.json'), remintManifest)
    const remintManifestSha = createHash('sha256').update(remintManifest).digest('hex')
    await writeActivePointer(paths, {
      generation: remintGen,
      manifestSha256: remintManifestSha,
      activatedAt: '2026-11-22T00:00:00.000Z',
    })
    writeFileSync(join(paths.root, 'cordis.local.patch.yml'), '- insert:\n    - id: broken-mcp\n')

    // 1st boot failure -> threshold (2) not yet reached.
    recordBootAttempt(paths)
    expect(canOfferSafeMode(paths)).toBe(false)

    // 2nd consecutive failure -> Safe Mode offered!
    recordBootAttempt(paths)
    expect(canOfferSafeMode(paths)).toBe(true)

    let enteredSafeMode = false
    let exited = false
    await surfaceStartupFailure(new Error('host fatal'), {
      writeLog: () => {},
      whenReady: async () => {},
      showMessageBox: async (opts) => {
        expect(opts.buttons[0]).toBe('以安全模式重试（保留数据）')
        return { response: 0 }
      },
      canOfferSafeMode: () => canOfferSafeMode(paths),
      enterSafeMode: async () => {
        const res = await activateSafeModeFallback(paths, new Date('2026-11-22T10:00:00.000Z'))
        expect(res.backedUpFiles).toEqual(['cordis.local.patch.yml.safe-mode-2026-11-22T10-00-00-000Z.bak'])
        expect(res.restoredGeneration).toBe(baseGen)
        enteredSafeMode = true
      },
      exit: () => { exited = true },
    })

    expect(enteredSafeMode).toBe(true)
    expect(exited).toBe(false)
    // ADR-0518 D4 invariant: cordis.local.patch.yml is ABSENT (not []), backup exists, business data intact!
    expect(existsSync(join(paths.root, 'cordis.local.patch.yml'))).toBe(false)
    expect(existsSync(join(paths.root, 'cordis.local.patch.yml.safe-mode-2026-11-22T10-00-00-000Z.bak'))).toBe(true)
    expect(readFileSync(join(memoryDir, 'items.json'), 'utf8')).toBe('{"keep":true}\n')
    expect((await readActiveProfilePointer(paths))?.generation).toBe(baseGen)
    expect((await readActiveProfilePointer(paths))?.manifestSha256).toBe(baseSha)
    expect(readBootHealth(paths).consecutiveFailures).toBe(0)

    // Healthy boot clears counter.
    recordBootAttempt(paths)
    expect(readBootHealth(paths).consecutiveFailures).toBe(1)
    recordBootHealthy(paths)
    expect(readBootHealth(paths).consecutiveFailures).toBe(0)
  })
})
