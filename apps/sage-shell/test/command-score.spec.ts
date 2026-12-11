/** ADR-0445 / BUI-II-2: the command palette's ranking.
 *
 *  A ranking is only as good as its refusals, so the negative cases here are the point: a scorer
 *  that matches everything always "finds" the right thing and is useless for typing. Half of this
 *  file exists to prove the scorer says no.
 */
import { describe, expect, it } from 'vitest'
import {
  COMMAND_CANDIDATES,
  boundedDistance,
  isSubsequence,
  rankCommands,
  scoreCandidate,
  type CommandCandidate,
} from '../src/product/app/desktop/composer/command-score.js'

const KNOWLEDGE: CommandCandidate = { id: 'k', label: '知识中心', pinyin: 'zhishizhongxin', initials: 'zszx' }

const scoreOf = (query: string, candidate: CommandCandidate) => scoreCandidate(query, candidate)?.score ?? 0
const reasonOf = (query: string, candidate: CommandCandidate) => scoreCandidate(query, candidate)?.reason ?? null

describe('the command scorer', () => {
  it('finds a Chinese page by its own name', () => {
    expect(scoreOf('知识中心', KNOWLEDGE)).toBe(100)
    expect(reasonOf('知识中心', KNOWLEDGE)).toBe('exact-label')
    expect(reasonOf('知识', KNOWLEDGE)).toBe('label-prefix')
    expect(scoreOf('中心', KNOWLEDGE)).toBeGreaterThan(0)
    expect(reasonOf('中心', KNOWLEDGE)).toBe('label-substring')
  })

  it('finds it by pinyin initials — the reason this module exists', () => {
    // Blender ranks word-initials highly; the Chinese equivalent is the pinyin initials.
    expect(scoreOf('zszx', KNOWLEDGE)).toBe(84)
    expect(reasonOf('zszx', KNOWLEDGE)).toBe('initials')
    expect(scoreOf('ZSZX', KNOWLEDGE)).toBe(84) // case does not matter
  })

  it('finds it by full pinyin prefix', () => {
    expect(reasonOf('zhishi', KNOWLEDGE)).toBe('pinyin-prefix')
    expect(reasonOf('zhishizhongxin', KNOWLEDGE)).toBe('pinyin-prefix')
    expect(scoreOf('zhishi', KNOWLEDGE)).toBeGreaterThan(0)
  })

  it('finds it by scattered initials, as a fast typist would', () => {
    // `zzx` skips the `s`; a strict prefix match would miss it entirely.
    expect(reasonOf('zzx', KNOWLEDGE)).toBe('initials-subsequence')
  })

  it('forgives a near-miss spelling once the query is long enough', () => {
    // A transposed pair in a 14-character pinyin string.
    expect(reasonOf('zhishizhongxni', KNOWLEDGE)).toBe('typo')
  })

  it('does NOT forgive short queries by distance', () => {
    // The failure mode that would make the palette feel broken: matching everything.
    // Note `zs` is NOT in this list: it is a legitimate subsequence of `zszx` and a user typing
    // it means 知识中心. What must fail is distance-based near-miss matching on short input.
    expect(scoreCandidate('g', KNOWLEDGE)).toBeNull()
    expect(scoreCandidate('xyz', KNOWLEDGE)).toBeNull()
    expect(scoreCandidate('愿意', KNOWLEDGE)).toBeNull()
    expect(scoreCandidate('zszxzszx', KNOWLEDGE)).toBeNull()
    // And `zs` reaches it by subsequence, not by typo forgiveness — the reason matters.
    expect(reasonOf('zs', KNOWLEDGE)).toBe('initials-subsequence')
  })

  it('ranks the more specific match above the vaguer one', () => {
    const expert: CommandCandidate = { id: 'e', label: '专家', pinyin: 'zhuanjia', initials: 'zj' }
    const team: CommandCandidate = { id: 't', label: '专家团队', pinyin: 'zhuanjiatuandui', initials: 'zjtd' }
    const ranked = rankCommands('专家', [team, expert])
    expect(ranked[0]?.candidate.id).toBe('e') // exact beats prefix
    const rankedTeam = rankCommands('专家团队', [expert, team])
    expect(rankedTeam[0]?.candidate.id).toBe('t')
  })

  it('lifts a recently-chosen item, but never invents a match', () => {
    const a: CommandCandidate = { id: 'a', label: '工作区', pinyin: 'gongzuoqu', initials: 'gzq' }
    const b: CommandCandidate = { id: 'b', label: '工作区设置', pinyin: 'gongzuoqushezhi', initials: 'gzqsz' }
    const withoutRecent = rankCommands('gongzuoqu', [b, a])
    // Both are pinyin-prefix matches with the same score, so input order decides — which is why
    // the caller controls the order and recency only re-orders equal matches.
    expect(withoutRecent.map(hit => hit.candidate.id)).toEqual(['b', 'a'])
    const withRecent = rankCommands('gongzuoqu', [b, a], { recent: ['a'] })
    expect(withRecent[0]?.candidate.id).toBe('a')
    // No match means no match, regardless of recency.
    expect(rankCommands('完全无关', [a], { recent: ['a'] })).toHaveLength(0)
  })

  it('decays the recency lift as older picks recede', () => {
    const target: CommandCandidate = { id: 'x', label: '成果', pinyin: 'chengguo', initials: 'cg' }
    const base = scoreOf('chengguo', target)
    // Picked just now: full lift.
    const fresh = rankCommands('chengguo', [target], { recent: ['x'] })[0]?.score ?? 0
    expect(fresh).toBeGreaterThan(base)
    // Picked 39 other picks ago: the lift is nearly gone. The age is "picks since", so the target
    // must be at the FRONT of the history with others after it — an earlier version of this test
    // put it last, which is by definition "picked a moment ago", and both sides read 120.
    const stale = rankCommands('chengguo', [target], {
      recent: ['x', ...Array.from({ length: 39 }, (_, i) => `f${i}`)],
    })[0]?.score ?? 0
    expect(stale).toBeLessThan(fresh)
    // 39 picks later the lift is 1/40 of the boost — near zero but not exactly zero, because the
    // horizon is 40 picks. Asserting `=== base` pinned the wrong thing: the decay is asymptotic to
    // the plain score, not a cliff at the last pick.
    expect(stale - base).toBeLessThanOrEqual(1)
  })

  it('returns nothing for an empty query instead of everything', () => {
    expect(rankCommands('', COMMAND_CANDIDATES)).toHaveLength(0)
    expect(rankCommands('   ', COMMAND_CANDIDATES)).toHaveLength(0)
  })

  it('covers every navigable page, and every candidate is reachable by its own name', () => {
    // 20 `Page` values (ADR-0448 Q1-A retired 通用 / 站点 / 运行模式; ADR-0653 D2 added 工作流).
    // The count is asserted so adding a page fails here until it is registered — a palette that
    // silently misses a page is worse than one that is obviously incomplete.
    expect(COMMAND_CANDIDATES).toHaveLength(20)
    for (const candidate of COMMAND_CANDIDATES) {
      expect(scoreOf(candidate.label, candidate), candidate.label).toBeGreaterThan(0)
      expect(candidate.page, candidate.label).toBeDefined()
    }
    const ids = new Set(COMMAND_CANDIDATES.map(candidate => candidate.id))
    expect(ids.size).toBe(COMMAND_CANDIDATES.length)
  })

  it('finds every page by typing its initials, with no page left unreachable', () => {
    for (const candidate of COMMAND_CANDIDATES) {
      const hit = scoreCandidate(candidate.initials!, candidate)
      expect(hit, `${candidate.label} via ${candidate.initials}`).not.toBeNull()
    }
  })

  it('finds English keywords, which is how a bilingual user searches', () => {
    const settings = COMMAND_CANDIDATES.find(candidate => candidate.label === '账号与设置')!
    expect(reasonOf('setting', settings)).toBe('keyword')
    expect(scoreOf('settings', settings)).toBeGreaterThan(0)
    // A single letter is a prefix of the keyword, so it legitimately matches several pages; what
    // must not happen is a single letter matching by distance.
    expect(scoreCandidate('中文单字不匹配', settings)).toBeNull()
  })
})

describe('the small string helpers', () => {
  it('bounds the edit distance instead of computing all of it', () => {
    expect(boundedDistance('abc', 'abc', 0)).toBe(0)
    expect(boundedDistance('abc', 'abd', 1)).toBe(1)
    expect(boundedDistance('abc', 'abcdef', 1)).toBe(2) // over the limit, reported as limit + 1
    expect(boundedDistance('', 'abc', 2)).toBe(3)
  })

  it('checks subsequence order, not just membership', () => {
    expect(isSubsequence('zszx', 'zszx')).toBe(true)
    expect(isSubsequence('zzx', 'zszx')).toBe(true)
    expect(isSubsequence('zzsx', 'zszx')).toBe(false) // order matters
    expect(isSubsequence('', 'zszx')).toBe(false) // the empty query is not a match
  })
})
