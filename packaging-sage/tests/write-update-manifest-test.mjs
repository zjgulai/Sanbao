import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const SCRIPT = new URL('../scripts/write-update-manifest.mjs', import.meta.url).pathname

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

function createFixture(t, version = '0.3.0') {
  const dir = mkdtempSync(join(tmpdir(), 'sage-update-manifest-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const zipPath = join(dir, `Sage-${version}-mac.zip`)
  const receiptPath = join(dir, 'receipt.json')
  writeFileSync(zipPath, `zip-payload-${version}`)
  writeFileSync(receiptPath, JSON.stringify({
    schemaVersion: 'sage.notarization-receipt.v1',
    status: 'Accepted',
    distribution: 'release',
  }))
  return { dir, zipPath, receiptPath }
}

function runCli(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })
}

test('write-update-manifest --dmg records dmg_url, dmg_sha256 and dmg_size_mb beside zip fields', (t) => {
  const { dir, zipPath, receiptPath } = createFixture(t)
  const dmgPath = join(dir, 'custom-Sage-0.3.0-arm64.dmg')
  const outPath = join(dir, 'latest-mac.json')
  const dmgPayload = Buffer.alloc(2 * 1024 * 1024 + 512, 7)
  writeFileSync(dmgPath, dmgPayload)

  const result = runCli([
    '--version', '0.3.0',
    '--zip', zipPath,
    '--dmg', dmgPath,
    '--dmg-url', 'https://updates.sage.example/releases/Sage-0.3.0-arm64.dmg',
    '--url', 'https://updates.sage.example/releases/Sage-0.3.0-mac.zip',
    '--receipt', receiptPath,
    '--out', outPath,
  ])
  assert.equal(result.status, 0, result.stderr)

  const manifest = JSON.parse(readFileSync(outPath, 'utf8'))
  assert.equal(manifest.version, '0.3.0')
  assert.equal(manifest.url, 'https://updates.sage.example/releases/Sage-0.3.0-mac.zip')
  assert.equal(manifest.sha256, sha256(readFileSync(zipPath)))
  assert.equal(manifest.dmg_url, 'https://updates.sage.example/releases/Sage-0.3.0-arm64.dmg')
  assert.equal(manifest.dmg_sha256, sha256(dmgPayload))
  assert.match(manifest.dmg_sha256, /^[a-f0-9]{64}$/u)
  assert.equal(manifest.dmg_size_mb, 2)
  assert.equal(manifest.releases[0].updateTo.url, manifest.url)
  assert.equal('dmg_sha256' in manifest.releases[0].updateTo, false)
})

test('write-update-manifest auto-detects sibling Sage-<version>-arm64.dmg and derives dmg_url', (t) => {
  const { dir, zipPath, receiptPath } = createFixture(t, '0.3.0')
  const dmgPath = join(dir, 'Sage-0.3.0-arm64.dmg')
  const outPath = join(dir, 'latest-mac.json')
  const dmgPayload = Buffer.alloc(1024 * 1024 + 512, 4)
  writeFileSync(dmgPath, dmgPayload)

  const result = runCli([
    '--version', '0.3.0',
    '--zip', zipPath,
    '--url', 'https://updates.sage.example/releases/Sage-0.3.0-mac.zip',
    '--receipt', receiptPath,
    '--out', outPath,
  ])
  assert.equal(result.status, 0, result.stderr)

  const manifest = JSON.parse(readFileSync(outPath, 'utf8'))
  assert.equal(manifest.dmg_url, 'https://updates.sage.example/releases/Sage-0.3.0-arm64.dmg')
  assert.equal(manifest.dmg_sha256, sha256(dmgPayload))
  assert.ok(manifest.dmg_size_mb > 0)
  assert.equal(manifest.sha256, sha256(readFileSync(zipPath)))
})

