import type { ReactNode } from 'react'

import {
  BUSINESS_ACTION_INTENTS,
  isBusinessActionIntent,
  parseDiagnosticAction,
  type BusinessActionIntent,
  type DiagnosticAction,
} from '../../../../domain/evo-contracts.js'
import { Icon } from '../ui/icons.js'

/**
 * UI-T14 / UI-T15 (T-W3-01, Stitch A08b): the controlled action seam of a chat business card.
 *
 * The component consumes the shared `DiagnosticAction` DTO directly. Availability is a backend
 * fact, never inferred from a model sentence:
 *  - exactly one `ready` action per group may take the solid primary button; extra ready actions
 *    stay secondary text buttons;
 *  - `missing_connector` / `unauthorized` render a solid disabled state (`--sage-raised` ground
 *    with `--sage-faint` ink, never an opacity trick) plus an explicit hover/focus hint;
 *  - a disabled action has no click handler at all, so it cannot be triggered physically.
 *
 * `onInvoke` is the seam into the ActionDock: the host wires it to the controlled confirmation
 * path. Without that wiring the button stays visibly disabled — there is no fake execution.
 */

export interface BusinessActionGroupProps {
  readonly actions: readonly DiagnosticAction[]
  readonly onInvoke?: (action: DiagnosticAction) => void
  readonly heading?: string
}

const UNAVAILABLE_COPY: Readonly<Record<'missing_connector' | 'unauthorized', string>> = {
  missing_connector: '需要先接入对应连接器',
  unauthorized: '当前角色无权执行此操作',
}

export function BusinessActionGroup({ actions, onInvoke, heading = '受控行动' }: BusinessActionGroupProps): ReactNode {
  const validated = actions
    .map((raw) => parseDiagnosticAction(raw))
    .filter((item): item is DiagnosticAction => item !== null)
  if (validated.length === 0) return null
  let primaryUsed = false
  return <section className="business-action-group sage-chat-card-l1" data-node-kind="business-actions" aria-label="受控行动">
    <div className="sage-chat-card-head">
      <strong><Icon name="bolt" size={14} /> {heading}</strong>
      <span className="business-action-seam-note">仅执行白名单动作</span>
    </div>
    <div className="business-action-row">
      {validated.map((action) => {
        const intentMeta = isBusinessActionIntent(action.intent)
          ? BUSINESS_ACTION_INTENTS[action.intent as BusinessActionIntent]
          : null
        if (action.availability !== 'ready') {
          const hint = action.unavailableHint !== undefined && action.unavailableHint.trim() !== ''
            ? action.unavailableHint
            : UNAVAILABLE_COPY[action.availability]
          return <span className="business-action-slot" key={action.actionId}>
            <button type="button" className="business-action-button business-action-disabled"
              disabled aria-disabled="true"
              data-availability={action.availability}
              {...(intentMeta === null ? {} : { 'data-effect-class': intentMeta.effectClass })}
              title={hint} aria-description={hint}>
              {action.label}
            </button>
            <span className="business-action-hint" data-availability={action.availability}>{hint}</span>
          </span>
        }
        const primary = !primaryUsed
        if (primary) primaryUsed = true
        const dispatchable = onInvoke !== undefined
        return <span className="business-action-slot" key={action.actionId}>
          <button type="button"
            className={primary ? 'primary-button business-action-primary' : 'text-button business-action-secondary'}
            data-availability="ready" data-action-id={action.actionId}
            {...(intentMeta === null ? {} : { 'data-effect-class': intentMeta.effectClass })}
            {...(dispatchable ? {} : { disabled: true, 'aria-disabled': 'true', title: '受控执行入口尚未接入' })}
            {...(dispatchable ? { onClick: () => { onInvoke(action) } } : {})}>
            {action.label}
          </button>
          {dispatchable ? null : <span className="business-action-hint">受控执行入口尚未接入</span>}
        </span>
      })}
    </div>
  </section>
}
