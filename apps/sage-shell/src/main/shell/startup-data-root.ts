/** F-001 residual (ADR-0457 D4): 「打开数据目录」reveals the resolved Sage data root. Kept out of
 *  index.ts both for the main-file line budget and so the failure dialog's dep stays a plain
 *  callback — the dialog module itself stays Electron-free. */
import { homedir } from 'node:os'
import { shell } from 'electron'
import { resolveSagePaths } from '../../profile/paths.js'

export function revealSageDataRoot(): void {
  const root = process.env.SAGE_ROOT
  const paths = resolveSagePaths({ home: homedir(), platform: process.platform, ...(root === undefined ? {} : { root }) })
  shell.showItemInFolder(paths.root)
}
