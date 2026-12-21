/** ADR-0493 D12 (A01): a send ack is never completion.
 *
 *  These specs pin the one rule the Playbook runtime got wrong: `session.send` answers that the
 *  prompt entered the inbox, not that the turn ran. A step succeeds only after a NEW `turn/end`
 *  with a non-empty reply; every other ending is a named failure carrying its ack receipt.
 */
import { chmodSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { PlaybookOutcome, PlaybookRunStepRecord, SessionChannelStatus } from '../src/appservice/contracts.js'
import { createPlaybookWiring, evaluateVerifierReply } from '../src/main/main-playbook-wiring.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import type { SagePaths } from '../src/profile/paths.js'

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'sage-playbook-ack-'))
  chmodSync(root, 0o700)
  roots.push(root)
  return root
}

function status(overrides: Partial<SessionChannelStatus>): SessionChannelStatus {
  return {
    state: 'read', sessionId: 'session:one',
    reply: { text: null, endKind: null, failed: false, actions: [] },
    execution: 'idle', lastTurnEnd: null, lastTurnEndEdge: null,
    turnProcess: { durationMs: null, endedAt: null, iterations: null, fileWrites: [] },
    contextUsage: null, transcript: [], reconciled: false, streamBroken: false,
    code: null, records: 0, unapplied: 0, paused: false, pending: [],
    queue: { state: 'unavailable', occurrences: [], reason: 'test' },
    ...overrides,
  } as unknown as SessionChannelStatus
}

const accepted = { state: 'accepted', sessionId: 'session:one', requestId: 'request:one' } as const

async function runOneStep(options: {
  readonly send?: () => Promise<unknown>
  readonly reads?: readonly SessionChannelStatus[] | (() => SessionChannelStatus | undefined)
  readonly withRead?: boolean
}): Promise<PlaybookRunStepRecord> {
  const root = tempRoot()
  let readCalls = 0
  const reads = options.reads
  const readStatus = options.withRead === false
    ? undefined
    : async (): Promise<SessionChannelStatus> => {
        readCalls += 1
        const next = typeof reads === 'function'
          ? reads()
          : reads?.[Math.min(readCalls - 1, reads.length - 1)]
        return next ?? status({})
      }
  const wiring = createPlaybookWiring({ root } as SagePaths, {
    resolveWorkspaceRoot: () => root,
    turnTimeoutMs: 120,
    pollIntervalMs: 10,
    send: (options.send ?? (async () => accepted)) as never,
    ...(readStatus === undefined ? {} : { readStatus }),
  })
  const saved = wiring.playbookSave({ name: 'A01', steps: [{ instruction: 'do one thing' }] })
  if (saved.state !== 'saved') throw new Error('setup failed')
  const outcome = (await wiring.playbookRun({ playbookRef: saved.playbook.playbookRef })) as PlaybookOutcome
  if (outcome.state !== 'started') throw new Error('run did not start')
  return outcome.run.steps![0]!
}

describe('Playbook step completion (ADR-0493 D12)', () => {
  it('succeeds only after a new turn/end with a non-empty reply, keeping the ack separate', async () => {
    let call = 0
    const step = await runOneStep({
      reads: () => {
        call += 1
        // The first read is the pre-send baseline; every later read sees the finished turn.
        return call === 1 ? status({}) : status({ lastTurnEndEdge: '7:completed', lastTurnEnd: 'completed', reply: { text: '已完成', endKind: 'completed', failed: false, actions: [] } })
      },
    })
    expect(step.status).toBe('succeeded')
    expect(step.outputRef).toBe('session:one')
    expect(step.ackRef).toBe('request:one')
    expect(step.reason).toBeNull()
  })

  it('fails a turn that ended in error even though the send was accepted', async () => {
    let call = 0
    const step = await runOneStep({
      reads: () => {
        call += 1
        return call === 1 ? status({}) : status({ lastTurnEndEdge: '8:error', lastTurnEnd: 'error' })
      },
    })
    expect(step.status).toBe('failed')
    expect(step.reason).toBe('turn-error')
    expect(step.outputRef).toBeNull()
    expect(step.ackRef).toBe('request:one')
  })

  it('fails a completed turn whose reply is empty — an end is not proof of work', async () => {
    let call = 0
    const step = await runOneStep({
      reads: () => {
        call += 1
        return call === 1 ? status({}) : status({ lastTurnEndEdge: '9:completed', lastTurnEnd: 'completed', reply: { text: '   ', endKind: 'completed', failed: false, actions: [] } })
      },
    })
    expect(step.status).toBe('failed')
    expect(step.reason).toBe('turn-empty-reply')
  })

  it('fails with turn-timeout when no new turn end appears before the bound', async () => {
    const step = await runOneStep({ reads: () => status({}) })
    expect(step.status).toBe('failed')
    expect(step.reason).toBe('turn-timeout')
    expect(step.ackRef).toBe('request:one')
  })

  it('treats a deferred queue item as not started, never as success', async () => {
    const step = await runOneStep({
      send: async () => ({ state: 'deferred', itemId: 'item:one' }),
    })
    expect(step.status).toBe('failed')
    expect(step.reason).toBe('step-deferred')
    expect(step.ackRef).toBe('item:one')
  })

  it('fails closed with completion-unobservable when the wiring cannot read the session', async () => {
    const step = await runOneStep({ withRead: false })
    expect(step.status).toBe('failed')
    expect(step.reason).toBe('completion-unobservable')
    expect(step.ackRef).toBe('request:one')
  })
})

