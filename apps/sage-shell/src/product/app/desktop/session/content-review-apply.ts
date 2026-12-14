import type { ReviewProposal } from '../../../../domain/evo-contracts.js'

/**
 * UI-T18 (T-W3-03, Stitch 23): apply review proposals by occurrence, never by a global string
 * replacement.
 *
 * Every proposal names its own `filePath / revisionId / startLine / endLine` and carries the
 * exact quote those lines must contain. A proposal is applied only when:
 *   - the file and baseline revision match the document being edited;
 *   - the line range is inside the document;
 *   - the current text of those lines equals `exactQuote` byte-for-byte;
 *   - its range does not overlap a proposal already accepted.
 *
 * Any other proposal is reported as skipped — it is never silently substituted elsewhere.
 * This module deliberately contains no `String.prototype.replace`: the same literal appearing
 * on several lines must not be touched outside the named occurrence.
 */

export interface OccurrenceDocument {
  readonly filePath: string
  readonly revisionId: string
  readonly content: string
}

export interface OccurrenceApplyResult {
  readonly text: string
  readonly appliedProposalIds: readonly string[]
  readonly skippedProposalIds: readonly string[]
}

interface Candidate {
  readonly proposal: ReviewProposal
  readonly startIndex: number
  readonly endIndex: number
}

export function applyProposalsByOccurrence(
  document: OccurrenceDocument,
  proposals: readonly ReviewProposal[],
): OccurrenceApplyResult {
  const lines = document.content.split('\n')
  const candidates: Candidate[] = []
  const skipped: string[] = []

  for (const proposal of proposals) {
    const ref = proposal.occurrenceRef
    if (ref.filePath !== document.filePath || ref.revisionId !== document.revisionId) {
      skipped.push(proposal.proposalId)
      continue
    }
    if (!Number.isSafeInteger(ref.startLine) || !Number.isSafeInteger(ref.endLine)
      || ref.startLine < 1 || ref.endLine < ref.startLine || ref.endLine > lines.length) {
      skipped.push(proposal.proposalId)
      continue
    }
    const observed = lines.slice(ref.startLine - 1, ref.endLine).join('\n')
    if (observed !== ref.exactQuote) {
      skipped.push(proposal.proposalId)
      continue
    }
    candidates.push({ proposal, startIndex: ref.startLine - 1, endIndex: ref.endLine - 1 })
  }

  candidates.sort((a, b) => a.startIndex - b.startIndex)
  const accepted: Candidate[] = []
  let lastEnd = -1
  for (const candidate of candidates) {
    if (candidate.startIndex <= lastEnd) {
      skipped.push(candidate.proposal.proposalId)
      continue
    }
    accepted.push(candidate)
    lastEnd = candidate.endIndex
  }

  const descending = [...accepted].sort((a, b) => b.startIndex - a.startIndex)
  for (const item of descending) {
    lines.splice(item.startIndex, item.endIndex - item.startIndex + 1, ...item.proposal.replacementText.split('\n'))
  }

  return {
    text: lines.join('\n'),
    appliedProposalIds: accepted.map((item) => item.proposal.proposalId),
    skippedProposalIds: skipped,
  }
}
