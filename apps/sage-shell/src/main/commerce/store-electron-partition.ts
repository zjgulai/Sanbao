/** W4 production partition driver. Session state belongs to Chromium, not an in-memory mirror. */
import { session } from 'electron'
import type { Session, WebContents } from 'electron'
import { STORE_PARTITION_PREFIX, type PartitionDriverPort, type PartitionSessionHandle } from './store-partition-types.js'

export interface ElectronStorePartitionHandle extends PartitionSessionHandle {
  readonly electronSession: Session
  bindWebContents(contents: WebContents): void
}

export function createElectronPartitionDriver(): (name: string) => ElectronStorePartitionHandle {
  const handles = new Map<string, ElectronStorePartitionHandle>()
  return (partitionName) => {
    if (!/^persist:sage_store_[a-z0-9_-]{1,48}$/u.test(partitionName)) throw new Error('ERR_STORE_PARTITION_INVALID')
    const known = handles.get(partitionName)
    if (known !== undefined) return known
    const ses = session.fromPartition(partitionName)
    let contents: WebContents | null = null
    let appliedProxy: { readonly proxyRules: string; readonly proxyBypassRules: string } | null = null
    const storageContents = (origin: string): WebContents => {
      if (contents === null || contents.isDestroyed() || contents.session !== ses
        || new URL(contents.getURL()).origin !== new URL(origin).origin) throw new Error('ERR_STORE_STORAGE_CONTEXT_UNAVAILABLE')
      return contents
    }
    const handle: ElectronStorePartitionHandle = {
      partitionName,
      electronSession: ses,
      bindWebContents(next) {
        if (next.session !== ses) throw new Error('ERR_STORE_PARTITION_MISMATCH')
        contents = next
      },
      setCookie: (cookie) => ses.cookies.set({
        url: cookie.url, name: cookie.name, value: cookie.value,
        ...(cookie.domain === undefined ? {} : { domain: cookie.domain }),
        ...(cookie.path === undefined ? {} : { path: cookie.path }),
        ...(cookie.secure === undefined ? {} : { secure: cookie.secure }),
        ...(cookie.httpOnly === undefined ? {} : { httpOnly: cookie.httpOnly }),
      }),
      getCookies: async (filter) => (await ses.cookies.get(filter ?? {})).map((row) => ({
        name: row.name, value: row.value, domain: row.domain ?? '', path: row.path ?? '/',
        secure: row.secure === true, httpOnly: row.httpOnly === true,
      })),
      async setStorageItem(origin, key, value) {
        await storageContents(origin).executeJavaScript(`localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(value)})`)
      },
      async getStorageItem(origin, key) {
        const value: unknown = await storageContents(origin).executeJavaScript(`localStorage.getItem(${JSON.stringify(key)})`)
        return typeof value === 'string' ? value : null
      },
      clearStorageData: () => ses.clearStorageData(),
      closeAllConnections: () => ses.closeAllConnections(),
      resolveProxy: (url) => ses.resolveProxy(url),
      async setProxy(config) {
        // Electron resolves only after configuration is applied. Close pools to discard any
        // sockets established under an older configuration (Electron Session.setProxy docs).
        await ses.setProxy({ mode: 'fixed_servers', ...config })
        await ses.closeAllConnections()
        appliedProxy = { ...config }
      },
      getAppliedProxy: () => appliedProxy,
    }
    handles.set(partitionName, handle)
    return handle
  }
}

export function storePartitionSessionName(storeId: string): string {
  return `${STORE_PARTITION_PREFIX}${storeId}`
}

export const productionStorePartitionDriver: () => PartitionDriverPort = createElectronPartitionDriver
export { STORE_PARTITION_PREFIX }
