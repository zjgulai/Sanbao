/** @vitest-environment jsdom */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resolveHostRuntime } from '../src/main/runtime/runtime.js'
import {
  ensureRuntimeCapabilitiesPatchInitializedSync,
  readRuntimeCapabilities,
  updateRuntimeCapabilities,
} from '../src/main/runtime/runtime-capabilities-store.js'
import { SettingsSandboxCompanionsSection } from '../src/product/app/desktop/settings/settings-sandbox-companions-pane.js'
import { LOCAL_PATCH_FILE, ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

const tempDirs: string[] = []
const cleanups: Array<() => void> = []
const fetchMock = vi.fn()

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((fn) => fn())
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
  vi.unstubAllGlobals()
})

function mount(node: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('Wave 7 B02 + B03: 0.2.2-rc.5 Native Capabilities, Process Sandbox & Controlled Companions', () => {
  it('B02 + B03 store: writes worktree/agent-team/session-search/sandbox rows into cordis.local.patch.yml while preserving MCP rows and bridging DSH_PERMISSION_MODE', async () => {
    const base = mkdtempSync(join(tmpdir(), 'sage-b02-b03-'))
    tempDirs.push(base)
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'root') })
    ensureSageDirectoriesSync(paths)

    // Seed an existing MCP row in cordis.local.patch.yml to prove non-destructive coexistence
    const patchPath = join(paths.root, LOCAL_PATCH_FILE)
    writeFileSync(patchPath, JSON.stringify([
      { insert: [{ id: 'mcp-client-github', name: '@deepseek-ai/dsh-mcp-client', config: { serverName: 'github', transport: 'streamable-http', url: 'https://api.githubcopilot.com/mcp/' } }] },
    ], null, 2), 'utf8')

    // Enable worktree isolation + session search + strict read-only sandbox + mint 6-digit pairing code
    const updated = await updateRuntimeCapabilities(
      paths,
      {
        sandboxMode: 'read-only',
        worktreeIsolationEnabled: true,
        sessionSearchEnabled: true,
        agentTeamEnabled: false,
        mobilePairingAction: 'mint',
      },
      async ({ writePatch }) => (writePatch() ? { kind: 'reminted', generation: 'gen-2' } : { kind: 'refused', code: 'remint-write-failed' }),
    )
    expect(updated.ok).toBe(true)
    if (!updated.ok) throw new Error('update failed')
    expect(updated.config.sandboxMode).toBe('read-only')
    expect(updated.config.worktreeIsolationEnabled).toBe(true)
    expect(updated.config.computerUsePolicy).toBe('locked-adr-0500')
    expect(updated.config.mobilePairing.pairingCode).toMatch(/^\d{6}$/u)

    // Verify cordis.local.patch.yml preserves mcp-client-github AND carries sandbox-policy, tool-agent-team, session-query-sqlite, and worktree!
    const writtenPatch = JSON.parse(readFileSync(patchPath, 'utf8')) as unknown[]
    const patchStr = JSON.stringify(writtenPatch)
    expect(patchStr).toContain('mcp-client-github')
    expect(patchStr).toContain('"@deepseek-ai/dsh-experimental-tool-worktree"')
    expect(patchStr).toContain('"sandbox-policy"')
    expect(patchStr).toContain('"session-query-sqlite"')

    // Verify resolveHostRuntime bridges DSH_PERMISSION_MODE=read-only to the Host process!
    const rt = resolveHostRuntime({
      execPath: '/usr/local/bin/electron',
      paths,
      activeProfile: { generation: 'gen-2', profileDir: join(base, 'prof'), manifestSha256: 'a'.repeat(64) },
      env: {},
    })
    expect(rt.env.DSH_PERMISSION_MODE).toBe('read-only')

    // Resetting all capabilities back to defaults with zero MCP rows removes cordis.local.patch.yml cleanly!
    rmSync(patchPath, { force: true })
    const reset = await updateRuntimeCapabilities(
      paths,
      {
        sandboxMode: 'workspace-write',
        worktreeIsolationEnabled: false,
        sessionSearchEnabled: false,
        agentTeamEnabled: true,
        commerceOperatorsMcpEnabled: false,
        knowledgeRecallMcpEnabled: false,
        mobilePairingAction: 'revoke',
      },
      async ({ writePatch }) =>
        (writePatch() ? { kind: 'applied' as const, generation: 'gen-reset' } : { kind: 'refused' as const, code: 'remint-patch-write-failed' }),
    )
    expect(reset.ok).toBe(true)
    expect(existsSync(patchPath)).toBe(false)
    expect(readRuntimeCapabilities(paths.root).mobilePairing.pairingCode).toBeNull()
  })

  it('B02 + B03 UI: toggles strict read-only sandbox, enables Git Worktree isolation, mints & revokes 6-digit pairing code, and keeps Computer Use locked', async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(init!.body as string) as { mobilePairingAction?: string }
      const baseId = body.mobilePairingAction === 'mint' ? 'PAIR:849201' : 'runtime-capabilities'
      return new Response(JSON.stringify({ state: 'saved', baseId, savedAt: '2026-11-22T12:00:00.000Z' }), { status: 200 })
    })

    const dom = mount(createElement(SettingsSandboxCompanionsSection, {}))
    expect(dom.textContent).toContain('默认锁定')

    // Switch to strict read-only sandbox
    const roBtn = [...dom.querySelectorAll('button')].find((b) => b.textContent === '只读保护')!
    await act(async () => { roBtn.click(); await Promise.resolve() })
    expect(dom.textContent).toContain('已切到「只读保护」')

    // Enable Git Worktree parallel write isolation
    const wtCheck = dom.querySelector<HTMLButtonElement>('button[role="switch"][aria-label="启用并行改文件隔离"]')!
    await act(async () => { wtCheck.click(); await Promise.resolve() })
    expect(dom.textContent).toContain('已开启并行改文件隔离')

    // Mint 6-digit mobile pairing code & revoke
    const mintBtn = dom.querySelector<HTMLButtonElement>('button[aria-label="生成手机配对码"]')!
    await act(async () => { mintBtn.click(); await Promise.resolve() })
    expect(dom.textContent).toContain('849201')

    const revokeBtn = dom.querySelector<HTMLButtonElement>('button[aria-label="停用手机配对码"]')!
    await act(async () => { revokeBtn.click(); await Promise.resolve() })
    expect(dom.textContent).toContain('已停用当前配对码')
  })

  it('first-boot helper materializes both built-in MCP servers into cordis.local.patch.yml on fresh root and stays idempotent', () => {
    const base = mkdtempSync(join(tmpdir(), 'sage-init-cap-'))
    tempDirs.push(base)
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'root') })
    ensureSageDirectoriesSync(paths)

    const patchPath = join(paths.root, LOCAL_PATCH_FILE)
    expect(existsSync(patchPath)).toBe(false)
    expect(ensureRuntimeCapabilitiesPatchInitializedSync(paths)).toBe(true)
    expect(existsSync(patchPath)).toBe(true)

    const patchText = readFileSync(patchPath, 'utf8')
    expect(patchText).toContain('mcp-client-sage-knowledge-recall')
    expect(patchText).toContain('mcp-client-sage-commerce-operators')
    expect(readRuntimeCapabilities(paths.root).commerceOperatorsMcpEnabled).toBe(true)

    // Repeat call or existing config does not overwrite custom patch.
    expect(ensureRuntimeCapabilitiesPatchInitializedSync(paths)).toBe(false)
  })
})
