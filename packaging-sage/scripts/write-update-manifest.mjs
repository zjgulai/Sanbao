/**
 * BC-20: Generate Squirrel.Mac static JSON update feed manifest for notarized release builds.
 * Never consumes unnotarized / internal artifacts (ADR-0539) or non-HTTPS URLs.
 *
 * SANBAO-19 / XREPO-07: requires the paired notarized DMG (`dmg_url`, `dmg_sha256`,
 * `dmg_size_mb`) from `--dmg` or a sibling `Sage-<version>-arm64.dmg` beside the zip, while
 * keeping the legacy zip fields (`url`, `sha256`) intact for Squirrel.Mac compatibility.
 */
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { assertRegularFile, sha256File } from './lib.mjs'

function validateHttpsUrl(rawUrl, label) {
  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error(`write-update-manifest: ${label} must be a valid https:// URL`)
  }
  if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '') {
    throw new Error(`write-update-manifest: ${label} must use https:// with no embedded credentials`)
  }
  return parsed
}

function resolveDmgPath(input, version, zipPath, rawDmgUrl) {
  const explicit = typeof input?.dmgPath === 'string' ? input.dmgPath.trim() : ''
  if (explicit !== '') {
    return assertRegularFile(explicit, 'write-update-manifest: dmgPath')
  }
  const sibling = join(dirname(zipPath), `Sage-${version}-arm64.dmg`)
  if (existsSync(sibling)) {
    return assertRegularFile(sibling, 'write-update-manifest: sibling DMG')
  }
  if (rawDmgUrl !== '') {
    validateHttpsUrl(rawDmgUrl, 'dmgUrl')
    throw new Error('write-update-manifest: dmgUrl requires --dmg or a sibling Sage-<version>-arm64.dmg')
  }
  throw new Error(`write-update-manifest: DMG is required (pass --dmg or place Sage-${version}-arm64.dmg beside the zip)`)
}

export function buildUpdateManifest(input) {
  const version = typeof input?.version === 'string' ? input.version.trim() : ''
  if (version === '') throw new Error('write-update-manifest: version is required')
  if (input?.distribution !== 'release' || input?.notarized !== true) {
    throw new Error('write-update-manifest: update feed requires distribution=release and notarized=true (ADR-0539)')
  }
  const rawUrl = typeof input?.releaseUrl === 'string' ? input.releaseUrl.trim() : ''
  const parsed = validateHttpsUrl(rawUrl, 'releaseUrl')
  const zipPath = typeof input?.zipPath === 'string' ? input.zipPath.trim() : ''
  if (zipPath === '') throw new Error('write-update-manifest: zipPath is required')
  const sha256 = sha256File(zipPath)
  const pubDate = typeof input?.pubDate === 'string' && input.pubDate.trim() !== ''
    ? input.pubDate.trim()
    : new Date().toISOString()
  const releaseUrl = parsed.toString()
  const releaseName = `Sage ${version}`
  const releaseNotes = typeof input?.notes === 'string' ? input.notes : ''

  const rawDmgUrl = typeof input?.dmgUrl === 'string' ? input.dmgUrl.trim() : ''
  const dmgPath = resolveDmgPath(input, version, zipPath, rawDmgUrl)
  const dmgSizeBytes = statSync(dmgPath).size
  if (dmgSizeBytes <= 0) {
    throw new Error(`write-update-manifest: DMG is empty: ${dmgPath}`)
  }
  const dmgUrl = rawDmgUrl !== ''
    ? validateHttpsUrl(rawDmgUrl, 'dmgUrl').toString()
    : new URL(basename(dmgPath), parsed).toString()
  const dmgSha256 = sha256File(dmgPath)
  const dmgSizeMb = dmgSizeBytes / (1024 * 1024)

  return {
    currentRelease: version,
    releases: [
      {
        version,
        updateTo: {
          version,
          pub_date: pubDate,
          notes: releaseNotes,
          name: releaseName,
          url: releaseUrl,
          sha256,
        },
      },
    ],
    url: releaseUrl,
    name: releaseName,
    version,
    notes: releaseNotes,
    pub_date: pubDate,
    sha256,
    dmg_url: dmgUrl,
    dmg_sha256: dmgSha256,
    dmg_size_mb: dmgSizeMb,
  }
}

function parseArgs(argv) {
  const flags = new Map()
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i]
    const value = argv[i + 1]
    if (!key?.startsWith('--') || value === undefined) {
      throw new Error('usage: node write-update-manifest.mjs --version <v> --zip <app.zip> --url <https://...> --receipt <notarization-receipt.json> --out <feed.json> [--notes "..."] [--dmg <Sage-arm64.dmg>] [--dmg-url <https://...>]')
    }
    flags.set(key.slice(2), value)
  }
  return flags
}

const isEntrypoint = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isEntrypoint) {
  const args = parseArgs(process.argv.slice(2))
  const receiptPath = args.get('receipt')
  const outPath = args.get('out')
  if (!receiptPath || !outPath) {
    throw new Error('write-update-manifest: --receipt and --out are required')
  }
  const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'))
  if (receipt?.schemaVersion !== 'sage.notarization-receipt.v1' || receipt?.status !== 'Accepted') {
    throw new Error('write-update-manifest: notarization receipt must have schema sage.notarization-receipt.v1 and status Accepted')
  }
  const manifest = buildUpdateManifest({
    version: args.get('version'),
    zipPath: args.get('zip'),
    dmgPath: args.get('dmg'),
    dmgUrl: args.get('dmg-url'),
    releaseUrl: args.get('url'),
    distribution: receipt.distribution ?? 'release',
    notarized: true,
    notes: args.get('notes') ?? '',
  })
  const tmpPath = `${outPath}.${process.pid}.tmp`
  writeFileSync(tmpPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o644 })
  renameSync(tmpPath, outPath)
  process.stdout.write(`write-update-manifest: wrote ${outPath} (version=${manifest.version}, sha256=${manifest.sha256}, dmg_sha256=${manifest.dmg_sha256})\n`)
}
