// T16 (ADR-0477) + ADR-0652 D2: Sage gate for the plugin-market registry. Checks:
//  - the JSON source validates (schema v2, pinned peer, enums, uniqueness, spec allowlist,
//    peerNote-for-non-ok, official experimental spec convention, ownerExpert attribution,
//    first-batch recommended ids, forbidden entries);
//  - the generated renderer projection is byte-current with the emitter output;
//  - the market surface is registry-driven — plugin-market.tsx must consume the generated
//    module, render PLUGIN_MARKET_REGISTRY entries, and must not render the retired community
//    catalog source or hardcode curated card content.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  assertPluginMarketProjectionCurrent,
  validatePluginMarketRegistry,
} from '../plugin-market/build-plugin-market-registry.mjs'

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const registryPath = join(repoRoot, 'assets/plugin-market/plugin-market-registry.json')
const marketComponentPath = join(repoRoot, 'apps/sage-shell/src/product/app/desktop/extensions/plugin-market.tsx')

export function checkPluginMarketRegistry() {
  const violations = []
  let registry = null
  try {
    registry = JSON.parse(readFileSync(registryPath, 'utf8'))
  } catch {
    violations.push('plugin-market-registry.json is missing or unparsable')
  }
  if (registry !== null) {
    violations.push(...validatePluginMarketRegistry(registry))
    try {
      assertPluginMarketProjectionCurrent()
    } catch (error) {
      violations.push(error instanceof Error ? error.message : String(error))
    }
  }
  if (!existsSync(marketComponentPath)) {
    violations.push('plugin-market.tsx is missing; the market surface must be registry-driven')
  } else {
    const component = readFileSync(marketComponentPath, 'utf8')
    if (!component.includes("plugin-market-registry.generated.js")) {
      violations.push('plugin-market.tsx must consume plugin-market-registry.generated.js')
    }
    if (!component.includes('PLUGIN_MARKET_REGISTRY')) {
      violations.push('plugin-market.tsx must render PLUGIN_MARKET_REGISTRY entries')
    }
    if (component.includes('PLUGIN_MARKET_CATALOG_SOURCE') || component.includes('社区目录')) {
      violations.push('plugin-market.tsx must not render the retired community catalog source (ADR-0652 D2)')
    }
    // The curated card content (names/specs/reasons) lives only in the registry — the
    // component may not re-declare curated ids inline.
    if (registry !== null && Array.isArray(registry.entries)) {
      for (const entry of registry.entries) {
        if (typeof entry?.id === 'string' && entry.id !== ''
          && (component.includes(`'${entry.id}'`) || component.includes(`"${entry.id}"`))) {
          violations.push(`plugin-market.tsx must not hardcode curated entry id ${entry.id}`)
        }
      }
    }
  }
  const pass = violations.length === 0
  return {
    status: pass ? 'pass' : 'fail',
    expected: 1,
    discovered: registry === null ? 0 : 1,
    checked: pass ? 1 : 0,
    skipped: 0,
    failed: pass ? 0 : 1,
    typedSkips: [],
    reason: pass
      ? 'plugin-market registry, projection and registry-driven surface all check out'
      : `plugin-market registry gate found ${violations.length} violation(s)`,
    violations,
  }
}
