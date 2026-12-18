/**
 * AP-T04 (ADR-0687 D1): Deterministic macOS `Info.plist` `CFBundleURLTypes` injector & verifier
 * for the `sage://` custom protocol (`CFBundleURLSchemes: ["sage"]`).
 *
 * Only the outer `Sage.app/Contents/Info.plist` registers `CFBundleURLTypes`; helper bundles
 * (`Sage Helper*`) must never inherit or register URL schemes.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const SAGE_URL_SCHEME = 'sage'
export const SAGE_URL_ROLE = 'Viewer'
const BUNDLE_ID_RE = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/u

export function assertValidBundleId(bundleId) {
  if (typeof bundleId !== 'string' || !BUNDLE_ID_RE.test(bundleId)) {
    throw new Error(`invalid CFBundleIdentifier for CFBundleURLTypes: ${String(bundleId)}`)
  }
  return bundleId
}

export function buildSageUrlTypeEntry(bundleId) {
  const validId = assertValidBundleId(bundleId)
  return Object.freeze({
    CFBundleTypeRole: SAGE_URL_ROLE,
    CFBundleURLName: `${validId}.url`,
    CFBundleURLSchemes: Object.freeze([SAGE_URL_SCHEME]),
  })
}

export function buildSageUrlTypesXml(bundleId) {
  const entry = buildSageUrlTypeEntry(bundleId)
  return [
    '<array>',
    '  <dict>',
    '    <key>CFBundleTypeRole</key>',
    `    <string>${entry.CFBundleTypeRole}</string>`,
    '    <key>CFBundleURLName</key>',
    `    <string>${entry.CFBundleURLName}</string>`,
    '    <key>CFBundleURLSchemes</key>',
    '    <array>',
    `      <string>${entry.CFBundleURLSchemes[0]}</string>`,
    '    </array>',
    '  </dict>',
    '</array>',
  ].join('\n')
}

export function plistHasUrlTypes(plistPath) {
  return spawnSync(
    '/usr/bin/plutil',
    ['-extract', 'CFBundleURLTypes', 'json', '-o', '-', plistPath],
    { stdio: 'ignore' },
  ).status === 0
}

export function writePlistUrlTypes(plistPath, bundleId) {
  if (typeof plistPath !== 'string' || plistPath.trim() === '') {
    throw new Error('Info.plist path is required')
  }
  const xml = buildSageUrlTypesXml(bundleId)
  const flag = plistHasUrlTypes(plistPath) ? '-replace' : '-insert'
  execFileSync('/usr/bin/plutil', [flag, 'CFBundleURLTypes', '-xml', xml, plistPath], {
    stdio: 'pipe',
  })
  execFileSync('/usr/bin/plutil', ['-lint', '-s', plistPath], { stdio: 'pipe' })
}

export function verifyPlistUrlTypes(plistPath, bundleId) {
  const expected = buildSageUrlTypeEntry(bundleId)
  if (!plistHasUrlTypes(plistPath)) {
    throw new Error('outer Info.plist is missing CFBundleURLTypes')
  }
  const raw = execFileSync(
    '/usr/bin/plutil',
    ['-extract', 'CFBundleURLTypes', 'json', '-o', '-', plistPath],
    { encoding: 'utf8' },
  )
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('outer Info.plist CFBundleURLTypes is not valid JSON')
  }
  if (!Array.isArray(parsed) || parsed.length !== 1) {
    throw new Error(`outer CFBundleURLTypes must contain exactly 1 entry, observed ${Array.isArray(parsed) ? parsed.length : 'non-array'}`)
  }
  const first = parsed[0]
  if (first === null || typeof first !== 'object' || Array.isArray(first)) {
    throw new Error('outer CFBundleURLTypes[0] must be a dictionary')
  }
  if (first.CFBundleTypeRole !== expected.CFBundleTypeRole) {
    throw new Error(`outer CFBundleURLTypes[0].CFBundleTypeRole: expected "${expected.CFBundleTypeRole}", observed ${JSON.stringify(first.CFBundleTypeRole)}`)
  }
  if (first.CFBundleURLName !== expected.CFBundleURLName) {
    throw new Error(`outer CFBundleURLTypes[0].CFBundleURLName: expected "${expected.CFBundleURLName}", observed ${JSON.stringify(first.CFBundleURLName)}`)
  }
  if (
    !Array.isArray(first.CFBundleURLSchemes)
    || first.CFBundleURLSchemes.length !== 1
    || first.CFBundleURLSchemes[0] !== SAGE_URL_SCHEME
  ) {
    throw new Error(`outer CFBundleURLTypes[0].CFBundleURLSchemes: expected ["${SAGE_URL_SCHEME}"], observed ${JSON.stringify(first.CFBundleURLSchemes)}`)
  }
  return expected
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [, , plistPath, bundleId] = process.argv
  if (plistPath === undefined || bundleId === undefined) {
    process.stderr.write('usage: node write-url-types.mjs <Info.plist> <bundleId>\n')
    process.exit(2)
  }
  try {
    writePlistUrlTypes(plistPath, bundleId)
    verifyPlistUrlTypes(plistPath, bundleId)
  } catch (error) {
    process.stderr.write(`[sage-packaging] ${error instanceof Error ? error.message : String(error)}\n`)
    process.exit(1)
  }
}
