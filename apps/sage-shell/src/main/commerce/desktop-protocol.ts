/**
 * Wave S2-Desktop (ADR-0705): single protocol negotiation source for all desktop cloud clients.
 *
 * Version floor is owned by `packaging-sage/product.json` (the packaged runtime's
 * `app-runtime/package.json` is stamped from it). An explicit `app.getVersion()` override is
 * accepted only when it satisfies the >= 0.2.11 protocol floor so a dev shell package version
 * can never negotiate below the backend floor.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isRecord } from '../../base/record.js'

export const CURRENT_SAGE_CONTRACT_EPOCH = '1.4' as const
export const OIDC_ID_TOKEN_HEADER = 'X-Sage-Oidc-Id-Token' as const
const MINIMUM_DESKTOP_VERSION: readonly [number, number, number] = [0, 2, 11]
const FALLBACK_DESKTOP_VERSION = MINIMUM_DESKTOP_VERSION.join('.')

function parseSemver(raw: unknown): readonly [number, number, number] | null {
  if (typeof raw !== 'string') return null
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/u.exec(raw.trim())
  if (match === null) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function atLeastMinimum(version: readonly [number, number, number]): boolean {
  const [major, minor, patch] = version
  const [minMajor, minMinor, minPatch] = MINIMUM_DESKTOP_VERSION
  if (major !== minMajor) return major > minMajor
  if (minor !== minMinor) return minor > minMinor
  return patch >= minPatch
}

function readManifestVersion(path: string): string | null {
  if (!existsSync(path)) return null
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { readonly version?: unknown }
    return typeof parsed.version === 'string' ? parsed.version : null
  } catch {
    return null
  }
}

let cachedDefaultVersion: string | null = null

export function resolveDefaultDesktopVersionFrom(
  manifestVersions: readonly (string | null | undefined)[],
): string {
  for (const candidate of manifestVersions) {
    if (typeof candidate !== 'string') continue
    const parsed = parseSemver(candidate)
    if (parsed !== null && atLeastMinimum(parsed)) return candidate
  }
  return FALLBACK_DESKTOP_VERSION
}

function resolveDefaultDesktopVersion(): string {
  if (cachedDefaultVersion !== null) return cachedDefaultVersion
  const moduleDir = dirname(fileURLToPath(import.meta.url))
  // Packaged `app-runtime/package.json` is stamped from `packaging-sage/product.json` by
  // writeRuntimePackage; in a dev checkout `apps/sage-shell/package.json` is below the
  // protocol floor and is rejected before `product.json` is read.
  const candidates = [
    readManifestVersion(join(moduleDir, '..', '..', '..', 'package.json')),
    readManifestVersion(join(moduleDir, '..', '..', '..', '..', '..', 'packaging-sage', 'product.json')),
  ]
  cachedDefaultVersion = resolveDefaultDesktopVersionFrom(candidates)
  return cachedDefaultVersion
}

export function resolveSageDesktopVersion(override?: string | null): string {
  if (typeof override === 'string' && override.trim() !== '') {
    const candidate = override.trim()
    const parsed = parseSemver(candidate)
    if (parsed !== null && atLeastMinimum(parsed)) return candidate
  }
  return resolveDefaultDesktopVersion()
}

export function protocolNegotiationHeaders(desktopVersion?: string | null): Record<string, string> {
  return {
    'X-Sage-Desktop-Version': resolveSageDesktopVersion(desktopVersion),
    'X-Sage-Contract-Epoch': CURRENT_SAGE_CONTRACT_EPOCH,
  }
}

export function classifyDesktopHttpRefusalCode(
  status: number,
  body: unknown,
  opts?: { readonly allowBareCode?: boolean },
): string {
  if (isRecord(body)) {
    if (isRecord(body.error) && typeof body.error.code === 'string' && body.error.code !== '') return body.error.code
    if ((opts?.allowBareCode === true || body.state === 'refused') && typeof body.code === 'string' && body.code !== '') {
      return body.code
    }
  }
  if (status >= 500 || status === 429) return `store-http-${String(status)}`
  if (status === 401) return 'desktop-bearer-required'
  if (status === 426) return 'UPGRADE_REQUIRED'
  return 'cloud-response-invalid'
}
