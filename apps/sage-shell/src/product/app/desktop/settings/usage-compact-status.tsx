import type { ReactNode } from 'react'

import type { DesktopUsage } from '../client/client.js'
import { FeatureGateNotice } from '../ui/feature-gate-banner.js'

export interface UsageCompactStatusProps {
  readonly usage: DesktopUsage | undefined
  readonly className?: string
}

/** SUI-04 (ADR-0589): replaces empty 4-column table placeholders with one compact status banner. */
export function UsageCompactStatus({ usage, className }: UsageCompactStatusProps): ReactNode {
  const classes = className === undefined ? 'usage-compact-status' : `usage-compact-status ${className}`

  if (usage !== undefined && usage.state === 'read') {
    return (
      <section className={classes} role="status" aria-label="线上额度与账单状态">
        <strong>
          {`线上额度已同步 · 套餐剩余 ${String(usage.plan.remaining)} / ${String(usage.plan.total)} · 资源包剩余 ${String(usage.resources.remaining)} / ${String(usage.resources.total)} · 更新于 ${usage.readAt}`}
        </strong>
        <p>在线账单、发票申请与按任务消耗明细将在账号服务完善后陆续开启，目前可先参考上方本地花费预估。</p>
      </section>
    )
  }

  if (usage !== undefined && usage.state === 'unavailable') {
    return (
      <section
        className={classes}
        role="status"
        aria-label="线上额度与账单状态"
        data-reason={usage.reason}
      >
        <strong>线上额度暂未接入</strong>
        <p>线上套餐、账单发票与按任务消耗明细将在账号服务接入后开启，目前可在上方查看本地花费预估。</p>
      </section>
    )
  }

  return (
    <section className={classes} aria-label="线上额度与账单状态">
      <FeatureGateNotice gateId="billing.cloud-quota" variant="inline" compact />
    </section>
  )
}
