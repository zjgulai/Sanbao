import { describe, expect, it } from 'vitest'

import { connectorWorkflowSlugs } from '../src/main/domain/connector-workflow-impact.js'
import type { AutomationDefinition, PlaybookRecord } from '../src/appservice/contracts.js'

function definition(overrides: Record<string, unknown>): AutomationDefinition {
  return {
    definitionId: 'automation-1', name: '自动复盘', schedule: { kind: 'manual' },
    playbookRef: null, contentKind: 'workflow_ref', enabled: true, nextRunAt: null,
    ...overrides,
  } as unknown as AutomationDefinition
}

function playbook(overrides: Record<string, unknown>): PlaybookRecord {
  return {
    playbookRef: 'PB-1', name: '复盘 Playbook', savedFrom: 'delivery',
    createdAt: '2026-12-12T00:00:00.000Z', steps: [], ...overrides,
  } as unknown as PlaybookRecord
}

describe('connector workflow impact', () => {
  it('matches workflow_ref inputs by identity value, not by display name', () => {
    const definitions = [
      definition({ workflow: { workflowSlug: 'user-sentiment-analysis', inputs: { connectionId: 'conn-1' } } }),
      definition({ definitionId: 'automation-2', workflow: { workflowSlug: 'other-flow', inputs: { shopLabel: '店铺一' } } }),
    ]
    expect(connectorWorkflowSlugs(definitions, [], { serverName: 'amazon-seller', connectionId: 'conn-1' }))
      .toEqual(['user-sentiment-analysis'])
  })

  it('matches installed Playbook steps that call mcp__<server>__ tools', () => {
    const playbooks = [
      playbook({ steps: [{ instruction: '调用 mcp__amazon-seller__list_orders 拉取订单' }] }),
      playbook({ playbookRef: 'PB-2', steps: [{ instruction: '只读取本地文件' }] }),
    ]
    expect(connectorWorkflowSlugs([], playbooks, { serverName: 'amazon-seller' }))
      .toEqual(['PB-1'])
  })

  it('returns an empty list when nothing references the connector', () => {
    expect(connectorWorkflowSlugs([definition({ workflow: { workflowSlug: 'x', inputs: {} } })], [], {
      serverName: 'amazon-seller',
    })).toEqual([])
  })
})
