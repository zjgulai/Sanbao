import { describe, expect, it } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'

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
})
