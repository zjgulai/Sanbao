import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export const REMOTE_APPROVAL_TTL_MS = 15 * 60_000
export const REMOTE_APPROVAL_INVALID_CODE = 'ERR_APPROVAL_TOKEN_REPLAYED_OR_INVALID'
export interface RemoteApprovalBinding {
  readonly channelId: string
  readonly principalId: string
  readonly matterId: string
  readonly requestId: string
  readonly fingerprint: string
}
export interface RemoteApprovalTokenRecord {
  readonly binding: RemoteApprovalBinding
  readonly expiresAtMs: number
}

function validBinding(binding: RemoteApprovalBinding): boolean {
  return Object.values(binding).every(v => typeof v === 'string' && v.length > 0 && v.length <= 256 && !/[\u0000-\u001f]/u.test(v))
}
function constantTextEquals(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.byteLength === y.byteLength && timingSafeEqual(x, y)
}

/** Memory-bound to this boot. Tokens contain no credential or raw principal identifier. */
export function createRemoteApprovalTokenStore(options?: { readonly nowMs?: () => number; readonly secretKey?: Buffer }) {
  const key = options?.secretKey ?? randomBytes(32)
  if (key.byteLength < 32) throw new Error('remote-approval-key-too-short')
  const now = options?.nowMs ?? Date.now
  const records = new Map<string, RemoteApprovalTokenRecord>()
  const signature = (nonce: string) => createHmac('sha256', key).update(`sage-remote-approval-v1\n${nonce}`).digest('base64url')
  const prune = () => { for (const [token, record] of records) if (record.expiresAtMs <= now()) records.delete(token) }
  const lookup = (token: string, channelId: string, principalId: string): RemoteApprovalTokenRecord | null => {
    prune()
    if (token.length > 256 || !/^[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}$/u.test(token)) return null
    const [nonce, sig] = token.split('.')
    if (!nonce || !sig || !constantTextEquals(sig, signature(nonce))) return null
    const record = records.get(token)
    if (!record || record.binding.channelId !== channelId || record.binding.principalId !== principalId) return null
    return record
  }
  return {
    issue(binding: RemoteApprovalBinding): { readonly token: string; readonly expiresAtMs: number } | null {
      prune()
      if (!validBinding(binding) || records.size >= 256) return null
      const nonce = randomBytes(24).toString('base64url')
      const token = `${nonce}.${signature(nonce)}`
      const expiresAtMs = now() + REMOTE_APPROVAL_TTL_MS
      records.set(token, { binding: Object.freeze({ ...binding }), expiresAtMs })
      return { token, expiresAtMs }
    },
    inspect: lookup,
    consume(token: string, channelId: string, principalId: string, fingerprint: string): RemoteApprovalTokenRecord | null {
      const record = lookup(token, channelId, principalId)
      if (!record || record.binding.fingerprint !== fingerprint) return null
      records.delete(token)
      return record
    },
    revokeMatter(matterId: string): void {
      for (const [token, record] of records) if (record.binding.matterId === matterId) records.delete(token)
    },
    clear(): void { records.clear() },
  }
}
