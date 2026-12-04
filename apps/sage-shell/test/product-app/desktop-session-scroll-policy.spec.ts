/** ADR-0437 D6: the pure scroll judgments.
 *
 *  These exist because the old follow formula was only wrong in a real window: jsdom reports
 *  every geometry as 0, so a broken coordinate mix passed every test. Each case below states the
 *  real-window fact it stands for.
 */
import { describe, expect, it } from 'vitest'

import {
  AUTO_LOAD_TOP_THRESHOLD_PX,
  distanceFromTranscriptEnd,
  followDecision,
  followTargetScrollTop,
  isAnchoredToEnd,
  isExplicitSend,
  shouldAutoLoadEarlierHistory,
} from '../../src/product/app/desktop/session/session-scroll.js'

describe('the transcript follow judgments (ADR-0437 D6)', () => {
  it('measures the distance in ONE coordinate system', () => {
    // Real-window shape: the transcript end sits 240px below the visible bottom of the scroller.
    // The old formula added the ancestor's offsetTop (137px) on top of this and concluded the
    // reader was "far away", so a following view silently stopped following.
    expect(distanceFromTranscriptEnd({ scrollerBottom: 900, transcriptEndBottom: 1140 })).toBe(240)
    // A short transcript: the end is above the viewport bottom -> negative, i.e. at the end.
    expect(distanceFromTranscriptEnd({ scrollerBottom: 900, transcriptEndBottom: 700 })).toBe(-200)
  })

  it('treats a negative distance as "already at the end"', () => {
    expect(isAnchoredToEnd(0)).toBe(true)
    expect(isAnchoredToEnd(-200)).toBe(true)
    expect(isAnchoredToEnd(80)).toBe(true)
    expect(isAnchoredToEnd(81)).toBe(false)
  })

  it('never scrolls to a negative offset', () => {
    expect(followTargetScrollTop({ scrollTop: 40, distancePx: -200 })).toBe(0)
    expect(followTargetScrollTop({ scrollTop: 1000, distancePx: 120 })).toBe(1120)
  })

  it('keeps following through one large block of output', () => {
    // The reader was anchored before the block arrived. The block pushed the end 2,000px below
    // the fold. Re-deciding from the POST-change distance would say "far away" and stop; the
    // captured intent says keep following.
    const decision = followDecision({ anchored: true, distancePx: 2000, scrollTop: 500 })
    expect(decision).toEqual({ follow: true, targetScrollTop: 2500 })
  })

  it('does not pull back a reader who scrolled up', () => {
    const decision = followDecision({ anchored: false, distancePx: 1800, scrollTop: 120 })
    expect(decision).toEqual({ follow: false, targetScrollTop: 120 })
  })

  it('tells an explicit send apart from a history page', () => {
    const history = [{ role: 'user' }, { role: 'assistant' }]
    // Older messages arriving (a page) keeps the same tail role.
    expect(isExplicitSend(history, [{ role: 'user' }, { role: 'assistant' }, { role: 'assistant' }])).toBe(false)
    // A new user row at the tail is the user's own send.
    expect(isExplicitSend(history, [{ role: 'user' }, { role: 'assistant' }, { role: 'user' }])).toBe(true)
    // Shrinking is never a send.
    expect(isExplicitSend(history, [{ role: 'user' }])).toBe(false)
    expect(isExplicitSend([], [])).toBe(false)
  })

  it('auto-triggers earlier history loading only near the scroll top when eligible (CUX-10)', () => {
    expect(AUTO_LOAD_TOP_THRESHOLD_PX).toBe(40)
    expect(shouldAutoLoadEarlierHistory({ scrollTop: 39, hasMore: true, loading: false, turnsCount: 12 })).toBe(true)
    expect(shouldAutoLoadEarlierHistory({ scrollTop: 40, hasMore: true, loading: false, turnsCount: 12 })).toBe(false)
    expect(shouldAutoLoadEarlierHistory({ scrollTop: 10, hasMore: false, loading: false, turnsCount: 12 })).toBe(false)
    expect(shouldAutoLoadEarlierHistory({ scrollTop: 10, hasMore: true, loading: true, turnsCount: 12 })).toBe(false)
    expect(shouldAutoLoadEarlierHistory({ scrollTop: 10, hasMore: true, loading: false, turnsCount: 11 })).toBe(false)
  })
})
