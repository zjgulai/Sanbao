// T16 (ADR-0477): the single semantic-version range evaluator for dsh peer compatibility.
// Both curated registry claims (checked by the vitest cross-check) and live catalog rows
// (enriched by plugin-catalog.ts) are judged against SAGE_DSH_PEER_VERSION here — one
// implementation, one home. 'unknown' is an honest verdict for absent or unparsable ranges.
//
// Range semantics mirror the pinned runtime's own evaluator (dsh-app-boot's
// evaluatePluginCompatibility): `engines.dsh` decides alone when present (the catalog
// reader already selects that field), otherwise dsh* peers apply; every range is tested
// with node-semver `includePrerelease: true` — bounds decide, there is no prerelease
// tuple opt-in. That is what makes `>=0.2.0`, `*` and `~0.2.0` (>=0.2.0 <0.3.0) accept
// `0.2.1-rc.5` while `~0.1.0`/`^0.1.5` still reject it on the `<0.2.0` bound, and
// `<0.3.0` still admits `0.3.0-rc.x`.

import { SAGE_DSH_PEER_VERSION } from '../base/dsh-peer-version.js'

export type DshPeerStatus = 'ok' | 'incompatible' | 'unknown'

export { SAGE_DSH_PEER_VERSION }

interface SemverLike {
  readonly major: number
  readonly minor: number
  readonly patch: number
  readonly pre: readonly (string | number)[]
}

function parseVersion(text: string): SemverLike | null {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(text.trim())
  if (!match) return null
  const [, major, minor, patch, pre] = match
  if (minor === undefined || patch === undefined) return null
  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    pre: pre === undefined ? [] : pre.split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part)),
  }
}

function compareIdentifiers(a: readonly (string | number)[], b: readonly (string | number)[]): number {
  const length = Math.max(a.length, b.length)
  for (let index = 0; index < length; index += 1) {
    const left = a[index]
    const right = b[index]
    if (left === undefined) return -1
    if (right === undefined) return 1
    if (left === right) continue
    if (typeof left === 'number' && typeof right === 'number') return left < right ? -1 : 1
    if (typeof left === 'number') return -1
    if (typeof right === 'number') return 1
    return left < right ? -1 : 1
  }
  return 0
}

function compareSemver(a: SemverLike, b: SemverLike): number {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1
  if (a.pre.length === 0 && b.pre.length === 0) return 0
  if (a.pre.length === 0) return 1
  if (b.pre.length === 0) return -1
  return compareIdentifiers(a.pre, b.pre)
}

const PIN = parseVersion(SAGE_DSH_PEER_VERSION)

interface Bound {
  readonly kind: 'gte' | 'gt' | 'lte' | 'lt'
  readonly version: SemverLike
}

function meetsBound(bound: Bound): boolean {
  if (PIN === null) return false
  const compared = compareSemver(PIN, bound.version)
  switch (bound.kind) {
    case 'gte': return compared >= 0
    case 'gt': return compared > 0
    case 'lte': return compared <= 0
    case 'lt': return compared < 0
  }
}

function wildcard(major: number, minor: number | null): readonly Bound[] {
  // node-semver desugars x-ranges to plain bounds: `0.2.x` is `>=0.2.0 <0.3.0`;
  // includePrerelease decides whether the pin's tag participates (it does here).
  const low: SemverLike = { major, minor: minor ?? 0, patch: 0, pre: [] }
  const high: SemverLike = minor === null
    ? { major: major + 1, minor: 0, patch: 0, pre: [] }
    : { major, minor: minor + 1, patch: 0, pre: [] }
  return [
    { kind: 'gte', version: low },
    { kind: 'lt', version: high },
  ]
}

