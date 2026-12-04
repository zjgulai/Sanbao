/** The draft-store gate as the surface sees it (Ticket 002). Extracted from `index.ts` so the
 *  entry file stays under its 1680-line contract; the projection itself is unchanged. */
import type { DraftStatus } from '../../appservice/contracts.js'

import type { DraftGate } from './draft-store.js'

export function toDraftStatus(gate: DraftGate): DraftStatus {
  return gate.state === 'locked'
    ? { state: 'locked', drafts: [] }
    : {
        state: gate.state === 'unreadable' ? 'unavailable' : 'unlocked',
        ...(gate.state === 'unreadable' ? { code: gate.code } : {}),
        drafts: gate.drafts.map((draft) => ({
          draftId: draft.draftId,
          fields: { goal: draft.fields.goal, deliverable: draft.fields.deliverable, responsibility: draft.fields.responsibility },
          clarification: draft.clarification,
          history: draft.history,
          status: draft.status,
          matterRef: draft.matterRef,
          forkSource: draft.forkSource ?? null,
          attempt: draft.attempt === undefined ? null : {
            correlation: draft.attempt.correlation,
            at: draft.attempt.at,
            state: draft.attempt.state,
          },
          complete: draft.fields.goal.trim() !== '' && draft.fields.deliverable.trim() !== '' && draft.fields.responsibility.trim() !== '',
          createdAt: draft.createdAt,
          updatedAt: draft.updatedAt,
        })),
      }
}
