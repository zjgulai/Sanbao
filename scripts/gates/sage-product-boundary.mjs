/**
 * Sage P0-2 product boundary gate.
 *
 * It protects the ownership split rather than trying to prove runtime health:
 * the renderer is self-owned, no shell source reads a Cordis service after the
 * WT-02D.1 P0-2 adapter retirement, and the retired upstream page/stream
 * surfaces cannot re-enter through source drift.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

const SOURCE_ROOT = 'apps/sage-shell/src'
const PRODUCT_ROOT = SOURCE_ROOT + '/product/'
/**
 * The Cordis host process (ADR-0198). It boots the profile and carries the container, so it is the
 * one Sage source tree allowed to read a Cordis service — and only through the consumption
 * registry (`scripts/gates/sage-service-consumption.json`), which reds any unregistered or stale
 * consumer. Everything else under `src/` stays lexically clean, so the retirement of the P0-2
 * product adapter cannot re-enter through source drift.
 */
const HOST_CONSUMER_ROOT = SOURCE_ROOT + '/host/'

const REQUIRED_FILES = [
  PRODUCT_ROOT + 'contracts.ts',
  PRODUCT_ROOT + 'app/desktop/main.tsx',
  SOURCE_ROOT + '/host/index.ts',
  SOURCE_ROOT + '/profile/layout.ts',
]

const RETIRED_FILES = [
  SOURCE_ROOT + '/host/composer-adapter.ts',
  SOURCE_ROOT + '/host/composer-view.ts',
  SOURCE_ROOT + '/host/streams.ts',
  // WT-02D.1: the P0-2 Host-side product adapter retired with the /.sage/* route ownership move.
  PRODUCT_ROOT + 'state.ts',
  SOURCE_ROOT + '/adapter/contracts.ts',
  SOURCE_ROOT + '/adapter/capability-adapter.ts',
  SOURCE_ROOT + '/adapter/handler.ts',
]

const UPSTREAM_TOKENS = [
  '@deepseek-ai/dsh-web-frontend',
  '@deepseek-ai/dsh-client-modules',
  '@deepseek-ai/dsh-api-gateway',
  '@deepseek-ai/dsh-host-webserver',
  'clientModules',
  'createSharedFetchHandler',
  'typertGateway',
  '__DSH_TRANSPORT__',
  'data-sanbao-composer',
  'composer-adapter',
  'composer-view',
]

const PRODUCT_TOKENS = [
  '/api',
  '/plugins',
  '/.dsh/remote-stream',
  '/.sanbao/',
  '__DSH_TRANSPORT__',
  'localStorage',
  'ctx.get(',
  '@deepseek-ai/',
  '../host/',
]

const FORBIDDEN_PLACEHOLDER_TOKENS = [
  '即将推出',
]

export function stripCommentsPreservingStrings(src) {
  let out = ''
  let i = 0
  let state = 'code'
  while (i < src.length) {
    const ch = src[i]
    const next = src[i + 1]
    if (state === 'code') {
      if (ch === '/' && next === '/') { state = 'line-comment'; i += 2; continue }
      if (ch === '/' && next === '*') { state = 'block-comment'; i += 2; continue }
      if (ch === "'") { state = 'single'; out += ch; i += 1; continue }
      if (ch === '"') { state = 'double'; out += ch; i += 1; continue }
      if (ch === '`') { state = 'template'; out += ch; i += 1; continue }
      out += ch; i += 1
    } else if (state === 'line-comment') {
      if (ch === '\n') { state = 'code'; out += '\n' }
      i += 1
    } else if (state === 'block-comment') {
      if (ch === '*' && next === '/') { state = 'code'; out += ' '; i += 2; continue }
      if (ch === '\n') out += '\n'
      i += 1
    } else if (state === 'single') {
      if (ch === '\\') { out += ch + (next ?? ''); i += 2; continue }
      if (ch === "'") state = 'code'
      out += ch; i += 1
    } else if (state === 'double') {
      if (ch === '\\') { out += ch + (next ?? ''); i += 2; continue }
      if (ch === '"') state = 'code'
      out += ch; i += 1
    } else if (state === 'template') {
      if (ch === '\\') { out += ch + (next ?? ''); i += 2; continue }
      if (ch === '`') state = 'code'
      out += ch; i += 1
    }
  }
  return out
}

const IMPORT_SPECIFIER_PATTERNS = [
  /\bfrom\s*['"]([^'"]+)['"]/gu,
  /(?:^|[;\s])import\s*['"]([^'"]+)['"]/gu,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/gu,
  /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/gu,
]

function extractSpecifiers(cleanText) {
  const specs = []
  for (const re of IMPORT_SPECIFIER_PATTERNS) {
    for (const m of cleanText.matchAll(re)) specs.push(m[1])
  }
  return specs
}

