import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  MAX_REVIEW_FINDINGS,
  MAX_REVIEW_REPORTS,
  REVIEW_FINDINGS_SCHEMA,
  REVIEW_REPORTS_SCHEMA,
  mutateReviewStore,
  readReviewStore,
  reviewFindingsPath,
  reviewReportsPath,
} from '../src/main/matter/review-store.js'
import type { ReviewWriteRequest } from '../src/appservice/contracts.js'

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
    const findingId = (readReviewStore(dir) as { findings: { findingId: string }[] }).findings[0]?.findingId as string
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
    const findingId = (readReviewStore(dir) as { findings: { findingId: string }[] }).findings[0]?.findingId as string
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
