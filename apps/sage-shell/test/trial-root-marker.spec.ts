/** TRT-2: the marker's atomic write must not be hijackable through a predictable temp name.
 *
 * `writeFileSync` defaults to mode `w`, which follows a symlink. The old temp name was
 * `${path}.${process.pid}.tmp` — predictable, so a link planted there would redirect the write
 * to whatever it pointed at. The reader already rejected a symlink AT the marker path, but by
 * then the write had escaped. These specs pin the write half.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import {
  TRIAL_ROOT_MARKER_FILE,
  TRIAL_ROOT_MARKER_SCHEMA,
  readTrialRootMarker,
  trialRootMarkerPath,
  writeTrialRootMarker,
} from '../src/profile/trial-root-marker.js'

const created: string[] = []

function temporaryRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'trial-marker-'))
  created.push(root)
  return root
}

afterEach(() => {
  while (created.length > 0) rmSync(created.pop() as string, { recursive: true, force: true })
})

describe('the trial-root marker write', () => {
  it('writes the exact shape at 0600 and reads back as trial', () => {
    const root = temporaryRoot()
    writeTrialRootMarker(root, '2026-10-20T00:00:00.000Z')
    const path = trialRootMarkerPath(root)
    expect(statSync(path).mode & 0o777).toBe(0o600)
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({
      schemaVersion: TRIAL_ROOT_MARKER_SCHEMA,
      mode: 'trial',
      createdAt: '2026-10-20T00:00:00.000Z',
    })
    expect(readTrialRootMarker(root)).toEqual({ state: 'trial', createdAt: '2026-10-20T00:00:00.000Z' })
  })

  it('leaves no temporary file behind', () => {
    const root = temporaryRoot()
    writeTrialRootMarker(root, '2026-10-20T00:00:00.000Z')
    const leftovers = readdirSync(root).filter((name) => name.endsWith('.tmp'))
    expect(leftovers).toEqual([])
  })

  // TRT-2: two writes in the same process must not collide on one name. The old scheme used
  // the pid, so both writes would have targeted the same temp path.
  it('does not reuse a predictable temporary name', () => {
    const root = temporaryRoot()
    // Remove the marker between writes so both take the write path rather than the
    // "already claimed" early return.
    writeTrialRootMarker(root, '2026-10-20T00:00:00.000Z')
    rmSync(trialRootMarkerPath(root))
    writeTrialRootMarker(root, '2026-10-20T00:00:01.000Z')
    expect(readTrialRootMarker(root)).toEqual({ state: 'trial', createdAt: '2026-10-20T00:00:01.000Z' })
    expect(readdirSync(root).filter((name) => name.endsWith('.tmp'))).toEqual([])
  })

  // TRT-2: the reason the temp name is randomised. A link at the predictable name is no
  // longer reachable, so this asserts the consequence: nothing outside the root changes.
  it('never writes through a planted temporary-path symlink', () => {
    const root = temporaryRoot()
    const outside = temporaryRoot()
    const victim = join(outside, 'victim.json')
    writeFileSync(victim, '{"untouched":true}')
    const before = readFileSync(victim, 'utf8')
    // The old name is predictable enough to plant; the new one is not. Planting the old shape
    // must simply be ignored — the write picks a different name.
    symlinkSync(victim, `${trialRootMarkerPath(root)}.${process.pid}.tmp`)

    writeTrialRootMarker(root, '2026-10-20T00:00:00.000Z')

    expect(readFileSync(victim, 'utf8')).toBe(before)
    expect(readTrialRootMarker(root).state).toBe('trial')
  })

  it('refuses a marker path that is already a symlink', () => {
    const root = temporaryRoot()
    const outside = temporaryRoot()
    const victim = join(outside, 'victim.json')
    writeFileSync(victim, '{"untouched":true}')
    symlinkSync(victim, trialRootMarkerPath(root))
    expect(() => writeTrialRootMarker(root, '2026-10-20T00:00:00.000Z')).toThrow(/refusing to overwrite/)
    expect(readFileSync(victim, 'utf8')).toBe('{"untouched":true}')
  })

  it('is idempotent: an existing valid marker keeps its original createdAt', () => {
    const root = temporaryRoot()
    writeTrialRootMarker(root, '2026-10-20T00:00:00.000Z')
    writeTrialRootMarker(root, '2026-11-01T00:00:00.000Z')
    expect(readTrialRootMarker(root)).toEqual({ state: 'trial', createdAt: '2026-10-20T00:00:00.000Z' })
  })

  it('writes the marker file under the documented name', () => {
    const root = temporaryRoot()
    writeTrialRootMarker(root, '2026-10-20T00:00:00.000Z')
    expect(existsSync(join(root, TRIAL_ROOT_MARKER_FILE))).toBe(true)
  })
})
