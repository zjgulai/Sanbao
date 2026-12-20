import { describe, expect, it } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createExcelDiffReviewRunner } from '../src/main/local-system-runners.js'

const REVIEW = {
  reviewId: '00000000-0000-4000-8000-000000000000',
  matterRef: 'matter:1',
  fileName: 'quote.xlsx',
  path: 'quote.xlsx',
  originalSha256: 'sha256:aa',
  draftSha256: 'sha256:bb',
  originalBytes: 10,
  draftBytes: 11,
  preparedAt: '2026-12-12T00:00:00.000Z',
  changes: [],
  changeCounts: { added: 0, removed: 0, 'value-changed': 0, 'formula-changed': 0, 'value-and-formula-changed': 0 },
  redlines: [],
  truncated: false,
} as const

function post(providers: ReturnType<typeof createUnavailableFirstService>, path: string, body: unknown) {
  return handleSageServiceRequest(
    new Request(`dsh-app://app${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { callerBinding: { correlation: 'c-1' }, providers } as never,
  )
}

describe('the isolated Excel review routes', () => {
  it('dispatches the five review acts through their providers', async () => {
    const calls: unknown[] = []
    const providers = createUnavailableFirstService(null, {
      excelDiffReview: async (request) => {
        calls.push(request)
        if (request.action === 'open') return Response.json({ state: 'opened', review: REVIEW })
        if (request.action === 'open-artifact') return Response.json({ state: 'refused', code: 'artifact-unknown' })
        if (request.action === 'read') return Response.json({ state: 'read', review: REVIEW })
        return Response.json({ state: 'discarded' })
      },
      excelDiffConfirm: (request) => {
        calls.push(request)
        return { state: 'written', receiptRef: 'xlsx-1', draftSha256: 'sha256:bb', writtenAt: 't', ledger: 'recorded' }
      },
    })

    expect(await (await post(providers, '/.sage/excel-diff', { action: 'open', matterRef: 'matter:1', path: 'quote.xlsx' })).json())
      .toEqual({ state: 'opened', review: REVIEW })
    expect(await (await post(providers, '/.sage/excel-diff', { action: 'open-artifact', artifactId: 'artifact:1' })).json())
      .toEqual({ state: 'refused', code: 'artifact-unknown' })
    expect(await (await post(providers, '/.sage/excel-diff', { action: 'read', reviewId: REVIEW.reviewId })).json())
      .toEqual({ state: 'read', review: REVIEW })
    expect(await (await post(providers, '/.sage/excel-diff', { action: 'discard', reviewId: REVIEW.reviewId })).json())
      .toEqual({ state: 'discarded' })
    expect(await (await post(providers, '/.sage/excel-diff/confirm', { reviewId: REVIEW.reviewId })).json())
      .toEqual({ state: 'written', receiptRef: 'xlsx-1', draftSha256: 'sha256:bb', writtenAt: 't', ledger: 'recorded' })
    expect(calls).toEqual([
      { action: 'open', matterRef: 'matter:1', path: 'quote.xlsx' },
      { action: 'open-artifact', artifactId: 'artifact:1' },
      { action: 'read', reviewId: REVIEW.reviewId },
      { action: 'discard', reviewId: REVIEW.reviewId },
      { reviewId: REVIEW.reviewId },
    ])
  })

  it('rejects an inexact body, a GET, and an unwired family with named answers', async () => {
    const providers = createUnavailableFirstService(null)
    const invalid = await post(providers, '/.sage/excel-diff', { action: 'open', matterRef: 'matter:1' })
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toMatchObject({ code: 'invalid-excel-diff-request', stage: 'intent' })
    const invalidConfirm = await post(providers, '/.sage/excel-diff/confirm', { reviewId: 'abc' })
    expect(invalidConfirm.status).toBe(400)

    const getRead = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/excel-diff'),
      { callerBinding: { correlation: 'c-1' }, providers } as never,
    )
    expect(getRead.status).toBe(405)
    expect(getRead.headers.get('allow')).toBe('POST')

    expect(await (await post(providers, '/.sage/excel-diff', { action: 'read', reviewId: REVIEW.reviewId })).json())
      .toEqual({ state: 'refused', code: 'excel-diff-unavailable' })
    expect(await (await post(providers, '/.sage/excel-diff/confirm', { reviewId: REVIEW.reviewId })).json())
      .toEqual({ state: 'refused', code: 'excel-diff-unavailable' })
  })

  it('validates snapshot list, snapshot diff, workbook preview, and rollback acts through the existing two routes', async () => {
    const calls: unknown[] = []
    const excelDiffReview = createExcelDiffReviewRunner({
      callerBinding: { correlation: 'c-1' },
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }) as never,
      excelDiffLocal: (request) => {
        calls.push(request)
        if (request.action === 'read' && 'mode' in request) {
          if (request.mode === 'list-snapshots') {
            return {
              state: 'snapshots-listed',
              snapshots: [{
                snapshotId: REVIEW.reviewId,
                reviewId: REVIEW.reviewId,
                matterRef: 'matter:1',
                path: 'quote.xlsx',
                createdAt: '2026-12-20T00:00:00.000Z',
                writtenAt: '2026-12-20T00:00:00.000Z',
                beforeSha256: 'sha256:aa',
                afterSha256: 'sha256:bb',
                originalSha256: 'sha256:aa',
                draftSha256: 'sha256:bb',
                currentDiskSha256: 'sha256:bb',
                beforeBytes: 10,
                afterBytes: 11,
                changedCellsCount: 2,
                diskConflict: false,
                undoState: 'available',
                restoredAt: null,
                diffLines: ['Sheet1!B1: 1 -> 2 (+1)'],
              }],
            }
          }
          if (request.mode === 'snapshot-diff') {
            return {
              state: 'snapshot-diff',
              diff: {
                snapshotId: request.snapshotId,
                reviewId: request.snapshotId,
                matterRef: 'matter:1',
                path: 'quote.xlsx',
                createdAt: '2026-12-20T00:00:00.000Z',
                beforeSha256: 'sha256:aa',
                afterSha256: 'sha256:bb',
                currentDiskSha256: 'sha256:bb',
                diskConflict: false,
                undoState: 'available',
                changedCellsCount: 1,
                changes: [],
                rows: [],
                diffLines: [],
                truncated: false,
              },
            }
          }
          return {
            state: 'workbook-preview',
            workbook: { path: request.path, fileName: 'quote.xlsx', sha256: 'sha256:bb', bytes: 11, sheets: [] },
          }
        }
        return { state: 'discarded' }
      },
    })
    const providers = createUnavailableFirstService(null, {
      excelDiffReview,
      excelDiffConfirm: (request) => {
        calls.push(request)
        if ('action' in request) {
          return {
            state: 'undone',
            reviewId: request.snapshotId,
            snapshotId: request.snapshotId,
            path: 'quote.xlsx',
            restoredSha256: 'sha256:aa',
            receiptRef: 'xlsx-undo-1',
            restoredAt: '2026-12-20T01:00:00.000Z',
          }
        }
        return { state: 'refused', code: 'unexpected' }
      },
    })

    const listed = await post(providers, '/.sage/excel-diff', { action: 'read', mode: 'list-snapshots', workspaceId: 'ws-1' })
    expect(listed.status).toBe(200)
    expect(await listed.json()).toMatchObject({ state: 'snapshots-listed' })

    const diffed = await post(providers, '/.sage/excel-diff', { action: 'read', mode: 'snapshot-diff', snapshotId: REVIEW.reviewId })
    expect(diffed.status).toBe(200)
    expect(await diffed.json()).toMatchObject({ state: 'snapshot-diff' })

    const previewed = await post(providers, '/.sage/excel-diff', { action: 'read', mode: 'preview-workbook', workspaceId: 'ws-1', path: 'quote.xlsx' })
    expect(previewed.status).toBe(200)
    expect(await previewed.json()).toMatchObject({ state: 'workbook-preview' })

    const rolledBack = await post(providers, '/.sage/excel-diff/confirm', { rollbackSnapshotId: REVIEW.reviewId, forceOverwriteConflict: true, workspaceId: 'ws-1' })
    expect(rolledBack.status).toBe(200)
    expect(await rolledBack.json()).toMatchObject({ state: 'undone', snapshotId: REVIEW.reviewId, restoredSha256: 'sha256:aa' })

    expect((await post(providers, '/.sage/excel-diff', { action: 'read', mode: 'preview-workbook', path: 'quote.xlsx' })).status).toBe(400)
    expect((await post(providers, '/.sage/excel-diff/confirm', { rollbackSnapshotId: '../bad' })).status).toBe(400)
  })
})
