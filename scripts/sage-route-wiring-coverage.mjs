#!/usr/bin/env node
/**
 * Count how many `/.sage/*` routes the shipped desktop renderer actually reaches.
 *
 * Why this exists (and why it is not a one-liner):
 *
 * During the 2026-10-22 wiring push, six different ad-hoc measurements of the same question
 * returned 48, 44, 23, 15, 4 and 0. Every one was wrong, each for a different reason:
 *
 *   1. `grep <path> lib/main/desktop-bundle.js` — a path literal enters the bundle as soon as
 *      ANY module holding it is imported, so three routes in one `PATHS` table all "arrive"
 *      even when two are never called. This is how `action-items` and `projects` looked wired
 *      while `page.tsx` never called them.
 *   2. Matching only `export async function` — `session.ts` exports consts and re-exports, so
 *      `session/send` — a route that demonstrably works — read as unwired.
 *   3. Matching `./files.ts` when the import says `./files.js` — zero hits across the board.
 *   4. Stopping at direct `.tsx` → client edges — missing the `.tsx` → controller `.ts` →
 *      client `.ts` chain that carries every session route.
 *
 * So this file does ONE thing: build the real import graph from the renderer entry points and
 * ask whether a function that issues the path is reachable. It self-tests against two routes
 * whose answer is already known from the product and the gates, and it refuses to print a
 * number if either self-test fails. A measurement that cannot be wrong is worth nothing; a
 * measurement that cannot be checked is worth less.
 *
 * Usage: node scripts/sage-route-wiring-coverage.mjs [--json]
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const repoRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const appRoot = join(repoRoot, 'apps/sage-shell/src/product')

/** Every module that can mount UI. A client function reachable from none of these is dead code. */
const ENTRY_POINTS = [
  'app/desktop/main.tsx',
  'app/main.tsx',
]

const tracked = execFileSync('git', ['ls-files', 'apps/sage-shell/src/product'], { encoding: 'utf8', cwd: repoRoot })
  .split('\n')
  .filter((line) => line !== '' && /\.(ts|tsx)$/.test(line) && !line.endsWith('.d.ts'))
  .map((line) => join(repoRoot, line))

/** `git ls-files` answers repo-relative paths. Strip that prefix, not an absolute length. */
const APP_PREFIX = 'apps/sage-shell/src/product/'

/**
 * Module key: the path from the product root, minus its extension.
 *
 * Basenames are NOT unique here: `app/main.tsx` (the retired renderer) and
 * `app/desktop/main.tsx` (the shipped one) are both `main`, so keying by basename silently
 * overwrote one with the other and the import closure never reached the shipped entry — which
 * is why `session/send` read as unwired. Imports write the target with an explicit relative
 * path, so resolve against the importing file's directory instead of guessing.
 */
const keyOf = (file) => file.replace(/\\/g, '/').replace(/\.(ts|tsx|js|jsx|mjs)$/, '')

const sources = new Map()
for (const file of tracked) {
  sources.set(keyOf(file.slice(repoRoot.length + 1).replace(APP_PREFIX, "")), readFileSync(file, "utf8"))
}

const EXPORT_RE = /export\s+(?:async\s+)?(?:function|const|class)\s+(\w+)/g
const IMPORT_RE = /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'([^']+)'/g

/** Resolve `'./x.js'` as written inside `fromKey` to the same key `sources` uses. */
function resolveImport(fromKey, specifier) {
  if (!specifier.startsWith('.')) return null
  const fromDir = fromKey.includes('/') ? fromKey.slice(0, fromKey.lastIndexOf('/')) : ''
  const joined = fromDir === '' ? specifier : `${fromDir}/${specifier}`
  const parts = []
  for (const segment of joined.split('/')) {
    if (segment === '.' || segment === '') continue
    if (segment === '..') { parts.pop(); continue }
    parts.push(segment)
  }
  return keyOf(parts.join('/'))
}

/** module key → set of `moduleKey::exportName` it imports. */
const edges = new Map()
for (const [key, text] of sources) {
  const out = new Set()
  for (const match of text.matchAll(IMPORT_RE)) {
    // Resolve against the importer's directory. `keyOf(match[2])` alone drops the prefix
    // (`./session.js` → `session`), so every edge pointed at a module key that does not exist.
    const target = resolveImport(key, match[2])
    if (target === null) continue
    for (const raw of match[1].split(',')) {
      const name = raw.trim().split(/\s+as\s+/)[0].replace(/^type\s+/, '').trim()
      if (name !== '') out.add(`${target}::${name}`)
    }
  }
  edges.set(key, out)
}

