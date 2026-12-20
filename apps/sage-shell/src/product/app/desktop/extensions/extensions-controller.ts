/** P04 wave (2026-10-21): the renderer-side controller for `/.sage/extensions`.
 *
 * Read-only by construction: no install chain exists, so there is no save verb. The wire's
 * per-category state survives classification — "read: 0 installed" and "home absent" must
 * stay distinguishable all the way to the pane.
 */
import { SAGE_EXTENSIONS_CATALOG_PATH, SAGE_EXTENSIONS_INSTALL_PATH, SAGE_EXTENSIONS_PATH, type PluginCatalogItemView } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'
import { timeoutSignal } from '../client/client-request.js'

export type ExtensionsKind = 'plugins' | 'skills' | 'connectors' | 'agents'

export interface ExtensionsCategoryRead {
  readonly state: 'read' | 'unavailable'
  readonly count: number | null
  readonly code: string | null
  /** The entries the wire actually sent. Dropping them here is why the plugins pane could only
   *  ever render "暂无已安装扩展": the count survived but there was nothing to list. */
  readonly items: readonly ExtensionEntryView[]
}

export interface ExtensionEntryView {
  readonly id: string
  readonly displayName: string
  readonly version: string
  readonly origin: 'user' | 'local-upload'
  readonly extensionPoints?: readonly string[]
  readonly declaredSkills?: readonly string[]
  readonly declaredConnectors?: readonly string[]
  readonly declaredTools?: readonly string[]
}

/** T16 (ADR-0477): one live Loader entry the host pluginManager reported — mount evidence
 *  for preinstalled cards, never an install claim. */
export interface PluginRuntimeEntryView {
  readonly entryId: string
  readonly moduleName: string
  readonly enabled: boolean
  readonly fiberPhase: string | null
  readonly patchId: string | null
  readonly readOnlyReason: string | null
}

export type ExtensionsRuntimeRead =
  | { readonly state: 'read', readonly entries: readonly PluginRuntimeEntryView[] }
  | { readonly state: 'unavailable', readonly code: string }

export type ExtensionsRead =
  | {
      readonly kind: 'read'
      readonly capturedAt: string
      readonly categories: Readonly<Record<ExtensionsKind, ExtensionsCategoryRead>>
      readonly runtime: ExtensionsRuntimeRead
    }
  | { readonly kind: 'unavailable'; readonly code: 'extensions-store-unavailable' | null }

export interface ExtensionsControllerSnapshot {
  readonly read: ExtensionsRead
  readonly lastRead?: Extract<ExtensionsRead, { readonly kind: 'read' }> | null
  readonly refreshFailed?: boolean
  readonly refreshErrorCode?: string | null
}

export interface ExtensionsController {
  readonly snapshot: () => ExtensionsControllerSnapshot
  readonly subscribe: (listener: (snapshot: ExtensionsControllerSnapshot) => void) => () => void
  readonly refresh: () => Promise<ExtensionsRead>
}

type ExtensionsFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

const EXTENSION_KINDS: readonly ExtensionsKind[] = ['plugins', 'skills', 'connectors', 'agents']

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index])
}

function optionalStringList(value: unknown): readonly string[] | undefined | null {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length > 32) return null
  if (value.some((item) => typeof item !== 'string' || item.trim() === '' || item.length > 120)) return null
  return value
}

