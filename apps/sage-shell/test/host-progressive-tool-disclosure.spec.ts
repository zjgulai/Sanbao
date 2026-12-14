import { describe, expect, it } from 'vitest'

import {
  createProgressiveToolDisclosureRegistry,
  evaluateProgressiveToolAccess,
  installProgressiveToolDisclosure,
  type ProgressiveToolDisclosureHostContext,
} from '../src/host/progressive-tool-disclosure.js'

describe('Group B1: Host progressive MCP tool disclosure & skill unlock', () => {
  it('always allows core non-MCP tools and built-in Sage MCP operators while isolating out-of-seat connectors', () => {
    const restrictedSeat = {
      presetId: 'agt-002',
      allowedMcpServers: ['kb-agent-qa'],
    }

    expect(evaluateProgressiveToolAccess('read', restrictedSeat).allowed).toBe(true)
    expect(evaluateProgressiveToolAccess('mcp__sage_commerce_operators__commerce_margin_calc', restrictedSeat).allowed).toBe(true)
    expect(evaluateProgressiveToolAccess('mcp__sage_knowledge_recall__sage_knowledge_recall', restrictedSeat).allowed).toBe(true)
    expect(evaluateProgressiveToolAccess('mcp__kb_agent_qa__kb_search', restrictedSeat).allowed).toBe(true)

    const denied = evaluateProgressiveToolAccess('mcp__shopify_admin__create_order', restrictedSeat)
    expect(denied.allowed).toBe(false)
    if (!denied.allowed) {
      expect(denied.reason).toContain('agt-002')
      expect(denied.displayReason.zh).toContain('shopify_admin')
    }
  })

  it('installs tools/pre-execute guard, denies out-of-seat MCP before prompting, and unlocks on skill invocation', async () => {
    let listener!: (
      exec: { readonly name?: unknown; readonly sessionId?: unknown; readonly arguments?: unknown },
      next: () => Promise<{ readonly kind: string }>,
    ) => Promise<{ readonly kind: string; readonly reason?: string }>

    const fakeCtx: ProgressiveToolDisclosureHostContext = {
      on(_name, fn) {
        listener = fn
      },
    }
    const registry = createProgressiveToolDisclosureRegistry()
    installProgressiveToolDisclosure(fakeCtx, registry)
    registry.bindSessionSeat('s-1', { presetId: 'agt-021', allowedMcpServers: ['amazon-sp'] })

    let nextCalled = 0
    const nextAllow = async () => {
      nextCalled += 1
      return { kind: 'allow' }
    }

    const blocked = await listener({ name: 'mcp__shopify_admin__list_orders', sessionId: 's-1' }, nextAllow)
    expect(blocked.kind).toBe('deny')
    expect(nextCalled).toBe(0)

    // Invoke skill to dynamically unlock shopify-admin in-session.
    const unlockedBySkill = await listener({
      name: 'skill',
      sessionId: 's-1',
      arguments: { name: 'cross-border-shopify-audit', mcpServer: 'shopify-admin' },
    }, nextAllow)
    expect(unlockedBySkill.kind).toBe('allow')
    expect(nextCalled).toBe(1)

    const nowAllowed = await listener({ name: 'mcp__shopify_admin__list_orders', sessionId: 's-1' }, nextAllow)
    expect(nowAllowed.kind).toBe('allow')
    expect(nextCalled).toBe(2)

    // Unconfigured sessions pass through transparently.
    const unbound = await listener({ name: 'mcp__github__list_issues', sessionId: 's-unbound' }, nextAllow)
    expect(unbound.kind).toBe('allow')
  })
})