/** Reduce one comparator token to its bounds. Null when unparsable. */
function comparatorBounds(token: string): readonly Bound[] | null {
  if (token === '*' || token === 'x' || token === 'X') {
    // A bare wildcard has no bounds at all; under includePrerelease the pin satisfies.
    return []
  }
  const partial = /^(\d+)(?:\.(x|\*|\d+))?(?:\.(x|\*|\d+))?$/.exec(token)
  if (partial !== null) {
    const major = Number(partial[1])
    const minor = partial[2]
    const patch = partial[3]
    if (minor === undefined || minor === 'x' || minor === '*') return wildcard(major, null)
    if (patch === undefined || patch === 'x' || patch === '*') return wildcard(major, Number(minor))
    // else a full version falls through to the operator branch below
  }
  const range = /^(\^|~|>=|<=|>|<|=)?(.+)$/.exec(token)
  if (!range) return null
  const [, op = '=', body = ''] = range
  const version = parseVersion(body)
  if (version === null) {
    // Operators over partials: '^0.2' / '~0.2' / '>=0.2' style.
    const partialBody = /^(\d+)(?:\.(x|\*|\d+))?(?:\.(x|\*|\d+))?$/.exec(body)
    if (partialBody === null) return null
    const major = Number(partialBody[1])
    const minor = partialBody[2]
    const minorWildcard = minor === undefined || minor === 'x' || minor === '*'
    if (op === '^') {
      if (minorWildcard) return wildcard(major, null)
      return wildcard(major, Number(minor))
    }
    if (op === '~') {
      if (minorWildcard) return wildcard(major, null)
      return wildcard(major, Number(minor))
    }
    if (op === '>=' || op === '=') return [{ kind: 'gte', version: { major, minor: minorWildcard ? 0 : Number(minor), patch: 0, pre: [] } }]
    if (op === '<') return [{ kind: 'lt', version: { major, minor: minorWildcard ? 0 : Number(minor), patch: 0, pre: [] } }]
    return null
  }
  if (op === '^' || op === '~') {
    // node-semver upper bounds: `^0.2.0` is `>=0.2.0 <0.3.0` (0.x caret stays in-minor).
    const upper: SemverLike = op === '~'
      ? { major: version.major, minor: version.minor + 1, patch: 0, pre: [] }
      : version.major === 0
        ? { major: 0, minor: version.minor + 1, patch: 0, pre: [] }
        : { major: version.major + 1, minor: 0, patch: 0, pre: [] }
    return [
      { kind: 'gte', version: version },
      { kind: 'lt', version: upper },
    ]
  }
  if (op === '=' || op === undefined) {
    return [
      { kind: 'gte', version },
      { kind: 'lte', version },
    ]
  }
  const kind = op === '>=' ? 'gte' : op === '<=' ? 'lte' : op === '>' ? 'gt' : 'lt'
  return [{ kind, version }]
}

type GroupResult = 'sat' | 'unsat' | 'unknown'

/** A space-joined comparator set is AND-ed; a hyphen range expands to >=low <=high. */
function evaluateGroup(group: string): GroupResult {
  const text = group.trim()
  // Upstream `satisfies` requires a non-empty range before testing.
  if (text === '') return 'unsat'
  const hyphen = /^(.+?)\s+-\s+(.+)$/.exec(text)
  if (hyphen) {
    const low = parseVersion(hyphen[1] ?? '')
    const high = parseVersion(hyphen[2] ?? '')
    if (low === null || high === null) return 'unknown'
    return meetsBound({ kind: 'gte', version: low }) && meetsBound({ kind: 'lte', version: high }) ? 'sat' : 'unsat'
  }
  // Merge 'op version' pairs split by whitespace ('>= 0.2.0' -> '>=0.2.0').
  const tokens = text.split(/\s+/).filter(Boolean)
  const merged: string[] = []
  for (const token of tokens) {
    const previous = merged[merged.length - 1]
    if (previous !== undefined && /^(\^|~|>=|<=|>|<|=)$/.test(previous)) {
      merged[merged.length - 1] = previous + token
    } else {
      merged.push(token)
    }
  }
  for (const token of merged) {
    const bounds = comparatorBounds(token)
    if (bounds === null) return 'unknown'
    for (const bound of bounds) {
      if (!meetsBound(bound)) return 'unsat'
    }
  }
  return 'sat'
}

/** Judge one engines.dsh range string against the pinned Harness peer. */
export function dshPeerOk(range: string | null | undefined): DshPeerStatus {
  if (typeof range !== 'string' || range.trim() === '') return 'unknown'
  const groups = range.split('||')
  let sawUnknown = false
  for (const group of groups) {
    const verdict = evaluateGroup(group)
    if (verdict === 'sat') return 'ok'
    if (verdict === 'unknown') sawUnknown = true
  }
  return sawUnknown ? 'unknown' : 'incompatible'
}
