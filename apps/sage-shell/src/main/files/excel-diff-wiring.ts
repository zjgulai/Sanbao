/** T-W3-04: the one main-side composition of the Excel review.
 *
 * It owns the engine, the isolated window, and the route between them. The renderer only ever
 * supplies a matterRef + workspace-relative path (or an artifactId); the trusted workspace root
 * and the artifact's absolute path are resolved here, and the engine still runs its own
 * `assertSafePath` before reading or writing.
 */
import type { BrowserWindow } from 'electron'
import { existsSync, lstatSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'

import type {
  ExcelDiffConfirmOutcome,
  ExcelDiffConfirmPortRequest,
  ExcelDiffLocalOutcome,
  ExcelDiffLocalRequest,
  ExcelDiffOpenOutcome,
} from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import type { MatterLifecycleEvents } from '../matter/matter-lifecycle-events.js'
import { checkSafePath } from '../security/path-jail.js'
import { createExcelDiffEngine, type ExcelDiffEngine } from './excel-diff-engine.js'
import { createExcelDiffWindow, type ExcelDiffWindowController } from './excel-diff-window.js'

export interface ExcelDiffArtifactFact {
  readonly matterRef: string
  readonly path: string
}

export interface ExcelDiffWiring {
  readonly retryLifecycle: ExcelDiffEngine['retryLifecycle']
  readonly providers: {
    readonly excelDiffLocal: (request: ExcelDiffLocalRequest) => ExcelDiffLocalOutcome
    readonly excelDiffConfirm: (request: ExcelDiffConfirmPortRequest) => ExcelDiffConfirmOutcome
  }
  /** The caller gate admits these windows only while they exist. */
  readonly windows: () => readonly BrowserWindow[]
  readonly close: () => void
}

function workspaceRelative(root: string, absolutePath: string): string | null {
  const rootCheck = checkSafePath(root, { allowedRoots: [root] })
  if (!rootCheck.ok) return null
  const target = checkSafePath(absolutePath, { allowedRoots: [rootCheck.canonical] })
  if (!target.ok) return null
  const rel = relative(rootCheck.canonical, target.canonical)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return null
  return rel.split(sep).join('/')
}

export function createExcelDiffWiring(options: {
  readonly dataRoot: string
  readonly parentWindow: () => BrowserWindow | null
  readonly trustedWorkspaceRoot: (matterRef: string) => string | undefined
  readonly artifactOf: (artifactId: string) => ExcelDiffArtifactFact | undefined
  readonly workspaceRootOfId?: (workspaceId: string) => string | undefined
  readonly lifecycle?: MatterLifecycleEvents
}): ExcelDiffWiring {
  const engine = createExcelDiffEngine({ dataRoot: options.dataRoot, ...(options.lifecycle === undefined ? {} : { lifecycle: options.lifecycle }) })
  const window: ExcelDiffWindowController = createExcelDiffWindow({ parent: options.parentWindow })

  const canonicalizeTrustedDirectory = (candidate: string | undefined): string | null => {
    if (candidate === undefined || !isAbsolute(candidate)) return null
    try {
      if (!existsSync(candidate) || lstatSync(candidate).isSymbolicLink()) return null
      const checked = checkSafePath(candidate, { allowedRoots: [candidate] })
      if (!checked.ok || !statSync(checked.canonical).isDirectory()) return null
      const dataRootCheck = checkSafePath(options.dataRoot, { allowedRoots: [options.dataRoot] })
      if (dataRootCheck.ok && checked.canonical === dataRootCheck.canonical) return null
      return checked.canonical
    } catch {
      return null
    }
  }

  const lookupWorkspacePathById = (workspaceId: string): string | undefined => {
    const direct = options.workspaceRootOfId?.(workspaceId)
    if (direct !== undefined) return direct
    try {
      const workspacePathsFile = join(options.dataRoot, DATA_FILES.matterLinksWorkspacePaths)
      const safePathsFile = checkSafePath(workspacePathsFile, { allowedRoots: [options.dataRoot] })
      if (safePathsFile.ok && existsSync(safePathsFile.canonical)) {
        const parsed = JSON.parse(readFileSync(safePathsFile.canonical, 'utf8')) as unknown
        if (isRecord(parsed) && typeof parsed[workspaceId] === 'string') {
          return parsed[workspaceId] as string
        }
      }
    } catch { /* ignore unreadable table */ }
    return undefined
  }

  const resolveScopeWorkspace = (workspaceId?: string, matterRef?: string): string | null => {
    if (workspaceId !== undefined) {
      const byId = canonicalizeTrustedDirectory(lookupWorkspacePathById(workspaceId))
      if (byId !== null) return byId
    }
    if (matterRef !== undefined) {
      const byMatter = canonicalizeTrustedDirectory(options.trustedWorkspaceRoot(matterRef))
      if (byMatter !== null) return byMatter
    }
    return null
  }

  const notifySnapshotsChanged = (): void => {
    try {
      const parent = options.parentWindow()
      if (parent !== null && !parent.isDestroyed()) {
        void parent.webContents
          .executeJavaScript("window.dispatchEvent(new CustomEvent('sage:excel-snapshots-changed'))")
          .catch(() => undefined)
      }
    } catch {
      // Parent window may already be closing during shutdown.
    }
  }

  const openPrepared = (
    matterRef: string,
    workspaceRoot: string,
    path: string,
  ): ExcelDiffOpenOutcome => {
    const outcome = engine.prepare({ matterRef, workspaceRoot, path })
    if (outcome.state !== 'opened') return outcome
    if (!window.open(outcome.review.reviewId)) {
      engine.discard(outcome.review.reviewId)
      return { state: 'refused', code: 'excel-diff-window-unavailable' }
    }
    return outcome
  }

  return {
    retryLifecycle: engine.retryLifecycle,
    providers: {
      excelDiffLocal: (request) => {
        if (request.action === 'open') {
          const root = canonicalizeTrustedDirectory(options.trustedWorkspaceRoot(request.matterRef))
          if (root === null) return { state: 'refused', code: 'session-workspace-unavailable' }
          return openPrepared(request.matterRef, root, request.path)
        }
        if (request.action === 'open-artifact') {
          const artifact = options.artifactOf(request.artifactId)
          if (artifact === undefined) return { state: 'refused', code: 'artifact-unknown' }
          const root = canonicalizeTrustedDirectory(options.trustedWorkspaceRoot(artifact.matterRef))
          if (root === null) return { state: 'refused', code: 'session-workspace-unavailable' }
          const path = workspaceRelative(root, artifact.path)
          if (path === null) return { state: 'refused', code: 'excel-source-outside-workspace' }
          return openPrepared(artifact.matterRef, root, path)
        }
        if (request.action === 'read') {
          if (!('mode' in request)) return engine.read(request.reviewId)
          if (request.mode === 'list-snapshots') {
            if (request.workspaceId !== undefined || request.matterRef !== undefined) {
              const trusted = resolveScopeWorkspace(request.workspaceId, request.matterRef)
              if (trusted === null) return { state: 'refused', code: 'session-workspace-unavailable' }
              return engine.listWorkspaceSnapshots({
                workspaceRoot: trusted,
                ...(request.path === undefined ? {} : { path: request.path }),
                ...(request.workspaceId === undefined && request.matterRef !== undefined ? { matterRef: request.matterRef } : {}),
              })
            }
            return engine.listWorkspaceSnapshots({
              ...(request.path === undefined ? {} : { path: request.path }),
            })
          }
          if (request.mode === 'snapshot-diff') {
            if (request.workspaceId !== undefined) {
              const trusted = resolveScopeWorkspace(request.workspaceId, request.matterRef)
              if (trusted === null) return { state: 'refused', code: 'session-workspace-unavailable' }
              return engine.readSnapshotDiff(request.snapshotId, { workspaceRoot: trusted })
            }
            return engine.readSnapshotDiff(
              request.snapshotId,
              request.matterRef === undefined ? undefined : { matterRef: request.matterRef },
            )
          }
          const trusted = resolveScopeWorkspace(request.workspaceId, request.matterRef)
          if (trusted === null) return { state: 'refused', code: 'session-workspace-unavailable' }
          return engine.previewWorkbook({ workspaceRoot: trusted, path: request.path })
        }
        return engine.discard(request.reviewId)
      },
      excelDiffConfirm: (request) => {
        if ('reviewId' in request) {
          const outcome = engine.confirm(request.reviewId, request.admittedMatterRef)
          if (outcome.state === 'written') notifySnapshotsChanged()
          return outcome
        }
        let trustedWorkspaceRoot: string | undefined
        if (request.workspaceId !== undefined) {
          const trusted = resolveScopeWorkspace(request.workspaceId, request.admittedMatterRef)
          if (trusted === null) return { state: 'refused', code: 'session-workspace-unavailable' }
          trustedWorkspaceRoot = trusted
        }
        const outcome = engine.rollbackWritebackSnapshot(request.snapshotId, {
          ...(trustedWorkspaceRoot === undefined && request.admittedMatterRef !== undefined
            ? { admittedMatterRef: request.admittedMatterRef }
            : {}),
          ...(trustedWorkspaceRoot === undefined ? {} : { workspaceRoot: trustedWorkspaceRoot }),
          ...(request.forceOverwriteConflict === undefined ? {} : { forceOverwriteConflict: request.forceOverwriteConflict }),
        })
        if (outcome.state === 'undone') notifySnapshotsChanged()
        return outcome
      },
    },
    windows: () => {
      const current = window.current()
      return current === null ? [] : [current]
    },
    close: window.close,
  }
}
