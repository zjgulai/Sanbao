import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { readArtifactBuildStamp } from '../src/main/shell/build-stamp.js'

const roots: string[] = []

function resourcesWith(metadata: unknown): string {
  const root = mkdtempSync(join(tmpdir(), 'sage-build-stamp-'))
  roots.push(root)
  if (metadata !== undefined) writeFileSync(join(root, 'sage-build.json'), JSON.stringify(metadata))
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('readArtifactBuildStamp', () => {
  it('reads the four claimable fields from a packaged sage-build.json', () => {
    const stamp = readArtifactBuildStamp(resourcesWith({
      product: { distribution: 'internal', trialBuild: true },
      signing: { mode: 'local-self-signed', notarized: false },
    }))
    expect(stamp).toEqual({ distribution: 'internal', trialBuild: true, signingMode: 'local-self-signed', notarized: false })
  })

  it('returns null when the file or any claimable field is absent or malformed', () => {
    expect(readArtifactBuildStamp(resourcesWith(undefined))).toBeNull()
    expect(readArtifactBuildStamp(resourcesWith({ product: { distribution: 'internal' }, signing: { mode: 'x', notarized: false } }))).toBeNull()
    expect(readArtifactBuildStamp(resourcesWith({ product: { distribution: 'internal', trialBuild: 'yes' }, signing: { mode: 'x', notarized: false } }))).toBeNull()
    expect(readArtifactBuildStamp(resourcesWith('not-an-object'))).toBeNull()
    expect(readArtifactBuildStamp(resourcesWith({ product: null, signing: null }))).toBeNull()
  })
})