describe('Playbook seller handoff sanitization', () => {
  it('sanitizes the complete handoff summary before slicing, saving runs.json and sending step 2', async () => {
    const root = tempRoot()
    const perMatterCalls = new Map<string, number>()
    const sentTexts: string[] = []
    const summaryPrefix = '交接 /Users/alice/reply\n查看 https://example.test/a，席位AGT-005。'
    // Split the raw seat ID at the 600-character boundary to catch truncate-before-sanitize regressions.
    const summary = summaryPrefix + '长'.repeat(598 - summaryPrefix.length) + 'AGT-005' + '末'.repeat(30)
    const wiring = createPlaybookWiring({ root } as SagePaths, {
      resolveWorkspaceRoot: () => root,
      turnTimeoutMs: 120,
      pollIntervalMs: 10,
      send: async (request) => { sentTexts.push(request.text); return { state: 'accepted', requestId: 'request:one' } },
      readStatus: async ({ matterRef }) => {
        const count = (perMatterCalls.get(matterRef) ?? 0) + 1
        perMatterCalls.set(matterRef, count)
        if (count === 1) return status({})
        return status({
          lastTurnEndEdge: '3:completed',
          lastTurnEnd: 'completed',
          reply: {
            text: matterRef.endsWith(':step-1')
              ? summary
              : '核查完成，交接中的绝对路径与内部编号已净化。 /Users/alice/reply AGT-005 https://example.org/AGT-005?code=D04-05#A3\n[VERIFIER_PASS]\n',
            endKind: 'completed', failed: false, actions: [],
          },
        })
      },
    })
    const instruction = '保留原指令 /Users/alice/instruction AGT-005'
    const saved = wiring.playbookSave({
      name: 'SanitizedHandoff',
      steps: [
        { ordinal: 1, instruction, expertRef: 'AGT-008', role: 'executor' },
        { ordinal: 2, instruction, expertRef: 'AGT-012', role: 'verifier' },
      ],
    })
    if (saved.state !== 'saved') throw new Error('setup failed')
    const outcome = await wiring.playbookRun({ playbookRef: saved.playbook.playbookRef }) as PlaybookOutcome
    expect(outcome.state).toBe('started')
    if (outcome.state !== 'started') return
    expect(outcome.run.steps!.map((step) => step.status)).toEqual(['succeeded', 'succeeded'])
    const handoff = outcome.run.steps![0]!.handoffSummary!
    expect(handoff).toHaveLength(600)
    expect(handoff).not.toContain('/Users/alice')
    expect(handoff).not.toContain('AGT-')
    expect(handoff).toContain('查看 https://example.test/a，席位[REDACTED]。')
    expect(sentTexts[0]).toContain(instruction)
    expect(sentTexts[1]).toContain(instruction)
    expect(sentTexts[1]).toContain('（AGT-008）')
    expect(sentTexts[1]).toContain('[@preset:AGT-012]')
    expect(sentTexts[1]).toContain('交接结论：')
    expect(sentTexts[1]).not.toContain('/Users/alice/reply')
    expect(sentTexts[1]).toContain('交接结论：' + handoff)
    const disk = JSON.parse(readFileSync(join(root, DATA_FILES.playbooksRuns), 'utf8')) as Array<{ steps: Array<{ instruction: string, expertRef: string, handoffSummary: string }> }>
    const diskSteps = disk[0]!.steps
    expect(diskSteps.map((step) => step.instruction)).toEqual([instruction, instruction])
    expect(diskSteps.map((step) => step.expertRef)).toEqual(['AGT-008', 'AGT-012'])
    expect(diskSteps[0]!.handoffSummary).toBe(handoff)
    expect(diskSteps[1]!.handoffSummary).not.toContain('/Users/alice/reply')
    expect(diskSteps[1]!.handoffSummary).toContain('https://example.org/AGT-005?code=D04-05#A3')
    expect(diskSteps[1]!.handoffSummary.replace('https://example.org/AGT-005?code=D04-05#A3', '')).not.toContain('AGT-005')
  })
})

