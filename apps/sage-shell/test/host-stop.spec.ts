import { describe, expect, it } from 'vitest'

import { classifyHostStop, decideLockRelease } from '../src/main/shell/host-stop.js'
import { createStopCoordinator, type StopBranch } from '../src/main/shell/root-stop-coordinator.js'

describe('BR-74 Host stop result', () => {
  it('reports stopped only for a real clean exit', () => {
    expect(classifyHostStop({ exited: true, exitCode: 0, signal: null, timedOut: false })).toEqual({ state: 'stopped' })
  })

  it('never reports stopped for a signal, non-zero exit, overrun or an unexited process', () => {
    expect(classifyHostStop({ exited: true, exitCode: null, signal: 'SIGKILL', timedOut: false })).toMatchObject({ state: 'failed' })
    expect(classifyHostStop({ exited: true, exitCode: 3, signal: null, timedOut: false })).toMatchObject({ state: 'failed' })
    expect(classifyHostStop({ exited: false, exitCode: null, signal: null, timedOut: true })).toMatchObject({ state: 'unknown' })
    expect(classifyHostStop({ exited: false, exitCode: null, signal: null, timedOut: false })).toMatchObject({ state: 'unknown' })
  })

  it('releases the lock only when every managed stop is stopped', () => {
    expect(decideLockRelease([{ state: 'stopped' }, { state: 'stopped' }])).toBe('release')
    expect(decideLockRelease([{ state: 'stopped' }, { state: 'failed', reason: 'x' }])).toBe('keep-locked')
    expect(decideLockRelease([{ state: 'unknown', reason: 'x' }])).toBe('keep-locked')
  })
})

describe('BR-75 stop coordinator', () => {
  const drained = { state: 'drained' as const }
  const stoppedHost = { state: 'stopped' as const }

  it('releases the lock once after a clean drain across any branch', async () => {
    for (const branch of ['quit', 'logout', 'identity-lost', 'boot-failure'] as const satisfies readonly StopBranch[]) {
      let released = 0
      const coordinator = createStopCoordinator({
        drain: async () => ({ drain: drained, host: stoppedHost }),
        releaseLock: () => { released += 1 },
      })
      await expect(coordinator.stop(branch)).resolves.toEqual({ state: 'released', branch })
      expect(released).toBe(1)
    }
  })

  it('keeps the lock and names failures when the drain or Host did not stop', async () => {
    let released = 0
    const coordinator = createStopCoordinator({
      drain: async () => ({
        drain: { state: 'locked', failures: [{ name: 'inbox', reason: 'still polling' }] },
        host: { state: 'unknown', reason: 'exited late' },
      }),
      releaseLock: () => { released += 1 },
    })
    const result = await coordinator.stop('logout')
    expect(result.state).toBe('lock-kept')
    if (result.state !== 'lock-kept') return
    expect(result.failures).toEqual(['inbox: still polling', 'host: exited late'])
    expect(released).toBe(0)
  })

  it('returns the first result to a second branch instead of re-reporting clean shutdown', async () => {
    let released = 0
    const coordinator = createStopCoordinator({
      drain: async () => ({ drain: drained, host: stoppedHost }),
      releaseLock: () => { released += 1 },
    })
    const first = await coordinator.stop('quit')
    const second = await coordinator.stop('logout')
    expect(second).toEqual(first)
    expect(released).toBe(1)
  })
})
