import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  MAX_REVIEW_FINDINGS,
  MAX_REVIEW_REPORTS,
  REVIEW_FINDINGS_SCHEMA,
  REVIEW_REPORTS_SCHEMA,
  mutateReviewStore,
  retryReviewLifecycle,
  readReviewStore,
  reviewFindingsPath,
  reviewReportsPath,
} from '../src/main/matter/review-store.js'
import type { ReviewWriteRequest } from '../src/appservice/contracts.js'
import { createBusinessMatter, enterEvidence, projectBusinessMatter } from '../src/domain/business-matter.js'
import { encodeBusinessMatterEvents } from '../src/domain/business-matter-codec.js'
import { openBusinessMatterEventStore } from '../src/persistence/business-matter-event-store.js'
import { resolveSagePaths } from '../src/profile/paths.js'
import * as atomicStore from '../src/persistence/atomic-json-store.js'
import { createMatterLifecycleEvents } from '../src/main/matter/matter-lifecycle-events.js'
import type { MatterLifecycleCommand, MatterLifecycleEvents } from '../src/main/matter/matter-lifecycle-events.js'

const roots: string[] = []
const root = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sage-review-'))
  roots.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const reportCreate = (over: Partial<Extract<ReviewWriteRequest, { kind: 'report-create' }>> = {}): ReviewWriteRequest => ({
  kind: 'report-create',
  matterId: 'matter-001',
  verdict: '需修改 2 处',
  expertIds: ['AGT-044', 'AGT-029'],
  ...over,
})

const findingDraft = {
  category: '平台政策',
  severity: 'high' as const,
  quote: '主图宣称「全网最低价」',
  suggestion: '改为「限时优惠」并附优惠说明',
  basis: 'Amazon 主图合规政策 §3.2',
}

