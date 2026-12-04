import { describe, expect, it } from 'vitest'

import { createQuitDrain } from '../src/main/shell/quit-drain.js'

function input(host: () => Promise<unknown>): Parameters<typeof createQuitDrain>[0] {
  return {
    stopInbox: () => undefined,
    stopAutomation: () => undefined,
    revokeMobileBridge: async () => undefined,
    stopHost: host,
  }
}

describe('quit drain wiring', () => {
  it('releases only after a clean host exit', async () => {
    const coordinator = createQuitDrain(input(async () => undefined))
    await expect(coordinator.stop('quit')).resolves.toEqual({ state: 'released', branch: 'quit' })
  })

  it('keeps the lock when the host stop rejects or overruns its budget', async () => {
    const rejected = createQuitDrain(input(async () => { throw new Error('pipe closed') }))
    const failed = await rejected.stop('quit')
    expect(failed.state).toBe('lock-kept')
    expect(failed.state === 'lock-kept' ? failed.failures : []).toEqual(['host: pipe closed'])

    const hanging = createQuitDrain({ ...input(() => new Promise(() => undefined)), stopHost: () => new Promise(() => undefined) })
    const unknown = await hanging.stop('quit')
    expect(unknown.state).toBe('lock-kept')
    expect(unknown.state === 'lock-kept' ? unknown.failures.join(' ') : '').toMatch(/host stop exceeded 5000ms/u)
  }, 15000)
})
