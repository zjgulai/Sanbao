import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

import { describe, expect, it, vi } from 'vitest'

import {
  HostRequestDecoder,
  encodeRequestStart,
  isHostCommand,
} from '../src/protocol.js'
import { BRIDGE_ENDPOINTS, resolveBridgeCall, resolveBridgeStreamCall } from '../src/host/bridge-endpoints.js'
import { createAttachmentUploads } from '../src/host/attachment-uploads.js'
import { USER_QUESTIONS_RELAY_SERVICE } from '../src/host/user-questions-relay.js'
import { APPROVAL_RELAY_SERVICE } from '../src/host/approval-relay.js'

// 端点语义的纯函数面。主进程生命周期夹具（FakeChild / createHost / startReady）留在
// host-readonly-bridge.spec.ts：那 5 个用例测的是「Host 没起来时拒绝」，与端点白名单无关。
describe('host-side read-only bridge', () => {
  it('runs only allowlisted endpoints and never reads a secret value back', async () => {
    // The mounted settings controller is expected to hand over a redacted view: names and states only.
    const describe = vi.fn(async () => ({
      namespaces: [{ ns: 'credentials', items: [{ name: 'apiKeyEnv', state: 'configured' }] }],
    }))
    const ctx = { get: vi.fn(() => ({ describe })) }
    // The whole surface, kinds included: adding an endpoint (or changing a kind) is a deliberate
    // edit here, never something that rides along with an unrelated change.
    expect(Object.entries(BRIDGE_ENDPOINTS)).toEqual([
      ['modelConfig/save', 'write'],
      ['modelConfig/remove', 'write'],
      ['modelConfig/test', 'write'],
      ['modelConfig/catalog', 'read'],
      ['modelConfig/default', 'write'],
      ['modelConfig/providers', 'read'],
      ['modelConfig/models', 'read'],
      ['modelConfig/provider-models', 'write'],
      ['credentials/describe', 'read'],
      ['credentials/set', 'write'],
      ['credentials/unset', 'write'],
      ['credentials/hydrate', 'write'],
      ['credentials/setSealed', 'write'],
      ['credentials/unsetSealed', 'write'],
      ['credentials/resolve', 'read'],
      ['settings/describe', 'read'],
      ['directory/pick', 'interactive'],
      ['workspace/create', 'write'],
      ['workspace/rename', 'write'],
      ['workspace/delete', 'write'],
      ['workspace/insert-before', 'write'],
      ['workspace/follow', 'stream'],
      ['workspaceFiles/list', 'read'],
      ['workspaceFiles/stat', 'read'],
      ['workspaceFiles/read', 'read'],
      ['workspaceFiles/readBytes', 'read'],
      ['workspaceFiles/readAll', 'read'],
      ['workspaceFiles/changes', 'stream'],
      ['officeToPdf/render', 'read'],
      ['session/create', 'write'],
      ['session/select-model', 'write'],
      ['session/prompt', 'write'],
      ['session/page', 'read'],
      ['session/projections', 'read'],
      // C14 (ADR-0546 B3): the session-title rename (metadata write; the base's own
      // durable session/title event is the single title fact).
      ['session/rename', 'write'],
      ['session/durable-end', 'read'],
      ['session/durable-command', 'read'],
      ['session/follow', 'stream'],
      ['session/cancel', 'write'],
      ['session/queue-remove', 'write'],
      ['session/queue-edit', 'write'],
      ['session/control', 'stream'],
      ['session/search', 'read'],
      ['session/fork', 'write'],
      ['session/questions', 'read'],
      ['session/answer', 'write'],
      ['session/plan-mode', 'read'],
      ['session/plan-mode-switch', 'write'],
      ['commands/catalog', 'read'],
      ['commands/execute', 'write'],
      ['goals/get', 'read'],
      ['session/approvals', 'read'],
      ['session/approve', 'write'],
      ['session/approval-withdraw', 'write'],
      ['session/terminals', 'read'],
      ['session/terminal-read', 'read'],
      ['session/jobs', 'read'],
      ['session/job-output', 'read'],
      ['schedule/catalog', 'read'],
      ['schedule/history', 'read'],
      ['schedule/create', 'write'],
      ['schedule/delete', 'write'],
      ['mcp/tools', 'read'],
      ['mcp/probe', 'read'],
      ['mcp/smoke-check', 'read'],
      ['tools/catalog', 'read'],
      ['extensions/plugin-inventory', 'read'],
      ['skills/snapshot', 'read'],
      ['attachment/upload-begin', 'write'],
      ['attachment/upload-chunk', 'write'],
      ['attachment/upload-commit', 'write'],
      ['attachment/upload-abort', 'write'],
    ])

    const outcome = await resolveBridgeCall(ctx, 'settings/describe')
    expect(outcome).toEqual({
      ok: true,
      result: { namespaces: [{ ns: 'credentials', items: [{ name: 'apiKeyEnv', state: 'configured' }] }] },
    })
    expect(JSON.stringify(outcome)).not.toMatch(/\bsk-[A-Za-z0-9]/u)
    expect(ctx.get).toHaveBeenCalledWith('settingsController')
    expect(describe).toHaveBeenCalledTimes(1)
  })

  it('refuses a non-allowlisted endpoint without touching any provider', async () => {
    const ctx = { get: vi.fn() }
    await expect(resolveBridgeCall(ctx, 'credentials/no-such-endpoint')).resolves.toMatchObject({
      ok: false,
      code: 'bridge-endpoint-unsupported',
    })
    expect(ctx.get).not.toHaveBeenCalled()
  })

  it('A11: lists every model-visible tool with its parameter names, not only the mcp__ rows', async () => {
    const schemas = vi.fn(() => [
      { name: 'mcp__files__read', description: 'Read a file', parameters: { type: 'object', properties: { path: {} }, required: ['path'] } },
      { name: 'bash', description: 'Run a shell command', parameters: { type: 'object', properties: { command: {}, timeoutMs: {} }, required: ['command'] } },
    ])
    const ctx = { get: vi.fn((name: string) => (name === 'tools' ? { schemas } : undefined)) }
    const outcome = await resolveBridgeCall(ctx, 'tools/catalog', [{}])
    expect(outcome).toEqual({
      ok: true,
      result: {
        scope: 'global',
        tools: [
          { name: 'bash', description: 'Run a shell command', parameterNames: ['command', 'timeoutMs'], requiredParameters: ['command'] },
          { name: 'mcp__files__read', description: 'Read a file', parameterNames: ['path'], requiredParameters: ['path'] },
        ],
      },
    })
    expect(ctx.get).toHaveBeenCalledWith('tools')
    expect(schemas).toHaveBeenCalledTimes(1)
  })

  it('A11: tools/catalog fails closed on a bad payload, an absent registry, or a throwing one', async () => {
    await expect(resolveBridgeCall({ get: vi.fn() }, 'tools/catalog', [{ include: 'all' }])).resolves.toEqual({
      ok: false,
      code: 'bridge-payload-invalid',
    })
    await expect(resolveBridgeCall({ get: vi.fn(() => undefined) }, 'tools/catalog', [{}])).resolves.toEqual({
      ok: false,
      code: 'bridge-provider-unavailable',
    })
    const throwing = { get: vi.fn(() => ({ schemas: () => { throw new Error('registry down') } })) }
    await expect(resolveBridgeCall(throwing, 'tools/catalog', [{}])).resolves.toEqual({
      ok: false,
      code: 'bridge-provider-failed',
    })
    const malformed = { get: vi.fn(() => ({ schemas: () => [{ name: '' }] })) }
    await expect(resolveBridgeCall(malformed, 'tools/catalog', [{}])).resolves.toEqual({
      ok: false,
      code: 'bridge-tools-unreadable',
    })
  })

  it('ADR-0334: describes an allowlisted credential without ever carrying its value', async () => {
    const describe = vi.fn(async () => ({ configured: true, source: 'file', writable: true }))
    const ctx = { get: vi.fn((name: string) => (name === 'credentials' ? { describe, set: vi.fn() } : undefined)) }
    const outcome = await resolveBridgeCall(ctx, 'credentials/describe', [{ name: 'DEEPSEEK_API_KEY' }])
    expect(outcome).toEqual({ ok: true, result: { configured: true, source: 'file', writable: true } })
    expect(ctx.get).toHaveBeenCalledWith('credentials')
    expect(describe).toHaveBeenCalledTimes(1)
  })

  it('ADR-0340: reads the live model catalog through the session controller, unwrapped', async () => {
    const catalog = { default: { provider: 'deepseek-official', model: 'deepseek-flash' }, groups: [{ id: 'g', name: 'G', models: [], kind: 'group' }], failures: [] }
    const controller = { modelCatalog: vi.fn(async () => catalog) }
    const ctx = { get: (name: string) => (name === 'sessionController' ? controller : undefined) }
    await expect(resolveBridgeCall(ctx, 'modelConfig/catalog')).resolves.toEqual({ ok: true, result: catalog })
    await expect(resolveBridgeCall({ get: () => undefined }, 'modelConfig/catalog')).resolves.toEqual({ ok: false, code: 'bridge-provider-unavailable' })
    await expect(resolveBridgeCall({ get: () => ({ modelCatalog: async () => { throw new Error('down') } }) }, 'modelConfig/catalog'))
      .resolves.toEqual({ ok: false, code: 'bridge-model-catalog-failed' })
  })

  it('ADR-0340: set-default validates the selection against the LIVE catalog before saveSelection', async () => {
    const catalog = {
      default: { provider: 'deepseek-official', model: 'deepseek-flash' },
      groups: [{ id: 'custom-a', name: 'Custom A', models: [{ id: 'm1', reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }] }],
      failures: [],
    }
    const saved: unknown[] = []
    const selection = { provider: 'custom-a', model: 'm1' }
    const ctx = {
      get: (name: string) => name === 'sessionController'
        ? { modelCatalog: async () => catalog }
        : name === 'agentDefaultModel'
          ? { saveSelection: async (next: unknown) => { saved.push(next) }, currentSelection: () => next0 }
          : undefined,
    }
    const next0 = { provider: 'custom-a', model: 'm1' }
    await expect(resolveBridgeCall(ctx, 'modelConfig/default', [{ provider: 'custom-a', model: 'm1' }]))
      .resolves.toEqual({ ok: true, result: { saved: true, current: { provider: 'custom-a', model: 'm1' } } })
    expect(saved).toEqual([{ provider: 'custom-a', model: 'm1' }])
    // Unknown provider / model / effort are named refusals — the write never happens.
    for (const [body, code] of [
      [{ provider: 'nope', model: 'm1' }, 'bridge-model-selection-unknown'],
      [{ provider: 'custom-a', model: 'nope' }, 'bridge-model-selection-unknown'],
      [{ provider: 'custom-a', model: 'm1', reasoningEffort: 'max' }, 'bridge-model-effort-unknown'],
    ] as const) {
      await expect(resolveBridgeCall(ctx, 'modelConfig/default', [body])).resolves.toEqual({ ok: false, code })
    }
    expect(saved).toHaveLength(1)
    // The config-editor's home-patch override refusal keeps its identity.
    const overridden = {
      get: (name: string) => name === 'sessionController' ? { modelCatalog: async () => catalog }
        : { saveSelection: async () => { throw new Error('Configuration for "agent-default-model" is overridden by a home patch or command-line overlay') } },
    }
    await expect(resolveBridgeCall(overridden, 'modelConfig/default', [{ provider: 'custom-a', model: 'm1' }]))
      .resolves.toEqual({ ok: false, code: 'bridge-model-default-overridden' })
  })

  it('ADR-0339: saves a route as one path-addressed set into the llm-pi-ai user layer', async () => {
    const calls: Array<{ readonly ns: string, readonly ops: unknown, readonly revision: unknown }> = []
    const controller = {
      describe: () => ({ writable: true, hasDocument: true, namespaces: [] }),
      mutate: async (ns: string, ops: unknown, revision: unknown) => { calls.push({ ns, ops, revision }) },
    }
    const ctx = { get: (name: string) => (name === 'settingsController' ? controller : undefined) }
    const profile = { api: 'openai-completions', baseURL: 'https://api.deepseek.com/v1', apiKeyEnv: 'DEEPSEEK_V1_API_KEY', models: [{ id: 'deepseek-chat' }] }
    await expect(resolveBridgeCall(ctx, 'modelConfig/save', [{ route: 'deepseek-openai', profile, expectedRevision: 7 }]))
      .resolves.toEqual({ ok: true, result: { saved: true, route: 'deepseek-openai' } })
    expect(calls).toEqual([{ ns: 'llm-pi-ai', ops: [{ op: 'set', path: ['providers', 'deepseek-openai'], value: profile }], revision: 7 }])
  })

  it('ADR-0339: the save grammar refuses unknown members, bad protocols, credentialed URLs and cap-breakers', async () => {
    const controller = { describe: () => ({ namespaces: [] }), mutate: async () => undefined }
    const ctx = { get: (name: string) => (name === 'settingsController' ? controller : undefined) }
    const good = { api: 'openai-completions', baseURL: 'https://api.example.com/v1', models: [{ id: 'm' }] }
    const cases: readonly [string, unknown][] = [
      ['route', 'BadRoute'],
      ['profile', { ...good, headers: { authorization: 'x' } }],
      ['profile', { ...good, api: 'custom-protocol' }],
      ['profile', { ...good, baseURL: 'https://user:pass@api.example.com/v1' }],
      ['profile', { ...good, baseURL: 'https://api.example.com/v1?key=1' }],
      ['profile', { ...good, models: [] }],
      ['profile', { ...good, models: [{ id: 'm', name: 'x' }] }],
    ]
    for (const [field, value] of cases) {
      const body = field === 'route' ? { route: value, profile: good } : { route: 'ok-route', profile: value }
      await expect(resolveBridgeCall(ctx, 'modelConfig/save', [body])).resolves.toMatchObject({ ok: false })
    }
  })

  it('ADR-0339: removes a route with the only removal path — a path-addressed unset', async () => {
    const calls: unknown[] = []
    const controller = {
      describe: () => ({ namespaces: [] }),
      mutate: async (_ns: string, ops: unknown) => { calls.push(ops) },
    }
    const ctx = { get: (name: string) => (name === 'settingsController' ? controller : undefined) }
    await expect(resolveBridgeCall(ctx, 'modelConfig/remove', [{ route: 'gone-route' }]))
      .resolves.toEqual({ ok: true, result: { saved: true, route: 'gone-route' } })
    expect(calls).toEqual([[{ op: 'unset', path: ['providers', 'gone-route'] }]])
  })

  it('ADR-0343: a key-only catalog profile saves only for a catalog-shipped provider', async () => {
    const calls: unknown[] = []
    const controller = {
      describe: () => ({ namespaces: [] }),
      mutate: async (_ns: string, ops: unknown) => { calls.push(ops) },
    }
    const directory = [
      { provider: 'deepseek', displayName: 'deepseek', declared: false },
      { provider: 'custom-x', displayName: 'custom-x', declared: true },
    ]
    const ctx = { get: (name: string) => (name === 'settingsController' ? controller : name === 'llm' ? { listConfigurableProviders: () => directory } : undefined) }
    await expect(resolveBridgeCall(ctx, 'modelConfig/save', [{ route: 'deepseek', profile: { apiKeyEnv: 'DEEPSEEK_API_KEY' } }]))
      .resolves.toEqual({ ok: true, result: { saved: true, route: 'deepseek' } })
    expect(calls).toEqual([[{ op: 'set', path: ['providers', 'deepseek'], value: { apiKeyEnv: 'DEEPSEEK_API_KEY' } }]])
    // Unknown names and hand-declared routes are refused: the key-only shape is only complete
    // for a provider the catalog ships.
    await expect(resolveBridgeCall(ctx, 'modelConfig/save', [{ route: 'not-in-catalog', profile: { apiKeyEnv: 'NOPE_API_KEY' } }]))
      .resolves.toEqual({ ok: false, code: 'bridge-model-catalog-unknown' })
    await expect(resolveBridgeCall(ctx, 'modelConfig/save', [{ route: 'custom-x', profile: { apiKeyEnv: 'CUSTOM_X_API_KEY' } }]))
      .resolves.toEqual({ ok: false, code: 'bridge-model-catalog-unknown' })
    // An empty key-only profile is refused by the grammar; a full declaration still saves for
    // any route name (the catalog buys completeness, it is not a gate on custom endpoints).
    await expect(resolveBridgeCall(ctx, 'modelConfig/save', [{ route: 'deepseek', profile: {} }]))
      .resolves.toEqual({ ok: false, code: 'bridge-model-profile-invalid' })
    await expect(resolveBridgeCall(ctx, 'modelConfig/save', [{ route: 'not-in-catalog', profile: { api: 'openai-completions', baseURL: 'https://api.example.com/v1', models: [{ id: 'm' }] } }]))
      .resolves.toMatchObject({ ok: true })
    // Without the directory seam the key-only shape is refused, not guessed.
    const noLlm = { get: (name: string) => (name === 'settingsController' ? controller : undefined) }
    await expect(resolveBridgeCall(noLlm, 'modelConfig/save', [{ route: 'deepseek', profile: { apiKeyEnv: 'DEEPSEEK_API_KEY' } }]))
      .resolves.toEqual({ ok: false, code: 'bridge-provider-unavailable' })
  })

  it('ADR-0343: the test verdict for a key-only catalog route is builtin — models read, no probe', async () => {
    const controller = {
      describe: () => ({
        namespaces: [{ ns: 'llm-pi-ai', revision: 3, value: { providers: { deepseek: { apiKeyEnv: 'DEEPSEEK_API_KEY' } } } }],
      }),
      mutate: async () => undefined,
    }
    let probed = 0
    const llm = {
      listModels: async (provider: string) => {
        expect(provider).toBe('deepseek')
        return [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }, { id: 42 }]
      },
      discoverModels: async () => { probed += 1; return [] },
    }
    const ctx = { get: (name: string) => (name === 'settingsController' ? controller : name === 'llm' ? llm : name === 'credentials' ? { describe: async () => ({ configured: true }) } : undefined) }
    await expect(resolveBridgeCall(ctx, 'modelConfig/test', [{ route: 'deepseek' }])).resolves
      .toEqual({ ok: true, result: { state: 'builtin', modelIds: ['deepseek-chat', 'deepseek-reasoner'], revision: 3, credentialConfigured: true } })
    // The probe seam is never touched: a catalog answer must not read as a connectivity pass.
    expect(probed).toBe(0)
    const failing = { ...llm, listModels: async () => { throw new Error('no adapter') } }
    const failingCtx = { get: (name: string) => (name === 'settingsController' ? controller : name === 'llm' ? failing : undefined) }
    await expect(resolveBridgeCall(failingCtx, 'modelConfig/test', [{ route: 'deepseek' }]))
      .resolves.toEqual({ ok: false, code: 'bridge-model-route-unknown' })
  })

  it('ADR-0343: the provider directory maps the live configurable-provider read, dropping junk', async () => {
    const directory = [
      { provider: 'deepseek', displayName: 'deepseek', declared: false, settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'deepseek'] },
      { provider: 'zai', displayName: 'Z.ai', declared: false, error: 'catalog entry unreadable' },
      { provider: 'custom-x', displayName: 'custom-x', declared: true },
      { provider: 'Bad-Name', declared: false },
      42,
    ]
    const ctx = { get: (name: string) => (name === 'llm' ? { listConfigurableProviders: () => directory, listModels: async () => [] } : undefined) }
    await expect(resolveBridgeCall(ctx, 'modelConfig/providers', [])).resolves.toEqual({
      ok: true,
      result: {
        providers: [
          { provider: 'deepseek', displayName: 'deepseek', declared: false },
          { provider: 'zai', displayName: 'Z.ai', declared: false, error: 'catalog entry unreadable' },
          { provider: 'custom-x', displayName: 'custom-x', declared: true },
        ],
      },
    })
    await expect(resolveBridgeCall({ get: () => undefined }, 'modelConfig/providers', []))
      .resolves.toEqual({ ok: false, code: 'bridge-provider-unavailable' })
  })

  it('ADR-0344: the provider models override rebuilds full entries from resolved metadata', async () => {
    const calls: Array<{ readonly ns: string, readonly ops: unknown }> = []
    const controller = {
      describe: () => ({ namespaces: [] }),
      mutate: async (ns: string, ops: unknown) => { calls.push({ ns, ops }) },
    }
    const directory = [{ provider: 'deepseek-official', displayName: 'DeepSeek', declared: true, settingsNs: 'llm-deepseek', settingsPath: [] }]
    const infos: Record<string, unknown> = {
      'deepseek-flash': {
        provider: 'deepseek-official', id: 'deepseek-flash', name: 'DeepSeek-V41-Flash',
        context: { contextWindow: 262144 }, inputModalities: ['text', 'image'], toolUpdate: 'addition-only',
      },
      'deepseek-v4-pro': { provider: 'deepseek-official', id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro', context: { contextWindow: 262144 } },
    }
    const llm = {
      listConfigurableProviders: () => directory,
      listModels: async () => [{ id: 'deepseek-flash' }, { id: 'deepseek-v4-pro' }],
      resolveModelInfo: async (_provider: string, model: string) => infos[model],
    }
    const ctx = { get: (name: string) => (name === 'settingsController' ? controller : name === 'llm' ? llm : undefined) }
    await expect(resolveBridgeCall(ctx, 'modelConfig/provider-models', [{ provider: 'deepseek-official', modelIds: ['deepseek-flash', 'deepseek-v4-pro'] }]))
      .resolves.toEqual({ ok: true, result: { saved: true, provider: 'deepseek-official', modelIds: ['deepseek-flash', 'deepseek-v4-pro'] } })
    // The namespace and path come from the DIRECTORY entry — never a constant.
    expect(calls).toEqual([{
      ns: 'llm-deepseek',
      ops: [{ op: 'set', path: ['models'], value: [
        { id: 'deepseek-flash', name: 'DeepSeek-V41-Flash', contextWindow: 262144, inputModalities: ['text', 'image'], toolUpdate: 'addition-only' },
        { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro', contextWindow: 262144 },
      ] }],
    }])
    // Unknown ids, unknown providers, missing context and empty lists are each refused by name.
    await expect(resolveBridgeCall(ctx, 'modelConfig/provider-models', [{ provider: 'deepseek-official', modelIds: ['nope'] }]))
      .resolves.toEqual({ ok: false, code: 'bridge-model-entry-unresolved' })
    await expect(resolveBridgeCall(ctx, 'modelConfig/provider-models', [{ provider: 'ghost', modelIds: ['deepseek-flash'] }]))
      .resolves.toEqual({ ok: false, code: 'bridge-model-provider-unknown' })
    await expect(resolveBridgeCall(ctx, 'modelConfig/provider-models', [{ provider: 'deepseek-official', modelIds: [] }]))
      .resolves.toEqual({ ok: false, code: 'bridge-model-provider-request-invalid' })
    const noContext = { ...llm, resolveModelInfo: async () => ({ name: 'X', id: 'deepseek-flash' }) }
    const ctx2 = { get: (name: string) => (name === 'settingsController' ? controller : name === 'llm' ? noContext : undefined) }
    await expect(resolveBridgeCall(ctx2, 'modelConfig/provider-models', [{ provider: 'deepseek-official', modelIds: ['deepseek-flash'] }]))
      .resolves.toEqual({ ok: false, code: 'bridge-model-entry-unresolved' })
  })

  it('ADR-0343: the models read serves one registered route\'s current models', async () => {
    const llm = { listModels: async () => [{ id: 'm1' }, { id: 9 }, { id: 'm2' }] }
    const ctx = { get: (name: string) => (name === 'llm' ? llm : undefined) }
    await expect(resolveBridgeCall(ctx, 'modelConfig/models', [{ route: 'r-one' }]))
      .resolves.toEqual({ ok: true, result: { modelIds: ['m1', 'm2'] } })
    const failing = { listModels: async () => { throw new Error('no adapter') } }
    await expect(resolveBridgeCall({ get: () => failing }, 'modelConfig/models', [{ route: 'r-one' }]))
      .resolves.toEqual({ ok: false, code: 'bridge-model-route-unknown' })
    await expect(resolveBridgeCall({ get: () => undefined }, 'modelConfig/models', [{ route: 'r-one' }]))
      .resolves.toEqual({ ok: false, code: 'bridge-provider-unavailable' })
  })

  it('ADR-0339: tests only the SAVED route — endpoint facts come from settings, never the caller', async () => {
    const seen: unknown[] = []
    const controller = {
      describe: () => ({
        writable: true,
        hasDocument: true,
        namespaces: [{ ns: 'llm-pi-ai', value: { providers: { 'my-route': { api: 'openai-completions', baseURL: 'https://api.deepseek.com/v1' } } } }],
      }),
      mutate: async () => undefined,
    }
    const llm = { discoverModels: async (_ns: string, request: unknown) => { seen.push(request); return [{ id: 'a' }, { id: 'b' }, { id: 42 }] } }
    const ctx = { get: (name: string) => (name === 'settingsController' ? controller : name === 'llm' ? llm : undefined) }
    const outcome = await resolveBridgeCall(ctx, 'modelConfig/test', [{ route: 'my-route' }])
    expect(outcome).toMatchObject({ ok: true, result: { state: 'ok', modelIds: ['a', 'b'], host: 'api.deepseek.com' } })
    expect(seen).toEqual([{ provider: 'my-route', baseURL: 'https://api.deepseek.com/v1', api: 'openai-completions' }])
    await expect(resolveBridgeCall(ctx, 'modelConfig/test', [{ route: 'unknown-route' }]))
      .resolves.toEqual({ ok: false, code: 'bridge-model-route-unknown' })
  })

  it('ADR-0339: the test names its failure causes — missing credential, timeout/unknown, unsupported', async () => {
    const controller = {
      describe: () => ({
        namespaces: [{ ns: 'llm-pi-ai', value: { providers: { r: { api: 'anthropic-messages', baseURL: 'https://api.example.com' } } } }],
      }),
      mutate: async () => undefined,
    }
    const make = (discover: () => Promise<never>) => ({
      get: (name: string) => (name === 'settingsController' ? controller : name === 'llm' ? { discoverModels: discover } : undefined),
    })
    // The verdict rides an ok:true answer with its state + binding facts (revision, credential
    // presence); only operational errors (unknown route, provider absent) stay ok:false.
    await expect(resolveBridgeCall(make(async () => { throw { code: 'MISSING_CREDENTIAL' } }), 'modelConfig/test', [{ route: 'r' }]))
      .resolves.toMatchObject({ ok: true, result: { state: 'credential-missing', credentialConfigured: false } })
    await expect(resolveBridgeCall(make(async () => { throw Object.assign(new Error('aborted'), { name: 'TimeoutError' }) }), 'modelConfig/test', [{ route: 'r' }]))
      .resolves.toMatchObject({ ok: true, result: { state: 'unknown' } })
    await expect(resolveBridgeCall(make(async () => { throw { code: 'DISCOVERY_UNSUPPORTED' } }), 'modelConfig/test', [{ route: 'r' }]))
      .resolves.toMatchObject({ ok: true, result: { state: 'unsupported' } })
    await expect(resolveBridgeCall(make(async () => { throw new Error('boom') }), 'modelConfig/test', [{ route: 'r' }]))
      .resolves.toMatchObject({ ok: true, result: { state: 'failed' } })
  })

  it('ADR-0339: addressable credential names extend to refs the saved routes declare', async () => {
    const controller = {
      describe: () => ({
        namespaces: [{ ns: 'llm-pi-ai', value: { providers: { r: { api: 'openai-completions', baseURL: 'https://api.example.com/v1', apiKeyEnv: 'MY_GATEWAY_API_KEY' } } } }],
      }),
      mutate: async () => undefined,
    }
    const set = vi.fn(async () => undefined)
    const describe = vi.fn(async () => ({ configured: true, source: 'file', writable: true }))
    const ctx = {
      get: (name: string) => (name === 'settingsController' ? controller : name === 'credentials' ? { describe, set } : undefined),
    }
    // Declared by a saved route → addressable.
    await expect(resolveBridgeCall(ctx, 'credentials/describe', [{ name: 'MY_GATEWAY_API_KEY' }]))
      .resolves.toMatchObject({ ok: true, result: { configured: true } })
    await expect(resolveBridgeCall(ctx, 'credentials/set', [{ name: 'MY_GATEWAY_API_KEY', value: 'sk-declared-route-key-123456' }]))
      .resolves.toEqual({ ok: true, result: { saved: true } })
    // Still refused: undeclared names and the fixed list keep their meaning.
    await expect(resolveBridgeCall(ctx, 'credentials/describe', [{ name: 'UNDECLARED_API_KEY' }]))
      .resolves.toEqual({ ok: false, code: 'bridge-credential-name-refused' })
    await expect(resolveBridgeCall(ctx, 'credentials/describe', [{ name: 'DEEPSEEK_API_KEY' }]))
      .resolves.toMatchObject({ ok: true })
  })

  it('ADR-0334: the provider methods are invoked with their receiver — a class-like store keeps its this', async () => {
    // Regression (live-run): the first cut extracted `describe`/`set` into locals and called
    // them unbound; credentials-local dies on `this.inherited` and every describe answered
    // bridge-provider-failed. A stateless stub can never catch that — this one uses `this`.
    const provider = {
      hits: 0,
      async describe() { this.hits += 1; return { configured: false, writable: true, hits: this.hits } },
      async set() { this.hits += 1 },
    }
    const ctx = { get: vi.fn((name: string) => (name === 'credentials' ? provider : undefined)) }
    await expect(resolveBridgeCall(ctx, 'credentials/describe', [{ name: 'DEEPSEEK_API_KEY' }]))
      .resolves.toEqual({ ok: true, result: { configured: false, writable: true, hits: 1 } })
    await expect(resolveBridgeCall(ctx, 'credentials/set', [{ name: 'DEEPSEEK_API_KEY', value: 'sk-receiver-bound-1234' }]))
      .resolves.toEqual({ ok: true, result: { saved: true } })
    // describe + the set-path's readonly guard describe + the write itself
    expect(provider.hits).toBe(3)
  })

  it('ADR-0334: refuses a non-allowlisted credential name before touching the provider', async () => {
    const ctx = { get: vi.fn() }
    for (const name of ['ANTHROPIC_API_KEY', 'HOME', 'deepseek_api_key', '']) {
      await expect(resolveBridgeCall(ctx, 'credentials/describe', [{ name }])).resolves.toMatchObject({
        ok: false,
        code: 'bridge-credential-name-refused',
      })
    }
    await expect(resolveBridgeCall(ctx, 'credentials/describe', [])).resolves.toMatchObject({
      ok: false,
      code: 'bridge-credential-name-refused',
    })
    // ADR-0339: the name check may consult settingsController for declared refs, but the
    // credentials provider itself is never touched for a refused name.
    for (const call of ctx.get.mock.calls) expect(call[0]).not.toBe('credentials')
  })

  it('ADR-0334: writes the value once through the seam — the outcome never echoes it', async () => {
    const set = vi.fn(async () => undefined)
    const describe = vi.fn(async () => ({ configured: false, writable: true }))
    const ctx = { get: vi.fn((name: string) => (name === 'credentials' ? { describe, set } : undefined)) }
    const secret = 'sk-credential-batch-0123456789'
    const outcome = await resolveBridgeCall(ctx, 'credentials/set', [{ name: 'DEEPSEEK_API_KEY', value: secret }])
    expect(outcome).toEqual({ ok: true, result: { saved: true } })
    expect(set).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(outcome)).not.toContain(secret)
  })

  it('ADR-0334: the value grammar is enforced before the seam — malformed values never reach it', async () => {
    const set = vi.fn(async () => undefined)
    const describe = vi.fn(async () => ({ configured: false, writable: true }))
    const ctx = { get: vi.fn((name: string) => (name === 'credentials' ? { describe, set } : undefined)) }
    for (const value of ['short', ` ${'x'.repeat(10)}`, `${'x'.repeat(10)} `, `has\u0000control`, 'y'.repeat(513)]) {
      await expect(resolveBridgeCall(ctx, 'credentials/set', [{ name: 'DEEPSEEK_API_KEY', value }])).resolves.toMatchObject({
        ok: false,
        code: 'bridge-credential-value-refused',
      })
    }
    expect(set).not.toHaveBeenCalled()
  })

  it('ADR-0334: an environment-sourced (read-only) credential refuses the write by name instead of faking a save', async () => {
    const set = vi.fn(async () => undefined)
    const describe = vi.fn(async () => ({ configured: true, source: 'env', writable: false }))
    const ctx = { get: vi.fn((name: string) => (name === 'credentials' ? { describe, set } : undefined)) }
    await expect(resolveBridgeCall(ctx, 'credentials/set', [{ name: 'DEEPSEEK_API_KEY', value: 'sk-readonly-source-1234' }])).resolves.toMatchObject({
      ok: false,
      code: 'bridge-credential-readonly-source',
    })
    expect(set).not.toHaveBeenCalled()
  })

  it('A1 (018 close-out): unset removes only writable credentials and keeps the source guard', async () => {
    const unset = vi.fn(async () => undefined)
    const describe = vi.fn(async () => ({ configured: true, source: 'file', writable: true }))
    const ctx = { get: (name: string) => (name === 'credentials' ? { describe, set: vi.fn(), unset } : undefined) }
    await expect(resolveBridgeCall(ctx, 'credentials/unset', [{ name: 'DEEPSEEK_API_KEY' }]))
      .resolves.toEqual({ ok: true, result: { removed: true } })
    expect(unset).toHaveBeenCalledTimes(1)
    const readonlyCtx = {
      get: () => ({ describe: async () => ({ configured: true, source: 'env', writable: false }), set: vi.fn(), unset: vi.fn(async () => undefined) }),
    }
    await expect(resolveBridgeCall(readonlyCtx, 'credentials/unset', [{ name: 'DEEPSEEK_API_KEY' }]))
      .resolves.toEqual({ ok: false, code: 'bridge-credential-readonly-source' })
    await expect(resolveBridgeCall({ get: () => undefined }, 'credentials/unset', [{ name: 'DEEPSEEK_API_KEY' }]))
      .resolves.toMatchObject({ ok: false, code: 'bridge-provider-unavailable' })
  })

  it('ADR-0334: a missing credential provider is named, and extra members are refused not ignored', async () => {
    await expect(resolveBridgeCall({ get: () => undefined }, 'credentials/describe', [{ name: 'DEEPSEEK_API_KEY' }]))
      .resolves.toMatchObject({ ok: false, code: 'bridge-provider-unavailable' })
    const ctx = { get: vi.fn() }
    await expect(resolveBridgeCall(ctx, 'credentials/set', [{ name: 'DEEPSEEK_API_KEY', value: 'sk-extra-key-123456', extra: 1 }]))
      .resolves.toMatchObject({ ok: false, code: 'bridge-credential-name-refused' })
    for (const call of ctx.get.mock.calls) expect(call[0]).not.toBe('credentials')
  })

  it('declares every handled endpoint in the allowlist (008 regression: a handler whose name never entered the map is dead at runtime)', () => {
    // The allowlist gate runs before any handler, so a handler branch missing from the map can
    // never execute — the 008 queue-edit endpoint lived exactly there while every fake-bridge
    // test stayed green. This guard reads the source the way the runtime reads the map.
    const source = readFileSync(new URL('../src/host/bridge-endpoints.ts', import.meta.url), 'utf8')
    const handled = [...source.matchAll(/endpoint === '([^']+)'/gu)].map((match) => match[1]!)
    expect(handled.length).toBeGreaterThan(20)
    for (const endpoint of handled) {
      expect(Object.hasOwn(BRIDGE_ENDPOINTS, endpoint), `${endpoint} has a handler but no allowlist entry`).toBe(true)
    }
  })

  it('reads the mounted skills catalog through the base registry — bounded, and honest about completeness', async () => {
    const snapshot = vi.fn(async () => ({
      skills: [
        { name: 'alpha', description: 'd', source: 'user', provider: 'fs', invocation: { modelInvocable: true, userInvocable: true } },
        { name: 42 },
        { name: 'beta', invocation: { modelInvocable: true, userInvocable: false } },
      ],
      complete: false,
    }))
    const ctx = { get: vi.fn((name: string) => (name === 'skills' ? { snapshot } : undefined)) }
    await expect(resolveBridgeCall(ctx, 'skills/snapshot')).resolves.toEqual({
      ok: true,
      result: {
        skills: [
          { name: 'alpha', description: 'd', source: 'user', provider: 'fs', modelInvocable: true, userInvocable: true },
          { name: 'beta', description: null, source: null, provider: null, modelInvocable: true, userInvocable: false },
        ],
        complete: false,
      },
    })
    await expect(resolveBridgeCall({ get: () => undefined }, 'skills/snapshot')).resolves.toMatchObject({ code: 'bridge-provider-unavailable' })
    await expect(resolveBridgeCall(ctx, 'skills/snapshot', [{}])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
  })

  it('reads pending clarifications from the relay and answers through it', async () => {
    const list = vi.fn((sessionId: string) => ({ pending: [{ requestId: 'q-1', sessionId, questions: [], raisedAt: 't' }] }))
    const answer = vi.fn(() => ({ ok: true as const }))
    // The provider name is bound to the relay module's constant: a literal drifting from it fails here.
    const ctx = { get: vi.fn((name: string) => (name === USER_QUESTIONS_RELAY_SERVICE ? { list, answer } : undefined)) }

    await expect(resolveBridgeCall(ctx, 'session/questions', [{ sessionId: 's-1' }]))
      .resolves.toEqual({ ok: true, result: { pending: [{ requestId: 'q-1', sessionId: 's-1', questions: [], raisedAt: 't' }] } })
    expect(list).toHaveBeenCalledWith('s-1')

    await expect(resolveBridgeCall(ctx, 'session/answer', [{ requestId: 'q-1', answers: [{ id: 'a', selected: ['保持当前范围'] }] }]))
      .resolves.toEqual({ ok: true, result: { accepted: true } })
    expect(answer).toHaveBeenCalledWith('q-1', [{ id: 'a', selected: ['保持当前范围'] }])

    // The relay's own refusal code crosses unchanged — not-found is the honest "no longer waiting".
    answer.mockReturnValueOnce({ ok: false, code: 'question-not-found' })
    await expect(resolveBridgeCall(ctx, 'session/answer', [{ requestId: 'q-1', answers: [] }]))
      .resolves.toEqual({ ok: false, code: 'question-not-found' })

    // Payload discipline and relay availability keep the same one-hop refusals as every endpoint.
    await expect(resolveBridgeCall(ctx, 'session/questions', [{ sessionId: 's-1', extra: 1 }])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall(ctx, 'session/questions', [])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall(ctx, 'session/answer', [{ requestId: 'q-1' }])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall(ctx, 'session/answer', [{ requestId: 'q-1', answers: 'yes' }])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall({ get: () => undefined }, 'session/questions', [{ sessionId: 's-1' }]))
      .resolves.toMatchObject({ code: 'question-relay-unavailable' })
    await expect(resolveBridgeCall({ get: () => undefined }, 'session/answer', [{ requestId: 'q-1', answers: [] }]))
      .resolves.toMatchObject({ code: 'question-relay-unavailable' })
  })

  it('reads the plan-mode projection for the live agent and carries the base\'s own switch outcome', async () => {
    const agent = { id: 's-1', session: { append: vi.fn() } }
    const get = vi.fn(() => ({ active: true }))
    const set = vi.fn(() => 'queued')
    const agents = { get: vi.fn((sessionId: string) => (sessionId === 's-1' ? agent : undefined)) }
    const ctx = {
      get: vi.fn((name: string) => (name === 'planMode' ? { get, set } : name === 'agents' ? agents : undefined)),
    }

    await expect(resolveBridgeCall(ctx, 'session/plan-mode', [{ sessionId: 's-1' }]))
      .resolves.toEqual({ ok: true, result: { active: true, pending: false } })
    expect(agents.get).toHaveBeenCalledWith('s-1')
    expect(get).toHaveBeenCalledWith(agent)

    // `pending` rides only while a selection awaits the next accepted pre-step; normalize it.
    get.mockReturnValueOnce({ active: false, pending: true })
    await expect(resolveBridgeCall(ctx, 'session/plan-mode', [{ sessionId: 's-1' }]))
      .resolves.toEqual({ ok: true, result: { active: false, pending: true } })

    await expect(resolveBridgeCall(ctx, 'session/plan-mode-switch', [{ sessionId: 's-1', active: true }]))
      .resolves.toEqual({ ok: true, result: { outcome: 'queued' } })
    expect(set).toHaveBeenCalledWith(agent, true)

    // Every declared outcome crosses verbatim — the receipt is the base's, not a reinterpretation.
    for (const outcome of ['committed', 'queued', 'cancelled', 'noop'] as const) {
      set.mockReturnValueOnce(outcome)
      await expect(resolveBridgeCall(ctx, 'session/plan-mode-switch', [{ sessionId: 's-1', active: false }]))
        .resolves.toEqual({ ok: true, result: { outcome } })
    }

    // Named refusals: no live agent is never a manufactured "inactive"; unreadable shapes never guess.
    await expect(resolveBridgeCall(ctx, 'session/plan-mode', [{ sessionId: 's-unknown' }]))
      .resolves.toMatchObject({ code: 'bridge-session-not-live' })
    await expect(resolveBridgeCall(ctx, 'session/plan-mode-switch', [{ sessionId: 's-unknown', active: true }]))
      .resolves.toMatchObject({ code: 'bridge-session-not-live' })
    get.mockReturnValueOnce({ active: 'yes' })
    await expect(resolveBridgeCall(ctx, 'session/plan-mode', [{ sessionId: 's-1' }]))
      .resolves.toMatchObject({ code: 'bridge-plan-mode-unreadable' })
    set.mockReturnValueOnce('applied')
    await expect(resolveBridgeCall(ctx, 'session/plan-mode-switch', [{ sessionId: 's-1', active: true }]))
      .resolves.toMatchObject({ code: 'bridge-plan-mode-unreadable' })

    // Payload discipline and provider availability keep the one-hop refusals of every endpoint.
    await expect(resolveBridgeCall({ get: () => undefined }, 'session/plan-mode', [{ sessionId: 's-1' }]))
      .resolves.toMatchObject({ code: 'bridge-provider-unavailable' })
    await expect(resolveBridgeCall({ get: (name: string) => (name === 'planMode' ? { get, set } : undefined) }, 'session/plan-mode', [{ sessionId: 's-1' }]))
      .resolves.toMatchObject({ code: 'bridge-provider-unavailable' })
    await expect(resolveBridgeCall(ctx, 'session/plan-mode', [{ sessionId: 's-1', extra: 1 }]))
      .resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall(ctx, 'session/plan-mode-switch', [{ sessionId: 's-1', active: 'on' }]))
      .resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall(ctx, 'session/plan-mode-switch', [{ sessionId: 's-1' }]))
      .resolves.toMatchObject({ code: 'bridge-payload-invalid' })
  })

  it('reads and decides approval waits through the relay — the decision word is the caller\'s, the vocabulary is the relay\'s', async () => {
    const list = vi.fn((sessionId: string) => ({ pending: [{ requestId: 'appr-1', sessionId, toolName: 'mcp__shell__run', callId: null, reason: null, withdrawable: true, raisedAt: 't' }] }))
    const answer = vi.fn((_requestId: string, _outcome: unknown) => ({ ok: true as const }))
    const withdraw = vi.fn(() => ({ ok: true as const }))
    // The provider name is bound to the relay module's constant: a literal drifting from it fails here.
    const ctx = { get: vi.fn((name: string) => (name === APPROVAL_RELAY_SERVICE ? { list, answer, withdraw } : undefined)) }

    await expect(resolveBridgeCall(ctx, 'session/approvals', [{ sessionId: 's-1' }]))
      .resolves.toEqual({ ok: true, result: { pending: [{ requestId: 'appr-1', sessionId: 's-1', toolName: 'mcp__shell__run', callId: null, reason: null, withdrawable: true, raisedAt: 't' }] } })
    expect(list).toHaveBeenCalledWith('s-1')

    await expect(resolveBridgeCall(ctx, 'session/approve', [{ requestId: 'appr-1', outcome: 'allowed-once' }]))
      .resolves.toEqual({ ok: true, result: { accepted: true } })
    expect(answer).toHaveBeenCalledWith('appr-1', 'allowed-once')

    // The relay's own refusal codes cross unchanged — invalid outcome and not-found stay visible.
    answer.mockReturnValueOnce({ ok: false, code: 'approval-outcome-invalid' })
    await expect(resolveBridgeCall(ctx, 'session/approve', [{ requestId: 'appr-1', outcome: 'approved' }]))
      .resolves.toEqual({ ok: false, code: 'approval-outcome-invalid' })
    await expect(resolveBridgeCall(ctx, 'session/approval-withdraw', [{ requestId: 'appr-1' }]))
      .resolves.toEqual({ ok: true, result: { withdrawn: true } })
    expect(withdraw).toHaveBeenCalledWith('appr-1')
    withdraw.mockReturnValueOnce({ ok: false, code: 'approval-not-found' })
    await expect(resolveBridgeCall(ctx, 'session/approval-withdraw', [{ requestId: 'gone' }]))
      .resolves.toEqual({ ok: false, code: 'approval-not-found' })

    // Payload discipline and relay availability keep the same one-hop refusals as every endpoint.
    await expect(resolveBridgeCall(ctx, 'session/approvals', [{ sessionId: 's-1', extra: 1 }])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall(ctx, 'session/approve', [{ requestId: 'appr-1' }])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall(ctx, 'session/approval-withdraw', [{ requestId: 'appr-1', outcome: 'allowed-once' }])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall({ get: () => undefined }, 'session/approvals', [{ sessionId: 's-1' }])).resolves.toMatchObject({ code: 'approval-relay-unavailable' })
    await expect(resolveBridgeCall({ get: () => undefined }, 'session/approve', [{ requestId: 'appr-1', outcome: 'rejected' }])).resolves.toMatchObject({ code: 'approval-relay-unavailable' })
    await expect(resolveBridgeCall({ get: () => undefined }, 'session/approval-withdraw', [{ requestId: 'appr-1' }])).resolves.toMatchObject({ code: 'approval-relay-unavailable' })
  })

  it('lists owner-scoped terminals (no pid) and pages bounded scrollback through the registry', async () => {
    const agent = { id: 's-1' }
    const list = vi.fn(() => [
      { sessionId: 't-1', name: '构建', type: 'bash', pid: 4242, status: { kind: 'running' } },
      { sessionId: 't-2', type: 'bash', status: { kind: 'exited', exitCode: 1, signal: null } },
    ])
    const read = vi.fn(() => ({ text: 'x'.repeat(70_000), totalLines: 9, lineBegin: 0, lineEnd: 9, truncated: true }))
    const agents = { get: vi.fn((sessionId: string) => (sessionId === 's-1' ? agent : undefined)) }
    const ctx = { get: vi.fn((name: string) => (name === 'terminals' ? { list, read } : name === 'agents' ? agents : undefined)) }

    const listed = await resolveBridgeCall(ctx, 'session/terminals', [{ sessionId: 's-1' }])
    expect(listed).toEqual({
      ok: true,
      result: {
        terminals: [
          { terminalId: 't-1', name: '构建', type: 'bash', status: { kind: 'running' } },
          { terminalId: 't-2', name: null, type: 'bash', status: { kind: 'exited', exitCode: 1, signal: null } },
        ],
      },
    })
    // Never a pid or a path in the projection.
    expect(JSON.stringify(listed)).not.toContain('4242')
    expect(list).toHaveBeenCalledWith(agent)

    const page = await resolveBridgeCall(ctx, 'session/terminal-read', [{ sessionId: 's-1', terminalId: 't-1', offset: 0, count: 50 }])
    expect(page).toMatchObject({ ok: true, result: { totalLines: 9, lineBegin: 0, lineEnd: 9, truncated: true } })
    const pageText = (page as { result: { text: string } }).result.text
    expect(pageText).toHaveLength(65_536)
    expect(read).toHaveBeenCalledWith(agent, 't-1', { offset: 0, count: 50 })

    // Named refusals: no live agent, no provider, unreadable results, payload discipline.
    await expect(resolveBridgeCall(ctx, 'session/terminals', [{ sessionId: 's-none' }])).resolves.toMatchObject({ code: 'bridge-session-not-live' })
    await expect(resolveBridgeCall({ get: () => undefined }, 'session/terminals', [{ sessionId: 's-1' }])).resolves.toMatchObject({ code: 'bridge-provider-unavailable' })
    await expect(resolveBridgeCall({ get: (name: string) => (name === 'terminals' ? { list, read } : undefined) }, 'session/terminals', [{ sessionId: 's-1' }])).resolves.toMatchObject({ code: 'bridge-provider-unavailable' })
    list.mockReturnValueOnce('nope' as never)
    await expect(resolveBridgeCall(ctx, 'session/terminals', [{ sessionId: 's-1' }])).resolves.toMatchObject({ code: 'bridge-terminal-unreadable' })
    read.mockReturnValueOnce({ text: 42 } as never)
    await expect(resolveBridgeCall(ctx, 'session/terminal-read', [{ sessionId: 's-1', terminalId: 't-1' }])).resolves.toMatchObject({ code: 'bridge-terminal-unreadable' })
    await expect(resolveBridgeCall(ctx, 'session/terminals', [{ sessionId: 's-1', extra: 1 }])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall(ctx, 'session/terminal-read', [{ sessionId: 's-1' }])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall(ctx, 'session/terminal-read', [{ sessionId: 's-1', terminalId: 't-1', offset: -1, count: 10 }])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
  })

  it('lists owner-fenced jobs and reads the output ring without consuming the model cursor', async () => {
    // The mock fences like dsh-jobs-local does: owned rows only for their owner session,
    // unowned rows for every caller.
    const list = vi.fn((caller?: string) => [
      { id: 'bash-1', kind: 'bash', label: 'sleep 5', owner: 's-1', status: 'running', progress: '1/3', startedAt: 1000, output: { total: 11, earliest: 0 } },
      { id: 'subagent-2', kind: 'subagent', label: '调研', status: 'completed', detail: 'exit code: 0', startedAt: 900, finishedAt: 2000, output: { total: 4, earliest: 0 } },
      // A malformed row — the bridge maps whatever arrives, so a bad entry is dropped, never rendered.
      { id: 'bash-x', status: 'mystery' },
    ].filter((row) => row.owner === undefined || row.owner === caller))
    const readAt = vi.fn((id: string, from: number, caller?: string) => ({
      chunks: [{ at: 0, text: 'x'.repeat(70_000), channel: 'stdout' }],
      next: 70_000,
      lossy: true,
    }))
    const ctx = { get: vi.fn((name: string) => (name === 'jobs' ? { list, readAt } : undefined)) }

    const listed = await resolveBridgeCall(ctx, 'session/jobs', [{ sessionId: 's-1' }])
    expect(listed).toEqual({
      ok: true,
      result: {
        jobs: [
          { id: 'bash-1', kind: 'bash', label: 'sleep 5', owner: 's-1', status: 'running', progress: '1/3', detail: null, startedAt: 1000, finishedAt: null, outputTotal: 11 },
          { id: 'subagent-2', kind: 'subagent', label: '调研', owner: null, status: 'completed', progress: null, detail: 'exit code: 0', startedAt: 900, finishedAt: 2000, outputTotal: 4 },
        ],
      },
    })
    expect(list).toHaveBeenCalledWith('s-1')

    const page = await resolveBridgeCall(ctx, 'session/job-output', [{ sessionId: 's-1', jobId: 'bash-1', offset: 0 }])
    expect(page).toMatchObject({ ok: true, result: { next: 70_000, lossy: true } })
    expect((page as { result: { text: string } }).result.text).toHaveLength(65_536)
    expect(readAt).toHaveBeenCalledWith('bash-1', 0, 's-1')

    // Named refusals: absent provider, throwing provider, payload discipline. A job another
    // session owns is `bridge-job-unknown` — the owner fence makes foreign indistinguishable
    // from missing on purpose (dsh-jobs-local's list only ever returns caller-visible rows).
    await expect(resolveBridgeCall({ get: () => undefined }, 'session/jobs', [{ sessionId: 's-1' }])).resolves.toMatchObject({ code: 'bridge-provider-unavailable' })
    await expect(resolveBridgeCall({ get: () => undefined }, 'session/job-output', [{ sessionId: 's-1', jobId: 'bash-1' }])).resolves.toMatchObject({ code: 'bridge-provider-unavailable' })
    list.mockImplementationOnce(() => { throw new Error('boom') })
    await expect(resolveBridgeCall(ctx, 'session/jobs', [{ sessionId: 's-1' }])).resolves.toMatchObject({ code: 'bridge-provider-failed' })
    await expect(resolveBridgeCall(ctx, 'session/job-output', [{ sessionId: 's-9', jobId: 'bash-1' }])).resolves.toMatchObject({ code: 'bridge-job-unknown' })
    await expect(resolveBridgeCall(ctx, 'session/job-output', [{ sessionId: 's-1', jobId: 'missing' }])).resolves.toMatchObject({ code: 'bridge-job-unknown' })
    readAt.mockImplementationOnce(() => { throw new Error('boom') })
    await expect(resolveBridgeCall(ctx, 'session/job-output', [{ sessionId: 's-1', jobId: 'bash-1' }])).resolves.toMatchObject({ code: 'bridge-provider-failed' })
    await expect(resolveBridgeCall(ctx, 'session/jobs', [{ sessionId: 's-1', extra: 1 }])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall(ctx, 'session/job-output', [{ sessionId: 's-1' }])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall(ctx, 'session/job-output', [{ sessionId: 's-1', jobId: 'bash-1', offset: -1 }])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
  })

  it('exposes the schedule catalog, history, create and delete through ctx.schedule only', async () => {
    const catalog = vi.fn(async () => [
      {
        id: 'sched-1', sessionId: 's-1', kind: 'after', title: '站会提醒', prompt: '提醒我写日报',
        status: 'active', scheduledAt: '2026-11-15T01:00:00.000Z',
        lastDelivery: { scheduledAt: '2026-11-14T01:00:00.000Z', deliveredAt: '2026-11-14T01:00:01.000Z', messageId: 'm-1' },
      },
      { id: 'sched-bad' },
    ])
    const create = vi.fn(async (sessionId: string, request: Record<string, unknown>) => ({
      id: 'sched-2', kind: 'after', title: request.title, prompt: request.prompt,
      afterSeconds: request.after_seconds, scheduledAt: '2026-11-15T01:00:00.000Z',
    }))
    const del = vi.fn(async () => ({ id: 'sched-1', deleted: true }))
    const history = vi.fn(async () => ({
      id: 'sched-1',
      records: [{ scheduledAt: '2026-11-14T01:00:00.000Z', deliveredAt: '2026-11-14T01:00:01.000Z', messageId: 'm-1', prompt: '提醒我写日报' }],
      earlierRecordsUnavailable: false,
    }))
    const ctx = { get: vi.fn((name: string) => (name === 'schedule' ? { catalog, create, delete: del, history } : undefined)) }

    await expect(resolveBridgeCall(ctx, 'schedule/catalog', [{}])).resolves.toEqual({
      ok: true,
      result: {
        entries: [{
          id: 'sched-1', sessionId: 's-1', kind: 'after', title: '站会提醒', prompt: '提醒我写日报',
          status: 'active', scheduledAt: '2026-11-15T01:00:00.000Z', lastDeliveryAt: '2026-11-14T01:00:01.000Z',
        }],
      },
    })
    await expect(resolveBridgeCall(ctx, 'schedule/history', [{ sessionId: 's-1', id: 'sched-1', limit: 20 }])).resolves.toMatchObject({
      ok: true, result: { records: [{ messageId: 'm-1', prompt: '提醒我写日报' }] },
    })
    expect(history).toHaveBeenCalledWith({ sessionId: 's-1', id: 'sched-1', limit: 20 })

    const created = await resolveBridgeCall(ctx, 'schedule/create', [{ sessionId: 's-1', title: '站会提醒', prompt: '提醒我写日报', after_seconds: 90 }])
    expect(created).toMatchObject({ ok: true, result: { record: { id: 'sched-2', kind: 'after', title: '站会提醒', afterSeconds: 90 } } })
    expect(create).toHaveBeenCalledWith('s-1', { title: '站会提醒', prompt: '提醒我写日报', after_seconds: 90 })

    await expect(resolveBridgeCall(ctx, 'schedule/delete', [{ sessionId: 's-1', id: 'sched-1' }])).resolves.toEqual({
      ok: true, result: { id: 'sched-1', deleted: true },
    })

    // Named refusals: payload discipline, exactly-one-selector, missing provider, the
    // service's own stable error codes pass through as refusals.
    await expect(resolveBridgeCall(ctx, 'schedule/catalog', [])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall(ctx, 'schedule/create', [{ sessionId: 's-1', title: 'x', prompt: 'y' }])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall(ctx, 'schedule/create', [{ sessionId: 's-1', title: 'x', prompt: 'y', after_seconds: 5, every_seconds: 60 }])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall(ctx, 'schedule/create', [{ sessionId: 's-1', title: 'x', prompt: 'y', after_seconds: -1 }])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall(ctx, 'schedule/history', [{ sessionId: 's-1', id: 'sched-1' }])).resolves.toMatchObject({ code: 'bridge-payload-invalid' })
    await expect(resolveBridgeCall({ get: () => undefined }, 'schedule/catalog', [{}])).resolves.toMatchObject({ code: 'bridge-provider-unavailable' })
    await expect(resolveBridgeCall({ get: () => undefined }, 'schedule/create', [{ sessionId: 's-1', title: 'x', prompt: 'y', after_seconds: 5 }])).resolves.toMatchObject({ code: 'bridge-provider-unavailable' })
    create.mockResolvedValueOnce({ code: 'not_future', message: 'target is not strictly future' } as never)
    await expect(resolveBridgeCall(ctx, 'schedule/create', [{ sessionId: 's-1', title: 'x', prompt: 'y', after_seconds: 5 }])).resolves.toMatchObject({ code: 'not_future' })
    catalog.mockRejectedValueOnce(new Error('boom'))
    await expect(resolveBridgeCall(ctx, 'schedule/catalog', [{}])).resolves.toMatchObject({ code: 'bridge-provider-failed' })
  })

  it('normalizes a missing provider, a throwing provider, and a result that cannot cross unchanged', async () => {
    await expect(resolveBridgeCall({ get: () => undefined }, 'settings/describe')).resolves.toMatchObject({
      code: 'bridge-provider-unavailable',
    })
    await expect(resolveBridgeCall({ get: () => ({ describe: 'not-a-function' }) }, 'settings/describe'))
      .resolves.toMatchObject({ code: 'bridge-provider-unavailable' })
    await expect(resolveBridgeCall({ get: () => ({ describe: async () => { throw new Error('boom') } }) }, 'settings/describe'))
      .resolves.toMatchObject({ code: 'bridge-provider-failed' })

    // JSON would drop each of these silently and Electron would see a plausible-but-narrower view.
    const refused = [
      ['a function', () => ({ fn: () => {} })],
      ['undefined', () => ({ items: undefined })],
      ['a Date object', () => ({ at: new Date(0) })],
      ['a class instance', () => ({ view: new (class { constructor() { this.x = 1 } })() })],
      ['a symbol key', () => ({ [Symbol('ns')]: 'models' })],
      ['a non-finite number', () => ({ ratio: Number.NaN })],
      ['a bigint', () => ({ count: 1n })],
      ['a cycle', () => { const value: Record<string, unknown> = {}; value.self = value; return value }],
    ] as const
    for (const [label, build] of refused) {
      const outcome = await resolveBridgeCall({ get: () => ({ describe: async () => build() }) }, 'settings/describe')
      expect(outcome, label).toMatchObject({ ok: false, code: 'bridge-result-not-plain-data' })
    }
  })

  it('accepts the plain-data shapes a redacted settings view actually uses', async () => {
    const value = {
      namespaces: [{ ns: 'models', items: [{ name: 'apiKeyEnv', state: 'configured', port: 43120, enabled: true, note: null }] }],
    }
    await expect(resolveBridgeCall({ get: () => ({ describe: async () => value }) }, 'settings/describe'))
      .resolves.toEqual({ ok: true, result: value })
  })
})

