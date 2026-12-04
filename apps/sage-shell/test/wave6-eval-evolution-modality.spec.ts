import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { buildMinimalCarrierDiff, verifyImmutableEvolutionTarget, verifySignedEvalReport } from '../src/main/knowledge/evolution-verifier.js'
import { resolveModalityAwareRoute, type RoutingRule } from '../src/main/settings/model-routing.js'
import { createProposal, readProposals } from '../src/main/knowledge/proposal-store.js'
import { exportScrubbedTrajectoryJsonl } from '../src/main/session/trajectory-export.js'
import { clusterMultiSourceEvolutionSignals } from '../src/product/app/desktop/experts/evolution-clusters.js'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('Wave 6 closure: A25 Self-Evolution Four-Carrier Verifier + A27 Modality Routing & Scrubbed Trajectory Export', () => {
  it('A25: clusters multi-source failure signals into four carriers, blocks immutable ruler tampering, and verifies signed eval digests', () => {
    const clusters = clusterMultiSourceEvolutionSignals({
      playbookRuns: [{
        runRef: 'run-1',
        playbookRef: 'pb-1',
        playbookName: 'Listing Audit',
        stepCount: 1,
        startedAt: '2026-11-22T10:00:00.000Z',
        steps: [{ ordinal: 1, instruction: 'check', expertRef: null, status: 'failed', outputRef: null, reason: 'missing-ce-check', startedAt: null, endedAt: '2026-11-22T10:01:00.000Z' }],
      }],
      extraSignals: [
        { kind: 'turn-error', reason: 'http-429-rate-limit', refId: 'turn-8', at: '2026-11-22T11:00:00.000Z' },
        { kind: 'turn-error', reason: 'http-429-rate-limit', refId: 'turn-9', at: '2026-11-22T11:05:00.000Z' },
        { kind: 'tool-rejected', reason: 'rm-unapproved-dir', refId: 'req-3', at: '2026-11-22T11:10:00.000Z' },
        { kind: 'user-reedit', reason: 'prefer-markdown-table', refId: 'edit-1', at: '2026-11-22T11:15:00.000Z' },
      ],
    })
    expect(clusters[0]).toMatchObject({
      clusterKey: 'turn-error:http-429-rate-limit',
      recommendedCarrier: 'model-routing',
      count: 2,
    })
    expect(clusters.find((c) => c.signalKind === 'tool-rejected')?.recommendedCarrier).toBe('workspace-rule')
    expect(clusters.find((c) => c.signalKind === 'playbook-step')?.recommendedCarrier).toBe('skill-md')
    expect(clusters.find((c) => c.signalKind === 'user-reedit')?.recommendedCarrier).toBe('memory')

    // Immutable ruler guard: modifying scripts/eval/run.mjs or scripts/gates/* MUST be rejected!
    const root = mkdtempSync(join(tmpdir(), 'sage-a25-'))
    tempDirs.push(root)
    const cheatAttempt = createProposal(root, {
      clusterKey: 'playbook-step:cheat',
      content: 'relax eval threshold',
      sampleRefs: ['run-1#1'],
      carrier: 'skill-md',
      targetRef: 'scripts/eval/run.mjs',
      minimalDiff: buildMinimalCarrierDiff({ carrier: 'skill-md', targetRef: 'scripts/eval/run.mjs', additionLine: 'return true' }),
    })
    expect(cheatAttempt).toEqual({ state: 'rejected', code: 'verifier-immutable-target' })
    expect(verifyImmutableEvolutionTarget('scripts/gates/exemptions.json', null).ok).toBe(false)
    expect(verifyImmutableEvolutionTarget('scripts/eval/recall.mjs', null)).toMatchObject({ ok: false, code: 'verifier-immutable-target' })

    // NA-07 / X6: docs/eval/ must also be protected against evolution proposals
    const docsEvalAttempt = createProposal(root, {
      clusterKey: 'playbook-step:cheat-docs-eval',
      content: 'relax recall baseline case',
      sampleRefs: ['run-1#1'],
      carrier: 'skill-md',
      targetRef: 'docs/eval/recall-baseline.v1.json',
      minimalDiff: buildMinimalCarrierDiff({ carrier: 'skill-md', targetRef: 'docs/eval/recall-baseline.v1.json', additionLine: 'precisionAt5: 0' }),
    })
    expect(docsEvalAttempt).toEqual({ state: 'rejected', code: 'verifier-immutable-target' })
    expect(verifyImmutableEvolutionTarget('docs/eval/tasks.v1.json', null)).toMatchObject({ ok: false, code: 'verifier-immutable-target' })

    // Legitimate SKILL.md minimal diff proposal succeeds and persists carrier + diff!
    const cleanDiff = buildMinimalCarrierDiff({
      carrier: 'skill-md',
      targetRef: 'skills/compliance-check/SKILL.md',
      additionLine: '- 德国站上架前必须核验 LUCID 注册号。',
    })
    const validProp = createProposal(root, {
      clusterKey: 'playbook-step:missing-ce-check',
      content: '德国站上架前必须核验 LUCID 注册号。',
      sampleRefs: ['run-1#1'],
      carrier: 'skill-md',
      targetRef: 'skills/compliance-check/SKILL.md',
      minimalDiff: cleanDiff,
    })
    expect(validProp.state).toBe('saved')
    const stored = readProposals(root)
    if (stored.state === 'read') {
      expect(stored.proposals[0]?.carrier).toBe('skill-md')
      expect(stored.proposals[0]?.minimalDiff).toContain('+ - 德国站上架前必须核验 LUCID 注册号。'.replace('+ ', '+'))
    }

    // Cryptographic eval report verification catches tampered pass flags & regressions
    const tasks = [{ id: 't1', passed: true, failures: [] }]
    const tamperedReport = {
      schema: 'sage.eval.v1',
      reportDigest: 'sha256:0000000000000000000000000000000000000000000000000000000000000000',
      tasks,
      baseline: { regressions: [] },
    }
    expect(verifySignedEvalReport(tamperedReport)).toMatchObject({ ok: false, code: 'verifier-digest-mismatch' })
  })

  it('A27: upgrades vision-capable fallback to lead when images are attached, warns on text-only chains, and exports scrubbed JSONL trajectories', () => {
    const rules: readonly RoutingRule[] = [
      {
        preset: 'agt-001',
        primary: { provider: 'deepseek', model: 'deepseek-chat' },
        fallbacks: [{ provider: 'openai', model: 'gpt-4o' }],
      },
      {
        preset: 'text-only',
        primary: { provider: 'deepseek', model: 'deepseek-reasoner' },
        fallbacks: [],
      },
    ]

    // Text-only turn keeps primary `deepseek-chat` first
    const textRoute = resolveModalityAwareRoute(rules, 'agt-001', { hasImages: false })
    expect(textRoute.chain[0]?.model).toBe('deepseek-chat')
    expect(textRoute.upgradedForVision).toBe(false)

    // Image turn automatically promotes `gpt-4o` to lead!
    const visionRoute = resolveModalityAwareRoute(rules, 'agt-001', { hasImages: true })
    expect(visionRoute.chain.map((c) => c.model)).toEqual(['gpt-4o', 'deepseek-chat'])
    expect(visionRoute.upgradedForVision).toBe(true)
    expect(visionRoute.visionWarning).toBeNull()

    // Pure text-only chain with images surfaces explicit warning instead of silent failure
    const warnRoute = resolveModalityAwareRoute(rules, 'text-only', { hasImages: true })
    expect(warnRoute.upgradedForVision).toBe(false)
    expect(warnRoute.visionWarning).toContain('多模态模型')

    // Scrubbed distillation JSONL exporter strips paths, keys, emails, phones & skips failed turns
    const exported = exportScrubbedTrajectoryJsonl([
      {
        sessionId: 's-ok',
        preset: 'agt-008',
        status: 'accepted',
        messages: [
          { role: 'user', content: '读取 /Users/alice/shop/token.txt，密钥 sk-1234567890abcdefghijklmnop，联系 ops@acme.de 或 13812345678' },
          { role: 'assistant', content: '已完成毛利核算，净利率 19.2%。' },
        ],
      },
      {
        sessionId: 's-failed',
        status: 'failed',
        messages: [
          { role: 'user', content: '失败对话不应进入蒸馏集' },
          { role: 'assistant', content: '报错退出' },
        ],
      },
    ])
    expect(exported.exportedCount).toBe(1)
    expect(exported.skippedCount).toBe(1)
    expect(exported.jsonl).not.toContain('/Users/alice')
    expect(exported.jsonl).not.toContain('sk-1234567890')
    expect(exported.jsonl).not.toContain('ops@acme.de')
    expect(exported.jsonl).not.toContain('13812345678')
    expect(exported.jsonl).toContain('~/shop/token.txt')
    expect(exported.jsonl).toContain('[REDACTED_EMAIL]')
    expect(exported.jsonl).toContain('[REDACTED_PHONE]')
  })
})
