/**
 * T9 / E2E-04: hot-reload coverage for the filesystem-watch Source. Rule mutations
 * (`upsertDomainWatchRule` / `toggleDomainWatchRule` / `removeDomainWatchRule`) rewrite
 * `watch-sources.json`; `source.reload()` re-reads the rules and re-arms watchers without
 * restarting the app.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  createDomainWatchSource,
  loadDomainWatchRules,
  removeDomainWatchRule,
  toggleDomainWatchRule,
  upsertDomainWatchRule,
  type DomainWatchRule,
} from '../src/main/domain/watch-source.js'
import type { DomainTrigger } from '../src/main/domain/types.js'

const tempDirs: string[] = []
const stops: Array<() => void> = []

function makeTempDir(prefix: string): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (stops.length > 0) stops.pop()?.()
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

function setup() {
  const root = makeTempDir('sage-watch-reload-')
  const dirA = join(root, 'drop-a')
  const dirB = join(root, 'drop-b')
  mkdirSync(dirA, { recursive: true })
  mkdirSync(dirB, { recursive: true })
  const rulesFile = join(root, 'domain', 'watch-sources.json')
  const stateFile = join(root, 'domain', 'watch-state.v1')
  const ingested: DomainTrigger[] = []
  const source = createDomainWatchSource({
    rulesFile,
    stateFile,
    ingest: (trigger) => { ingested.push(trigger) },
    now: () => '2026-12-23T08:00:00.000Z',
    randomKey: () => Buffer.alloc(32, 9),
  })
  stops.push(() => { source.stop() })
  return { root, dirA, dirB, rulesFile, stateFile, ingested, source }
}

function ruleFor(watchId: string, directory: string, instruction = '汇总新落盘文件'): DomainWatchRule {
  return {
    watchId,
    name: `监听 ${watchId}`,
    directory,
    instruction,
    workspaceRoot: null,
    expertRef: null,
    matterRef: null,
  }
}

describe('domain watch hot reload (watch-source reload)', () => {
  it('re-reads toggled, updated, added and removed rules without restarting the source', () => {
    const { dirA, dirB, rulesFile, source } = setup()
    const missing = join(makeTempDir('sage-watch-missing-'), 'gone')

    expect(upsertDomainWatchRule(rulesFile, ruleFor('w-a', dirA))).toBe(true)
    expect(statSync(rulesFile).mode & 0o777).toBe(0o600)

    source.start()
    expect([...source.status()].sort((left, right) => left.watchId.localeCompare(right.watchId))).toEqual([
      { watchId: 'w-a', directory: dirA, armed: true, reason: null },
    ])

    // Disable -> reload reports the named reason while keeping the rule on disk.
    expect(toggleDomainWatchRule(rulesFile, 'w-a', false)).toBe(true)
    source.reload()
    expect([...source.status()].sort((left, right) => left.watchId.localeCompare(right.watchId))).toEqual([
      { watchId: 'w-a', directory: dirA, armed: false, reason: 'watch-disabled' },
    ])

    // Re-enable + add a second rule -> reload arms both on the same Source instance.
    expect(toggleDomainWatchRule(rulesFile, 'w-a', true)).toBe(true)
    expect(upsertDomainWatchRule(rulesFile, ruleFor('w-b', dirB))).toBe(true)
    source.reload()
    expect([...source.status()].sort((left, right) => left.watchId.localeCompare(right.watchId))).toEqual([
      { watchId: 'w-a', directory: dirA, armed: true, reason: null },
      { watchId: 'w-b', directory: dirB, armed: true, reason: null },
    ])
    expect(loadDomainWatchRules(rulesFile).map((rule) => rule.watchId)).toEqual(['w-a', 'w-b'])

    // Updating a rule's directory to a missing path takes effect on reload, then recovers.
    expect(upsertDomainWatchRule(rulesFile, ruleFor('w-a', missing))).toBe(true)
    source.reload()
    expect([...source.status()].sort((left, right) => left.watchId.localeCompare(right.watchId))).toEqual([
      { watchId: 'w-a', directory: missing, armed: false, reason: 'watch-directory-missing' },
      { watchId: 'w-b', directory: dirB, armed: true, reason: null },
    ])
    expect(upsertDomainWatchRule(rulesFile, ruleFor('w-a', dirA))).toBe(true)
    source.reload()
    expect([...source.status()].sort((left, right) => left.watchId.localeCompare(right.watchId))).toEqual([
      { watchId: 'w-a', directory: dirA, armed: true, reason: null },
      { watchId: 'w-b', directory: dirB, armed: true, reason: null },
    ])

    // Removing a rule drops its watcher on the next reload.
    expect(removeDomainWatchRule(rulesFile, 'w-b')).toBe(true)
    source.reload()
    expect([...source.status()].sort((left, right) => left.watchId.localeCompare(right.watchId))).toEqual([
      { watchId: 'w-a', directory: dirA, armed: true, reason: null },
    ])

    // A corrupt rules document reloads to zero armed rules without throwing, then recovers.
    writeFileSync(rulesFile, '{broken-watch-rules')
    expect(loadDomainWatchRules(rulesFile)).toEqual([])
    expect(() => { source.reload() }).not.toThrow()
    expect([...source.status()].sort((left, right) => left.watchId.localeCompare(right.watchId))).toEqual([])

    rmSync(rulesFile)
    expect(upsertDomainWatchRule(rulesFile, ruleFor('w-a', dirA))).toBe(true)
    source.reload()
    expect([...source.status()].sort((left, right) => left.watchId.localeCompare(right.watchId))).toEqual([
      { watchId: 'w-a', directory: dirA, armed: true, reason: null },
    ])
  })

  it('re-arms after reload and diffs files dropped between stop and reload exactly once', () => {
    const { dirA, rulesFile, ingested, source } = setup()
    expect(upsertDomainWatchRule(rulesFile, ruleFor('w-a', dirA, '检查新账单'))).toBe(true)

    source.start()
    expect([...source.status()].sort((left, right) => left.watchId.localeCompare(right.watchId))).toEqual([
      { watchId: 'w-a', directory: dirA, armed: true, reason: null },
    ])
    expect(ingested).toEqual([])
    source.stop()

    writeFileSync(join(dirA, 'invoice-2026-12.csv'), 'amount,currency\n100,USD\n')
    source.reload()

    expect([...source.status()].sort((left, right) => left.watchId.localeCompare(right.watchId))).toEqual([
      { watchId: 'w-a', directory: dirA, armed: true, reason: null },
    ])
    expect(ingested).toHaveLength(1)
    expect(ingested[0]).toMatchObject({
      sourceId: 'fs-watch:w-a',
      threadKey: 'watch:w-a',
      instruction: `检查新账单\n\n触发文件：${join(dirA, 'invoice-2026-12.csv')}`,
      payload: { watchId: 'w-a', relPath: 'invoice-2026-12.csv' },
    })

    // A second reload without new files does not replay the already-seen drop.
    source.reload()
    expect(ingested).toHaveLength(1)
  })
})
