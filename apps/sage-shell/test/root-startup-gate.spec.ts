import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { DATA_FILE_WRITERS, DATA_FILES } from '../src/persistence/data-files.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'
import { ROOT_OWNER_SCHEMA, readRootOwner, rootOwnerPath, verifyRootOwnerSeal } from '../src/main/authority/root-owner.js'
import { createSafeStorageOwnerCipher, evaluateStartupRootActivation } from '../src/main/shell/root-boot-controller.js'
import {
  ROOT_MIGRATION_BACKUP_SCHEMA,
  ROOT_OWNER_LOCK_SCHEMA,
  inspectLegacyRootForMigration,
  recordLegacyRootBackupReceipt,
  rootMigrationBackupPath,
} from '../src/main/shell/root-migration.js'
import { runStartupRootGate } from '../src/main/shell/root-startup-gate.js'
import { buildCleanRootRelaunchArgs, resolveRequestedSageRoot } from '../src/main/shell/startup-data-root.js'

const tempDirs: string[] = []
function makeTempDir(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

function makeAesSafeStorage(key = randomBytes(32), available = true) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plainText: string): Buffer => {
      if (!available) throw new Error('safeStorage unavailable')
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const enc = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()])
      const tag = cipher.getAuthTag()
      return Buffer.concat([iv, tag, enc])
    },
    decryptString: (encrypted: Buffer): string => {
      if (!available) throw new Error('safeStorage unavailable')
      if (encrypted.byteLength === 0) return ''
      if (encrypted.byteLength < 28) throw new Error('ciphertext truncated')
      const iv = encrypted.subarray(0, 12)
      const tag = encrypted.subarray(12, 28)
      const body = encrypted.subarray(28)
      const decipher = createDecipheriv('aes-256-gcm', key, iv)
      decipher.setAuthTag(tag)
      return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8')
    },
  }
}

