/**
 * Bounded secret-redacting ring logger (`SAGE-W1-01`, `ADR-0666`).
 *
 * Pure `base/` primitive (zero external or `node:*` imports). Bounds diagnostic memory
 * to a fixed ring capacity (default 200 lines) while scrubbing registered plaintext
 * secrets (plus URL-encoded variants) and common credential token formats to `[REDACTED]`.
 */

const DEFAULT_RING_CAPACITY = 200

const BEARER_TOKEN_RE = /(\bBearer\s+)[^\s"',;]+/giu
const X_MCP_TOKEN_RE = /(\bX-MCP-Token\s*[:=]\s*)[^\s"',;]+/giu
const QUERY_SECRET_RE =
  /([?&](?:token|access_token|api_key|apikey|secret|client_secret|auth|password|sig)=)[^&\s"']+/giu
const ENC_V1_BLOB_RE = /\benc:v1:[A-Za-z0-9+/=_.:-]+/gu
const KNOWN_TOKEN_PREFIX_RE =
  /\b(?:sk-[A-Za-z0-9_-]{4,}|sge_[A-Za-z0-9_-]{3,}|mn_(?:live|test)_[A-Za-z0-9_-]{3,}|ghp_[A-Za-z0-9]{8,}|xox[baprs]-[A-Za-z0-9-]{8,})\S*/gu

export interface RedactingRingLoggerOptions {
  readonly capacity?: number
  readonly knownSecrets?: readonly string[]
}

export interface RedactingRingLogger {
  readonly capacity: number
  append(line: string): string
  registerSecret(secret: string): void
  lines(): readonly string[]
  clear(): void
}

function expandSecretVariants(secrets: Iterable<string>): readonly string[] {
  const variants = new Set<string>()
  for (const raw of secrets) {
    if (typeof raw !== 'string') continue
    const trimmed = raw.trim()
    if (trimmed.length < 4) continue
    variants.add(trimmed)
    const encoded = encodeURIComponent(trimmed)
    if (encoded.length >= 4) {
      variants.add(encoded)
    }
  }
  return [...variants].sort((a, b) => b.length - a.length)
}

export function redactLogLine(line: string, sortedVariants: readonly string[] = []): string {
  let out = line
  for (const secret of sortedVariants) {
    out = out.replaceAll(secret, '[REDACTED]')
  }
  out = out.replace(BEARER_TOKEN_RE, '$1[REDACTED]')
  out = out.replace(X_MCP_TOKEN_RE, '$1[REDACTED]')
  out = out.replace(QUERY_SECRET_RE, '$1[REDACTED]')
  out = out.replace(ENC_V1_BLOB_RE, '[REDACTED]')
  out = out.replace(KNOWN_TOKEN_PREFIX_RE, '[REDACTED]')
  return out
}

export function createRedactingRingLogger(options?: RedactingRingLoggerOptions): RedactingRingLogger {
  const rawCap = options?.capacity ?? DEFAULT_RING_CAPACITY
  const capacity = Number.isFinite(rawCap) && rawCap >= 1 ? Math.trunc(rawCap) : DEFAULT_RING_CAPACITY
  const rawSecrets = new Set<string>()
  let sortedVariants: readonly string[] = []
  const ring: string[] = []

  const rebuildVariants = (): void => {
    sortedVariants = expandSecretVariants(rawSecrets)
  }

  if (options?.knownSecrets !== undefined) {
    for (const secret of options.knownSecrets) {
      if (typeof secret === 'string' && secret.trim().length >= 4) {
        rawSecrets.add(secret.trim())
      }
    }
    rebuildVariants()
  }

  return {
    capacity,

    append(line) {
      const scrubbed = redactLogLine(String(line), sortedVariants)
      ring.push(scrubbed)
      while (ring.length > capacity) {
        ring.shift()
      }
      return scrubbed
    },

    registerSecret(secret) {
      if (typeof secret !== 'string' || secret.trim().length < 4) return
      const trimmed = secret.trim()
      if (rawSecrets.has(trimmed)) return
      rawSecrets.add(trimmed)
      rebuildVariants()
      for (let idx = 0; idx < ring.length; idx += 1) {
        ring[idx] = redactLogLine(ring[idx]!, sortedVariants)
      }
    },

    lines() {
      return [...ring]
    },

    clear() {
      ring.length = 0
    },
  }
}