describe('review store', () => {
  it('reads an absent store as an honest empty read', () => {
    expect(readReviewStore(root())).toEqual({ state: 'read', reports: [], findings: [], capturedAt: expect.any(String) })
  })

  it('creates a report with inline findings, minting RPT-/FND- ids and stamping pending', () => {
    const dir = root()
    const outcome = mutateReviewStore(dir, reportCreate({ findings: [findingDraft, { ...findingDraft, severity: 'low', category: '事实与数据' }] }))
    expect(outcome.state).toBe('saved')
    if (outcome.state !== 'saved') return
    expect(outcome.entity).toBe('report')
    expect(outcome.id).toMatch(/^RPT-[A-Z0-9]{8}$/u)
    const read = readReviewStore(dir)
    expect(read.state).toBe('read')
    if (read.state !== 'read') return
    expect(read.reports).toHaveLength(1)
    expect(read.reports[0]?.verdict).toBe('需修改 2 处')
    expect(read.reports[0]?.artifactId).toBeNull()
    expect(read.findings).toHaveLength(2)
    expect(read.findings.every((f) => f.reportId === outcome.id && f.status === 'pending')).toBe(true)
    expect(read.findings[0]?.findingId).toMatch(/^FND-[A-Z0-9]{8}$/u)
    expect(read.findings[0]?.basis).toBe('Amazon 主图合规政策 §3.2')
  })

  it('rejects report-create without experts or with a bad matterId', () => {
    const dir = root()
    expect(mutateReviewStore(dir, reportCreate({ expertIds: [] }))).toMatchObject({ state: 'rejected', code: 'report-experts-invalid' })
    expect(mutateReviewStore(dir, reportCreate({ matterId: 'bad id!' }))).toMatchObject({ state: 'rejected', code: 'report-field-invalid' })
    expect(readReviewStore(dir)).toMatchObject({ state: 'read', reports: [] })
  })

  it('appends a finding to an existing report and rejects unknown reportId', () => {
    const dir = root()
    const created = mutateReviewStore(dir, reportCreate())
    if (created.state !== 'saved') throw new Error('setup failed')
    const appended = mutateReviewStore(dir, { kind: 'finding-create', reportId: created.id, ...findingDraft })
    expect(appended.state).toBe('saved')
    expect(mutateReviewStore(dir, { kind: 'finding-create', reportId: 'RPT-00000000', ...findingDraft }))
      .toMatchObject({ state: 'rejected', code: 'report-not-found' })
    const read = readReviewStore(dir)
    if (read.state !== 'read') throw new Error('read failed')
    expect(read.findings).toHaveLength(1)
    expect(read.findings[0]?.reportId).toBe(created.id)
  })

  it('runs the pending → applied | dismissed machine and refuses double transitions', () => {
    const dir = root()
    const created = mutateReviewStore(dir, reportCreate({ findings: [findingDraft] }))
    if (created.state !== 'saved') throw new Error('setup failed')
    const read = readReviewStore(dir)
    if (read.state !== 'read') throw new Error('read failed')
    const findingId = read.findings[0]?.findingId as string

    expect(mutateReviewStore(dir, { kind: 'finding-dismiss', findingId })).toMatchObject({ state: 'saved', entity: 'finding' })
    expect(mutateReviewStore(dir, { kind: 'finding-apply', findingId }))
      .toMatchObject({ state: 'rejected', code: 'finding-closed' })
    expect(mutateReviewStore(dir, { kind: 'finding-update', findingId, quote: 'x' }))
      .toMatchObject({ state: 'rejected', code: 'finding-closed' })

    const after = readReviewStore(dir)
    if (after.state !== 'read') throw new Error('read failed')
    expect(after.findings[0]?.status).toBe('dismissed')
    expect(after.findings[0]?.dismissedAt).not.toBeNull()
    expect(after.findings[0]?.appliedAt).toBeNull()
  })

  it('applies a pending finding and stamps appliedAt', () => {
    const dir = root()
    const created = mutateReviewStore(dir, reportCreate({ findings: [findingDraft] }))
    if (created.state !== 'saved') throw new Error('setup failed')
    const snapshot = readReviewStore(dir)
    if (snapshot.state !== 'read' || snapshot.findings[0] === undefined) throw new Error('setup failed')
    const findingId = snapshot.findings[0].findingId
    expect(mutateReviewStore(dir, { kind: 'finding-apply', findingId })).toMatchObject({ state: 'saved' })
    const after = readReviewStore(dir)
    if (after.state !== 'read') throw new Error('read failed')
    expect(after.findings[0]?.status).toBe('applied')
    expect(after.findings[0]?.appliedAt).not.toBeNull()
  })

  it('updates a pending finding field and rejects closed ones', () => {
    const dir = root()
    const created = mutateReviewStore(dir, reportCreate({ findings: [findingDraft] }))
    if (created.state !== 'saved') throw new Error('setup failed')
    const snapshot = readReviewStore(dir)
    if (snapshot.state !== 'read' || snapshot.findings[0] === undefined) throw new Error('setup failed')
    const findingId = snapshot.findings[0].findingId
    const updated = mutateReviewStore(dir, { kind: 'finding-update', findingId, severity: 'medium', suggestion: '改为「优惠中」' })
    expect(updated.state).toBe('saved')
    const read = readReviewStore(dir)
    if (read.state !== 'read') throw new Error('read failed')
    expect(read.findings[0]?.severity).toBe('medium')
    expect(read.findings[0]?.suggestion).toBe('改为「优惠中」')
    expect(mutateReviewStore(dir, { kind: 'finding-update', findingId: 'FND-00000000', quote: 'x' }))
      .toMatchObject({ state: 'rejected', code: 'finding-not-found' })
  })

  it('answers unavailable on a malformed store file, never an empty list', () => {
    const dir = root()
    mkdirSync(join(dir, 'matters'), { recursive: true })
    writeFileSync(reviewReportsPath(dir), '{"schemaVersion":"wrong"}', 'utf8')
    expect(readReviewStore(dir).state).toBe('unavailable')
    expect(mutateReviewStore(dir, reportCreate()).state).toBe('unavailable')
  })

  it('rejects report-create once reports reach MAX_REVIEW_REPORTS', () => {
    const dir = root()
    mkdirSync(join(dir, 'matters'), { recursive: true })
    const stamp = new Date().toISOString()
    const entries = Array.from({ length: MAX_REVIEW_REPORTS }, (_, i) => ({
      reportId: `RPT-${String(i).padStart(8, '0')}`,
      matterId: 'matter-001',
      artifactId: null,
      verdict: '通过',
      expertIds: ['AGT-044'],
      createdAt: stamp,
      updatedAt: stamp,
    }))
    writeFileSync(reviewReportsPath(dir), JSON.stringify({ schemaVersion: REVIEW_REPORTS_SCHEMA, entries }), 'utf8')
    expect(mutateReviewStore(dir, reportCreate())).toMatchObject({ state: 'rejected', code: 'review-capacity-exceeded' })
  })

  it('rejects finding-create once findings reach MAX_REVIEW_FINDINGS', () => {
    const dir = root()
    const created = mutateReviewStore(dir, reportCreate())
    if (created.state !== 'saved') throw new Error('setup failed')
    mkdirSync(join(dir, 'matters'), { recursive: true })
    const stamp = new Date().toISOString()
    const entries = Array.from({ length: MAX_REVIEW_FINDINGS }, (_, i) => ({
      findingId: `FND-${String(i).padStart(8, '0')}`,
      reportId: created.id,
      category: '平台政策',
      severity: 'low',
      quote: 'q',
      suggestion: 's',
      basis: null,
      status: 'pending',
      appliedAt: null,
      dismissedAt: null,
      createdAt: stamp,
      updatedAt: stamp,
    }))
    writeFileSync(reviewFindingsPath(dir), JSON.stringify({ schemaVersion: REVIEW_FINDINGS_SCHEMA, entries }), 'utf8')
    expect(mutateReviewStore(dir, { kind: 'finding-create', reportId: created.id, ...findingDraft }))
      .toMatchObject({ state: 'rejected', code: 'review-capacity-exceeded' })
  })

  it('keeps findings orphan-consistent: files carry the declared schema versions', () => {
    const dir = root()
    mutateReviewStore(dir, reportCreate({ findings: [findingDraft] }))
    const reportsFile = JSON.parse(readFileSync(reviewReportsPath(dir), 'utf8')) as { schemaVersion: string }
    const findingsFile = JSON.parse(readFileSync(reviewFindingsPath(dir), 'utf8')) as { schemaVersion: string }
    expect(reportsFile.schemaVersion).toBe(REVIEW_REPORTS_SCHEMA)
    expect(findingsFile.schemaVersion).toBe(REVIEW_FINDINGS_SCHEMA)
  })
})

