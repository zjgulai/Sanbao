import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { classifyMcpToolClass } from '../src/base/mcp-tool-classifier.js'
import {
  MAX_SINGLE_KB_PROTOCOL_CHARS,
  MAX_TOTAL_KB_PROTOCOL_CHARS,
  UNBOUND_MCP_ISOLATION_LINE,
  formatProtocolBlock,
  formatProtocolBundle,
  getDefaultKbProtocolTemplate,
} from '../src/product/experts/expert-kb-protocol.js'

interface RecommendationSeat {
  readonly expertId: string
  readonly role: 'primary' | 'secondary'
  readonly rationale: string
}

interface RecommendationServer {
  readonly serverName: string
  readonly mcpNamespacePrefix: string
  readonly displayName: string
  readonly unavailableFallbackText: string
  readonly seats: readonly RecommendationSeat[]
}

interface ExpertKbRecommendationsFile {
  readonly schemaVersion: string
  readonly recommendations: readonly RecommendationServer[]
}

interface ExpertRegistryFile {
  readonly experts?: readonly { readonly id: string }[]
  readonly roles?: readonly { readonly id?: string; readonly seat_id?: string }[]
  readonly source_snapshot?: { readonly files?: Readonly<Record<string, string>> }
}

const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)))

function readRegistryExpertIds(): Set<string> {
  const raw = readFileSync(resolve(repoRoot, 'assets/experts/expert-registry.json'), 'utf8')
  const parsed = JSON.parse(raw) as ExpertRegistryFile
  const ids = new Set<string>()
  for (const exp of parsed.experts ?? []) {
    if (typeof exp.id === 'string') ids.add(exp.id)
  }
  if (ids.size === 0) {
    // Also support seat-runtime-registry if registry stores snapshots separately
    const srRaw = readFileSync(resolve(repoRoot, 'assets/experts/pilot/seat-runtime-registry.json'), 'utf8')
    const srParsed = JSON.parse(srRaw) as { readonly seats?: readonly { readonly seat_id: string }[] }
    for (const seat of srParsed.seats ?? []) {
      ids.add(seat.seat_id)
    }
  }
  return ids
}

describe('expert-kb-recommendations matrix', () => {
  it('validates all 28 recommended seat mappings across 3 business MCPs against the 53-seat expert registry with zero secrets or absolute paths', () => {
    const recPath = resolve(repoRoot, 'assets/experts/expert-kb-recommendations.json')
    const raw = readFileSync(recPath, 'utf8')

    // Zero machine-local paths or bearer tokens
    expect(raw).not.toContain('/Users/')
    expect(raw).not.toMatch(/Bearer\s+[A-Za-z0-9._-]{12,}/u)

    const parsed = JSON.parse(raw) as ExpertKbRecommendationsFile
    expect(parsed.schemaVersion).toBe('sage.expert-kb-recommendations.v1')

    const knownIds = readRegistryExpertIds()
    expect(knownIds.size).toBe(53)

    const byServer = new Map(parsed.recommendations.map((item) => [item.serverName, item]))
    const adKb = byServer.get('kb-agent-qa')
    const nativeKb = byServer.get('kb-nativo')
    const auditKb = byServer.get('content-audit')
    expect(adKb).toBeDefined()
    expect(nativeKb).toBeDefined()
    expect(auditKb).toBeDefined()

    const totalSeats = parsed.recommendations.reduce((acc, item) => acc + item.seats.length, 0)
    expect(totalSeats).toBe(28)

    expect(adKb?.seats.filter((s) => s.role === 'primary').map((s) => s.expertId)).toEqual(['AGT-032'])
    expect(adKb?.seats.filter((s) => s.role === 'secondary').map((s) => s.expertId).sort()).toEqual([
      'AGT-021',
      'AGT-022',
      'AGT-023',
      'AGT-030',
      'AGT-031',
      'AGT-035',
      'MGT-002',
    ])

    expect(nativeKb?.seats.filter((s) => s.role === 'primary').map((s) => s.expertId).sort()).toEqual([
      'AGT-002',
      'AGT-047',
      'AGT-048',
      'AGT-049',
      'AGT-050',
    ])
    expect(nativeKb?.seats.filter((s) => s.role === 'secondary').map((s) => s.expertId).sort()).toEqual([
      'AGT-004',
      'AGT-005',
      'AGT-009',
      'AGT-045',
      'AGT-046',
      'MGT-001',
      'MGT-003',
    ])

    expect(auditKb?.seats.filter((s) => s.role === 'primary').map((s) => s.expertId).sort()).toEqual([
      'AGT-005',
      'AGT-044',
    ])
    expect(auditKb?.seats.filter((s) => s.role === 'secondary').map((s) => s.expertId).sort()).toEqual([
      'AGT-022',
      'AGT-027',
      'AGT-029',
      'AGT-030',
      'AGT-031',
      'AGT-043',
    ])

    for (const server of parsed.recommendations) {
      const seen = new Set<string>()
      for (const seat of server.seats) {
        expect(knownIds.has(seat.expertId)).toBe(true)
        expect(seen.has(seat.expertId)).toBe(false)
        seen.add(seat.expertId)
        expect(seat.rationale.trim().length).toBeGreaterThan(0)
      }
    }
  })
})

