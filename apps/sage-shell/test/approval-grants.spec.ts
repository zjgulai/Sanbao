import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'

import { approvalConnectorId, createApprovalGrantStore } from '../src/main/authority/approval-grants.js'

/**
 * TODO-B03: the device-local approval-grant ledger.
 *
 * The acceptance lines: a grant covers a future wait only when the wait's own facts prove it
 * (matter ref / trusted workspace root / `mcp__` connector id); expiry, revocation and
 * single-use consumption all retire coverage; an unreadable ledger covers and lists nothing
 * rather than asserting "no grants".
 */

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function harness() {
  const dir = await mkdtemp(join(tmpdir(), 'sage-approval-grants-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'approvals', 'grants.v1')
  let tick = 0
  const store = createApprovalGrantStore({
    file,
    now: () => `2026-11-14T00:00:${String(tick++).padStart(2, '0')}.000Z`,
    nextId: () => `id-${tick}`,
    randomKey: () => randomBytes(32),
  })
  return { store, file, dir }
}

const WAIT = { matterRef: 'matter:1', workspaceRoot: '/ws/root', toolName: 'mcp__shell__run' }

describe('the approval-grant ledger (B03)', () => {
  it('covers waits by matter, workspace and connector; unrelated waits stay uncovered', async () => {
    const h = await harness()
    expect(h.store.register({ scope: 'matter', ref: 'matter:1', allowedOnce: false, expiresAt: null, sourceRequestId: 'appr-1' })).not.toBeNull()
    expect(h.store.register({ scope: 'workspace', ref: '/ws/root', allowedOnce: false, expiresAt: null, sourceRequestId: 'appr-1' })).not.toBeNull()
    expect(h.store.register({ scope: 'connector', ref: 'shell', allowedOnce: false, expiresAt: null, sourceRequestId: 'appr-1' })).not.toBeNull()

    expect(h.store.covers(WAIT)?.scope).toBe('matter')
    expect(h.store.covers({ ...WAIT, matterRef: 'matter:2' })?.scope).toBe('workspace')
    expect(h.store.covers({ ...WAIT, matterRef: 'matter:2', workspaceRoot: '/other' })).not.toBeNull()
    expect(h.store.covers({ ...WAIT, matterRef: 'matter:2', workspaceRoot: '/other', toolName: 'mcp__shell__exec' })?.scope).toBe('connector')
    expect(h.store.covers({ ...WAIT, matterRef: 'matter:2', workspaceRoot: '/other', toolName: 'read_file' })).toBeNull()
    expect(h.store.covers({ ...WAIT, matterRef: 'matter:2', workspaceRoot: undefined, toolName: 'read_file' })).toBeNull()
  })

  it('retires coverage on expiry, revocation and single-use consumption', async () => {
    const h = await harness()
    const expired = h.store.register({ scope: 'matter', ref: 'matter:1', allowedOnce: false, expiresAt: '2026-11-13T00:00:00.000Z', sourceRequestId: 'appr-1' })
    expect(expired).not.toBeNull()
    expect(h.store.covers(WAIT)).toBeNull()

    const once = h.store.register({ scope: 'matter', ref: 'matter:1', allowedOnce: true, expiresAt: null, sourceRequestId: 'appr-1' })
    expect(once).not.toBeNull()
    expect(h.store.covers(WAIT)).not.toBeNull()
    expect(h.store.covers(WAIT)).toBeNull()

    const standing = h.store.register({ scope: 'connector', ref: 'shell', allowedOnce: false, expiresAt: null, sourceRequestId: 'appr-2' })
    expect(standing).not.toBeNull()
    expect(h.store.revoke(standing!.grantId)).toBe(true)
    expect(h.store.covers({ ...WAIT, matterRef: 'matter:9', workspaceRoot: '/x', toolName: 'mcp__shell__run' })).toBeNull()
    expect(h.store.revoke('grant-missing')).toBe(false)
  })

  it('persists across store instances and dedupes identical registrations', async () => {
    const h = await harness()
    const first = h.store.register({ scope: 'matter', ref: 'matter:1', allowedOnce: false, expiresAt: null, sourceRequestId: 'appr-1' })
    const second = h.store.register({ scope: 'matter', ref: 'matter:1', allowedOnce: false, expiresAt: null, sourceRequestId: 'appr-2' })
    expect(second?.grantId).toBe(first?.grantId)

    const reopened = createApprovalGrantStore({
      file: h.file, now: () => '2026-11-14T01:00:00.000Z', nextId: () => 'id-x', randomKey: () => randomBytes(32),
    })
    expect(reopened.covers(WAIT)?.grantId).toBe(first?.grantId)
    expect(reopened.list()?.length).toBe(1)
  })

  it('answers null — never an empty success — when the ledger is unreadable', async () => {
    const h = await harness()
    h.store.register({ scope: 'matter', ref: 'matter:1', allowedOnce: false, expiresAt: null, sourceRequestId: 'appr-1' })
    await mkdir(join(h.dir, 'approvals'), { recursive: true })
    await writeFile(h.file, 'not-a-sealed-document', { mode: 0o600 })
    expect(h.store.covers(WAIT)).toBeNull()
    expect(h.store.list()).toBeNull()
    expect(h.store.register({ scope: 'matter', ref: 'matter:1', allowedOnce: false, expiresAt: null, sourceRequestId: 'appr-1' })).toBeNull()
    expect(h.store.revoke('grant-anything')).toBe(false)
  })

  it('parses the connector id only from the mcp__<id>__* shape', () => {
    expect(approvalConnectorId('mcp__shell__run')).toBe('shell')
    expect(approvalConnectorId('mcp__github__create_issue')).toBe('github')
    expect(approvalConnectorId('read_file')).toBeNull()
    expect(approvalConnectorId('mcp__onlytwo')).toBeNull()
    expect(approvalConnectorId('mcp____run')).toBeNull()
  })
})
