import { classifyMcpToolClass } from '../base/mcp-tool-classifier.js'
import { isRecord } from '../base/record.js'

/** Bounded callId-keyed taint marks written by `tools/pre-execute` and read by the approval relay. */
export interface ApprovalTurnTaintRegistry {
  mark(callKey: string, tainted: boolean): void
  isTainted(callKey: string): boolean
}

export function createApprovalTurnTaintRegistry(maxEntries = 256): ApprovalTurnTaintRegistry {
  const marks = new Map<string, boolean>()
  return {
    mark(callKey, tainted) {
      marks.delete(callKey)
      marks.set(callKey, tainted)
      while (marks.size > maxEntries) {
        const oldest = marks.keys().next().value
        if (oldest === undefined) break
        marks.delete(oldest)
      }
    },
    isTainted(callKey) {
      return marks.get(callKey) === true
    },
  }
}

/** DEF-MCP-01: MCP write tools need a per-call user decision. The base's `tools/pre-execute`
 *  waterfall is the only ask seam that covers every registered tool, and MCP tools register in
 *  the same `ctx.tools` registry. This module adds the asker Sage never had; the answerer is the
 *  existing approval relay. It runs first and delegates with `next()` so a downstream deny/ask/
 *  cancel still wins — only a downstream allow is upgraded to ask for an MCP write. */
type Decision = { readonly kind: string }

export interface McpToolApprovalHostContext {
  on(
    name: 'tools/pre-execute',
    listener: (exec: { readonly name?: unknown, readonly agent?: unknown, readonly callId?: unknown, readonly rootCallId?: unknown }, next: () => Promise<Decision>) => Promise<Decision>,
    options?: { readonly prepend?: boolean },
  ): unknown
  get?(name: string): unknown
}

export function installMcpToolApproval(
  ctx: McpToolApprovalHostContext,
  options?: { readonly taintRegistry?: ApprovalTurnTaintRegistry },
): void {
  ctx.on('tools/pre-execute', async (exec, next) => {
    const decision = await next()
    if (decision.kind !== 'allow') return decision
    const name = typeof exec.name === 'string' ? exec.name : ''
    if (!name.startsWith('mcp__') || classifyMcpToolClass(name) !== 'write') return decision
    if (options?.taintRegistry !== undefined && isRecord(exec.agent) && typeof exec.agent.id === 'string' && exec.agent.id !== '') {
      const callId = typeof exec.callId === 'string' && exec.callId !== '' ? exec.callId : null
      const rootCallId = typeof exec.rootCallId === 'string' && exec.rootCallId !== '' ? exec.rootCallId : callId
      if (callId !== null && rootCallId !== null) {
        const governance = ctx.get?.('sageMcpGovernanceBridge') as { isTurnTainted?: (sessionId: string, turnId: string) => boolean } | undefined
        const tainted = typeof governance?.isTurnTainted === 'function' && governance.isTurnTainted(exec.agent.id, rootCallId) === true
        options.taintRegistry.mark(`${exec.agent.id}:${callId}`, tainted)
      }
    }
    const reason = `外部连接器写操作需要确认：${name}`
    return {
      kind: 'ask',
      reason,
      displayReason: { en: `External connector write requires approval: ${name}`, zh: reason },
    }
  }, { prepend: true })
}
