import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  ensureRuntimeCapabilitiesPatchInitialized,
  ensureRuntimeCapabilitiesPatchInitializedSync,
  readRuntimeCapabilities,
  RUNTIME_CAPABILITIES_SCHEMA,
  updateRuntimeCapabilities,
} from '../src/main/runtime/runtime-capabilities-store.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { LOCAL_PATCH_FILE, ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'
import { DATA_FILES } from '../src/persistence/data-files.js'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
  vi.restoreAllMocks()
})

function makePaths(): ReturnType<typeof resolveSagePaths> {
  const base = mkdtempSync(join(tmpdir(), 'sage-cap-backfill-'))
  tempDirs.push(base)
  const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'root') })
  ensureSageDirectoriesSync(paths)
  return paths
}

function writeCapConfig(root: string, overrides: Record<string, unknown>): void {
  const file = join(root, DATA_FILES.preferencesRuntimeCapabilities)
  mkdirSync(join(root, 'preferences'), { recursive: true })
  writeFileSync(file, JSON.stringify({
    schemaVersion: RUNTIME_CAPABILITIES_SCHEMA,
    sandboxMode: 'workspace-write',
    agentTeamEnabled: true,
    worktreeIsolationEnabled: false,
    sessionSearchEnabled: false,
    commerceOperatorsMcpEnabled: true,
    knowledgeRecallMcpEnabled: true,
    companionBrowserEnabled: false,
    mobilePairing: { enabled: false, pairingCode: null, expiresAt: null, allowLan: false },
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }, null, 2), 'utf8')
}

describe('SANBAO-05: existing-profile built-in MCP backfill', () => {
  it('adds both built-in MCP rows to an existing profile while preserving user rows and idempotency', () => {
    const paths = makePaths()
    const patchFile = join(paths.root, LOCAL_PATCH_FILE)
    const customRow = {
      insert: [{ id: 'mcp-client-custom-github', name: '@deepseek-ai/dsh-mcp-client', config: { serverName: 'github' } }],
    }
    writeCapConfig(paths.root, { companionBrowserEnabled: true })
    writeFileSync(patchFile, JSON.stringify([customRow], null, 2), 'utf8')

    expect(ensureRuntimeCapabilitiesPatchInitializedSync(paths)).toBe(true)
    const first = JSON.parse(readFileSync(patchFile, 'utf8')) as unknown[]
    const text = JSON.stringify(first)
    expect(text).toContain('mcp-client-custom-github')
    expect(text).toContain('mcp-client-sage-commerce-operators')
    expect(text).toContain('mcp-client-sage-knowledge-recall')
    expect(first).toHaveLength(3)
    // Existing user preferences are not rewritten.
    expect(readRuntimeCapabilities(paths.root).companionBrowserEnabled).toBe(true)
    expect(readRuntimeCapabilities(paths.root).updatedAt).toBe('2026-01-01T00:00:00.000Z')

    // Idempotent: a second pass adds nothing and returns false.
    expect(ensureRuntimeCapabilitiesPatchInitializedSync(paths)).toBe(false)
    expect(JSON.parse(readFileSync(patchFile, 'utf8')) as unknown[]).toHaveLength(3)
  })

  it('respects explicit enabled:false switches and never adds the disabled built-in server', () => {
    const paths = makePaths()
    const patchFile = join(paths.root, LOCAL_PATCH_FILE)
    writeCapConfig(paths.root, { commerceOperatorsMcpEnabled: false, knowledgeRecallMcpEnabled: true })
    writeFileSync(patchFile, JSON.stringify([
      { insert: [{ id: 'mcp-client-custom-github', name: '@deepseek-ai/dsh-mcp-client', config: {} }] },
    ], null, 2), 'utf8')

    expect(ensureRuntimeCapabilitiesPatchInitializedSync(paths)).toBe(true)
    const text = readFileSync(patchFile, 'utf8')
    expect(text).toContain('mcp-client-custom-github')
    expect(text).toContain('mcp-client-sage-knowledge-recall')
    expect(text).not.toContain('mcp-client-sage-commerce-operators')
  })

  it('reports explicit diagnostics for corrupt capabilities or patch files without overwriting them', () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true)

    const corruptCapPaths = makePaths()
    const capFile = join(corruptCapPaths.root, DATA_FILES.preferencesRuntimeCapabilities)
    mkdirSync(join(corruptCapPaths.root, 'preferences'), { recursive: true })
    writeFileSync(capFile, '{not-json', 'utf8')
    const corruptCapReport = ensureRuntimeCapabilitiesPatchInitialized(corruptCapPaths)
    expect(corruptCapReport).toMatchObject({ ok: false, code: 'runtime-capabilities-corrupt' })
    expect(ensureRuntimeCapabilitiesPatchInitializedSync(corruptCapPaths)).toBe(false)
    expect(existsSync(join(corruptCapPaths.root, LOCAL_PATCH_FILE))).toBe(false)
    expect(readFileSync(capFile, 'utf8')).toBe('{not-json')
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('runtime-capabilities-corrupt'))

    const corruptPatchPaths = makePaths()
    const patchFile = join(corruptPatchPaths.root, LOCAL_PATCH_FILE)
    writeFileSync(patchFile, '{"broken":', 'utf8')
    const corruptPatchReport = ensureRuntimeCapabilitiesPatchInitialized(corruptPatchPaths)
    expect(corruptPatchReport).toMatchObject({ ok: false, code: 'local-patch-unreadable' })
    expect(ensureRuntimeCapabilitiesPatchInitializedSync(corruptPatchPaths)).toBe(false)
    expect(readFileSync(patchFile, 'utf8')).toBe('{"broken":')
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('local-patch-unreadable'))
  })
})

