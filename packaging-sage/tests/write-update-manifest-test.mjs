import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

test('write-update-manifest --dmg records dmg_url, dmg_sha256 and precise dmg_size_mb beside zip fields', (t) => {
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
  assert.equal(manifest.currentRelease, '0.3.0')
  assert.equal(manifest.version, '0.3.0')
  assert.equal(manifest.name, 'Sage 0.3.0')
  assert.equal(manifest.notes, '')
  assert.match(manifest.pub_date, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u)
  assert.equal(manifest.url, 'https://updates.sage.example/releases/Sage-0.3.0-mac.zip')
  assert.equal(manifest.sha256, sha256(readFileSync(zipPath)))
  assert.match(manifest.sha256, /^[a-f0-9]{64}$/u)
  assert.equal(manifest.dmg_url, 'https://updates.sage.example/releases/Sage-0.3.0-arm64.dmg')
  assert.equal(manifest.dmg_sha256, sha256(dmgPayload))
  assert.match(manifest.dmg_sha256, /^[a-f0-9]{64}$/u)
  assert.equal(manifest.dmg_size_mb, (2 * 1024 * 1024 + 512) / (1024 * 1024))
  assert.equal(manifest.releases[0].version, '0.3.0')
  assert.equal(manifest.releases[0].updateTo.url, manifest.url)
  assert.equal(manifest.releases[0].updateTo.sha256, manifest.sha256)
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
  assert.equal(manifest.dmg_size_mb, (1024 * 1024 + 512) / (1024 * 1024))
  assert.ok(manifest.dmg_size_mb > 0)
  assert.equal(manifest.sha256, sha256(readFileSync(zipPath)))
})

test('write-update-manifest rejects missing DMG when neither --dmg nor a sibling DMG exists', (t) => {
  const { dir, zipPath, receiptPath } = createFixture(t, '0.3.0')
  const outPath = join(dir, 'latest-mac.json')
  const result = runCli([
    '--version', '0.3.0',
    '--zip', zipPath,
    '--url', 'https://updates.sage.example/releases/Sage-0.3.0-mac.zip',
    '--receipt', receiptPath,
    '--out', outPath,
  ])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /DMG is required/u)
  assert.equal(existsSync(outPath), false)
})

test('write-update-manifest emits a strictly positive precise dmg_size_mb for a tiny DMG', (t) => {
  const { dir, zipPath, receiptPath } = createFixture(t, '0.3.0')
  const dmgPath = join(dir, 'tiny.dmg')
  const outPath = join(dir, 'latest-mac.json')
  const dmgPayload = Buffer.alloc(512, 9)
  writeFileSync(dmgPath, dmgPayload)

  const result = runCli([
    '--version', '0.3.0',
    '--zip', zipPath,
    '--dmg', dmgPath,
    '--url', 'https://updates.sage.example/releases/Sage-0.3.0-mac.zip',
    '--receipt', receiptPath,
    '--out', outPath,
  ])
  assert.equal(result.status, 0, result.stderr)

  const manifest = JSON.parse(readFileSync(outPath, 'utf8'))
  assert.equal(typeof manifest.dmg_size_mb, 'number')
  assert.ok(Number.isFinite(manifest.dmg_size_mb))
  assert.ok(manifest.dmg_size_mb > 0)
  assert.equal(manifest.dmg_size_mb, dmgPayload.length / (1024 * 1024))
  assert.equal(manifest.dmg_url, 'https://updates.sage.example/releases/tiny.dmg')
  assert.equal(manifest.dmg_sha256, sha256(dmgPayload))
})

test('write-update-manifest rejects an empty sibling DMG', (t) => {
  const { dir, zipPath, receiptPath } = createFixture(t, '0.3.0')
  const siblingDmgPath = join(dir, 'Sage-0.3.0-arm64.dmg')
  const outPath = join(dir, 'latest-mac.json')
  writeFileSync(siblingDmgPath, Buffer.alloc(0))

  const result = runCli([
    '--version', '0.3.0',
    '--zip', zipPath,
    '--url', 'https://updates.sage.example/releases/Sage-0.3.0-mac.zip',
    '--receipt', receiptPath,
    '--out', outPath,
  ])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /DMG is empty/u)
  assert.equal(existsSync(outPath), false)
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
  assert.match(missingDmg.stderr, /dmgPath is missing/u)

  const emptyDmg = join(dir, 'empty.dmg')
  writeFileSync(emptyDmg, Buffer.alloc(0))
  const emptyDmgResult = runCli([...baseArgs, '--dmg', emptyDmg])
  assert.notEqual(emptyDmgResult.status, 0)
  assert.match(emptyDmgResult.stderr, /DMG is empty/u)
  assert.equal(existsSync(outPath), false)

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
    '--dmg', dmgPath,
    '--url', 'https://updates.sage.example/releases/Sage-0.3.0-mac.zip',
    '--receipt', internalReceipt,
    '--out', outPath,
  ])
  assert.notEqual(nonRelease.status, 0)
  assert.match(nonRelease.stderr, /distribution=release/u)

  const unacceptedReceipt = join(dir, 'unaccepted-receipt.json')
  writeFileSync(unacceptedReceipt, JSON.stringify({
    schemaVersion: 'sage.notarization-receipt.v1',
    status: 'Invalid',
    distribution: 'release',
  }))
  const unaccepted = runCli([
    '--version', '0.3.0',
    '--zip', zipPath,
    '--dmg', dmgPath,
    '--url', 'https://updates.sage.example/releases/Sage-0.3.0-mac.zip',
    '--receipt', unacceptedReceipt,
    '--out', outPath,
  ])
  assert.notEqual(unaccepted.status, 0)
  assert.match(unaccepted.stderr, /status Accepted/u)
})
