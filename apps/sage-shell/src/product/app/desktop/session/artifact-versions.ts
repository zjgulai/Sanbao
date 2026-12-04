/** R13/F10 (帧 56): read-only artifact version history and the two-version diff.
 *  Both routes are device-local GETs; `unavailable` names its reason and never renders
 *  as an empty history. The diff is an observation — it writes nothing back.
 *  Wire types come from appservice/contracts.ts — the renderer never re-declares them. */
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import type { ArtifactDiff, ArtifactVersionList } from '../../../../appservice/contracts.js'
import { isRecord } from '../../../../base/record.js'

async function getJson(url: string): Promise<unknown> {
  try {
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS) })
    return await response.json().catch(() => undefined)
  } catch {
    return undefined
  }
}

export async function fetchArtifactVersions(artifactId: string): Promise<ArtifactVersionList> {
  const body = await getJson(`/.sage/artifacts/versions?artifactId=${encodeURIComponent(artifactId)}`)
  if (!isRecord(body)) return { state: 'unavailable', reason: 'artifact-versions-unavailable' }
  if (body.state === 'unavailable' && typeof body.reason === 'string') {
    return { state: 'unavailable', reason: body.reason as 'artifact-unknown' | 'artifact-versions-unavailable' }
  }
  if (body.state === 'read' && Array.isArray(body.versions)) {
    return body as unknown as ArtifactVersionList
  }
  return { state: 'unavailable', reason: 'artifact-versions-unavailable' }
}

export async function fetchArtifactDiff(artifactId: string, fromVersion: string, toVersion: string): Promise<ArtifactDiff> {
  const query = `artifactId=${encodeURIComponent(artifactId)}&from=${encodeURIComponent(fromVersion)}&to=${encodeURIComponent(toVersion)}`
  const body = await getJson(`/.sage/artifacts/diff?${query}`)
  if (!isRecord(body)) return { state: 'unavailable', reason: 'artifact-versions-unavailable' }
  if (body.state === 'unavailable' && typeof body.reason === 'string') {
    return { state: 'unavailable', reason: body.reason as 'artifact-unknown' | 'artifact-version-unknown' | 'artifact-versions-unavailable' }
  }
  if (body.state === 'read' && Array.isArray(body.hunks)) {
    return body as unknown as ArtifactDiff
  }
  return { state: 'unavailable', reason: 'artifact-versions-unavailable' }
}
