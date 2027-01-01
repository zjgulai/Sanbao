/**
 * Wave WF-8B: Main-only Draft 2020-12 `input_schema` validator, `$ref` resolver,
 * seller-output sanitizer, and bounded LRU+TTL single-flight cache (zero disk writes).
 */
import { isRecord } from '../../base/record.js'
import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'

const MAX_DEPTH = 6, MAX_PROPS = 64, MAX_CACHE = 64, TTL_MS = 5 * 60 * 1000
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const DEFS_PREFIX = '#/$defs/'
export type NormalizedWfFieldWidget = 'wf_table' | 'select' | 'checkbox' | 'number' | 'date' | 'textarea' | 'text' | 'file_array' | 'enum_multi' | 'scalar_array' | 'json_array'
export interface NormalizedWfFieldOption { readonly value: string; readonly label: string }
export interface NormalizedWfField {
  readonly key: string; readonly title: string; readonly description?: string; readonly required: boolean
  readonly widget: NormalizedWfFieldWidget; readonly valueShape?: 'slot_object' | 'file_id'
  readonly requiredColumns?: readonly string[]; readonly options?: readonly NormalizedWfFieldOption[]
  readonly pattern?: string; readonly min?: number; readonly max?: number; readonly step?: number
  readonly minItems?: number; readonly maxItems?: number; readonly defaultValue?: unknown
}
export interface NormalizedWorkflowDetail {
  readonly slug: string; readonly nameZh: string; readonly summaryZh?: string; readonly descriptionZh?: string
  readonly unitPrice?: number | null; readonly fields: readonly NormalizedWfField[]; readonly schemaValid: boolean
}
const clean = (v: unknown): string | undefined => typeof v === 'string' && v.trim() !== '' ? sanitizeSellerOutputText(v.trim()) : undefined
const hasForbiddenKey = (node: unknown, depth: number): boolean => depth > MAX_DEPTH ? true : Array.isArray(node) ? node.some((i) => hasForbiddenKey(i, depth + 1)) : isRecord(node) && Object.getOwnPropertyNames(node).some((k) => FORBIDDEN_KEYS.has(k) || hasForbiddenKey(node[k], depth + 1))
const refNameOf = (n: Record<string, unknown>): string | null => typeof n.$ref === 'string' && n.$ref.startsWith(DEFS_PREFIX) ? n.$ref.slice(DEFS_PREFIX.length) : null
function resolveRef(node: Record<string, unknown>, defs: Record<string, unknown>): Record<string, unknown> | null {
  if (typeof node.$ref !== 'string') return node
  const defName = refNameOf(node)
  if (!defName || defName.includes('/') || FORBIDDEN_KEYS.has(defName) || !Object.hasOwn(defs, defName)) return null
  const target = defs[defName]
  if (!isRecord(target) || typeof target.$ref === 'string') return null
  const merged: Record<string, unknown> = { ...target }
  for (const [k, v] of Object.entries(node)) if (k !== '$ref') merged[k] = v
  return merged
}
const isTabularSlot = (s: Record<string, unknown>, rName: string | null): boolean => rName === 'TabularUploadSlot' || (s.type === 'object' && isRecord(s.properties) && Object.hasOwn(s.properties, 'file_id') && Object.hasOwn(s.properties, 'columns') && Object.hasOwn(s.properties, 'rows'))
const isWfTableString = (key: string, s: Record<string, unknown>): boolean => s.format === 'wf_table' || s['x-upload-purpose'] === 'wf_table' || s['x-widget'] === 'file' || key.endsWith('_file_id') || (typeof s.contentMediaType === 'string' && /csv|spreadsheetml/iu.test(s.contentMediaType))

function extractOptions(s: Record<string, unknown>): NormalizedWfFieldOption[] | null {
  if (Array.isArray(s.enum) && s.enum.length > 0 && s.enum.length <= 64) {
    const names = Array.isArray(s.enumNames) ? s.enumNames : null
    return s.enum.map((v, i) => ({ value: typeof v === 'string' ? v : String(v), label: sanitizeSellerOutputText(names && typeof names[i] === 'string' ? names[i] : String(v)) }))
  }
  if (Array.isArray(s.oneOf) && s.oneOf.length > 0 && s.oneOf.length <= 64) {
    const out: NormalizedWfFieldOption[] = []
    for (const e of s.oneOf) {
      if (!isRecord(e) || !Object.hasOwn(e, 'const')) return null
      const value = typeof e.const === 'string' ? e.const : String(e.const)
      out.push({ value, label: clean(e.title) ?? sanitizeSellerOutputText(value) })
    }
    return out
  }
  return null
}

