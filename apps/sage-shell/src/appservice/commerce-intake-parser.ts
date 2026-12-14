/** SAGE-W4 exact route-body parsers. Every action carries only the fields it needs; a body
 *  with an unexpected key is refused whole, so a renderer can never smuggle a matter id, path,
 *  partition, or precomputed amount through an otherwise accepted request. */
import { isRecord } from '../base/record.js'
import type { CommerceStoresRequest, MatterIntakeWriteRequest } from './contracts.js'

const STORE_ID_RE = /^[a-z0-9_-]{1,48}$/u
const PLATFORMS = new Set(['amazon_seller_central', 'shopify_admin', 'meta_bm', 'tiktok_shop', 'alibaba_1688'])
const MARKETS = new Set(['US', 'CA', 'DE', 'UK', 'EU', 'JP'])
const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/u
const MAX_SOURCE_TEXT = 16_000
const MAX_TITLE = 120

function parsedObject(body: string): Record<string, unknown> | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  return isRecord(value) ? value : undefined
}

function boundedText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max
}

export function parseCommerceStoresRequest(body: string): CommerceStoresRequest | undefined {
  const record = parsedObject(body)
  if (record === undefined) return undefined
  const keys = Object.keys(record)
  if (record.action === 'list') {
    return keys.length === 1 ? { action: 'list' } : undefined
  }
  if (record.action === 'remove') {
    if (keys.length !== 2 || !keys.includes('storeId') || typeof record.storeId !== 'string') return undefined
    return STORE_ID_RE.test(record.storeId) ? { action: 'remove', storeId: record.storeId } : undefined
  }
  if (record.action === 'register') {
    const allowed = ['action', 'storeId', 'displayName', 'platform', 'market', 'dedicatedProxyUrl']
    if (!keys.every((key) => allowed.includes(key))) return undefined
    for (const required of ['storeId', 'displayName', 'platform', 'market']) {
      if (!keys.includes(required)) return undefined
    }
    if (typeof record.storeId !== 'string' || !STORE_ID_RE.test(record.storeId)) return undefined
    if (!boundedText(record.displayName, 80) || record.displayName.trim() === '') return undefined
    if (typeof record.platform !== 'string' || !PLATFORMS.has(record.platform)) return undefined
    if (typeof record.market !== 'string' || !MARKETS.has(record.market)) return undefined
    if (record.dedicatedProxyUrl !== undefined && !boundedText(record.dedicatedProxyUrl, 512)) return undefined
    return {
      action: 'register',
      storeId: record.storeId,
      displayName: record.displayName.trim(),
      platform: record.platform,
      market: record.market,
      ...(record.dedicatedProxyUrl === undefined ? {} : { dedicatedProxyUrl: record.dedicatedProxyUrl }),
    }
  }
  return undefined
}

export function parseMatterIntakeWriteRequest(body: string): MatterIntakeWriteRequest | undefined {
  const record = parsedObject(body)
  if (record === undefined) return undefined
  const keys = Object.keys(record)
  if (record.action === 'clip-archive') {
    const allowed = ['action', 'sourceText', 'title']
    if (!keys.every((key) => allowed.includes(key))) return undefined
    if (!boundedText(record.sourceText, MAX_SOURCE_TEXT) || record.sourceText.trim() === '') return undefined
    if (record.title !== undefined && !boundedText(record.title, MAX_TITLE)) return undefined
    return {
      action: 'clip-archive',
      sourceText: record.sourceText,
      ...(record.title === undefined ? {} : { title: record.title }),
    }
  }
  if (record.action === 'downloads-import') {
    if (keys.length !== 2 || !keys.includes('token') || typeof record.token !== 'string') return undefined
    if (!TOKEN_RE.test(record.token)) return undefined
    return { action: 'downloads-import', token: record.token }
  }
  return undefined
}
