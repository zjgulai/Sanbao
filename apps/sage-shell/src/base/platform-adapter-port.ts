/**
 * DA-09 / DA-11 / SAGE-W5-03: the platform boundary port.
 *
 * The shipped target stays `macOS arm64` (`packaging-sage/product.json` is the single version
 * truth and is never edited here). Windows/Linux compatibility is expressed only as clean
 * descriptors behind this port — DPAPI/ACL secret storage, `win-resources.tar` unpacking, path
 * semantics — so no cross-platform branch enters the macOS shipping tree.
 */
export type SageShippedPlatform = 'darwin-arm64'
export type SageOptionalPlatform = 'win32-x64' | 'linux-x64'

export type PlatformSecretStoreKind = 'os-keychain' | 'dpapi' | 'libsecret-or-file'

export interface PlatformCapabilityDescriptor {
  readonly platform: SageShippedPlatform | SageOptionalPlatform
  readonly shipped: boolean
  readonly secretStore: PlatformSecretStoreKind
  readonly resourceUnpacker: 'absent' | 'win-resources-tar'
  readonly pathSeparator: '/' | '\\'
  readonly notes: string
}

export interface PlatformAdapterPort {
  readonly platform: SageShippedPlatform
  readonly secretStore: PlatformSecretStoreKind
  readonly pathSeparator: '/'
  /** True only on the shipped target; optional platforms describe and never activate here. */
  readonly isShipped: true
}

export const SHIPPED_PLATFORM_ADAPTER: PlatformAdapterPort = Object.freeze({
  platform: 'darwin-arm64',
  secretStore: 'os-keychain',
  pathSeparator: '/',
  isShipped: true,
})

/** Descriptors only — nothing in the macOS build branches on these. */
export const OPTIONAL_PLATFORM_DESCRIPTORS: readonly PlatformCapabilityDescriptor[] = Object.freeze([
  Object.freeze({
    platform: 'win32-x64', shipped: false, secretStore: 'dpapi', resourceUnpacker: 'win-resources-tar',
    pathSeparator: '\\', notes: 'DPAPI secret store + ACL + win-resources.tar unpacking; optional, not built here',
  }),
  Object.freeze({
    platform: 'linux-x64', shipped: false, secretStore: 'libsecret-or-file', resourceUnpacker: 'absent',
    pathSeparator: '/', notes: 'libsecret or constrained file store; optional, not built here',
  }),
])

export function isShippedPlatform(value: unknown): value is SageShippedPlatform {
  return value === 'darwin-arm64'
}

/** A descriptor never becomes an active adapter: only the shipped target has an adapter value. */
export function adapterForPlatform(value: unknown): PlatformAdapterPort | null {
  return isShippedPlatform(value) ? SHIPPED_PLATFORM_ADAPTER : null
}