function normalizeField(key: string, rawProp: unknown, defs: Record<string, unknown>, required: boolean): NormalizedWfField | null {
  if (!isRecord(rawProp)) return null
  const rName = refNameOf(rawProp)
  const s = resolveRef(rawProp, defs)
  if (!s) return null
  const description = clean(s.description)
  const requiredColumns = Array.isArray(s['x-required-columns'])
    ? s['x-required-columns'].slice(0, 48).flatMap((c) => { const v = clean(c); return v ? [v] : [] }) : undefined
  const base = {
    key, title: clean(s.title) ?? sanitizeSellerOutputText(key), required,
    ...(description ? { description } : {}),
    ...(requiredColumns?.length ? { requiredColumns } : {}),
    ...(Object.hasOwn(s, 'default') ? { defaultValue: s.default } : {}),
  }
  if (isTabularSlot(s, rName)) return { ...base, widget: 'wf_table', valueShape: 'slot_object' }
  if (s.type === 'string' && isWfTableString(key, s)) return { ...base, widget: 'wf_table', valueShape: 'file_id' }
  const options = extractOptions(s)
  if (options) return { ...base, widget: 'select', options }
  if (s.type === 'boolean') return { ...base, widget: 'checkbox' }
  if (s.type === 'integer' || s.type === 'number') {
    const min = typeof s.minimum === 'number' && Number.isFinite(s.minimum) ? s.minimum : undefined
    const max = typeof s.maximum === 'number' && Number.isFinite(s.maximum) ? s.maximum : undefined
    const step = typeof s.multipleOf === 'number' && Number.isFinite(s.multipleOf) ? s.multipleOf : (s.type === 'integer' ? 1 : undefined)
    return { ...base, widget: 'number', ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), ...(step !== undefined ? { step } : {}) }
  }
  if (s.type === 'array') {
    const bounds = {
      ...(typeof s.minItems === 'number' && Number.isSafeInteger(s.minItems) ? { minItems: s.minItems } : {}),
      ...(typeof s.maxItems === 'number' && Number.isSafeInteger(s.maxItems) ? { maxItems: s.maxItems } : {}),
    }
    const items = isRecord(s.items) ? resolveRef(s.items, defs) : null
    if (items && (isWfTableString(key, items) || isTabularSlot(items, refNameOf(s.items as Record<string, unknown>)))) return { ...base, widget: 'file_array', ...bounds }
    const itemOpts = items ? extractOptions(items) : null
    if (itemOpts) return { ...base, widget: 'enum_multi', options: itemOpts, ...bounds }
    if (items && (items.type === 'string' || items.type === 'number' || items.type === 'integer')) return { ...base, widget: 'scalar_array', ...bounds }
    return { ...base, widget: 'json_array', ...bounds }
  }
  if (s.format === 'date') return { ...base, widget: 'date' }
  if (s['x-widget'] === 'textarea' || (typeof s.maxLength === 'number' && s.maxLength > 200)) return { ...base, widget: 'textarea' }
  const pattern = typeof s.pattern === 'string' && s.pattern.length <= 200 ? s.pattern : undefined
  return { ...base, widget: 'text', ...(pattern ? { pattern } : {}) }
}

export function normalizeWorkflowDetailPayload(slug: string, rawBody: unknown): NormalizedWorkflowDetail | null {
  if (!isRecord(rawBody)) return null
  const item = isRecord(rawBody.item) ? rawBody.item : rawBody
  const nameZh = clean(item.name_zh) ?? clean(item.title) ?? slug
  const summaryZh = clean(item.summary_zh) ?? clean(item.summary)
  const descriptionZh = clean(item.description_zh) ?? clean(item.description)
  const pricing = isRecord(item.pricing) ? item.pricing : null
  const unitPrice = pricing && typeof pricing.unit_price_credits === 'number' && Number.isSafeInteger(pricing.unit_price_credits)
    ? pricing.unit_price_credits : (typeof item.unit_price === 'number' && Number.isSafeInteger(item.unit_price) ? item.unit_price : null)
  const rawSchema = item.input_schema
  if (rawSchema === undefined || rawSchema === null) {
    return { slug, nameZh, ...(summaryZh ? { summaryZh } : {}), ...(descriptionZh ? { descriptionZh } : {}), unitPrice, fields: [], schemaValid: false }
  }
  if (!isRecord(rawSchema) || hasForbiddenKey(rawSchema, 0)) return null
  const defs = isRecord(rawSchema.$defs) ? rawSchema.$defs : {}, props = isRecord(rawSchema.properties) ? rawSchema.properties : {}
  const keys = Object.keys(props)
  if (keys.length > MAX_PROPS) return null
  const reqSet = new Set(Array.isArray(rawSchema.required) ? rawSchema.required.filter((r): r is string => typeof r === 'string') : [])
  const fields: NormalizedWfField[] = []
  for (const key of keys) {
    if (FORBIDDEN_KEYS.has(key)) return null
    const field = normalizeField(key, props[key], defs, reqSet.has(key))
    if (!field) return null
    fields.push(field)
  }
  return { slug, nameZh, ...(summaryZh ? { summaryZh } : {}), ...(descriptionZh ? { descriptionZh } : {}), unitPrice, fields, schemaValid: true }
}

const schemaCache = new Map<string, { readonly value: NormalizedWorkflowDetail; readonly expiresAt: number }>()
const inflightMap = new Map<string, Promise<NormalizedWorkflowDetail | null>>()

export function getCachedWorkflowDetail(slug: string, nowMs = Date.now()): NormalizedWorkflowDetail | null {
  const entry = schemaCache.get(slug)
  if (!entry) return null
  if (entry.expiresAt <= nowMs) { schemaCache.delete(slug); return null }
  schemaCache.delete(slug); schemaCache.set(slug, entry)
  return entry.value
}
export function setCachedWorkflowDetail(slug: string, value: NormalizedWorkflowDetail, nowMs = Date.now()): void {
  schemaCache.delete(slug)
  if (schemaCache.size >= MAX_CACHE) { const first = schemaCache.keys().next(); if (!first.done) schemaCache.delete(first.value) }
  schemaCache.set(slug, { value, expiresAt: nowMs + TTL_MS })
}
export async function fetchWorkflowDetailSingleFlight(slug: string, loader: () => Promise<NormalizedWorkflowDetail | null>, nowMs = Date.now()): Promise<NormalizedWorkflowDetail | null> {
  const hit = getCachedWorkflowDetail(slug, nowMs)
  if (hit) return hit
  const active = inflightMap.get(slug)
  if (active) return active
  const p = loader().then((r) => { if (r) setCachedWorkflowDetail(slug, r, Date.now()); return r }).finally(() => { inflightMap.delete(slug) })
  inflightMap.set(slug, p)
  return p
}
export function clearWorkflowSchemaCache(): void { schemaCache.clear(); inflightMap.clear() }