describe('bridge frames only exist on the Node IPC channel', () => {
  it('rejects a bridge-shaped frame on the request byte pipe', () => {
    const decoder = new HostRequestDecoder()
    const start = encodeRequestStart(1, { url: 'dsh-app://app/index.html', method: 'GET', headers: [], hasBody: false })
    expect(decoder.push(start)).toEqual([{
      type: 'start',
      streamId: 1,
      url: 'dsh-app://app/index.html',
      method: 'GET',
      headers: [],
      hasBody: false,
    }])
    // Type byte 9 is not part of the request pipe union, so no byte-pipe frame can name a bridge call.
    const forged = Buffer.alloc(start.byteLength)
    start.copy(forged)
    forged.writeUInt8(9, 4)
    expect(() => decoder.push(forged)).toThrow(/unknown Electron request frame type 9/u)
  })

  it('keeps bridge-call out of every shape the render side can submit', () => {
    expect(isHostCommand({ type: 'bridge-call', callId: 'x'.repeat(8), endpoint: 'settings/describe', payload: [] })).toBe(true)
    expect(isHostCommand({ type: 'bridge-call', callId: 'x'.repeat(8), endpoint: 'session/unsupported', payload: [] })).toBe(false)
    expect(isHostCommand({
      type: 'bridge-call',
      callId: 'x'.repeat(8),
      endpoint: 'settings/describe',
      payload: [],
      smuggled: true,
    })).toBe(false)
    expect(isHostCommand({ type: 'bridge-call', callId: 'no-colon-ok', endpoint: 'settings/../describe', payload: [] })).toBe(false)
    expect(isHostCommand({ type: 'bridge-call', callId: 'no-colon-ok', endpoint: 'settings/describe', payload: { ns: 'models' } })).toBe(false)
  })
})

