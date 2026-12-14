#!/usr/bin/env node
/**
 * BC-20: Generate Squirrel.Mac static JSON update feed manifest for notarized release builds.
 * Never consumes unnotarized / internal artifacts (ADR-0539) or non-HTTPS URLs.
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { sha256File } from './lib.mjs'

export function buildUpdateManifest(input) {
  const version = typeof input?.version === 'string' ? input.version.trim() : ''
  if (version === '') throw new Error('write-update-manifest: version is required')
  if (input?.distribution !== 'release' || input?.notarized !== true) {
    throw new Error('write-update-manifest: update feed requires distribution=release and notarized=true (ADR-0539)')
  }
  const rawUrl = typeof input?.releaseUrl === 'string' ? input.releaseUrl.trim() : ''
  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error('write-update-manifest: releaseUrl must be a valid https:// URL')
  }
  if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '') {
    throw new Error('write-update-manifest: releaseUrl must use https:// with no embedded credentials')
  }
  const zipPath = typeof input?.zipPath === 'string' ? input.zipPath.trim() : ''
  if (zipPath === '') throw new Error('write-update-manifest: zipPath is required')
  const sha256 = sha256File(zipPath)
  const pubDate = typeof input?.pubDate === 'string' && input.pubDate.trim() !== ''
    ? input.pubDate.trim()
    : new Date().toISOString()
  const releaseUrl = parsed.toString()
  const releaseName = `Sage ${version}`
  const releaseNotes = typeof input?.notes === 'string' ? input.notes : ''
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
  }
}

function parseArgs(argv) {
  const flags = new Map()
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i]
    const value = argv[i + 1]
    if (!key?.startsWith('--') || value === undefined) {
      throw new Error('usage: node write-update-manifest.mjs --version <v> --zip <app.zip> --url <https://...> --receipt <notarization-receipt.json> --out <feed.json> [--notes "..."]')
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
    releaseUrl: args.get('url'),
    distribution: receipt.distribution ?? 'release',
    notarized: true,
    notes: args.get('notes') ?? '',
  })
  const tmpPath = `${outPath}.${process.pid}.tmp`
  writeFileSync(tmpPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o644 })
  renameSync(tmpPath, outPath)
  process.stdout.write(`write-update-manifest: wrote ${outPath} (version=${manifest.version}, sha256=${manifest.sha256})\n`)
}
