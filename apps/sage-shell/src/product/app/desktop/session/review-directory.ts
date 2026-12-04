/** Renderer-side write contract for the review route (`/.sage/reviews`, Figma S023).
 *  Reads ride the `/.sage/state` `reviews` slot (see client.ts DesktopReviews);
 *  this module owns only the decision writes the session review card sends. */

export interface ReviewWriteResult {
  readonly state: string
  readonly id?: string
  readonly code?: string
  readonly message?: string
}

export async function postReview(body: Record<string, unknown>): Promise<ReviewWriteResult> {
  const response = await fetch('/.sage/reviews', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return await response.json() as ReviewWriteResult
}
