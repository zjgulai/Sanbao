#!/usr/bin/env node
/** Build the retained renderer and default desktop as independently guarded, self-contained scripts. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { build } from 'esbuild'
import { assertExpertProjectionCurrent, loadThemedExpertAvatarAssets } from '../../../scripts/experts/renderer-assets.mjs'
import { assertFontContractCurrent, loadFontRendererAssets } from '../../../scripts/fonts/font-assets.mjs'

import { cssCommentStripPlugin, precompiledDesktopStylesPlugin } from './css-comment-strip.mjs'

const shellRoot = fileURLToPath(new URL('..', import.meta.url))
const productConfigPath = join(shellRoot, '..', '..', 'packaging-sage', 'product.json')
const productVersion = (() => {
  const parsed = JSON.parse(readFileSync(productConfigPath, 'utf8'))
  const version = typeof parsed.version === 'string' ? parsed.version.trim() : ''
  if (!/^\d+\.\d+\.\d+$/u.test(version)) {
    throw new Error(`packaging-sage/product.json version must match SemVer (got ${JSON.stringify(parsed.version)})`)
  }
  return version
})()
/** ADR-0544 established the shipped renderer budget; ADR-0545 raised it for BR-40; ADR-0547 for X-C04/X-C05; ADR-0591 for CUX-01..04; ADR-0592 for MKB-09.
 *  ADR-0599 temporarily lifted the 5,495,000-byte cap pending Wave 2E/2F completion.
 *  ADR-0608 (Option C, 2026-12-03) shrank SAGE_EXPERT_AVATARS (256x256 WebP) and SAGE_FONT_FILES (Noto Sans SC wght=600 subset),
 *  bringing desktop-bundle.js down from 5,611,505 B to ~3.27 MB and reinstating a 3,600,000-byte hard cap.
 *  ADR-0725 (Wave D5, 2026-12-27) sets the hard cap to 3,650,000 B for the Wave D1–D5 Atelier 3.0 & DSH runtime closures. */
const MAX_DESKTOP_BUNDLE_BYTES = 3_650_000

async function bundleRenderer(entry, output, exportName, assets, fontAssets) {
  const outFile = join(shellRoot, output)
  const result = await build({
    entryPoints: [join(shellRoot, entry)],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    charset: 'utf8',
    minify: true,
    jsx: 'automatic',
    legalComments: 'none',
    define: { 'process.env.NODE_ENV': '"production"', __SAGE_PRODUCT_VERSION__: JSON.stringify(productVersion) },
    logLevel: 'silent',
    plugins: [precompiledDesktopStylesPlugin(), cssCommentStripPlugin()],
  })

  if (result.outputFiles.length !== 1) {
    throw new Error(`build-renderer expected exactly one output file, got ${result.outputFiles.length}`)
  }
  // The bundle is inlined into a <script> element, where a literal `<!--` opens the HTML
  // script-data-escaped state and a later `</script>` could then terminate the bundle early.
  // Legitimate dependency strings (highlight.js xml/csharp grammars) ship `<!--` inside string
  // and regex literals, so escape the leading `<` as \x3c — byte-identical at runtime in every
  // position `<!--` can legally occupy — then assert the shipped bytes stay clean.
  const js = result.outputFiles[0].text.replaceAll('<!--', '\\x3c!--')
  if (/<\/script/iu.test(js)) throw new Error('build-renderer output contains a </script terminator')
  if (js.includes('<!--')) throw new Error('build-renderer output contains an HTML comment opener')

  const jsBytes = Buffer.byteLength(js)
  const avatarBytes = assets === undefined ? 0 : Buffer.byteLength(JSON.stringify(assets))
  const fontBytes = fontAssets === undefined ? 0 : Buffer.byteLength(JSON.stringify(fontAssets))
  const outDir = dirname(outFile)
  let imports = ''
  if (assets !== undefined) {
    const avatarsFile = join(outDir, 'desktop-assets-avatars.js')
    const avatarsPayload = `export const SAGE_EXPERT_AVATARS = Object.freeze(${JSON.stringify(assets)})\n`
    writeDesktopBundle(avatarsFile, avatarsPayload, { jsBytes: 0, avatarBytes, fontBytes: 0 })
    imports += `export { SAGE_EXPERT_AVATARS } from './desktop-assets-avatars.js'\n`
  }
  if (fontAssets !== undefined) {
    const fontsFile = join(outDir, 'desktop-assets-fonts.js')
    const fontsPayload = `export const SAGE_FONT_FILES = Object.freeze(${JSON.stringify(fontAssets)})\n`
    if (Buffer.byteLength(fontsPayload) > 1_600_000) {
      throw new Error(`build-renderer font budget exceeded: ${fontsFile} is ${Buffer.byteLength(fontsPayload)} bytes (cap 1600000)`)
    }
    writeDesktopBundle(fontsFile, fontsPayload, { jsBytes: 0, avatarBytes: 0, fontBytes })
    imports += `export { SAGE_FONT_FILES } from './desktop-assets-fonts.js'\n`
  }
  const payload = `export const ${exportName} = ${encodeJsStringAsTemplateLiteral(js)}\n${imports}`
  writeDesktopBundle(outFile, payload, { jsBytes, avatarBytes: 0, fontBytes: 0 })
}

