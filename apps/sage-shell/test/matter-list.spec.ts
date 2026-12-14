import { describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createMatterList, matterExpertIdsOf, type MatterListDeps, type MatterListDraftFact } from '../src/main/matter/matter-list.js'
import { createActiveMatterContext, type ActiveMatterContextInput } from '../src/main/matter/active-matter-context.js'
import { createMatterAdmin, matterTerminalOf } from '../src/main/matter/matter-admin.js'
import { createSessionContextBindingsStore } from '../src/main/session/context-bindings-store.js'
import { mutateReviewStore } from '../src/main/matter/review-store.js'

/**
 * Ticket 022 (FW-015, US-090~096): the action-need derivation.
 *
 * What these tests bind: every 待我处理 item names its triggering fact; the acceptance partition is
 * a count with no acceptance semantics; a fact change moves the item on the next read (no cached
 * partition); and an unreadable record gate is `unavailable` — never fixture rows.
 */

const fact = (over: Partial<MatterListDraftFact> = {}): MatterListDraftFact => ({
  draftId: 'draft-1',
  matterRef: 'receipt:1',
  title: '稳定订单增长',
  attempt: null,
  updatedAt: '2026-10-02T10:00:00.000Z',
  ...over,
})

function list(deps: Partial<MatterListDeps> = {}) {
  return createMatterList({
    listDraftFacts: () => ({ state: 'ready', facts: [fact()] }),
    pendingCount: () => 0,
    acceptanceCandidateCount: () => 0,
    ...deps,
  })
}