describe('controlled-method bridge: pick and adoption (ticket 010, ADR-0203)', () => {
  it('keeps the endpoint map frozen, typed, and free of the directory-creating call', () => {
    expect(Object.isFrozen(BRIDGE_ENDPOINTS)).toBe(true)
    expect(Object.values(BRIDGE_ENDPOINTS).every((kind) => kind === 'read' || kind === 'interactive' || kind === 'write' || kind === 'stream')).toBe(true)
    // 首版只采纳已有目录：创建目录的调用不得因为"顺手"而出现在桥面上。
    expect(Object.hasOwn(BRIDGE_ENDPOINTS, 'directoryPicker/createDirectory')).toBe(false)
  })

  it('treats a cancelled pick as a fact, never as a failure', async () => {
    const cancelled = await resolveBridgeCall({ get: () => ({ pick: async () => null }) }, 'directory/pick')
    expect(cancelled).toEqual({ ok: true, result: { path: null } })

    const picked = await resolveBridgeCall({ get: () => ({ pick: async () => '/Users/someone/project' }) }, 'directory/pick')
    expect(picked).toEqual({ ok: true, result: { path: '/Users/someone/project' } })
  })

  it('refuses a picker answer that is not an adoptable absolute path', async () => {
    for (const value of ['relative/path', '', '   ', '/tmp/\u0000x', 42, { path: '/tmp' }]) {
      const refused = await resolveBridgeCall({ get: () => ({ pick: async () => value }) }, 'directory/pick')
      expect(refused).toMatchObject({ ok: false })
    }
  })

  it('refuses a pick without a provider, a payload, or when the provider throws', async () => {
    expect(await resolveBridgeCall({ get: () => undefined }, 'directory/pick')).toMatchObject({ ok: false, code: 'bridge-provider-unavailable' })
    expect(await resolveBridgeCall({ get: () => ({ pick: async () => null }) }, 'directory/pick', ['extra']))
      .toMatchObject({ ok: false, code: 'bridge-payload-invalid' })
    expect(await resolveBridgeCall({ get: () => ({ pick: async () => { throw new Error('boom') } }) }, 'directory/pick'))
      .toMatchObject({ ok: false, code: 'bridge-provider-failed' })
  })

  it('requires exactly one { path } argument for adoption and validates the path here too', async () => {
    const registry = { create: async ({ path }: { path: string }) => ({ workspace: { workspaceId: 'ws-1', path, title: 'project', createdAt: '2026-10-02T00:00:00Z' } }) }
    const ctx = { get: () => registry }

    expect(await resolveBridgeCall(ctx, 'workspace/create')).toMatchObject({ ok: false, code: 'bridge-payload-invalid' })
    expect(await resolveBridgeCall(ctx, 'workspace/create', [{ path: '/a' }, { path: '/b' }]))
      .toMatchObject({ ok: false, code: 'bridge-payload-invalid' })
    expect(await resolveBridgeCall(ctx, 'workspace/create', ['/a'])).toMatchObject({ ok: false, code: 'bridge-payload-invalid' })
    expect(await resolveBridgeCall(ctx, 'workspace/create', [{ path: 'relative' }]))
      .toMatchObject({ ok: false, code: 'bridge-path-invalid' })

    const adopted = await resolveBridgeCall(ctx, 'workspace/create', [{ path: '/Users/someone/project' }])
    expect(adopted).toMatchObject({ ok: true })
  })

  it('refuses an adoption result that could not cross unchanged', async () => {
    const instance = new (class Workspace { readonly workspaceId = 'ws-1' })()
    const ctx = { get: () => ({ create: async () => ({ workspace: instance }) }) }
    expect(await resolveBridgeCall(ctx, 'workspace/create', [{ path: '/Users/someone/project' }]))
      .toMatchObject({ ok: false, code: 'bridge-result-not-plain-data' })
  })
})

