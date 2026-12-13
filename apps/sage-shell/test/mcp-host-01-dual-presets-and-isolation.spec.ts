import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createMcpGovernanceBridge, type McpClientPort } from '../src/host/mcp-governance-bridge.js'
import { ENTERPRISE_CONNECTOR_PRESETS, createConnectorRegistry } from '../src/main/extensions/connector-registry.js'
import { createConnectorSecretVault } from '../src/main/extensions/connector-secret-vault.js'
import type { SafeStorageCipherPort } from '../src/main/authority/token-vault-persistence.js'
import { MCP_PRESET_TEMPLATES } from '../src/product/app/desktop/extensions/mcp-preset-templates.js'

const tempDirs: string[] = []
function makeTempDir(prefix: string): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

function makeAesCipher(): SafeStorageCipherPort {
  const key = randomBytes(32)
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plainText) => {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), encrypted])
    },
    decryptString: (payload) => {
      const iv = payload.subarray(0, 12)
      const tag = payload.subarray(12, 28)
      const data = payload.subarray(28)
      const decipher = createDecipheriv('aes-256-gcm', key, iv)
      decipher.setAuthTag(tag)
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
    },
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

describe('MCP-HOST-01/02: Dual enterprise presets isolation & multi-product zero-collision tool routing', () => {
  it('isolates ad_growth (https://aigc.sagegogo.com/mcp) from existing ad_kb (https://ad.sagegogo.com/mcp/) in presets and registry', () => {
    expect(ENTERPRISE_CONNECTOR_PRESETS.ad_kb.canonicalUrl).toBe('https://ad.sagegogo.com/mcp/')
    expect(ENTERPRISE_CONNECTOR_PRESETS.ad_growth.canonicalUrl).toBe('https://aigc.sagegogo.com/mcp')

    const uiAdKb = MCP_PRESET_TEMPLATES.find((p) => p.id === 'kb-agent-qa-prod')
    const uiAdGrowth = MCP_PRESET_TEMPLATES.find((p) => p.id === 'ad-growth')
    expect(uiAdKb?.draft.url).toBe('https://ad.sagegogo.com/mcp/')
    expect(uiAdGrowth?.draft.url).toBe('https://aigc.sagegogo.com/mcp')
    expect(uiAdKb?.draft.headers[0]?.credentialRef).not.toBe(uiAdGrowth?.draft.headers[0]?.credentialRef)

    const sageRoot = makeTempDir('sage-dual-preset-')
    const vault = createConnectorSecretVault({ sageRoot, cipher: makeAesCipher() })
    const registry = createConnectorRegistry({ sageRoot, vault })

    const r1 = registry.installPreset('ad_kb', { token: 'token_kb_only_111' })
    const r2 = registry.installPreset('ad_growth', {
      token: 'token_growth_only_222',
      toolsets: ['core', 'meta_ops', 'creative_compliance'],
    })
    expect(r1.ok).toBe(true)
    expect(r2.ok).toBe(true)

    const recKb = registry.getRecord('ad_kb')!
    const recGrowth = registry.getRecord('ad_growth')!
    expect(recKb.url).toBe('https://ad.sagegogo.com/mcp/')
    expect(recGrowth.url).toBe('https://aigc.sagegogo.com/mcp')
    expect(recGrowth.sage.toolsets).toEqual(['core', 'meta_ops', 'creative_compliance'])

    expect(vault.resolveRecordSecrets(recKb).headers.Authorization).toBe('Bearer token_kb_only_111')
    expect(vault.resolveRecordSecrets(recGrowth).headers.Authorization).toBe('Bearer token_growth_only_222')

    const conflict = registry.upsertConnector('ad-growth-alias', {
      url: 'https://other.sagegogo.com/mcp',
      sage: { productSlug: 'ad_growth' },
    })
    expect(conflict.ok).toBe(false)
    if (!conflict.ok) expect(conflict.code).toBe('connector-slug-conflict')
  })

  it('routes colliding raw tool names across ad_growth, ad_kb, and scm_cost with zero overwrite and enforces allowedTools/blockedTools', async () => {
    const sageRoot = makeTempDir('sage-multi-route-')
    const bridge = createMcpGovernanceBridge({ sageRoot })

    const mkClient = (tag: string): McpClientPort => ({
      listTools: async () => [
        {
          name: 'get_runtime_config',
          description: `Get runtime config for ${tag}`,
          annotations: { readOnlyHint: true },
        },
        {
          name: 'calibrate_tcpl_three_step_tool',
          description: `Calibrate tool on ${tag}`,
          annotations: { readOnlyHint: true },
        },
        {
          name: 'dangerous_admin_reset',
          description: 'Blocked',
          annotations: { destructiveHint: true },
        },
      ],
      callTool: async (name) => ({
        content: [{ type: 'text', text: JSON.stringify({ product: tag, rawTool: name }) }],
      }),
    })

    await bridge.registerConnector({
      productSlug: 'ad_growth',
      tier: 'L1-EMG',
      client: mkClient('AD_GROWTH'),
      blockedTools: ['dangerous_admin_reset'],
    })
    await bridge.registerConnector({
      productSlug: 'ad_kb',
      tier: 'L1-EMG',
      client: mkClient('AD_KB'),
      allowedTools: ['get_runtime_config'],
    })
    await bridge.registerConnector({
      productSlug: 'scm_cost',
      tier: 'L0-UNIVERSAL',
      client: mkClient('SCM_COST'),
      allowedTools: ['get_runtime_config'],
    })

    const toolNames = bridge.listTools().map((t) => t.namespacedName)
    expect(toolNames).toEqual([
      'ad_growth__calibrate_tcpl_three_step_tool',
      'ad_growth__get_runtime_config',
      'ad_kb__get_runtime_config',
      'scm_cost__get_runtime_config',
    ])
    expect(bridge.getTool('ad_growth__dangerous_admin_reset')).toBeUndefined()

    const callGrowth = await bridge.invokeTool({
      namespacedName: 'ad_growth__get_runtime_config',
      args: {},
      matterId: 'm-1',
      sessionId: 's-1',
      turnId: 't-1',
    })
    const callKb = await bridge.invokeTool({
      namespacedName: 'ad_kb__get_runtime_config',
      args: {},
      matterId: 'm-1',
      sessionId: 's-1',
      turnId: 't-1',
    })
    const callScm = await bridge.invokeTool({
      namespacedName: 'scm_cost__get_runtime_config',
      args: {},
      matterId: 'm-1',
      sessionId: 's-1',
      turnId: 't-1',
    })

    expect(JSON.parse(callGrowth.modelText)).toEqual({ product: 'AD_GROWTH', rawTool: 'get_runtime_config' })
    expect(JSON.parse(callKb.modelText)).toEqual({ product: 'AD_KB', rawTool: 'get_runtime_config' })
    expect(JSON.parse(callScm.modelText)).toEqual({ product: 'SCM_COST', rawTool: 'get_runtime_config' })
  })
})