describe('the action-need derivation (US-090/092/093)', () => {
  it('partitions from the facts and names the trigger of every 待我处理 item', () => {
    const instance = list({
      listDraftFacts: () => ({
        state: 'ready',
        facts: [
          fact({ draftId: 'd-1', matterRef: 'receipt:1', title: '待继续两项', updatedAt: '2026-10-02T12:00:00.000Z' }),
          fact({ draftId: 'd-2', matterRef: null, title: '结果未知的创建', attempt: { correlation: 'c-unknown', state: 'unknown' }, updatedAt: '2026-10-02T11:00:00.000Z' }),
          fact({ draftId: 'd-3', matterRef: null, title: '确认失败的创建', attempt: { correlation: 'c-failed', state: 'failed' }, updatedAt: '2026-10-02T09:00:00.000Z' }),
          fact({ draftId: 'd-4', matterRef: 'receipt:4', title: '有候选交付', updatedAt: '2026-10-02T08:00:00.000Z' }),
          fact({ draftId: 'd-5', matterRef: 'receipt:5', title: '普通进行中', updatedAt: '2026-10-02T07:00:00.000Z' }),
          fact({ draftId: 'd-6', matterRef: 'receipt:6', title: '又待办又有候选', updatedAt: '2026-10-02T06:00:00.000Z' }),
        ],
      }),
      pendingCount: (matterRef) => (matterRef === 'receipt:1' ? 2 : matterRef === 'receipt:6' ? 1 : 0),
      acceptanceCandidateCount: (matterRef) => (matterRef === 'receipt:4' ? 2 : matterRef === 'receipt:6' ? 3 : 0),
    })
    const state = instance.derive()
    expect(state.state).toBe('read')
    expect(state.counts).toEqual({ all: 6, action: 4, inProgress: 1, acceptance: 1, completed: 0, cancelled: 0 })
    const byId = new Map(state.items.map((item) => [item.itemId, item]))
    // Each action item carries the fact that put it there — a pending action outranks acceptance.
    expect(byId.get('receipt:1')).toMatchObject({ partition: 'action', triggers: [{ kind: 'pending-inputs', ref: 'receipt:1', count: 2 }] })
    expect(byId.get('draft:d-2')).toMatchObject({ partition: 'action', triggers: [{ kind: 'attempt-unknown', ref: 'c-unknown' }] })
    expect(byId.get('draft:d-3')).toMatchObject({ partition: 'action', triggers: [{ kind: 'attempt-failed', ref: 'c-failed' }] })
    expect(byId.get('receipt:6')).toMatchObject({ partition: 'action', acceptanceCandidateCount: 3 })
    // Acceptance is a count over candidates — no triggers, no acceptance semantics.
    expect(byId.get('receipt:4')).toMatchObject({ partition: 'acceptance', triggers: [], acceptanceCandidateCount: 2 })
    expect(byId.get('receipt:5')).toMatchObject({ partition: 'in-progress', triggers: [], acceptanceCandidateCount: 0 })
    // Recent first inside a partition.
    expect(state.items.filter((item) => item.partition === 'action').map((item) => item.itemId))
      .toEqual(['receipt:1', 'draft:d-2', 'draft:d-3', 'receipt:6'])
  })

  it('re-derives on every read: a fact change moves the item, nothing is cached', () => {
    let attempt: MatterListDraftFact['attempt'] = { correlation: 'c-1', state: 'unknown' }
    const instance = list({
      listDraftFacts: () => ({ state: 'ready', facts: [fact({ matterRef: null, attempt })] }),
    })
    expect(instance.derive().counts).toEqual({ all: 1, action: 1, inProgress: 0, acceptance: 0, completed: 0, cancelled: 0 })
    attempt = null
    expect(instance.derive().counts).toEqual({ all: 1, action: 0, inProgress: 1, acceptance: 0, completed: 0, cancelled: 0 })
  })

  it('one item per matter: the newest record titles it, an open attempt anywhere still triggers', () => {
    const instance = list({
      listDraftFacts: () => ({
        state: 'ready',
        facts: [
          fact({ draftId: 'old', matterRef: 'receipt:1', title: '旧标题', updatedAt: '2026-10-02T08:00:00.000Z', attempt: { correlation: 'c-old', state: 'failed' } }),
          fact({ draftId: 'new', matterRef: 'receipt:1', title: '新标题', updatedAt: '2026-10-02T12:00:00.000Z' }),
        ],
      }),
    })
    const state = instance.derive()
    expect(state.items).toHaveLength(1)
    expect(state.items[0]).toMatchObject({ itemId: 'receipt:1', title: '新标题' })
    expect(state.items[0]!.triggers).toEqual([{ kind: 'attempt-failed', ref: 'c-old' }])
  })

  it('keeps the active formal matter inside a capped partition without exceeding 50 rows', () => {
    const facts = Array.from({ length: 51 }, (_, index) => fact({
      draftId: `draft-${index}`, matterRef: `matter:${index}`, title: `事项 ${index}`,
      updatedAt: `2026-10-13T00:00:${String(index).padStart(2, '0')}Z`,
    }))
    const derive = (activeMatterRef: string | null) => list({
      listDraftFacts: () => ({ state: 'ready', facts }),
      activeMatterRef: () => activeMatterRef,
    }).derive()
    expect(derive(null).items.some(item => item.matterRef === 'matter:0')).toBe(false)
    const active = derive('matter:0')
    expect(active.items).toHaveLength(50)
    expect(active.counts.inProgress).toBe(50)
    expect(active.items.filter(item => item.matterRef === 'matter:0')).toHaveLength(1)
    expect(active.items.some(item => item.matterRef === 'matter:1')).toBe(false)
    expect(derive('matter:absent').items.some(item => item.matterRef === 'matter:absent')).toBe(false)
  })

  it('preserves the selected matter through the real active-context wiring index.ts uses', () => {
    // The test above passes a mocked `activeMatterRef`. Production wires it to the real
    // context: `activeMatterRef: () => activeMatterContext.snapshot()?.matterId ?? null`
    // (index.ts:655). This test exercises that exact shape: selecting the 51st (oldest)
    // matter through the kernel is what makes the roster keep it.
    const context = createActiveMatterContext()
    const selection: ActiveMatterContextInput = {
      actorScopeRef: 'actor:owner',
      matterId: 'matter:0',
      revisionId: 'revision:0',
      workspaceRef: 'workspace:0',
      trustedWorkspaceRoot: '/trusted/0',
      sessionRef: null,
      frameGeneration: 1,
    }
    expect(context.activate({ expectedContextGeneration: 0, next: selection }).ok).toBe(true)

    const facts = Array.from({ length: 51 }, (_, index) => fact({
      draftId: `draft-${index}`, matterRef: `matter:${index}`, title: `事项 ${index}`,
      updatedAt: `2026-10-13T00:00:${String(index).padStart(2, '0')}Z`,
    }))
    const instance = list({
      listDraftFacts: () => ({ state: 'ready', facts }),
      activeMatterRef: () => context.snapshot()?.matterId ?? null,
    })
    // With the real context active on matter:0, the roster keeps the active oldest row.
    const state = instance.derive()
    expect(state.items).toHaveLength(50)
    expect(state.items.filter(item => item.matterRef === 'matter:0')).toHaveLength(1)
    // And it still holds after selection moves to another matter: the retained row follows
    // the active selection rather than being pinned to whichever matter came first.
    expect(context.select({ expectedContextGeneration: 1, next: { ...selection, matterId: 'matter:5', revisionId: 'revision:5', workspaceRef: 'workspace:5', trustedWorkspaceRoot: '/trusted/5' } }).ok).toBe(true)
    const moved = instance.derive()
    expect(moved.items.filter(item => item.matterRef === 'matter:5')).toHaveLength(1)
    expect(moved.items.some(item => item.matterRef === 'matter:0')).toBe(false)
  })

  it('never substitutes a bare matter ref for a record with no goal (no title fallback)', () => {
    const instance = list({
      listDraftFacts: () => ({
        state: 'ready',
        facts: [
          fact({ draftId: 'd-1', matterRef: 'matter:9', title: '', updatedAt: '2026-10-02T12:00:00.000Z' }),
          fact({ draftId: 'd-2', matterRef: null, title: '', attempt: { correlation: 'c-1', state: 'unknown' }, updatedAt: '2026-10-02T11:00:00.000Z' }),
        ],
      }),
    })
    // A record with no goal must not borrow a ref as its display title: the parser treats any
    // non-empty title as a trusted active title, so a bare `matter:9` / `draft:d-2` would leak a
    // ref into the workbench as if it were a real matter name. Empty stays empty (fail closed).
    expect(instance.derive().items.map((item) => item.title)).toEqual(['', ''])
  })

  it('keeps the list unavailable-first when the record gate cannot answer (US-096)', () => {
    const instance = list({ listDraftFacts: () => ({ state: 'unavailable', code: 'matter-list-locked' }) })
    expect(instance.derive()).toEqual({
      state: 'unavailable',
      code: 'matter-list-locked',
      items: [],
      counts: { all: 0, action: 0, inProgress: 0, acceptance: 0, completed: 0, cancelled: 0 },
    })
  })
})

