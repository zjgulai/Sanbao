import { afterEach, describe, expect, it, vi } from 'vitest'
import { classifyDesktopState, readDesktopState } from '../src/product/app/desktop/client/client.js'
import { parseDesktopSession } from '../src/product/app/desktop/session/session.js'
import { submitDesktopSession } from '../src/product/app/desktop/session/session-transport.js'
import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createMatterList, type MatterListDraftFact } from '../src/main/matter/matter-list.js'
import { createDraftStore } from '../src/main/matter/draft-store.js'
import type { DraftStatus, MatterAdminStatus } from '../src/appservice/contracts.js'
import { desktopSessionPayload } from './support/desktop-session-fixture.js'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

function session() {
  const parsed = parseDesktopSession(desktopSessionPayload())
  expect(parsed).not.toBeNull()
  return parsed!
}

describe('desktop session projection binding', () => {
  it('keeps only the current service-bound transcript and request candidate', () => {
    const parsed = session()
    expect(parsed.title).toBe('核对清单')
    expect(parsed.context).toEqual({ matterRef: 'matter:one', revisionRef: 'revision:one', workspaceRef: 'workspace:one', workspaceRoot: '/controlled/workspace', contextGeneration: 3, frameGeneration: 5, sessionId: 'session:one' })
    expect(parsed.messages).toEqual([
      { role: 'user', text: '实际问题', at: '2026-10-05T00:00:00Z' },
      { role: 'assistant', text: '实际回复', at: '2026-10-05T00:00:01Z' },
    ])
    expect(parsed.messageEditableRefs).toEqual(['request:old', null])
    expect(parsed.execution).toBe('idle')
    expect(parsed.canSubmit).toBe(true)
    expect(JSON.stringify(parsed)).not.toContain('private-actor')
    expect(classifyDesktopState(desktopSessionPayload())).toMatchObject({ kind: 'read', session: parsed })
  })

  it('reads a production session candidate only from a complete active matter-list row', () => {
    const base = desktopSessionPayload()
    const matterList = {
      state: 'read' as const, code: null,
      items: [{ itemId: 'item:one', matterRef: 'matter:one', title: '当前事项', partition: 'action' as const, triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active' as const, updatedAt: '2026-10-13T00:00:00Z' }],
      counts: { action: 1, inProgress: 0, acceptance: 0 },
    }
    const production = { ...base, matter: null, matterList }
    const classified = classifyDesktopState(production)
    const parsed = classified.kind === 'read' ? classified.session : null
    expect(parsed).toMatchObject({
      title: '当前事项',
      context: { matterRef: 'matter:one', revisionRef: 'revision:one', workspaceRoot: '/controlled/workspace' },
      messages: [{ role: 'user', text: '实际问题' }, { role: 'assistant', text: '实际回复' }],
      canSubmit: true,
    })
    expect(classified).toMatchObject({ kind: 'read', session: parsed })

    const noCandidate = [
      { ...base, matter: null },
      { ...base, matter: null, matterList: { ...matterList, state: 'unavailable' as const, code: 'matter-list-unavailable', items: [] } },
      { ...base, matter: null, matterList: { ...matterList, items: [{ ...matterList.items[0], title: 42 }] } },
      { ...base, matter: null, matterList: { ...matterList, items: [{ ...matterList.items[0], lifecycle: 'archived' as const }] } },
      { ...base, matter: null, matterList: { ...matterList, items: [{ ...matterList.items[0], matterRef: 'matter:other' }] } },
    ]
    for (const value of noCandidate) {
      expect(classifyDesktopState(value)).not.toHaveProperty('session')
    }
  })

  it('blocks a production candidate when the session stream is broken', () => {
    const base = desktopSessionPayload()
    const matterList = {
      state: 'read' as const, code: null,
      items: [{ itemId: 'item:one', matterRef: 'matter:one', title: '当前事项', partition: 'action' as const, triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active' as const, updatedAt: '2026-10-13T00:00:00Z' }],
      counts: { action: 1, inProgress: 0, acceptance: 0 },
    }
    const parsed = parseDesktopSession({
      ...base, matter: null, matterList,
      sessionChannel: { ...base.sessionChannel, streamBroken: true },
    }, matterList)
    expect(parsed).toMatchObject({ title: '当前事项', streamBroken: true, canSubmit: false })
  })

  it('keeps a no-session production candidate for the first send only with a matching matter row', () => {
    const base = desktopSessionPayload()
    const matterList = {
      state: 'read' as const, code: null,
      items: [{ itemId: 'item:one', matterRef: 'matter:one', title: '当前事项', partition: 'action' as const, triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active' as const, updatedAt: '2026-10-13T00:00:00Z' }],
      counts: { action: 1, inProgress: 0, acceptance: 0 },
    }
    const noSession = {
      ...base, matter: null, matterList,
      sessionChannel: { ...base.sessionChannel, state: 'no-session' as const, sessionId: null, transcript: [], lastTurnEnd: null },
    }
    expect(parseDesktopSession(noSession, matterList)).toMatchObject({
      title: '当前事项', context: { sessionId: null }, messages: [], canSubmit: true,
    })
    expect(parseDesktopSession({ ...noSession, matterList: undefined }, null)).toBeNull()
  })

  it('keeps the active matter session when 50 newer records fill its partition', () => {
    const base = desktopSessionPayload()
    const facts: MatterListDraftFact[] = [
      ...Array.from({ length: 50 }, (_, index) => ({
        draftId: `draft:${index}`, matterRef: `matter:${index}`, title: `事项 ${index}`,
        attempt: null, updatedAt: `2026-10-13T00:00:${String(index).padStart(2, '0')}Z`,
      })),
      { draftId: 'draft:active', matterRef: 'matter:one', title: '第 51 条当前事项', attempt: null, updatedAt: '2026-10-12T00:00:00Z' },
    ]
    const matterList = createMatterList({
      listDraftFacts: () => ({ state: 'ready', facts }),
      activeMatterRef: () => 'matter:one',
      pendingCount: () => 0,
      acceptanceCandidateCount: () => 0,
    }).derive()
    expect(matterList.items).toHaveLength(50)
    expect(matterList.items.filter(item => item.matterRef === 'matter:one')).toHaveLength(1)
    const draft: DraftStatus = {
      state: 'unlocked', drafts: [
        ...facts.slice(0, 50).map((entry) => ({
          draftId: entry.draftId, matterRef: entry.matterRef, status: 'converted' as const,
          fields: { goal: entry.title, deliverable: '交付', responsibility: 'role:owner', projectRef: '' },
          clarification: '', history: [], attempt: null, complete: true,
          createdAt: entry.updatedAt, updatedAt: entry.updatedAt,
        })),
        {
          draftId: 'draft:active', matterRef: 'matter:one', status: 'converted',
          fields: { goal: '第 51 条当前事项', deliverable: '交付', responsibility: 'role:owner', projectRef: '' },
          clarification: '', history: [], attempt: null, complete: true,
          createdAt: '2026-10-12T00:00:00Z', updatedAt: '2026-10-12T00:00:00Z',
        },
      ],
    }
    const matterAdmin: MatterAdminStatus = { state: 'read', entries: [], trail: [], rename: null, batch: null }
    const classified = classifyDesktopState({ ...base, matter: null, matterList, draft, matterAdmin })
    expect(classified).toMatchObject({
      kind: 'read',
      matterList: { items: matterList.items },
      session: { title: '第 51 条当前事项', context: { matterRef: 'matter:one' }, canSubmit: true },
    })
    for (const override of [
      { matterList: { ...matterList, items: [{ ...matterList.items[0], title: 42 }] } },
      { matterList: { ...matterList, items: matterList.items.filter(item => item.matterRef !== 'matter:one') } },
      { matterList: { ...matterList, items: matterList.items.filter(item => item.matterRef !== 'matter:one'), counts: { action: 0, inProgress: 50, acceptance: 0 } } },
      { matterList: { ...matterList, items: matterList.items.map(item => item.matterRef === 'matter:one' ? { ...item, lifecycle: 'archived' } : item) } },
      { matterList: { ...matterList, items: matterList.items.map(item => item.matterRef === 'matter:one' ? { ...item, title: '' } : item) } },
      { matterList: { ...matterList, items: matterList.items.map(item => item.matterRef === 'matter:one' ? { ...item, matterRef: 'matter:other' } : item) } },
    ]) {
      expect(classifyDesktopState({ ...base, matter: null, matterList, draft, matterAdmin, ...override })).not.toHaveProperty('session')
    }
    expect(classifyDesktopState({
      ...base, matter: null, matterList, draft, matterAdmin,
      sessionChannel: { ...base.sessionChannel, state: 'no-session', sessionId: null, transcript: [], lastTurnEnd: null },
    })).toMatchObject({ kind: 'read', session: { title: '第 51 条当前事项', context: { sessionId: null }, messages: [], canSubmit: true } })
  })

  it('rejects fixtures, wrong context and missing or ambiguous workspace bindings', () => {
    const base = desktopSessionPayload()
    const production = { ...base, matter: null }
    for (const value of [
      { ...base, matter: { ...base.matter, projectionSource: 'fixture' } },
      { ...production, matter: undefined },
      { ...production, workspaces: { ...base.workspaces, entries: [] } },
      { ...production, workspaces: { ...base.workspaces, entries: [...base.workspaces.entries, ...base.workspaces.entries] } },
      { ...production, matterLinks: { ...base.matterLinks, links: [] } },
      { ...production, matterLinks: { ...base.matterLinks, links: [{ ...base.matterLinks.links[0], workspacePath: '/wrong/path' }] } },
      { ...production, activeContext: { state: 'inactive', contextGeneration: 3 } },
      { ...production, sessionChannel: { ...base.sessionChannel, state: 'unavailable' } },
      { ...production, service: { ...base.service, auth: { status: 'signed-out', displayName: null } } },
      { ...base, activeContext: { ...base.activeContext, matterId: 'other' } },
      { ...base, activeContext: { ...base.activeContext, revisionId: 'other' } },
      { ...base, activeContext: { ...base.activeContext, contextGeneration: -1 } },
      { ...base, activeContext: { state: 'inactive', contextGeneration: 3 } },
      { ...base, workspaces: { ...base.workspaces, entries: [] } },
      { ...base, workspaces: { ...base.workspaces, entries: [...base.workspaces.entries, ...base.workspaces.entries] } },
      { ...base, matterLinks: { ...base.matterLinks, links: [] } },
      { ...base, sessionChannel: { ...base.sessionChannel, state: 'unavailable' } },
      { ...base, sessionChannel: { ...base.sessionChannel, execution: 'running' } },
      { ...base, sessionChannel: { ...base.sessionChannel, transcript: [{ role: 'system', text: 'bad' }] } },
      { ...base, service: { ...base.service, auth: { status: 'signed-out', displayName: null } } },
    ]) expect(parseDesktopSession(value)).toBeNull()
  })

  it('does not turn a readable session into permission to submit when actionability is blocked', () => {
    const base = desktopSessionPayload()
    const parsed = parseDesktopSession({ ...base, matter: { ...base.matter, actionability: 'blocked', denialReason: 'authorization-required' } })
    expect(parsed?.canSubmit).toBe(false)
    expect(parsed?.messages).toHaveLength(2)
  })

  it('supports no-session without inventing a session reference or messages', () => {
    const base = desktopSessionPayload()
    const input = { ...base, sessionChannel: { ...base.sessionChannel, state: 'no-session', sessionId: null, transcript: [], lastTurnEnd: null } }
    expect(parseDesktopSession(input)).toMatchObject({ context: { sessionId: null }, messages: [] })
    expect(parseDesktopSession({ ...input, sessionChannel: { ...input.sessionChannel, transcript: base.sessionChannel.transcript } })).toBeNull()
  })
})

describe('existing session routes from the desktop', () => {
  it('posts the exact send candidate and treats accepted as inbox acknowledgement only', async () => {
    const seen: unknown[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      seen.push([url, init.method, JSON.parse(String(init.body))])
      return Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' })
    })
    expect(await submitDesktopSession(session(), { kind: 'send', text: '问题' })).toEqual({ kind: 'accepted', sessionId: 'session:one', requestId: 'request:one' })
    expect(seen).toEqual([['/.sage/session/send', 'POST', { matterRef: 'matter:one', workspaceRoot: '/controlled/workspace', text: '问题', mode: 'queue' }]])
  })

  it('retains the distinction between deferred and accepted', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ state: 'deferred', itemId: 'pending:one' }))
    expect(await submitDesktopSession(session(), { kind: 'send', text: '问题' })).toEqual({ kind: 'deferred', itemId: 'pending:one' })
  })

  it('uses real route and composition refusal without calling the raw session provider', async () => {
    const raw = vi.fn()
    const providers = createUnavailableFirstService(null, { sessionSend: raw, sessionStop: raw, sessionResume: raw })
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => handleSageServiceRequest(new Request(`dsh-app://app${url}`, init), { callerBinding: { correlation: 'read:one' }, providers }))
    expect(await submitDesktopSession(session(), { kind: 'send', text: '问题' })).toEqual({ kind: 'refused', code: 'protected-effect-unavailable' })
    expect(raw).not.toHaveBeenCalled()
  })

  it('does not send missing-context, blank, blocked or oversized requests', async () => {
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    expect(await submitDesktopSession(null, { kind: 'send', text: '问题' })).toEqual({ kind: 'refused', code: 'session-context-unavailable' })
    expect(await submitDesktopSession(session(), { kind: 'send', text: '  ' })).toEqual({ kind: 'refused', code: 'invalid-session-request' })
    expect(await submitDesktopSession({ ...session(), canSubmit: false }, { kind: 'send', text: '问题' })).toEqual({ kind: 'refused', code: 'session-context-unavailable' })
    expect(await submitDesktopSession(session(), { kind: 'send', text: '中'.repeat(70_000) })).toEqual({ kind: 'refused', code: 'invalid-session-request' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('allows multi-kilobyte (> 4 KB, up to 256 KB / 65,536 chars) prompts through submitDesktopSession', async () => {
    const fetchMock = vi.fn(async () => Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:long', mode: 'queue' }))
    vi.stubGlobal('fetch', fetchMock)
    const longPrompt = '跨境电商深度分析：'.repeat(1500) // ~13,500 chars / ~40 KB UTF-8
    expect(await submitDesktopSession(session(), { kind: 'send', text: longPrompt })).toEqual({
      kind: 'accepted',
      sessionId: 'session:one',
      requestId: 'request:long',
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('never treats wrong-session receipts or transport loss as a safe retry, but trusts the service refusal verdict', async () => {
    // A refused receipt is the service asserting "not accepted": determinate, safe to retry. Only
    // the outcome-unknown refusal and unclassifiable responses must block re-sending.
    for (const response of [
      { state: 'refused', code: 'protected-effect-outcome-unknown' },
      { state: 'accepted', sessionId: 'other', requestId: 'request:one', mode: 'queue' },
      { state: 'accepted' },
    ]) {
      vi.stubGlobal('fetch', async () => Response.json(response))
      expect(await submitDesktopSession(session(), { kind: 'send', text: '问题' })).toEqual({ kind: 'unknown' })
    }
    for (const code of ['protected-effect-unavailable', 'bridge-host-not-ready', 'unexpected-private-detail']) {
      vi.stubGlobal('fetch', async () => Response.json({ state: 'refused', code }))
      expect(await submitDesktopSession(session(), { kind: 'send', text: '问题' })).toEqual({ kind: 'refused', code })
    }
    vi.stubGlobal('fetch', async () => Response.json({ state: 'refused' }))
    expect(await submitDesktopSession(session(), { kind: 'send', text: '问题' })).toEqual({ kind: 'unknown' })
    vi.stubGlobal('fetch', async () => { throw new Error('private-timeout') })
    expect(await submitDesktopSession(session(), { kind: 'send', text: '问题' })).toEqual({ kind: 'unknown' })
  })

  it('treats a resume outcome-unknown refusal as uncertain, never as a safe retry', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ state: 'refused', code: 'protected-effect-outcome-unknown' }))
    expect(await submitDesktopSession({ ...session(), paused: true }, { kind: 'resume' })).toEqual({ kind: 'unknown' })
  })

  it('accepts a determinate stop/resume receipt whose queue reconciliation is unavailable', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ state: 'stopped', paused: true, drained: [], consumed: [], dispatched: [], code: 'queue-read-unavailable' }))
    expect(await submitDesktopSession({ ...session(), execution: 'executing' as const }, { kind: 'stop' })).toEqual({ kind: 'settled', action: 'stop', interrupted: false })
    vi.stubGlobal('fetch', async () => Response.json({ state: 'resumed', paused: false, drained: [], consumed: [], dispatched: [], code: 'queue-read-unavailable' }))
    expect(await submitDesktopSession({ ...session(), paused: true }, { kind: 'resume' })).toEqual({ kind: 'settled', action: 'resume', interrupted: false })
    vi.stubGlobal('fetch', async () => Response.json({ state: 'stopped', paused: true, drained: [], consumed: [], dispatched: [], code: 42 }))
    expect(await submitDesktopSession({ ...session(), execution: 'executing' as const }, { kind: 'stop' })).toEqual({ kind: 'unknown' })
  })

  it('keeps stop/resume receipts separate from execution state and uses the exact routes', async () => {
    const seen: unknown[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      seen.push([url, JSON.parse(String(init.body))])
      return Response.json({ state: url.endsWith('stop') ? 'stopped' : 'resumed', paused: url.endsWith('stop'), drained: [], consumed: [], dispatched: [], code: null })
    })
    const running = { ...session(), execution: 'executing' as const }
    expect(await submitDesktopSession(running, { kind: 'stop' })).toEqual({ kind: 'settled', action: 'stop', interrupted: false })
    expect(await submitDesktopSession({ ...session(), paused: true }, { kind: 'resume' })).toEqual({ kind: 'settled', action: 'resume', interrupted: false })
    expect(seen).toEqual([['/.sage/session/stop', { matterRef: 'matter:one' }], ['/.sage/session/resume', { matterRef: 'matter:one', workspaceRoot: '/controlled/workspace' }]])
  })
})