function meaningfulText(text) {
  return stripCommentsPreservingStrings(text).replaceAll('://api.', '://')
}

function hasToken(text, token) {
  return meaningfulText(text).includes(token)
}

/**
 * Read the current source tree, including files not yet staged for a commit.
 * @param {string} repoRoot
 * @returns {Array<{path: string, text: string}>}
 */
export function collectSageProductBoundaryFiles(repoRoot) {
  const root = join(repoRoot, SOURCE_ROOT)
  if (!existsSync(root)) return []
  return readdirSync(root, { recursive: true })
    .filter((entry) => entry.endsWith('.ts') || entry.endsWith('.tsx'))
    .map((entry) => {
      const absolute = join(root, entry)
      return {
        path: relative(repoRoot, absolute),
        text: readFileSync(absolute, 'utf8'),
      }
    })
}

/**
 * @param {{files: Array<{path: string, text: string}>}} input
 * @returns {{passed: boolean, violations: string[], note: string}}
 */
export function checkSageProductBoundary({ files }) {
  const violations = []
  if (files.length === 0) {
    return {
      passed: false,
      violations: [SOURCE_ROOT + ' contains no readable source files — boundary scan has no object to check'],
      note: 'scanned 0 Sage source files',
    }
  }

  const byPath = new Map(files.map((file) => [file.path, file.text]))
  for (const path of REQUIRED_FILES) {
    if (!byPath.has(path)) violations.push(path + ' is required for the P0-2 Sage product boundary')
  }
  for (const path of RETIRED_FILES) {
    if (byPath.has(path)) violations.push(path + ' is retired; its upstream product path must not remain in Sage source')
  }

  for (const [path, text] of byPath) {
    for (const token of UPSTREAM_TOKENS) {
      if (hasToken(text, token)) violations.push(path + ' still contains retired upstream token ' + JSON.stringify(token))
    }
    for (const token of FORBIDDEN_PLACEHOLDER_TOKENS) {
      if (hasToken(text, token)) violations.push(path + ' still contains un-gated placeholder copy ' + JSON.stringify(token))
    }
    if (path.startsWith(HOST_CONSUMER_ROOT)) continue
    if (hasToken(text, 'ctx.get(')) {
      violations.push(path + ' calls ctx.get outside ' + HOST_CONSUMER_ROOT
        + ' — only the Cordis host process may read a service, and only when the consumer is registered (ADR-0198)')
    }
  }

  const exportedTypes = new Map()
  const exportDeclRe = /^\s*export\s+(?:interface|type|class)\s+([A-Za-z0-9_]+)\b/gmu
  for (const [path, text] of byPath) {
    const clean = meaningfulText(text)
    for (const m of clean.matchAll(exportDeclRe)) {
      const typeName = m[1]
      const list = exportedTypes.get(typeName) ?? []
      list.push(path)
      exportedTypes.set(typeName, list)
    }
  }
  for (const [typeName, locs] of exportedTypes.entries()) {
    if (locs.length > 1) {
      violations.push('duplicate exported type ' + JSON.stringify(typeName) + ' in multiple files: ' + locs.join(', '))
    }
  }

  for (const [path, text] of byPath) {
    const specs = extractSpecifiers(meaningfulText(text))
    if (path.startsWith(SOURCE_ROOT + '/appservice/')) {
      for (const s of specs) {
        if (s.includes('../main/') || s.includes('../host/')) {
          violations.push(path + ' crosses appservice import boundary with ' + JSON.stringify(s))
        }
      }
    }
    if (!path.startsWith(PRODUCT_ROOT)) continue
    for (const token of PRODUCT_TOKENS) {
      if (hasToken(text, token)) violations.push(path + ' crosses the product boundary with ' + JSON.stringify(token))
    }
    for (const s of specs) {
      if (s.includes('../main/') || s.includes('../../main/') || s.includes('../../../main/') || s.includes('../host/') || s.includes('../../host/') || s.includes('../../../host/')) {
        violations.push(path + ' crosses the product import boundary with ' + JSON.stringify(s))
      }
    }
  }

  const layout = byPath.get(SOURCE_ROOT + '/profile/layout.ts')
  if (layout !== undefined && (hasToken(layout, 'dsh-onboarding-carousel') || hasToken(layout, 'composer') || hasToken(layout, 'streams'))) {
    violations.push(SOURCE_ROOT + '/profile/layout.ts still composes a retired product package or runtime module')
  }

  return {
    passed: violations.length === 0,
    violations,
    note: 'scanned ' + files.length + ' Sage source files; comments are excluded from token checks',
  }
}
