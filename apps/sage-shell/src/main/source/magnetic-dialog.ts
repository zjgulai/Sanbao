/**
 * SAGE-W4-04: matter-magnetic native dialogs.
 *
 * A native open/save dialog starts wherever Electron guesses (Downloads, then home), so a seller
 * who is working inside one matter's folder has to navigate there again on every pick. When the
 * active matter already owns a workspace, that folder IS the place they were working, so the
 * dialog is offered it as `defaultPath` and nothing else about the pick changes.
 *
 * Two bounds keep this a convenience and not a privilege:
 * 1. `defaultPath` is the only field this module ever adds. A caller-supplied `defaultPath` always
 *    wins, and the result is handled by the caller exactly as before — admission, tokens and
 *    refusal codes live in `source-pick.ts`, untouched.
 * 2. An advertised directory must already exist as a real directory. `lstatSync` (not `statSync`)
 *    is what refuses a symlink, so a planted link cannot pull the dialog out of the workspace.
 *    Nothing here creates a directory, follows a link, or reads the environment.
 */
import { lstatSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import {
  dialog,
  type OpenDialogOptions,
  type OpenDialogReturnValue,
  type SaveDialogOptions,
  type SaveDialogReturnValue,
} from 'electron'

export interface MagneticDialogOptions {
  /** Provided by the wiring that knows which matter is active; absent means plain Electron dialogs. */
  readonly resolveActiveWorkspaceDir?: (() => string | undefined) | undefined
}

/**
 * One guard for every caller: a workspace directory is offerable only when it is an absolute path
 * that `lstat` reports as a real (non-symlink) directory. Anything else answers `undefined`, so a
 * missing, relative, or link-shaped workspace simply leaves the dialog where Electron would put it.
 */
export function resolveMatterDefaultPath(rawDir: string | undefined): string | undefined {
  if (typeof rawDir !== 'string' || rawDir === '') return undefined
  if (!isAbsolute(rawDir)) return undefined
  try {
    const st = lstatSync(rawDir)
    if (st.isSymbolicLink() || !st.isDirectory()) return undefined
    return rawDir
  } catch {
    return undefined
  }
}

function withOpenDefaultPath(options: OpenDialogOptions, defaultPath: string | undefined): OpenDialogOptions {
  if (defaultPath === undefined || options.defaultPath !== undefined) return options
  return { ...options, defaultPath }
}

function withSaveDefaultPath(options: SaveDialogOptions, defaultPath: string | undefined): SaveDialogOptions {
  if (defaultPath === undefined || options.defaultPath !== undefined) return options
  return { ...options, defaultPath }
}

/**
 * The magnetic stand-ins for `dialog.showOpenDialog` / `dialog.showSaveDialog`.
 *
 * With no `resolveActiveWorkspaceDir` the wrapper is a pass-through, which is what keeps every
 * existing single-argument call site behaving exactly as it did before this module existed.
 */
export function createMatterMagneticDialogs(options: MagneticDialogOptions) {
  const activeDefaultPath = (): string | undefined => resolveMatterDefaultPath(options.resolveActiveWorkspaceDir?.())
  return {
    showOpenDialog: (dialogOptions: OpenDialogOptions): Promise<OpenDialogReturnValue> => {
      return dialog.showOpenDialog(withOpenDefaultPath(dialogOptions, activeDefaultPath()))
    },
    showSaveDialog: (dialogOptions: SaveDialogOptions): Promise<SaveDialogReturnValue> => {
      return dialog.showSaveDialog(withSaveDefaultPath(dialogOptions, activeDefaultPath()))
    },
  }
}

/**
 * Which matter folders would actually be offered, in the exact spelling the dialog would receive.
 *
 * Pure: it filters the caller's table through the same guard and adds the key `active` when the
 * wiring's own resolver answers a usable directory. An entry that fails the guard is left out
 * rather than reported, because the caller's next act is "open a dialog", not "repair this path".
 */
export function buildMatterDefaultPathMap(
  activeMatterDirs: Readonly<Record<string, string>>,
  options: MagneticDialogOptions,
): Readonly<Record<string, string>> {
  const map: Record<string, string> = {}
  for (const [matterId, rawDir] of Object.entries(activeMatterDirs)) {
    const resolved = resolveMatterDefaultPath(rawDir)
    if (resolved !== undefined) map[matterId] = resolved
  }
  const active = resolveMatterDefaultPath(options.resolveActiveWorkspaceDir?.())
  if (active !== undefined) map.active = active
  return map
}
