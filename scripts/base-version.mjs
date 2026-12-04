// ADR-0571: the single machine-readable source of the base dsh peer version for repo
// scripts and gates. The installation truth is the `@deepseek-ai/dsh-*` exact pins in
// apps/sage-shell/package.json — npm cannot interpolate, so the pins are literals there;
// this module validates they all agree and exposes the one value. Runtime TypeScript
// cannot read package.json inside a packaged app, so src/base/dsh-peer-version.ts is the
// compiled mirror; the base-version-single-source gate verifies both mirrors agree.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const repoRoot = fileURLToPath(new URL('../', import.meta.url))

export function readBaseDshVersion() {
  const pkg = JSON.parse(readFileSync(new URL('../apps/sage-shell/package.json', import.meta.url), 'utf8'))
  const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) }
  const pins = Object.entries(allDeps)
    .filter(([name]) => name.startsWith('@deepseek-ai/dsh-'))
    .map(([, spec]) => spec)
  if (pins.length === 0) throw new Error('no @deepseek-ai/dsh-* dependency pins found in apps/sage-shell/package.json')
  const distinct = [...new Set(pins)]
  if (distinct.length !== 1) {
    throw new Error(`@deepseek-ai/dsh-* pins disagree: ${distinct.join(', ')} — the base version must be one exact value`)
  }
  return distinct[0]
}

export const BASE_DSH_VERSION = readBaseDshVersion()
export const REPO_ROOT = repoRoot
