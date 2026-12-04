import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

// @ts-expect-error build script without type declarations
import { writeDesktopBundle } from '../scripts/build-renderer.mjs'

const roots: string[] = []
const details = { jsBytes: 0, avatarBytes: 0, fontBytes: 0 }

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'sage-renderer-budget-'))
  roots.push(root)
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('renderer payload byte budget', () => {
  it('writes an exact-budget payload atomically', () => {
    const root = fixture()
    const output = join(root, 'desktop-bundle.js')
    const payload = 'a'.repeat(3_600_000)
    writeDesktopBundle(output, payload, details)
    expect(readFileSync(output, 'utf8')).toBe(payload)
    expect(readdirSync(root)).toEqual(['desktop-bundle.js'])
  })

  it.each(['a'.repeat(3_600_001), '中'.repeat(1_200_001)])('rejects oversized bytes without replacing an existing bundle', (payload) => {
    const root = fixture()
    const output = join(root, 'desktop-bundle.js')
    const previous = Buffer.from('previous verified bundle')
    writeFileSync(output, previous)
    expect(() => writeDesktopBundle(output, payload, details)).toThrow(/budget exceeded/)
    expect(readFileSync(output)).toEqual(previous)
    expect(readdirSync(root)).toEqual(['desktop-bundle.js'])
  })

  it('does not create an output directory for rejected bytes', () => {
    const root = fixture()
    const directory = join(root, 'absent')
    expect(() => writeDesktopBundle(join(directory, 'desktop-bundle.js'), 'a'.repeat(3_600_001), details)).toThrow(/budget exceeded/)
    expect(existsSync(directory)).toBe(false)
  })
})
