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
import { transform } from 'esbuild'

// esbuild compiles this filter as a Go regular expression, which rejects the `u` flag.
const STYLE_SHEET = /[\\/]product[\\/]app[\\/]desktop(?:[\\/][a-z-]+)?[\\/]styles(?:-[a-z-]+)?\.ts$/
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
      const { code } = await transform(raw, { loader: 'css', minify: true })
      out += JSON.stringify(code.trim())
    }
    lastIndex = start + match[0].length
  }
  return out + stripped.slice(lastIndex)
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
