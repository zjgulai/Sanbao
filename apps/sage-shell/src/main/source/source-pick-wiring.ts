import type { SagePaths } from '../../profile/paths.js'
import { createMatterMagneticDialogs } from './magnetic-dialog.js'
import { canonicalProtectedRoots } from './source-admission.js'
import { pickImportSourceAsync, pickSkillSource } from './source-pick.js'

/** BR-65: main-owned source picks — the native dialog runs here so the picked
 *  path is main-issued; admission + token issuance live in source-pick.ts.
 *  SAGE-W4-04: the dialogs are matter-magnetic — an optional active workspace only ever becomes
 *  `defaultPath`, so a one-argument call behaves exactly as it did before. */
export function createSourcePickWiring(
  paths: SagePaths,
  options?: { readonly resolveActiveWorkspaceDir?: () => string | undefined } | undefined,
) {
  const dialogs = createMatterMagneticDialogs(options ?? {})
  return {
    importSourcePick: async () => {
      const picked = await dialogs.showOpenDialog({
        properties: ['openFile'],
        title: '选择要导入的文档',
        filters: [{ name: '知识文档', extensions: ['md', 'txt', 'csv', 'json', 'yaml', 'yml', 'pdf', 'docx', 'xlsx', 'pptx', 'doc', 'xls'] }],
      })
      const filePath = picked.canceled ? undefined : picked.filePaths[0]
      if (filePath === undefined) return { state: 'cancelled' as const }
      try {
        return await pickImportSourceAsync(canonicalProtectedRoots(paths.root), filePath)
      } catch {
        return { state: 'refused' as const, code: 'pick-failed' }
      }
    },
    skillSourcePick: async () => {
      const picked = await dialogs.showOpenDialog({
        properties: ['openDirectory', 'openFile'],
        title: '选择技能文件夹或 .zip 归档包',
        filters: [{ name: '技能归档（.zip）', extensions: ['zip'] }],
      })
      const dirPath = picked.canceled ? undefined : picked.filePaths[0]
      if (dirPath === undefined) return { state: 'cancelled' as const }
      try {
        return pickSkillSource(canonicalProtectedRoots(paths.root), dirPath)
      } catch {
        return { state: 'refused' as const, code: 'pick-failed' }
      }
    },
  }
}