function lifecycleMatter() {
  return enterEvidence(createBusinessMatter({
    matterId: 'matter-001', eventId: 'create', occurredAt: '2026-01-01T00:00:00Z',
    goal: 'Review a draft', responsibleParty: { kind: 'human', roleRef: 'owner' },
  }), {
    eventId: 'revision-event', revisionId: 'revision:1', occurredAt: '2026-01-01T00:01:00Z',
    changeReason: 'Initial', scope: 'Review', permissionBoundary: 'No publication', dataDestination: 'Local',
    evidence: [{ evidenceId: 'evidence:1', source: 'fixture', observedAt: '2026-01-01T00:00:30Z', status: 'supported' }],
    unknowns: [], options: [], dependencies: [], experienceRefs: [], actionPolicies: [],
  })
}

function lifecycleProjection() {
  return projectBusinessMatter(lifecycleMatter())
}

function lifecycleMock() {
  const state = lifecycleProjection()
  const current = vi.fn(() => state)
  const record = vi.fn((_matter: string, _revision: string, _command: MatterLifecycleCommand) => ({ kind: 'appended' as const, state }))
  return { current, record, inspect: vi.fn(() => ({ kind: 'loaded' as const, state })) }
}

describe('review lifecycle', () => {
  it('records each locally persisted operation with the associated matter and no invented identities', () => {
    const dir = root()
    const lifecycle = lifecycleMock()
    const invoke = (request: ReviewWriteRequest) => {
      const outcome = mutateReviewStore(dir, request, lifecycle)
      expect(outcome.state).toBe('saved')
      if (outcome.state !== 'saved') throw new Error('write failed')
      expect(outcome.lifecycle).toBe('appended')
      const [matter, revision, command] = lifecycle.record.mock.calls.at(-1)!
      expect(matter).toBe('matter-001')
      expect(revision).toBe('revision:1')
      expect(command.type).toBe('session-op-recorded')
      if (command.type !== 'session-op-recorded') throw new Error('wrong event')
      expect(command.input).toMatchObject({ revisionId: revision, occurredAt: outcome.savedAt,
        op: `review.${request.kind}`, outcome: 'recorded', parentAttemptId: undefined, actor: undefined })
      expect(Object.keys(command.input).sort()).toEqual(['actor', 'eventId', 'occurredAt', 'op', 'outcome', 'parentAttemptId', 'requestId', 'revisionId'])
      expect(command.input.eventId).toMatch(/^review-event:[a-f0-9]{64}$/u)
      expect(command.input.requestId).toMatch(/^review-request:[a-f0-9]{64}$/u)
      expect(JSON.stringify(command)).not.toContain(dir)
      return outcome
    }
    const report = invoke(reportCreate())
    const finding = invoke({ kind: 'finding-create', reportId: report.id, ...findingDraft })
    invoke({ kind: 'finding-update', findingId: finding.id, suggestion: '更新' })
    invoke({ kind: 'finding-apply', findingId: finding.id })
    invoke({ kind: 'finding-revert', findingId: finding.id })
    invoke({ kind: 'finding-dismiss', findingId: finding.id })
    invoke({ kind: 'report-apply-all', reportId: report.id })
    expect(lifecycle.record).toHaveBeenCalledTimes(7)
    expect(new Set(lifecycle.record.mock.calls.map(([, , command]) => command.input.eventId)).size).toBe(7)
  })

  it('leaves old calls unchanged and never emits for a rejected or unavailable write', () => {
    const dir = root()
    const legacy = mutateReviewStore(dir, reportCreate())
    expect(legacy).not.toHaveProperty('lifecycle')
    const lifecycle = lifecycleMock()
    expect(mutateReviewStore(dir, reportCreate({ expertIds: [] }), lifecycle).state).toBe('rejected')
    writeFileSync(reviewReportsPath(dir), 'invalid', 'utf8')
    expect(mutateReviewStore(dir, reportCreate(), lifecycle).state).toBe('unavailable')
    expect(lifecycle.current).not.toHaveBeenCalled()
    expect(lifecycle.record).not.toHaveBeenCalled()
  })

  it('retains the exact pending command across later writes and retries without repeating the business mutation', () => {
    const dir = root()
    const lifecycle = lifecycleMock()
    const pending = vi.fn((...args: Parameters<MatterLifecycleEvents['record']>) => {
      lifecycle.record(...args)
      return { kind: 'pending' as const }
    })
    const first = mutateReviewStore(dir, reportCreate(), { ...lifecycle, record: pending })
    expect(first).toMatchObject({ state: 'saved', lifecycle: 'pending' })
    const command = lifecycle.record.mock.calls[0]
    if (first.state !== 'saved') throw new Error('write failed')
    mutateReviewStore(dir, { kind: 'finding-create', reportId: first.id, ...findingDraft })
    const before = readReviewStore(dir)
    const retry = retryReviewLifecycle(dir, first.id, lifecycle)
    expect(retry).toEqual([{ eventId: command![2].input.eventId, kind: 'appended' }])
    expect(lifecycle.record.mock.calls.at(-1)).toEqual(command)
    const after = readReviewStore(dir)
    if (before.state !== 'read' || after.state !== 'read') throw new Error('read failed')
    expect(after.reports).toEqual(before.reports)
    expect(after.findings).toEqual(before.findings)
    expect(retryReviewLifecycle(dir, first.id, lifecycle)).toEqual([])
  })

  it.each(['blocked', 'pending', 'throw'] as const)('does not claim canonical success on %s and preserves original command', kind => {
    const dir = root()
    const lifecycle = lifecycleMock()
    const record = vi.fn((...args: Parameters<MatterLifecycleEvents['record']>) => {
      lifecycle.record(...args)
      if (kind === 'throw') throw new Error('unknown result')
      return { kind }
    })
    const result = mutateReviewStore(dir, reportCreate(), { ...lifecycle, record })
    expect(result).toMatchObject({ state: 'saved', lifecycle: kind === 'throw' ? 'pending' : kind })
    if (result.state !== 'saved') throw new Error('write failed')
    retryReviewLifecycle(dir, result.id, lifecycle)
    expect(lifecycle.record.mock.calls[1]).toEqual(lifecycle.record.mock.calls[0])
  })

  it('does not invent an event when current is unavailable, has no revision, mismatches, or throws', () => {
    for (const current of [
      () => undefined,
      () => ({ ...lifecycleProjection(), currentRevisionId: undefined }),
      () => ({ ...lifecycleProjection(), revisions: [] }),
      () => ({ ...lifecycleProjection(), matterId: 'another-matter' }),
      () => { throw new Error('offline') },
    ]) {
      const lifecycle = { ...lifecycleMock(), current }
      const result = mutateReviewStore(root(), reportCreate(), lifecycle)
      expect(result).toMatchObject({ state: 'saved', lifecycle: 'unavailable' })
      expect(lifecycle.record).not.toHaveBeenCalled()
    }
  })

  it('retains multiple pending commands and removes only confirmed commands', () => {
    const dir = root()
    const lifecycle = lifecycleMock()
    const pending = { ...lifecycle, record: vi.fn(() => ({ kind: 'pending' as const })) }
    const report = mutateReviewStore(dir, reportCreate(), pending)
    if (report.state !== 'saved') throw new Error('setup failed')
    const finding = mutateReviewStore(dir, { kind: 'finding-create', reportId: report.id, ...findingDraft }, pending)
    expect(finding).toMatchObject({ state: 'saved', lifecycle: 'pending' })
    const saved = mutateReviewStore(dir, { kind: 'report-apply-all', reportId: report.id }, lifecycle)
    expect(saved).toMatchObject({ state: 'saved', lifecycle: 'appended' })
    const snapshot = readReviewStore(dir)
    if (snapshot.state !== 'read') throw new Error('read failed')
    expect(snapshot.reports[0]).not.toHaveProperty('pendingLifecycle')
    expect(snapshot.reports[0]).not.toHaveProperty('lifecycleSequence')
    const entries = (JSON.parse(readFileSync(reviewReportsPath(dir), 'utf8')) as { entries: { pendingLifecycle: unknown[] }[] }).entries[0]!.pendingLifecycle
    expect(entries).toHaveLength(2)
    const kinds = [ { kind: 'blocked' as const }, { kind: 'appended' as const, state: lifecycleProjection() } ]
    const retryPort = { ...lifecycle, record: vi.fn(() => kinds.shift()!) }
    expect(retryReviewLifecycle(dir, report.id, retryPort).map((result) => result.kind)).toEqual(['blocked', 'appended'])
    const remaining = (JSON.parse(readFileSync(reviewReportsPath(dir), 'utf8')) as { entries: { pendingLifecycle: unknown[] }[] }).entries[0]!.pendingLifecycle
    expect(remaining).toEqual([entries[0]])
  })

  it('fails closed for corrupt outbox metadata', () => {
    const dir = root()
    const port = { ...lifecycleMock(), record: vi.fn(() => ({ kind: 'pending' as const })) }
    const saved = mutateReviewStore(dir, reportCreate(), port)
    if (saved.state !== 'saved') throw new Error('setup failed')
    const path = reviewReportsPath(dir)
    const envelope = JSON.parse(readFileSync(path, 'utf8')) as { entries: { pendingLifecycle: { matterId: string }[] }[] }
    envelope.entries[0]!.pendingLifecycle[0]!.matterId = 'another-matter'
    writeFileSync(path, JSON.stringify(envelope), 'utf8')
    expect(readReviewStore(dir)).toEqual({ state: 'unavailable' })
    expect(mutateReviewStore(dir, reportCreate()).state).toBe('unavailable')
    expect(retryReviewLifecycle(dir, saved.id, lifecycleMock())).toEqual([])
  })

  it('blocks a surviving prepared entry even when the findings snapshot matches', () => {
    const dir = root()
    const lifecycle = lifecycleMock()
    const pending = { ...lifecycle, record: vi.fn(() => ({ kind: 'pending' as const })) }
    const saved = mutateReviewStore(dir, reportCreate({ findings: [findingDraft] }), pending)
    if (saved.state !== 'saved') throw new Error('setup failed')
    const path = reviewReportsPath(dir)
    const envelope = JSON.parse(readFileSync(path, 'utf8')) as { entries: { pendingLifecycle: { phase: string }[] }[] }
    envelope.entries[0]!.pendingLifecycle[0]!.phase = 'prepared'
    writeFileSync(path, JSON.stringify(envelope), 'utf8')
    const original = readFileSync(path, 'utf8')
    expect(retryReviewLifecycle(dir, saved.id, lifecycle)).toMatchObject([{ kind: 'unavailable' }])
    expect(lifecycle.record).not.toHaveBeenCalled()
    expect(readReviewStore(dir)).toEqual({ state: 'unavailable' })
    expect(mutateReviewStore(dir, { kind: 'finding-create', reportId: saved.id, ...findingDraft }).state).toBe('unavailable')
    expect(readFileSync(path, 'utf8')).toBe(original)
  })

  it('does not infer a second write from an identical pre-existing findings snapshot', () => {
    const dir = root()
    const previous = mutateReviewStore(dir, reportCreate())
    if (previous.state !== 'saved') throw new Error('setup failed')
    const before = readFileSync(reviewFindingsPath(dir), 'utf8')
    const lifecycle = lifecycleMock()
    const write = atomicStore.writeEnvelope
    const spy = vi.spyOn(atomicStore, 'writeEnvelope').mockImplementation((path, schema, entries) => {
      if (path === reviewFindingsPath(dir)) throw new Error('interrupted before findings write')
      return write(path, schema, entries)
    })
    try {
      expect(() => mutateReviewStore(dir, reportCreate(), lifecycle)).toThrow('interrupted before findings write')
    } finally {
      spy.mockRestore()
    }
    expect(readFileSync(reviewFindingsPath(dir), 'utf8')).toBe(before)
    const reports = JSON.parse(readFileSync(reviewReportsPath(dir), 'utf8')) as {
      entries: { reportId: string; pendingLifecycle?: { phase: string }[] }[]
    }
    const interrupted = reports.entries.find((report) => report.pendingLifecycle?.[0]?.phase === 'prepared')!
    const original = readFileSync(reviewReportsPath(dir), 'utf8')
    expect(retryReviewLifecycle(dir, interrupted.reportId, lifecycle)).toMatchObject([{ kind: 'unavailable' }])
    expect(lifecycle.record).not.toHaveBeenCalled()
    expect(readReviewStore(dir)).toEqual({ state: 'unavailable' })
    expect(mutateReviewStore(dir, reportCreate()).state).toBe('unavailable')
    expect(readFileSync(reviewReportsPath(dir), 'utf8')).toBe(original)
  })

  it('does not record if persisting the ready marker fails after both local writes', () => {
    const dir = root()
    const lifecycle = lifecycleMock()
    const write = atomicStore.writeEnvelope
    let reportWrites = 0
    const spy = vi.spyOn(atomicStore, 'writeEnvelope').mockImplementation((path, schema, entries) => {
      if (path === reviewReportsPath(dir) && ++reportWrites === 2) return false
      return write(path, schema, entries)
    })
    let result: ReturnType<typeof mutateReviewStore>
    try {
      result = mutateReviewStore(dir, reportCreate(), lifecycle)
    } finally {
      spy.mockRestore()
    }
    expect(result).toMatchObject({ state: 'saved', lifecycle: 'unavailable' })
    if (result.state !== 'saved') throw new Error('setup failed')
    expect(readReviewStore(dir)).toEqual({ state: 'unavailable' })
    expect(retryReviewLifecycle(dir, result.id, lifecycle)).toMatchObject([{ kind: 'unavailable' }])
    expect(lifecycle.record).not.toHaveBeenCalled()
    expect(readFileSync(reviewReportsPath(dir), 'utf8')).toContain('prepared')
  })

  it('replays after SQLite close and reopen and a later revision without repeating the local write', () => {
    const dir = realpathSync(root())
    const sageRoot = join(dir, 'Sage')
    const home = join(dir, 'home')
    mkdirSync(home, { mode: 0o700 })
    mkdirSync(join(sageRoot, 'data', 'business-matter'), { mode: 0o700, recursive: true })
    const openStore = () => openBusinessMatterEventStore({
      sagePaths: resolveSagePaths({ home, root: sageRoot, platform: process.platform }),
      maxStreamEvents: 32, maxPayloadBytes: 64 * 1024, busyTimeoutMs: 75,
      clock: () => '2026-12-22T00:00:00Z',
    })
    let store = openStore()
    try {
      const events = encodeBusinessMatterEvents(lifecycleMatter()).map(({ streamVersion: _, ...event }) => event)
      expect(store.append({ matterId: 'matter-001', appendId: 'seed', expectedVersion: { kind: 'not-exists' }, events }).kind).toBe('appended')
      const lifecycle = createMatterLifecycleEvents(() => store)
      const lostResponse = { ...lifecycle, record: (...args: Parameters<MatterLifecycleEvents['record']>) => {
        expect(lifecycle.record(...args).kind).toBe('appended')
        return { kind: 'pending' as const }
      } }
      const result = mutateReviewStore(sageRoot, reportCreate(), lostResponse)
      expect(result).toMatchObject({ state: 'saved', lifecycle: 'pending' })
      if (result.state !== 'saved') throw new Error('setup failed')
      const prior = lifecycle.current('matter-001')!
      const laterOccurredAt = new Date(Date.now() + 60_000).toISOString()
      const next = lifecycle.record('matter-001', 'revision:1', { type: 'revision-entered', input: {
        eventId: 'revision-2-event', occurredAt: laterOccurredAt, revisionId: 'revision:2',
        changeReason: 'later', scope: 'review', permissionBoundary: 'none', dataDestination: 'local',
        evidence: [{ evidenceId: 'evidence:2', source: 'fixture', observedAt: laterOccurredAt, status: 'supported' }],
        unknowns: [], options: [], dependencies: [], experienceRefs: [], actionPolicies: [],
      } })
      expect(next.kind).toBe('appended')
      const before = readReviewStore(sageRoot)
      store.close()
      store = openStore()
      expect(retryReviewLifecycle(sageRoot, result.id, lifecycle)).toMatchObject([{ kind: 'replayed' }])
      const after = readReviewStore(sageRoot)
      if (before.state !== 'read' || after.state !== 'read') throw new Error('read failed')
      expect(after.reports).toEqual(before.reports)
      expect(after.findings).toEqual(before.findings)
      expect(lifecycle.current('matter-001')?.sessionOps).toEqual(prior.sessionOps)
      expect(lifecycle.current('matter-001')?.currentRevisionId).toBe('revision:2')
    } finally {
      store.close()
    }
  })


  it('does not replay an operation when a crash interrupts the second file write', () => {
    const dir = root()
    const lifecycle = lifecycleMock()
    const write = atomicStore.writeEnvelope
    const spy = vi.spyOn(atomicStore, 'writeEnvelope').mockImplementation((path, schema, entries) => {
      if (path === reviewFindingsPath(dir)) throw new Error('simulated process interruption')
      return write(path, schema, entries)
    })
    try {
      expect(() => mutateReviewStore(dir, reportCreate({ findings: [findingDraft] }), lifecycle)).toThrow('simulated process interruption')
    } finally {
      spy.mockRestore()
    }
    const reportFile = JSON.parse(readFileSync(reviewReportsPath(dir), 'utf8')) as { entries: { reportId: string; pendingLifecycle: { phase: string }[] }[] }
    const report = reportFile.entries[0]!
    expect(report.pendingLifecycle[0]?.phase).toBe('prepared')
    expect(retryReviewLifecycle(dir, report.reportId, lifecycle)).toMatchObject([{ kind: 'unavailable' }])
    expect(lifecycle.record).not.toHaveBeenCalled()
    expect(mutateReviewStore(dir, reportCreate()).state).toBe('unavailable')
  })

  it('preserves an older pending command when the findings write fails and reports roll back', () => {
    const dir = root()
    const lifecycle = lifecycleMock()
    const pending = { ...lifecycle, record: vi.fn(() => ({ kind: 'pending' as const })) }
    const saved = mutateReviewStore(dir, reportCreate(), pending)
    if (saved.state !== 'saved') throw new Error('setup failed')
    const original = JSON.parse(readFileSync(reviewReportsPath(dir), 'utf8')) as unknown
    const write = atomicStore.writeEnvelope
    const spy = vi.spyOn(atomicStore, 'writeEnvelope').mockImplementation((path, schema, entries) =>
      path === reviewFindingsPath(dir) ? false : write(path, schema, entries))
    try {
      expect(mutateReviewStore(dir, { kind: 'finding-create', reportId: saved.id, ...findingDraft }, lifecycle))
        .toEqual({ state: 'unavailable' })
    } finally {
      spy.mockRestore()
    }
    expect(JSON.parse(readFileSync(reviewReportsPath(dir), 'utf8'))).toEqual(original)
    expect(lifecycle.record).not.toHaveBeenCalled()
    expect(retryReviewLifecycle(dir, saved.id, lifecycle)).toMatchObject([{ kind: 'appended' }])
    expect(lifecycle.record.mock.calls[0]).toEqual(pending.record.mock.calls[0])
  })

  it('retains a confirmed command when cleanup fails so the next retry can replay it', () => {
    const dir = root()
    const lifecycle = lifecycleMock()
    const write = atomicStore.writeEnvelope
    let reportWrites = 0
    const spy = vi.spyOn(atomicStore, 'writeEnvelope').mockImplementation((path, schema, entries) => {
      if (path === reviewReportsPath(dir) && ++reportWrites === 3) return false
      return write(path, schema, entries)
    })
    let result: ReturnType<typeof mutateReviewStore>
    try {
      result = mutateReviewStore(dir, reportCreate(), lifecycle)
    } finally {
      spy.mockRestore()
    }
    expect(result).toMatchObject({ state: 'saved', lifecycle: 'appended' })
    if (result.state !== 'saved') throw new Error('setup failed')
    const firstCommand = lifecycle.record.mock.calls[0]
    const replay = { ...lifecycle, record: vi.fn(() => ({ kind: 'replayed' as const, state: lifecycleProjection() })) }
    expect(retryReviewLifecycle(dir, result.id, replay)).toMatchObject([{ kind: 'replayed' }])
    expect(replay.record.mock.calls[0]).toEqual(firstCommand)
    expect(retryReviewLifecycle(dir, result.id, replay)).toEqual([])
  })

})
