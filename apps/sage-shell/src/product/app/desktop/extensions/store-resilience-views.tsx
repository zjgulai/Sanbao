/** Wave M3 (ADR-0694): DS1-A5a & DS1-B1a/B1b/B2a/B2b/B3b/B4 resilience banners, skeletons & state views.
 *  Zero infinite CSS @keyframes animations (sage-idle-render productFrames = 0). */
import type { ReactNode } from 'react'
import type { BillingFallbackNotice, StoreResilienceState } from '../../../../domain/billing-account-state.js'
import { AtelierSkeleton } from '../ui/atelier-primitives.js'
import { StatePanel } from '../ui/state-panel.js'

export function isMarketResilienceMode(state?: StoreResilienceState | null): boolean {
  return state?.mode === 'market_unreachable' || state?.mode === 'market_offline_readonly'
}

export function WorkflowsFallbackBanner({
  notice,
  onOpenAccountSettings,
  onDismiss,
}: {
  readonly notice: BillingFallbackNotice
  readonly onOpenAccountSettings: () => void
  readonly onDismiss: () => void
}): ReactNode {
  return (
    <div className="ds1-banner" data-tone="warning" role="status" data-ds1-screen="ds1-a5a">
      <span className="ds1-banner-copy">
        {`原企业计费账户「${notice.previousAccountName}」${notice.reason}，已自动切换至「${notice.fallbackAccountName}」以免中断工作`}
      </span>
      <div className="ds1-banner-actions">
        <button type="button" className="text-button" onClick={onOpenAccountSettings}>查看账户设置</button>
        <button type="button" className="text-button" onClick={onDismiss}>知道了</button>
      </div>
    </div>
  )
}

export function WorkflowsRefreshFailedBanner({ onRetry }: { readonly onRetry: () => void }): ReactNode {
  return (
    <div className="ds1-banner" data-tone="warning" role="status" data-ds1-screen="ds1-b2a">
      <span className="ds1-banner-copy">目录刷新未成功，已为你保留上次同步的工作流列表</span>
      <div className="ds1-banner-actions">
        <button type="button" className="text-button" onClick={onRetry}>重试</button>
      </div>
    </div>
  )
}

export function WorkflowsReadFailedPanel({
  onRetry,
  onCreateFreeTask,
}: {
  readonly onRetry: () => void
  readonly onCreateFreeTask: () => void
}): ReactNode {
  return (
    <div className="ds1-state-wrap" data-ds1-screen="ds1-b2b">
      <StatePanel
        tone="unavailable"
        icon="refresh"
        title="工作流目录暂时无法读取"
        detail="当前无法连接到工作流目录服务，且本地尚无可用缓存（此状态不会伪装成空列表）。请检查网络后重试，或先新建自由专家任务。"
        primary={{ label: '重试读取', onClick: onRetry }}
        secondary={{ label: '新建自由专家任务', onClick: onCreateFreeTask }}
      />
    </div>
  )
}

export function WorkflowsAccessDeniedPanel({
  subVariant = 'no_beta',
  onApplyBeta,
  onTryDemo,
}: {
  readonly subVariant?: StoreResilienceState['subVariant']
  readonly onApplyBeta: () => void
  readonly onTryDemo: () => void
}): ReactNode {
  const title = subVariant === 'org_policy'
    ? '企业策略已限制访问云端工作流市场'
    : subVariant === 'unconfigured'
      ? '云端工作流环境尚未配置'
      : '当前账号尚未开通云端工作流内测资格'
  const detail = '本地 53 位专家、四大确定性核算器与本地工作区可正常使用，不受影响。'
  return (
    <div className="ds1-state-wrap" data-ds1-screen="ds1-b3b">
      <StatePanel
        tone="denied"
        icon="file"
        title={title}
        detail={detail}
        primary={{ label: '前往官网申请内测', onClick: onApplyBeta }}
        secondary={{ label: '体验免授权示例试跑', onClick: onTryDemo }}
      />
    </div>
  )
}

export function WorkflowsSlowLoadingPanel({
  waitedSeconds = 12,
  cancelled,
  onCancel,
  onViewLocal,
}: {
  readonly waitedSeconds?: number
  readonly cancelled: boolean
  readonly onCancel: () => void
  readonly onViewLocal: () => void
}): ReactNode {
  if (cancelled) {
    return (
      <div className="ds1-state-wrap" data-ds1-screen="ds1-b4-cancelled">
        <StatePanel
          tone="empty"
          icon="clock"
          title="已取消云端目录加载"
          detail="请求已中止，你可以先查看本机已启用能力与历史交付。"
          primary={{ label: '先看本地已启用能力', onClick: onViewLocal }}
        />
      </div>
    )
  }
  return (
    <div className="ds1-state-wrap" data-ds1-screen="ds1-b4">
      <div className="ds1-skeleton-grid" aria-hidden="true">
        {[0, 1, 2].map((idx) => (
          <div key={idx} className="ds1-skeleton-card">
            <AtelierSkeleton className="ds1-skeleton-line is-short" />
            <AtelierSkeleton className="ds1-skeleton-line" />
            <AtelierSkeleton className="ds1-skeleton-line is-short" />
          </div>
        ))}
      </div>
      <div className="ds1-state-card" role="status" aria-live="polite">
        <h2 className="ds1-num">{`仍在连接云端目录（已等待 ${String(waitedSeconds)}s）…`}</h2>
        <p>当前网络响应较慢，你可以取消本次加载，或先查看本机已启用的能力与历史交付。</p>
        <div className="ds1-modal-actions">
          <button type="button" className="primary-button" onClick={onCancel}>取消加载</button>
          <button type="button" className="text-button" onClick={onViewLocal}>先看本地已启用能力</button>
        </div>
      </div>
    </div>
  )
}

export function StoreMarketUnreachablePanel({
  onRetry,
  onViewInstalled,
}: {
  readonly onRetry: () => void
  readonly onViewInstalled: () => void
}): ReactNode {
  return (
    <div className="ds1-state-wrap" data-ds1-screen="ds1-b1a">
      <StatePanel
        tone="unavailable"
        icon="refresh"
        title="暂时无法连接云端能力市场"
        detail="请检查网络或代理设置后重试。本机已有的任务、专家与已安装工具不受影响，仍可正常使用。"
        primary={{ label: '重试连接', onClick: onRetry }}
        secondary={{ label: '查看本地已安装扩展', onClick: onViewInstalled }}
      />
    </div>
  )
}

export function StoreMarketOfflineBanner({ onRetry }: { readonly onRetry: () => void }): ReactNode {
  return (
    <div className="ds1-banner" data-tone="warning" role="status" data-ds1-screen="ds1-b1b">
      <span className="ds1-banner-copy">网络连接暂时中断 · 当前展示本地缓存目录，在线安装与获取新报价暂不可用</span>
      <div className="ds1-banner-actions">
        <button type="button" className="text-button" onClick={onRetry}>立即重试</button>
      </div>
    </div>
  )
}