/** Transitive closure of reachable `module::export` pairs from the entry points. */
function reachable() {
  const seenModules = new Set()
  const reachableExports = new Set()
  const queue = []
  for (const entry of ENTRY_POINTS) {
    const key = keyOf(entry)
    if (sources.has(key)) queue.push(key)
  }
  while (queue.length > 0) {
    const key = queue.pop()
    if (seenModules.has(key)) continue
    seenModules.add(key)
    for (const ref of edges.get(key) ?? []) {
      reachableExports.add(ref)
      const [target] = ref.split('::')
      if (sources.has(target) && !seenModules.has(target)) queue.push(target)
    }
  }
  return reachableExports
}

const reachableSet = reachable()

if (process.env.SAGE_WIRING_DEBUG === '1') {
  process.stderr.write(`debug: sources=${String(sources.size)} entries=${ENTRY_POINTS.map((e) => `${e}->${keyOf(e)}:${String(sources.has(keyOf(e)))}`).join(',')}\n`)
  process.stderr.write(`debug: reachable=${String(reachableSet.size)} hasSend=${String(reachableSet.has('app/desktop/session::submitDesktopSession'))}\n`)
  process.stderr.write(`debug: sample=${[...reachableSet].slice(0, 6).join(' | ')}\n`)
}

/**
 * Path expressions come in three shapes in this codebase. All three must be resolved to the
 * route they name, or the reading is wrong in a different direction each time:
 *
 *   1. local table      `const PATHS = { send: '/.sage/session/send' }` then `PATHS.send`
 *   2. computed member  `PATHS[action.kind]` — can reach any entry (session.ts dispatches this way)
 *   3. shared constant  `import { SAGE_STATE_PATH } from '../../contracts.js'` (declared once in
 *                       contracts.ts) — this is how /state, /login, /settings are reached, and
 *                       ignoring it is why an earlier reading called the page's own poll unwired
 *
 * Every module gets a local name → literal map covering shapes 1 and 3 (resolving imports
 * through the same graph the closure uses). A reachable function body is then scanned for any
 * of those names.
 */
function pathNamesFor(key) {
  const text = sources.get(key) ?? ''
  const names = new Map()
  // shape 1: local PATHS table
  const table = text.match(/const PATHS\s*=\s*\{([\s\S]*?)\}\s*as const/)
  if (table !== null) {
    for (const [, name, literal] of table[1].matchAll(/(\w+):\s*'(\/\.sage\/[^']+)'/g)) {
      names.set(`PATHS.${name}`, literal)
    }
  }
  // shape 3a: local path constants
  for (const [, name, literal] of text.matchAll(/const (\w+)\s*=\s*'(\/\.sage\/[^']+)'/g)) {
    names.set(name, literal)
  }
  // shape 3b: imported constants that carry a route literal somewhere else
  for (const match of text.matchAll(IMPORT_RE)) {
    const target = resolveImport(key, match[2])
    if (target === null) continue
    const targetText = sources.get(target) ?? ''
    for (const raw of match[1].split(',')) {
      const alias = raw.trim().split(/\s+as\s+/)
      const imported = alias[0].replace(/^type\s+/, '').trim()
      const local = (alias[1] ?? imported).trim()
      if (imported === '') continue
      const literal = targetText.match(new RegExp(`const ${imported}\\s*=\\s*'(/\\.sage/[^']+)'`))
      if (literal !== null) names.set(local, literal[1])
    }
  }
  return names
}

