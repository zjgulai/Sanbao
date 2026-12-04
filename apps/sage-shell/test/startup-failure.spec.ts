/** L2-A (ADR-0322): the startup-failure surface — ordering (log → ready → frontmost box →
 *  exit) and the never-throws contract on every dependency failing. F-001 residual: the box is
 *  now a real message box with 「打开数据目录」/「退出」 so agent-desktop can snapshot it. */
import { describe, expect, it } from 'vitest'

import { STARTUP_FAILURE_TITLE, surfaceStartupFailure, type StartupFailureMessageBox } from '../src/main/shell/startup-failure.js'

function deps(overrides: Partial<Parameters<typeof surfaceStartupFailure>[1]> = {}) {
  const events: string[] = []
  const base = {
    writeLog: (line: string) => { events.push(`log:${line.startsWith('sage shell: ')}`) },
    whenReady: async () => { events.push('ready') },
    showMessageBox: async (options: StartupFailureMessageBox) => {
      events.push(`box:${options.title}:${options.message}:${options.buttons.join('/')}`)
      return { response: 1 }
    },
    exit: (code: number) => { events.push(`exit:${code}`) },
  }
  return { events, deps: { ...base, ...overrides } }
}

describe('the startup-failure surface (ADR-0322)', () => {
  it('logs the stack, waits for ready, shows the one named box, then exits nonzero', async () => {
    const h = deps()
    await surfaceStartupFailure(new Error('sage shell: refusing bundled profile install'), h.deps)
    expect(h.events).toEqual([
      'log:true',
      'ready',
      `box:${STARTUP_FAILURE_TITLE}:sage shell: refusing bundled profile install:打开数据目录/退出`,
      'exit:1',
    ])
  })

  it('reveals the data root when 打开数据目录 is pressed, then still exits', async () => {
    const h = deps({
      showMessageBox: async () => ({ response: 0 }),
      revealDataRoot: () => { h.events.push('reveal') },
    })
    await surfaceStartupFailure(new Error('boom'), h.deps)
    expect(h.events).toContain('reveal')
    expect(h.events.at(-1)).toBe('exit:1')
  })

  it('does not reveal anything on 退出 or when revealDataRoot is absent', async () => {
    const h = deps({ showMessageBox: async () => ({ response: 1 }) })
    await surfaceStartupFailure(new Error('boom'), h.deps)
    expect(h.events.some((e) => e === 'reveal')).toBe(false)
    const h2 = deps({ showMessageBox: async () => ({ response: 0 }) })
    await expect(surfaceStartupFailure(new Error('boom'), h2.deps)).resolves.toBeUndefined()
    expect(h2.events.at(-1)).toBe('exit:1')
  })

  it('never throws even when every dependency fails — the box still exits the app', async () => {
    const h = deps({
      writeLog: () => { throw new Error('sink gone') },
      whenReady: async () => { throw new Error('ready failed') },
      showMessageBox: async () => { throw new Error('no display') },
    })
    await expect(surfaceStartupFailure('non-Error failure', h.deps)).resolves.toBeUndefined()
    expect(h.events).toEqual(['exit:1'])
  })
})
