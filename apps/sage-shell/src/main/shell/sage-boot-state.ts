/** Boot-time helpers extracted from `main/index.ts` (T-W8-01 line-budget relief).
 *
 *  `configureElectronPaths` stays in `index.ts`: `sage-data-isolation` pins the function name and
 *  its `app.setPath` bodies there (ADR-0335). These two helpers carry no gate-pinned literal; the
 *  call sites (`claimAndProvisionTrialRootSync(paths,` / `toSageViewState(`) remain in `index.ts`,
 *  which is what `trial-mode.spec.ts` and `desktop-entry.spec.ts` assert.
 *
 *  `shellRoot` resolves one level deeper than before (`main/shell/` vs `main/`), hence `../../..`
 *  instead of `../..`; both land on `apps/sage-shell` (compiled: `lib`'s parent). */
import { app } from 'electron'
import { fileURLToPath } from 'node:url'

import { describeTrialRefusal, prepareTrialRoot, provisionTrialPolicy, readTrialPolicyTemplate, trialPolicyTemplatePath } from '../authority/trial-mode.js'
import type { ShellHostRuntimeSnapshot } from '../runtime/host-process.js'
import type { SagePaths } from '../../profile/paths.js'
import type { SageViewState } from '../../product/contracts.js'

export function toSageViewState(snapshot: ShellHostRuntimeSnapshot): SageViewState {
  if (snapshot.kind === 'active') {
    return { status: 'ready', message: `dsh ${snapshot.harnessVersion}`, retryable: true }
  }
  return { status: 'unavailable', message: snapshot.reason, retryable: snapshot.reason !== 'stopped' }
}

export function claimAndProvisionTrialRootSync(paths: SagePaths, startedAt: Date): void {
  const template = readTrialPolicyTemplate(trialPolicyTemplatePath({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    shellRoot: fileURLToPath(new URL('../../..', import.meta.url)),
  }))
  const prepared = prepareTrialRoot({ paths, template, now: startedAt })
  if (prepared.state === 'refused') {
    throw new Error(describeTrialRefusal(prepared.reason, paths.trialOrganizationPolicyFile))
  }
  const provisioned = provisionTrialPolicy({ paths, template, now: startedAt })
  if (provisioned.state === 'refused') {
    throw new Error(
      `sage shell: trial mode refused — ${paths.trialOrganizationPolicyFile} already holds a policy `
      + 'this seam did not write',
    )
  }
}
