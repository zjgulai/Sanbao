/**
 * ADR-0445 / BUI-II-2: the command palette's scoring, as pure functions.
 *
 * BUI keeps Blender's menu search: word-initials matching (`"ad cu"` finds "Add Cube"), typo
 * forgiveness, and recently-chosen items ranked first. The idea transfers to Sage with one
 * adaptation — Chinese labels are found by their pinyin, not by Latin initials. `zszx` must find
 * 「知识中心」 and `zhishi` must find it too.
 *
 * Why this is its own module with no React in it:
 *   - the ranking is the whole feature; the panel is a shell around it. Separating them means the
 *     rules can be tested by the hundred without a DOM, and a ranking change cannot hide behind a
 *     component's lifecycle.
 *   - pinyin data is a constant table, not a dependency. Sage's navigable set is 22 `Page` values
 *     plus a few commands; a `pinyin` npm package would be a new supply-chain edge for 30 rows of
 *     strings. AGENTS.md rule 6 asks for the existing capability first; here the cheap correct
 *     thing is the table.
 */

export interface CommandCandidate {
  readonly id: string
  /** What the user reads: 「知识中心」. */
  readonly label: string
  /** Full pinyin, lower-case, no separators: `zhishizhongxin`. */
  readonly pinyin?: string
  /** Word-initials, lower-case: `zszx`. */
  readonly initials?: string
  /** Extra terms that should find this entry (English name, synonyms). */
  readonly keywords?: readonly string[]
  /** Where it goes; the palette only lists what it can actually reach. */
  readonly page?: string
  /** The keyboard shortcut that reaches the same place, shown as a hint (⌘N, ⌘K). */
  readonly hint?: string
}

/** One scored hit. `score` is comparable; 0 means "does not match" and is never returned. */
export interface CommandHit {
  readonly candidate: CommandCandidate
  readonly score: number
  /** Why it matched — carried so a surprising ordering can be explained instead of argued about. */
  readonly reason: 'exact-label' | 'label-prefix' | 'initials' | 'pinyin-prefix' | 'initials-subsequence' | 'label-substring' | 'keyword' | 'typo'
}

/** How much a recent pick lifts an item; applied multiplicatively so it cannot invent a match. */
const RECENT_BOOST = 1.5
/** How fast that lift decays: after this many picks it is worth nothing. */
const RECENT_HORIZON = 40

/** Bounded edit distance: returns `limit + 1` as soon as the bound is exceeded. */
export function boundedDistance(a: string, b: string, limit: number): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > limit) return limit + 1
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    let best = i
    for (let j = 1; j <= b.length; j += 1) {
      const substitution = previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)
      const deletion = previous[j]! + 1
      const insertion = current[j - 1]! + 1
      const value = Math.min(substitution, deletion, insertion)
      current.push(value)
      if (value < best) best = value
    }
    if (best > limit) return limit + 1
    previous = current
  }
  return previous[b.length]!
}

/** True when every character of `needle` appears in `haystack` in order (not necessarily adjacent). */
export function isSubsequence(needle: string, haystack: string): boolean {
  if (needle === '') return false
  let index = 0
  for (const char of haystack) {
    if (char === needle[index]) index += 1
    if (index === needle.length) return true
  }
  return index === needle.length
}

/**
 * Score one candidate against one query. Higher is better; 0 means no match.
 *
 * The ordering encodes what a person means when they type:
 *   typing the whole name  >  its beginning  >  its initials  >  its pinyin prefix  >
 *   scattered initials  >  a substring  >  a keyword  >  a near-miss spelling.
 */
export function scoreCandidate(query: string, candidate: CommandCandidate): CommandHit | null {
  const raw = query.trim()
  if (raw === '') return null
  const q = raw.toLowerCase()
  const label = candidate.label.toLowerCase()
  const pinyin = candidate.pinyin?.toLowerCase() ?? ''
  const initials = candidate.initials?.toLowerCase() ?? ''

  if (label === q) return { candidate, score: 100, reason: 'exact-label' }
  if (label.startsWith(q)) return { candidate, score: 90, reason: 'label-prefix' }
  // Initials are the Blender habit: `zszx` is faster than the full name for anyone who knows it.
  if (initials !== '' && initials === q) return { candidate, score: 84, reason: 'initials' }
  if (pinyin !== '' && pinyin.startsWith(q)) return { candidate, score: 80, reason: 'pinyin-prefix' }
  if (initials !== '' && q.length >= 2 && isSubsequence(q, initials)) {
    return { candidate, score: 66, reason: 'initials-subsequence' }
  }
  if (label.includes(q)) return { candidate, score: 58, reason: 'label-substring' }
  for (const keyword of candidate.keywords ?? []) {
    const k = keyword.toLowerCase()
    if (k === q) return { candidate, score: 56, reason: 'keyword' }
    if (k.startsWith(q)) return { candidate, score: 52, reason: 'keyword' }
    if (k.includes(q)) return { candidate, score: 44, reason: 'keyword' }
  }
  // Typo forgiveness only once the query is long enough to have a shape. `zs` should never match
  // 「工作区」 by distance; `zhishizhongxni` should still find 「知识中心」.
  if (q.length >= 4) {
    const limit = q.length >= 8 ? 2 : 1
    const against = pinyin !== '' ? pinyin : label
    const distance = boundedDistance(q, against, limit)
    if (distance <= limit) {
      return { candidate, score: Math.max(20, 40 - distance * 8), reason: 'typo' }
    }
  }
  return null
}