describe('BR-76 + BR-78 startup root seal & interactive legacy-root migration gate', () => {
  it('registers rootMigrationBackup in DATA_FILES and DATA_FILE_WRITERS under main/shell/root-migration.ts', () => {
    expect(DATA_FILES.rootMigrationBackup).toBe('root-migration-backup.json')
    expect(DATA_FILE_WRITERS.rootMigrationBackup).toBe('main/shell/root-migration.ts')
  })

  it('resolves --sage-root CLI overrides and builds clean-root relaunch argv idempotently', () => {
    expect(resolveRequestedSageRoot(['/app/Sage'], '/env/root')).toBe('/env/root')
    expect(resolveRequestedSageRoot(['/app/Sage', '--sage-root=/cli/root'], '/env/root')).toBe('/cli/root')
    expect(
      buildCleanRootRelaunchArgs(['--remote-debugging-port=9222', '--sage-root=/old/root'], '/new/clean-root'),
    ).toEqual(['--remote-debugging-port=9222', '--sage-root=/new/clean-root'])
  })

  it('seals pristine packaged first-launch formal roots and verifies round-trip unseal on cold restart (O01, O02, O15)', async () => {
    const base = makeTempDir('br78-pristine-')
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'sage-root') })
    ensureSageDirectoriesSync(paths)
    writeFileSync(join(paths.root, 'root-lock.json'), `${JSON.stringify({
      token: '00000000-0000-4000-8000-000000000099',
      pid: process.pid,
      acquiredAt: '2026-12-08T06:00:00.000Z',
    })}\n`)

    const cipher = createSafeStorageOwnerCipher(makeAesSafeStorage())
    const showMessageBox = vi.fn()
    const exit = vi.fn()
    const releaseLock = vi.fn()

    const first = await runStartupRootGate({
      paths,
      trialMode: false,
      isPackaged: true,
      activeLockPid: process.pid,
      cipher,
      whenReady: async () => undefined,
      showMessageBox,
      showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
      revealDataRoot: () => undefined,
      releaseLock,
      relaunch: () => undefined,
      exit,
      writeLog: () => undefined,
    })

    expect(first.state).toBe('proceed')
    expect(showMessageBox).not.toHaveBeenCalled()
    expect(releaseLock).not.toHaveBeenCalled()
    expect(exit).not.toHaveBeenCalled()

    const ownerPath = rootOwnerPath(paths.root)
    expect(existsSync(ownerPath)).toBe(true)
    expect(statSync(ownerPath).mode & 0o777).toBe(0o600)
    const ownerRead = readRootOwner(paths.root, (p) => readFileSync(p, 'utf8'))
    expect(ownerRead.state).toBe('valid')
    if (ownerRead.state !== 'valid') return
    expect(ownerRead.owner.sealedIdentity).not.toContain('device:')
    const unsealed = verifyRootOwnerSeal(ownerRead.owner, cipher.unsealIdentity)
    expect(unsealed).toMatchObject({ ok: true })

    // Simulate profile materialization + user data written after first boot, then cold restart with same Keychain key.
    writeFileSync(paths.activeProfileFile, JSON.stringify({
      schemaVersion: 1,
      generation: 'sage-0-2-5-build-1-arm64',
      manifestSha256: 'a'.repeat(64),
      activatedAt: '2026-12-08T06:01:00.000Z',
    }))
    const restart = evaluateStartupRootActivation({
      paths,
      trialMode: false,
      isPackaged: true,
      enforcePackagedSeal: true,
      activeLockPid: process.pid,
      sealIdentity: cipher.sealIdentity,
      unsealIdentity: cipher.unsealIdentity,
    })
    expect(restart).toMatchObject({ state: 'ready', ownerDecision: { state: 'ok' } })

    // Foreign Keychain key (copied root from another machine / wrong OS identity) refuses with root-owner-invalid and leaves bytes intact.
    const beforeRaw = readFileSync(ownerPath, 'utf8')
    const foreignCipher = createSafeStorageOwnerCipher(makeAesSafeStorage())
    const foreignAttempt = evaluateStartupRootActivation({
      paths,
      trialMode: false,
      isPackaged: true,
      enforcePackagedSeal: true,
      activeLockPid: process.pid,
      sealIdentity: foreignCipher.sealIdentity,
      unsealIdentity: foreignCipher.unsealIdentity,
    })
    expect(foreignAttempt).toEqual({
      state: 'refused',
      code: 'root-owner-invalid',
      reason: 'owner-unseal-failed',
    })
    expect(readFileSync(ownerPath, 'utf8')).toBe(beforeRaw)

    // BR-58 empty-buffer / non-throwing empty plaintext edge case also fails closed as root-owner-invalid.
    expect(verifyRootOwnerSeal(ownerRead.owner, () => '')).toEqual({
      ok: false,
      reason: 'owner-identity-malformed',
    })
  })

  it('admits a pristine packaged root holding only root-lock.json before owned directories or real Electron paths exist', async () => {
    const base = makeTempDir('br78-pre-dir-pristine-')
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'sage-root') })
    mkdirSync(paths.root, { mode: 0o700 })
    writeFileSync(join(paths.root, 'root-lock.json'), `${JSON.stringify({
      token: '00000000-0000-4000-8000-000000000098',
      pid: process.pid,
      acquiredAt: '2026-12-15T00:00:00.000Z',
    })}\n`)

    const cipher = createSafeStorageOwnerCipher(makeAesSafeStorage())
    const showMessageBox = vi.fn()
    const outcome = await runStartupRootGate({
      paths,
      trialMode: false,
      isPackaged: true,
      activeLockPid: process.pid,
      cipher,
      whenReady: async () => undefined,
      showMessageBox,
      showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
      revealDataRoot: () => undefined,
      releaseLock: vi.fn(),
      relaunch: () => undefined,
      exit: vi.fn(),
      writeLog: () => undefined,
    })

    expect(outcome).toMatchObject({ state: 'proceed', migrated: false })
    expect(showMessageBox).not.toHaveBeenCalled()
    expect(existsSync(rootOwnerPath(paths.root))).toBe(true)
    expect(existsSync(paths.electronDir)).toBe(false)
    expect(existsSync(paths.harnessHome)).toBe(false)
    expect(readdirSync(paths.root).sort()).toEqual(['root-lock.json', 'root-owner.json'])
  })

  it('refuses silent auto-claim on non-empty legacy unbound roots and leaves zero bytes touched when operator cancels (BR-76, O07, O08)', async () => {
    const base = makeTempDir('br76-cancel-')
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'legacy-root') })
    ensureSageDirectoriesSync(paths)
    const legacyPolicy = JSON.stringify({ version: 1, org: 'legacy-corp' })
    writeFileSync(paths.organizationPolicyFile, legacyPolicy)
    writeFileSync(paths.activeProfileFile, JSON.stringify({
      schemaVersion: 1,
      generation: 'remint-74c89e870fe3d6dc5ea42e9daba596b704d50c96',
      manifestSha256: 'b'.repeat(64),
      activatedAt: '2026-12-08T05:00:00.000Z',
    }))

    const cipher = createSafeStorageOwnerCipher(makeAesSafeStorage())
    // Direct activation evaluation must refuse rather than silently write root-owner.json.
    expect(evaluateStartupRootActivation({
      paths,
      trialMode: false,
      isPackaged: true,
      enforcePackagedSeal: true,
      sealIdentity: cipher.sealIdentity,
      unsealIdentity: cipher.unsealIdentity,
    })).toEqual({
      state: 'refused',
      code: 'root-migration-required',
      reason: 'legacy-unbound-root',
    })
    expect(existsSync(rootOwnerPath(paths.root))).toBe(false)

    // Interactive gate: operator presses button 2 ('取消并退出').
    const beforeEntries = readdirSync(paths.root).sort()
    const releaseLock = vi.fn()
    const exit = vi.fn()
    const logs: string[] = []
    const outcome = await runStartupRootGate({
      paths,
      trialMode: false,
      isPackaged: true,
      activeLockPid: process.pid,
      cipher,
      whenReady: async () => undefined,
      showMessageBox: async (opts) => {
        expect(opts.message).toBe('检测到未绑定归属记录的既有 Sage 数据目录')
        expect(opts.detail).not.toContain(paths.root)
        expect(opts.detail).not.toContain('remint-74c89e870fe3d6dc5ea42e9daba596b704d50c96')
        expect(opts.detail).not.toContain('legacy-corp')
        expect(opts.detail).not.toMatch(/0600|root-lock\.json|pid/iu)
        return { response: 2 }
      },
      showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
      revealDataRoot: () => undefined,
      releaseLock,
      relaunch: () => undefined,
      exit,
      writeLog: (line) => { logs.push(line) },
    })

    expect(outcome).toEqual({ state: 'exited', exitCode: 2, reason: 'migration-cancelled' })
    expect(releaseLock).toHaveBeenCalledTimes(1)
    expect(exit).toHaveBeenCalledWith(2)
    // Machine facts moved off the dialog into the diagnostic log only.
    expect(logs.some((line) => line.includes(paths.root))).toBe(true)
    expect(logs.some((line) => line.includes('remint-74c89e870fe3d6dc5ea42e9daba596b704d50c96'))).toBe(true)
    expect(existsSync(rootOwnerPath(paths.root))).toBe(false)
    expect(existsSync(rootMigrationBackupPath(paths.root))).toBe(false)
    expect(readdirSync(paths.root).sort()).toEqual(beforeEntries)
    expect(readFileSync(paths.organizationPolicyFile, 'utf8')).toBe(legacyPolicy)
  })

  it('records 0600 backup inventory receipt (zero secrets) and binds sealed owner when operator approves legacy migration (BR-76, O08)', async () => {
    const base = makeTempDir('br76-approve-')
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'legacy-root') })
    ensureSageDirectoriesSync(paths)
    const secretSentinel = 'sk-do-not-copy-into-backup-receipt-999'
    writeFileSync(join(paths.draftsDir, 'draft-1.json'), JSON.stringify({ secretSentinel }))

    const cipher = createSafeStorageOwnerCipher(makeAesSafeStorage())
    const releaseLock = vi.fn()
    const exit = vi.fn()

    const outcome = await runStartupRootGate({
      paths,
      trialMode: false,
      isPackaged: true,
      activeLockPid: process.pid,
      cipher,
      whenReady: async () => undefined,
      showMessageBox: async () => ({ response: 0 }),
      showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
      revealDataRoot: () => undefined,
      releaseLock,
      relaunch: () => undefined,
      exit,
      writeLog: () => undefined,
      newOwnerIdentity: () => 'device:approved-custodian-uuid',
    })

    expect(outcome).toMatchObject({ state: 'proceed', migrated: true })
    expect(releaseLock).not.toHaveBeenCalled()
    expect(exit).not.toHaveBeenCalled()

    // Backup receipt exists at 0600, carries schema + digest, and contains zero business file contents or owner plaintext.
    const backupFile = rootMigrationBackupPath(paths.root)
    expect(existsSync(backupFile)).toBe(true)
    expect(statSync(backupFile).mode & 0o777).toBe(0o600)
    const backupRaw = readFileSync(backupFile, 'utf8')
    expect(backupRaw).not.toContain(secretSentinel)
    expect(backupRaw).not.toContain('approved-custodian-uuid')
    const backupJson = JSON.parse(backupRaw) as { schemaVersion: string; metadataDigestSha256: string }
    expect(backupJson.schemaVersion).toBe(ROOT_MIGRATION_BACKUP_SCHEMA)
    expect(backupJson.metadataDigestSha256).toMatch(/^[a-f0-9]{64}$/u)

    // Sealed root-owner.json is written at 0600 and unseals back to the approved identity.
    const ownerRead = readRootOwner(paths.root, (p) => readFileSync(p, 'utf8'))
    expect(ownerRead.state).toBe('valid')
    if (ownerRead.state !== 'valid') return
    expect(ownerRead.owner.schemaVersion).toBe(ROOT_OWNER_SCHEMA)
    expect(verifyRootOwnerSeal(ownerRead.owner, cipher.unsealIdentity)).toEqual({
      ok: true,
      identity: 'device:approved-custodian-uuid',
    })
  })

  it('rejects non-empty/protected directories and relaunches into an isolated clean empty root without touching the legacy root (BR-76, BR-78, O19)', async () => {
    const base = makeTempDir('br76-clean-relaunch-')
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'legacy-root') })
    ensureSageDirectoriesSync(paths)
    writeFileSync(join(paths.draftsDir, 'keep.json'), '{"legacy":true}\n')
    const nonEmptyCandidate = join(base, 'non-empty-candidate')
    mkdirSync(nonEmptyCandidate)
    writeFileSync(join(nonEmptyCandidate, 'occupied.txt'), 'occupied')
    const cleanCandidate = join(base, 'clean-empty-root')
    mkdirSync(cleanCandidate)

    const cipher = createSafeStorageOwnerCipher(makeAesSafeStorage())
    const dialogResponses = [1, 0, 1] // 1 -> choose dir (picks nonEmpty -> warning modal 0), then 1 -> choose dir (picks cleanCandidate)
    const pickQueue = [nonEmptyCandidate, cleanCandidate]
    const relaunchedTo: string[] = []
    const releaseLock = vi.fn()
    const exit = vi.fn()

    const outcome = await runStartupRootGate({
      paths,
      trialMode: false,
      isPackaged: true,
      activeLockPid: process.pid,
      cipher,
      whenReady: async () => undefined,
      showMessageBox: async () => ({ response: dialogResponses.shift() ?? 2 }),
      showOpenDialog: async () => {
        const next = pickQueue.shift()
        return next === undefined ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [next] }
      },
      revealDataRoot: () => undefined,
      releaseLock,
      relaunch: (targetRoot) => { relaunchedTo.push(targetRoot) },
      exit,
      writeLog: () => undefined,
    })

    expect(outcome).toEqual({ state: 'exited', exitCode: 0, reason: 'clean-root-relaunch' })
    expect(releaseLock).toHaveBeenCalledTimes(1)
    expect(relaunchedTo).toEqual([cleanCandidate])
    expect(exit).toHaveBeenCalledWith(0)
    // Legacy root untouched: neither root-owner.json nor root-migration-backup.json was created.
    expect(existsSync(rootOwnerPath(paths.root))).toBe(false)
    expect(existsSync(rootMigrationBackupPath(paths.root))).toBe(false)
    expect(readFileSync(join(paths.draftsDir, 'keep.json'), 'utf8')).toBe('{"legacy":true}\n')
  })

  it('refuses TOCTOU digest drift during backup receipt recording and hard-refuses mapping-deletion-locked roots without offering migration', async () => {
    const base = makeTempDir('br76-drift-and-locked-')
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'root') })
    ensureSageDirectoriesSync(paths)
    writeFileSync(join(paths.draftsDir, 'a.json'), '{}')

    const inspected = inspectLegacyRootForMigration(paths.root)
    expect(inspected.state).toBe('inspected')
    if (inspected.state !== 'inspected') return
    // Mutate directory after inspection to trigger TOCTOU drift detection.
    writeFileSync(join(paths.draftsDir, 'b.json'), '{}')
    expect(recordLegacyRootBackupReceipt({ summary: inspected.summary, mode: 'formal' })).toEqual({
      state: 'refused',
      code: 'migration-digest-drifted',
    })

    // Mapping-deletion lock file must NOT enter legacy migration approval dialog; it must hard-refuse and exit(2).
    writeFileSync(join(paths.root, DATA_FILES.rootOwnerLock), JSON.stringify({
      schemaVersion: ROOT_OWNER_LOCK_SCHEMA,
      revision: 'rev-deleted-1',
      lockedAt: '2026-12-08T06:00:00.000Z',
    }))
    const cipher = createSafeStorageOwnerCipher(makeAesSafeStorage())
    const releaseLock = vi.fn()
    const exit = vi.fn()
    const messages: string[] = []
    const details: string[] = []
    const lockedOutcome = await runStartupRootGate({
      paths,
      trialMode: false,
      isPackaged: true,
      activeLockPid: process.pid,
      cipher,
      whenReady: async () => undefined,
      showMessageBox: async (opts) => {
        messages.push(opts.message)
        details.push(opts.detail ?? '')
        expect(opts.buttons).not.toContain('确认归属并绑定此目录')
        return { response: 1 }
      },
      showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
      revealDataRoot: () => undefined,
      releaseLock,
      relaunch: () => undefined,
      exit,
      writeLog: () => undefined,
    })
    expect(lockedOutcome).toEqual({ state: 'exited', exitCode: 2, reason: 'root-migration-required' })
    // Refusal dialogs carry seller language only; root path and machine codes stay in logs.
    for (const text of [...messages, ...details]) {
      expect(text).not.toContain(paths.root)
      expect(text).not.toMatch(/0600|root-lock\.json|pid/iu)
    }
    expect(releaseLock).toHaveBeenCalledTimes(1)
    expect(exit).toHaveBeenCalledWith(2)
    expect(existsSync(rootOwnerPath(paths.root))).toBe(false)
    // Symlinked root fails inspection closed.
    const linkPath = join(base, 'symlink-root')
    symlinkSync(paths.root, linkPath)
    expect(inspectLegacyRootForMigration(linkPath)).toEqual({ state: 'refused', reason: 'root-is-symlink' })
  })
})
