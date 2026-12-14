import { STORE_PARTITION_PREFIX, type PartitionDriverPort, type PartitionSessionHandle, type PartitionCookieRecord } from '../../src/main/commerce/store-partition-types.js'

/** Explicit test-only driver: per-partition maps, zero shared state, zero network. */
export function createIsolatedMemoryPartitionDriver(): PartitionDriverPort {
  const partitions = new Map<string, PartitionSessionHandle>()
  return (partitionName: string): PartitionSessionHandle => {
    if (!partitionName.startsWith(STORE_PARTITION_PREFIX)) {
      throw new Error(`unsafe seller store partition: ${partitionName}`)
    }
    const existing = partitions.get(partitionName)
    if (existing !== undefined) return existing
    const cookies = new Map<string, PartitionCookieRecord>()
    const storageByOrigin = new Map<string, Map<string, string>>()
    let appliedProxy: { readonly proxyRules: string; readonly proxyBypassRules: string } | null = null
    const handle: PartitionSessionHandle = {
      partitionName,
      async setCookie(cookie) {
        const parsed = new URL(cookie.url)
        const domain = (cookie.domain ?? parsed.hostname).toLowerCase()
        const path = cookie.path ?? '/'
        const rec: PartitionCookieRecord = {
          name: cookie.name,
          value: cookie.value,
          domain,
          path,
          secure: cookie.secure ?? parsed.protocol === 'https:',
          httpOnly: cookie.httpOnly ?? true,
        }
        cookies.set(`${domain}|${path}|${cookie.name}`, rec)
      },
      async getCookies(filter) {
        const hostFilter = filter?.url !== undefined
          ? new URL(filter.url).hostname.toLowerCase()
          : filter?.domain?.toLowerCase()
        return [...cookies.values()].filter((c) => {
          if (hostFilter !== undefined && c.domain !== hostFilter) {
            if (!hostFilter.endsWith(`.${c.domain.replace(/^\./u, '')}`)) return false
          }
          if (filter?.name !== undefined && c.name !== filter.name) return false
          return true
        })
      },
      async setStorageItem(origin, key, value) {
        let map = storageByOrigin.get(origin)
        if (map === undefined) { map = new Map(); storageByOrigin.set(origin, map) }
        map.set(key, value)
      },
      async getStorageItem(origin, key) {
        return storageByOrigin.get(origin)?.get(key) ?? null
      },
      async clearStorageData() {
        cookies.clear()
        storageByOrigin.clear()
      },
      async setProxy(config) {
        appliedProxy = { proxyRules: config.proxyRules, proxyBypassRules: config.proxyBypassRules }
      },
      getAppliedProxy: () => appliedProxy,
    }
    partitions.set(partitionName, handle)
    return handle
  }
}
