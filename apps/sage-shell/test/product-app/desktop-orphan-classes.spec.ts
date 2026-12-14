import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { SAGE_DESKTOP_CSS } from '../../src/product/app/desktop/styles.js'

const DESKTOP_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'product', 'app', 'desktop')
const SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src')

const LEGACY_TEST_CSS_CLASSES = new Set([
  'activity-card',
  'mcp-discard',
  'plan-write',
  'run-log-panel',
])

function walkFiles(dir: string, exts: readonly string[], out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walkFiles(full, exts, out)
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full)
  }
  return out
}

describe('ADR-0632 zero static orphan CSS classes across desktop TSX', () => {
  it('defines a rule in SAGE_DESKTOP_CSS for every static className token used under desktop/', () => {
    const defined = new Set([...SAGE_DESKTOP_CSS.matchAll(/\.([a-zA-Z_-][a-zA-Z0-9_-]*)/gu)].map((m) => m[1]!))
    const orphans: string[] = []
    for (const file of walkFiles(DESKTOP_DIR, ['.tsx'])) {
      const text = readFileSync(file, 'utf8')
      for (const match of text.matchAll(/className="([^"{}]+)"/gu)) {
        for (const token of match[1]!.trim().split(/\s+/u)) {
          if (token === '' || defined.has(token)) continue
          orphans.push(`${relative(DESKTOP_DIR, file)}: .${token}`)
        }
      }
    }
    expect(orphans).toEqual([])
  })

  it('keeps zero unreferenced dead CSS classes outside the shrink-only legacy-test allowlist (Wave D)', () => {
    const cssWithoutComments = SAGE_DESKTOP_CSS.replace(/\/\*[\s\S]*?\*\//gu, '')
    const defined = new Set([...cssWithoutComments.matchAll(/\.([a-zA-Z_-][a-zA-Z0-9_-]*)/gu)].map((m) => m[1]!))
    const srcCorpus = walkFiles(SRC_DIR, ['.ts', '.tsx'])
      .filter((file) => !file.split('/').at(-1)!.startsWith('styles'))
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n')
    const corpusTokens = new Set(srcCorpus.match(/[a-zA-Z_-][a-zA-Z0-9_-]*/gu) ?? [])
    const dynamicPrefixes = [...new Set([...srcCorpus.matchAll(/\b([a-z][a-z0-9-]*-)\$\{/gu)].map((m) => m[1]!))]
    const unexpectedDead: string[] = []
    for (const cls of [...defined].sort()) {
      if (cls.startsWith('hljs-') || corpusTokens.has(cls) || dynamicPrefixes.some((p) => cls.startsWith(p)) || srcCorpus.includes(cls)) continue
      if (!LEGACY_TEST_CSS_CLASSES.has(cls)) unexpectedDead.push(`.${cls}`)
    }
    expect(unexpectedDead).toEqual([])
  })
})
