import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// @ts-expect-error build script without type declarations
import { minifyCssTemplates, stripCssComments } from '../scripts/css-comment-strip.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const desktopDir = join(here, '..', 'src', 'product', 'app', 'desktop')
const sheets = readdirSync(desktopDir).filter((name) => /^styles(?:-[a-z]+)?\.ts$/u.test(name))

/** The renderer bundle has a byte budget; CSS comments are rationale for maintainers, not bytes
 *  for users. They are dropped at build time, and this pins that the dropping really happens. */
describe('CSS comments stay out of the renderer bundle', () => {
  it('removes own-line comments and leaves rules and in-value text alone', () => {
    const source = 'export const X = `\n/* why\n   this rule exists */\n.a { b: c; }\n  /* indented */\n.d { content: "/* kept */"; }\n`\n'
    expect(stripCssComments(source)).toBe('export const X = `\n.a { b: c; }\n.d { content: "/* kept */"; }\n`\n')
  })

  it('keeps every rule of every sheet: only comment lines differ', () => {
    for (const name of sheets) {
      const source = readFileSync(join(desktopDir, name), 'utf8')
      const stripped = stripCssComments(source) as string
      const rules = (text: string): string[] => text.split('\n').filter((line) => line.includes('{') && !line.trimStart().startsWith('/*') && !line.trimStart().startsWith('*'))
      expect(rules(stripped), name).toEqual(rules(source))
    }
  })

  it('ships no sheet comment in the built bundle', () => {
    const bundle = readFileSync(join(here, '..', 'lib', 'main', 'desktop-bundle.js'), 'utf8')
    const shipped: string[] = []
    for (const name of sheets) {
      const source = readFileSync(join(desktopDir, name), 'utf8')
      const css = source.slice(source.indexOf('`'))
      for (const match of css.matchAll(/^[ \t]*\/\*([\s\S]*?)\*\//gmu)) {
        const probe = (match[1] ?? '').trim().split('\n')[0]!.slice(0, 40)
        if (probe.length >= 16 && bundle.includes(probe)) shipped.push(`${name}: ${probe}`)
      }
    }
    expect(shipped).toEqual([])
  })

  it('minifies static CSS template literals while leaving interpolated templates intact (ADR-0594 D2)', async () => {
    const source = [
      'export const STATIC = `\n/* drop me */\n.a {\n  width: min(1040px, calc(100% - 56px));\n  color: color-mix(in srgb, var(--sage-ink) 50%, transparent);\n}\n`',
      'export const INTERP = `.b { font: ${FONT}; }`',
    ].join('\n')
    const out = await minifyCssTemplates(source) as string
    expect(out).not.toContain('drop me')
    expect(out).toContain('calc(100% - 56px)')
    expect(out).toContain('var(--sage-ink)')
    expect(out).toContain('color-mix(in srgb')
    expect(out).toContain('`.b { font: ${FONT}; }`')
    expect(Buffer.byteLength(out)).toBeLessThan(Buffer.byteLength(source))
  })
})
