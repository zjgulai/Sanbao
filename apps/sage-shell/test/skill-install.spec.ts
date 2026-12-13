/** W9-B-2 / ADR-0517 D2–D3: skill bundle materialization into the runtime-discovered root.
 *
 * `<harnessHome>/skills/<id>/SKILL.md` is the one authoritative install root — the same
 * `$DSH_HOME/skills` user-dsh root skill-filesystem scans by default. These specs prove the
 * write lands real files, refuses unsafe payloads under named codes, and that the skills
 * roster treats a declaration row as invocable only while its body exists.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import type { SagePaths } from '../src/profile/paths.js'
import { installSkillFiles, skillBodyExists } from '../src/main/extensions/skill-install.js'
import { writeExtensionsCategoryLayer } from '../src/main/extensions/extensions.js'
import { buildLocalSkillsRoster, createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { canonicalProtectedRoots } from '../src/main/source/source-admission.js'
import { pickSkillSource } from '../src/main/source/source-pick.js'
import { issueSourceToken, type SourceTokenEntry } from '../src/main/source/source-token-store.js'

const cleanups: Array<() => void> = []
afterEach(() => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    cleanup()
    cleanup = cleanups.pop()
  }
})

function freshPaths(): { paths: SagePaths, root: string, harnessHome: string } {
  const root = mkdtempSync(join(tmpdir(), 'sage-skill-install-'))
  cleanups.push(() => rmSync(root, { recursive: true, force: true }))
  const harnessHome = join(root, 'harness')
  const paths = { root, harnessHome } as SagePaths
  return { paths, root, harnessHome }
}

const SKILL_MD = [
  '---',
  'name: deep-research',
  'description: 围绕研究主题收集资料，验证来源并进行交叉比对，整理为有引用支持的研究报告。',
  '---',
  '',
  '# Deep Research',
  '',
].join('\n')

describe('installSkillFiles — materialization into the runtime skills root', () => {
  it('writes SKILL.md and nested resources under <harnessHome>/skills/<id>/', () => {
    const { harnessHome } = freshPaths()
    const outcome = installSkillFiles(harnessHome, 'deep-research', [
      { path: 'SKILL.md', content: SKILL_MD },
      { path: 'references/checklist.md', content: '# Checklist\n' },
    ])
    expect(outcome).toEqual({ state: 'installed' })
    expect(readFileSync(join(harnessHome, 'skills', 'deep-research', 'SKILL.md'), 'utf8')).toBe(SKILL_MD)
    expect(readFileSync(join(harnessHome, 'skills', 'deep-research', 'references', 'checklist.md'), 'utf8')).toBe('# Checklist\n')
    expect(skillBodyExists(harnessHome, 'deep-research')).toBe(true)
    expect(skillBodyExists(harnessHome, 'other-skill')).toBe(false)
  })

  it('is idempotent — reinstall overwrites payload files and leaves unknown files', () => {
    const { harnessHome } = freshPaths()
    installSkillFiles(harnessHome, 'deep-research', [{ path: 'SKILL.md', content: SKILL_MD }])
    const extra = join(harnessHome, 'skills', 'deep-research', 'notes.md')
    writeFileSync(extra, 'user note\n')
    installSkillFiles(harnessHome, 'deep-research', [{ path: 'SKILL.md', content: `${SKILL_MD}v2\n` }])
    expect(readFileSync(join(harnessHome, 'skills', 'deep-research', 'SKILL.md'), 'utf8')).toBe(`${SKILL_MD}v2\n`)
    expect(readFileSync(extra, 'utf8')).toBe('user note\n')
  })

  it('refuses unsafe ids, escaping paths, and oversized payloads under named codes', () => {
    const { harnessHome } = freshPaths()
    expect(installSkillFiles(harnessHome, 'Deep_Research', [{ path: 'SKILL.md', content: SKILL_MD }]))
      .toEqual({ state: 'refused', code: 'skill-id-refused' })
    expect(installSkillFiles(harnessHome, '../escape', [{ path: 'SKILL.md', content: SKILL_MD }]))
      .toEqual({ state: 'refused', code: 'skill-id-refused' })
    expect(installSkillFiles(harnessHome, 'deep-research', [{ path: '../evil.md', content: 'x' }]))
      .toEqual({ state: 'refused', code: 'skill-path-refused' })
    expect(installSkillFiles(harnessHome, 'deep-research', [{ path: 'a//b.md', content: 'x' }]))
      .toEqual({ state: 'refused', code: 'skill-path-refused' })
    expect(installSkillFiles(harnessHome, 'deep-research', [{ path: 'SKILL.md', content: '' }]))
      .toEqual({ state: 'refused', code: 'skill-files-refused' })
    expect(installSkillFiles(harnessHome, 'deep-research', [{ path: 'scripts/audit.py', content: 'print(1)\n' }]))
      .toEqual({ state: 'refused', code: 'skill-files-refused' })
    expect(installSkillFiles(harnessHome, 'deep-research', Array.from({ length: 33 }, (_, i) => ({ path: `f${String(i)}.md`, content: 'x' }))))
      .toEqual({ state: 'refused', code: 'skill-files-refused' })
    expect(existsSync(join(harnessHome, 'skills'))).toBe(false)
  })

  it('supports multi-file SKILL.md + scripts/*.py installation and blocks symlink traversal', () => {
    const { root, harnessHome } = freshPaths()
    const multiOutcome = installSkillFiles(harnessHome, 'margin-helper', [
      { path: 'SKILL.md', content: SKILL_MD },
      { path: 'scripts/calc.py', content: 'def margin(p, c): return (p - c) / p\n' },
      { path: 'references/formula.md', content: '# Formula\n' },
    ])
    expect(multiOutcome).toEqual({ state: 'installed' })
    expect(readFileSync(join(harnessHome, 'skills', 'margin-helper', 'scripts', 'calc.py'), 'utf8')).toContain('def margin')

    // Symlink inside target directory must fail closed with skill-path-refused
    const outsideDir = join(root, 'outside')
    mkdirSync(outsideDir, { recursive: true })
    const symlinkTargetDir = join(harnessHome, 'skills', 'sym-skill')
    mkdirSync(symlinkTargetDir, { recursive: true })
    symlinkSync(outsideDir, join(symlinkTargetDir, 'scripts'))
    expect(installSkillFiles(harnessHome, 'sym-skill', [
      { path: 'SKILL.md', content: SKILL_MD },
      { path: 'scripts/escape.py', content: 'print(1)\n' },
    ])).toEqual({ state: 'refused', code: 'skill-path-refused' })
    expect(existsSync(join(outsideDir, 'escape.py'))).toBe(false)
  })

  it('reports unavailable when the skills root cannot be created', () => {
    const root = mkdtempSync(join(tmpdir(), 'sage-skill-install-fail-'))
    cleanups.push(() => rmSync(root, { recursive: true, force: true }))
    const blocker = join(root, 'blocker')
    writeFileSync(blocker, 'not a directory\n')
    const outcome = installSkillFiles(join(blocker, 'harness'), 'deep-research', [{ path: 'SKILL.md', content: SKILL_MD }])
    expect(outcome).toEqual({ state: 'unavailable', code: 'skill-write-unavailable' })
  })
})

describe('install-extension wiring — provenance-carrying payloads materialize, declaration stays a receipt', () => {
  /** BR-65: a bundle enters through a main-issued source token — the pick itself
   *  is main-owned (dialog + admission + fingerprint), the submit only carries the nonce. */
  function pickBundleToken(root: string, dir: string): string {
    const outcome = pickSkillSource(canonicalProtectedRoots(root), dir)
    if (outcome.state !== 'picked') {
      throw new Error(`pick refused: ${outcome.state === 'refused' ? outcome.code : 'cancelled'}`)
    }
    return outcome.token
  }

  function freshBundleDir(files: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), 'sage-skill-source-'))
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
    for (const [rel, content] of Object.entries(files)) {
      const abs = join(dir, rel)
      mkdirSync(join(abs, '..'), { recursive: true })
      writeFileSync(abs, content)
    }
    return dir
  }

  /** Fingerprint helper for tokens that must bind a path admission would refuse
   *  (protected root) — issueSourceToken does not re-admit, verify does. */
  function tokenEntryFor(abs: string, rel: string): SourceTokenEntry {
    const canonicalPath = realpathSync(abs)
    const stats = statSync(canonicalPath)
    const bytes = readFileSync(canonicalPath)
    return {
      rel, canonicalPath,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      size: bytes.length, mtimeMs: stats.mtimeMs,
    }
  }

  it('writes the bundle to disk AND the declaration row via a verified source token, answering saved', () => {
    const { paths, root, harnessHome } = freshPaths()
    const sourceDir = freshBundleDir({ 'SKILL.md': SKILL_MD, 'references/guide.md': '# Guide\n' })
    const token = pickBundleToken(root, sourceDir)
    const wiring = createKnowledgeAndCollaborationWiring(paths)
    const outcome = wiring.knowledgeWiring.knowledgeCreate({
      kind: 'install-extension',
      category: 'skills',
      id: 'deep-research',
      displayName: '深入研究',
      version: '1.0.0',
      sourceToken: token,
    })
    expect(outcome).toMatchObject({ state: 'saved', baseId: 'ext-declaration' })
    expect(readFileSync(join(harnessHome, 'skills', 'deep-research', 'SKILL.md'), 'utf8')).toBe(SKILL_MD)
    expect(readFileSync(join(harnessHome, 'skills', 'deep-research', 'references', 'guide.md'), 'utf8')).toBe('# Guide\n')
  })

  it('resolves catalogRef to the first-party payload without any wire bytes', () => {
    const { paths, harnessHome } = freshPaths()
    const wiring = createKnowledgeAndCollaborationWiring(paths)
    const outcome = wiring.knowledgeWiring.knowledgeCreate({
      kind: 'install-extension',
      category: 'skills',
      id: 'deep-research',
      displayName: '深入研究',
      version: '1.0.0',
      catalogRef: 'deep-research',
    })
    expect(outcome).toMatchObject({ state: 'saved', baseId: 'ext-declaration' })
    expect(readFileSync(join(harnessHome, 'skills', 'deep-research', 'SKILL.md'), 'utf8')).toContain('name: deep-research')
  })

  it('refuses byte-only files, forged/drifted/wrong-kind tokens, protected-root tokens, and unknown catalog refs under named codes', () => {
    const { paths, root, harnessHome } = freshPaths()
    const wiring = createKnowledgeAndCollaborationWiring(paths)
    const base = { kind: 'install-extension' as const, category: 'skills' as const, id: 'probe-skill', displayName: '探针' }
    expect(wiring.knowledgeWiring.knowledgeCreate({ ...base, files: [{ path: 'SKILL.md', content: SKILL_MD }] }))
      .toEqual({ state: 'unavailable', reason: 'source-admission-required' })
    // Forged nonce — never issued.
    expect(wiring.knowledgeWiring.knowledgeCreate({ ...base, sourceToken: 'forged-nonce' }))
      .toEqual({ state: 'unavailable', reason: 'source-token-unknown' })
    // Wrong kind: a document-import token cannot install a skill bundle.
    const docFile = join(mkdtempSync(join(tmpdir(), 'sage-doc-src-')), 'note.md')
    cleanups.push(() => rmSync(join(docFile, '..'), { recursive: true, force: true }))
    writeFileSync(docFile, 'doc\n')
    const docToken = issueSourceToken('document-import', [tokenEntryFor(docFile, '')])
    expect(wiring.knowledgeWiring.knowledgeCreate({ ...base, sourceToken: docToken }))
      .toEqual({ state: 'unavailable', reason: 'source-token-kind' })
    // Protected root: a token binding a file inside the data root is refused at verify.
    const insideFile = join(root, 'inside.md')
    writeFileSync(insideFile, 'protected bytes\n')
    const protectedToken = issueSourceToken('skill-bundle', [tokenEntryFor(insideFile, 'SKILL.md')])
    expect(wiring.knowledgeWiring.knowledgeCreate({ ...base, sourceToken: protectedToken }))
      .toEqual({ state: 'unavailable', reason: 'source-protected-root' })
    // Drift: pick a real bundle, then mutate a bound file before submit.
    const driftDir = freshBundleDir({ 'SKILL.md': SKILL_MD })
    const driftToken = pickBundleToken(root, driftDir)
    writeFileSync(join(driftDir, 'SKILL.md'), `${SKILL_MD}tampered\n`)
    expect(wiring.knowledgeWiring.knowledgeCreate({ ...base, sourceToken: driftToken }))
      .toEqual({ state: 'unavailable', reason: 'source-drifted' })
    expect(wiring.knowledgeWiring.knowledgeCreate({ ...base, catalogRef: 'no-such-skill' }))
      .toEqual({ state: 'unavailable', reason: 'catalog-ref-unknown' })
    expect(existsSync(join(harnessHome, 'skills'))).toBe(false)
  })

  it('single-use: a verified token cannot be replayed for a second install', () => {
    const { paths, root, harnessHome } = freshPaths()
    const sourceDir = freshBundleDir({ 'SKILL.md': SKILL_MD })
    const token = pickBundleToken(root, sourceDir)
    const wiring = createKnowledgeAndCollaborationWiring(paths)
    const base = { kind: 'install-extension' as const, category: 'skills' as const, id: 'deep-research', displayName: '深入研究' }
    expect(wiring.knowledgeWiring.knowledgeCreate({ ...base, sourceToken: token })).toMatchObject({ state: 'saved' })
    expect(wiring.knowledgeWiring.knowledgeCreate({ ...base, id: 'second-skill', sourceToken: token }))
      .toEqual({ state: 'unavailable', reason: 'source-token-unknown' })
    expect(existsSync(join(harnessHome, 'skills', 'second-skill'))).toBe(false)
  })

  it('keeps a files-less skills write as declaration receipt only — no bundle appears', () => {
    const { paths, harnessHome } = freshPaths()
    const wiring = createKnowledgeAndCollaborationWiring(paths)
    const outcome = wiring.knowledgeWiring.knowledgeCreate({
      kind: 'install-extension',
      category: 'skills',
      id: 'receipt-only',
      displayName: '仅回执',
    })
    expect(outcome).toMatchObject({ state: 'saved' })
    expect(existsSync(join(harnessHome, 'skills'))).toBe(false)
  })

  it('answers the named refusal and writes nothing when the admitted payload is refused', () => {
    const { paths, root, harnessHome } = freshPaths()
    const sourceDir = freshBundleDir({ 'SKILL.md': SKILL_MD })
    const token = pickBundleToken(root, sourceDir)
    const wiring = createKnowledgeAndCollaborationWiring(paths)
    const outcome = wiring.knowledgeWiring.knowledgeCreate({
      kind: 'install-extension',
      category: 'skills',
      id: 'Bad_Id',
      displayName: '坏编号',
      sourceToken: token,
    })
    expect(outcome).toEqual({ state: 'unavailable', reason: 'skill-id-refused' })
    expect(existsSync(join(harnessHome, 'skills'))).toBe(false)
  })
})

