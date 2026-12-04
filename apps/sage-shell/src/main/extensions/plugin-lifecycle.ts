/** PM11 (ADR-0534): plugin lifecycle decisions — the pure half of toggle /
 *  check-update / update / uninstall. The store in `plugin-install.ts` owns the
 *  durable writes and the generation transaction; this module owns the rules:
 *  which packages are read-only, which specs may hit the npm registry, what the
 *  packaged desired-dependency set looks like, and how a registry `latest`
 *  document becomes an update verdict. Everything here is electron-free. */

import { dshPeerOk, SAGE_DSH_PEER_VERSION } from '../../profile/dsh-peer-compat.js'
import { safeFetchJson, type MarketFetchImpl } from '../market/safe-fetch.js'
import { isRecord } from '../../base/record.js'

/** Packages a user must never toggle, update or uninstall through the market:
 *  the Tier-0 preinstalled set (their absence would silently downgrade the
 *  product) plus anything the seed manifest already owns. */
export const PLUGIN_READONLY_NAMES: ReadonlySet<string> = new Set([
  'dsh-plugin-seller-protocol',
  '@deepseek-ai/dsh-experimental-translator',
  '@deepseek-ai/dsh-office-kit',
  'dsh-skill-office',
  'sage-commerce-operators',
])

const NPM_NAME = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]{0,213}$/u
const EXACT_STABLE = /^\d+\.\d+\.\d+$/u

/** Only bare registry specs may be re-resolved against npm `latest`; git/file/
 *  tarball/github specs have no registry truth to compare against. */
export function isRegistrySpec(spec: string): boolean {
  return spec === 'latest' || EXACT_STABLE.test(spec) || /^[\^~>=<]/u.test(spec)
}

/** The packaged desired-dependency map: active manifest deps minus every name the
 *  PREVIOUS ledger carried, plus the CURRENT ledger entries verbatim. A name that
 *  survives in `base` but is claimed by the new ledger was already refused upstream;
 *  a ledger name absent from `active` is a fresh install and simply appears. */
export function computeDesiredDependencies(input: {
  readonly activeDependencies: Readonly<Record<string, string>>
  readonly retiredLedgerNames: ReadonlySet<string>
  readonly ledgerDependencies: Readonly<Record<string, string>>
}): Record<string, string> {
  const desired: Record<string, string> = {}
  for (const [name, spec] of Object.entries(input.activeDependencies)) {
    if (!input.retiredLedgerNames.has(name)) desired[name] = spec
  }
  for (const [name, spec] of Object.entries(input.ledgerDependencies)) {
    desired[name] = spec
  }
  return desired
}

export interface NpmLatestVerdict {
  readonly ok: boolean
  readonly version?: string
  /** `engines.dsh` range declared by the manifest, when present. */
  readonly dshRange?: string | null
  readonly deprecated?: boolean
  readonly code?: string
}

/** Read `https://registry.npmjs.org/<name>/latest` through the SSRF-guarded client.
 *  The registry origin is fixed — no catalog-supplied URL ever reaches this call. */
export async function fetchNpmLatest(
  name: string,
  options: { readonly fetchImpl?: MarketFetchImpl } = {},
): Promise<NpmLatestVerdict> {
  if (!NPM_NAME.test(name)) return { ok: false, code: 'plugin-name-invalid' }
  const encoded = name.startsWith('@') ? name.replace('/', '%2F') : name
  const fetched = await safeFetchJson(`https://registry.npmjs.org/${encoded}/latest`, {
    ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
  })
  if (!fetched.ok) return { ok: false, code: fetched.code }
  const manifest = fetched.data
  if (!isRecord(manifest) || typeof manifest.version !== 'string' || !EXACT_STABLE.test(manifest.version)) {
    return { ok: false, code: 'npm-manifest-invalid' }
  }
  const engines = isRecord(manifest.engines) ? manifest.engines.dsh : undefined
  return {
    ok: true,
    version: manifest.version,
    dshRange: typeof engines === 'string' ? engines : null,
    deprecated: typeof manifest.deprecated === 'string' && manifest.deprecated !== '',
  }
}

/** The update gate from PM11: registry spec only, exact stable non-prerelease
 *  `latest`, not deprecated, and `engines.dsh` (when declared) must satisfy the
 *  pinned `0.2.2-rc.5` peer semantics — the same judgment the install preview makes. */
export function updateVerdict(input: {
  readonly spec: string
  readonly latest: NpmLatestVerdict
  readonly installedVersion: string | null
}):
  | { readonly state: 'updatable'; readonly version: string }
  | { readonly state: 'current' }
  | { readonly state: 'refused'; readonly code: string } {
  if (!isRegistrySpec(input.spec)) return { state: 'refused', code: 'plugin-spec-not-registry' }
  if (!input.latest.ok || input.latest.version === undefined) {
    return { state: 'refused', code: input.latest.code ?? 'npm-latest-unavailable' }
  }
  if (input.latest.deprecated === true) return { state: 'refused', code: 'plugin-version-deprecated' }
  if (input.latest.version.includes('-')) return { state: 'refused', code: 'plugin-version-prerelease' }
  if (input.latest.dshRange !== null && input.latest.dshRange !== undefined
    && input.latest.dshRange.trim() !== '' && dshPeerOk(input.latest.dshRange) !== 'ok') {
    return { state: 'refused', code: 'incompatible-version' }
  }
  if (input.installedVersion === input.latest.version) return { state: 'current' }
  return { state: 'updatable', version: input.latest.version }
}

export { NPM_NAME, EXACT_STABLE, SAGE_DSH_PEER_VERSION }
