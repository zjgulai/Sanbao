/**
 * PM03 (ADR-0531): Rebuilt `扩展 › 插件` view & detail shell.
 *
 * Replaces the stale "插件安装链尚未建立" placeholder with two honest tiers:
 *   1. Preinstalled & built-in plugins (Tier 0, hydrated from Host runtime evidence)
 *   2. Community installed plugins (folded from install ledger + active job + local patch)
 */
import { useState, type ReactNode } from 'react'

import type {
  InstalledPluginView,
  PluginInventoryProjection,
  PluginLifecycleState,
} from '../../../plugin-inventory-projection.js'
import { ExtensionCard, ExtensionDetailShell } from './extension-items.js'

/** PM11 (ADR-0534): lifecycle actions the detail shell may offer — update and
 *  uninstall are destructive enough to arm a second click before they fire. */
export type PluginLifecycleAction = 'toggle' | 'check-update' | 'update' | 'uninstall'

const LIFECYCLE_LABEL: Readonly<Record<PluginLifecycleState, string>> = {
  active: '运行中',
  'builtin-ready': '内置就绪',
  'installed-pending-restart': '已安装 · 重启后生效',
  installing: '物化中',
  disabled: '已停用',
  error: '安装失败',
  unobserved: '待核验',
}

function matchesQuery(plugin: InstalledPluginView, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (q === '') return true
  const haystack = `${plugin.id} ${plugin.packageName} ${plugin.displayName} ${plugin.category} ${plugin.summary} ${plugin.contributions}`.toLowerCase()
  return q.split(/\s+/u).filter(Boolean).every((term) => haystack.includes(term))
}

export function InstalledPluginDetail({ plugin, onBack, onAction, actionBusy = false }: {
  readonly plugin: InstalledPluginView
  readonly onBack: () => void
  readonly onAction?: ((action: PluginLifecycleAction, plugin: InstalledPluginView) => void) | undefined
  readonly actionBusy?: boolean
}): ReactNode {
  const [armed, setArmed] = useState<PluginLifecycleAction | null>(null)
  const actionable = onAction !== undefined && !plugin.readOnly && plugin.packageName !== ''
  const fire = (action: PluginLifecycleAction) => {
    if (action === 'update' || action === 'uninstall') {
      if (armed !== action) { setArmed(action); return }
      setArmed(null)
    }
    onAction?.(action, plugin)
  }
  return <ExtensionDetailShell
    backLabel="插件管理"
    title={plugin.displayName}
    meta={`${plugin.originLabel} · ${plugin.category} · ${plugin.version} · ${LIFECYCLE_LABEL[plugin.lifecycleState]}`}
    ariaLabel={`${plugin.displayName}插件详情`}
    onBack={onBack}>
    <p className="page-note">{plugin.summary}</p>
    {actionable
      ? <div className="market-card-actions" role="group" aria-label="插件生命周期操作">
        <button type="button" className="text-button" disabled={actionBusy}
          onClick={() => fire('toggle')}>
          {plugin.lifecycleState === 'disabled' ? '启用' : '停用'}
        </button>
        <button type="button" className="text-button" disabled={actionBusy}
          onClick={() => fire('check-update')}>检查更新</button>
        <button type="button" className="text-button" disabled={actionBusy}
          onClick={() => fire('update')}>
          {armed === 'update' ? '确认更新' : '更新'}
        </button>
        <button type="button" className="text-button" disabled={actionBusy}
          onClick={() => fire('uninstall')}>
          {armed === 'uninstall' ? '确认卸载' : '卸载'}
        </button>
      </div>
      : null}
    {armed !== null ? <p className="page-note" role="note">再次点击同一按钮确认执行；操作将生成新世代，重启后生效。</p> : null}
    <section className="extension-detail-section" aria-label="插件运行事实">
      <h2>运行与能力事实</h2>
      <dl className="market-card-facts">
        <div><dt>包标识</dt><dd>{plugin.packageName}</dd></div>
        <div><dt>挂载标识</dt><dd>{plugin.id}</dd></div>
        <div><dt>运行状态</dt><dd>{plugin.runtimeDetail}</dd></div>
        <div><dt>贡献能力</dt><dd>{plugin.contributions}</dd></div>
        <div><dt>权限说明</dt><dd>{plugin.permissions}</dd></div>
        {plugin.generation !== null ? <div><dt>目标世代</dt><dd>{plugin.generation}</dd></div> : null}
        {plugin.errorCode !== null ? <div><dt>错误码</dt><dd>{plugin.errorCode}</dd></div> : null}
      </dl>
    </section>
  </ExtensionDetailShell>
}

export function InstalledPluginsSection({ projection, query, onOpen, onOpenMarket }: {
  readonly projection: PluginInventoryProjection
  readonly query: string
  readonly onOpen: (plugin: InstalledPluginView) => void
  readonly onOpenMarket: () => void
}): ReactNode {
  const preinstalled = projection.preinstalled.filter((item) => matchesQuery(item, query))
  const community = projection.community.filter((item) => matchesQuery(item, query))

  return <>
    <section className="preset-skills" aria-label="预装与官方插件">
      <p className="page-note extensions-section-label">
        {`预装与官方插件 · ${String(preinstalled.length)} 项`}
      </p>
      {preinstalled.length > 0
        ? <div className="market-snapshot-grid" role="region" aria-label="预装插件列表">
          {preinstalled.map((plugin) => <ExtensionCard
            key={plugin.id}
            id={plugin.id}
            title={plugin.displayName}
            badges={[
              { label: plugin.originLabel, badge: 'origin' },
              { label: LIFECYCLE_LABEL[plugin.lifecycleState], badge: 'state' },
              { label: plugin.category, badge: 'info' },
            ]}
            description={plugin.summary}
            note={plugin.packageName}
            facts={[
              { label: '贡献能力', value: plugin.contributions },
              { label: '运行状态', value: plugin.runtimeDetail },
            ]}
            onOpen={() => onOpen(plugin)} />)}
        </div>
        : <p className="page-note">当前筛选条件下没有匹配的预装插件。</p>}
    </section>

    <section className="preset-skills" aria-label="社区已安装插件">
      <div className="extensions-header">
        <p className="page-note extensions-section-label">
          {`社区已安装插件 · ${String(community.length)} 项${projection.pendingRestartCount > 0 ? `（${String(projection.pendingRestartCount)} 项待重启生效）` : ''}`}
        </p>
        <button type="button" className="text-button" aria-label="前往市场发现更多插件" onClick={onOpenMarket}>
          前往市场发现更多插件
        </button>
      </div>
      {community.length > 0
        ? <div className="market-snapshot-grid" role="region" aria-label="社区已安装插件列表">
          {community.map((plugin) => <ExtensionCard
            key={plugin.id}
            id={plugin.id}
            title={plugin.displayName}
            badges={[
              { label: plugin.originLabel, badge: 'origin' },
              { label: LIFECYCLE_LABEL[plugin.lifecycleState], badge: 'state' },
            ]}
            description={plugin.summary}
            note={`${plugin.packageName} · ${plugin.version}`}
            facts={[
              { label: '运行状态', value: plugin.runtimeDetail },
              { label: '贡献能力', value: plugin.contributions },
            ]}
            onOpen={() => onOpen(plugin)} />)}
        </div>
        : <p className="page-note">
          {query.trim() !== ''
            ? '当前筛选条件下没有匹配的社区已安装插件。'
            : '尚未从社区市场安装第三方插件；在「市场」中完成安装后会立即显示在这里。'}
        </p>}
    </section>
  </>
}