describe('buildLocalSkillsRoster — declaration rows claim invocability only with a body', () => {
  it('includes a declared skill while SKILL.md exists and drops it once the body is gone', () => {
    const { paths, harnessHome } = freshPaths()
    writeExtensionsCategoryLayer(paths, 'skills', [
      { id: 'w9b2-probe-skill', name: '探针技能', version: '1.0.0' },
      { id: 'receipt-only', name: '仅回执', version: '1.0.0' },
    ])
    mkdirSync(join(harnessHome, 'skills', 'w9b2-probe-skill'), { recursive: true })
    writeFileSync(join(harnessHome, 'skills', 'w9b2-probe-skill', 'SKILL.md'), SKILL_MD)

    const roster = buildLocalSkillsRoster(paths)
    const userNames = roster.filter((row) => row.source === 'user').map((row) => row.name)
    expect(userNames).toContain('w9b2-probe-skill')
    expect(userNames).not.toContain('receipt-only')
    // Preset bundle rows are unaffected by the body filter.
    expect(roster.some((row) => row.source === 'preset')).toBe(true)

    rmSync(join(harnessHome, 'skills', 'w9b2-probe-skill'), { recursive: true, force: true })
    const afterRemoval = buildLocalSkillsRoster(paths)
    expect(afterRemoval.filter((row) => row.source === 'user').map((row) => row.name)).not.toContain('w9b2-probe-skill')
  })
})
