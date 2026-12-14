/** SAGE-W4 main assembly helper (`ADR-0669`): keeps main/index.ts below its line budget by
 *  owning the clipper window + single-accelerator shortcut + commerce wiring + targeted cleanup. */
import type { BrowserWindow } from 'electron'
import { globalShortcut } from 'electron'

import type { ProjectionReadScope } from '../../appservice/projection-read-admission.js'
import type { StoreSecretVaultPort } from './store-partition-vault.js'
import { createCommerceWiring, registerClipperShortcut } from './commerce-wiring.js'
import { createMatterClipperWindow } from '../shell/matter-clipper-window.js'

export interface W4MainWiringInput {
  readonly sageRoot: string
  readonly downloadsDir: string
  readonly secretVault: StoreSecretVaultPort | null
  readonly secretVaultAvailable: () => boolean
  readonly getParentWindow: () => BrowserWindow | null
  readonly getActiveScope: () => { readonly scope: ProjectionReadScope; readonly rootGeneration: number } | null
  readonly getActiveWorkspaceRoot: () => string | undefined
  readonly isForeground: () => boolean
}

export function installW4MainWiring(input: W4MainWiringInput) {
  const clipperWindow = createMatterClipperWindow({ parent: input.getParentWindow })
  const clipperShortcut = registerClipperShortcut({
    register: (accelerator, handler) => globalShortcut.register(accelerator, handler),
    unregister: (accelerator) => globalShortcut.unregister(accelerator),
    open: () => { clipperWindow.open() },
    accelerator: 'Alt+Space',
  })
  const commerce = createCommerceWiring({
    sageRoot: input.sageRoot,
    downloadsDir: input.downloadsDir,
    secretVault: input.secretVault,
    secretVaultAvailable: input.secretVaultAvailable,
    activeScope: input.getActiveScope,
    activeWorkspaceRoot: input.getActiveWorkspaceRoot,
    isForeground: input.isForeground,
  })

  return {
    clipperWindow,
    clipperShortcut,
    commerce,
    providerOptions: {
      commerceVaultAvailable: commerce.commerceVaultAvailable,
      commerceStoresLocal: commerce.commerceStoresLocal,
      matterIntakeScanLocal: commerce.matterIntakeScanLocal,
      matterIntakePrepare: commerce.matterIntakePrepare,
    },
    additionalWindows: (): readonly BrowserWindow[] => {
      const current = clipperWindow.current()
      return current === null ? [] : [current]
    },
    activateShortcut: (): 'registered' | 'unavailable' => clipperShortcut.activate(),
    dispose: (): void => {
      commerce.stop()
      clipperShortcut.dispose()
      clipperWindow.close()
    },
  }
}
