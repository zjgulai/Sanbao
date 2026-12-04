#!/usr/bin/env node
// Build-sealed font assets for the Sage document. Mirrors scripts/experts/renderer-assets.mjs:
// source files live in assets/fonts/, bytes are sealed into lib/main/desktop-bundle.js at build
// time and served by main under /assets/fonts/* — request paths never become filesystem paths.
// The @font-face rules and the family stack live in src/product/fonts.ts (one authored home);
// --check verifies the sealed manifest still agrees with that contract.
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
export const defaultFontAssetsRoot = join(repoRoot, 'assets/fonts')
const defaultContract = join(repoRoot, 'apps/sage-shell/src/product/fonts.ts')

// The shipped set is explicit: adding a font is a deliberate product decision, not a glob.
export const EXPECTED_FONTS = Object.freeze([
  { file: 'manrope-var.woff2', urlPath: '/assets/fonts/manrope-var.woff2', family: 'Manrope', license: 'manrope-OFL.txt' },
  { file: 'noto-sans-sc-600.woff2', urlPath: '/assets/fonts/noto-sans-sc-600.woff2', family: 'Noto Sans SC', license: 'noto-sans-sc-OFL.txt' },
])

const WOFF2_MAGIC = Buffer.from('wOF2', 'ascii')
const MAX_FONT_BYTES = 700 * 1024

function readAsset(root, path, maximumBytes) {
  // Every segment is checked: a trusted leaf name does not make a symlinked parent safe.
  let current = root
  for (const part of path.split('/')) {
    current = join(current, part)
    if (lstatSync(current).isSymbolicLink()) throw new Error(`Symlink in font asset: ${path}`)
  }
  const stat = lstatSync(current)
  if (!stat.isFile() || stat.size === 0 || stat.size > maximumBytes) throw new Error(`Invalid font asset: ${path}`)
  return readFileSync(current)
}

export function loadFontRendererAssets(assetsRoot = defaultFontAssetsRoot) {
  const rootStat = lstatSync(assetsRoot)
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error('Invalid font assets root')
  const files = readdirSync(assetsRoot).sort()
  for (const entry of EXPECTED_FONTS) {
    if (!files.includes(entry.file)) throw new Error(`Missing font asset: ${entry.file}`)
    const bytes = readAsset(assetsRoot, entry.file, MAX_FONT_BYTES)
    if (bytes.subarray(0, 4).compare(WOFF2_MAGIC) !== 0) throw new Error(`Invalid WOFF2 font: ${entry.file}`)
    const license = readAsset(assetsRoot, entry.license, 64 * 1024).toString('utf8')
    if (!license.includes('SIL OPEN FONT LICENSE')) throw new Error(`Missing OFL license: ${entry.license}`)
  }
  const fontAssets = Object.create(null)
  for (const entry of EXPECTED_FONTS) {
    fontAssets[entry.urlPath] = readAsset(assetsRoot, entry.file, MAX_FONT_BYTES).toString('base64')
  }
  return { fontAssets }
}

export function assertFontContractCurrent(assetsRoot = defaultFontAssetsRoot, contract = defaultContract) {
  loadFontRendererAssets(assetsRoot)
  const source = readFileSync(contract, 'utf8')
  for (const entry of EXPECTED_FONTS) {
    if (!source.includes(entry.urlPath)) throw new Error(`Font contract missing url: ${entry.urlPath}`)
    if (!source.includes(entry.family)) throw new Error(`Font contract missing family: ${entry.family}`)
  }
  return EXPECTED_FONTS.length
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, ...extra] = process.argv.slice(2)
  if (!['--check'].includes(mode) || extra.length > 0) {
    throw new Error('Usage: node scripts/fonts/font-assets.mjs --check')
  }
  const count = assertFontContractCurrent()
  console.log(`Font assets check: ${count} fonts sealed and contract-current`)
}