describe('the inbox link projection (S047–S053, DB-7)', () => {
  it('carries inbox only for matters the dep links; unlinked matters stay honest', () => {
    const link = {
      source: { channelType: 'feishu' as const, channelId: 'INB-AAAAAAAA', senderName: 'Lillian Li' },
      assignee: 'Lillian Li',
      delegate: 'Wang Min',
      handoverNote: '已离职交接',
    }
    const instance = list({
      listDraftFacts: () => ({
        state: 'ready',
        facts: [
          fact({ draftId: 'd-1', matterRef: 'receipt:1', title: '渠道来的事项' }),
          fact({ draftId: 'd-2', matterRef: 'receipt:2', title: '本地发起的事项' }),
        ],
      }),
      inboxOf: (matterRef) => (matterRef === 'receipt:1' ? link : null),
    })
    const state = instance.derive()
    expect(state.state).toBe('read')
    const byRef = new Map(state.items.map((item) => [item.matterRef, item]))
    expect(byRef.get('receipt:1')?.inbox).toEqual(link)
    expect(byRef.get('receipt:2')?.inbox).toBeUndefined()
  })

  it('omits the inbox dep gracefully and projects no fabricated link', () => {
    const instance = list()
    const state = instance.derive()
    expect(state.state).toBe('read')
    for (const item of state.items) expect(item.inbox).toBeUndefined()
  })
})

describe('the sidebar pin/read fold (S2-6/S2-7/S2-8)', () => {
  it('projects pinned and derived unread only from the admin deps', () => {
    const instance = list({
      listDraftFacts: () => ({
        state: 'ready',
        facts: [
          fact({ draftId: 'd-1', matterRef: 'receipt:1', title: '置顶未读', updatedAt: '2026-10-02T12:00:00.000Z' }),
          fact({ draftId: 'd-2', matterRef: 'receipt:2', title: '已读', updatedAt: '2026-10-02T11:00:00.000Z' }),
          fact({ draftId: 'd-3', matterRef: 'receipt:3', title: '标记后有新活动', updatedAt: '2026-10-02T13:00:00.000Z' }),
          fact({ draftId: 'd-4', matterRef: null, title: '草稿不受影响' }),
        ],
      }),
      pinnedOf: (matterRef) => matterRef === 'receipt:1',
      readAtOf: (matterRef) => {
        if (matterRef === 'receipt:1') return '2026-10-02T10:00:00.000Z' // before updatedAt → unread
        if (matterRef === 'receipt:2') return '2026-10-02T12:00:00.000Z' // after updatedAt → read
        if (matterRef === 'receipt:3') return '2026-10-02T12:30:00.000Z' // mark, then newer activity → unread
        return undefined // never marked → read
      },
    })
    const state = instance.derive()
    expect(state.state).toBe('read')
    const byRef = new Map(state.items.map((item) => [item.matterRef, item]))
    expect(byRef.get('receipt:1')).toMatchObject({ pinned: true, unread: true })
    expect(byRef.get('receipt:2')).toMatchObject({ pinned: false, unread: false })
    expect(byRef.get('receipt:3')).toMatchObject({ pinned: false, unread: true })
    // A draft (matterRef null) can never be pinned or unread — no admin facts reach it.
    expect(state.items.find((item) => item.itemId === 'draft:d-4')).toMatchObject({ pinned: false, unread: false })
  })

  it('omits the admin deps gracefully: nothing pinned, nothing unread', () => {
    const instance = list()
    const state = instance.derive()
    expect(state.state).toBe('read')
    for (const item of state.items) {
      expect(item.pinned).toBe(false)
      expect(item.unread).toBe(false)
    }
  })
})

