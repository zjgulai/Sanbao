import { describe, expect, it } from 'vitest'

import type { StoreAccessPlanPreviewComponentDTO } from '../../src/domain/access-plan-contracts.js'
import {
  ACCESS_PLAN_NAME_UNAVAILABLE,
  ACCESS_PLAN_VERSION_UNAVAILABLE,
  buildAccessPlanComponentLookup,
  formatAccessPlanVersion,
  resolveAccessPlanDisplayName,
  resolveAccessPlanItemView,
} from '../../src/product/app/desktop/extensions/access-plan-display.js'

describe('AccessPlan display labels (SANBAO-11 / RT-026)', () => {
  it('maps known built-in seats and Store workflows to Chinese names', () => {
    expect(resolveAccessPlanDisplayName({ slug: 'AGT-001', bucketLabel: '专家' }))
      .toBe('衡远 · 经营目标与资源统筹')
    expect(resolveAccessPlanDisplayName({ slug: 'user-sentiment-analysis', bucketLabel: '工作流' }))
      .toBe('用户情绪分析')
  })

  it('explicitly marks missing Chinese names without leaking bare slugs', () => {
    const label = resolveAccessPlanDisplayName({ slug: 'return-triage-workflow', bucketLabel: '工作流' })
    expect(label).toContain(ACCESS_PLAN_NAME_UNAVAILABLE)
    expect(label).toContain('工作流组件')
    expect(label).not.toContain('return-triage-workflow')
    expect(resolveAccessPlanDisplayName({ slug: 'AGT-001', displayName: 'AGT-001' }))
      .not.toBe('AGT-001')
  })

  it('prefers a real DTO displayName when available', () => {
    expect(resolveAccessPlanDisplayName({
      slug: 'refund-audit-helper',
      bucketLabel: '扩展',
      displayName: '退款核查助手',
    })).toBe('退款核查助手')
  })

  it('uses real preview versions and marks missing versions explicitly', () => {
    expect(formatAccessPlanVersion('1.2.0')).toBe('v1.2.0')
    expect(formatAccessPlanVersion('v2.1.0')).toBe('v2.1.0')
    expect(formatAccessPlanVersion('')).toBe(ACCESS_PLAN_VERSION_UNAVAILABLE)
    expect(formatAccessPlanVersion(undefined)).toBe(ACCESS_PLAN_VERSION_UNAVAILABLE)

    const component: StoreAccessPlanPreviewComponentDTO = {
      slug: 'return-triage-workflow',
      assetKind: 'workflow',
      category: 'workflow',
      bucketLabel: '工作流',
      pinnedVersion: '1.2.0',
      required: true,
      disposition: 'added',
      existingRef: null,
      requiredConnectors: [],
      preflightSevenDim: {
        mounted: false,
        observed: false,
        enabled: false,
        approved: true,
        compatible: true,
        authorized: true,
        available: false,
      },
      unmetDimensions: [],
    }
    const lookup = buildAccessPlanComponentLookup([component])
    expect(resolveAccessPlanItemView({ slug: 'return-triage-workflow' }, lookup).versionLabel).toBe('v1.2.0')
    expect(resolveAccessPlanItemView({ slug: 'missing-automation', bucketLabel: '自动化' }, lookup).versionLabel)
      .toBe(ACCESS_PLAN_VERSION_UNAVAILABLE)
  })
})
