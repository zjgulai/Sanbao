import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createMessageFlags, messageFlagKey } from '../src/main/session/message-flags.js'

/**
 * A2-5 (Figma 回复菜单「标为重要」) at the store and route seams.
 *
 * The flag is a durable per-matter annotation: keys are composed main-side from a typed target
 * (`u:{requestId}` / `a:{turn}`), writes are atomic with rollback, and an unwired family refuses
 * by name rather than pretending the annotation landed.
 */

const dirs: string[] = []
function tempFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sage-message-flags-'))
  dirs.push(dir)
  return join(dir, 'message-flags.json')
}
afterEach(() => { while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true }) })

function harness(filePath?: string) {
  return createMessageFlags({ ...(filePath === undefined ? {} : { filePath }), now: () => '2026-11-13T12:00:00.000Z' })
}

describe('the message-flags store (A2-5)', () => {
  it('flags and unflags per matter with composed keys and survives a reload', () => {
    const filePath = tempFile()
    const store = harness(filePath)
    expect(store.status('matter:1')).toEqual({ state: 'read', flags: [], code: null, at: '2026-11-13T12:00:00.000Z' })

    expect(store.set({ matterRef: 'matter:1', kind: 'user-message', ref: 'req-1', flagged: true }))
      .toEqual({ state: 'flagged', flags: ['u:req-1'] })
    expect(store.set({ matterRef: 'matter:1', kind: 'assistant-reply', ref: '3', flagged: true }))
      .toEqual({ state: 'flagged', flags: ['u:req-1', 'a:3'] })
    // Idempotent: flagging twice reports unchanged, never a phantom second entry.
    expect(store.set({ matterRef: 'matter:1', kind: 'user-message', ref: 'req-1', flagged: true }))
      .toEqual({ state: 'unchanged', flags: ['u:req-1', 'a:3'] })
    // Matters never bleed into each other.
    expect(store.status('matter:2').flags).toEqual([])

    const reloaded = harness(filePath)
    expect(reloaded.status('matter:1').flags).toEqual(['u:req-1', 'a:3'])

    expect(reloaded.set({ matterRef: 'matter:1', kind: 'assistant-reply', ref: '3', flagged: false }))
      .toEqual({ state: 'unflagged', flags: ['u:req-1'] })
    // The file on disk carries only the surviving key.
    const persisted = JSON.parse(readFileSync(filePath, 'utf8')) as { flags: Record<string, string[]> }
    expect(persisted.flags['matter:1']).toEqual(['u:req-1'])
  })

  it('refuses invalid targets by name and bounds the per-matter set', () => {
    const store = harness(tempFile())
    expect(store.set({ matterRef: 'm', kind: 'assistant-reply', ref: 'turn-3', flagged: true }))
      .toEqual({ state: 'refused', code: 'message-flag-target-invalid' })
    expect(store.set({ matterRef: 'm', kind: 'assistant-reply', ref: '', flagged: true }))
      .toEqual({ state: 'refused', code: 'message-flag-target-invalid' })
    expect(store.set({ matterRef: 'm', kind: 'user-message', ref: 'bad\nref', flagged: true }))
      .toEqual({ state: 'refused', code: 'message-flag-target-invalid' })
    expect(messageFlagKey('user-message', 'req-9')).toBe('u:req-9')
    expect(messageFlagKey('assistant-reply', '12')).toBe('a:12')
    expect(messageFlagKey('assistant-reply', '1.5')).toBeNull()

    for (let i = 0; i < 64; i += 1) {
      expect(store.set({ matterRef: 'm', kind: 'user-message', ref: `req-${i}`, flagged: true }).state).toBe('flagged')
    }
    expect(store.set({ matterRef: 'm', kind: 'user-message', ref: 'req-overflow', flagged: true }))
      .toEqual({ state: 'refused', code: 'message-flag-limit-reached' })
  })

  it('rolls back the in-memory set when persistence fails', () => {
    // A filePath whose parent chain crosses a regular file — mkdir must fail, the write rolls back.
    const blocker = tempFile()
    writeFileSync(blocker, 'not-a-directory')
    const store = harness(join(blocker, 'nested', 'flags.json'))
    expect(store.set({ matterRef: 'm', kind: 'user-message', ref: 'req-1', flagged: true }))
      .toEqual({ state: 'refused', code: 'persistence-unavailable' })
    expect(store.status('m').flags).toEqual([])
  })
})

describe('the message-flags route (A2-5)', () => {
  it('parses exactly, forwards the typed target, and keeps an unwired family honest', async () => {
    const seen: unknown[] = []
    const providers = createUnavailableFirstService(null, {
      sessionMessageFlagSet: (request) => {
        seen.push(request)
        return { state: 'flagged', flags: ['u:req-1'] }
      },
      protectedEffectPorts: {
        verifyCaller: async () => ({ state: 'allowed', value: { bindingRef: 'caller:1' } }),
        resolveActiveContext: async () => ({
          state: 'allowed',
          value: { scope: 'request', callerBindingRef: 'caller:1', sessionRef: 's:1', matterRef: 'matter:1', revisionRef: 'rev:1', generation: '1' },
        }),
        matchCandidate: async () => ({ state: 'allowed', value: { candidateRef: 'matter:1' } }),
        resolveIdentityPolicy: async () => ({ state: 'allowed', value: { decisionRef: 'dec:1', actorScopeRef: 'act:1' } }),
      },
    })
    const post = (body: unknown) => handleSageServiceRequest(
      new Request('dsh-app://app/.sage/session/message-flags', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      { callerBinding: { correlation: 'c-a2' }, providers } as never,
    )
    expect(await (await post({ action: 'flag', kind: 'user-message', ref: 'req-1' })).json()).toEqual({ state: 'flagged', flags: ['u:req-1'] })
    expect(seen).toEqual([{ action: 'flag', kind: 'user-message', ref: 'req-1' }])

    expect((await post({ action: 'flag', kind: 'user-message' })).status).toBe(400)
    expect((await post({ action: 'flag', kind: 'nope', ref: 'x' })).status).toBe(400)
    expect((await post({ action: 'flag', kind: 'user-message', ref: 'x', extra: 1 })).status).toBe(400)
    expect((await post({ action: 'delete', kind: 'user-message', ref: 'x' })).status).toBe(400)
    expect((await post({ kind: 'user-message', ref: 'x' })).status).toBe(400)

    const unwired = createUnavailableFirstService(null, {})
    const postUnwired = (body: unknown) => handleSageServiceRequest(
      new Request('dsh-app://app/.sage/session/message-flags', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      { callerBinding: { correlation: 'c-a2' }, providers: unwired } as never,
    )
    const refused = await (await postUnwired({ action: 'flag', kind: 'user-message', ref: 'req-1' })).json() as { state: string }
    expect(refused.state).toBe('refused')
  })
})
