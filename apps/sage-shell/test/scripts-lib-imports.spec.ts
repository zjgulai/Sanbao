/** Every built module a maintenance, probe or packaging script loads must have a source file
 *  (ADR-0557).
 *
 *  These scripts import the build output by path. No gate runs most of them, so a source file
 *  that moves leaves them pointing at nothing until someone runs one by hand. The scan reads
 *  four spellings of a build-output path:
 *  - `lib('main/x.js')` through a local helper;
 *  - a path literal that contains `lib/main/x.js`;
 *  - a quoted lib-relative literal such as `'main/x.js'` (joined to a lib root variable);
 *  - `join(..., 'lib', 'main', 'x.js')` path segments. */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const shellRoot = fileURLToPath(new URL('..', import.meta.url))
const repoRoot = join(shellRoot, '..', '..')
const LAYER = '(?:main|product|host|appservice|security|domain|profile|persistence|base)'

function sourceOf(libPath: string): string | undefined {
  const stem = libPath.replace(/\.(?:js|cjs)$/u, '')
  return ['.ts', '.tsx', '.cts', '.js'].map((ext) => join(shellRoot, 'src', stem + ext)).find((file) => existsSync(file))
}

function libPathsIn(text: string): string[] {
  return [
    ...[...text.matchAll(new RegExp(`\\blib/(${LAYER}/[\\w./-]+?\\.c?js)\\b`, 'gu'))].map((match) => match[1]!),
    ...[...text.matchAll(new RegExp(`['"\`](${LAYER}/[\\w./-]+?\\.c?js)['"\`]`, 'gu'))].map((match) => match[1]!),
    ...[...text.matchAll(new RegExp(`['"]lib['"]\\s*,\\s*((?:['"][\\w.-]+['"]\\s*,\\s*)*['"][\\w.-]+\\.c?js['"])`, 'gu'))]
      .map((match) => match[1]!.split(',').map((segment) => segment.trim().slice(1, -1)).join('/')),
  ]
}

describe('scripts load built modules that still have a source', () => {
  it('resolves every lib path named in the shell scripts, the probes and the packaging scripts', () => {
    const roots = [join(shellRoot, 'scripts'), join(shellRoot, 'test', 'support'), join(repoRoot, 'packaging-sage', 'scripts')]
    const references: string[] = []
    const missing: string[] = []
    for (const root of roots) {
      const scripts = readdirSync(root).filter((name) => name.endsWith('.mjs'))
      expect(scripts.length, root).toBeGreaterThan(0)
      for (const script of scripts) {
        for (const path of libPathsIn(readFileSync(join(root, script), 'utf8'))) {
          references.push(`${script}: ${path}`)
          if (sourceOf(path) === undefined) missing.push(`${script}: lib/${path}`)
        }
      }
    }
    // An empty scan would pass without reading anything.
    expect(references.length).toBeGreaterThan(100)
    expect(missing).toEqual([])
  })
})
