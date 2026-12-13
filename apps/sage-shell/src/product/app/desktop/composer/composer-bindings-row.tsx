import type { ReactNode } from 'react'
import type { ExpertRecord } from '../../../expert-registry.generated.js'
import { resolveExpertToolPolicy } from '../../../experts/expert-tool-policy.js'
import { ComposerAdvancedPopover } from './composer-advanced-popover.js'
import { ComposerExpertBinding } from './composer-expert-picker.js'
import type { ModelRoutesController } from '../settings/model-routes.js'
import type { DesktopContextUsage } from '../session/session-compaction.js'
import type { DesktopExpertRoster } from '../experts/expert-runtime-state.js'

/**
 * X-C03 (ADR-0546 D5) + UX-W4-2: the default binding row shows the expert binding and its
 * resolved autonomy/tool-policy tier; model, context pressure, cache hit, offloaded images and
 * compaction remain inside the 高级 popover (P-07 single home).
 */

export function ComposerBindingsRow({ activeExpert, onPickExpert, expertLocked = false, contextUsage, modelRoutesController, catalogDefault, onConfigureModels, presetRoster, reasoningDepth, onChangeReasoningDepth, companionBrowserOpen, onToggleCompanionBrowser, knowledgeBoundarySummary }: {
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
