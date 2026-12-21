import {
  enterEvidence, projectBusinessMatter, reconfirmRevision, recordArtifact, recordDecision,
  recordOutcomeReview, recordReceipt, recordSessionDecision, requestClarification, revokeDecision, stopMatter,
  type BusinessMatter, type BusinessMatterProjection,
} from '../../domain/business-matter.js'
import { encodeBusinessMatterEvents, rehydrateBusinessMatter } from '../../domain/business-matter-codec.js'
import type { BusinessMatterEventStore } from '../../persistence/business-matter-event-store.js'

type Command<T, F extends (...args: never[]) => BusinessMatter> = { readonly type: T; readonly input: Parameters<F>[1] }
export type MatterLifecycleCommand =
  | Command<'revision-entered', typeof enterEvidence>
  | Command<'clarification-requested', typeof requestClarification>
  | Command<'decision-recorded', typeof recordDecision>
  | Command<'decision-revoked', typeof revokeDecision>
  | Command<'session-op-recorded', typeof recordSessionDecision>
  | Command<'revision-reconfirmed', typeof reconfirmRevision>
  | Command<'artifact-recorded', typeof recordArtifact>
  | Command<'receipt-recorded', typeof recordReceipt>
  | Command<'matter-outcome-reviewed', typeof recordOutcomeReview>
  | Command<'matter-stopped', typeof stopMatter>

export type MatterLifecycleInspection =
  | { readonly kind: 'loaded'; readonly state: BusinessMatterProjection }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'pending' }

export type MatterLifecycleResult =
  | { readonly kind: 'appended' | 'replayed'; readonly state: BusinessMatterProjection }
  | { readonly kind: 'blocked' | 'pending' }

/** Main-owned, after authorization. A retry repeats the original command, never the business side effect. */
export interface MatterLifecycleEvents {
  inspect(matterRef: string): MatterLifecycleInspection
  current(matterRef: string): BusinessMatterProjection | undefined
  record(matterRef: string, revisionId: string, command: MatterLifecycleCommand): MatterLifecycleResult
}

function transition(matter: BusinessMatter, command: MatterLifecycleCommand): BusinessMatter {
  switch (command.type) {
    case 'revision-entered': return enterEvidence(matter, command.input)
    case 'clarification-requested': return requestClarification(matter, command.input)
    case 'decision-recorded': return recordDecision(matter, command.input)
    case 'decision-revoked': return revokeDecision(matter, command.input)
    case 'session-op-recorded': return recordSessionDecision(matter, command.input)
    case 'revision-reconfirmed': return reconfirmRevision(matter, command.input)
    case 'artifact-recorded': return recordArtifact(matter, command.input)
    case 'receipt-recorded': return recordReceipt(matter, command.input)
    case 'matter-outcome-reviewed': return recordOutcomeReview(matter, command.input)
    case 'matter-stopped': return stopMatter(matter, command.input)
  }
}

export function createMatterLifecycleEvents(open: () => Pick<BusinessMatterEventStore, 'load' | 'append'> | undefined): MatterLifecycleEvents {
  return {
    inspect(matterRef) {
      try {
        const db = open()
        if (!db) return { kind: 'pending' }
        const result = db.load(matterRef)
        if (result.kind === 'not-found') return { kind: 'not-found' }
        if (result.kind === 'blocked') return { kind: 'pending' }
        return { kind: 'loaded', state: projectBusinessMatter(result.matter) }
      } catch { return { kind: 'pending' } }
    },
    current(matterRef) {
      try {
        const result = open()?.load(matterRef)
        return result?.kind === 'loaded' ? projectBusinessMatter(result.matter) : undefined
      } catch { return undefined }
    },
    record(matterId, revisionId, command) {
      try {
        const db = open()
        if (!db) return { kind: 'pending' }
        const loaded = db.load(matterId)
        if (loaded.kind === 'not-found') return { kind: 'blocked' }
        if (loaded.kind === 'blocked') return { kind: 'pending' }
        const eventId = command.input.eventId
        const prior = loaded.matter.events.findIndex(event => event.eventId === eventId)
        let next: BusinessMatter
        try {
          // Rebuild an already committed command at its original version so the store can check
          // the full request fingerprint, even if a later revision superseded it or we restarted.
          const before = prior < 0 ? loaded.matter : rehydrateBusinessMatter(encodeBusinessMatterEvents(loaded.matter).slice(0, prior))
          if (projectBusinessMatter(before).currentRevisionId !== revisionId) return { kind: 'blocked' }
          next = transition(before, command)
        } catch { return { kind: 'blocked' } }
        const version = prior < 0 ? loaded.version : prior
        const events = encodeBusinessMatterEvents(next).slice(version).map(({ streamVersion: _, ...event }) => event)
        const result = db.append({ matterId, appendId: `lifecycle:${eventId}`, expectedVersion: { kind: 'exact', value: version }, events })
        switch (result.kind) {
          case 'appended': case 'replayed':
            return { kind: result.kind, state: projectBusinessMatter(prior < 0 ? next : loaded.matter) }
          case 'invalid-request': case 'idempotency-conflict': case 'duplicate-event-id':
            return { kind: 'blocked' }
          default: return { kind: 'pending' }
        }
      } catch { return { kind: 'pending' } }
    },
  }
}
