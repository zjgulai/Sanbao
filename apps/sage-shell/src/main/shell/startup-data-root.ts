/** F-001 residual (ADR-0457 D4) + BR-78 clean-root restart CLI routing:
 *  Reveals the active data root in Finder, reusing the Electron-free CLI parser from root-startup-gate.ts.
 */
import { homedir } from 'node:os'
import { shell } from 'electron'
import { resolveSagePaths } from '../../profile/paths.js'
import {
  SAGE_ROOT_ARG_PREFIX,
  buildCleanRootRelaunchArgs,
  resolveRequestedSageRoot,
} from './root-startup-gate.js'

export { SAGE_ROOT_ARG_PREFIX, buildCleanRootRelaunchArgs, resolveRequestedSageRoot }

export function revealSageDataRoot(explicitRoot?: string): void {
  const root = explicitRoot ?? resolveRequestedSageRoot(process.argv, process.env.SAGE_ROOT)
  const paths = resolveSagePaths({ home: homedir(), platform: process.platform, ...(root === undefined ? {} : { root }) })
  shell.showItemInFolder(paths.root)
}