describe('P0-1 production wiring: matter list 51-item boundary through the real state envelope', () => {
  // These tests exercise the full JSON serialization path:
  //   createMatterList (real) → createUnavailableFirstService.readState() → JSON → classifyDesktopState
  // The 51-item tests above call classifyDesktopState with a hand-built payload, never
  // exercising the envelope serialization or the real list derivation. A bug in how the
  // envelope includes matterList, or in parseMatterList, would pass those tests but fail here.

  function makeList(activeMatterRef: string | null, facts: Array<{ draftId: string; matterRef: string; title: string; updatedAt: string }>) {
    return createMatterList({
      listDraftFacts: () => ({
        state: 'ready',
        facts: facts.map((f): MatterListDraftFact => ({
          draftId: f.draftId,
          matterRef: f.matterRef,
          title: f.title,
          attempt: null,
          updatedAt: f.updatedAt,
        })),
      }),
      activeMatterRef: activeMatterRef === null ? undefined : () => activeMatterRef,
      pendingCount: () => 0,
      acceptanceCandidateCount: () => 0,
    })
  }

  it('passes the active 51st item through the real state envelope JSON round trip', async () => {
    // 51 in-progress items newest-first; item 0 is the oldest and would be capped without the fix
    const facts = Array.from({ length: 51 }, (_, i) => ({
      draftId: `draft-${i}`,
      matterRef: `matter:${i}`,
      title: `事项 ${i}`,
      updatedAt: `2026-10-13T00:00:${String(i).padStart(2, '0')}Z`,
    }))
    const matterList = makeList('matter:0', facts)
    const providers = createUnavailableFirstService(
      { status: 'ready', message: 'ready', retryable: true },
      { matterList: () => matterList.derive() },
    )

    // Go through the real serialization: readState produces the JSON envelope, then
    // classifyDesktopState parses it, which calls parseMatterList internally.
    const payload = await providers.readState().then((r) => r.json())
    const state = classifyDesktopState(payload)

    expect(state).toMatchObject({
      matterList: expect.objectContaining({
        items: expect.arrayContaining([
          expect.objectContaining({ matterRef: 'matter:0', title: '事项 0' }),
        ]),
      }),
    })
    const result = state as { matterList: { items: Array<{ matterRef: string }> } }
    expect(result.matterList.items).toHaveLength(50)
    // The active item (oldest, position 51) must survive
    expect(result.matterList.items.some((item) => item.matterRef === 'matter:0')).toBe(true)
    // Item 1 is the second oldest — it's the one displaced to make room for item 0
    expect(result.matterList.items.some((item) => item.matterRef === 'matter:1')).toBe(false)
  })

  it('never emits a bare matterRef as a roster title through the serialization path', async () => {
    // A fact with an empty goal must not have its matterRef substituted as its title.
    // The parser (session.ts:480) gates on title.trim() !== '', so an empty title must
    // stay empty — not become 'matter:empty' which the parser would treat as a real title.
    const facts = [
      { draftId: 'draft-empty', matterRef: 'matter:empty', title: '', updatedAt: '2026-10-13T00:00:01Z' },
      { draftId: 'draft-named', matterRef: 'matter:named', title: '有标题', updatedAt: '2026-10-13T00:00:02Z' },
    ]
    const matterList = makeList(null, facts)
    const providers = createUnavailableFirstService(
      { status: 'ready', message: 'ready', retryable: true },
      { matterList: () => matterList.derive() },
    )

    const payload = await providers.readState().then((r) => r.json())
    const state = classifyDesktopState(payload) as { matterList?: { items: Array<{ matterRef: string; title: string }> } }

    expect(state.matterList).toBeDefined()
    const emptyRow = state.matterList!.items.find((item) => item.matterRef === 'matter:empty')
    // If the row is present, its title must be '' not 'matter:empty'
    if (emptyRow !== undefined) {
      expect(emptyRow.title).toBe('')
    }
    // The named item must still come through correctly
    const namedRow = state.matterList!.items.find((item) => item.matterRef === 'matter:named')
    expect(namedRow).toMatchObject({ matterRef: 'matter:named', title: '有标题' })
  })
})