describe('SANBAO-28: remint rollback & serialized capability updates', () => {
  it('rolls back the patch and capability file when generation remint refuses after writePatch', async () => {
    const paths = makePaths()
    const patchFile = join(paths.root, LOCAL_PATCH_FILE)
    const originalPatch = JSON.stringify([{ id: 'tool-agent-team', disabled: false }], null, 2)
    writeFileSync(patchFile, originalPatch, 'utf8')
    writeCapConfig(paths.root, { companionBrowserEnabled: false })
    const capFile = join(paths.root, DATA_FILES.preferencesRuntimeCapabilities)
    const originalCap = readFileSync(capFile, 'utf8')

    const outcome = await updateRuntimeCapabilities(
      paths,
      { companionBrowserEnabled: true, sessionSearchEnabled: true },
      async ({ writePatch }) => {
        expect(writePatch()).toBe(true)
        return { kind: 'refused', code: 'remint-commit-failed' }
      },
    )
    expect(outcome).toEqual({ ok: false, code: 'remint-commit-failed' })
    expect(readFileSync(patchFile, 'utf8')).toBe(originalPatch)
    expect(readFileSync(capFile, 'utf8')).toBe(originalCap)
    expect(readRuntimeCapabilities(paths.root).companionBrowserEnabled).toBe(false)
  })

  it('rolls back and reports an explicit error code when remint throws', async () => {
    const paths = makePaths()
    const patchFile = join(paths.root, LOCAL_PATCH_FILE)
    const outcome = await updateRuntimeCapabilities(
      paths,
      { companionBrowserEnabled: true },
      async ({ writePatch }) => {
        writePatch()
        throw new Error('remint exploded')
      },
    )
    expect(outcome).toEqual({ ok: false, code: 'remint-failed' })
    expect(existsSync(patchFile)).toBe(false)
    expect(existsSync(join(paths.root, DATA_FILES.preferencesRuntimeCapabilities))).toBe(false)
  })

  it('serializes concurrent updates so neither loses the other and remint never overlaps', async () => {
    const paths = makePaths()
    let active = 0
    let maxActive = 0
    const remint = async ({ writePatch }: { readonly patchBytes: Buffer | undefined; readonly writePatch: () => boolean }) => {
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise((resolve) => setTimeout(resolve, 15))
      const written = writePatch()
      active -= 1
      return written
        ? { kind: 'applied' as const, generation: 'gen-serial' }
        : { kind: 'refused' as const, code: 'remint-patch-write-failed' }
    }
    const [first, second] = await Promise.all([
      updateRuntimeCapabilities(paths, { sandboxMode: 'read-only' }, remint),
      updateRuntimeCapabilities(paths, { sessionSearchEnabled: true }, remint),
    ])
    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    expect(maxActive).toBe(1)
    const caps = readRuntimeCapabilities(paths.root)
    expect(caps.sandboxMode).toBe('read-only')
    expect(caps.sessionSearchEnabled).toBe(true)
    const patchText = readFileSync(join(paths.root, LOCAL_PATCH_FILE), 'utf8')
    expect(patchText).toContain('sandbox-policy')
    expect(patchText).toContain('session-query-sqlite')
  })

  it('wiring awaits the serialized update and propagates the remint error code on failure', async () => {
    const paths = makePaths()
    const patchFile = join(paths.root, LOCAL_PATCH_FILE)
    const originalPatch = JSON.stringify([{ id: 'custom-row', keep: true }], null, 2)
    writeFileSync(patchFile, originalPatch, 'utf8')

    const wiring = createKnowledgeAndCollaborationWiring(paths, {
      remintLocalPatch: async ({ writePatch }) => {
        writePatch()
        return { kind: 'refused', code: 'remint-stage-failed' }
      },
    })
    const outcome = await wiring.knowledgeWiring.knowledgeCreate({
      kind: 'runtime-capabilities-update',
      companionBrowserEnabled: true,
    })
    expect(outcome).toEqual({ state: 'unavailable', reason: 'remint-stage-failed' })
    expect(readFileSync(patchFile, 'utf8')).toBe(originalPatch)
  })

  it('wiring serializes concurrent capability updates through one mutex', async () => {
    const paths = makePaths()
    let active = 0
    let maxActive = 0
    const wiring = createKnowledgeAndCollaborationWiring(paths, {
      remintLocalPatch: async ({ writePatch }) => {
        active += 1
        maxActive = Math.max(maxActive, active)
        await new Promise((resolve) => setTimeout(resolve, 15))
        const written = writePatch()
        active -= 1
        return written
          ? { kind: 'applied' as const, generation: 'gen-wiring' }
          : { kind: 'refused' as const, code: 'remint-patch-write-failed' }
      },
    })
    const [a, b] = await Promise.all([
      wiring.knowledgeWiring.knowledgeCreate({ kind: 'runtime-capabilities-update', agentTeamEnabled: false }),
      wiring.knowledgeWiring.knowledgeCreate({ kind: 'runtime-capabilities-update', worktreeIsolationEnabled: true }),
    ])
    expect(a).toMatchObject({ state: 'saved' })
    expect(b).toMatchObject({ state: 'saved' })
    expect(maxActive).toBe(1)
    const caps = readRuntimeCapabilities(paths.root)
    expect(caps.agentTeamEnabled).toBe(false)
    expect(caps.worktreeIsolationEnabled).toBe(true)
  })
})
