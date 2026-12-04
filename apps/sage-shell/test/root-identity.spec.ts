import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { canonicalRootOf, classifyDataRoot, collectProtectedRoots, isUnderRoot } from '../src/profile/root-identity.js'

const roots: string[] = []
const temp = (label: string): string => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), `sage-root-identity-${label}-`)))
  roots.push(root)
  return root
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('BR-67 canonical data-root identification', () => {
  it('classifies the configured formal root by identity, not by name', () => {
    const formal = temp('formal')
    mkdirSync(join(formal, 'harness'))
    expect(classifyDataRoot(formal, { formalRoot: formal })).toEqual({ shape: 'formal', canonical: formal })
    const stranger = temp('stranger')
    expect(classifyDataRoot(stranger, { formalRoot: formal }).shape).toBe('ordinary')
  })

  it('recognizes a trial root by configured path or by a valid marker', () => {
    const formal = temp('formal-trial')
    const trial = temp('trial-path')
    expect(classifyDataRoot(trial, { formalRoot: formal, trialRoot: trial }).shape).toBe('trial')

    const marked = temp('trial-marker')
    writeFileSync(join(marked, 'trial-root.json'), JSON.stringify({
      schemaVersion: 'sage.trial-root.v1', mode: 'trial', createdAt: '2026-12-03T00:00:00.000Z',
    }))
    expect(classifyDataRoot(marked, { formalRoot: formal }).shape).toBe('trial')
  })

  it('refuses to guess when the marker is invalid or the directory is unreadable', () => {
    const formal = temp('formal-invalid')
    const broken = temp('trial-invalid')
    writeFileSync(join(broken, 'trial-root.json'), '{not json')
    expect(classifyDataRoot(broken, { formalRoot: formal })).toMatchObject({ shape: 'migration-required', reason: 'marker-unparseable' })

    const file = join(temp('file-root'), 'file.txt')
    writeFileSync(file, 'x')
    expect(classifyDataRoot(file, { formalRoot: formal })).toMatchObject({ shape: 'migration-required', reason: 'not-a-directory' })
  })

  it('treats a non-empty directory without identity as legacy-unbound and an empty one as ordinary', () => {
    const formal = temp('formal-legacy')
    const legacy = temp('legacy')
    writeFileSync(join(legacy, 'matter.json'), '{}')
    expect(classifyDataRoot(legacy, { formalRoot: formal }).shape).toBe('legacy-unbound')
    expect(classifyDataRoot(temp('empty'), { formalRoot: formal }).shape).toBe('ordinary')
  })

  it('canonicalizes symlinks and never confuses a prefix sibling with a descendant', () => {
    const formal = temp('formal-symlink')
    const real = temp('real-root')
    const link = join(temp('link-home'), 'data-link')
    symlinkSync(real, link)
    expect(canonicalRootOf(link)).toBe(real)
    expect(classifyDataRoot(link, { formalRoot: formal }).canonical).toBe(real)
    expect(isUnderRoot(join(real, 'x'), real)).toBe(true)
    expect(isUnderRoot(`${real}-sibling`, real)).toBe(false)
    expect(isUnderRoot(real, real)).toBe(true)
  })

  it('builds one deduplicated canonical protected-root set', () => {
    const formal = temp('set-formal')
    const trial = temp('set-trial')
    const link = join(temp('set-link'), 'trial-link')
    symlinkSync(trial, link)
    expect(collectProtectedRoots({ formalRoot: formal, trialRoot: link })).toEqual([formal, trial].sort())
  })
})
