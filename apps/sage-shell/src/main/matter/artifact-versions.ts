/** R13 + Wave 3 F07 (ADR-0521): artifact version history and two-version line diff over
 *  confirmed snapshots in `ArtifactRecord.history` (falling back to `[record.version]` when
 *  a record predates multi-snapshot tracking). */
import type { ArtifactDiff, ArtifactVersionList } from '../../appservice/contracts.js'

import type { ArtifactRecord } from './artifacts.js'

export interface ArtifactVersionPorts {
  readonly artifactVersions: (request: { readonly artifactId: string }) => ArtifactVersionList
  readonly artifactDiff: (request: {
    readonly artifactId: string
    readonly fromVersion: string
    readonly toVersion: string
  }) => ArtifactDiff
}

function buildLineDiffHunks(
  fromText: string,
  toText: string,
): readonly { readonly kind: 'added' | 'removed' | 'unchanged'; readonly text: string }[] {
  if (fromText === toText) return []
  const fromLines = fromText.replace(/\r\n?/gu, '\n').split('\n')
  const toLines = toText.replace(/\r\n?/gu, '\n').split('\n')
  const maxLines = Math.max(fromLines.length, toLines.length)
  const hunks: { kind: 'added' | 'removed' | 'unchanged'; text: string }[] = []
  for (let i = 0; i < Math.min(maxLines, 120); i += 1) {
    const a = fromLines[i]
    const b = toLines[i]
    if (a === b && a !== undefined) {
      hunks.push({ kind: 'unchanged', text: a })
    } else {
      if (a !== undefined) hunks.push({ kind: 'removed', text: a })
      if (b !== undefined) hunks.push({ kind: 'added', text: b })
    }
  }
  return hunks
}

export function createArtifactVersions(recordFor: (artifactId: string) => ArtifactRecord | undefined): ArtifactVersionPorts {
  return {
    artifactVersions: (request) => {
      const record = recordFor(request.artifactId)
      if (record === undefined) return { state: 'unavailable', reason: 'artifact-unknown' }
      const history = record.history !== undefined && record.history.length > 0
        ? record.history
        : [{ version: record.version, savedAt: record.observedAt, size: record.bytes }]
      return {
        state: 'read',
        versions: history.map((h) => ({
          artifactId: record.artifactId,
          version: h.version,
          savedAt: h.savedAt,
          size: h.size,
        })),
      }
    },
    artifactDiff: (request) => {
      const record = recordFor(request.artifactId)
      if (record === undefined) return { state: 'unavailable', reason: 'artifact-unknown' }
      const history = record.history
      if (history !== undefined && history.length > 0) {
        const fromSnap = history.find((h) => h.version === request.fromVersion)
        const toSnap = history.find((h) => h.version === request.toVersion)
        if (fromSnap === undefined || toSnap === undefined) {
          return { state: 'unavailable', reason: 'artifact-version-unknown' }
        }
        if (fromSnap.version === toSnap.version) {
          return {
            state: 'read',
            artifactId: record.artifactId,
            fromVersion: request.fromVersion,
            toVersion: request.toVersion,
            hunks: [],
            note: history.length === 1 ? '只保留一个已确认可读的版本，没有更早版本可比较。' : null,
          }
        }
        if (fromSnap.snapshotText === undefined || toSnap.snapshotText === undefined) {
          return {
            state: 'read',
            artifactId: record.artifactId,
            fromVersion: request.fromVersion,
            toVersion: request.toVersion,
            hunks: [],
            note: '二进制或超长版本仅记录元数据，不支持逐行文本对比。',
          }
        }
        return {
          state: 'read',
          artifactId: record.artifactId,
          fromVersion: request.fromVersion,
          toVersion: request.toVersion,
          hunks: buildLineDiffHunks(fromSnap.snapshotText, toSnap.snapshotText),
          note: null,
        }
      }
      if (request.fromVersion !== record.version || request.toVersion !== record.version) {
        return { state: 'unavailable', reason: 'artifact-version-unknown' }
      }
      return {
        state: 'read',
        artifactId: record.artifactId,
        fromVersion: request.fromVersion,
        toVersion: request.toVersion,
        hunks: [],
        note: '只保留一个已确认可读的版本，没有更早版本可比较。',
      }
    },
  }
}

export function isArtifactVersionList(value: unknown): value is ArtifactVersionList {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'unavailable') {
    return hasExactKeys(record, ['reason', 'state'])
      && (record.reason === 'artifact-unknown' || record.reason === 'artifact-versions-unavailable')
  }
  if (record.state !== 'read' || !hasExactKeys(record, ['state', 'versions']) || !Array.isArray(record.versions)) return false
  return record.versions.every((entry) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return false
    const row = entry as Record<string, unknown>
    return hasExactKeys(row, ['artifactId', 'savedAt', 'size', 'version'])
      && typeof row.artifactId === 'string' && row.artifactId !== ''
      && typeof row.version === 'string' && row.version !== ''
      && typeof row.savedAt === 'string' && row.savedAt !== ''
      && (row.size === null || (Number.isSafeInteger(row.size) && (row.size as number) >= 0))
  })
}

export function isArtifactDiff(value: unknown): value is ArtifactDiff {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'unavailable') {
    return hasExactKeys(record, ['reason', 'state'])
      && (record.reason === 'artifact-unknown'
        || record.reason === 'artifact-version-unknown'
        || record.reason === 'artifact-versions-unavailable')
  }
  if (record.state !== 'read'
    || !hasExactKeys(record, ['artifactId', 'fromVersion', 'hunks', 'note', 'state', 'toVersion'])
    || !Array.isArray(record.hunks)) return false
  if (typeof record.artifactId !== 'string' || record.artifactId === '') return false
  if (typeof record.fromVersion !== 'string' || record.fromVersion === '') return false
  if (typeof record.toVersion !== 'string' || record.toVersion === '') return false
  if (record.note !== null && typeof record.note !== 'string') return false
  return record.hunks.every((entry) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return false
    const hunk = entry as Record<string, unknown>
    return hasExactKeys(hunk, ['kind', 'text'])
      && (hunk.kind === 'added' || hunk.kind === 'removed' || hunk.kind === 'unchanged')
      && typeof hunk.text === 'string'
  })
}

function hasExactKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(record).sort()
  const expected = [...keys].sort()
  return actual.length === expected.length && actual.every((key, index) => key === expected[index])
}
