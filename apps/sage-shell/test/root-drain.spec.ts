import { describe, expect, it } from 'vitest'

import { drainRoot, type DrainOwner } from '../src/main/shell/root-drain.js'

const stopped = (): Promise<{ state: 'stopped' }> => Promise.resolve({ state: 'stopped' })

describe('BR-73 awaitable background drain', () => {
  it('answers drained only when every owner reports stopped, in the given order', async () => {
    const order: string[] = []
    const owners: DrainOwner[] = ['inbox', 'automation', 'mobile', 'oidc'].map((name) => ({
      name,
      stop: async () => { order.push(name); return { state: 'stopped' } },
    }))
    await expect(drainRoot({ owners })).resolves.toEqual({ state: 'drained' })
    expect(order).toEqual(['inbox', 'automation', 'mobile', 'oidc'])
  })

  it('keeps the root locked when any owner fails, naming every failure', async () => {
    const owners: DrainOwner[] = [
      { name: 'inbox', stop: stopped },
      { name: 'automation', stop: async () => ({ state: 'failed', reason: 'scheduler still dispatching' }) },
      { name: 'mobile', stop: async () => { throw new Error('listener close threw') } },
    ]
    await expect(drainRoot({ owners })).resolves.toEqual({
      state: 'locked',
      failures: [
        { name: 'automation', reason: 'scheduler still dispatching' },
        { name: 'mobile', reason: 'listener close threw' },
      ],
    })
  })

  it('answers unknown (not stopped) when an owner exceeds its budget', async () => {
    const owners: DrainOwner[] = [
      { name: 'slow', stop: () => new Promise((resolve) => setTimeout(() => resolve({ state: 'stopped' }), 50)) },
    ]
    const outcome = await drainRoot({ owners, timeoutMs: 10 })
    expect(outcome.state).toBe('locked')
    if (outcome.state !== 'locked') return
    expect(outcome.failures[0]?.name).toBe('slow')
    expect(outcome.failures[0]?.reason).toMatch(/drain timeout/)
  })
})
