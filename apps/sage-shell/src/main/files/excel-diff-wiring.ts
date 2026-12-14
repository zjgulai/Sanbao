/** T-W3-04: the one main-side composition of the Excel review.
 *
 * It owns the engine, the isolated window, and the route between them. The renderer only ever
 * supplies a matterRef + workspace-relative path (or an artifactId); the trusted workspace root
 * and the artifact's absolute path are resolved here, and the engine still runs its own
 * `assertSafePath` before reading or writing.
 */
import type { BrowserWindow } from 'electron'
import { isAbsolute, relative, sep } from 'node:path'

import type {
  ExcelDiffConfirmOutcome,
  ExcelDiffLocalOutcome,
  ExcelDiffLocalRequest,
  ExcelDiffOpenOutcome,
} from '../../appservice/contracts.js'
import { checkSafePath } from '../security/path-jail.js'
import { createExcelDiffEngine } from './excel-diff-engine.js'
import { createExcelDiffWindow, type ExcelDiffWindowController } from './excel-diff-window.js'

export interface ExcelDiffArtifactFact {
  readonly matterRef: string
  readonly path: string
}

export interface ExcelDiffWiring {
  readonly providers: {
    readonly excelDiffLocal: (request: ExcelDiffLocalRequest) => ExcelDiffLocalOutcome
    readonly excelDiffConfirm: (request: { readonly reviewId: string, readonly admittedMatterRef?: string }) => ExcelDiffConfirmOutcome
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
}): ExcelDiffWiring {
  const engine = createExcelDiffEngine({ dataRoot: options.dataRoot })
  const window: ExcelDiffWindowController = createExcelDiffWindow({ parent: options.parentWindow })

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
    providers: {
      excelDiffLocal: (request) => {
        if (request.action === 'open') {
          const root = options.trustedWorkspaceRoot(request.matterRef)
          if (root === undefined) return { state: 'refused', code: 'session-workspace-unavailable' }
          return openPrepared(request.matterRef, root, request.path)
        }
        if (request.action === 'open-artifact') {
          const artifact = options.artifactOf(request.artifactId)
          if (artifact === undefined) return { state: 'refused', code: 'artifact-unknown' }
          const root = options.trustedWorkspaceRoot(artifact.matterRef)
          if (root === undefined) return { state: 'refused', code: 'session-workspace-unavailable' }
          const path = workspaceRelative(root, artifact.path)
          if (path === null) return { state: 'refused', code: 'excel-source-outside-workspace' }
          return openPrepared(artifact.matterRef, root, path)
        }
        if (request.action === 'read') return engine.read(request.reviewId)
        return engine.discard(request.reviewId)
      },
      excelDiffConfirm: (request) => engine.confirm(request.reviewId, request.admittedMatterRef),
    },
    windows: () => {
      const current = window.current()
      return current === null ? [] : [current]
    },
    close: window.close,
  }
}
