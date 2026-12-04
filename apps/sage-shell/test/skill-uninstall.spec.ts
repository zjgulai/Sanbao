import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { readExtensionsUserLayer } from '../src/main/extensions/extensions.js'
import { createKnowledgeAndCollaborationWiring, buildLocalSkillsRoster } from '../src/main/main-collaboration-knowledge-wiring.js'
import { installSkillFiles, skillBodyExists, uninstallSkillFiles } from '../src/main/extensions/skill-install.js'
import { canonicalProtectedRoots } from '../src/main/source/source-admission.js'
import { pickSkillSource } from '../src/main/source/source-pick.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('S02: governed skill bundle disk uninstall & receipt cleanup', () => {
  it('removes both <harnessHome>/skills/<id>/ and extensions/skills.json declaration row via uninstall-extension', async () => {
    const base = mkdtempSync(join(tmpdir(), 'sage-skill-uninstall-'))
    tempDirs.push(base)
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'root') })
    ensureSageDirectoriesSync(paths)

    const { knowledgeWiring } = createKnowledgeAndCollaborationWiring(paths)
    const providers = createSageAppServiceProviders({
      knowledgeCreate: knowledgeWiring.knowledgeCreate,
      viewState: { status: 'ready', message: 'ok', retryable: false },
      vault: {
        status: () => 'signed-in',
        snapshot: () => ({ status: 'signed-in' as const, displayName: 'Tester' }),
        identitySession: () => null,
        signOut: () => undefined,
      } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: { correlation: 'test:s02' },
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }) as never,
    })

    // 1. Install skill bundle + declaration — BR-65: bytes enter only through a
    //    main-issued source token; the pick itself is main-owned (dialog-free here).
    const bundleDir = join(base, 'picked-bundle')
    mkdirSync(bundleDir, { recursive: true })
    writeFileSync(join(bundleDir, 'SKILL.md'), '---\nname: my-test-skill\ndescription: test\n---\n# Test\n')
    const pick = pickSkillSource(canonicalProtectedRoots(paths.root), bundleDir)
    if (pick.state !== 'picked') throw new Error(`pick refused: ${pick.state === 'refused' ? pick.code : 'cancelled'}`)
    const installRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/knowledge/bases', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'install-extension',
          category: 'skills',
          id: 'my-test-skill',
          displayName: '测试自定义技能',
          version: '1.0.0',
          sourceToken: pick.token,
        }),
      }),
      { callerBinding: { correlation: 'test:s02' }, providers },
    )
    expect(installRes.status).toBe(200)
    expect(await installRes.json()).toMatchObject({ state: 'saved' })
    expect(skillBodyExists(paths.harnessHome, 'my-test-skill')).toBe(true)
    expect(readExtensionsUserLayer(paths).entries.skills).toEqual({
      state: 'read',
      items: [{ id: 'my-test-skill', displayName: '测试自定义技能', version: '1.0.0', origin: 'user' }],
    })
    expect(buildLocalSkillsRoster(paths).some((s) => s.name === 'my-test-skill')).toBe(true)

    // 2. Uninstall removes disk bundle AND declaration receipt
    const uninstallRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/knowledge/bases', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'uninstall-extension',
          category: 'skills',
          id: 'my-test-skill',
        }),
      }),
      { callerBinding: { correlation: 'test:s02' }, providers },
    )
    expect(uninstallRes.status).toBe(200)
    expect(await uninstallRes.json()).toMatchObject({ state: 'saved' })
    expect(skillBodyExists(paths.harnessHome, 'my-test-skill')).toBe(false)
    expect(existsSync(join(paths.harnessHome, 'skills', 'my-test-skill'))).toBe(false)
    expect(readExtensionsUserLayer(paths).entries.skills).toEqual({ state: 'read', items: [] })
    expect(buildLocalSkillsRoster(paths).some((s) => s.name === 'my-test-skill')).toBe(false)
  })

  it('refuses invalid skill ids and symlinked directories during uninstall', () => {
    const base = mkdtempSync(join(tmpdir(), 'sage-skill-symlink-'))
    tempDirs.push(base)
    const harnessHome = join(base, 'harness')
    mkdirSync(join(harnessHome, 'skills'), { recursive: true })
    const outside = join(base, 'outside')
    mkdirSync(outside, { recursive: true })
    writeFileSync(join(outside, 'keep.txt'), 'safe')
    symlinkSync(outside, join(harnessHome, 'skills', 'evil-link'))

    expect(uninstallSkillFiles(harnessHome, '../escape')).toEqual({ state: 'refused', code: 'skill-id-refused' })
    expect(uninstallSkillFiles(harnessHome, 'EvilUpper')).toEqual({ state: 'refused', code: 'skill-id-refused' })
    expect(uninstallSkillFiles(harnessHome, 'evil-link')).toEqual({ state: 'refused', code: 'skill-path-refused' })
    expect(existsSync(join(outside, 'keep.txt'))).toBe(true)

    // Idempotent when skill is already absent
    installSkillFiles(harnessHome, 'clean-skill', [{ path: 'SKILL.md', content: '# Clean\n' }])
    expect(uninstallSkillFiles(harnessHome, 'clean-skill')).toEqual({ state: 'removed' })
    expect(uninstallSkillFiles(harnessHome, 'clean-skill')).toEqual({ state: 'removed' })
  })
})
