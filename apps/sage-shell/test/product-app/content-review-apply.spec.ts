import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { applyProposalsByOccurrence, type OccurrenceDocument } from '../../src/product/app/desktop/session/content-review-apply.js'
import type { ReviewProposal } from '../../src/domain/evo-contracts.js'

const here = dirname(fileURLToPath(import.meta.url))
const helperPath = join(here, '..', '..', 'src', 'product', 'app', 'desktop', 'session', 'content-review-apply.ts')

const document: OccurrenceDocument = {
  filePath: 'listing.md',
  revisionId: 'rev-1',
  content: '标题\n运费 $49\n运费 $49\n库存 10\n结尾',
}

function proposal(overrides: Partial<ReviewProposal['occurrenceRef']> = {}, id = 'p1'): ReviewProposal {
  return {
    proposalId: id,
    occurrenceRef: {
      filePath: 'listing.md',
      revisionId: 'rev-1',
      startLine: 3,
      endLine: 3,
      exactQuote: '运费 $49',
      ...overrides,
    },
    replacementText: '运费 $59',
    ruleCitation: '定价规范 3.2',
  }
}

describe('UI-T18 (T-W3-03) — proposals apply by occurrence, never by global literal replacement', () => {
  it('changes only the named line when the same literal appears several times', () => {
    const result = applyProposalsByOccurrence(document, [proposal()])
    expect(result.text).toBe('标题\n运费 $49\n运费 $59\n库存 10\n结尾')
    expect(result.appliedProposalIds).toEqual(['p1'])
    expect(result.skippedProposalIds).toEqual([])
  })

  it('replaces a multi-line range exactly and keeps neighbouring lines byte-identical', () => {
    const result = applyProposalsByOccurrence(document, [proposal({ startLine: 2, endLine: 3, exactQuote: '运费 $49\n运费 $49' }, 'p2')])
    expect(result.text).toBe('标题\n运费 $59\n库存 10\n结尾')
  })

  it('skips a proposal whose revision, quote or range does not match the document', () => {
    const wrongRevision = applyProposalsByOccurrence(document, [proposal({ revisionId: 'rev-2' }, 'p1')])
    expect(wrongRevision.text).toBe(document.content)
    expect(wrongRevision.skippedProposalIds).toEqual(['p1'])

    const wrongQuote = applyProposalsByOccurrence(document, [proposal({ exactQuote: '运费 $49\n库存 10' }, 'p2')])
    expect(wrongQuote.text).toBe(document.content)
    expect(wrongQuote.skippedProposalIds).toEqual(['p2'])

    const outOfRange = applyProposalsByOccurrence(document, [proposal({ startLine: 9, endLine: 9 }, 'p3')])
    expect(outOfRange.text).toBe(document.content)
    expect(outOfRange.skippedProposalIds).toEqual(['p3'])
  })

  it('skips an overlapping proposal instead of corrupting the accepted range', () => {
    const result = applyProposalsByOccurrence(document, [
      proposal({ startLine: 2, endLine: 3, exactQuote: '运费 $49\n运费 $49' }, 'p1'),
      proposal({ startLine: 3, endLine: 4, exactQuote: '运费 $49\n库存 10' }, 'p2'),
    ])
    expect(result.appliedProposalIds).toEqual(['p1'])
    expect(result.skippedProposalIds).toEqual(['p2'])
    expect(result.text).toBe('标题\n运费 $59\n库存 10\n结尾')
  })

  it('contains no String.prototype.replace call at all', () => {
    const source = readFileSync(helperPath, 'utf8')
    expect(source).not.toContain('.replace(')
    const reviewPath = join(here, '..', '..', 'src', 'product', 'app', 'desktop', 'session', 'review-reports-section.tsx')
    expect(readFileSync(reviewPath, 'utf8')).not.toContain('.replace(')
  })
})
