/** T12 wave (2026-10-24): `POST /.sage/knowledge/bases` — the local knowledge-base create.
 *
 * This spec drives the REAL runner through the REAL route so the discipline is proven at both
 * ends: a compliant caller with a ready frame writes through the store, and every refusal
 * (missing caller, contaminated frame, unreadable index, malformed body) leaves the index
 * untouched under its own named code.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { useCleanupStack } from './support/test-cleanup.js'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { readExtensionsUserLayer } from '../src/main/extensions/extensions.js'
import { createKnowledgeBase, knowledgeBasesIndexPath, readKnowledgeBases, readKnowledgeEntries } from '../src/main/knowledge/knowledge-store.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { canonicalProtectedRoots } from '../src/main/source/source-admission.js'
import { pickImportSource } from '../src/main/source/source-pick.js'

const caller = { correlation: 'knowledge:one' } as const

const cleanups = useCleanupStack()

async function freshRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sage-knowledge-route-'))
  cleanups.push(() => rm(root, { recursive: true, force: true }))
  return root
}

function assemble(root: string, frame: { ready: boolean, contaminated: boolean, generation: number } = {
  ready: true, contaminated: false, generation: 7,
}): ReturnType<typeof createUnavailableFirstService> {
  return createSageAppServiceProviders({
    viewState: { status: 'ready', message: 'private-runtime-message', retryable: false },
    vault: {
      status: () => 'signed-out',
      snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
      identitySession: () => null,
      signOut: () => undefined,
    } as never,
    adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
    callerBinding: caller,
    framePolicySnapshot: () => frame as never,
    knowledgeCreate: request => createKnowledgeBase(root, request),
  })
}

function call(
  providers: ReturnType<typeof createUnavailableFirstService>,
  body: unknown,
  callerBinding: typeof caller | null = caller,
) {
  return handleSageServiceRequest(
    new Request('dsh-app://app/.sage/knowledge/bases', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { callerBinding, providers },
  )
}

describe('POST /.sage/knowledge/bases — transport and admission discipline', () => {
  it('rejects methods outside POST', async () => {
    const response = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/knowledge/bases', { method: 'GET' }),
      { callerBinding: caller, providers: assemble(await freshRoot()) },
    )
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toContain('POST')
  })

  it('rejects a non-JSON content type', async () => {
    const response = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/knowledge/bases', {
        method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x',
      }),
      { callerBinding: caller, providers: assemble(await freshRoot()) },
    )
    expect(response.status).toBe(415)
  })

  it('answers its own named denial while the provider is absent', async () => {
    const response = await call(createUnavailableFirstService(null), { name: '库', scope: 'user', workspaceRefs: [] })
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const body = await response.json() as Record<string, unknown>
    expect(Object.keys(body).sort()).toEqual(['code', 'correlation', 'retryable', 'stage'])
    expect(body).toMatchObject({ code: 'knowledge-store-unavailable', stage: 'local-system', retryable: true })
  })

  it('denies an unverified caller before the store is touched', async () => {
    const root = await freshRoot()
    const response = await call(assemble(root), { name: '不该写入', scope: 'user', workspaceRefs: [] }, null)
    expect(response.status).toBe(403)
    // The store must be untouched: a caller refusal is not a write that failed later.
    expect(readKnowledgeBases(root)).toEqual({ state: 'read', bases: [] })
  })

  it('denies a contaminated frame before the store is touched', async () => {
    const root = await freshRoot()
    const response = await call(
      assemble(root, { ready: true, contaminated: true, generation: 7 }),
      { name: '不该写入', scope: 'user', workspaceRefs: [] },
    )
    const body = await response.json() as Record<string, unknown>
    expect(body).toMatchObject({ code: 'knowledge-store-unavailable', stage: 'local-system' })
    expect(readKnowledgeBases(root)).toEqual({ state: 'read', bases: [] })
  })
})

describe('POST /.sage/knowledge/bases — the closed body parser', () => {
  const cases: Array<[string, unknown]> = [
    ['an extra key', { name: '库', scope: 'user', workspaceRefs: [], baseId: 'kb-mine' }],
    ['a missing key', { name: '库', scope: 'user' }],
    ['an empty name', { name: '   ', scope: 'user', workspaceRefs: [] }],
    ['a name over 50', { name: 'a'.repeat(51), scope: 'user', workspaceRefs: [] }],
    ['an unknown scope', { name: '库', scope: 'global', workspaceRefs: [] }],
    ['a user-scope base naming a workspace', { name: '库', scope: 'user', workspaceRefs: ['w1'] }],
    ['a workspace-scope base naming none', { name: '库', scope: 'workspace', workspaceRefs: [] }],
    ['a duplicated workspace ref', { name: '库', scope: 'workspace', workspaceRefs: ['w1', 'w1'] }],
    ['a non-string ref', { name: '库', scope: 'workspace', workspaceRefs: [3] }],
    ['a non-object body', ['库']],
  ]
  for (const [label, body] of cases) {
    it(`answers invalid-knowledge-write for ${label} and writes nothing`, async () => {
      const root = await freshRoot()
      const response = await call(assemble(root), body)
      expect(response.status).toBe(400)
      const parsed = await response.json() as Record<string, unknown>
      expect(parsed).toMatchObject({ code: 'invalid-knowledge-write', stage: 'intent', retryable: false })
      expect(readKnowledgeBases(root)).toEqual({ state: 'read', bases: [] })
    })
  }

  it('answers invalid-knowledge-write for unparseable JSON', async () => {
    const root = await freshRoot()
    const response = await call(assemble(root), '{"name":')
    expect(response.status).toBe(400)
    expect(readKnowledgeBases(root)).toEqual({ state: 'read', bases: [] })
  })
})

describe('POST /.sage/knowledge/bases — the committed write and its refusal', () => {
  it('writes one base and the next read returns it', async () => {
    const root = await freshRoot()
    const response = await call(assemble(root), { name: '工程手册', scope: 'workspace', workspaceRefs: ['w1'] })
    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(Object.keys(body).sort()).toEqual(['baseId', 'savedAt', 'state'])
    expect(body.state).toBe('saved')
    expect(String(body.baseId)).toMatch(/^kb-[0-9a-f-]{36}$/u)
    const read = readKnowledgeBases(root)
    if (read.state !== 'read') throw new Error('unreachable')
    expect(read.bases).toHaveLength(1)
    expect(read.bases[0]).toMatchObject({ name: '工程手册', scope: 'workspace', workspaceRefs: ['w1'], documentCount: 0 })
  })

  it('refuses over an unreadable index and leaves its bytes exactly as they were (negative control)', async () => {
    const root = await freshRoot()
    const created = createKnowledgeBase(root, { name: '先有的', scope: 'user', workspaceRefs: [] })
    expect(created.state).toBe('saved')
    const file = knowledgeBasesIndexPath(root)
    const corrupt = '{"schemaVersion":"sage.knowledge.bases.v1","entries":[{"baseId":'
    await writeFile(file, corrupt)
    const response = await call(assemble(root), { name: '不该覆盖', scope: 'user', workspaceRefs: [] })
    const body = await response.json() as Record<string, unknown>
    expect(body).toMatchObject({ code: 'knowledge-store-unavailable', stage: 'local-system' })
    // A read-modify-write that treated an unreadable index as empty would have replaced the file.
    expect(await readFile(file, 'utf8')).toBe(corrupt)
  })

  it('preserves 200-char body with colons verbatim on note-append, reads back mcp:github on install-extension without fake baseId, and returns unavailable for non-existent base (B2-9 / B2-10)', async () => {
    const root = await freshRoot()
    const paths = { root, extensionsDir: join(root, 'extensions') } as never
    const wiring = createKnowledgeAndCollaborationWiring(paths)
    const providers = createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'ok', retryable: false },
      vault: {
        status: () => 'signed-out',
        snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
        identitySession: () => null,
        signOut: () => undefined,
      } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: caller,
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 7 }) as never,
      knowledgeCreate: wiring.knowledgeWiring.knowledgeCreate,
    })

    // 1. Create base
    const createRes = await call(providers, { kind: 'base-create', name: '合规库', scope: 'user', workspaceRefs: [] })
    const createdBody = await createRes.json() as { baseId: string; state: string }
    expect(createdBody.state).toBe('saved')

    // 2. Append 200+ char note containing colons
    const longBody = '跨境电商核价与合规红线：1:2:3 ' + 'A'.repeat(200)
    const noteRes = await call(providers, {
      kind: 'note-append',
      baseId: createdBody.baseId,
      title: 'FDA:合规卡',
      content: longBody,
    })
    const noteJson = await noteRes.json() as Record<string, unknown>
    expect(noteJson.state).toBe('saved')
    const entries = readKnowledgeEntries(root, createdBody.baseId)
    expect(entries).toHaveLength(1)
    expect(entries?.[0]?.title).toBe('FDA:合规卡')
    expect(entries?.[0]?.content).toBe(longBody)

    // 3. Non-existent base returns knowledge-store-unavailable
    const missingRes = await call(providers, {
      kind: 'note-append',
      baseId: 'kb-00000000-0000-0000-0000-000000000000',
      title: '卡',
      content: '内容',
    })
    expect(await missingRes.json()).toMatchObject({ code: 'knowledge-store-unavailable' })

    // 4. install-extension with colon in id (mcp:github) persists intact and does NOT forge a kb-<uuid>
    const extRes = await call(providers, {
      kind: 'install-extension',
      category: 'connectors',
      id: 'mcp:github',
      displayName: 'GitHub:MCP',
      version: '1.2.0',
    })
    const extJson = await extRes.json() as Record<string, unknown>
    expect(extJson.state).toBe('saved')
    expect(extJson.baseId).toBe('ext-declaration')
    expect(String(extJson.baseId)).not.toMatch(/^kb-/u)
    const layer = readExtensionsUserLayer(paths)
    expect(layer.entries.connectors).toMatchObject({
      state: 'read',
      items: [{ id: 'mcp:github', displayName: 'GitHub:MCP', version: '1.2.0' }],
    })
  })

  it('W9-B-2: skills files payload passes the grammar; non-skills categories and unsafe shapes are refused at parse', async () => {
    const providers = assemble(await freshRoot())
    const skillFile = { path: 'SKILL.md', content: '---\nname: deep-research\n---\n' }

    // skills + files parses and reaches the write port (raw store answers store-unavailable here).
    const accepted = await call(providers, {
      kind: 'install-extension', category: 'skills', id: 'deep-research',
      displayName: '深入研究', version: '1.0.0', files: [skillFile],
    })
    expect(accepted.status).toBe(200)
    expect(await accepted.json()).toMatchObject({ code: 'knowledge-store-unavailable' })

    // files on a non-skills category is a grammar violation, not a store refusal.
    for (const category of ['connectors', 'agents', 'plugins'] as const) {
      const refused = await call(providers, {
        kind: 'install-extension', category, id: 'x', displayName: 'X', files: [skillFile],
      })
      expect(refused.status).toBe(400)
      expect(await refused.json()).toMatchObject({ code: 'invalid-knowledge-write' })
    }

    // Path escape, empty content, and oversized file count are all grammar violations.
    const badPayloads: unknown[] = [
      [{ path: '../evil.md', content: 'x' }],
      [{ path: 'SKILL.md', content: '' }],
      Array.from({ length: 33 }, (_, i) => ({ path: `f${String(i)}.md`, content: 'x' })),
      [{ path: 'SKILL.md', content: 'x', extra: 1 }],
    ]
    for (const files of badPayloads) {
      const refused = await call(providers, {
        kind: 'install-extension', category: 'skills', id: 'deep-research',
        displayName: '深入研究', files,
      })
      expect(refused.status).toBe(400)
      expect(await refused.json()).toMatchObject({ code: 'invalid-knowledge-write' })
    }
  })
})

describe('document import through the route (A06)', () => {
  it('chunks a picked file into entries, and rejects bodies that do not match the shape', async () => {
    const root = await freshRoot()
    const providers = assemble(root)
    const created = await call(providers, { kind: 'base-create', name: '运营手册', scope: 'user', workspaceRefs: [] })
    const createdBody = await created.json() as { state: string, baseId: string }
    expect(createdBody.state).toBe('saved')

    const text = Array.from({ length: 5 }, (_, i) => `第 ${String(i + 1)} 节：${'跨境退货说明'.repeat(40)}`).join('\n\n')
    // BR-65: the wire requires the main-issued token; this route spec drives the raw
    // store port, so any well-formed nonce parses — token verification is proven in
    // skill-install.spec.ts and source-token-store.spec.ts against the real wiring.
    const imported = await call(providers, { kind: 'document-import', baseId: createdBody.baseId, fileName: '退货.md', text, sourceToken: 'route-probe' })
    const importedBody = await imported.json() as { state: string, baseId: string }
    expect(importedBody.state).toBe('saved')
    expect(importedBody.baseId).toBe(createdBody.baseId)

    const entries = readKnowledgeEntries(root, createdBody.baseId) ?? []
    expect(entries.length).toBeGreaterThan(1)
    expect(entries.every((entry) => entry.title.startsWith('退货.md · '))).toBe(true)

    // Exactly the declared members; an unknown key, an empty file name and empty text all refuse.
    expect((await call(providers, { kind: 'document-import', baseId: createdBody.baseId, fileName: 'x.md', text: '正文', sourceToken: 'route-probe', extra: 1 })).status).toBe(400)
    expect((await call(providers, { kind: 'document-import', baseId: createdBody.baseId, fileName: '  ', text: '正文', sourceToken: 'route-probe' })).status).toBe(400)
    expect((await call(providers, { kind: 'document-import', baseId: createdBody.baseId, fileName: 'x.md', text: '   ', sourceToken: 'route-probe' })).status).toBe(400)
    expect((await call(providers, { kind: 'document-import', baseId: '../etc', fileName: 'x.md', text: '正文', sourceToken: 'route-probe' })).status).toBe(400)
    // BR-65: a byte-only import (no token) is a grammar violation, not a store refusal.
    expect((await call(providers, { kind: 'document-import', baseId: createdBody.baseId, fileName: 'x.md', text: '正文' })).status).toBe(400)
  })
})

describe('runtime-capabilities-update receipt honesty (CDP walkthrough finding)', () => {
  it('commits the patch AND reports saved — the write must not be reported unavailable after it lands', async () => {
    const root = await freshRoot()
    const paths = { root, extensionsDir: join(root, 'extensions') } as never
    const wiring = createKnowledgeAndCollaborationWiring(paths, {
      remintLocalPatch: async ({ writePatch }) => (writePatch()
        ? { kind: 'applied' as const, generation: 'gen-route-test' }
        : { kind: 'refused' as const, code: 'remint-patch-write-failed' }),
    })
    const providers = createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'ok', retryable: false },
      vault: {
        status: () => 'signed-out',
        snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
        identitySession: () => null,
        signOut: () => undefined,
      } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: caller,
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 7 }) as never,
      knowledgeCreate: wiring.knowledgeWiring.knowledgeCreate,
    })

    const res = await call(providers, { kind: 'runtime-capabilities-update', companionBrowserEnabled: true })
    const body = await res.json() as Record<string, unknown>
    expect(body.state).toBe('saved')
    expect(body.baseId).toBe('runtime-capabilities')

    const caps = JSON.parse(await readFile(join(root, 'preferences', 'runtime-capabilities.json'), 'utf8')) as Record<string, unknown>
    expect(caps.companionBrowserEnabled).toBe(true)
  })
})

describe('document-import source admission through the real wiring (BR-65)', () => {
  async function wiringProviders(root: string) {
    const paths = { root, extensionsDir: join(root, 'extensions') } as never
    const wiring = createKnowledgeAndCollaborationWiring(paths)
    return createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'ok', retryable: false },
      vault: {
        status: () => 'signed-out',
        snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
        identitySession: () => null,
        signOut: () => undefined,
      } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: caller,
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 7 }) as never,
      knowledgeCreate: wiring.knowledgeWiring.knowledgeCreate,
    })
  }

  it('main re-reads the picked file — admitted bytes win over the renderer echo', async () => {
    const root = await freshRoot()
    const providers = await wiringProviders(root)
    const created = await call(providers, { kind: 'base-create', name: '导入库', scope: 'user', workspaceRefs: [] })
    const createdBody = await created.json() as { state: string, baseId: string }
    expect(createdBody.state).toBe('saved')

    const sourceDir = await mkdtemp(join(tmpdir(), 'sage-doc-src-'))
    cleanups.push(() => rm(sourceDir, { recursive: true, force: true }))
    const sourceFile = join(sourceDir, 'real.md')
    writeFileSync(sourceFile, 'MAIN-READ-CONTENT\n')
    const pick = pickImportSource(canonicalProtectedRoots(root), sourceFile)
    if (pick.state !== 'picked') throw new Error(`pick refused: ${pick.state === 'refused' ? pick.code : 'cancelled'}`)

    const imported = await call(providers, {
      kind: 'document-import', baseId: createdBody.baseId,
      fileName: pick.fileName, text: 'RENDERER-ECHO-SHOULD-NOT-WIN', sourceToken: pick.token,
    })
    const body = await imported.json() as Record<string, unknown>
    expect(body.state).toBe('saved')
    const entries = readKnowledgeEntries(root, createdBody.baseId) ?? []
    expect(entries.length).toBeGreaterThan(0)
    expect(entries.some((entry) => entry.content.includes('MAIN-READ-CONTENT'))).toBe(true)
    expect(entries.some((entry) => entry.content.includes('RENDERER-ECHO-SHOULD-NOT-WIN'))).toBe(false)
  })

  it('refuses a forged token under source-token-unknown and writes nothing', async () => {
    const root = await freshRoot()
    const providers = await wiringProviders(root)
    const created = await call(providers, { kind: 'base-create', name: '导入库', scope: 'user', workspaceRefs: [] })
    const createdBody = await created.json() as { state: string, baseId: string }
    const before = readKnowledgeEntries(root, createdBody.baseId) ?? []

    const imported = await call(providers, {
      kind: 'document-import', baseId: createdBody.baseId,
      fileName: 'x.md', text: '正文', sourceToken: 'forged-nonce',
    })
    const body = await imported.json() as Record<string, unknown>
    expect(body).toMatchObject({ state: 'rejected', code: 'source-token-unknown' })
    expect(readKnowledgeEntries(root, createdBody.baseId) ?? []).toEqual(before)
  })

  it('refuses drift — a file mutated after the pick answers source-drifted', async () => {
    const root = await freshRoot()
    const providers = await wiringProviders(root)
    const created = await call(providers, { kind: 'base-create', name: '导入库', scope: 'user', workspaceRefs: [] })
    const createdBody = await created.json() as { state: string, baseId: string }

    const sourceDir = await mkdtemp(join(tmpdir(), 'sage-doc-src-'))
    cleanups.push(() => rm(sourceDir, { recursive: true, force: true }))
    const sourceFile = join(sourceDir, 'drift.md')
    writeFileSync(sourceFile, 'before\n')
    const pick = pickImportSource(canonicalProtectedRoots(root), sourceFile)
    if (pick.state !== 'picked') throw new Error('pick refused')
    writeFileSync(sourceFile, 'after-tamper\n')

    const imported = await call(providers, {
      kind: 'document-import', baseId: createdBody.baseId,
      fileName: pick.fileName, text: pick.text, sourceToken: pick.token,
    })
    expect(await imported.json()).toMatchObject({ state: 'rejected', code: 'source-drifted' })
    expect(readKnowledgeEntries(root, createdBody.baseId) ?? []).toEqual([])
  })
})
