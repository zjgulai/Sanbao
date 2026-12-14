/**
 * Multi-branch conversation projection for Chat `< 1/2 >` version navigation.
 *
 * When a user message `M` (`requestId: R_0`) has saved edit versions `v1..vN`, any resent
 * version `vK` whose `requestId: R_k` matches a subsequent user turn in `nodes` represents an
 * alternate reply branch anchored on `M`:
 * - Selecting position `0` (`原文`) shows `M`'s downstream turn nodes and hides duplicate
 *   resent branch turns spawned from `M`.
 * - Selecting position `k >= 1` (`vK`) swaps the downstream nodes anchored after `M` to that
 *   resent branch's real answer/turn nodes (when present in the transcript).
 */
import type { ConversationNode } from './session-assembly.js'
import type { DesktopSessionEditRecord } from './session-edits.js'

interface TurnSlice {
  readonly startIndex: number
  readonly endExclusive: number
  readonly requestId: string | null
}

function sliceUserTurns(nodes: readonly ConversationNode[]): TurnSlice[] {
  const userIndices: number[] = []
  for (let idx = 0; idx < nodes.length; idx += 1) {
    if (nodes[idx]?.kind === 'user') userIndices.push(idx)
  }
  return userIndices.map((startIndex, pos) => {
    const nextUserIndex = userIndices[pos + 1]
    return {
      startIndex,
      endExclusive: nextUserIndex ?? nodes.length,
      requestId: (nodes[startIndex] as Extract<ConversationNode, { kind: 'user' }>).requestId,
    }
  })
}

export function projectNodesForSelectedBranches(
  nodes: readonly ConversationNode[],
  sessionEdits: readonly DesktopSessionEditRecord[] | undefined,
  selectedPosByRef: Readonly<Record<string, number>>,
): readonly ConversationNode[] {
  if (sessionEdits === undefined || sessionEdits.length === 0 || nodes.length === 0) {
    return nodes
  }
  const editsByRef = new Map<string, DesktopSessionEditRecord>()
  const branchChildToParent = new Map<string, string>()
  for (const record of sessionEdits) {
    if (record.versions.length === 0) continue
    editsByRef.set(record.messageRef, record)
    for (const version of record.versions) {
      if (version.requestId !== '' && version.requestId !== record.messageRef) {
        branchChildToParent.set(version.requestId, record.messageRef)
      }
    }
  }
  if (editsByRef.size === 0) return nodes

  const slices = sliceUserTurns(nodes)
  if (slices.length === 0) return nodes
  const sliceByRequestId = new Map<string, TurnSlice>()
  for (const slice of slices) {
    if (slice.requestId !== null && slice.requestId !== '') {
      sliceByRequestId.set(slice.requestId, slice)
    }
  }

  // Only fold child turns that actually appear as separate user turns in the transcript and have
  // a non-empty edit owner; leading non-user nodes before the first user turn stay intact.
  const firstUserIndex = slices[0]!.startIndex
  const out: ConversationNode[] = nodes.slice(0, firstUserIndex)
  const foldedChildRefs = new Set<string>()
  for (const [childRef, parentRef] of branchChildToParent) {
    if (sliceByRequestId.has(childRef) && sliceByRequestId.has(parentRef)) {
      foldedChildRefs.add(childRef)
    }
  }

  for (const slice of slices) {
    if (slice.requestId !== null && foldedChildRefs.has(slice.requestId)) {
      continue
    }
    const userNode = nodes[slice.startIndex]!
    out.push(userNode)

    const editRecord = slice.requestId !== null ? editsByRef.get(slice.requestId) : undefined
    const selectedPos = slice.requestId !== null ? (selectedPosByRef[slice.requestId] ?? 0) : 0
    if (editRecord !== undefined && selectedPos > 0 && selectedPos <= editRecord.versions.length) {
      const targetVersion = editRecord.versions[selectedPos - 1]
      const branchSlice = targetVersion !== undefined ? sliceByRequestId.get(targetVersion.requestId) : undefined
      if (branchSlice !== undefined) {
        out.push(...nodes.slice(branchSlice.startIndex + 1, branchSlice.endExclusive))
        continue
      }
    }
    out.push(...nodes.slice(slice.startIndex + 1, slice.endExclusive))
  }

  return out
}
