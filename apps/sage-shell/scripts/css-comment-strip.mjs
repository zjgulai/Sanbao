/**
 * Build-time removal of CSS comments and static CSS minification for desktop style sheets.
 *
 * The sheets are TypeScript template strings, so CSS comments and formatting whitespace ship
 * inside string literals unless stripped before esbuild bundles JS. Comments stay in source for
 * maintainers, and `stripCssComments` + `esbuild` CSS minification compact static chunks at
 * build time against `desktop-bundle.js` byte budgets (`ADR-0594 D2`).
 *
 * Only a comment that starts its own line is removed by `stripCssComments`; a slash-star inside
 * a declaration value is left alone. Template literals containing `${...}` or `\` stay untouched.
 */
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, transform } from 'esbuild'

const shellRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

// esbuild compiles this filter as a Go regular expression, which rejects the `u` flag.
const STYLE_SHEET = /[\\/]product[\\/]app[\\/]desktop(?:[\\/][a-z0-9-]+)?[\\/]styles(?:-[a-z0-9-]+)?\.ts$/
const ENTRY_DESKTOP_STYLES = /[\\/]product[\\/]app[\\/]desktop[\\/]styles\.ts$/
const LINE_COMMENT = /^[ \t]*\/\*[\s\S]*?\*\/[ \t]*\r?\n/gmu

export function stripCssComments(source) {
  return source.replace(LINE_COMMENT, '')
}

export async function minifyCssTemplates(source) {
  const stripped = stripCssComments(source)
  const matches = [...stripped.matchAll(/`([^`]*)`/g)]
  if (matches.length === 0) return stripped
  let out = ''
  let lastIndex = 0
  for (const match of matches) {
    const start = match.index
    const raw = match[1]
    out += stripped.slice(lastIndex, start)
    if (raw.includes('${') || raw.includes('\\') || !raw.includes('{')) {
      out += match[0]
    } else {
      const { code } = await transform(raw, { loader: 'css', target: 'chrome136', minifyWhitespace: true })
      out += JSON.stringify(code.trim())
    }
    lastIndex = start + match[0].length
  }
  return out + stripped.slice(lastIndex)
}

/**
 * Compile-time pre-evaluator for the assembled `SAGE_DESKTOP_CSS` sheet tree (ADR-0692).
 *
 * Evaluates `src/product/app/desktop/styles.ts` (including interpolated `${...}` sheets that
 * per-literal `minifyCssTemplates` leaves untouched) and runs `esbuild.transform` with
 * `target: 'chrome136'` and `minifyWhitespace: true` ONLY — stripping all CSS comments, newlines,
 * and indentation while preserving `var(--sage-*)`, `color-mix(in oklab, ...)`, `@starting-style`,
 * `text-box: trim-both cap alphabetic`, and `linear()` springs 100% verbatim.
 */
export async function compileMinifiedDesktopCss(entryPath = join(shellRoot, 'src/product/app/desktop/styles.ts')) {
  const evaluated = await build({
    entryPoints: [entryPath],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    charset: 'utf8',
    logLevel: 'silent',
  })
  const dataUrl = `data:text/javascript;base64,${Buffer.from(evaluated.outputFiles[0].text).toString('base64')}`
  const mod = await import(dataUrl)
  const rawCss = mod.SAGE_DESKTOP_CSS
  if (typeof rawCss !== 'string' || rawCss.length === 0) {
    throw new Error('compileMinifiedDesktopCss: SAGE_DESKTOP_CSS failed to evaluate to a non-empty string')
  }
  const { code } = await transform(rawCss, {
    loader: 'css',
    target: 'chrome136',
    minifyWhitespace: true,
  })
  return code.trim()
}

export function precompiledDesktopStylesPlugin() {
  return {
    name: 'sage-precompiled-desktop-css',
    setup(b) {
      b.onLoad({ filter: ENTRY_DESKTOP_STYLES }, async (args) => {
        const minified = await compileMinifiedDesktopCss(args.path)
        return {
          contents: `export const SAGE_DESKTOP_CSS = ${JSON.stringify(minified)};\n`,
          loader: 'js',
        }
      })
    },
  }
}

export function cssCommentStripPlugin() {
  return {
    name: 'sage-css-comment-strip',
    setup(build) {
      build.onLoad({ filter: STYLE_SHEET }, async (args) => ({
        contents: await minifyCssTemplates(await readFile(args.path, 'utf8')),
        loader: 'ts',
      }))
    },
  }
}
