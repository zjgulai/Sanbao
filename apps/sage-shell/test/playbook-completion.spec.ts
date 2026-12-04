/** ADR-0493 D12 (A01): a send ack is never completion.
 *
 *  These specs pin the one rule the Playbook runtime got wrong: `session.send` answers that the
 *  prompt entered the inbox, not that the turn ran. A step succeeds only after a NEW `turn/end`
 *  with a non-empty reply; every other ending is a named failure carrying its ack receipt.
 */
import { chmodSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { PlaybookOutcome, PlaybookRunStepRecord, SessionChannelStatus } from '../src/appservice/contracts.js'
import { createPlaybookWiring, evaluateVerifierReply } from '../src/main/main-playbook-wiring.js'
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