describe('bridge service names come from the base’s own declarations (ADR-0205)', () => {
  it('reaches the base’s Remote owner names and nothing that merely sounds right', async () => {
    // The defect this guards: the bridge once asked for `workspaceRegistry` / `directoryPicker`,
    // names that no package declares — every endpoint answered `bridge-provider-unavailable` in
    // production while the unit fakes (which ignore the name) stayed green.
    const asked: string[] = []
    const ctx = {
      get: (name: string) => {
        asked.push(name)
        if (name === 'settingsController') return { describe: async () => ({ namespaces: [] }) }
        if (name === 'directoryPickerController') return { pick: async () => null }
        if (name === 'workspaceController') return { find: undefined, create: async () => ({ workspace: { workspaceId: 'ws-1' } }) }
        return undefined
      },
    }
    await resolveBridgeCall(ctx, 'settings/describe')
    await resolveBridgeCall(ctx, 'directory/pick')
    await resolveBridgeCall(ctx, 'workspace/create', [{ path: '/Users/someone/project' }])
    expect(asked).toEqual(['settingsController', 'directoryPickerController', 'workspaceController'])

    // A context that mounts the near-miss names answers unavailable — it must never "find" them.
    const wrong = { get: (name: string) => (name === 'workspaceRegistry' || name === 'directoryPicker' ? { create: async () => ({}), pick: async () => null } : undefined) }
    expect(await resolveBridgeCall(wrong, 'workspace/create', [{ path: '/Users/someone/project' }]))
      .toMatchObject({ ok: false, code: 'bridge-provider-unavailable' })
    expect(await resolveBridgeCall(wrong, 'directory/pick')).toMatchObject({ ok: false, code: 'bridge-provider-unavailable' })
  })

  it('hands a cancellation signal to pick and aborts it once the call is over', async () => {
    let seen: unknown
    let abortedDuringCall: boolean | undefined
    const ctx = {
      get: () => ({
        pick: async (signal: AbortSignal) => {
          seen = signal
          abortedDuringCall = signal.aborted
          return '/Users/someone/project'
        },
      }),
    }
    await resolveBridgeCall(ctx, 'directory/pick')
    expect(seen).toBeInstanceOf(AbortSignal)
    // While the picker is answering nothing may be cancelled; the signal dies with the call.
    expect(abortedDuringCall).toBe(false)
    expect((seen as AbortSignal).aborted).toBe(true)
  })

  it('maps the base’s own refusal codes and refuses to read a code off an unmarked error', async () => {
    const remoteError = (code: string) => Object.assign(new Error('refused'), { isDSHRemoteError: true, code })
    const withRename = (thrown: unknown) => ({
      get: () => ({ rename: async () => { throw thrown } }),
    })
    const renamed = (ctx: { get: () => unknown }) => resolveBridgeCall(ctx, 'workspace/rename', [{ workspaceId: 'ws-1', title: 'x' }])
    const mapped = [
      ['workspace/name-conflict', 'bridge-workspace-name-conflict'],
      ['workspace/not-found', 'bridge-workspace-unknown'],
      ['workspace/move-invalid', 'bridge-workspace-reorder-invalid'],
      ['workspace/invalid-path', 'bridge-workspace-path-rejected'],
      ['workspace/something-new', 'bridge-provider-failed'],
    ] as const
    for (const [code, expected] of mapped) {
      expect(await renamed(withRename(remoteError(code))), code).toMatchObject({ ok: false, code: expected })
    }
    // A plain Error carrying a code is not the base's vocabulary: the marker is the test, so a
    // thrown object cannot dress itself up as one of the base's refusals.
    expect(await renamed(withRename(Object.assign(new Error('boom'), { code: 'workspace/name-conflict' }))))
      .toMatchObject({ ok: false, code: 'bridge-provider-failed' })
  })
})