/**
 * Serialize a bundled JS string as an ES template literal instead of `JSON.stringify` so tens of
 * thousands of double quotes in minified JS/CSS are not escaped as `\"` (~102 KB overhead), while
 * verifying 100% bit-for-bit runtime roundtrip identity before emitting (`ADR-0692`).
 */
export function encodeJsStringAsTemplateLiteral(str) {
  const escaped = str
    .replaceAll('\\', '\\\\')
    .replaceAll('`', '\\`')
    .replaceAll('${', '\\${')
    .replaceAll('\r', '\\r')
  const literal = `\`${escaped}\``
  const evaluated = new Function(`return ${literal}`)()
  assert.equal(evaluated, str, 'encodeJsStringAsTemplateLiteral roundtrip mismatch')
  return literal
}

export function writeDesktopBundle(outFile, payload, { jsBytes, avatarBytes, fontBytes }) {
  const payloadBytes = Buffer.byteLength(payload)
  if (payloadBytes > MAX_DESKTOP_BUNDLE_BYTES) {
    throw new Error(`build-renderer budget exceeded: ${outFile} is ${payloadBytes} bytes (cap ${MAX_DESKTOP_BUNDLE_BYTES}; js ${jsBytes}, avatars ${avatarBytes}, fonts ${fontBytes})`)
  }
  mkdirSync(dirname(outFile), { recursive: true })
  // Parallel window probes build the same output; each needs its own atomic write.
  const tmpFile = `${outFile}.${process.pid}.${Date.now().toString(36)}.tmp`
  writeFileSync(tmpFile, payload)
  renameSync(tmpFile, outFile)
  process.stdout.write(`build-renderer: wrote ${outFile} (bundle ${jsBytes} bytes, avatars ${avatarBytes} bytes, fonts ${fontBytes} bytes, file ${payloadBytes} bytes)\n`)
}

/** `lib/main/desktop-bundle.js` is statically imported by the main process. A tree whose
 *  renderer build fails (stale expert projection, esbuild error) must keep the named
 *  "build is missing" failure surface, not crash with a module-not-found at launch — so
 *  seed the empty placeholder here, before any step that can throw. This script stays the
 *  only writer of that path: the bundle emit below is an atomic rename over it. */
function seedDesktopBundlePlaceholder() {
  const outFile = join(shellRoot, 'lib/main/desktop-bundle.js')
  if (existsSync(outFile)) return
  mkdirSync(dirname(outFile), { recursive: true })
  const tmpFile = `${outFile}.${process.pid}.${Date.now().toString(36)}.tmp`
  writeFileSync(tmpFile, "export const SAGE_DESKTOP_BUNDLE = ''\nexport const SAGE_EXPERT_AVATARS = Object.freeze({})\nexport const SAGE_FONT_FILES = Object.freeze({})\n")
  renameSync(tmpFile, outFile)
  process.stdout.write(`build-renderer: seeded placeholder ${outFile}\n`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seedDesktopBundlePlaceholder()
  const { avatarAssets } = assertExpertProjectionCurrent()
  const themedAvatarAssets = loadThemedExpertAvatarAssets()
  assertFontContractCurrent()
  const { fontAssets } = loadFontRendererAssets()
  await bundleRenderer(
    'src/product/app/desktop/main.tsx',
    'lib/main/desktop-bundle.js',
    'SAGE_DESKTOP_BUNDLE',
    { ...avatarAssets, ...themedAvatarAssets },
    fontAssets,
  )
}
