import { constants as fsConstants, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { access, realpath, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createWorkspacePickRunner } from '../src/main/local-system-runners.js'
import { createWorkspaceAdoption, createWorkspaceAdoptionController, type WorkspaceAdoptionPorts } from '../src/main/workspace/workspace-adoption.js'
import { adoptDesktopWorkspace, pickDesktopWorkspace } from '../src/product/app/desktop/matter/adopt.js'
import { decideTrialWorkspace } from '../src/main/authority/trial-mode.js'
import { withProjectionReadTestAdmission } from './support/projection-read-test-runner.js'

/**
 * Ticket 010, adoption chain (US-057~062). The order is the contract: pick first, create only when
 * a path came back. A cancelled pick must not reach the create call at all — "the user closed the
 * picker" can never leave a record — and every refusal keeps its own machine code.
 */

const ADOPT_PATH = 'dsh-app://app/.sage/workspace/adopt'

type RecordedCall = { endpoint: string; payload: readonly unknown[] }

// OFF-4: adoption bridges must never consult the Host directory/pick endpoint — the native picker
// is main's own dialog.showOpenDialog (src/main/index.ts), and directory/pick stays registered on
// the Host only for compatibility. Every bridge built here is re-checked after its test below.
const recordedBridges: RecordedCall[][] = []

function recordingBridge(answers: Record<string, unknown>) {
  const calls: RecordedCall[] = []
  const call = async (endpoint: string, payload: readonly unknown[] = []) => {
    calls.push({ endpoint, payload })
    return answers[endpoint]
  }
  recordedBridges.push(calls)
  return { call, calls }
}

afterEach(() => {
  vi.unstubAllGlobals()
  for (const calls of recordedBridges.splice(0)) {
    expect(
      calls.map((entry) => entry.endpoint),
      'adoption must never fall back to the Host directory/pick endpoint',
    ).not.toContain('directory/pick')
  }
})

const adoptedAnswer = { ok: true, result: { workspace: { workspaceId: 'ws-1', path: '/Users/someone/project', title: 'project', createdAt: '2026-10-02T00:00:00Z' } } }
const canonicalPath = '/Users/someone/project'
const SAGE_ROOT = '/sage/data/root'
const workspaceRow = { workspaceId: 'ws-1', path: canonicalPath, title: 'project', sessionCount: 0, createdAt: '2026-10-02T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z' }
function nativePorts(override: Partial<WorkspaceAdoptionPorts> = {}): WorkspaceAdoptionPorts {
  let reads = 0
  return {
    sageRoot: SAGE_ROOT,
    pickDirectory: async () => ({ state: 'picked', path: canonicalPath }),
    realpath: async (path) => path,
    stat: async () => ({ isDirectory: () => true }),
    access: async () => undefined,
    readWorkspaces: async () => {
      const entries = reads++ === 0 ? [] : [workspaceRow]
      return { source: 'workspace-follow', state: 'read', reason: null, entries, order: entries.map((entry) => entry.workspaceId), archivedSessions: 0, frames: 1, unapplied: 0 }
    },
    authorize: async () => ({ state: 'allowed', binding: 'session:one|policy:one|frame:one' }),
    ...override,
  }
}

describe('adoption asks to pick first and only then asks to create', () => {
  it('refuses before the native picker when main cannot resolve an action grant', async () => {
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    let picked = false
    const adopt = createWorkspaceAdoption(bridge.call, nativePorts({
      sageRoot: SAGE_ROOT,
      pickDirectory: async () => { picked = true; return { state: 'picked', path: canonicalPath } },
      authorize: async () => ({ state: 'refused', code: 'workspace-authority-unavailable' }),
    }))
    expect(await adopt()).toEqual({ state: 'refused', code: 'workspace-authority-unavailable' })
    expect(picked, 'the picker must not open when authority is already refused').toBe(false)
    expect(bridge.calls).toEqual([])
  })

  it('uses the main-owned picker and cancels without a Host call or a workspace write', async () => {
    const bridge = recordingBridge({})
    const adopt = createWorkspaceAdoption(bridge.call, {
      sageRoot: SAGE_ROOT,
      pickDirectory: async () => ({ state: 'picked', path: null }),
      realpath: async (path: string) => path,
      stat: async () => ({ isDirectory: () => true }),
      access: async () => undefined,
      readWorkspaces: async () => ({ state: 'read', entries: [], order: [], frames: 1, unapplied: 0 }),
      authorize: async () => ({ state: 'allowed', binding: 'session:one|policy:one|frame:one' }),
    })
    expect(await adopt()).toEqual({ state: 'cancelled' })
    expect(bridge.calls).toEqual([])
  })

  it('refuses missing main-owned authorization before opening the picker or touching Host', async () => {
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    let picked = 0
    const adopt = createWorkspaceAdoption(bridge.call, {
      sageRoot: SAGE_ROOT,
      pickDirectory: async () => { picked += 1; return { state: 'picked', path: '/Users/someone/project' } },
      realpath: async (path: string) => path,
      stat: async () => ({ isDirectory: () => true }),
      access: async () => undefined,
      readWorkspaces: async () => ({ source: 'workspace-follow', state: 'read', reason: null, entries: [], order: [], archivedSessions: 0, frames: 1, unapplied: 0 }),
      authorize: async () => ({ state: 'refused', code: 'workspace-authority-unavailable' }),
    })
    expect(await adopt()).toEqual({ state: 'refused', code: 'workspace-authority-unavailable' })
    expect(picked).toBe(0)
    expect(bridge.calls).toEqual([])
  })

  it('rejects an unreadable or non-directory selection without creating a registration', async () => {
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    for (const invalid of [
      { realpath: async () => { throw new Error('missing') }, stat: async () => ({ isDirectory: () => true }) },
      { realpath: async (p) => (p === SAGE_ROOT ? SAGE_ROOT : '/Users/someone/project'), stat: async () => ({ isDirectory: () => false }) },
    ]) {
      const adopt = createWorkspaceAdoption(bridge.call, {
        sageRoot: SAGE_ROOT,
        pickDirectory: async () => ({ state: 'picked', path: '/Users/someone/project' }),
        ...invalid,
        access: async () => undefined,
        readWorkspaces: async () => ({ source: 'workspace-follow', state: 'read', reason: null, entries: [], order: [], archivedSessions: 0, frames: 1, unapplied: 0 }),
        authorize: async () => ({ state: 'allowed', binding: 'session:one|policy:one|frame:one' }),
      })
      expect(await adopt()).toMatchObject({ state: 'refused' })
    }
    expect(bridge.calls).toEqual([])
  })

  it('refuses a directory that overlaps any shared protected root (BR-68)', async () => {
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    const adopt = createWorkspaceAdoption(bridge.call, {
      sageRoot: SAGE_ROOT,
      pickDirectory: async () => ({ state: 'picked', path: '/Users/someone/project' }),
      realpath: async (path) => path,
      stat: async () => ({ isDirectory: () => true }),
      access: async () => undefined,
      readWorkspaces: async () => ({ source: 'workspace-follow', state: 'read', reason: null, entries: [], order: [], archivedSessions: 0, frames: 1, unapplied: 0 }),
      authorize: async () => ({ state: 'allowed', binding: 'session:one|policy:one|frame:one' }),
      // A trial root that does not equal the formal root still blocks an overlapping workspace.
      protectedRoots: ['/Users/someone/project/trial-root'],
    })
    await expect(adopt()).resolves.toMatchObject({ state: 'refused', code: 'workspace-overlaps-sage-root' })
    expect(bridge.calls).toEqual([])
  })

  it('is idempotent for an already registered canonical directory', async () => {
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    const readWorkspaces = async () => ({
      source: 'workspace-follow' as const, state: 'read' as const, reason: null,
      entries: [{ workspaceId: 'ws-1', path: '/Users/someone/project', title: 'project', sessionCount: 0, createdAt: '2026-10-02T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z' }],
      order: ['ws-1'], archivedSessions: 0, frames: 1, unapplied: 0,
    })
    const adopt = createWorkspaceAdoption(bridge.call, {
      sageRoot: SAGE_ROOT,
      pickDirectory: async () => ({ state: 'picked', path: '/Users/someone/project' }),
      realpath: async (p) => (p === SAGE_ROOT ? SAGE_ROOT : '/Users/someone/project'),
      stat: async () => ({ isDirectory: () => true }),
      access: async () => undefined,
      readWorkspaces,
      authorize: async () => ({ state: 'allowed', binding: 'session:one|policy:one|frame:one' }),
    })
    expect(await adopt()).toEqual({ state: 'adopted', workspaceId: 'ws-1', path: '/Users/someone/project', title: 'project' })
    expect(await adopt()).toEqual({ state: 'adopted', workspaceId: 'ws-1', path: '/Users/someone/project', title: 'project' })
    expect(bridge.calls).toEqual([])
  })

  it('rejects a canonical directory when main lacks read and write access before create', async () => {
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    const adopt = createWorkspaceAdoption(bridge.call, {
      sageRoot: SAGE_ROOT,
      pickDirectory: async () => ({ state: 'picked', path: '/Users/someone/project' }),
      realpath: async (p) => (p === SAGE_ROOT ? SAGE_ROOT : '/Users/someone/project'),
      stat: async () => ({ isDirectory: () => true }),
      access: async () => { throw new Error('permission denied') },
      readWorkspaces: async () => ({ source: 'workspace-follow', state: 'read', reason: null, entries: [], order: [], archivedSessions: 0, frames: 1, unapplied: 0 }),
      authorize: async () => ({ state: 'allowed', binding: 'session:one|policy:one|frame:one' }),
    })
    expect(await adopt()).toEqual({ state: 'refused', code: 'workspace-directory-unavailable' })
    expect(bridge.calls).toEqual([])
  })

  it('rejects an identity or policy change before Host write even when the picker succeeded', async () => {
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    let checks = 0
    const adopt = createWorkspaceAdoption(bridge.call, {
      sageRoot: SAGE_ROOT,
      pickDirectory: async () => ({ state: 'picked', path: '/Users/someone/project' }),
      realpath: async (p) => (p === SAGE_ROOT ? SAGE_ROOT : '/Users/someone/project'),
      stat: async () => ({ isDirectory: () => true }),
      access: async () => undefined,
      readWorkspaces: async () => ({ source: 'workspace-follow', state: 'read', reason: null, entries: [], order: [], archivedSessions: 0, frames: 1, unapplied: 0 }),
      authorize: async () => ({ state: 'allowed', binding: `session:one|policy:${++checks}|frame:one` }),
    })
    expect(await adopt()).toEqual({ state: 'refused', code: 'workspace-authority-stale' })
    expect(bridge.calls).toEqual([])
  })

  it('coalesces two concurrent adoption requests into one picker and one Host create', async () => {
    let release: ((value: { readonly state: 'picked', readonly path: string | null }) => void) | undefined
    const pickDirectory = () => new Promise<{ readonly state: 'picked', readonly path: string | null }>((resolve) => { release = resolve })
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    let reads = 0
    const adopt = createWorkspaceAdoption(bridge.call, {
      sageRoot: SAGE_ROOT,
      pickDirectory,
      realpath: async (p) => (p === SAGE_ROOT ? SAGE_ROOT : '/Users/someone/project'),
      stat: async () => ({ isDirectory: () => true }),
      access: async () => undefined,
      readWorkspaces: async () => {
        const entries = reads++ === 0 ? [] : [{ workspaceId: 'ws-1', path: '/Users/someone/project', title: 'project', sessionCount: 0, createdAt: '2026-10-02T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z' }]
        return { source: 'workspace-follow', state: 'read', reason: null, entries, order: entries.map((entry) => entry.workspaceId), archivedSessions: 0, frames: 1, unapplied: 0 }
      },
      authorize: async () => ({ state: 'allowed', binding: 'session:one|policy:one|frame:one' }),
    })
    const first = adopt()
    const second = adopt()
    await Promise.resolve()
    expect(release).toBeDefined()
    release!({ state: 'picked', path: '/Users/someone/project' })
    expect(await Promise.all([first, second])).toEqual([
      { state: 'adopted', workspaceId: 'ws-1', path: '/Users/someone/project', title: 'project' },
      { state: 'adopted', workspaceId: 'ws-1', path: '/Users/someone/project', title: 'project' },
    ])
    expect(bridge.calls.filter((entry) => entry.endpoint === 'workspace/create')).toHaveLength(1)
  })

  it('rejects duplicate workspace paths and conflicting create read-back without inventing success', async () => {
    const selectedPath = '/Users/someone/project'
    const entry = (workspaceId: string, path: string) => ({ workspaceId, path, title: 'project', sessionCount: 0, createdAt: '2026-10-02T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z' })
    const scenarios = [
      [[entry('ws-1', selectedPath), entry('ws-2', selectedPath)]],
      [[], [entry('ws-1', selectedPath), entry('ws-2', selectedPath)]],
      [[], [entry('ws-other', selectedPath)]],
      [[], [entry('ws-1', '/Users/someone/other')]],
    ]
    for (const [before, after = before] of scenarios) {
      const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
      let reads = 0
      const adopt = createWorkspaceAdoption(bridge.call, {
        sageRoot: SAGE_ROOT,
        pickDirectory: async () => ({ state: 'picked', path: selectedPath }),
        realpath: async (p) => (p === SAGE_ROOT ? SAGE_ROOT : selectedPath),
        stat: async () => ({ isDirectory: () => true }),
        access: async () => undefined,
        readWorkspaces: async () => {
          const entries = reads++ === 0 ? before : after
          return { source: 'workspace-follow', state: 'read', reason: null, entries, order: entries.map((item) => item.workspaceId), archivedSessions: 0, frames: 1, unapplied: 0 }
        },
        authorize: async () => ({ state: 'allowed', binding: 'session:one|policy:one|frame:one' }),
      })
      expect(await adopt()).toEqual({ state: 'refused', code: 'workspace-follow-conflict' })
      expect(bridge.calls.filter((entry) => entry.endpoint === 'workspace/create')).toHaveLength(before.length ? 0 : 1)
    }
  })

  it('refuses a post-create fold that cannot be read instead of reporting the Host ack as adoption', async () => {
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    let reads = 0
    const adopt = createWorkspaceAdoption(bridge.call, {
      sageRoot: SAGE_ROOT,
      pickDirectory: async () => ({ state: 'picked', path: '/Users/someone/project' }),
      realpath: async (p) => (p === SAGE_ROOT ? SAGE_ROOT : '/Users/someone/project'),
      stat: async () => ({ isDirectory: () => true }),
      access: async () => undefined,
      readWorkspaces: async () => ({ source: 'workspace-follow', state: reads++ === 0 ? 'read' : 'unavailable', reason: reads === 1 ? null : 'bridge-host-not-ready', entries: [], order: [], archivedSessions: 0, frames: reads === 1 ? 1 : 0, unapplied: 0 }),
      authorize: async () => ({ state: 'allowed', binding: 'session:one|policy:one|frame:one' }),
    })
    expect(await adopt()).toEqual({ state: 'refused', code: 'workspace-follow-unavailable' })
  })

  it('reads a fresh Host fold before and after create, and adopts only the exact canonical path and id', async () => {
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    let reads = 0
    const adopt = createWorkspaceAdoption(bridge.call, {
      sageRoot: SAGE_ROOT,
      pickDirectory: async () => ({ state: 'picked', path: '/Users/someone/project' }),
      realpath: async (p) => (p === SAGE_ROOT ? SAGE_ROOT : '/Users/someone/project'),
      stat: async () => ({ isDirectory: () => true }),
      access: async () => undefined,
      readWorkspaces: async () => {
        reads += 1
        return {
          source: 'workspace-follow' as const, state: 'read' as const, reason: null,
          entries: reads === 1 ? [] : [{ workspaceId: 'ws-1', path: '/Users/someone/project', title: 'project', sessionCount: 0, createdAt: '2026-10-02T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z' }],
          order: reads === 1 ? [] : ['ws-1'], archivedSessions: 0, frames: 1, unapplied: 0,
        }
      },
      authorize: async () => ({ state: 'allowed', binding: 'session:one|policy:one|frame:one' }),
    })
    expect(await adopt()).toEqual({ state: 'adopted', workspaceId: 'ws-1', path: '/Users/someone/project', title: 'project' })
    expect(reads).toBe(2)
    expect(bridge.calls).toEqual([{ endpoint: 'workspace/create', payload: [{ path: '/Users/someone/project' }] }])
  })

  it('retries lagging post-create folds and adopts from authoritative workspace/create record when no conflict exists', async () => {
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    let reads = 0
    const adoptEventually = createWorkspaceAdoption(bridge.call, {
      sageRoot: SAGE_ROOT,
      pickDirectory: async () => ({ state: 'picked', path: canonicalPath }),
      realpath: async (p) => p,
      stat: async () => ({ isDirectory: () => true }),
      access: async () => undefined,
      readWorkspaces: async () => {
        reads += 1
        const entries = reads >= 4 ? [{ ...workspaceRow, title: 'follow-title' }] : []
        return {
          source: 'workspace-follow' as const, state: 'read' as const, reason: null,
          entries, order: entries.map((entry) => entry.workspaceId), archivedSessions: 0, frames: 1, unapplied: 0,
        }
      },
      authorize: async () => ({ state: 'allowed', binding: 'session:one|policy:one|frame:one' }),
    })
    expect(await adoptEventually()).toEqual({ state: 'adopted', workspaceId: 'ws-1', path: canonicalPath, title: 'follow-title' })
    expect(reads).toBe(4)

    let lagReads = 0
    const adoptLagging = createWorkspaceAdoption(bridge.call, {
      sageRoot: SAGE_ROOT,
      pickDirectory: async () => ({ state: 'picked', path: canonicalPath }),
      realpath: async (p) => p,
      stat: async () => ({ isDirectory: () => true }),
      access: async () => undefined,
      readWorkspaces: async () => {
        lagReads += 1
        return {
          source: 'workspace-follow' as const, state: 'read' as const, reason: null,
          entries: [], order: [], archivedSessions: 0, frames: 1, unapplied: 0,
        }
      },
      authorize: async () => ({ state: 'allowed', binding: 'session:one|policy:one|frame:one' }),
    })
    expect(await adoptLagging()).toEqual({ state: 'adopted', workspaceId: 'ws-1', path: canonicalPath, title: 'project' })
    expect(lagReads).toBe(6)
  })

  it('stops after a cancelled main picker — no create call, nothing to record', async () => {
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    const adopt = createWorkspaceAdoption(bridge.call, nativePorts({ pickDirectory: async () => ({ state: 'picked', path: null }) }))
    expect(await adopt()).toEqual({ state: 'cancelled' })
    expect(bridge.calls).toEqual([])
  })

  it('never creates when the native picker fails', async () => {
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    const adopt = createWorkspaceAdoption(bridge.call, nativePorts({ pickDirectory: async () => { throw new Error('picker failed') } }))
    expect(await adopt()).toEqual({ state: 'refused', code: 'workspace-picker-unavailable' })
    expect(bridge.calls).toEqual([])
  })

  it('adopts with the selected path and reports only the matching workspace from Host follow', async () => {
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    const adopt = createWorkspaceAdoption(bridge.call, nativePorts())
    expect(await adopt()).toEqual({ state: 'adopted', workspaceId: 'ws-1', path: canonicalPath, title: 'project' })
    expect(bridge.calls).toEqual([{ endpoint: 'workspace/create', payload: [{ path: canonicalPath }] }])
  })

  it('does not treat a malformed non-cancelled picker response as a cancellation', async () => {
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    const adopt = createWorkspaceAdoption(bridge.call, nativePorts({ pickDirectory: async () => ({ state: 'picked', path: '' }) }))
    expect(await adopt()).toEqual({ state: 'refused', code: 'bridge-path-invalid' })
    expect(bridge.calls).toEqual([])
  })

  it('refuses a picker result that is not an absolute path before any create call', async () => {
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    const outcome = await createWorkspaceAdoption(bridge.call, nativePorts({ pickDirectory: async () => ({ state: 'picked', path: 'relative/project' }) }))()
    expect(outcome).toEqual({ state: 'refused', code: 'bridge-path-invalid' })
    expect(bridge.calls).toEqual([])
  })

  it('refuses when the custodian omits its canonical path instead of trusting the picker fallback', async () => {
    const bridge = recordingBridge({ 'workspace/create': { ok: true, result: { workspace: { workspaceId: 'ws-1', title: 'project' } } } })
    const outcome = await createWorkspaceAdoption(bridge.call, nativePorts())()
    expect(outcome).toEqual({ state: 'refused', code: 'bridge-answer-unrecognised' })
  })

  it('refuses when the custodian reports a path different from the selected directory', async () => {
    const bridge = recordingBridge({ 'workspace/create': { ok: true, result: { workspace: { workspaceId: 'ws-1', path: '/Users/someone/other', title: 'other' } } } })
    const outcome = await createWorkspaceAdoption(bridge.call, nativePorts())()
    expect(outcome).toEqual({ state: 'refused', code: 'bridge-answer-unrecognised' })
  })

  it('carries a Host refusal code back instead of a workspace', async () => {
    const refused = recordingBridge({ 'workspace/create': { ok: false, code: 'bridge-path-invalid' } })
    expect(await createWorkspaceAdoption(refused.call, nativePorts())()).toEqual({ state: 'refused', code: 'bridge-path-invalid' })

    const shapeless = recordingBridge({ 'workspace/create': { ok: true, result: { workspace: { path: canonicalPath } } } })
    expect(await createWorkspaceAdoption(shapeless.call, nativePorts())()).toEqual({ state: 'refused', code: 'bridge-answer-unrecognised' })

    const nonsense = recordingBridge({ 'workspace/create': 'not an answer' })
    expect(await createWorkspaceAdoption(nonsense.call, nativePorts())()).toEqual({ state: 'refused', code: 'bridge-answer-unrecognised' })
  })
})

describe('every adoption scenario stays off the Host directory/pick endpoint', () => {
  it('reaches at most workspace/create even when a Host picker answer would succeed', async () => {
    // A decoy Host answer that would silently satisfy a fallback: if adoption ever consulted the
    // Host picker, the call would succeed and this decoy path would flow into the create payload.
    const decoy = {
      'directory/pick': { ok: true, result: { path: '/Users/someone/decoy' } },
      'workspace/create': adoptedAnswer,
    }
    const registered = {
      source: 'workspace-follow' as const, state: 'read' as const, reason: null,
      entries: [workspaceRow], order: ['ws-1'], archivedSessions: 0, frames: 1, unapplied: 0,
    }
    const scenarios: Array<{
      name: string
      answers: Record<string, unknown>
      ports: Partial<WorkspaceAdoptionPorts>
      outcome: unknown
      calls: string[]
    }> = [
      { name: 'grant refusal before the picker', answers: decoy, ports: { authorize: async () => ({ state: 'refused', code: 'workspace-authority-unavailable' }) }, outcome: { state: 'refused', code: 'workspace-authority-unavailable' }, calls: [] },
      { name: 'native picker cancelled', answers: decoy, ports: { pickDirectory: async () => ({ state: 'picked', path: null }) }, outcome: { state: 'cancelled' }, calls: [] },
      { name: 'native picker failed', answers: decoy, ports: { pickDirectory: async () => { throw new Error('picker failed') } }, outcome: { state: 'refused', code: 'workspace-picker-unavailable' }, calls: [] },
      { name: 'unusable picked path', answers: decoy, ports: { pickDirectory: async () => ({ state: 'picked', path: 'relative/project' }) }, outcome: { state: 'refused', code: 'bridge-path-invalid' }, calls: [] },
      { name: 'unreadable directory', answers: decoy, ports: { realpath: async () => { throw new Error('missing') } }, outcome: { state: 'refused', code: 'workspace-directory-unavailable' }, calls: [] },
      { name: 'already registered directory', answers: decoy, ports: { readWorkspaces: async () => registered }, outcome: { state: 'adopted', workspaceId: 'ws-1', path: canonicalPath, title: 'project' }, calls: [] },
      { name: 'fresh create', answers: decoy, ports: {}, outcome: { state: 'adopted', workspaceId: 'ws-1', path: canonicalPath, title: 'project' }, calls: ['workspace/create'] },
      { name: 'Host refuses the create', answers: { ...decoy, 'workspace/create': { ok: false, code: 'bridge-path-invalid' } }, ports: {}, outcome: { state: 'refused', code: 'bridge-path-invalid' }, calls: ['workspace/create'] },
    ]
    for (const scenario of scenarios) {
      const bridge = recordingBridge(scenario.answers)
      const outcome = await createWorkspaceAdoption(bridge.call, nativePorts(scenario.ports))()
      expect(outcome, scenario.name).toEqual(scenario.outcome)
      expect(bridge.calls.map((entry) => entry.endpoint), scenario.name).toEqual(scenario.calls)
    }
  })
})

describe('the adoption route and its projection', () => {
  async function post(providers: unknown, method = 'POST') {
    const response = await handleSageServiceRequest(new Request(ADOPT_PATH, { method }), {
      callerBinding: { correlation: 'c-010' },
      providers,
    } as never)
    // A transport denial carries no body on purpose; only a served answer is parsed.
    const body = response.status === 200 ? await response.json() as Record<string, unknown> : null
    return { status: response.status, body }
  }

  it('answers only POST and reports an unwired custodian instead of doing nothing', async () => {
    const providers = withProjectionReadTestAdmission(createUnavailableFirstService(null, {}))
    const wrongMethod = await post(providers, 'GET')
    expect(wrongMethod.status).toBe(405)
    expect(wrongMethod.body).toBeNull()
    const denied = await post(providers)
    expect(denied.status).toBe(200)
    expect(denied.body).toEqual({ state: 'refused', code: 'workspace-adoption-unavailable' })

    const state = await handleSageServiceRequest(new Request('dsh-app://app/.sage/state', { method: 'GET' }), {
      callerBinding: { correlation: 'c-010' },
      providers,
    } as never)
    expect((await state.json() as { workspaceAdoption: unknown }).workspaceAdoption)
      .toEqual({ state: 'refused', code: 'workspace-adoption-unavailable' })
  })

  it('projects the last attempt so the surface can show what happened', async () => {
    let outcome = { state: 'cancelled' as const }
    const providers = withProjectionReadTestAdmission(
      createUnavailableFirstService(null, { adoptWorkspace: async () => outcome }),
    )
    expect((await post(providers)).body).toEqual({ state: 'cancelled' })

    const state = await handleSageServiceRequest(new Request('dsh-app://app/.sage/state', { method: 'GET' }), {
      callerBinding: { correlation: 'c-010' },
      providers,
    } as never)
    expect((await state.json() as { workspaceAdoption: unknown }).workspaceAdoption).toEqual({ state: 'cancelled' })

    outcome = { state: 'adopted' as never }
    expect((await post(providers)).body).toEqual({ state: 'adopted' })
  })

  it('turns a throwing adopt provider into a refusal rather than an unhandled route error', async () => {
    const providers = createUnavailableFirstService(null, {
      adoptWorkspace: async () => { throw new Error('boom') },
    })
    expect((await post(providers)).body).toEqual({ state: 'refused', code: 'workspace-adoption-failed' })
  })
})

describe('a symlink flipped between the two resolutions cannot reach the data root', () => {
  const roots: string[] = []
  afterEach(() => {
    while (roots.length > 0) rmSync(roots.pop() as string, { recursive: true, force: true })
  })

  function fixture() {
    const base = mkdtempSync(join(tmpdir(), 'adopt-flip-'))
    roots.push(base)
    const root = join(base, 'sage-root')
    mkdirSync(root, { recursive: true, mode: 0o700 })
    const outside = join(base, 'outside')
    mkdirSync(outside)
    const inside = join(root, 'harness')
    mkdirSync(inside)
    const link = join(base, 'workspace-link')
    symlinkSync(outside, link)
    return { root, outside, inside, link }
  }

  function portsFor(root: string, link: string, rowPath: string): WorkspaceAdoptionPorts {
    let reads = 0
    const row = { workspaceId: 'ws-1', path: rowPath, title: 'outside', sessionCount: 0, createdAt: '2026-10-02T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z' }
    return {
      pickDirectory: async () => ({ state: 'picked', path: link }),
      realpath,
      stat,
      access: (path) => access(path, fsConstants.R_OK | fsConstants.W_OK | fsConstants.X_OK),
      readWorkspaces: async () => {
        reads += 1
        const entries = reads === 1 ? [] : [row]
        return { source: 'workspace-follow', state: 'read', reason: null, entries, order: entries.map((entry) => entry.workspaceId), archivedSessions: 0, frames: 1, unapplied: 0 }
      },
      authorize: async () => ({ state: 'allowed', binding: 'session:one|policy:one|frame:one' }),
      sageRoot: root,
    }
  }

  it('refuses when the link now points inside the data root', async () => {
    const { root, inside, link } = fixture()
    // The trial picker judges the RAW candidate and accepts it.
    expect(await decideTrialWorkspace({
      trialActive: true,
      env: { SAGE_TRIAL_WORKSPACE: link },
      sageRoot: root,
      realpath,
    })).toEqual({ state: 'accepted', path: link })

    // Flip the link between the picker's resolution and adoption's own.
    rmSync(link)
    symlinkSync(inside, link)

    const bridge = recordingBridge({
      'workspace/create': { ok: true, result: { workspace: { workspaceId: 'ws-1', path: inside, title: 'harness' } } },
    })
    const adopt = createWorkspaceAdoption(bridge.call, portsFor(root, link, inside))
    expect(await adopt()).toEqual({ state: 'refused', code: 'workspace-overlaps-sage-root' })
    // The whole point: the Host write never happens.
    expect(bridge.calls).toEqual([])
  })

  it('adopts the same flow when the link stays outside the data root (positive control)', async () => {
    const { root, outside, link } = fixture()
    const outsideReal = await realpath(outside)
    expect(await decideTrialWorkspace({
      trialActive: true,
      env: { SAGE_TRIAL_WORKSPACE: link },
      sageRoot: root,
      realpath,
    })).toEqual({ state: 'accepted', path: link })

    const bridge = recordingBridge({
      'workspace/create': { ok: true, result: { workspace: { workspaceId: 'ws-1', path: outsideReal, title: 'outside' } } },
    })
    const adopt = createWorkspaceAdoption(bridge.call, portsFor(root, link, outsideReal))
    expect(await adopt()).toEqual({ state: 'adopted', workspaceId: 'ws-1', path: outsideReal, title: 'outside' })
    expect(bridge.calls).toEqual([{ endpoint: 'workspace/create', payload: [{ path: outsideReal }] }])
  })
})

describe('WSX-06: read-only workspace/pick + single-use candidateToken commit chain', () => {
  const roots: string[] = []
  afterEach(() => {
    while (roots.length > 0) rmSync(roots.pop() as string, { recursive: true, force: true })
  })

  it('picks a directory read-only with zero Host writes and commits via single-use candidateToken', async () => {
    let clock = 1_000
    let seq = 0
    let adopted = false
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    const controller = createWorkspaceAdoptionController(bridge.call, nativePorts({
      now: () => clock,
      generateToken: () => `cand-${String(++seq)}`,
      readWorkspaces: async () => ({
        source: 'workspace-follow',
        state: 'read',
        reason: null,
        entries: adopted ? [workspaceRow] : [],
        order: adopted ? [workspaceRow.workspaceId] : [],
        archivedSessions: 0,
        frames: 1,
        unapplied: 0,
      }),
    }))

    const picked = await controller.pick()
    expect(picked).toEqual({
      state: 'picked',
      candidateToken: 'cand-1',
      suggestedTitle: 'project',
      displayPath: canonicalPath,
      alreadyAdopted: false,
    })
    expect(bridge.calls).toEqual([])

    adopted = true
    const committed = await controller.adopt({ candidateToken: 'cand-1' })
    expect(committed).toEqual({ state: 'adopted', workspaceId: 'ws-1', path: canonicalPath, title: 'project' })
    expect(await controller.adopt({ candidateToken: 'cand-1' })).toEqual({ state: 'refused', code: 'workspace-pick-expired' })
    expect(await controller.adopt({ candidateToken: 'forged-token' })).toEqual({ state: 'refused', code: 'workspace-pick-expired' })
  })

  it('surfaces alreadyAdopted metadata, enforces 5m TTL, caps 32 entries, and detects authority drift', async () => {
    let clock = 10_000
    let seq = 0
    let currentBinding = 'session:one|policy:one|frame:one'
    const existingRow = { ...workspaceRow, icon: 'star', color: 'brand', description: '德区主力仓' }
    const bridge = recordingBridge({ 'workspace/create': adoptedAnswer })
    const controller = createWorkspaceAdoptionController(bridge.call, nativePorts({
      now: () => clock,
      generateToken: () => `tok-${String(++seq)}`,
      authorize: async () => ({ state: 'allowed', binding: currentBinding }),
      readWorkspaces: async () => ({
        source: 'workspace-follow',
        state: 'read',
        reason: null,
        entries: [existingRow],
        order: [existingRow.workspaceId],
        archivedSessions: 0,
        frames: 1,
        unapplied: 0,
      }),
    }))

    const pickedExisting = await controller.pick()
    expect(pickedExisting).toEqual({
      state: 'picked',
      candidateToken: 'tok-1',
      suggestedTitle: 'project',
      displayPath: canonicalPath,
      alreadyAdopted: true,
      existingWorkspace: {
        workspaceId: 'ws-1',
        title: 'project',
        icon: 'star',
        color: 'brand',
        description: '德区主力仓',
      },
    })
    // Already-adopted commit succeeds idempotently without workspace/create bridge call.
    expect(await controller.adopt({ candidateToken: 'tok-1' })).toEqual({
      state: 'adopted',
      workspaceId: 'ws-1',
      path: canonicalPath,
      title: 'project',
    })
    expect(bridge.calls).toEqual([])

    // Expiry > 5 minutes.
    const tExpired = await controller.pick()
    expect(tExpired.state).toBe('picked')
    clock += 5 * 60 * 1000 + 1
    expect(await controller.adopt({ candidateToken: 'tok-2' })).toEqual({ state: 'refused', code: 'workspace-pick-expired' })

    // Authority drift between pick and commit.
    const tAuth = await controller.pick()
    expect(tAuth.state).toBe('picked')
    currentBinding = 'session:two|policy:one|frame:one'
    expect(await controller.adopt({ candidateToken: 'tok-3' })).toEqual({ state: 'refused', code: 'workspace-authority-stale' })

    // Cap 32 entries evicts oldest token.
    for (let i = 0; i < 33; i += 1) {
      const res = await controller.pick()
      expect(res.state).toBe('picked')
    }
    expect(await controller.adopt({ candidateToken: 'tok-4' })).toEqual({ state: 'refused', code: 'workspace-pick-expired' })
    expect((await controller.adopt({ candidateToken: 'tok-36' })).state).toBe('adopted')
  })

  it('refuses candidateToken commit if a symlink flips inside SAGE_ROOT between pick and adopt', async () => {
    const base = mkdtempSync(join(tmpdir(), 'wsx06-flip-'))
    roots.push(base)
    const root = join(base, 'sage-root')
    mkdirSync(root, { recursive: true, mode: 0o700 })
    const outside = join(base, 'outside')
    mkdirSync(outside)
    const inside = join(root, 'harness')
    mkdirSync(inside)
    const link = join(base, 'workspace-link')
    symlinkSync(outside, link)

    const outsideReal = await realpath(outside)
    const bridge = recordingBridge({
      'workspace/create': { ok: true, result: { workspace: { workspaceId: 'ws-1', path: inside, title: 'harness' } } },
    })
    const controller = createWorkspaceAdoptionController(bridge.call, {
      pickDirectory: async () => ({ state: 'picked', path: link }),
      realpath,
      stat,
      access: (p) => access(p, fsConstants.R_OK | fsConstants.W_OK | fsConstants.X_OK),
      readWorkspaces: async () => ({
        source: 'workspace-follow',
        state: 'read',
        reason: null,
        entries: [],
        order: [],
        archivedSessions: 0,
        frames: 1,
        unapplied: 0,
      }),
      authorize: async () => ({ state: 'allowed', binding: 'session:one|policy:one|frame:one' }),
      sageRoot: root,
    })

    const picked = await controller.pick()
    expect(picked.state).toBe('picked')
    expect(picked.state === 'picked' && picked.displayPath).toBe(outsideReal)

    rmSync(link)
    symlinkSync(inside, link)

    const committed = await controller.adopt({ candidateToken: picked.state === 'picked' ? picked.candidateToken : 'bad' })
    expect(committed).toEqual({ state: 'refused', code: 'workspace-overlaps-sage-root' })
    expect(bridge.calls).toEqual([])
  })

  it('wires /.sage/workspace/pick and candidateToken / legacy adopt through route-skeleton and local-system runner', async () => {
    const unwired = withProjectionReadTestAdmission(createUnavailableFirstService(null, {}))
    expect((await handleSageServiceRequest(new Request('dsh-app://app/.sage/workspace/pick', { method: 'GET' }), {
      callerBinding: { correlation: 'c-1' },
      providers: unwired,
    } as never)).status).toBe(405)
    expect((await handleSageServiceRequest(new Request('dsh-app://app/.sage/workspace/pick', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: '{}',
    }), { callerBinding: { correlation: 'c-1' }, providers: unwired } as never)).status).toBe(415)
    const badPick = await handleSageServiceRequest(new Request('dsh-app://app/.sage/workspace/pick', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"path":"/tmp/x"}',
    }), { callerBinding: { correlation: 'c-1' }, providers: unwired } as never)
    expect(badPick.status).toBe(400)

    const unwiredRes = await handleSageServiceRequest(new Request('dsh-app://app/.sage/workspace/pick', { method: 'POST' }), {
      callerBinding: { correlation: 'c-1' },
      providers: unwired,
    } as never)
    expect(await unwiredRes.json()).toMatchObject({ code: 'workspace-pick-unavailable', stage: 'local-system' })

    const pickRunner = createWorkspacePickRunner({
      callerBinding: { correlation: 'c-pick' },
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1, reason: null }),
      pickWorkspace: async () => ({
        state: 'picked',
        candidateToken: 'tok-route-1',
        suggestedTitle: 'de-shop',
        displayPath: '/work/de-shop',
        alreadyAdopted: false,
      }),
    })
    const seenRequests: unknown[] = []
    const providers = withProjectionReadTestAdmission(createUnavailableFirstService(null, {
      pickWorkspace: pickRunner,
      adoptWorkspace: async (req) => {
        seenRequests.push(req)
        return { state: 'adopted', workspaceId: 'ws-9', path: '/work/de-shop', title: 'de-shop' }
      },
    }))
    const pickedRes = await handleSageServiceRequest(new Request('dsh-app://app/.sage/workspace/pick', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }), { callerBinding: { correlation: 'c-pick' }, providers } as never)
    expect(await pickedRes.json()).toEqual({
      state: 'picked',
      candidateToken: 'tok-route-1',
      suggestedTitle: 'de-shop',
      displayPath: '/work/de-shop',
      alreadyAdopted: false,
    })

    const forgedPath = await handleSageServiceRequest(new Request(ADOPT_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"path":"/etc"}',
    }), { callerBinding: { correlation: 'c-pick' }, providers } as never)
    expect(forgedPath.status).toBe(400)

    await handleSageServiceRequest(new Request(ADOPT_PATH, { method: 'POST' }), { callerBinding: { correlation: 'c-pick' }, providers } as never)
    await handleSageServiceRequest(new Request(ADOPT_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"mode":"unassigned"}',
    }), { callerBinding: { correlation: 'c-pick' }, providers } as never)
    await handleSageServiceRequest(new Request(ADOPT_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"candidateToken":"tok-route-1"}',
    }), { callerBinding: { correlation: 'c-pick' }, providers } as never)
    expect(seenRequests).toEqual([undefined, { mode: 'unassigned' }, { candidateToken: 'tok-route-1' }])
  })

  it('supports pickDesktopWorkspace and candidateToken adoptDesktopWorkspace in the renderer client', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/.sage/workspace/pick') {
        expect(init?.body).toBe('{}')
        return Response.json({
          state: 'picked',
          candidateToken: 'tok-ui-1',
          suggestedTitle: 'uk-shop',
          displayPath: '/work/uk-shop',
          alreadyAdopted: true,
          existingWorkspace: { workspaceId: 'ws-uk', title: '英国仓' },
        })
      }
      expect(init?.body).toBe(JSON.stringify({ candidateToken: 'tok-ui-1' }))
      return Response.json({ state: 'adopted', workspaceId: 'ws-uk', path: '/work/uk-shop', title: '英国仓' })
    })
    vi.stubGlobal('fetch', fetchMock)

    expect(await pickDesktopWorkspace()).toEqual({
      state: 'picked',
      candidateToken: 'tok-ui-1',
      suggestedTitle: 'uk-shop',
      displayPath: '/work/uk-shop',
      alreadyAdopted: true,
      existingWorkspace: { workspaceId: 'ws-uk', title: '英国仓' },
    })
    expect(await adoptDesktopWorkspace({ candidateToken: 'tok-ui-1' })).toEqual({
      state: 'adopted',
      workspaceId: 'ws-uk',
      path: '/work/uk-shop',
      title: '英国仓',
    })
  })
})