describe('controlled-method bridge: workspace mutations (ticket 012 write half)', () => {
  const controller = (overrides: Record<string, unknown> = {}) => ({
    get: () => ({
      create: async () => ({ workspace: { workspaceId: 'ws-1' }, created: true }),
      rename: async () => ({ workspace: { workspaceId: 'ws-1', title: 'renamed' } }),
      delete: async () => ({ deleted: true }),
      insertBefore: async () => ({ workspaceIds: ['ws-2', 'ws-1'] }),
      ...overrides,
    }),
  })

  it('renames only with exactly { workspaceId, title } and refuses blank or oversized titles here', async () => {
    const seen: unknown[] = []
    const ctx = { get: () => ({ rename: async (input: unknown) => { seen.push(input); return { workspace: { workspaceId: 'ws-1', title: 'new name' } } } }) }
    expect(await resolveBridgeCall(ctx, 'workspace/rename', [{ workspaceId: 'ws-1', title: 'new name' }]))
      .toEqual({ ok: true, result: { workspace: { workspaceId: 'ws-1', title: 'new name' } } })
    expect(seen).toEqual([{ workspaceId: 'ws-1', title: 'new name' }])

    const refused = [
      [{ workspaceId: 'ws-1' }],
      [{ title: 'x' }],
      [{ workspaceId: 'ws-1', title: '' }],
      [{ workspaceId: 'ws-1', title: '   ' }],
      [{ workspaceId: 'ws-1', title: ' padded ' }],
      [{ workspaceId: 'ws-1', title: 'x'.repeat(201) }],
      [{ workspaceId: 'ws-1', title: 'x', extra: 1 }],
      [{ workspaceId: '', title: 'x' }],
      [],
      ['ws-1'],
    ]
    for (const payload of refused) {
      expect(await resolveBridgeCall(controller(), 'workspace/rename', payload), JSON.stringify(payload))
        .toMatchObject({ ok: false })
    }
    // A blank title is the payload's fault, not the provider's; the provider is never reached.
    expect(await resolveBridgeCall({ get: () => { throw new Error('must not be reached') } }, 'workspace/rename', [{ workspaceId: 'ws-1', title: '' }]))
      .toMatchObject({ ok: false, code: 'bridge-workspace-title-invalid' })
  })

  it('deletes by registration id only, and nothing about the directory reaches the call', async () => {
    const seen: unknown[] = []
    const ctx = { get: () => ({ delete: async (input: unknown) => { seen.push(input); return { deleted: true } } }) }
    expect(await resolveBridgeCall(ctx, 'workspace/delete', [{ workspaceId: 'ws-1' }])).toEqual({ ok: true, result: { deleted: true } })
    // The base's delete retains files and sessions; the bridge can only ask for what the base
    // declares, and this payload is the whole of it — no flag, no path, no "purge".
    expect(seen).toEqual([{ workspaceId: 'ws-1' }])

    expect(await resolveBridgeCall(controller(), 'workspace/delete', [])).toMatchObject({ ok: false, code: 'bridge-payload-invalid' })
    expect(await resolveBridgeCall(controller(), 'workspace/delete', [{ workspaceId: 'ws-1', purge: true }]))
      .toMatchObject({ ok: false, code: 'bridge-payload-invalid' })
    expect(await resolveBridgeCall(controller(), 'workspace/delete', [{ workspaceId: 7 }]))
      .toMatchObject({ ok: false, code: 'bridge-workspace-ref-invalid' })
  })

  it('reorders with an optional anchor, refusing a self-anchor and an unknown extra member', async () => {
    const seen: unknown[] = []
    const ctx = { get: () => ({ insertBefore: async (input: unknown) => { seen.push(input); return { workspaceIds: ['ws-1', 'ws-2'] } } }) }
    expect(await resolveBridgeCall(ctx, 'workspace/insert-before', [{ workspaceId: 'ws-2', beforeWorkspaceId: 'ws-1' }]))
      .toEqual({ ok: true, result: { workspaceIds: ['ws-1', 'ws-2'] } })
    expect(seen).toEqual([{ workspaceId: 'ws-2', beforeWorkspaceId: 'ws-1' }])

    // Without an anchor the base appends; the request object carries no key for it at all.
    seen.length = 0
    expect(await resolveBridgeCall(ctx, 'workspace/insert-before', [{ workspaceId: 'ws-2' }])).toMatchObject({ ok: true })
    expect(seen).toEqual([{ workspaceId: 'ws-2' }])

    expect(await resolveBridgeCall(ctx, 'workspace/insert-before', [{ workspaceId: 'ws-1', beforeWorkspaceId: 'ws-1' }]))
      .toMatchObject({ ok: false, code: 'bridge-workspace-ref-invalid' })
    // An explicit null anchor is a ref slot holding an unusable value: appending is expressed by
    // omitting the key, which is what the base's own request type declares.
    expect(await resolveBridgeCall(ctx, 'workspace/insert-before', [{ workspaceId: 'ws-1', beforeWorkspaceId: null }]))
      .toMatchObject({ ok: false, code: 'bridge-workspace-ref-invalid' })
    expect(await resolveBridgeCall(ctx, 'workspace/insert-before', [{ workspaceId: 'ws-1', beforeWorkspaceId: 'ws-2', force: true }]))
      .toMatchObject({ ok: false, code: 'bridge-payload-invalid' })
  })

  it('refuses every mutation when the provider is missing or the answer cannot cross', async () => {
    const missing = { get: () => undefined }
    expect(await resolveBridgeCall(missing, 'workspace/rename', [{ workspaceId: 'ws-1', title: 'x' }]))
      .toMatchObject({ ok: false, code: 'bridge-provider-unavailable' })
    expect(await resolveBridgeCall(missing, 'workspace/delete', [{ workspaceId: 'ws-1' }]))
      .toMatchObject({ ok: false, code: 'bridge-provider-unavailable' })
    expect(await resolveBridgeCall(missing, 'workspace/insert-before', [{ workspaceId: 'ws-1' }]))
      .toMatchObject({ ok: false, code: 'bridge-provider-unavailable' })

    const instance = new (class Workspace { readonly workspaceId = 'ws-1' })()
    expect(await resolveBridgeCall({ get: () => ({ rename: async () => ({ workspace: instance }) }) }, 'workspace/rename', [{ workspaceId: 'ws-1', title: 'x' }]))
      .toMatchObject({ ok: false, code: 'bridge-result-not-plain-data' })
    expect(await resolveBridgeCall({ get: () => ({ delete: async () => ({ deleted: () => true }) }) }, 'workspace/delete', [{ workspaceId: 'ws-1' }]))
      .toMatchObject({ ok: false, code: 'bridge-result-not-plain-data' })
  })
})