export interface RankOptions {
  /** Ids the user picked before, most recent last. */
  readonly recent?: readonly string[]
}

/** Rank every candidate, most relevant first. Ties keep the input order, which callers control. */
export function rankCommands(
  query: string,
  candidates: readonly CommandCandidate[],
  options: RankOptions = {},
): readonly CommandHit[] {
  const recent = options.recent ?? []
  const recencyOf = (id: string): number => {
    const index = recent.lastIndexOf(id)
    if (index === -1) return 0
    // `age` is "how many picks happened after this one", which is `length - 1 - index`... except
    // that is ALWAYS 0 for the newest occurrence of anything, so it cannot express decay. What
    // decays is the distance from the END of the history to this pick: an item picked first of
    // forty is old even though it is the newest occurrence of itself.
    const sincePick = recent.length - index
    return Math.max(0, 1 - (sincePick - 1) / RECENT_HORIZON)
  }
  const hits: Array<{ hit: CommandHit, order: number }> = []
  for (const [order, candidate] of candidates.entries()) {
    const hit = scoreCandidate(query, candidate)
    if (hit === null) continue
    const boost = 1 + (RECENT_BOOST - 1) * recencyOf(candidate.id)
    hits.push({ hit: { ...hit, score: Math.round(hit.score * boost) }, order })
  }
  hits.sort((a, b) => b.hit.score - a.hit.score || a.order - b.order)
  return hits.map(entry => entry.hit)
}

/**
 * The navigable set, with the pinyin a Chinese keyboard would produce.
 *
 * Hand-written on purpose: 22 rows of data are cheaper to review than a dependency, and the
 * `initials` values are the ones a person actually types, not an algorithm's guess. When a `Page`
 * is added the palette test fails until it appears here — that is the intended pressure.
 */
export const COMMAND_CANDIDATES: readonly CommandCandidate[] = Object.freeze([
  { id: 'page-新任务', label: '新任务', pinyin: 'xinrenwu', initials: 'xrw', keywords: ['new task', 'compose'], page: '新任务', hint: '⌘N' },
  { id: 'page-搜索', label: '搜索', pinyin: 'sousuo', initials: 'ss', keywords: ['search', 'find'], page: '搜索', hint: '⌘K' },
  { id: 'page-工作流', label: '工作流', pinyin: 'gongzuoliu', initials: 'gzl', keywords: ['workflow'], page: '工作流' },
  { id: 'page-工作区', label: '工作区', pinyin: 'gongzuoqu', initials: 'gzq', keywords: ['workspace'], page: '工作区' },
  { id: 'page-专家', label: '专家', pinyin: 'zhuanjia', initials: 'zj', keywords: ['expert'], page: '专家' },
  { id: 'page-知识中心', label: '知识中心', pinyin: 'zhishizhongxin', initials: 'zszx', keywords: ['knowledge'], page: '知识中心' },
  { id: 'page-协作', label: '协作', pinyin: 'xiezuo', initials: 'xz', keywords: ['collaboration'], page: '协作' },
  { id: 'page-自动化', label: '自动化', pinyin: 'zidonghua', initials: 'zdh', keywords: ['automation'], page: '自动化' },
  { id: 'page-扩展', label: '扩展', pinyin: 'kuozhan', initials: 'kz', keywords: ['extension', 'plugin'], page: '扩展' },
  { id: 'page-账号与设置', label: '账号与设置', pinyin: 'zhanghaoyushezhi', initials: 'zhysz', keywords: ['settings', 'account'], page: '账号与设置' },
  { id: 'page-收件', label: '收件', pinyin: 'shoujian', initials: 'sj', keywords: ['inbox'], page: '收件' },
  { id: 'page-进行中', label: '进行中', pinyin: 'jinxingzhong', initials: 'jxz', keywords: ['in progress'], page: '进行中' },
  { id: 'page-成果', label: '成果', pinyin: 'chengguo', initials: 'cg', keywords: ['outcome'], page: '成果' },
  { id: 'page-全部任务', label: '全部任务', pinyin: 'quanburenwu', initials: 'qbrw', keywords: ['all tasks'], page: '全部任务' },
  { id: 'page-通知中心', label: '通知中心', pinyin: 'tongzhizhongxin', initials: 'tzzx', keywords: ['notifications'], page: '通知中心' },
  { id: 'page-用量与账单', label: '用量与账单', pinyin: 'yongliangyuzhangdan', initials: 'ylyzd', keywords: ['usage', 'billing'], page: '用量与账单' },
  { id: 'page-专家团队', label: '专家团队', pinyin: 'zhuanjiatuandui', initials: 'zjtd', keywords: ['expert team'], page: '专家团队' },
  { id: 'page-专家协作网络', label: '专家协作网络', pinyin: 'zhuanjiaxiezuowangluo', initials: 'zjxzwl', keywords: ['expert network'], page: '专家协作网络' },
  { id: 'page-新建专家', label: '新建专家', pinyin: 'xinjianzhuanjia', initials: 'xjzj', keywords: ['new expert'], page: '新建专家' },
  { id: 'page-编排视图', label: '编排视图', pinyin: 'bianpaishitu', initials: 'bpst', keywords: ['orchestration', 'playbook'], page: '编排视图' },
])
