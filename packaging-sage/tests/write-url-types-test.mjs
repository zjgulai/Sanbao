import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { loadConfig } from '../scripts/lib.mjs'
import {
  SAGE_URL_ROLE,
  SAGE_URL_SCHEME,
  buildSageUrlTypeEntry,
  plistHasUrlTypes,
  verifyPlistUrlTypes,
  writePlistUrlTypes,
} from '../scripts/write-url-types.mjs'

const SCRIPT = new URL('../scripts/write-url-types.mjs', import.meta.url).pathname

function createFixturePlist(dir, name = 'Info.plist') {
  const plistPath = join(dir, name)
  writeFileSync(
    plistPath,
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0"><dict>',
      '  <key>CFBundleName</key><string>Sage</string>',
      '  <key>CFBundleIdentifier</key><string>com.lute.sage</string>',
      '  <key>CFBundlePackageType</key><string>APPL</string>',
      '</dict></plist>',
      '',
    ].join('\n'),
    'utf8',
  )
  return plistPath
}

test('buildSageUrlTypeEntry derives Viewer role, bundleId.url name, and closed ["sage"] scheme', () => {
  const config = loadConfig()
  const entry = buildSageUrlTypeEntry(config.bundleId)
  assert.equal(entry.CFBundleTypeRole, SAGE_URL_ROLE)
  assert.equal(entry.CFBundleURLName, `${config.bundleId}.url`)
  assert.deepEqual([...entry.CFBundleURLSchemes], [SAGE_URL_SCHEME])
})

test('writePlistUrlTypes injects valid CFBundleURLTypes and is idempotent on replacement', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sage-url-plist-'))
  try {
    const plist = createFixturePlist(dir)
    assert.equal(plistHasUrlTypes(plist), false)

    const cliResult = spawnSync(process.execPath, [SCRIPT, plist, 'com.lute.sage'], {
      encoding: 'utf8',
    })
    assert.equal(cliResult.status, 0, cliResult.stderr)
    assert.equal(plistHasUrlTypes(plist), true)

    // Second invocation replaces cleanly without duplicating array items.
    writePlistUrlTypes(plist, 'com.lute.sage')
    const verified = verifyPlistUrlTypes(plist, 'com.lute.sage')
    assert.equal(verified.CFBundleURLName, 'com.lute.sage.url')
    assert.deepEqual([...verified.CFBundleURLSchemes], ['sage'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('verifyPlistUrlTypes fails closed on missing, tampered, or widened URL schemes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sage-url-plist-neg-'))
  try {
    const missingPlist = createFixturePlist(dir, 'Missing.plist')
    assert.throws(() => verifyPlistUrlTypes(missingPlist, 'com.lute.sage'), /missing CFBundleURLTypes/)

    const widenedPlist = createFixturePlist(dir, 'Widened.plist')
    writePlistUrlTypes(widenedPlist, 'com.lute.sage')
    const widen = spawnSync(
      '/usr/bin/plutil',
      ['-insert', 'CFBundleURLTypes.0.CFBundleURLSchemes.1', '-string', 'http', widenedPlist],
      { encoding: 'utf8' },
    )
    assert.equal(widen.status, 0, widen.stderr)
    assert.throws(() => verifyPlistUrlTypes(widenedPlist, 'com.lute.sage'), /CFBundleURLSchemes/)

    assert.throws(() => verifyPlistUrlTypes(widenedPlist, 'com.other.bundle'), /CFBundleURLName/)
    assert.throws(() => buildSageUrlTypeEntry('../evil'), /invalid CFBundleIdentifier/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
