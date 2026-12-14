/** W4 partition contract. Production uses Electron; the explicit memory driver lives in tests. */
export const STORE_PARTITION_PREFIX = 'persist:sage_store_' as const

export interface PartitionCookieInput {
  readonly url: string
  readonly name: string
  readonly value: string
  readonly domain?: string | undefined
  readonly path?: string | undefined
  readonly secure?: boolean | undefined
  readonly httpOnly?: boolean | undefined
}

export interface PartitionCookieRecord {
  readonly name: string
  readonly value: string
  readonly domain: string
  readonly path: string
  readonly secure: boolean
  readonly httpOnly: boolean
}

export interface PartitionSessionHandle {
  readonly partitionName: string
  setCookie(cookie: PartitionCookieInput): Promise<void>
  getCookies(filter?: { readonly url?: string; readonly domain?: string; readonly name?: string }): Promise<readonly PartitionCookieRecord[]>
  setStorageItem(origin: string, key: string, value: string): Promise<void>
  getStorageItem(origin: string, key: string): Promise<string | null>
  clearStorageData(): Promise<void>
  closeAllConnections?(): Promise<void>
  resolveProxy?(url: string): Promise<string>
  /** Applies a Chromium proxy configuration to THIS partition only — never `process.env`. */
  setProxy(config: { readonly proxyRules: string; readonly proxyBypassRules: string }): Promise<void>
  getAppliedProxy(): { readonly proxyRules: string; readonly proxyBypassRules: string } | null
}

export type PartitionDriverPort = (partitionName: string) => PartitionSessionHandle