describe('workspace file reads over the bridge (ticket 013, ADR-0207)', () => {
  /** A context carrying a session store whose live session names the workspace root.
   *  An explicitly provided `sessions: undefined` means "this host has no session service". */
  const contextWith = (overrides: {
    sessions?: unknown
    files?: unknown
  } = {}) => {
    const asked: string[] = []
    return {
      asked,
      ctx: {
        get: (name: string) => {
          asked.push(name)
          if (name === 'sessions') {
            return Object.hasOwn(overrides, 'sessions')
              ? overrides.sessions
              : { list: () => [{ header: { id: 'session-1', cwd: '/Users/someone/project' } }] }
          }
          if (name === 'workspaceFiles') {
            return overrides.files ?? {
              list: async () => ({ path: '', entries: [], truncated: false }),
              stat: async () => ({ absolutePath: '/Users/someone/project/a.md', version: 'v1', bytes: 3 }),
              read: async () => ({ absolutePath: '/Users/someone/project/a.md', version: 'v1', offset: 1, text: 'abc', lines: 1, eof: true }),
            }
          }
          return undefined
        },
      },
    }
  }

  it('hands the service a scope built from a live session, and aborts the signal afterwards', async () => {
    const seen: unknown[] = []
    let signal: AbortSignal | undefined
    const files = {
      stat: async (scope: unknown, path: unknown, given: AbortSignal) => {
        seen.push([scope, path])
        signal = given
        return { absolutePath: '/Users/someone/project/a.md', version: 'v1' }
      },
    }
    const { ctx, asked } = contextWith({ files })
    const outcome = await resolveBridgeCall(ctx, 'workspaceFiles/stat', [{ workspaceRoot: '/Users/someone/project', path: 'a.md' }])
    expect(outcome).toEqual({ ok: true, result: { absolutePath: '/Users/someone/project/a.md', version: 'v1' } })
    // The scope is the session's own identity plus the requested root; nothing here mints one.
    expect(seen).toEqual([[{ sessionId: 'session-1', workspaceRoot: '/Users/someone/project' }, 'a.md']])
    expect(asked).toEqual(['workspaceFiles', 'sessions'])
    expect(signal?.aborted).toBe(true)
  })

  it('refuses with its own code when no live session is bound to that root', async () => {
    // The defect class this guards (P-60): a scope is not something to fabricate — a shell with no
    // session for the workspace says so, and the file service is never touched.
    let touched = 0
    const files = { stat: async () => { touched += 1; return {} } }
    const nothingBound = contextWith({ sessions: { list: () => [{ header: { id: 'session-2', cwd: '/Users/elsewhere' } }] }, files })
    expect(await resolveBridgeCall(nothingBound.ctx, 'workspaceFiles/stat', [{ workspaceRoot: '/Users/someone/project', path: 'a.md' }]))
      .toMatchObject({ ok: false, code: 'bridge-file-scope-unavailable' })
    expect(await resolveBridgeCall(contextWith({ sessions: undefined, files }).ctx, 'workspaceFiles/stat', [{ workspaceRoot: '/Users/someone/project', path: 'a.md' }]))
      .toMatchObject({ ok: false, code: 'bridge-file-scope-unavailable' })
    const noSessionsService = { get: (name: string) => (name === 'workspaceFiles' ? files : undefined) }
    expect(await resolveBridgeCall(noSessionsService, 'workspaceFiles/stat', [{ workspaceRoot: '/Users/someone/project', path: 'a.md' }]))
      .toMatchObject({ ok: false, code: 'bridge-file-scope-unavailable' })
    expect(touched).toBe(0)
  })

  it('validates the endpoint payloads and the page range before reaching the provider', async () => {
    const { ctx } = contextWith()
    const cases: Array<[string, readonly unknown[]]> = [
      ['workspaceFiles/list', []],
      ['workspaceFiles/list', [{ workspaceRoot: 'relative/root', path: 'a.md' }]],
      ['workspaceFiles/list', [{ workspaceRoot: '/root', path: '' , extra: 1 }]],
      ['workspaceFiles/stat', [{ workspaceRoot: '/root', path: 7 }]],
      ['workspaceFiles/read', [{ workspaceRoot: '/root', path: 'a.md', range: { offset: 1, limit: 5, cap: 9 } }]],
      ['workspaceFiles/read', [{ workspaceRoot: '/root', path: 'a.md', range: { offset: -1 } }]],
      ['workspaceFiles/read', [{ workspaceRoot: '/root', path: 'a.md', range: 'lines 1-5' }]],
    ]
    for (const [endpoint, payload] of cases) {
      expect(await resolveBridgeCall(ctx, endpoint, payload), `${endpoint} ${JSON.stringify(payload)}`)
        .toMatchObject({ ok: false, code: 'bridge-payload-invalid' })
    }
  })

  it('passes the page range through, keeps the file refusals distinct, and refuses a missing provider', async () => {
    const seen: unknown[] = []
    const files = { read: async (_scope: unknown, _path: unknown, range: unknown) => { seen.push(range); return { version: 'v1', text: 'x' } } }
    const { ctx } = contextWith({ files })
    expect(await resolveBridgeCall(ctx, 'workspaceFiles/read', [{ workspaceRoot: '/Users/someone/project', path: 'a.md', range: { offset: 2, limit: 3 } }])).toMatchObject({ ok: true })
    expect(seen).toEqual([{ offset: 2, limit: 3 }])

    const remoteError = (code: string) => Object.assign(new Error('refused'), { isDSHRemoteError: true, code })
    const mapped: Array<[string, string]> = [
      ['workspace-file/not-found', 'bridge-file-not-found'],
      ['workspace-file/outside-workspace', 'bridge-file-outside-workspace'],
      ['workspace-file/too-large', 'bridge-file-too-large'],
      ['workspace-file/not-text', 'bridge-file-not-text'],
      ['workspace-file/not-regular-file', 'bridge-file-not-regular'],
      ['workspace-file/not-directory', 'bridge-file-not-directory'],
    ]
    for (const [code, expected] of mapped) {
      const throwing = contextWith({ files: { list: async () => { throw remoteError(code) } } })
      expect(await resolveBridgeCall(throwing.ctx, 'workspaceFiles/list', [{ workspaceRoot: '/Users/someone/project', path: '' }]), code)
        .toMatchObject({ ok: false, code: expected })
    }

    const noProvider = contextWith({ files: undefined })
    const bare = { get: (name: string) => (name === 'sessions' ? noProvider.ctx.get('sessions') : undefined) }
    expect(await resolveBridgeCall(bare, 'workspaceFiles/list', [{ workspaceRoot: '/Users/someone/project', path: '' }]))
      .toMatchObject({ ok: false, code: 'bridge-provider-unavailable' })
  })
})

describe('the attachment bridge endpoints (ticket 014)', () => {
  const fileUploads = (over: Partial<{ uploadStream: unknown }> = {}) => ({
    uploadStream: over.uploadStream ?? (async (request: { readonly sessionId: string, readonly data: AsyncIterable<Uint8Array>, readonly name?: string }) => {
      const parts: Buffer[] = []
      for await (const chunk of request.data) parts.push(Buffer.from(chunk))
      const bytes = Buffer.concat(parts)
      return {
        receiptId: 'receipt-1',
        file: { attachmentId: createHash('sha256').update(bytes).digest('hex'), name: request.name ?? 'file', bytes: bytes.byteLength },
      }
    }),
  })
  const ctxWithUploads = (service: unknown) => ({ get: (name: string) => (name === 'fileUploads' ? service : undefined) })
  const registry = () => createAttachmentUploads(() => 'up-1')

  it('streams a declared version through uploadStream and hands the receipt back plain', async () => {
    const seen: Array<{ sessionId: string, name: string | undefined }> = []
    const service = fileUploads({
      uploadStream: async (request: { sessionId: string, name?: string, data: AsyncIterable<Uint8Array> }) => {
        seen.push({ sessionId: request.sessionId, name: request.name })
        const parts: Buffer[] = []
        for await (const chunk of request.data) parts.push(Buffer.from(chunk))
        const bytes = Buffer.concat(parts)
        return { receiptId: 'receipt-9', file: { attachmentId: createHash('sha256').update(bytes).digest('hex'), name: 'n.bin', bytes: bytes.byteLength } }
      },
    })
    const uploads = registry()
    const ctx = ctxWithUploads(service)

    const begun = await resolveBridgeCall(ctx, 'attachment/upload-begin', [{ sessionId: 's-1', name: 'n.bin', bytes: 3 }], { uploads })
    expect(begun).toEqual({ ok: true, result: { uploadId: 'up-1' } })
    const commit = resolveBridgeCall(ctx, 'attachment/upload-commit', [{ uploadId: 'up-1' }], { uploads })
    expect(await resolveBridgeCall(ctx, 'attachment/upload-chunk', [{ uploadId: 'up-1', seq: 0, data: Buffer.from('abc').toString('base64'), final: true }], { uploads }))
      .toEqual({ ok: true, result: { accepted: true } })
    const outcome = await commit
    expect(outcome).toMatchObject({ ok: true })
    expect((outcome as { result: { receiptId: string, file: { bytes: number } } }).result).toMatchObject({ receiptId: 'receipt-9', file: { bytes: 3 } })
    expect(seen).toEqual([{ sessionId: 's-1', name: 'n.bin' }])
  })

  it('refuses a non-canonical chunk, a gap, and an unknown upload id before the provider is reached', async () => {
    const uploads = registry()
    const ctx = ctxWithUploads(fileUploads())
    await resolveBridgeCall(ctx, 'attachment/upload-begin', [{ sessionId: 's-1', bytes: 3 }], { uploads })
    expect(await resolveBridgeCall(ctx, 'attachment/upload-chunk', [{ uploadId: 'up-1', seq: 0, data: '!!!!', final: true }], { uploads }))
      .toMatchObject({ ok: false, code: 'bridge-payload-invalid' })
    expect(await resolveBridgeCall(ctx, 'attachment/upload-chunk', [{ uploadId: 'up-1', seq: 1, data: Buffer.from('abc').toString('base64'), final: true }], { uploads }))
      .toMatchObject({ ok: false, code: 'bridge-upload-order' })
    expect(await resolveBridgeCall(ctx, 'attachment/upload-chunk', [{ uploadId: 'other', seq: 0, data: Buffer.from('abc').toString('base64'), final: true }], { uploads }))
      .toMatchObject({ ok: false, code: 'bridge-upload-unknown' })
    // Bounds the base declared: a declared size over the limit never mints an id.
    expect(await resolveBridgeCall(ctx, 'attachment/upload-begin', [{ sessionId: 's-1', bytes: 64 * 1024 * 1024 + 1 }], { uploads }))
      .toMatchObject({ ok: false, code: 'bridge-attachment-too-large' })
  })

  it('abort ends the in-flight commit as its own refusal', async () => {
    const uploads = registry()
    const ctx = ctxWithUploads(fileUploads())
    await resolveBridgeCall(ctx, 'attachment/upload-begin', [{ sessionId: 's-1', bytes: 9 }], { uploads })
    const commit = resolveBridgeCall(ctx, 'attachment/upload-commit', [{ uploadId: 'up-1' }], { uploads })
    expect(await resolveBridgeCall(ctx, 'attachment/upload-abort', [{ uploadId: 'up-1' }], { uploads }))
      .toEqual({ ok: true, result: { cancelled: true } })
    await expect(commit).resolves.toEqual({ ok: false, code: 'bridge-upload-cancelled' })
  })

  it('answers unavailable when the service or the per-boot registry is missing', async () => {
    const uploads = registry()
    const bare = { get: () => undefined }
    expect(await resolveBridgeCall(bare, 'attachment/upload-begin', [{ sessionId: 's-1', bytes: 1 }], { uploads }))
      .toMatchObject({ ok: false, code: 'bridge-provider-unavailable' })
    expect(await resolveBridgeCall(bare, 'attachment/upload-begin', [{ sessionId: 's-1', bytes: 1 }]))
      .toMatchObject({ ok: false, code: 'bridge-provider-unavailable' })
  })

  it('prompt: receipts become the base file parts; malformed receipt lists are refused unforwarded', async () => {
    const seen: unknown[] = []
    const sessions = {
      prompt: async (input: unknown) => {
        seen.push(input)
        return { accepted: true }
      },
    }
    const ctx = { get: (name: string) => (name === 'sessionController' ? sessions : undefined) }
    const base = { requestId: 'req-1', sessionId: 's-1', mode: 'queue' }
    expect(await resolveBridgeCall(ctx, 'session/prompt', [{ ...base, text: '', receipts: ['receipt-1'] }]))
      .toMatchObject({ ok: true })
    expect(seen[0]).toMatchObject({ content: [{ type: 'file', receiptId: 'receipt-1' }] })
    expect(await resolveBridgeCall(ctx, 'session/prompt', [{ ...base, text: '看一下', receipts: ['receipt-1'] }]))
      .toMatchObject({ ok: true })
    expect(seen[1]).toMatchObject({ content: [{ type: 'text', text: '看一下' }, { type: 'file', receiptId: 'receipt-1' }] })

    for (const payload of [
      { ...base, text: '', receipts: [] },
      { ...base, text: 'x', receipts: [1] },
      { ...base, text: 'x', receipts: Array.from({ length: 17 }, () => 'r') },
      { ...base, text: '' },
    ]) {
      expect(await resolveBridgeCall(ctx, 'session/prompt', [payload]), JSON.stringify(payload).slice(0, 40))
        .toMatchObject({ ok: false, code: 'bridge-payload-invalid' })
    }
    expect(seen).toHaveLength(2)
  })

  it('keeps the base attachment-invalid refusal its own code', async () => {
    const remote = Object.assign(new Error('File was not uploaded for this session.'), { isDSHRemoteError: true, code: 'session/attachment-invalid' })
    const sessions = { prompt: async () => { throw remote } }
    const ctx = { get: (name: string) => (name === 'sessionController' ? sessions : undefined) }
    expect(await resolveBridgeCall(ctx, 'session/prompt', [{ requestId: 'req-1', sessionId: 's-1', mode: 'queue', text: 'x', receipts: ['receipt-1'] }]))
      .toEqual({ ok: false, code: 'bridge-attachment-invalid' })
  })
})

