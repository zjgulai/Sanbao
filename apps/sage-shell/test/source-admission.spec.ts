/** BR-65 / RG03: main-owned source admission — canonical resolve, protected-root
 *  denial, bounded read, and main-read text authority for byte-carrying writes. */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { admitSourceFile, admitSourceFiles } from '../src/main/source/source-admission.js'

const cleanups: Array<() => void> = []
afterEach(() => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    cleanup()
    cleanup = cleanups.pop()
  }
})

function fixture(): { protectedRoot: string, outsideDir: string } {
  const base = mkdtempSync(join(tmpdir(), 'sage-src-admission-'))
  cleanups.push(() => rmSync(base, { recursive: true, force: true }))
  const protectedRoot = join(base, 'sage-root')
  const outsideDir = join(base, 'picked')
  mkdirSync(protectedRoot, { recursive: true })
  mkdirSync(outsideDir, { recursive: true })
  return { protectedRoot: realpathSync(protectedRoot), outsideDir }
}

describe('admitSourceFile', () => {
  it('admits an ordinary file and returns main-read text', () => {
    const { protectedRoot, outsideDir } = fixture()
    const file = join(outsideDir, 'note.md')
    writeFileSync(file, '# hello\n')
    const outcome = admitSourceFile([protectedRoot], file)
    expect(outcome).toMatchObject({ state: 'admitted', text: '# hello\n' })
    if (outcome.state === 'admitted') expect(outcome.canonicalPath).toBe(realpathSync(file))
  })

  it('refuses paths inside the protected root — direct, nested, and via symlink', () => {
    const { protectedRoot, outsideDir } = fixture()
    const inside = join(protectedRoot, 'matters', 'secret.md')
    mkdirSync(join(protectedRoot, 'matters'), { recursive: true })
    writeFileSync(inside, 'protected bytes\n')
    const link = join(outsideDir, 'link.md')
    symlinkSync(inside, link)
    for (const candidate of [inside, link]) {
      expect(admitSourceFile([protectedRoot], candidate)).toEqual({ state: 'refused', code: 'source-protected-root' })
    }
  })

  it('refuses the protected root itself, directories, missing files, and non-absolute paths', () => {
    const { protectedRoot, outsideDir } = fixture()
    expect(admitSourceFile([protectedRoot], protectedRoot)).toEqual({ state: 'refused', code: 'source-protected-root' })
    expect(admitSourceFile([protectedRoot], outsideDir)).toEqual({ state: 'refused', code: 'source-not-file' })
    expect(admitSourceFile([protectedRoot], join(outsideDir, 'missing.md'))).toEqual({ state: 'refused', code: 'source-unreadable' })
    expect(admitSourceFile([protectedRoot], 'relative/note.md')).toEqual({ state: 'refused', code: 'source-path-invalid' })
  })
})

describe('admitSourceFiles — bundle map', () => {
  it('admits every rel path and returns rel→main-read content', () => {
    const { protectedRoot, outsideDir } = fixture()
    const skillDir = join(outsideDir, 'bundle')
    mkdirSync(join(skillDir, 'references'), { recursive: true })
    writeFileSync(join(skillDir, 'SKILL.md'), '---\nname: x\n---\n')
    writeFileSync(join(skillDir, 'references', 'a.md'), 'ref\n')
    const outcome = admitSourceFiles([protectedRoot], {
      'SKILL.md': join(skillDir, 'SKILL.md'),
      'references/a.md': join(skillDir, 'references', 'a.md'),
    })
    expect(outcome.state).toBe('admitted')
    if (outcome.state === 'admitted') {
      expect(outcome.files).toEqual([
        { path: 'SKILL.md', content: '---\nname: x\n---\n' },
        { path: 'references/a.md', content: 'ref\n' },
      ])
    }
  })

  it('returns the first refusal and admits nothing partial', () => {
    const { protectedRoot, outsideDir } = fixture()
    const good = join(outsideDir, 'ok.md')
    writeFileSync(good, 'ok\n')
    const bad = join(protectedRoot, 'evil.md')
    writeFileSync(bad, 'evil\n')
    const outcome = admitSourceFiles([protectedRoot], { 'SKILL.md': good, 'evil.md': bad })
    expect(outcome).toEqual({ state: 'refused', code: 'source-protected-root' })
  })
})