function classifyCategory(input: unknown): ExtensionsCategoryRead | null {
  if (!isRecord(input)) return null
  if (input.state === 'read') {
    if (!hasExactKeys(input, ['items', 'state']) || !Array.isArray(input.items)) return null
    const items: ExtensionEntryView[] = []
    for (const raw of input.items) {
      const allowed = ['displayName', 'id', 'origin', 'version', 'extensionPoints', 'declaredSkills', 'declaredConnectors', 'declaredTools']
      if (!isRecord(raw) || !Object.keys(raw).every((key) => allowed.includes(key))) return null
      if (typeof raw.id !== 'string' || raw.id === ''
        || typeof raw.displayName !== 'string' || raw.displayName === ''
        || typeof raw.version !== 'string' || raw.version === ''
        || (raw.origin !== 'user' && raw.origin !== 'local-upload')) return null
      const extensionPoints = optionalStringList(raw.extensionPoints)
      const declaredSkills = optionalStringList(raw.declaredSkills)
      const declaredConnectors = optionalStringList(raw.declaredConnectors)
      const declaredTools = optionalStringList(raw.declaredTools)
      if (extensionPoints === null || declaredSkills === null || declaredConnectors === null || declaredTools === null) return null
      items.push({
        id: raw.id, displayName: raw.displayName, version: raw.version, origin: raw.origin,
        ...(extensionPoints === undefined ? {} : { extensionPoints }),
        ...(declaredSkills === undefined ? {} : { declaredSkills }),
        ...(declaredConnectors === undefined ? {} : { declaredConnectors }),
        ...(declaredTools === undefined ? {} : { declaredTools }),
      })
    }
    return { state: 'read', count: items.length, code: null, items }
  }
  if (input.state === 'unavailable') {
    if (!hasExactKeys(input, ['code', 'state']) || typeof input.code !== 'string' || input.code === '') return null
    return { state: 'unavailable', count: null, code: input.code, items: [] }
  }
  return null
}

function classifyRuntimeFold(input: unknown): ExtensionsRuntimeRead | null {
  if (!isRecord(input)) return null
  if (input.state === 'unavailable') {
    return hasExactKeys(input, ['code', 'state']) && typeof input.code === 'string' && input.code !== ''
      ? { state: 'unavailable', code: input.code }
      : null
  }
  if (input.state !== 'read' || !hasExactKeys(input, ['entries', 'state']) || !Array.isArray(input.entries)) {
    return null
  }
  const entries: PluginRuntimeEntryView[] = []
  for (const raw of input.entries) {
    if (!isRecord(raw) || !hasExactKeys(raw, ['enabled', 'entryId', 'fiberPhase', 'moduleName', 'patchId', 'readOnlyReason'])) return null
    if (typeof raw.entryId !== 'string' || raw.entryId === ''
      || typeof raw.moduleName !== 'string' || raw.moduleName === ''
      || typeof raw.enabled !== 'boolean'
      || (raw.fiberPhase !== null && typeof raw.fiberPhase !== 'string')
      || (raw.patchId !== null && typeof raw.patchId !== 'string')
      || (raw.readOnlyReason !== null && typeof raw.readOnlyReason !== 'string')) return null
    entries.push({
      entryId: raw.entryId,
      moduleName: raw.moduleName,
      enabled: raw.enabled,
      fiberPhase: raw.fiberPhase,
      patchId: raw.patchId,
      readOnlyReason: raw.readOnlyReason })
  }
  return { state: 'read', entries }
}

/** Parse the closed GET DTO: the four per-category states survive exactly as classified. */
export function classifyExtensionsRead(input: unknown): ExtensionsRead {
  if (!isRecord(input)) return { kind: 'unavailable', code: null }
  if (hasExactKeys(input, ['code', 'correlation', 'retryable', 'stage'])
    && input.code === 'extensions-store-unavailable'
    && input.stage === 'local-system'
    && input.retryable === true
    && typeof input.correlation === 'string'
    && input.correlation.length > 0) {
    return { kind: 'unavailable', code: 'extensions-store-unavailable' }
  }
  if (!hasExactKeys(input, ['capturedAt', 'entries', 'runtime', 'state']) || input.state !== 'read') {
    return { kind: 'unavailable', code: null }
  }
  if (typeof input.capturedAt !== 'string') return { kind: 'unavailable', code: null }
  const entries = input.entries
  if (!isRecord(entries) || !hasExactKeys(entries, ['agents', 'connectors', 'plugins', 'skills'])) {
    return { kind: 'unavailable', code: null }
  }
  const categories = {} as Record<ExtensionsKind, ExtensionsCategoryRead>
  for (const kind of EXTENSION_KINDS) {
    const category = classifyCategory(entries[kind])
    if (category === null) return { kind: 'unavailable', code: null }
    categories[kind] = category
  }
  const runtime = classifyRuntimeFold(input.runtime)
  if (runtime === null) return { kind: 'unavailable', code: null }
  return { kind: 'read', capturedAt: input.capturedAt, categories, runtime }
}