describe('the artifact content and observation endpoints (ticket 015)', () => {
  const ctxFor = (files: unknown) => {
    const sessions = { list: () => [{ header: { id: 'session-1', cwd: '/Users/someone/project' } }] }
    return { get: (name: string) => (name === 'sessions' ? sessions : name === 'workspaceFiles' ? files : undefined) }
  }
  it('passes byte windows through, reads whole files without a range, and streams change frames', async () => {
    const seen: Array<[string, unknown]> = []
    const files = {
      readBytes: async (_scope: unknown, path: unknown, range: unknown) => { seen.push(['readBytes', range]); return { absolutePath: path, version: 'v1', offset: 0, data: 'AAAA', eof: false, bytes: 9 } },
      readAll: async (_scope: unknown, path: unknown) => { seen.push(['readAll', null]); return { absolutePath: path, version: 'v1', offset: 0, data: 'BBBB', eof: true, bytes: 3 } },
    }
    const ctx = ctxFor(files)
    expect(await resolveBridgeCall(ctx, 'workspaceFiles/readBytes', [{ workspaceRoot: '/Users/someone/project', path: 'a.bin', range: { offset: 2, length: 4 } }]))
      .toMatchObject({ ok: true, result: { data: 'AAAA' } })
    expect(seen[0]).toEqual(['readBytes', { offset: 2, length: 4 }])
    expect(await resolveBridgeCall(ctx, 'workspaceFiles/readAll', [{ workspaceRoot: '/Users/someone/project', path: 'a.bin' }]))
      .toMatchObject({ ok: true, result: { data: 'BBBB' } })
    expect(seen[1]).toEqual(['readAll', null])

    const frames: unknown[] = []
    const changesCtx = ctxFor({ changes: () => (async function* () { yield { kind: 'ready' }; yield { kind: 'change', change: { absolutePath: '/Users/someone/project/a.md', version: 'v9' } } })() })
    const outcome = await resolveBridgeStreamCall(changesCtx, 'workspaceFiles/changes', [{ workspaceRoot: '/Users/someone/project' }], (frame) => { frames.push(frame); return true })
    expect(outcome).toEqual({ ok: true, result: { frames: 2 } })
    expect(frames).toEqual([{ kind: 'ready' }, { kind: 'change', change: { absolutePath: '/Users/someone/project/a.md', version: 'v9' } }])

    // Pinned 0.2.1-rc.5 3-arg signature `(scope, path, signal)` + per-boot `fs/observed` replay.
    const frames3Arg: unknown[] = []
    const seen3Arg: Array<[unknown, unknown, boolean]> = []
    const changes3ArgCtx = ctxFor({
      changes(scope: unknown, path: unknown, signal: AbortSignal) {
        seen3Arg.push([scope, path, signal instanceof AbortSignal])
        return (async function* () { yield { kind: 'ready' } })()
      },
    })
    const observedFiles = new Map([
      ['/Users/someone/project/demo.html', { absolutePath: '/Users/someone/project/demo.html', version: 'v12' }],
      ['/Users/other/outside.html', { absolutePath: '/Users/other/outside.html', version: 'v99' }],
    ])
    const outcome3Arg = await resolveBridgeStreamCall(
      changes3ArgCtx,
      'workspaceFiles/changes',
      [{ workspaceRoot: '/Users/someone/project' }],
      (frame) => { frames3Arg.push(frame); return true },
      10,
      { observedFiles },
    )
    expect(outcome3Arg).toEqual({ ok: true, result: { frames: 2 } })
    expect(seen3Arg).toEqual([[{ sessionId: 'session-1', workspaceRoot: '/Users/someone/project' }, '.', true]])
    expect(frames3Arg).toEqual([
      { kind: 'ready' },
      { kind: 'change', change: { absolutePath: '/Users/someone/project/demo.html', version: 'v12' } },
    ])

    // No live session bound to the root: named refusal, provider never called.
    const bare = { get: (name: string) => (name === 'sessions' ? { list: () => [] } : { changes: () => (async function* () { yield { kind: 'ready' } })() }) }
    expect(await resolveBridgeStreamCall(bare, 'workspaceFiles/changes', [{ workspaceRoot: '/Users/someone/project' }], () => true))
      .toMatchObject({ ok: false, code: 'bridge-file-scope-unavailable' })
    expect(await resolveBridgeStreamCall({ get: () => undefined }, 'workspaceFiles/changes', [{ workspaceRoot: '/Users/x' }], () => true))
      .toMatchObject({ ok: false, code: 'bridge-provider-unavailable' })
  })
})

describe('the current pin session/page cursor', () => {
  it('forwards -1 and beforeSeq to the provider without losing the backwards page boundary', async () => {
    const page = vi.fn(async () => ({ records: [], hasMore: false }))
    const ctx = { get: (name: string) => (name === 'sessionController' ? { page } : undefined) }
    expect(await resolveBridgeCall(ctx, 'session/page', [{ sessionId: 'session-1', throughSeq: -1, maxMessages: 200 }]))
      .toEqual({ ok: true, result: { records: [], hasMore: false } })
    expect(await resolveBridgeCall(ctx, 'session/page', [{ sessionId: 'session-1', throughSeq: 12, beforeSeq: 5, maxMessages: 200 }]))
      .toEqual({ ok: true, result: { records: [], hasMore: false } })
    expect(page.mock.calls.map(([request]) => request)).toEqual([
      { address: { kind: 'session', sessionId: 'session-1' }, throughSeq: -1, maxMessages: 200 },
      { address: { kind: 'session', sessionId: 'session-1' }, throughSeq: 12, beforeSeq: 5, maxMessages: 200 },
    ])
  })

  it('rejects invalid page cursors and unknown fields before calling the provider', async () => {
    const page = vi.fn(async () => ({ records: [], hasMore: false }))
    const ctx = { get: (name: string) => (name === 'sessionController' ? { page } : undefined) }
    for (const request of [
      { sessionId: 'session-1', throughSeq: -2 },
      { sessionId: 'session-1', throughSeq: -0 },
      { sessionId: 'session-1', throughSeq: 3, beforeSeq: -1 },
      { sessionId: 'session-1', throughSeq: 3, beforeSeq: -0 },
      { sessionId: 'session-1', throughSeq: 3, beforeSeq: 1.5 },
      { sessionId: 'session-1', throughSeq: 3, beforeSeq: 2, extra: true },
    ]) {
      expect(await resolveBridgeCall(ctx, 'session/page', [request])).toEqual({ ok: false, code: 'bridge-payload-invalid' })
    }
    expect(page).not.toHaveBeenCalled()
  })
})

describe('the session/projections endpoint (A29)', () => {
  it('forwards the session id and crosses the exact baseline verbatim', async () => {
    const projections = vi.fn(async () => ({ kind: 'sequenced', asOfSeq: 12, values: { inbox: { 'next-turn': [], 'next-step': [] } } }))
    const ctx = { get: (name: string) => (name === 'sessionController' ? { projections } : undefined) }
    expect(await resolveBridgeCall(ctx, 'session/projections', [{ sessionId: 'session-1' }]))
      .toEqual({ ok: true, result: { kind: 'sequenced', asOfSeq: 12, values: { inbox: { 'next-turn': [], 'next-step': [] } } } })
    expect(projections).toHaveBeenCalledWith({ sessionId: 'session-1' }, expect.any(AbortSignal))
  })

  it('crosses a null not-found answer and refuses malformed payloads before the provider', async () => {
    const projections = vi.fn(async () => null)
    const ctx = { get: (name: string) => (name === 'sessionController' ? { projections } : undefined) }
    expect(await resolveBridgeCall(ctx, 'session/projections', [{ sessionId: 'session-gone' }]))
      .toEqual({ ok: true, result: null })
    for (const request of [
      { sessionId: 'session-1', extra: true },
      { sessionId: '' },
      { sessionId: 42 },
      {},
    ]) {
      expect(await resolveBridgeCall(ctx, 'session/projections', [request])).toEqual({ ok: false, code: expect.stringMatching(/^bridge-/u) })
    }
    expect(projections).toHaveBeenCalledTimes(1)
  })

  it('answers provider-unavailable when the controller lacks the method', async () => {
    const ctx = { get: (name: string) => (name === 'sessionController' ? {} : undefined) }
    expect(await resolveBridgeCall(ctx, 'session/projections', [{ sessionId: 'session-1' }]))
      .toEqual({ ok: false, code: 'bridge-provider-unavailable' })
  })
})

