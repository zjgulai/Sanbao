/** Ticket 022 (FW-015, US-090~096): the matter list, partitioned by action need — derived here.
 *
 * FW-015 fixed the derivation inputs and the discipline; this module implements them over the
 * facts Sage actually holds today (all local records — nothing fixture):
 *
 * - **attempt** (ticket 003's open creation attempts): `unknown` → 待我处理 ("核对同一请求"),
 *   `failed` → 待我处理 ("修正后可重试"), `pending` → the item is still forming (进行中);
 * - **待继续输入** (ticket 006): pending items waiting for an explicit resume → 待我处理, with the
 *   count as its own trigger;
 * - **待验收 artifact** (ticket 015's observed candidates): an item whose candidate count is above
 *   zero and that has no pending action lands in 待验收 — **count only**, because D-015/016 has not
 *   closed the acceptance semantics;
 * - everything else that has a local record is 进行中.
 *
 * The partitions are a view over one derivation: nothing is stored, and every read re-derives from
 * the stores, so a fact change moves the item — no UI cache pins it (US-093). With the local record
 * gate unreadable the whole list is `unavailable` (US-096), never a fixture stand-in.
 */
import type { MatterInboxLink, MatterListItem, MatterListState, MatterListTrigger, MatterListPartition, MatterTerminalState, WorkspaceListStatus } from '../../appservice/contracts.js'
import type { SessionContextBindingsStore } from '../session/context-bindings-store.js'
import { readReviewStore } from './review-store.js'

/** One converted draft's facts (or a draft still forming its matter). */
export interface MatterListDraftFact {
  readonly draftId: string
  readonly matterRef: string | null
  readonly title: string
  readonly attempt: { readonly correlation: string, readonly state: 'pending' | 'dispatching' | 'unknown' | 'failed' } | null
  readonly updatedAt: string
}

export interface MatterListDeps {
  /** The local record gate: `ready` with facts, or a named reason the list cannot exist. */
  readonly listDraftFacts: () => { readonly state: 'ready', readonly facts: readonly MatterListDraftFact[] } | { readonly state: 'unavailable', readonly code: string }
  /** A main-owned active context selects a visible row, not a title or an authorization grant. */
  readonly activeMatterRef?: () => string | null
  /** Pending 待继续 items for one matter (ticket 006's store). */
  readonly pendingCount: (matterRef: string) => number
  /** Observed artifact candidates for one matter (ticket 015's store); count only. */
  readonly acceptanceCandidateCount: (matterRef: string) => number
  /** Ticket 029: the archive store's fact for this matterRef. Absent keeps every item active —
   *  the archive state is presentation membership, never the pause fact or a hide preference. */
  readonly archivedOf?: (matterRef: string) => boolean
  /** R4: the main-owned default workspace link for one matter plus that workspace's folded
   *  display title. Null when no link exists or the workspace list has not been read — the row
   *  still lists; it just carries no workspace. This is a read of two real projections, never a
   *  path-derived guess. */
  readonly workspaceOf?: (matterRef: string) => { readonly workspaceRef: string, readonly title: string | null } | null
  /** S047–S053 (DB-7): the inbox link for this matter — the newest channel message bound to
   *  it, projected as source/assignee/delegate facts. Absent or null keeps `inbox` off the
   *  item: a matter that never came through a channel honestly has no channel origin. */
  readonly inboxOf?: (matterRef: string) => MatterInboxLink | null
  /** S2-7/S2-8 (Figma 备注帧 24/25): the admin store's pin fact for this matter. */
  readonly pinnedOf?: (matterRef: string) => boolean
  /** S2-6: the admin store's last explicit read mark. `undefined` = never marked → the item
   *  reads as read; the derived `unread` is `updatedAt > readAt`, so new activity after the
   *  mark flips it back without any second store. */
  readonly readAtOf?: (matterRef: string) => string | undefined
  /** B1: the persisted expert binding for this matter (context binding `activePresetId` plus the
   *  review reports' `expertIds`). Absent or empty keeps the row's list empty — no invented
   *  expert is ever added to fill an avatar stack. */
  readonly expertIdsOf?: (matterRef: string) => readonly string[]
  /** B2: the persisted terminal declaration for this matter. `null` = no terminal record. */
  readonly terminalOf?: (matterRef: string) => MatterTerminalState | null
}

export interface MatterList {
  readonly derive: () => MatterListState
}

const MAX_PER_PARTITION = 50