function coverage() {
  const wired = new Map()
  for (const key of sources.keys()) {
    const text = sources.get(key) ?? ''
    const names = pathNamesFor(key)
    // No early `continue` on an empty name map: shape 4 (an inline route literal inside a
    // function body) needs no name table at all. `matter-selection.ts` is exactly that shape —
    // `fetch('/.sage/context/select', …)` with no constant — and skipping it made a route that
    // page.tsx demonstrably calls read as unwired.
    // Every top-level function or const, exported or not. A module-local helper is reachable
    // whenever the module is reachable and a reachable function calls it — `PlanWritePanel` is
    // declared without `export` and is exactly how the plan panel reaches /plans.
    const marks = [...text.matchAll(/^(?:export\s+)?(?:async\s+)?(?:function|const)\s+(\w+)/gm)]
      .map((m) => ({ at: m.index, name: m[1], exported: m[0].trimStart().startsWith('export') }))
    marks.sort((a, b) => a.at - b.at)
    const moduleReachable = [...marks].some((mark) => reachableSet.has(`${key}::${mark.name}`))
    const bodyOf = (index) => text.slice(marks[index].at, index + 1 < marks.length ? marks[index + 1].at : text.length)
    for (let index = 0; index < marks.length; index += 1) {
      const mark = marks[index]
      const body = bodyOf(index)
      const reachableBody = mark.exported
        ? reachableSet.has(`${key}::${mark.name}`)
        : moduleReachable && [...marks].some((other) => other !== mark && other.exported
            && reachableSet.has(`${key}::${other.name}`) && bodyOf(marks.indexOf(other)).includes(mark.name))
      if (!reachableBody) continue
      for (const [expr, path] of names) {
        const pattern = new RegExp(`${expr.replace(/\./g, '\\.')}\\b`)
        if (pattern.test(body) && !wired.has(path)) {
          wired.set(path, `${mark.name}@${key}`)
        }
      }
      // shape 2: a computed `PATHS[...]` can reach every entry in this module's table.
      if (/PATHS\[/.test(body)) {
        for (const [expr, path] of names) {
          if (expr.startsWith('PATHS.') && !wired.has(path)) {
            wired.set(path, `${mark.name}@${key} (computed)`)
          }
        }
      }
      // shape 4: the route literal written inline in the function body — `fetch('/.sage/x', …)`.
      // `client.ts` does this for matter/link, so a name-only scan called a route that is
      // demonstrably called by page.tsx "unwired".
      for (const [, literal] of body.matchAll(/'(\/\.sage\/[^']+)'/g)) {
        if (!wired.has(literal)) wired.set(literal, `${mark.name}@${key} (inline)`)
      }
    }
  }
  return wired
}

const matrixPath = join(repoRoot, 'apps/sage-shell/src/appservice/route-authority-matrix.json')
const routes = [...new Set(JSON.parse(readFileSync(matrixPath, 'utf8')).routes.map((r) => r.path))].sort()

const wired = coverage()

/**
 * Self-tests. These answers are known independently of this script:
 *   - `/.sage/session/send` carries every real turn; the acceptance runs prove it executes.
 *   - `/.sage/feedback` gained a real sink and submit/verify pair in governance.ts
 *     (main/session/feedback.ts persists to feedback/feedback.json); it is wired.
 * If any disagrees, the instrument is broken and the number below is meaningless.
 */
const SELF_TESTS = [
  { path: '/.sage/session/send', expected: true, why: 'every real turn goes through it (local PATHS table, computed access)' },
  { path: '/.sage/session/history', expected: true, why: 'the archive rail reads it (local PATHS table, dotted access)' },
  { path: '/.sage/state', expected: true, why: 'the whole page polls it (shared contracts.ts constant)' },
  { path: '/.sage/matter/link', expected: true, why: 'page.tsx calls it (route literal inline in the function body)' },
  { path: '/.sage/plans', expected: true, why: 'the monitor plan panel writes it (module-local, non-exported component)' },
  { path: '/.sage/feedback', expected: true, why: 'governance.ts submits and verifies through PATHS.feedback; main/session/feedback.ts is the sink' },
  { path: '/.sage/inbox/messages', expected: false, why: 'main serves it (inbox-message-store + admission) but no renderer module references the path' },
]

let failed = false
for (const test of SELF_TESTS) {
  const actual = wired.has(test.path)
  if (actual !== test.expected) {
    failed = true
    process.stderr.write(`SELFTEST FAIL ${test.path}: expected wired=${String(test.expected)} (${test.why}), got ${String(actual)}\n`)
  }
}

if (failed) {
  process.stderr.write('仪器自检失败：本脚本的读数不可信，不输出覆盖率。\n')
  process.exit(2)
}

const missing = routes.filter((path) => !wired.has(path))
if (process.argv.includes('--json')) {
  process.stdout.write(`${JSON.stringify({ total: routes.length, wired: routes.length - missing.length, missing }, null, 2)}\n`)
} else {
  process.stdout.write(`renderer 可达路由: ${String(routes.length - missing.length)}/${String(routes.length)}\n`)
  if (missing.length > 0) {
    process.stdout.write(`未接 (${String(missing.length)}):\n`)
    for (const path of missing) process.stdout.write(`  ${path}\n`)
  }
}
