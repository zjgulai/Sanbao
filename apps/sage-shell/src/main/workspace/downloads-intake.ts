/** W4 download tokens bind metadata to one admitted scope. No file bytes are read here. */
import { randomBytes } from 'node:crypto'
import { lstatSync } from 'node:fs'
import type { MatterIntakeDownloadCandidate, MatterIntakeScanOutcome, MatterIntakeWriteOutcome } from '../../appservice/contracts.js'
import type { ProjectionReadScope } from '../../appservice/projection-read-admission.js'
import { createDownloadsReportSniffer, type FreshDownloadCandidate } from './downloads-report-sniffer.js'

export interface DownloadFileFingerprint {
  readonly dev: number
  readonly ino: number
  readonly size: number
  readonly mtimeMs: number
  readonly ctimeMs: number
}
interface ScopedDownloadToken {
  readonly file: FreshDownloadCandidate
  readonly fingerprint: DownloadFileFingerprint
  readonly scopeKey: string
  readonly expiresAt: number
}
const TOKEN_LIFETIME_MS = 60_000
const MAX_TOKENS = 200
export function intakeScopeKey(scope: ProjectionReadScope, rootGeneration: number): string {
  return JSON.stringify([scope.sessionRef, scope.actorScopeRef, scope.matterRef, scope.revisionRef,
    scope.workspaceRef, scope.trustedWorkspaceRoot, scope.contextGeneration, scope.frameGeneration, rootGeneration])
}
export function createDownloadsIntake(options: {
  readonly downloadsDir: string
  readonly sageRoot: string
  readonly isForeground: () => boolean
  readonly currentScope: () => { readonly scope: ProjectionReadScope; readonly rootGeneration: number } | null
}) {
  const tokens = new Map<string, ScopedDownloadToken>()
  const sniffer = createDownloadsReportSniffer({
    downloadsDir: options.downloadsDir, sageRoot: options.sageRoot,
    resolveActiveMatter: () => {
      const current = options.currentScope()
      return current === null ? null : { matterId: current.scope.matterRef }
    },
  })
  const revoke = (): void => { tokens.clear(); sniffer.stop() }
  const scan = (scope: ProjectionReadScope, generation: number): MatterIntakeScanOutcome => {
    const current = options.currentScope()
    if (current === null) { revoke(); return { state: 'no-active-matter' } }
    const key = intakeScopeKey(scope, generation)
    if (intakeScopeKey(current.scope, current.rootGeneration) !== key) return { state: 'refused', code: 'matter-intake-context-stale' }
    if (!options.isForeground()) return { state: 'refused', code: 'matter-intake-background' }
    for (const [token, record] of tokens) {
      if (record.scopeKey !== key || record.expiresAt < Date.now()) tokens.delete(token)
    }
    const issued: MatterIntakeDownloadCandidate[] = []
    for (const file of sniffer.scan()) {
      const info = lstatSync(file.absolutePath)
      if (info.isSymbolicLink() || !info.isFile()) continue
      const fingerprint = { dev: info.dev, ino: info.ino, size: info.size, mtimeMs: info.mtimeMs, ctimeMs: info.ctimeMs }
      let token = [...tokens.entries()].find(([, record]) => record.file.fileName === file.fileName
        && record.scopeKey === key && JSON.stringify(record.fingerprint) === JSON.stringify(fingerprint))?.[0]
      if (token === undefined) {
        token = randomBytes(24).toString('base64url')
        tokens.set(token, { file, fingerprint, scopeKey: key, expiresAt: Date.now() + TOKEN_LIFETIME_MS })
      }
      issued.push({ token, fileName: file.fileName, kind: file.kind, sizeBytes: file.sizeBytes, ageMs: file.ageMs })
      if (issued.length >= MAX_TOKENS) break
    }
    while (tokens.size > MAX_TOKENS) tokens.delete(tokens.keys().next().value!)
    return { state: 'read', candidates: issued }
  }
  const prepare = (token: string, scope: ProjectionReadScope, generation: number): (() => MatterIntakeWriteOutcome) | { state: 'refused'; code: string } => {
    const entry = tokens.get(token)
    const key = intakeScopeKey(scope, generation)
    const valid = (): boolean => {
      const current = options.currentScope()
      return entry !== undefined && tokens.get(token) === entry && entry.expiresAt >= Date.now()
        && entry.scopeKey === key && current !== null && options.isForeground()
        && intakeScopeKey(current.scope, current.rootGeneration) === key
    }
    if (!valid() || entry === undefined) return { state: 'refused', code: 'ERR_DOWNLOADS_TOKEN_INVALID' }
    return () => {
      if (!valid()) return { state: 'refused', code: 'ERR_DOWNLOADS_TOKEN_INVALID' }
      tokens.delete(token)
      const imported = sniffer.importDetectedReport({ fileName: entry.file.fileName, kind: entry.file.kind, expectedFingerprint: entry.fingerprint })
      return imported.ok
        ? { state: 'imported', relPath: imported.artifactPath, kind: imported.kind, maskedColumnCount: imported.maskedColumnCount, maskedCellCount: imported.maskedCellCount }
        : { state: 'refused', code: imported.code }
    }
  }
  return { scan, prepare, revoke, stop: revoke }
}