function triggersOf(fact: MatterListDraftFact, pending: number): readonly MatterListTrigger[] {
  const triggers: MatterListTrigger[] = []
  if (fact.attempt !== null && fact.attempt.state === 'unknown') {
    triggers.push({ kind: 'attempt-unknown', ref: fact.attempt.correlation })
  }
  if (fact.attempt !== null && fact.attempt.state === 'failed') {
    triggers.push({ kind: 'attempt-failed', ref: fact.attempt.correlation })
  }
  if (pending > 0) {
    triggers.push({ kind: 'pending-inputs', ref: fact.matterRef ?? fact.draftId, count: pending })
  }
  return triggers
}

/** Partition precedence: a pending action outranks a pending acceptance, which outranks plain activity. */
function partitionOf(triggers: readonly MatterListTrigger[], acceptanceCandidates: number): MatterListPartition {
  if (triggers.length > 0) return 'action'
  if (acceptanceCandidates > 0) return 'acceptance'
  return 'in-progress'
}

export function createMatterList(deps: MatterListDeps): MatterList {
  return {
    derive() {
      const gate = deps.listDraftFacts()
      if (gate.state !== 'ready') {
        // unavailable-first (US-096): no records, no rows — the reason is the answer.
        return {
          state: 'unavailable',
          code: gate.code,
          items: [],
          counts: { all: 0, action: 0, inProgress: 0, acceptance: 0, completed: 0, cancelled: 0 },
        }
      }
      // One item per matter: several drafts can carry the same matterRef (re-conversions); the
      // newest record is the item, and an open attempt on any of them still triggers.
      const byKey = new Map<string, { fact: MatterListDraftFact, attempt: MatterListDraftFact['attempt'] }>()
      for (const fact of gate.facts) {
        const key = fact.matterRef ?? `draft:${fact.draftId}`
        const existing = byKey.get(key)
        if (existing === undefined) {
          byKey.set(key, { fact, attempt: fact.attempt })
          continue
        }
        if (fact.updatedAt > existing.fact.updatedAt) {
          byKey.set(key, { fact, attempt: fact.attempt ?? existing.attempt })
        } else if (existing.attempt === null && fact.attempt !== null) {
          existing.attempt = fact.attempt
        }
      }
      const items: MatterListItem[] = []
      for (const { fact, attempt } of byKey.values()) {
        const merged: MatterListDraftFact = { ...fact, attempt }
        const pending = fact.matterRef === null ? 0 : deps.pendingCount(fact.matterRef)
        const candidates = fact.matterRef === null ? 0 : deps.acceptanceCandidateCount(fact.matterRef)
        const triggers = triggersOf(merged, pending)
        const workspace = fact.matterRef === null ? null : deps.workspaceOf?.(fact.matterRef) ?? null
        const inbox = fact.matterRef === null ? null : deps.inboxOf?.(fact.matterRef) ?? null
        const pinned = fact.matterRef !== null && deps.pinnedOf?.(fact.matterRef) === true
        const lastRead = fact.matterRef === null ? undefined : deps.readAtOf?.(fact.matterRef)
        const terminal = fact.matterRef === null ? null : deps.terminalOf?.(fact.matterRef) ?? null
        const expertIds = fact.matterRef === null ? [] : deps.expertIdsOf?.(fact.matterRef) ?? []
        // ISO strings compare lexically only at identical precision; Date.parse keeps the
        // derived unread honest across mixed stamp formats.
        const unread = lastRead !== undefined && Date.parse(fact.updatedAt) > Date.parse(lastRead)
        items.push({
          itemId: fact.matterRef ?? `draft:${fact.draftId}`,
          matterRef: fact.matterRef,
          title: fact.title,
          workspaceRef: workspace?.workspaceRef ?? null,
          workspaceTitle: workspace?.title ?? null,
          partition: partitionOf(triggers, candidates),
          triggers,
          acceptanceCandidateCount: candidates,
          lifecycle: deps.archivedOf !== undefined && fact.matterRef !== null && deps.archivedOf(fact.matterRef) ? 'archived' : 'active',
          terminal,
          expertIds,
          updatedAt: fact.updatedAt,
          pinned,
          unread,
          ...(inbox === null ? {} : { inbox }),
        })
      }
      // Recent first inside every partition; the partitions themselves are counted, not merged.
      items.sort((left, right) => (left.updatedAt < right.updatedAt ? 1 : left.updatedAt > right.updatedAt ? -1 : 0))
      const capped: MatterListItem[] = []
      const perPartition = new Map<MatterListPartition, number>()
      for (const item of items) {
        const seen = perPartition.get(item.partition) ?? 0
        if (seen >= MAX_PER_PARTITION) continue
        perPartition.set(item.partition, seen + 1)
        capped.push(item)
      }
      const activeMatterRef = deps.activeMatterRef?.()
      if (activeMatterRef !== undefined && activeMatterRef !== null && !capped.some((item) => item.matterRef === activeMatterRef)) {
        const activeItem = items.find((item) => item.matterRef === activeMatterRef)
        if (activeItem !== undefined && activeItem.lifecycle === 'active') {
          const oldest = capped.map((item) => item.partition).lastIndexOf(activeItem.partition)
          if (oldest >= 0) capped.splice(oldest, 1, activeItem)
        }
      }
      return {
        state: 'read',
        code: null,
        items: capped,
        counts: {
          all: capped.length,
          action: capped.filter((item) => item.partition === 'action' && item.terminal === null).length,
          inProgress: capped.filter((item) => item.partition === 'in-progress' && item.terminal === null).length,
          acceptance: capped.filter((item) => item.partition === 'acceptance' && item.terminal === null).length,
          completed: capped.filter((item) => item.terminal === 'completed').length,
          cancelled: capped.filter((item) => item.terminal === 'cancelled').length,
        },
      }
    },
  }
}

