import type { ReviewProposal } from './evo-contracts.js'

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
  readonly nextLines: readonly string[]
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
    if (observed === ref.exactQuote) {
      candidates.push({
        proposal,
        startIndex: ref.startLine - 1,
        endIndex: ref.endLine - 1,
        nextLines: proposal.replacementText.split('\n'),
      })
      continue
    }
    if (ref.startLine === ref.endLine && ref.exactQuote.length > 0 && !ref.exactQuote.includes('\n')) {
      const idx = observed.indexOf(ref.exactQuote)
      if (idx !== -1 && observed.indexOf(ref.exactQuote, idx + 1) === -1) {
        const updatedLine = `${observed.slice(0, idx)}${proposal.replacementText}${observed.slice(idx + ref.exactQuote.length)}`
        candidates.push({
          proposal,
          startIndex: ref.startLine - 1,
          endIndex: ref.endLine - 1,
          nextLines: updatedLine.split('\n'),
        })
        continue
      }
    }
    skipped.push(proposal.proposalId)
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
    lines.splice(item.startIndex, item.endIndex - item.startIndex + 1, ...item.nextLines)
  }

  return {
    text: lines.join('\n'),
    appliedProposalIds: accepted.map((item) => item.proposal.proposalId),
    skippedProposalIds: skipped,
  }
}