describe('B1: the persisted expert association', () => {
  it('keeps a row with no binding empty — old records never invent an expert', () => {
    const state = list().derive()
    expect(state.state).toBe('read')
    for (const item of state.items) expect(item.expertIds).toEqual([])
    // A draft row cannot borrow the matter dep: it has no matterRef to look up.
    const draftRow = list({
      listDraftFacts: () => ({ state: 'ready', facts: [fact({ matterRef: null, attempt: { correlation: 'c-1', state: 'unknown' } })] }),
      expertIdsOf: () => ['AGT-006'],
    }).derive()
    expect(draftRow.items[0]?.expertIds).toEqual([])
  })

  it('projects the active preset plus review participants, and filters a non-expert preset', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sage-matter-experts-'))
    try {
      const bindings = createSessionContextBindingsStore({ root })
      expect(bindings.setActivePreset('matter:1', 'agt-006').state).toBe('saved')
      expect(bindings.setActivePreset('matter:2', 'not-an-expert').state).toBe('saved')
      const report = mutateReviewStore(root, {
        kind: 'report-create',
        matterId: 'matter:1',
        verdict: 'pass',
        expertIds: ['AGT-022', 'AGT-030', 'AGT-022'],
        findings: [],
      })
      expect(report.state).toBe('saved')

      expect(matterExpertIdsOf(root, bindings, 'matter:1')).toEqual(['AGT-006', 'AGT-022', 'AGT-030'])
      // The preset is present but is not an expert ref: it is not projected as one.
      expect(matterExpertIdsOf(root, bindings, 'matter:2')).toEqual([])
      expect(matterExpertIdsOf(root, bindings, 'matter:missing')).toEqual([])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe('B2: the persisted terminal counts', () => {
  it('moves exactly one item between the active partitions and the terminal counts', () => {
    let terminal: 'completed' | 'cancelled' | null = null
    const instance = list({
      listDraftFacts: () => ({
        state: 'ready',
        facts: [
          fact({ draftId: 'd-1', matterRef: 'matter:1', title: '完成后归位', updatedAt: '2026-10-02T12:00:00.000Z' }),
          fact({ draftId: 'd-2', matterRef: 'matter:2', title: '保持进行中', updatedAt: '2026-10-02T11:00:00.000Z' }),
        ],
      }),
      terminalOf: (matterRef) => (matterRef === 'matter:1' ? terminal : null),
    })
    expect(instance.derive().counts).toEqual({ all: 2, action: 0, inProgress: 2, acceptance: 0, completed: 0, cancelled: 0 })
    terminal = 'completed'
    expect(instance.derive().counts).toEqual({ all: 2, action: 0, inProgress: 1, acceptance: 0, completed: 1, cancelled: 0 })
    terminal = 'cancelled'
    expect(instance.derive().counts).toEqual({ all: 2, action: 0, inProgress: 1, acceptance: 0, completed: 0, cancelled: 1 })
    terminal = null
    expect(instance.derive().counts.inProgress).toBe(2)
  })

  it('projects the archive ground as the row terminal and maps the words once', () => {
    const admin = createMatterAdmin({ now: () => '2026-10-03T10:00:00.000Z', knownMatter: () => true })
    expect(matterTerminalOf(admin, 'matter:none')).toBeNull()
    expect(admin.archive({ matterRef: 'matter:done', ground: 'completed' }).state).toBe('ok')
    expect(admin.archive({ matterRef: 'matter:stopped', ground: 'stopped' }).state).toBe('ok')
    expect(matterTerminalOf(admin, 'matter:done')).toBe('completed')
    expect(matterTerminalOf(admin, 'matter:stopped')).toBe('cancelled')

    const state = list({
      listDraftFacts: () => ({
        state: 'ready',
        facts: [
          fact({ draftId: 'd-1', matterRef: 'matter:done', title: '已完成' }),
          fact({ draftId: 'd-2', matterRef: 'matter:stopped', title: '已取消' }),
        ],
      }),
      archivedOf: (matterRef) => admin.isArchived(matterRef),
      terminalOf: (matterRef) => matterTerminalOf(admin, matterRef),
    }).derive()
    expect(state.counts).toEqual({ all: 2, action: 0, inProgress: 0, acceptance: 0, completed: 1, cancelled: 1 })
    expect(state.items.map((item) => [item.matterRef, item.lifecycle, item.terminal])).toEqual([
      ['matter:done', 'archived', 'completed'],
      ['matter:stopped', 'archived', 'cancelled'],
    ])
  })
})
