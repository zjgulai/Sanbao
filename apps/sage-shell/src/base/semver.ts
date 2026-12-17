/**
 * Strict SemVer 2.0.0 integer-tuple parser & comparator (`SAGE-W1-01`, `ADR-0666`).
 *
 * Pure `base/` primitive (zero external or `node:*` imports). Compares `(major, minor, patch)`
 * strictly as integers (`1.10.0 > 1.9.0`) and enforces SemVer 2.0.0 §11 pre-release identifier
 * precedence (release > pre-release; numeric identifiers compared as integers; numeric < ASCII).
 */

const SEMVER_RE =
  /^[vV]?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/u

const NUMERIC_ID_RE = /^(?:0|[1-9]\d*)$/u
const DIGITS_ONLY_RE = /^\d+$/u

export interface ParsedSemVer {
  readonly major: number
  readonly minor: number
  readonly patch: number
  readonly prerelease: readonly (number | string)[]
  readonly build: readonly string[]
}

export interface ParseSemVerOptions {
  readonly canonical?: boolean
}

export function parseSemVer(raw: string, options?: ParseSemVerOptions): ParsedSemVer | null {
  if (typeof raw !== 'string') return null
  const canonical = options?.canonical === true
  const trimmed = raw.trim()
  if (canonical && (raw !== trimmed || raw.startsWith('v') || raw.startsWith('V'))) {
    return null
  }
  const match = SEMVER_RE.exec(canonical ? raw : trimmed)
  if (match === null) return null

  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3])
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return null
  }

  const prerelease: Array<number | string> = []
  if (match[4] !== undefined && match[4] !== '') {
    for (const part of match[4].split('.')) {
      if (DIGITS_ONLY_RE.test(part)) {
        // SemVer 2.0.0 §9: numeric pre-release identifiers MUST NOT include leading zeroes.
        if (!NUMERIC_ID_RE.test(part)) return null
        const num = Number(part)
        if (!Number.isSafeInteger(num)) return null
        prerelease.push(num)
      } else {
        prerelease.push(part)
      }
    }
  }

  const build = match[5] !== undefined && match[5] !== '' ? match[5].split('.') : []

  return {
    major,
    minor,
    patch,
    prerelease,
    build,
  }
}

function compareInts(a: number, b: number): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0
}

function comparePrereleaseLists(
  a: readonly (number | string)[],
  b: readonly (number | string)[],
): -1 | 0 | 1 {
  if (a.length === 0 && b.length === 0) return 0
  // Normal release has higher precedence than a pre-release version.
  if (a.length === 0) return 1
  if (b.length === 0) return -1

  const len = Math.min(a.length, b.length)
  for (let i = 0; i < len; i += 1) {
    const idA = a[i]
    const idB = b[i]
    if (idA === undefined || idB === undefined || idA === idB) continue
    const aNum = typeof idA === 'number'
    const bNum = typeof idB === 'number'
    if (aNum && bNum) return compareInts(idA, idB)
    // Numeric identifiers always have lower precedence than non-numeric identifiers.
    if (aNum !== bNum) return aNum ? -1 : 1
    return idA < idB ? -1 : 1
  }

  return compareInts(a.length, b.length)
}

function compareParsedSemVer(parsedA: ParsedSemVer, parsedB: ParsedSemVer): -1 | 0 | 1 {
  const majorCmp = compareInts(parsedA.major, parsedB.major)
  if (majorCmp !== 0) return majorCmp
  const minorCmp = compareInts(parsedA.minor, parsedB.minor)
  if (minorCmp !== 0) return minorCmp
  const patchCmp = compareInts(parsedA.patch, parsedB.patch)
  if (patchCmp !== 0) return patchCmp

  return comparePrereleaseLists(parsedA.prerelease, parsedB.prerelease)
}

export function compareSemVer(a: string, b: string): -1 | 0 | 1 {
  const parsedA = parseSemVer(a)
  const parsedB = parseSemVer(b)
  if (parsedA === null) {
    throw new TypeError(`semver: invalid version string ${JSON.stringify(a)}`)
  }
  if (parsedB === null) {
    throw new TypeError(`semver: invalid version string ${JSON.stringify(b)}`)
  }

  return compareParsedSemVer(parsedA, parsedB)
}

export function isStrictlyOlderCanonicalSemVer(older: unknown, newer: unknown): boolean {
  if (typeof older !== 'string' || typeof newer !== 'string') return false
  const parsedOlder = parseSemVer(older, { canonical: true })
  if (parsedOlder === null) return false
  const parsedNewer = parseSemVer(newer, { canonical: true })
  if (parsedNewer === null) return false
  return compareParsedSemVer(parsedOlder, parsedNewer) === -1
}
