/** W2 + SUI-07 (ADR-0589 / ADR-0595): feeds active `action` (待处理) and `in-progress`
 *  matters from the one `matterList` projection (P-07) into `HomeAttentionCard` without
 *  stripping item fields or truncating total partition counts. */
import type { DesktopReadState } from '../session/session-controller.js'
import type { HomeAttentionCardProps } from './home-attention-card.js'

export function homeMatterSections(
  state: DesktopReadState,
  onOpenAction: () => void,
  onOpenInProgress: () => void,
  onOpenMatter: (matterRef: string) => void,
): { readonly attention?: HomeAttentionCardProps } {
  if (state.kind !== 'read' || state.matterList === undefined || state.matterList.state !== 'read') return {}
  const active = state.matterList.items.filter((item) => item.lifecycle === 'active' && item.matterRef !== null)
  return {
    attention: {
      needsAction: active.filter((item) => item.partition === 'action'),
      inProgress: active.filter((item) => item.partition === 'in-progress'),
      onOpenMatter,
      onViewNeedsAction: onOpenAction,
      onViewInProgress: onOpenInProgress,
    },
  }
}