describe('classifyMcpToolClass', () => {
  it('classifies kb_agent_qa 10 readonly + 1 write and kb_nativo 4 readonly + 1 feedback accurately', () => {
    const adReadonly = [
      'kb_search',
      'kb_get_card',
      'kb_get_qa',
      'kb_graph_search',
      'kb_graph_neighbors',
      'kb_graph_path',
      'kb_graph_community',
      'kb_audit',
      'kb_conflicts',
      'kb_stats',
    ]
    for (const tool of adReadonly) {
      expect(classifyMcpToolClass(tool)).toBe('readonly')
      expect(classifyMcpToolClass(`mcp__kb_agent_qa__${tool}`)).toBe('readonly')
    }
    expect(classifyMcpToolClass('kb_ingest_propose')).toBe('write')
    expect(classifyMcpToolClass('mcp__kb_agent_qa__kb_ingest_propose')).toBe('write')

    const nativeReadonly = ['kb_search', 'kb_read', 'kb_graph', 'kb_health']
    for (const tool of nativeReadonly) {
      expect(classifyMcpToolClass(tool)).toBe('readonly')
      expect(classifyMcpToolClass(`mcp__kb_nativo__${tool}`)).toBe('readonly')
    }
    expect(classifyMcpToolClass('kb_feedback')).toBe('feedback')
    expect(classifyMcpToolClass('mcp__kb_nativo__kb_feedback')).toBe('feedback')

    const auditReadonly = [
      'review_describe',
      'review_get_job',
      'review_get_image',
      'review_get_annotation',
      'review_health',
    ]
    for (const tool of auditReadonly) {
      expect(classifyMcpToolClass(tool)).toBe('readonly')
      expect(classifyMcpToolClass(`mcp__content_audit__${tool}`)).toBe('readonly')
    }
    expect(classifyMcpToolClass('review_submit')).toBe('write')
    expect(classifyMcpToolClass('mcp__content_audit__review_submit')).toBe('write')
    expect(classifyMcpToolClass('review_cancel')).toBe('write')
    expect(classifyMcpToolClass('mcp__content_audit__review_cancel')).toBe('write')
  })

  it('handles generic read/feedback/mutating prefixes, kb_/ad_ read tools, and fails closed to write for unknown tools', () => {
    expect(classifyMcpToolClass('mcp__docs__list_pages')).toBe('readonly')
    expect(classifyMcpToolClass('mcp__docs__query_index')).toBe('readonly')
    expect(classifyMcpToolClass('mcp__kb_qa__kb_list_rules')).toBe('readonly')
    expect(classifyMcpToolClass('mcp__kb_qa__kb_query_entries')).toBe('readonly')
    expect(classifyMcpToolClass('mcp__ads__ad_list_campaigns')).toBe('readonly')
    expect(classifyMcpToolClass('mcp__ads__ad_get_metrics')).toBe('readonly')
    expect(classifyMcpToolClass('mcp__ads__ad_update_budget')).toBe('write')
    expect(classifyMcpToolClass('mcp__ads__ad_delete_keyword')).toBe('write')
    expect(classifyMcpToolClass('mcp__sage_commerce_operators__commerce_margin_calc')).toBe('readonly')
    expect(classifyMcpToolClass('mcp__eval__report_outcome')).toBe('feedback')
    expect(classifyMcpToolClass('mcp__crm__create_ticket')).toBe('write')
    expect(classifyMcpToolClass('mcp__crm__get_and_delete')).toBe('write')

    // Fail-closed for unknown/ambiguous/empty tool names
    expect(classifyMcpToolClass('mcp__custom__frobnicate')).toBe('write')
    expect(classifyMcpToolClass('mystery_action')).toBe('write')
    expect(classifyMcpToolClass('')).toBe('write')
    expect(classifyMcpToolClass('   ')).toBe('write')
  })
})