describe('the current pin session/durable-end checkpoint', () => {
  // Pinned 0.2.1-rc.5 exposes open+handle.read, not readFrom. These fakes mirror that face so the
  // contract test fails on the old shape (which is the whole point of replacing the source-text
  // assertion): a provider that only offers readFrom must NOT be able to credit a turn end.
  const turnEnd = (endSeq: number, kind = 'completed') =>
    ({ type: 'turn/end', seq: endSeq, data: { turn: 1, reason: { kind } } })
  const handleFor = (endSeq: number, overrides: { readonly id?: string, readonly kind?: string } = {}) => {
    const read = vi.fn(async () => ({ events: [turnEnd(endSeq, overrides.kind)] }))
    const close = vi.fn(async () => undefined)
    return { id: overrides.id ?? 'session-1', read, close }
  }
  const ctxFor = (provider: unknown) => ({ get: (name: string) => name === 'sessionPersistence' ? provider : undefined })

  it('never credits a live-only completed turn before the exact end is present in storage', async () => {
    const read = vi.fn(async () => ({ events: [] }))
    const close = vi.fn(async () => undefined)
    const open = vi.fn(async () => ({ id: 'session-1', read, close }))
    expect(await resolveBridgeCall(ctxFor({ open }), 'session/durable-end', [
      { sessionId: 'session-1', endSeq: 12, endKind: 'completed' },
    ])).toEqual({ ok: false, code: 'bridge-session-not-durable' })
    expect(open).toHaveBeenCalledWith('session-1', 'read', { signal: expect.any(AbortSignal) })
    expect(read).toHaveBeenCalledWith(12, 1, { signal: expect.any(AbortSignal) })
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('returns only a boolean proof after the matching persisted turn/end', async () => {
    const handle = handleFor(12)
    const open = vi.fn(async () => handle)
    expect(await resolveBridgeCall(ctxFor({ open }), 'session/durable-end', [
      { sessionId: 'session-1', endSeq: 12, endKind: 'completed' },
    ])).toEqual({ ok: true, result: { persisted: true } })
    expect(handle.read).toHaveBeenCalledWith(12, 1, { signal: expect.any(AbortSignal) })
    expect(handle.close).toHaveBeenCalledTimes(1)
  })

  it('refuses a mismatched edge, a foreign session handle, an absent provider, and unbounded inputs', async () => {
    const wrongEdge = handleFor(11)
    const ctx = ctxFor({ open: vi.fn(async () => wrongEdge) })
    const payload = { sessionId: 'session-1', endSeq: 12, endKind: 'completed' }
    expect(await resolveBridgeCall(ctx, 'session/durable-end', [payload])).toEqual({ ok: false, code: 'bridge-session-not-durable' })

    // A handle opened for another session is refused before any read.
    const foreign = handleFor(12, { id: 'session-2' })
    expect(await resolveBridgeCall(ctxFor({ open: vi.fn(async () => foreign) }), 'session/durable-end', [payload]))
      .toEqual({ ok: false, code: 'bridge-session-not-durable' })
    expect(foreign.read).not.toHaveBeenCalled()

    // A kind that does not match the requested endKind is not durable.
    expect(await resolveBridgeCall(ctxFor({ open: vi.fn(async () => handleFor(12, { kind: 'aborted' })) }), 'session/durable-end', [payload]))
      .toEqual({ ok: false, code: 'bridge-session-not-durable' })

    // A provider with only the (nonexistent) readFrom face is unavailable, not credited.
    expect(await resolveBridgeCall(ctxFor({ readFrom: vi.fn() }), 'session/durable-end', [payload]))
      .toEqual({ ok: false, code: 'bridge-provider-unavailable' })
    expect(await resolveBridgeCall({ get: () => undefined }, 'session/durable-end', [payload]))
      .toEqual({ ok: false, code: 'bridge-provider-unavailable' })

    // open throwing (NotFoundError shape) is not-durable, never a crash.
    expect(await resolveBridgeCall(ctxFor({ open: vi.fn(async () => { throw new Error('not found') }) }), 'session/durable-end', [payload]))
      .toEqual({ ok: false, code: 'bridge-session-not-durable' })

    for (const candidate of [
      { ...payload, endSeq: -1 },
      { ...payload, endSeq: 12.5 },
      { ...payload, endKind: 'unexpected' },
      { ...payload, extra: 'moved' },
    ]) {
      expect(await resolveBridgeCall(ctx, 'session/durable-end', [candidate])).toEqual({ ok: false, code: 'bridge-payload-invalid' })
    }
  })
})

describe('the command pairing id and its durable command/done proof (ADR-0576)', () => {
  const doneAt = (seq: number, commandId: string, kind = 'success') =>
    ({ type: 'command/done', seq, data: { commandId, kind, text: 'ok' } })
  const handleWith = (event: unknown, id = 'session-1') => ({
    id,
    read: vi.fn(async () => ({ events: event === undefined ? [] : [event] })),
    close: vi.fn(async () => undefined),
  })
  const persistenceCtx = (provider: unknown) => ({ get: (name: string) => name === 'sessionPersistence' ? provider : undefined })
  const payload = { sessionId: 'session-1', seq: 7, commandId: 'cmd-1' }

  it('carries the executor pairing id on commands/execute and never clips it', async () => {
    const execute = vi.fn(async () => ({ commandId: 'cmd-1', result: { kind: 'success', text: 'switched' } }))
    const ctx = { get: (name: string) => name === 'commands' ? { execute } : name === 'agents' ? { get: () => ({ id: 'agent' }) } : undefined }
    expect(await resolveBridgeCall(ctx, 'commands/execute', [{ sessionId: 'session-1', line: '/permission read-only' }]))
      .toEqual({ ok: true, result: { kind: 'success', text: 'switched', commandId: 'cmd-1' } })
    execute.mockResolvedValueOnce({ commandId: ` ${'x'.repeat(300)}`, result: { kind: 'success', text: 'switched' } })
    expect(await resolveBridgeCall(ctx, 'commands/execute', [{ sessionId: 'session-1', line: '/permission read-only' }]))
      .toEqual({ ok: true, result: { kind: 'success', text: 'switched' } })
  })

  it('credits only the stored command/done with the same seq and pairing id', async () => {
    const stored = handleWith(doneAt(7, 'cmd-1', 'error'))
    expect(await resolveBridgeCall(persistenceCtx({ open: vi.fn(async () => stored) }), 'session/durable-command', [payload]))
      .toEqual({ ok: true, result: { persisted: true, kind: 'error' } })
    expect(stored.read).toHaveBeenCalledWith(7, 1, { signal: expect.any(AbortSignal) })
    expect(stored.close).toHaveBeenCalledTimes(1)
  })

  it('refuses a live-only record, another pairing id, another event type, a foreign handle and malformed input', async () => {
    for (const handle of [handleWith(undefined), handleWith(doneAt(7, 'cmd-2')), handleWith({ type: 'turn/end', seq: 7, data: { commandId: 'cmd-1', kind: 'success' } }), handleWith(doneAt(7, 'cmd-1'), 'session-2'), handleWith(doneAt(7, 'cmd-1', 'pending'))]) {
      expect(await resolveBridgeCall(persistenceCtx({ open: vi.fn(async () => handle) }), 'session/durable-command', [payload]))
        .toEqual({ ok: false, code: 'bridge-session-not-durable' })
    }
    expect(await resolveBridgeCall({ get: () => undefined }, 'session/durable-command', [payload]))
      .toEqual({ ok: false, code: 'bridge-provider-unavailable' })
    for (const candidate of [{ ...payload, seq: -1 }, { ...payload, seq: 1.5 }, { ...payload, commandId: '' }, { ...payload, extra: 1 }]) {
      expect(await resolveBridgeCall(persistenceCtx({ open: vi.fn() }), 'session/durable-command', [candidate]))
        .toEqual({ ok: false, code: 'bridge-payload-invalid' })
    }
  })
})

describe('the session search endpoint (ticket 021 / BR-05 pagination)', () => {
  const searchHit = (id: string, snippet: string) => ({ header: { id, cwd: '/work' }, bestMatch: { sessionId: id, surface: 'current', type: 'assistant/message', snippet } })
  function harness(options: { readonly nextCursor?: string, readonly fail?: Error } = {}) {
    const seen: Array<Record<string, unknown>> = []
    const engine = {
      listSessions: async () => [
        { header: { id: 's-1', cwd: '/work' } },
        { header: { id: 's-hidden' } },
        { header: { id: 's-denied', cwd: '/work' } },
      ],
      searchSessions: async (input: Record<string, unknown>) => {
        seen.push(input)
        if (options.fail !== undefined) throw options.fail
        return { items: [searchHit('s-1', 'x'.repeat(300)), searchHit('s-hidden', 'hidden'), searchHit('s-denied', 'denied')],
          ...(options.nextCursor === undefined ? {} : { nextCursor: options.nextCursor }) }
      },
    }
    const access = { allows: (input: { readonly id: string }) => input.id !== 's-denied' }
    const ctx = { get: (name: string) => name === 'sessionQuery' ? engine : name === 'remoteAccess' ? access : undefined }
    return { ctx, seen }
  }

  it('pages by the provider cursor and keeps visibility, access and snippet bounds', async () => {
    const { ctx, seen } = harness({ nextCursor: 'c-next' })
    expect(await resolveBridgeCall(ctx, 'session/search', [{ query: '  订单 ', limit: 5, cursor: 'c-1' }]))
      .toEqual({ ok: true, result: { items: [{ sessionId: 's-1', snippet: 'x'.repeat(240) }], hasMore: true, nextCursor: 'c-next' } })
    expect(seen[0]).toMatchObject({ query: '订单', limit: 5, cursor: 'c-1' })
    expect(seen[0]?.eventFilters).toEqual([
      { kind: 'type', values: ['user/message', 'assistant/message'] },
      { kind: 'surface', values: ['current'] },
    ])
    const first = harness()
    expect(await resolveBridgeCall(first.ctx, 'session/search', [{ query: '订单' }]))
      .toEqual({ ok: true, result: { items: [{ sessionId: 's-1', snippet: 'x'.repeat(240) }], hasMore: false } })
    expect(first.seen[0]).toMatchObject({ query: '订单', limit: 20 })
    expect(first.seen[0]).not.toHaveProperty('cursor')
  })

  it('keeps the missing engine and missing access named, and reports a stale cursor', async () => {
    expect(await resolveBridgeCall({ get: () => undefined }, 'session/search', [{ query: '订单' }]))
      .toEqual({ ok: false, code: 'bridge-search-unavailable' })
    const noAccess = { get: (name: string) => name === 'sessionQuery' ? { listSessions: async () => [], searchSessions: async () => ({ items: [] }) } : undefined }
    expect(await resolveBridgeCall(noAccess, 'session/search', [{ query: '订单' }]))
      .toEqual({ ok: false, code: 'bridge-provider-unavailable' })
    const stale = harness({ fail: Object.assign(new Error('stale'), { code: 'SESSION_QUERY_STALE_CURSOR' }) })
    expect(await resolveBridgeCall(stale.ctx, 'session/search', [{ query: '订单', cursor: 'old' }]))
      .toEqual({ ok: false, code: 'bridge-search-cursor-stale' })
  })

  it('enforces query and pagination bounds before any provider call', async () => {
    const { ctx, seen } = harness()
    for (const query of ['', '   ', 'x'.repeat(501), 'a\u0000b']) {
      expect(await resolveBridgeCall(ctx, 'session/search', [{ query }])).toEqual({ ok: false, code: 'bridge-search-query-rejected' })
    }
    for (const candidate of [
      { query: '订单', extra: 1 }, { query: '订单', cursor: '' }, { query: '订单', cursor: 7 },
      { query: '订单', limit: 0 }, { query: '订单', limit: 51 }, { query: '订单', limit: 1.5 },
    ]) {
      expect(await resolveBridgeCall(ctx, 'session/search', [candidate])).toEqual({ ok: false, code: 'bridge-payload-invalid' })
    }
    expect(seen).toHaveLength(0)
  })
})

describe('the session fork endpoint (ticket 024)', () => {
  it('forwards the source (and only a valid anchor), and keeps fork-unavailable named', async () => {
    const seen: unknown[] = []
    const ctx = { get: (name: string) => (name === 'sessionController' ? { fork: async (input: unknown) => { seen.push(input); return { sessionId: 'session-child-1' } } } : undefined) }
    expect(await resolveBridgeCall(ctx, 'session/fork', [{ sessionId: 'session-main' }])).toEqual({ ok: true, result: { sessionId: 'session-child-1' } })
    expect(seen).toEqual([{ sessionId: 'session-main' }])
    expect(await resolveBridgeCall(ctx, 'session/fork', [{ sessionId: 'session-main', atSeq: 7 }])).toMatchObject({ ok: true })
    expect(seen[1]).toEqual({ sessionId: 'session-main', atSeq: 7 })
    expect(await resolveBridgeCall(ctx, 'session/fork', [{ sessionId: 'session-main', atSeq: -1 }])).toEqual({ ok: false, code: 'bridge-payload-invalid' })
    expect(await resolveBridgeCall(ctx, 'session/fork', [{ sessionId: 'x'.repeat(257) }])).toMatchObject({ ok: false, code: 'bridge-workspace-ref-invalid' })
    expect(await resolveBridgeCall({ get: () => undefined }, 'session/fork', [{ sessionId: 'session-main' }])).toMatchObject({ ok: false, code: 'bridge-provider-unavailable' })
    const noTurn = { get: (name: string) => (name === 'sessionController' ? { fork: async () => { throw Object.assign(new Error('none'), { isDSHRemoteError: true, code: 'session/fork-unavailable' }) } } : undefined) }
    expect(await resolveBridgeCall(noTurn, 'session/fork', [{ sessionId: 'session-main' }])).toEqual({ ok: false, code: 'bridge-fork-unavailable' })
  })

  it('passes turnWindow covering the newest 12 turns to session/follow so the transcript orders recent history (TB-03)', async () => {
    const seen: unknown[] = []
    const follow = (input: unknown) => {
      seen.push(input)
      return (async function* () {
        yield { type: 'snapshot', header: {}, cursor: 1, records: [], hasMore: false, projections: {} }
      })()
    }
    const ctx = { get: (name: string) => (name === 'sessionController' ? { follow } : undefined) }
    const frames: unknown[] = []
    const outcome = await resolveBridgeStreamCall(ctx, 'session/follow', [{ sessionId: 'session-1' }], (frame) => {
      frames.push(frame)
      return true
    }, 10)
    expect(outcome).toEqual({ ok: true, result: { frames: 1 } })
    expect(seen).toEqual([{
      address: { kind: 'session', sessionId: 'session-1' },
      assistantStream: true,
      turnWindow: { minMessages: 1, minTurns: 12 },
    }])
  })

  it('exempts assistant-stream deltas from MAX_BRIDGE_STREAM_FRAMES and accepts optional assistantStream boolean (P0-1)', async () => {
    const seen: unknown[] = []
    const followDeltas = (input: unknown) => {
      seen.push(input)
      return (async function* () {
        yield { type: 'snapshot', header: {}, cursor: 1, records: [], hasMore: false, projections: {} }
        for (let i = 0; i < 300; i += 1) {
          yield { type: 'assistant-stream', index: i, chunk: { type: 'text-delta', text: 'a' } }
        }
      })()
    }
    const ctxDeltas = { get: (name: string) => (name === 'sessionController' ? { follow: followDeltas } : undefined) }
    const deltaOutcome = await resolveBridgeStreamCall(ctxDeltas, 'session/follow', [{ sessionId: 'session-1' }], () => true, 10)
    expect(deltaOutcome).toEqual({ ok: true, result: { frames: 301 } })

    const explicitOff = await resolveBridgeStreamCall(ctxDeltas, 'session/follow', [{ sessionId: 'session-1', assistantStream: false }], () => true, 10)
    expect(explicitOff).toEqual({ ok: true, result: { frames: 301 } })
    expect(seen[1]).toMatchObject({ assistantStream: false })

    const badFlag = await resolveBridgeStreamCall(ctxDeltas, 'session/follow', [{ sessionId: 'session-1', assistantStream: 'no' }], () => true, 10)
    expect(badFlag).toEqual({ ok: false, code: 'bridge-payload-invalid' })

    const followDurableOverflow = () => (async function* () {
      for (let i = 0; i < 257; i += 1) {
        yield { type: 'event', event: { type: 'turn/start', seq: i + 1, time: 1, data: { turn: 1 } } }
      }
    })()
    const ctxOverflow = { get: (name: string) => (name === 'sessionController' ? { follow: followDurableOverflow } : undefined) }
    expect(await resolveBridgeStreamCall(ctxOverflow, 'session/follow', [{ sessionId: 'session-1' }], () => true, 10))
      .toEqual({ ok: false, code: 'bridge-stream-overflow' })
  })
})

describe('CR-SB-002 session/create agentPreset binding', () => {
  it('forwards valid AGT and MGT-001..003 agentPreset to sessions.create and refuses unknown presets with named codes (ADR-0586 D2)', async () => {
    const seen: unknown[] = []
    const ctx = {
      get: (name: string) =>
        name === 'sessionController'
          ? {
              create: async (input: { readonly cwd: string, readonly agentPreset?: string }) => {
                seen.push(input)
                return { sessionId: 'session-agt-1', ...(input.agentPreset ? { agentPreset: input.agentPreset } : {}) }
              },
            }
          : undefined,
    }

    for (const preset of ['agt-001', 'agt-008', 'agt-005', 'agt-045', 'mgt-001', 'mgt-002', 'mgt-003']) {
      const res = await resolveBridgeCall(ctx, 'session/create', [{ cwd: '/workspace/matter-1', agentPreset: preset }])
      expect(res).toEqual({ ok: true, result: { sessionId: 'session-agt-1', agentPreset: preset } })
    }
    expect(seen).toHaveLength(7)
    expect(seen[0]).toEqual({ cwd: '/workspace/matter-1', agentPreset: 'agt-001' })
    expect(seen[4]).toEqual({ cwd: '/workspace/matter-1', agentPreset: 'mgt-001' })

    // Without agentPreset: backward-compatible
    expect(await resolveBridgeCall(ctx, 'session/create', [{ cwd: '/workspace/matter-1' }])).toEqual({
      ok: true,
      result: { sessionId: 'session-agt-1' },
    })

    // Unknown MGT or AGT preset -> named refusal, never silently falls back to standard
    for (const unknownPreset of ['mgt-004', 'mgt-999', 'agt-999']) {
      expect(await resolveBridgeCall(ctx, 'session/create', [{ cwd: '/workspace/matter-1', agentPreset: unknownPreset }])).toEqual({
        ok: false,
        code: 'bridge-agent-preset-unknown',
      })
    }

    // Invalid ref shape -> named refusal
    expect(await resolveBridgeCall(ctx, 'session/create', [{ cwd: '/workspace/matter-1', agentPreset: '' }])).toEqual({
      ok: false,
      code: 'bridge-agent-preset-invalid',
    })

    // Remote provider error mapping
    const remoteErrCtx = (code: string) => ({
      get: (name: string) =>
        name === 'sessionController'
          ? {
              create: async () => {
                throw Object.assign(new Error(code), { isDSHRemoteError: true, code })
              },
            }
          : undefined,
    })
    expect(await resolveBridgeCall(remoteErrCtx('agent-preset/not-found'), 'session/create', [{ cwd: '/w', agentPreset: 'agt-001' }])).toEqual({
      ok: false,
      code: 'bridge-agent-preset-unknown',
    })
    expect(await resolveBridgeCall(remoteErrCtx('agent-preset/invalid'), 'session/create', [{ cwd: '/w', agentPreset: 'agt-001' }])).toEqual({
      ok: false,
      code: 'bridge-agent-preset-unmountable',
    })
  })

  it('performs real minimal /chat/completions and /v1/messages inference probes on modelConfig/test without leaking keys', async () => {
    const fetchCalls: Array<{ readonly url: string; readonly headers: Record<string, string>; readonly body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init?: RequestInit) => {
      const urlStr = String(url)
      const headers = (init?.headers ?? {}) as Record<string, string>
      fetchCalls.push({ url: urlStr, headers, body: JSON.parse(String(init?.body ?? '{}')) })
      if (headers.authorization === 'Bearer sk-bad-deepseek-key') {
        return new Response(JSON.stringify({ error: { message: 'invalid api key' } }), { status: 401 })
      }
      return new Response(JSON.stringify({ id: 'cmpl-1', model: urlStr.includes('/messages') ? 'claude-sonnet-4-20250514' : 'deepseek-flash', choices: [{ index: 0 }] }), { status: 200 })
    }))

    try {
      let currentKey = 'sk-valid-deepseek-key-1234'
      const deepseekCtx = {
        get: (name: string) => {
          if (name === 'settingsController') return { describe: () => ({ namespaces: [{ ns: 'llm-pi-ai', revision: 7, value: { providers: {} } }] }) }
          if (name === 'credentials') {
            return {
              describe: async () => ({ configured: true, source: 'file', writable: true }),
              resolve: async () => ({ value: currentKey, source: 'file' }),
            }
          }
          return undefined
        },
      }
      const okOutcome = await resolveBridgeCall(deepseekCtx, 'modelConfig/test', [{ route: 'deepseek-official' }])
      expect(okOutcome).toMatchObject({ ok: true, result: { state: 'ok', host: 'api.deepseek.com', modelIds: ['deepseek-flash'], credentialConfigured: true, revision: 7 } })
      expect(JSON.stringify(okOutcome)).not.toContain(currentKey)
      expect(fetchCalls[0]).toMatchObject({
        url: 'https://api.deepseek.com/chat/completions',
        headers: { authorization: `Bearer ${currentKey}` },
        body: { model: 'deepseek-flash', max_tokens: 1, stream: false },
      })

      currentKey = 'sk-bad-deepseek-key'
      const failOutcome = await resolveBridgeCall(deepseekCtx, 'modelConfig/test', [{ route: 'deepseek-official' }])
      expect(failOutcome).toMatchObject({ ok: true, result: { state: 'failed', host: 'api.deepseek.com', credentialConfigured: true } })

      // Custom Anthropic route when /models is unsupported falls back cleanly to POST /v1/messages
      const anthropicController = {
        describe: () => ({
          namespaces: [{
            ns: 'llm-pi-ai',
            revision: 9,
            value: {
              providers: {
                'claude-relay': {
                  api: 'anthropic-messages',
                  baseURL: 'https://relay.example.test',
                  apiKeyEnv: 'CLAUDE_RELAY_KEY',
                  models: [{ id: 'claude-sonnet-4-20250514' }],
                },
              },
            },
          }],
        }),
      }
      const anthropicCtx = {
        get: (name: string) => {
          if (name === 'settingsController') return anthropicController
          if (name === 'llm') return { discoverModels: async () => { throw { code: 'DISCOVERY_UNSUPPORTED' } } }
          if (name === 'credentials') {
            return {
              describe: async () => ({ configured: true }),
              resolve: async () => ({ value: 'sk-ant-valid-1234', source: 'file' }),
            }
          }
          return undefined
        },
      }
      const antOutcome = await resolveBridgeCall(anthropicCtx, 'modelConfig/test', [{ route: 'claude-relay' }])
      expect(antOutcome).toMatchObject({ ok: true, result: { state: 'ok', host: 'relay.example.test', modelIds: ['claude-sonnet-4-20250514'], revision: 9 } })
      expect(fetchCalls[2]).toMatchObject({
        url: 'https://relay.example.test/v1/messages',
        headers: { 'x-api-key': 'sk-ant-valid-1234', 'anthropic-version': '2023-06-01' },
        body: { model: 'claude-sonnet-4-20250514', max_tokens: 1 },
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
