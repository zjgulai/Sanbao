/**
 * Prototype-pollution-proof JSON parser (`SAGE-W1-01`, `ADR-0666`).
 *
 * Pure `base/` primitive (zero external or `node:*` imports). Strips `__proto__`,
 * `constructor`, and `prototype` own-properties recursively across both the reviver
 * and post-walk reconstruction so poisoned JSON payloads can never mutate prototypes
 * or smuggle dangerous own-keys into downstream lookup tables.
 */

const FORBIDDEN_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export type SafeJsonParseResult<T = unknown> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string }

function sanitizeJsonNode(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map((item) => sanitizeJsonNode(item))
  }
  if (node !== null && typeof node === 'object') {
    const clean: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(node as Record<string, unknown>)) {
      if (FORBIDDEN_JSON_KEYS.has(key)) continue
      Object.defineProperty(clean, key, {
        value: sanitizeJsonNode(val),
        enumerable: true,
        writable: true,
        configurable: true,
      })
    }
    return clean
  }
  return node
}

export function parseJsonSafe<T = unknown>(raw: string): T {
  if (typeof raw !== 'string') {
    throw new SyntaxError('safe-json: input must be a string')
  }
  const parsed: unknown = JSON.parse(raw, (key, value: unknown) => {
    if (key !== '' && FORBIDDEN_JSON_KEYS.has(key)) {
      return undefined
    }
    return value
  })
  return sanitizeJsonNode(parsed) as T
}

export function safeJsonParse<T = unknown>(raw: string): SafeJsonParseResult<T> {
  try {
    return { ok: true, value: parseJsonSafe<T>(raw) }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}