/** The empty-but-honest default before any provider is wired. */
export function unavailableMatterList(code: string): MatterListState {
  return { state: 'unavailable', code, items: [], counts: { all: 0, action: 0, inProgress: 0, acceptance: 0, completed: 0, cancelled: 0 } }
}

/** R4 wiring: the row's workspace lookup, built from the main-owned link store and the folded
 *  workspace list. Lives here so main/index.ts keeps its line budget; the closure reads the
 *  latest fold on every derive, so a re-read moves the title with it. */
export function matterWorkspaceOf(
  defaultOf: (matterRef: string) => { readonly state: 'read', readonly workspaceRef: string | undefined } | { readonly state: 'unavailable', readonly code: string },
  folded: () => WorkspaceListStatus | undefined,
): (matterRef: string) => { readonly workspaceRef: string, readonly title: string | null } | null {
  return (matterRef) => {
    const link = defaultOf(matterRef)
    if (link.state !== 'read' || link.workspaceRef === undefined) return null
    const fold = folded()
    const entry = fold?.state === 'read' ? fold.entries.find((row) => row.workspaceId === link.workspaceRef) : undefined
    return { workspaceRef: link.workspaceRef, title: entry?.title ?? null }
  }
}

/** B1: the one read that turns persisted expert records into a row's avatar list.
 *
 * Two sources exist today and both are writes the product already made:
 *  - `sessions/context-bindings.json` keeps each matter's active expert preset (`activePresetId`);
 *  - `matters/review-reports.json` keeps the experts who reviewed this matter's artifacts.
 *
 * Nothing else is consulted and nothing is minted: an old matter with neither record answers `[]`,
 * so the row draws no avatar instead of a placeholder expert. The preset is normalised the same way
 * the session satellites already normalise it (`agt-006` → `AGT-006`). */
const EXPERT_PRESET_ID = /^(mgt|agt|usr)-[a-z0-9_-]{1,32}$/iu
const SAFE_EXPERT_REF = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/u
const MAX_ROW_EXPERTS = 8

export function matterExpertIdsOf(
  root: string,
  bindings: Pick<SessionContextBindingsStore, 'get'>,
  matterRef: string,
): readonly string[] {
  const ids = new Set<string>()
  const preset = bindings.get(matterRef)?.activePresetId ?? null
  if (preset !== null) {
    const normalised = preset.trim().replace(/^(mgt|agt|usr)-/iu, (prefix) => prefix.toUpperCase())
    if (EXPERT_PRESET_ID.test(normalised)) ids.add(normalised)
  }
  const reviews = readReviewStore(root)
  if (reviews.state === 'read') {
    for (const report of reviews.reports) {
      if (report.matterId !== matterRef) continue
      for (const expertId of report.expertIds) {
        if (SAFE_EXPERT_REF.test(expertId)) ids.add(expertId)
      }
    }
  }
  return [...ids].sort((left, right) => left.localeCompare(right, 'en')).slice(0, MAX_ROW_EXPERTS)
}
