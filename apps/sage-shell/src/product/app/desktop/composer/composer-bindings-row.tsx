import type { ReactNode } from 'react'
import type { ExpertRecord } from '../../../expert-registry.generated.js'
import { ComposerAdvancedPopover } from './composer-advanced-popover.js'
import { ComposerExpertBinding } from './composer-expert-picker.js'
import type { ModelRoutesController } from '../settings/model-routes.js'
import type { DesktopContextUsage } from '../session/session-compaction.js'
import type { DesktopExpertRoster } from '../experts/expert-runtime-state.js'

/**
 * X-C03 (ADR-0546 D5): the default binding row shows only the expert binding; model,
 * context pressure, cache hit, offloaded images and compaction moved into the 高级
 * popover (same projection, moved once — not a second home, P-07). The row stays the
 * composer card's bottom row (composer-v2 contract).
 */

export function ComposerBindingsRow({ activeExpert, onPickExpert, expertLocked = false, contextUsage, modelRoutesController, catalogDefault, onConfigureModels, presetRoster }: {
  readonly activeExpert: ExpertRecord | null | undefined
  readonly onPickExpert?: (expert: ExpertRecord | null) => void
  readonly expertLocked?: boolean
  readonly presetRoster?: DesktopExpertRoster | undefined
  readonly contextUsage: DesktopContextUsage | null
  readonly modelRoutesController: ModelRoutesController
  readonly catalogDefault?: string
  readonly onConfigureModels?: () => void
}): ReactNode {
  const expertLabel = activeExpert === null || activeExpert === undefined ? 'Sage 助手（自动）' : activeExpert.alias
  return <div className="composer-bindings">
    {onPickExpert !== undefined
      ? <ComposerExpertBinding current={activeExpert} onPick={onPickExpert} presetRoster={presetRoster} locked={expertLocked} />
      : <span className="composer-binding composer-binding-static">主责：{expertLabel}</span>}
    <span className="composer-bindings-right">
      <ComposerAdvancedPopover contextUsage={contextUsage} modelRoutesController={modelRoutesController}
        {...(catalogDefault !== undefined ? { catalogDefault } : {})}
        {...(onConfigureModels === undefined ? {} : { onConfigureModels })} />
    </span>
  </div>
}
