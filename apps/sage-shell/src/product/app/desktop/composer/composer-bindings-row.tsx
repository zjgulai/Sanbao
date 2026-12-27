import type { ReactNode } from 'react'
import type { ExpertRecord } from '../../../expert-registry.generated.js'
import { resolveExpertToolPolicy } from '../../../experts/expert-tool-policy.js'
import { ComposerAdvancedPopover } from './composer-advanced-popover.js'
import { ComposerExpertBinding } from './composer-expert-picker.js'
import { ComposerRuntimeBar, type DshPermissionPreset } from './composer-runtime-bar.js'
import type { ModelRoutesController } from '../settings/model-routes.js'
import type { DesktopContextUsage } from '../session/session-compaction.js'
import type { DesktopExpertRoster } from '../experts/expert-runtime-state.js'

/**
 * X-C03 (ADR-0546 D5) + UX-W4-2 + Wave D5 (ADR-0725): home pre-session view keeps model and
 * context inside the 高级 popover; active session view (`sessionColumn`) surfaces the DSH
 * runtime summary and permission preset micro-badge beside 高级.
 */

export function ComposerBindingsRow({ activeExpert, onPickExpert, expertLocked = false, contextUsage, modelRoutesController, catalogDefault, onConfigureModels, presetRoster, reasoningDepth, onChangeReasoningDepth, companionBrowserOpen, onToggleCompanionBrowser, knowledgeBoundarySummary, sessionColumn = false, modelLabel, permissionPreset, onChangePermissionPreset }: {
  readonly activeExpert: ExpertRecord | null | undefined
  readonly onPickExpert?: (expert: ExpertRecord | null) => void
  readonly expertLocked?: boolean
  readonly presetRoster?: DesktopExpertRoster | undefined
  readonly contextUsage: DesktopContextUsage | null
  readonly modelRoutesController: ModelRoutesController
  readonly catalogDefault?: string
  readonly onConfigureModels?: () => void
  readonly reasoningDepth?: 'deep' | 'fast'
  readonly onChangeReasoningDepth?: (next: 'deep' | 'fast') => void
  readonly companionBrowserOpen?: boolean
  readonly onToggleCompanionBrowser?: (next: boolean) => void
  readonly knowledgeBoundarySummary?: string
  readonly sessionColumn?: boolean
  readonly modelLabel?: string
  readonly permissionPreset?: DshPermissionPreset
  readonly onChangePermissionPreset?: (next: DshPermissionPreset) => void
}): ReactNode {
  const expertLabel = activeExpert === null || activeExpert === undefined ? 'Sage 助手（自动）' : activeExpert.alias
  const autonomyPolicy = activeExpert === null || activeExpert === undefined ? null : resolveExpertToolPolicy({ expertId: activeExpert.id })
  return <div className="composer-bindings">
    {onPickExpert !== undefined
      ? <ComposerExpertBinding current={activeExpert} onPick={onPickExpert} presetRoster={presetRoster} locked={expertLocked} />
      : <span className="composer-binding composer-binding-static">主责：{expertLabel}</span>}
    {autonomyPolicy !== null
      ? <span className="composer-autonomy-badge" data-autonomy-tier={autonomyPolicy.profileId} title={autonomyPolicy.promptDirective}>
        {autonomyPolicy.label}
      </span>
      : null}
    <span className="composer-bindings-right">
      {sessionColumn ? (
        <ComposerRuntimeBar
          activeExpert={activeExpert}
          {...(modelLabel === undefined ? {} : { modelLabel })}
          {...(permissionPreset === undefined ? {} : { preset: permissionPreset })}
          {...(onChangePermissionPreset === undefined ? {} : { onChangePreset: onChangePermissionPreset })}
        />
      ) : null}
      <ComposerAdvancedPopover contextUsage={contextUsage} modelRoutesController={modelRoutesController}
        {...(catalogDefault !== undefined ? { catalogDefault } : {})}
        {...(onConfigureModels === undefined ? {} : { onConfigureModels })}
        {...(reasoningDepth === undefined ? {} : { reasoningDepth })}
        {...(onChangeReasoningDepth === undefined ? {} : { onChangeReasoningDepth })}
        {...(companionBrowserOpen === undefined ? {} : { companionBrowserOpen })}
        {...(onToggleCompanionBrowser === undefined ? {} : { onToggleCompanionBrowser })}
        {...(knowledgeBoundarySummary === undefined ? {} : { knowledgeBoundarySummary })} />
    </span>
  </div>
}