export async function readExtensions(
  fetcher: ExtensionsFetch = fetch,
  createSignal: () => AbortSignal = timeoutSignal,
): Promise<ExtensionsRead> {
  try {
    const response = await fetcher(SAGE_EXTENSIONS_PATH, {
      method: 'GET',
      cache: 'no-store',
      signal: createSignal() })
    if (!response.ok) return { kind: 'unavailable', code: null }
    return classifyExtensionsRead(await response.json())
  } catch {
    return { kind: 'unavailable', code: null }
  }
}

/** T16 (ADR-0477): the renderer-side read for `/.sage/extensions/catalog`. The wire is
 *  query-driven rather than a subscribed snapshot, so this stays a plain function. */
export type PluginCatalogReadResult =
  | {
      readonly kind: 'read'
      readonly capturedAt: string
      readonly total: number
      readonly items: readonly PluginCatalogItemView[]
    }
  | { readonly kind: 'unavailable', readonly code: string | null }

function isNullableText(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function classifyCatalogItem(raw: unknown): PluginCatalogItemView | null {
  if (!isRecord(raw)) return null
  if (!hasExactKeys(raw, ['category', 'description', 'enginesDsh', 'homepage', 'name', 'peerStatus', 'publishedAt', 'repository', 'title', 'version'])) return null
  if (typeof raw.name !== 'string' || raw.name === '' || typeof raw.title !== 'string' || raw.title === '') return null
  if (raw.peerStatus !== 'ok' && raw.peerStatus !== 'incompatible' && raw.peerStatus !== 'unknown') return null
  if (!isNullableText(raw.description) || !isNullableText(raw.version) || !isNullableText(raw.category)
    || !isNullableText(raw.enginesDsh) || !isNullableText(raw.publishedAt)
    || !isNullableText(raw.homepage) || !isNullableText(raw.repository)) return null
  return {
    name: raw.name,
    title: raw.title,
    description: raw.description,
    version: raw.version,
    category: raw.category,
    enginesDsh: raw.enginesDsh,
    peerStatus: raw.peerStatus,
    publishedAt: raw.publishedAt,
    homepage: raw.homepage,
    repository: raw.repository }
}

/** Parse the closed catalog DTO: a read stays a read, every denial keeps its code. */
export function classifyPluginCatalogRead(input: unknown): PluginCatalogReadResult {
  if (!isRecord(input)) return { kind: 'unavailable', code: null }
  if (hasExactKeys(input, ['code', 'correlation', 'retryable', 'stage'])
    && typeof input.code === 'string' && input.code !== ''
    && input.stage === 'local-system'
    && typeof input.retryable === 'boolean'
    && typeof input.correlation === 'string'
    && input.correlation.length > 0) {
    return { kind: 'unavailable', code: input.code }
  }
  if (!hasExactKeys(input, ['capturedAt', 'items', 'query', 'state', 'total']) || input.state !== 'read') {
    return { kind: 'unavailable', code: null }
  }
  if (typeof input.capturedAt !== 'string' || typeof input.query !== 'string'
    || typeof input.total !== 'number' || !Number.isInteger(input.total) || input.total < 0
    || !Array.isArray(input.items)) {
    return { kind: 'unavailable', code: null }
  }
  const items: PluginCatalogItemView[] = []
  for (const raw of input.items) {
    const item = classifyCatalogItem(raw)
    if (item === null) return { kind: 'unavailable', code: null }
    items.push(item)
  }
  return { kind: 'read', capturedAt: input.capturedAt, total: input.total, items }
}

export async function readPluginCatalog(
  request: { readonly query: string, readonly limit: number },
  fetcher: ExtensionsFetch = fetch,
  createSignal: () => AbortSignal = timeoutSignal,
): Promise<PluginCatalogReadResult> {
  try {
    const params = new URLSearchParams()
    if (request.query !== '') params.set('q', request.query)
    params.set('limit', String(request.limit))
    const response = await fetcher(`${SAGE_EXTENSIONS_CATALOG_PATH}?${params.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: createSignal() })
    if (!response.ok) return { kind: 'unavailable', code: null }
    return classifyPluginCatalogRead(await response.json())
  } catch {
    return { kind: 'unavailable', code: null }
  }
}

/* ------------------------------------------------------------------ */
/* T17 (ADR-0486): the generational plugin install seam. The renderer   */
/* never claims a mounted plugin — `installed` means the new generation */
/* activated and the plugin becomes effective on relaunch only.         */
/* ------------------------------------------------------------------ */

export type { PluginInstallEntryView, PluginInstallJobView } from '../../../../appservice/contracts.js'
import type { PluginInstallEntryView, PluginInstallJobView } from '../../../../appservice/contracts.js'

export type PluginInstallStatusRead =
  | { readonly kind: 'read', readonly job: PluginInstallJobView | null, readonly installs: readonly PluginInstallEntryView[] }
  | { readonly kind: 'unavailable', readonly code: string | null }

export type PluginInstallWriteResult =
  | { readonly kind: 'accepted', readonly job: PluginInstallJobView }
  | { readonly kind: 'refused', readonly code: string }
  | { readonly kind: 'unavailable', readonly code: string | null }

function classifyInstallJob(raw: unknown): PluginInstallJobView | null {
  if (!isRecord(raw) || !hasExactKeys(raw, ['artifactSetDigest', 'code', 'detail', 'finishedAt', 'generation', 'id', 'mountId', 'name', 'pairDrift', 'phase', 'spec', 'startedAt'])) return null
  if (typeof raw.id !== 'string' || raw.id === '' || typeof raw.name !== 'string' || raw.name === ''
    || typeof raw.spec !== 'string' || typeof raw.mountId !== 'string' || raw.mountId === ''
    || typeof raw.startedAt !== 'string' || raw.startedAt === '') return null
  if (raw.phase !== 'running' && raw.phase !== 'installed' && raw.phase !== 'failed') return null
  if (!isNullableText(raw.finishedAt) || !isNullableText(raw.generation)
    || !isNullableText(raw.code) || !isNullableText(raw.detail)
    || !isNullableText(raw.artifactSetDigest)) return null
  if (raw.pairDrift !== null && typeof raw.pairDrift !== 'boolean') return null
  return {
    id: raw.id, name: raw.name, spec: raw.spec, mountId: raw.mountId,
    phase: raw.phase, startedAt: raw.startedAt, finishedAt: raw.finishedAt,
    generation: raw.generation, code: raw.code, detail: raw.detail,
    artifactSetDigest: raw.artifactSetDigest, pairDrift: raw.pairDrift }
}

function classifyInstallEntry(raw: unknown): PluginInstallEntryView | null {
  if (!isRecord(raw) || !hasExactKeys(raw, ['mountDeclared', 'mountId', 'name', 'requestedAt', 'spec', 'state'])) return null
  if (typeof raw.name !== 'string' || raw.name === '' || typeof raw.spec !== 'string'
    || typeof raw.mountId !== 'string' || raw.mountId === ''
    || typeof raw.requestedAt !== 'string' || raw.requestedAt === ''
    || (raw.state !== 'installed' && raw.state !== 'staged')
    || typeof raw.mountDeclared !== 'boolean') return null
  return {
    name: raw.name, spec: raw.spec, mountId: raw.mountId,
    requestedAt: raw.requestedAt, state: raw.state, mountDeclared: raw.mountDeclared }
}

/** Parse the closed GET DTO: a read keeps job + installs verbatim, every denial keeps its code. */
export function classifyPluginInstallStatus(input: unknown): PluginInstallStatusRead {
  if (!isRecord(input)) return { kind: 'unavailable', code: null }
  if (hasExactKeys(input, ['code', 'correlation', 'retryable', 'stage'])
    && typeof input.code === 'string' && input.code !== '') {
    return { kind: 'unavailable', code: input.code }
  }
  if (!hasExactKeys(input, ['installs', 'job', 'state']) || input.state !== 'read'
    || !Array.isArray(input.installs)) {
    return { kind: 'unavailable', code: null }
  }
  if (input.job !== null) {
    const job = classifyInstallJob(input.job)
    if (job === null) return { kind: 'unavailable', code: null }
    const installs: PluginInstallEntryView[] = []
    for (const raw of input.installs) {
      const entry = classifyInstallEntry(raw)
      if (entry === null) return { kind: 'unavailable', code: null }
      installs.push(entry)
    }
    return { kind: 'read', job, installs }
  }
  const installs: PluginInstallEntryView[] = []
  for (const raw of input.installs) {
    const entry = classifyInstallEntry(raw)
    if (entry === null) return { kind: 'unavailable', code: null }
    installs.push(entry)
  }
  return { kind: 'read', job: null, installs }
}

export async function readPluginInstallStatus(
  fetcher: ExtensionsFetch = fetch,
  createSignal: () => AbortSignal = timeoutSignal,
): Promise<PluginInstallStatusRead> {
  try {
    const response = await fetcher(SAGE_EXTENSIONS_INSTALL_PATH, {
      method: 'GET',
      cache: 'no-store',
      signal: createSignal() })
    if (!response.ok) return { kind: 'unavailable', code: null }
    return classifyPluginInstallStatus(await response.json())
  } catch {
    return { kind: 'unavailable', code: null }
  }
}

/** Parse the closed POST DTO: accepted carries the running job; refusals and
 *  denials each keep their own code. */
export function classifyPluginInstallWrite(input: unknown): PluginInstallWriteResult {
  if (!isRecord(input)) return { kind: 'unavailable', code: null }
  if (hasExactKeys(input, ['job', 'state']) && input.state === 'accepted') {
    const job = classifyInstallJob(input.job)
    return job === null ? { kind: 'unavailable', code: null } : { kind: 'accepted', job }
  }
  if (hasExactKeys(input, ['code', 'state']) && input.state === 'refused'
    && typeof input.code === 'string' && input.code !== '') {
    return { kind: 'refused', code: input.code }
  }
  if (hasExactKeys(input, ['code', 'state']) && input.state === 'unavailable'
    && typeof input.code === 'string' && input.code !== '') {
    return { kind: 'unavailable', code: input.code }
  }
  if (hasExactKeys(input, ['code', 'correlation', 'retryable', 'stage'])
    && typeof input.code === 'string' && input.code !== '') {
    return { kind: 'unavailable', code: input.code }
  }
  return { kind: 'unavailable', code: null }
}

export async function requestPluginInstall(
  request: { readonly name: string, readonly spec: string, readonly mountId: string, readonly peerRange?: string | null },
  fetcher: ExtensionsFetch = fetch,
  createSignal: () => AbortSignal = timeoutSignal,
): Promise<PluginInstallWriteResult> {
  try {
    const response = await fetcher(SAGE_EXTENSIONS_INSTALL_PATH, {
      method: 'POST',
      cache: 'no-store',
      signal: createSignal(),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: request.name,
        spec: request.spec,
        mountId: request.mountId,
        ...(request.peerRange === undefined ? {} : { peerRange: request.peerRange }) }) })
    if (!response.ok) return { kind: 'unavailable', code: null }
    return classifyPluginInstallWrite(await response.json())
  } catch {
    return { kind: 'unavailable', code: null }
  }
}

export function createExtensionsController(options: {
  readonly fetcher?: ExtensionsFetch
  readonly createSignal?: () => AbortSignal
} = {}): ExtensionsController {
  const fetcher = options.fetcher ?? fetch
  const createSignal = options.createSignal ?? timeoutSignal
  const listeners = new Set<(snapshot: ExtensionsControllerSnapshot) => void>()
  let current: ExtensionsControllerSnapshot = { read: { kind: 'unavailable', code: null }, lastRead: null, refreshFailed: false, refreshErrorCode: null }
  let lastRead: Extract<ExtensionsRead, { readonly kind: 'read' }> | null = null
  let tail: Promise<void> = Promise.resolve()

  const publish = (snapshot: ExtensionsControllerSnapshot): void => {
    current = snapshot
    for (const listener of listeners) listener(snapshot)
  }
  const enqueue = <Result>(operation: () => Promise<Result>): Promise<Result> => {
    const result = tail.then(operation, operation)
    tail = result.then(() => undefined, () => undefined)
    return result
  }

  return {
    snapshot: () => current,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    refresh: () => enqueue(async (): Promise<ExtensionsRead> => {
      const read = await readExtensions(fetcher, createSignal)
      if (read.kind === 'read') {
        lastRead = read
        publish({ read, lastRead, refreshFailed: false, refreshErrorCode: null })
      } else {
        publish({
          read,
          lastRead,
          refreshFailed: lastRead !== null,
          refreshErrorCode: lastRead !== null ? (read.code ?? 'extensions-store-unavailable') : null,
        })
      }
      return read
    }) }
}
