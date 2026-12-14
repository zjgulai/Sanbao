import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { blankStringsAndComments } from '../lib/strip-comments.mjs'

export const PROBE_OBSERVER_ROOT = 'apps/sage-shell/test/support'
export const ACTIVE_OBSERVER_FILES = new Set([
  `${PROBE_OBSERVER_ROOT}/electron-caller-binding-probe.mjs`,
  `${PROBE_OBSERVER_ROOT}/zero-telemetry-cold-start-probe.mjs`,
])
const PROBE_FILE = /^[^/]*probe[^/]*\.mjs$/u
const REGISTRATION = /\b[A-Za-z_$][\w$]*\??\.webRequest\s*\.\s*on[A-Za-z]+\s*\(/gu
const WEB_REQUEST_TOKEN = /\bwebRequest\b/gu

export function collectProbeObserverSources(repoRoot) {
  const root = join(repoRoot, PROBE_OBSERVER_ROOT)
  let entries
  try {
    entries = readdirSync(root, { withFileTypes: true })
  } catch {
    return []
  }
  return entries.filter((entry) => entry.isFile() && PROBE_FILE.test(entry.name) && !entry.name.includes('.test.'))
    .map((entry) => {
      const path = `${PROBE_OBSERVER_ROOT}/${entry.name}`
      try {
        return { path, text: readFileSync(join(root, entry.name), 'utf8') }
      } catch {
        return { path, text: null }
      }
    })
}

function closingIndex(code, start, open, close) {
  let depth = 0
  for (let index = start; index < code.length; index += 1) {
    if (code[index] === open) depth += 1
    else if (code[index] === close && --depth === 0) return index
  }
  return -1
}

function callbackOf(code, registration) {
  const open = registration.index + registration[0].length - 1
  const end = closingIndex(code, open, '(', ')')
  if (end < 0) return { body: '', after: code.length }
  if (/^\s*null\b/u.test(code.slice(open + 1, end))) return null
  const argumentsText = code.slice(open + 1, end)
  const functionCallback = /\bfunction\s*\([^)]*\)\s*\{/u.exec(argumentsText)
  const arrowCallback = /=>\s*\{/u.exec(argumentsText)
  const callback = functionCallback !== null && (arrowCallback === null || functionCallback.index < arrowCallback.index)
    ? functionCallback : arrowCallback
  if (callback === null) return { body: '', after: end + 1 }
  const bodyStart = open + 1 + callback.index + callback[0].length - 1
  const bodyEnd = closingIndex(code, bodyStart, '{', '}')
  return { body: bodyEnd < 0 || bodyEnd > end ? '' : code.slice(bodyStart + 1, bodyEnd), after: end + 1 }
}

function callbackSources(body) {
  const sources = new Set()
  for (const match of body.matchAll(/\b([A-Za-z_$][\w$]*)\.push\s*\(/gu)) sources.add(match[1])
  for (const match of body.matchAll(/\b([A-Za-z_$][\w$]*)\s*(?:\+\+|\+=\s*1\b)/gu)) sources.add(match[1])
  return sources
}

function assertedPositive(code, source, after) {
  const rest = code.slice(after)
  const count = `${source}(?:\\.length)?`
  const positive = `${count}\\s*(?:>\\s*0|>=\\s*1|===?\\s*[1-9]\\d*|!==?\\s*0)`
  if (new RegExp(`\\b(?:assert\\.ok|requireFact)\\s*\\(\\s*${positive}\\b`, 'u').test(rest)) return true
  return new RegExp(`\\bif\\s*\\(\\s*${count}\\s*===?\\s*0\\s*\\)\\s*(?:\\{\\s*)?throw\\b`, 'u').test(rest)
}

function hasPositiveAssertion(code, source, after) {
  if (assertedPositive(code, source, after)) return true
  // The caller-binding probe filters callback-owned gateEvents per case and asserts each gate
  // has exactly one event. This specific chain is stronger than a global nonzero count.
  if (!/\bfunction\s+eventsFor\s*\(\s*events\s*,/u.test(code)
    || !/\breturn\s+events\.filter\s*\(/u.test(code)) return false
  const alias = new RegExp(`\\b(?:const|let)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*eventsFor\\s*\\(\\s*${source}\\s*,`, 'gu')
  for (const match of code.slice(after).matchAll(alias)) {
    if (assertedPositive(code, match[1], after + match.index + match[0].length)) return true
  }
  return false
}

/** This proves a source-level nonzero guard, not that Electron calls the observer at runtime. */
export function checkProbeObserverReachability({ files, activeObserverFiles = new Set() }) {
  const probes = files.filter(({ path }) => path.startsWith(`${PROBE_OBSERVER_ROOT}/`)
    && PROBE_FILE.test(path.slice(PROBE_OBSERVER_ROOT.length + 1)) && !path.endsWith('.test.mjs'))
  if (probes.length === 0) return {
    status: 'fail', expected: 1, discovered: 1, checked: 0, skipped: 0, failed: 1,
    typedSkips: [], reason: 'observer probe scan scope is empty', violations: ['observer probe scan scope is empty'],
  }
  const violations = []
  const failedFiles = new Set()
  let registrations = 0
  for (const { path, text } of probes) {
    if (typeof text !== 'string') {
      failedFiles.add(path)
      violations.push(`${path}: observer probe cannot be read`)
      continue
    }
    const code = blankStringsAndComments(text)
    const occurrences = [...code.matchAll(WEB_REQUEST_TOKEN)]
    const consumed = new Set()
    let proved = 0
    let active = 0
    for (const registration of code.matchAll(REGISTRATION)) {
      const offset = registration[0].indexOf('webRequest')
      consumed.add(registration.index + offset)
      const callback = callbackOf(code, registration)
      if (callback === null) continue // onXxx(null) removes a listener.
      registrations += 1
      active += 1
      const sources = callbackSources(callback.body)
      if (sources.size > 0 && [...sources].some((source) => hasPositiveAssertion(code, source, callback.after))) {
        proved += 1
        continue
      }
      failedFiles.add(path)
      const reason = sources.size === 0
        ? 'unsupported callback or no callback-owned counter; cannot statically prove reachability'
        : 'webRequest observer has no callback-owned positive count assertion; zero observations could pass as clean routes'
      violations.push(`${path}: ${reason}`)
    }
    for (const occurrence of occurrences) {
      if (consumed.has(occurrence.index)) continue
      failedFiles.add(path)
      const line = code.slice(0, occurrence.index).split('\n').length
      violations.push(`${path}:${line}: unrecognized webRequest use; no observer reachability conclusion is possible`)
    }
    if (activeObserverFiles.has(path) && proved === 0) {
      failedFiles.add(path)
      violations.push(`${path}: no active webRequest registration with a positive observation assertion remains`)
    } else if (!activeObserverFiles.has(path) && active > 0) {
      failedFiles.add(path)
      violations.push(`${path}: webRequest registration is not registered as an active observer; register this probe by name and prove callback reachability`)
    }
  }
  for (const path of activeObserverFiles) {
    if (probes.some((probe) => probe.path === path)) continue
    failedFiles.add(path)
    violations.push(`${path}: registered observer probe is missing from the scan scope`)
  }
  return {
    status: failedFiles.size > 0 ? 'fail' : 'pass',
    expected: probes.length,
    discovered: probes.length,
    checked: probes.length - failedFiles.size,
    skipped: 0,
    failed: failedFiles.size,
    typedSkips: [],
    reason: `${probes.length} observer probes scanned; ${registrations} webRequest registration(s); ${failedFiles.size} file(s) failed`,
    violations,
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
  const result = checkProbeObserverReachability({ files: collectProbeObserverSources(repoRoot), activeObserverFiles: ACTIVE_OBSERVER_FILES })
  process.stdout.write(`${JSON.stringify(result)}\n`)
  if (result.status !== 'pass') process.exitCode = 1
}
