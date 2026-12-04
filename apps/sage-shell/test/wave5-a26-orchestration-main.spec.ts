import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { resolveEffectiveContext } from '../src/main/commerce/commerce-session-bridge.js'
import { mutateExpertDirectory } from '../src/main/extensions/expert-directory-store.js'
import { createPlaybookStore, type PlaybookHandoffEnvelope } from '../src/main/knowledge/playbook-store.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('Wave 5 A26: Playbook HandoffEnvelope, Independent Verifier & USR-*/TEAM-* runtime persona injection', () => {
  it('passes upstream HandoffEnvelope to downstream steps, blocks same-expert self-verification, and activates USR-*/TEAM-* runtime personas', async () => {
    const base = mkdtempSync(join(tmpdir(), 'sage-a26-'))
    tempDirs.push(base)
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'root') })
    ensureSageDirectoriesSync(paths)

    const observedHandoffs: PlaybookHandoffEnvelope[][] = []
    const store = createPlaybookStore({
      filePath: join(paths.root, 'playbooks.json'),
      runsFilePath: join(paths.root, 'runs.json'),
      now: () => '2026-11-22T12:00:00.000Z',
      executeStep: async (step) => {
        observedHandoffs.push([...(step.upstreamHandoffs ?? [])])
        return {
          status: 'succeeded',
          outputRef: `out-${String(step.ordinal)}`,
          handoffSummary: `步骤 ${String(step.ordinal)} 核心结论：净利率 18.5%`,
        }
      },
    })

    const savedOk = store.save({
      name: '跨境选品双席审校流',
      savedFrom: 'orchestration',
      steps: [
        { ordinal: 1, instruction: '测算单品利润模型', expertRef: 'AGT-008', role: 'executor' },
        { ordinal: 2, instruction: '独立复核利润假设与合规风险', expertRef: 'AGT-012', role: 'verifier' },
      ],
    })
    expect(savedOk.state).toBe('saved')
    if (savedOk.state === 'saved') {
      const runOut = await store.run({ playbookRef: savedOk.playbook.playbookRef })
      expect(runOut.state).toBe('started')
      expect(observedHandoffs[1]?.[0]?.summary).toContain('净利率 18.5%')
    }

    // Same-expert verifier must fail closed with `verifier-same-as-executor`!
    const selfVerify = store.save({
      name: '违规自审流',
      savedFrom: 'orchestration',
      steps: [
        { ordinal: 1, instruction: '起草文案', expertRef: 'AGT-008', role: 'executor' },
        { ordinal: 2, instruction: '自己审自己', expertRef: 'AGT-008', role: 'verifier' },
      ],
    })
    if (selfVerify.state === 'saved') {
      const selfRun = await store.run({ playbookRef: selfVerify.playbook.playbookRef })
      if (selfRun.state === 'started') {
        expect(selfRun.run.steps?.[1]?.status).toBe('failed')
        expect(selfRun.run.steps?.[1]?.reason).toBe('verifier-same-as-executor')
      }
    }

    // USR-* custom expert + TEAM-* collaborative team runtime persona injection
    const usr = mutateExpertDirectory(paths.root, {
      kind: 'expert-create',
      name: '欧规通',
      role: '欧盟电池法合规顾问',
      duty: '负责核查 CE 声明与电池碳足迹标签',
      style: '严谨客观、法条先行',
    }, (ref) => ref.startsWith('AGT-'))
    if (usr.state !== 'saved') throw new Error('usr create failed')
    const team = mutateExpertDirectory(paths.root, {
      kind: 'team-create',
      name: '欧洲首发攻坚组',
      memberRefs: ['AGT-001', usr.id],
    }, (ref) => ref.startsWith('AGT-'))
    if (team.state !== 'saved') throw new Error('team create failed')

    const ctx = resolveEffectiveContext(paths, `[@team:${team.id}] [${usr.id}] 请审查新款便携式风扇德国站首发方案`, { deferPersist: true })
    expect(ctx.sources).toContain(`custom-expert:${usr.id}`)
    expect(ctx.sources).toContain(`team:${team.id}`)
    expect(ctx.enrichedText).toContain('自建专家人设 欧规通')
    expect(ctx.enrichedText).toContain('协同专家团队 欧洲首发攻坚组（2 人分工）')
  })
})