describe('Playbook verifier fail-closed verdict (ADR-0586 NA-05)', () => {
  async function runVerifierStep(replyText: string): Promise<{
    readonly step: PlaybookRunStepRecord
    readonly sentText: string
  }> {
    const root = tempRoot()
    const perMatterCalls = new Map<string, number>()
    const sendSpy = vi.fn(async () => accepted)
    const wiring = createPlaybookWiring({ root } as SagePaths, {
      resolveWorkspaceRoot: () => root,
      turnTimeoutMs: 120,
      pollIntervalMs: 10,
      send: sendSpy as never,
      readStatus: async ({ matterRef }) => {
        const count = (perMatterCalls.get(matterRef) ?? 0) + 1
        perMatterCalls.set(matterRef, count)
        if (count === 1) return status({})
        if (matterRef.endsWith(':step-1')) {
          return status({
            lastTurnEndEdge: '1:completed',
            lastTurnEnd: 'completed',
            reply: { text: '执行步骤结论（无 verifier 标记）', endKind: 'completed', failed: false, actions: [] },
          })
        }
        return status({
          lastTurnEndEdge: '2:completed',
          lastTurnEnd: 'completed',
          reply: { text: replyText, endKind: 'completed', failed: false, actions: [] },
        })
      },
    })
    const saved = wiring.playbookSave({
      name: 'VerifierGateTwo',
      steps: [
        { ordinal: 1, instruction: '生成结果', expertRef: 'AGT-008', role: 'executor' },
        { ordinal: 2, instruction: '独立审校', expertRef: 'AGT-012', role: 'verifier' },
      ],
    })
    if (saved.state !== 'saved') throw new Error('setup failed')
    const outcome = (await wiring.playbookRun({ playbookRef: saved.playbook.playbookRef })) as PlaybookOutcome
    if (outcome.state !== 'started') throw new Error('run did not start')
    const verifierSendCall = sendSpy.mock.calls.find((c) => (c[0] as { matterRef: string }).matterRef.endsWith(':step-2'))
    return {
      step: outcome.run.steps![1]!,
      sentText: (verifierSendCall?.[0] as { text: string } | undefined)?.text ?? '',
    }
  }

  it('requires standalone [VERIFIER_PASS] and passes when present without reject', async () => {
    const { step, sentText } = await runVerifierStep('全部核查通过。\n[VERIFIER_PASS]\n')
    expect(sentText).toContain('[VERIFIER_PASS]')
    expect(sentText).toContain('[VERIFIER_REJECT]')
    expect(step.status).toBe('succeeded')
    expect(step.reason).toBeNull()
  })

  it('fails closed as verifier-rejected when standalone [VERIFIER_REJECT] appears alone or alongside pass', async () => {
    const onlyReject = await runVerifierStep('发现金额矛盾。\n  [VERIFIER_REJECT]  ')
    expect(onlyReject.step.status).toBe('failed')
    expect(onlyReject.step.reason).toBe('verifier-rejected')

    const both = await runVerifierStep('[VERIFIER_PASS]\n但是缺凭证\n[VERIFIER_REJECT]')
    expect(both.step.status).toBe('failed')
    expect(both.step.reason).toBe('verifier-rejected')
  })

  it('fails closed as verifier-verdict-missing when verdict line is omitted, inline, or only inside fenced code', async () => {
    const omitted = await runVerifierStep('全部核查通过，没有任何问题。')
    expect(omitted.step.status).toBe('failed')
    expect(omitted.step.reason).toBe('verifier-verdict-missing')

    const inlineMention = await runVerifierStep('结论：尚不满足 [VERIFIER_PASS] 条件，请人工核对。')
    expect(inlineMention.step.status).toBe('failed')
    expect(inlineMention.step.reason).toBe('verifier-verdict-missing')

    const fencedOnly = await runVerifierStep('模板示例：\n```text\n[VERIFIER_PASS]\n```\n正文未给判决。')
    expect(fencedOnly.step.status).toBe('failed')
    expect(fencedOnly.step.reason).toBe('verifier-verdict-missing')
    expect(evaluateVerifierReply('~~~\n[VERIFIER_REJECT]\n~~~\n核查正常\n[VERIFIER_PASS]')).toEqual({ ok: true })
  })
})