describe('expert-kb-protocol bounded formatting', () => {
  it('keeps single-KB mounted protocol blocks within 1600 chars and total bundle within 3200 chars', () => {
    expect(MAX_SINGLE_KB_PROTOCOL_CHARS).toBe(1600)
    expect(MAX_TOTAL_KB_PROTOCOL_CHARS).toBe(3200)
    expect(UNBOUND_MCP_ISOLATION_LINE.length).toBeLessThan(120)

    const adTemplate = getDefaultKbProtocolTemplate('kb-agent-qa')
    const adProdTemplate = getDefaultKbProtocolTemplate('kb-agent-qa-prod')
    const nativeTemplate = getDefaultKbProtocolTemplate('kb-nativo')
    const auditTemplate = getDefaultKbProtocolTemplate('content-audit')
    expect(adTemplate).toContain('kb_conflicts')
    expect(adTemplate).toContain('kb_ingest_propose')
    expect(adProdTemplate).toBe(adTemplate)
    expect(nativeTemplate).toContain('kb_feedback')
    expect(nativeTemplate).toContain('kb_search')
    expect(auditTemplate).toContain('review_submit')
    expect(auditTemplate).toContain('未命中 ≠ 合规')

    const blockAd = formatProtocolBlock({
      baseName: '广告投放知识库',
      serverName: 'kb-agent-qa',
      state: 'mounted',
      protocolBody: adTemplate,
      mountedTools: ['kb_search', 'kb_get_card', 'kb_conflicts', 'kb_ingest_propose'],
    })
    expect(blockAd).toContain('<mcp_knowledge_protocol')
    expect(blockAd).toContain('</mcp_knowledge_protocol>')
    expect(blockAd.length).toBeLessThanOrEqual(MAX_SINGLE_KB_PROTOCOL_CHARS)

    // Oversized custom body is deterministically bounded <= 1600 chars without dropping closing tag
    const oversized = formatProtocolBlock({
      baseName: '超大测试库',
      serverName: 'custom-kb',
      state: 'mounted',
      protocolBody: '规则细节。'.repeat(700),
      mountedTools: ['kb_search'],
    })
    expect(oversized.length).toBeLessThanOrEqual(MAX_SINGLE_KB_PROTOCOL_CHARS)
    expect(oversized.endsWith('</mcp_knowledge_protocol>')).toBe(true)

    const bundle = formatProtocolBundle([
      {
        baseName: '库一',
        serverName: 'kb-1',
        state: 'mounted',
        protocolBody: '规程A'.repeat(450),
      },
      {
        baseName: '库二',
        serverName: 'kb-2',
        state: 'mounted',
        protocolBody: '规程B'.repeat(450),
      },
      {
        baseName: '库三',
        serverName: 'kb-3',
        state: 'unavailable',
        unavailableFallbackText: '项目知识库暂不可用',
      },
    ])
    expect(bundle.length).toBeLessThanOrEqual(MAX_TOTAL_KB_PROTOCOL_CHARS)
    expect(bundle).toContain('state="unavailable"')
    expect(bundle).toContain('项目知识库暂不可用')

    const isolatedBundle = formatProtocolBundle(
      [
        {
          baseName: '库一',
          serverName: 'kb-1',
          state: 'mounted',
          protocolBody: '规程A'.repeat(450),
        },
        {
          baseName: '库二',
          serverName: 'kb-2',
          state: 'mounted',
          protocolBody: '规程B'.repeat(450),
        },
      ],
      { hasUnboundMountedMcp: true },
    )
    expect(isolatedBundle.length).toBeLessThanOrEqual(MAX_TOTAL_KB_PROTOCOL_CHARS)
    expect(isolatedBundle.endsWith(UNBOUND_MCP_ISOLATION_LINE)).toBe(true)
  })
})
