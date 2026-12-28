#!/usr/bin/env node
/**
 * Build the static Zero-Fork Web Harness bundle into `dist/web-harness/` (or `--out <dir>`).
 * Reuses `esbuild`, generates theme/font CSS from the single-source TypeScript modules,
 * rewrites `url(/assets/fonts/` to `url(./assets/fonts/`, and emits zero `.map` files.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { build } from 'esbuild'
import { assertExpertProjectionCurrent, loadThemedExpertAvatarAssets } from '../../../scripts/experts/renderer-assets.mjs'
import { assertFontContractCurrent, loadFontRendererAssets } from '../../../scripts/fonts/font-assets.mjs'
import { cssCommentStripPlugin, precompiledDesktopStylesPlugin } from './css-comment-strip.mjs'

const shellRoot = fileURLToPath(new URL('..', import.meta.url))
export const DEFAULT_WEB_HARNESS_OUT_DIR = join(shellRoot, 'dist', 'web-harness')
const productConfigPath = join(shellRoot, '..', '..', 'packaging-sage', 'product.json')
const productVersion = (() => {
  const parsed = JSON.parse(readFileSync(productConfigPath, 'utf8'))
  const version = typeof parsed.version === 'string' ? parsed.version.trim() : ''
  if (!/^\d+\.\d+\.\d+$/u.test(version)) {
    throw new Error(`packaging-sage/product.json version must match SemVer (got ${JSON.stringify(parsed.version)})`)
  }
  return version
})()

async function compileHeadStyles() {
  const result = await build({
    stdin: {
      contents: [
        "import { SAGE_FONT_FACE_CSS, SAGE_STYLE_FONT_CSS } from './src/product/fonts.js'",
        "import { renderSageDensityTokenCss, renderSageStyleTokenCss, renderSageTextScaleTokenCss, renderSageThemeTokenCss } from './src/product/theme-tokens.js'",
        "import { renderSageMotionTokenCss } from './src/product/motion-tokens.js'",
        'export const HEAD_CSS = [',
        "  SAGE_FONT_FACE_CSS.replaceAll('url(/assets/fonts/', 'url(./assets/fonts/'),",
        '  SAGE_STYLE_FONT_CSS,',
        '  renderSageThemeTokenCss(),',
        '  renderSageMotionTokenCss(),',
        '  renderSageDensityTokenCss(),',
        '  renderSageTextScaleTokenCss(),',
        '  renderSageStyleTokenCss(),',
        "  'html,body{height:100%;overflow:hidden;overscroll-behavior:none}body{margin:0;background:var(--sage-canvas);color:var(--sage-ink)}',",
        "].join('\\n')",
      ].join('\n'),
      resolveDir: shellRoot,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    logLevel: 'silent',
  })
  const mod = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)
  return mod.HEAD_CSS
}

function collectFilesRecursive(dir) {
  const found = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...collectFilesRecursive(full))
    else found.push(full)
  }
  return found
}

export async function buildWebHarness(options = {}) {
  const outDir = resolve(options.outDir ?? DEFAULT_WEB_HARNESS_OUT_DIR)
  const lockOffline = options.lockOffline === true
  const withBaselines = options.withBaselines === true
  const baselinePngDir = resolve(options.baselinePngDir ?? join(shellRoot, '..', '..', 'tmp', 'stitch-baseline-27'))
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })

  const { avatarAssets } = assertExpertProjectionCurrent()
  const themedAvatarAssets = loadThemedExpertAvatarAssets()
  assertFontContractCurrent()
  const { fontAssets } = loadFontRendererAssets()

  const bundleResult = await build({
    entryPoints: [join(shellRoot, 'src/web-harness/main.tsx')],
    bundle: true,
    write: false,
    sourcemap: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    charset: 'utf8',
    minify: true,
    jsx: 'automatic',
    legalComments: 'none',
    define: {
      'process.env.NODE_ENV': '"production"',
      __SAGE_PRODUCT_VERSION__: JSON.stringify(productVersion),
      __SAGE_HARNESS_LOCK_OFFLINE__: lockOffline ? 'true' : 'false',
      __SAGE_HARNESS_BUNDLED_BASELINES__: withBaselines ? 'true' : 'false',
    },
    logLevel: 'silent',
    plugins: [precompiledDesktopStylesPlugin(), cssCommentStripPlugin()],
  })
  if (bundleResult.outputFiles.length !== 1) {
    throw new Error(`build-web-harness expected 1 JS output, got ${bundleResult.outputFiles.length}`)
  }

  const bundleJs = bundleResult.outputFiles[0].text.replaceAll('url(/assets/', 'url(./assets/')
  const headCss = await compileHeadStyles()
  const indexHtml = [
    '<!doctype html>',
    '<html lang="zh-CN" data-theme="sage" data-sage-theme-effective="light" data-sage-density="comfortable" data-sage-style="sage" data-sage-text-scale="standard">',
    '<head>',
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    '  <meta name="robots" content="noindex, nofollow">',
    `  <meta name="sage-app-version" content="${productVersion}">`,
    '  <link rel="icon" href="data:,">',
    '  <title>Sage Web Workbench</title>',
    `  <style>${headCss}</style>`,
    '</head>',
    '<body>',
    '  <div id="sage-desktop-root"></div>',
    '  <script src="./harness.js"></script>',
    '</body>',
    '</html>',
    '',
  ].join('\n')

  writeFileSync(join(outDir, 'harness.js'), bundleJs, 'utf8')
  writeFileSync(join(outDir, 'index.html'), indexHtml, 'utf8')

  const allBinaryAssets = { ...fontAssets, ...avatarAssets, ...themedAvatarAssets }
  for (const [assetUrl, b64] of Object.entries(allBinaryAssets)) {
    const rel = assetUrl.replace(/^\/+/u, '')
    const target = join(outDir, rel)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, Buffer.from(b64, 'base64'))
  }

  let baselinePngCount = 0
  if (withBaselines && existsSync(baselinePngDir)) {
    const targetBaselineDir = join(outDir, '__stitch_v2_png')
    mkdirSync(targetBaselineDir, { recursive: true })
    for (const entry of readdirSync(baselinePngDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.png')) {
        copyFileSync(join(baselinePngDir, entry.name), join(targetBaselineDir, entry.name))
        baselinePngCount += 1
      }
    }
  }

  const emittedFiles = collectFilesRecursive(outDir)
  const mapFiles = emittedFiles.filter((file) => file.endsWith('.map'))
  if (mapFiles.length > 0) {
    throw new Error(`build-web-harness emitted forbidden .map files: ${mapFiles.join(', ')}`)
  }

  const summary = {
    outDir,
    lockOffline,
    withBaselines,
    baselinePngCount,
    bundleBytes: Buffer.byteLength(bundleJs),
    htmlBytes: Buffer.byteLength(indexHtml),
    fontCount: Object.keys(fontAssets).length,
    themedAvatarCount: Object.keys(themedAvatarAssets).length,
    fallbackAvatarCount: Object.keys(avatarAssets).length,
    totalFiles: emittedFiles.length,
  }
  return summary
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const outIdx = process.argv.indexOf('--out')
  const outDir = outIdx >= 0 && process.argv[outIdx + 1] ? process.argv[outIdx + 1] : undefined
  const lockOffline = process.argv.includes('--lock-offline')
  const withBaselines = process.argv.includes('--with-baselines')
  const summary = await buildWebHarness({
    ...(outDir === undefined ? {} : { outDir }),
    lockOffline,
    withBaselines,
  })
  process.stdout.write(`build-web-harness: ${JSON.stringify(summary)}\n`)
}
