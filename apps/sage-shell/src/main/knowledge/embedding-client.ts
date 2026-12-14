/**
 * BC-09 (ADR-0633 D3): OpenAI-compatible embedding client & Hybrid RAG primitives.
 *
 * Zero native dependencies: Float32 vectors serialize cleanly to SQLite BLOBs and fuse with
 * SQLite FTS5 BM25 via Reciprocal Rank Fusion (`k = 60`). Circuit-breaker ensures offline or
 * misconfigured endpoints never block local BM25 recall.
 */

export interface EmbeddingClientConfig {
  readonly baseUrl: string
  readonly apiKey: string
  readonly model: string
  readonly timeoutMs?: number
  readonly cooldownMs?: number
  readonly fetchImpl?: typeof fetch
  readonly now?: () => number
}

export interface EmbeddingClient {
  readonly model: string
  embed(text: string): Promise<readonly number[] | null>
  isCircuitOpen(): boolean
}

const DEFAULT_TIMEOUT_MS = 10_000
const DEFAULT_COOLDOWN_MS = 30_000

export function packFloat32(vec: readonly number[]): Buffer {
  const arr = new Float32Array(vec.length)
  for (let i = 0; i < vec.length; i += 1) {
    arr[i] = Number.isFinite(vec[i]) ? vec[i]! : 0
  }
  return Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength)
}

export function unpackFloat32(buf: Uint8Array): Float32Array {
  if (buf.byteLength === 0 || buf.byteLength % 4 !== 0) return new Float32Array(0)
  if (buf.byteOffset % 4 === 0) {
    return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4)
  }
  const copy = new Uint8Array(buf.byteLength)
  copy.set(buf)
  return new Float32Array(copy.buffer)
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length)
  if (len === 0 || a.length !== b.length) return 0
  let dot = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < len; i += 1) {
    const x = a[i]!
    const y = b[i]!
    dot += x * y
    normA += x * x
    normB += y * y
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB)
  return denom > 0 ? dot / denom : 0
}

export function reciprocalRankFusion<T extends string>(
  rankedLists: readonly (readonly T[])[],
  k: number = 60,
): readonly { readonly id: T; readonly score: number }[] {
  const safeK = Math.max(1, k)
  const scores = new Map<T, number>()
  const firstSeen = new Map<T, number>()
  let seq = 0
  for (const list of rankedLists) {
    const seenInList = new Set<T>()
    for (let rank = 0; rank < list.length; rank += 1) {
      const id = list[rank]!
      if (seenInList.has(id)) continue
      seenInList.add(id)
      if (!firstSeen.has(id)) firstSeen.set(id, seq++)
      scores.set(id, (scores.get(id) ?? 0) + 1 / (safeK + rank + 1))
    }
  }
  return [...scores.entries()]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => (b.score - a.score) || ((firstSeen.get(a.id) ?? 0) - (firstSeen.get(b.id) ?? 0)))
}

export function createEmbeddingClient(config: EmbeddingClientConfig): EmbeddingClient {
  const base = config.baseUrl.replace(/\/+$/u, '')
  const endpoint = `${base}/embeddings`
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const cooldownMs = config.cooldownMs ?? DEFAULT_COOLDOWN_MS
  const fetchFn = config.fetchImpl ?? fetch
  const now = config.now ?? (() => Date.now())
  let circuitOpenUntil = 0

  return {
    model: config.model,
    isCircuitOpen() {
      return now() < circuitOpenUntil
    },
    async embed(text: string): Promise<readonly number[] | null> {
      const clean = text.trim()
      if (clean === '' || base === '' || config.model.trim() === '' || now() < circuitOpenUntil) {
        return null
      }
      try {
        const headers: Record<string, string> = { 'content-type': 'application/json' }
        if (config.apiKey.trim() !== '') {
          headers.authorization = `Bearer ${config.apiKey.trim()}`
        }
        const res = await fetchFn(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({ model: config.model, input: clean }),
          signal: AbortSignal.timeout(timeoutMs),
        })
        if (!res.ok) {
          circuitOpenUntil = now() + cooldownMs
          return null
        }
        const payload = (await res.json().catch(() => null)) as {
          readonly data?: ReadonlyArray<{ readonly embedding?: readonly number[] }>
        } | null
        const vec = payload?.data?.[0]?.embedding
        if (!Array.isArray(vec) || vec.length === 0 || vec.some((n) => typeof n !== 'number' || !Number.isFinite(n))) {
          circuitOpenUntil = now() + cooldownMs
          return null
        }
        circuitOpenUntil = 0
        return vec
      } catch {
        circuitOpenUntil = now() + cooldownMs
        return null
      }
    },
  }
}

const DEFAULT_EMBEDDING_MODEL = 'text-embedding-3-small'
let cachedRuntimeClientKey = ''
let cachedRuntimeClient: EmbeddingClient | null = null
let savedConfigFallbackProvider: ((sageRoot?: string) => { readonly baseUrl: string; readonly apiKey: string; readonly model: string } | null) | null = null

export function registerSavedEmbeddingFallback(
  provider: ((sageRoot?: string) => { readonly baseUrl: string; readonly apiKey: string; readonly model: string } | null) | null,
): void {
  savedConfigFallbackProvider = provider
  cachedRuntimeClientKey = ''
  cachedRuntimeClient = null
}

export function isAllowedEmbeddingBaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.username !== '' || parsed.password !== '') return false
    if (parsed.protocol === 'https:') return true
    if (parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')) {
      return true
    }
    return false
  } catch {
    return false
  }
}

export function resolveRuntimeEmbeddingClient(
  env: Readonly<Record<string, string | undefined>> = process.env,
  fetchImpl?: typeof fetch,
  sageRoot?: string,
): EmbeddingClient | null {
  const envBaseUrl = env.SAGE_EMBEDDING_BASE_URL?.trim() ?? ''
  let baseUrl = envBaseUrl
  let apiKey = env.SAGE_EMBEDDING_API_KEY?.trim() ?? ''
  let model = env.SAGE_EMBEDDING_MODEL?.trim() || DEFAULT_EMBEDDING_MODEL

  if (baseUrl === '' && savedConfigFallbackProvider !== null) {
    const fallback = savedConfigFallbackProvider(sageRoot)
    if (fallback !== null) {
      baseUrl = fallback.baseUrl.trim()
      if (apiKey === '') apiKey = fallback.apiKey.trim()
      if (fallback.model.trim() !== '') model = fallback.model.trim()
    }
  }

  if (baseUrl === '' || !isAllowedEmbeddingBaseUrl(baseUrl)) return null
  if (fetchImpl !== undefined) {
    return createEmbeddingClient({ baseUrl, apiKey, model, fetchImpl })
  }
  const cacheKey = `${baseUrl}\u001f${model}\u001f${apiKey}`
  if (cachedRuntimeClient !== null && cachedRuntimeClientKey === cacheKey) {
    return cachedRuntimeClient
  }
  cachedRuntimeClientKey = cacheKey
  cachedRuntimeClient = createEmbeddingClient({ baseUrl, apiKey, model })
  return cachedRuntimeClient
}