test('write-update-manifest without a DMG keeps the legacy zip-only shape', (t) => {
  const { dir, zipPath, receiptPath } = createFixture(t, '0.3.0')
  const outPath = join(dir, 'latest-mac.json')
  const result = runCli([
    '--version', '0.3.0',
    '--zip', zipPath,
    '--url', 'https://updates.sage.example/releases/Sage-0.3.0-mac.zip',
    '--receipt', receiptPath,
    '--out', outPath,
  ])
  assert.equal(result.status, 0, result.stderr)
  const manifest = JSON.parse(readFileSync(outPath, 'utf8'))
  assert.equal('dmg_url' in manifest, false)
  assert.equal('dmg_sha256' in manifest, false)
  assert.equal('dmg_size_mb' in manifest, false)
  assert.equal(manifest.sha256, sha256(readFileSync(zipPath)))
})

test('write-update-manifest rejects bad DMG inputs and non-release or unaccepted receipts', (t) => {
  const { dir, zipPath, receiptPath } = createFixture(t, '0.3.0')
  const dmgPath = join(dir, 'Sage-0.3.0-arm64.dmg')
  const outPath = join(dir, 'latest-mac.json')
  writeFileSync(dmgPath, 'dmg')
  const baseArgs = [
    '--version', '0.3.0',
    '--zip', zipPath,
    '--url', 'https://updates.sage.example/releases/Sage-0.3.0-mac.zip',
    '--receipt', receiptPath,
    '--out', outPath,
  ]

  const missingDmg = runCli([...baseArgs, '--dmg', join(dir, 'missing.dmg')])
  assert.notEqual(missingDmg.status, 0)
  assert.match(missingDmg.stderr, /dmgPath not found/u)

  const insecureDmgUrl = runCli([...baseArgs, '--dmg', dmgPath, '--dmg-url', 'http://updates.sage.example/Sage.dmg'])
  assert.notEqual(insecureDmgUrl.status, 0)
  assert.match(insecureDmgUrl.stderr, /https:\/\//u)

  const credentialsDmgUrl = runCli([...baseArgs, '--dmg', dmgPath, '--dmg-url', 'https://u:p@updates.sage.example/Sage.dmg'])
  assert.notEqual(credentialsDmgUrl.status, 0)
  assert.match(credentialsDmgUrl.stderr, /embedded credentials/u)

  const dmgUrlWithoutDmgDir = mkdtempSync(join(tmpdir(), 'sage-update-manifest-nodmg-'))
  t.after(() => rmSync(dmgUrlWithoutDmgDir, { recursive: true, force: true }))
  const cleanZipPath = join(dmgUrlWithoutDmgDir, 'Sage-0.3.0-mac.zip')
  const cleanReceiptPath = join(dmgUrlWithoutDmgDir, 'receipt.json')
  writeFileSync(cleanZipPath, 'zip-without-dmg')
  writeFileSync(cleanReceiptPath, JSON.stringify({
    schemaVersion: 'sage.notarization-receipt.v1',
    status: 'Accepted',
    distribution: 'release',
  }))
  const orphanDmgUrl = runCli([
    '--version', '0.3.0',
    '--zip', cleanZipPath,
    '--dmg-url', 'https://updates.sage.example/releases/Sage-0.3.0-arm64.dmg',
    '--url', 'https://updates.sage.example/releases/Sage-0.3.0-mac.zip',
    '--receipt', cleanReceiptPath,
    '--out', join(dmgUrlWithoutDmgDir, 'latest-mac.json'),
  ])
  assert.notEqual(orphanDmgUrl.status, 0)
  assert.match(orphanDmgUrl.stderr, /dmgUrl requires/u)

  const internalReceipt = join(dir, 'internal-receipt.json')
  writeFileSync(internalReceipt, JSON.stringify({
    schemaVersion: 'sage.notarization-receipt.v1',
    status: 'Accepted',
    distribution: 'internal',
  }))
  const nonRelease = runCli([
    '--version', '0.3.0',
    '--zip', zipPath,
    '--url', 'https://updates.sage.example/releases/Sage-0.3.0-mac.zip',
    '--receipt', internalReceipt,
    '--out', outPath,
  ])
  assert.notEqual(nonRelease.status, 0)
  assert.match(nonRelease.stderr, /distribution=release/u)
})
