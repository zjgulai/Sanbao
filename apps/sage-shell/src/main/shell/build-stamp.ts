/** The packaged build stamp (`Contents/Resources/sage-build.json`) reduced to what the About
 *  pane may claim: distribution, trial flag, signing mode and notarization. The file is written,
 *  signed and verified by the packaging chain (ADR-0492 family); an unreadable or malformed one
 *  yields null — the UI then says "开发构建" rather than guessing at a posture it cannot prove. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { ReadoutBuildStamp } from '../../appservice/contracts.js'

// `sage-build.json` is fixed for the process lifetime and the state poll calls the readout on
// every tick, so the parsed stamp is memoized per resources path.
let cachedStamp: { readonly resourcesPath: string; readonly stamp: ReadoutBuildStamp | null } | undefined

export function readArtifactBuildStamp(resourcesPath: string): ReadoutBuildStamp | null {
  if (cachedStamp !== undefined && cachedStamp.resourcesPath === resourcesPath) return cachedStamp.stamp
  const stamp = parseBuildStamp(resourcesPath)
  cachedStamp = { resourcesPath, stamp }
  return stamp
}

function parseBuildStamp(resourcesPath: string): ReadoutBuildStamp | null {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(join(resourcesPath, 'sage-build.json'), 'utf8'))
  } catch {
    return null
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const product = (raw as { product?: unknown }).product
  const signing = (raw as { signing?: unknown }).signing
  if (product === null || typeof product !== 'object' || Array.isArray(product)
    || signing === null || typeof signing !== 'object' || Array.isArray(signing)) return null
  const distribution = (product as { distribution?: unknown }).distribution
  const trialBuild = (product as { trialBuild?: unknown }).trialBuild
  const rawFeedUrl = (product as { updateFeedUrl?: unknown }).updateFeedUrl
  const rawCloudCommerceBaseUrl = (product as { cloudCommerceBaseUrl?: unknown }).cloudCommerceBaseUrl
  const rawCloudCommerceWebsiteUrl = (product as { cloudCommerceWebsiteUrl?: unknown }).cloudCommerceWebsiteUrl
  const rawCloudStoreMcpUrl = (product as { cloudStoreMcpUrl?: unknown }).cloudStoreMcpUrl
  const signingMode = (signing as { mode?: unknown }).mode
  const notarized = (signing as { notarized?: unknown }).notarized
  if (typeof distribution !== 'string' || distribution === ''
    || typeof trialBuild !== 'boolean'
    || typeof signingMode !== 'string' || signingMode === ''
    || typeof notarized !== 'boolean') return null
  const updateFeedUrl = typeof rawFeedUrl === 'string' && rawFeedUrl.trim() !== '' ? rawFeedUrl.trim() : undefined
  const cloudCommerceBaseUrl = typeof rawCloudCommerceBaseUrl === 'string' && rawCloudCommerceBaseUrl.trim() !== ''
    ? rawCloudCommerceBaseUrl.trim()
    : undefined
  const cloudCommerceWebsiteUrl = typeof rawCloudCommerceWebsiteUrl === 'string' && rawCloudCommerceWebsiteUrl.trim() !== ''
    ? rawCloudCommerceWebsiteUrl.trim()
    : undefined
  const cloudStoreMcpUrl = typeof rawCloudStoreMcpUrl === 'string' && rawCloudStoreMcpUrl.trim() !== ''
    ? rawCloudStoreMcpUrl.trim()
    : undefined
  return {
    distribution,
    trialBuild,
    signingMode,
    notarized,
    ...(updateFeedUrl === undefined ? {} : { updateFeedUrl }),
    ...(cloudCommerceBaseUrl === undefined ? {} : { cloudCommerceBaseUrl }),
    ...(cloudCommerceWebsiteUrl === undefined ? {} : { cloudCommerceWebsiteUrl }),
    ...(cloudStoreMcpUrl === undefined ? {} : { cloudStoreMcpUrl }),
  }
}
