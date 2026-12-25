/**
 * PM03 (ADR-0531): Rebuilt `扩展 › 插件` view & detail shell.
 *
 * T-W7-03 (Stitch A16/A16b) turns the detail into the 400px edge drawer: a flat
 * 1px-line segmentation with no nested cards, the five declared extension points and the
 * plugin's capability contributions. Built-in packages carry a solid disabled
 * `随内核集成 · 不可卸载` button; market packages show the uninstall impact first and reuse
 * the shared `OperationStepReceipt` three-state recovery view.
 */
import { useEffect, useState, type ReactNode } from 'react'

import type {
  InstalledPluginView,
  PluginCapabilityCounts,
  PluginInventoryProjection,
  PluginLifecycleState,
} from '../../../plugin-inventory-projection.js'
import type { OperationStepReceipt } from '../../../../domain/evo-contracts.js'
import { EXTENSION_POINTS } from '../../../../domain/evo-registry.js'
import { OperationReceiptPanel } from '../knowledge/operation-receipts-view.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import { formatPluginVersion, normalizeExtensionDisplayName } from './extensions-failure-surfaces.js'
import { ExtensionCard } from './extension-items.js'

/** PM11 (ADR-0534): lifecycle actions the detail shell may offer — update and
 *  uninstall are destructive enough to arm a second click before they fire. */
export type PluginLifecycleAction = 'toggle' | 'check-update' | 'update' | 'uninstall'

export const LIFECYCLE_LABEL: Readonly<Record<PluginLifecycleState, string>> = {
  active: '已启用',
  'builtin-ready': '内置就绪',
  'installed-pending-restart': '已安装 · 重启后生效',
  'disabled-pending-restart': '待重启生效',
  'uninstalled-pending-restart': '待重启生效',
  uninstalled: '已卸载',
  installing: '安装中',
  disabled: '已停用',
  error: '安装失败',
  unobserved: '待核验',
}

const EXTENSION_POINT_LABELS: Readonly<Record<string, string>> = {
  theme: '主题',
  visualization: '可视化',
  context_management: '上下文管理',
  file_format: '文件格式',
  system_tools: '系统工具',
}

function matchesQuery(plugin: InstalledPluginView, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (q === '') return true
  const haystack = `${plugin.id} ${plugin.packageName} ${plugin.displayName} ${plugin.category} ${plugin.summary} ${plugin.contributions}`.toLowerCase()
  return q.split(/\s+/u).filter(Boolean).every((term) => haystack.includes(term))
}

function capabilityLine(count: number | null, items: readonly string[]): string {
  if (items.length > 0) return `${String(count ?? items.length)} 项：${items.join('、')}`
  if (count === null) return '未声明'
  if (count === 0) return '无'
  return `${String(count)} 项（条目清单未随安装清单提供）`
}

function capabilityRows(counts: PluginCapabilityCounts, plugin: InstalledPluginView): readonly {
  readonly label: string
  readonly value: string
}[] {
  return [
    { label: '技能', value: capabilityLine(counts.skills, plugin.declaredSkills) },
    { label: '连接器', value: capabilityLine(counts.connectors, plugin.declaredConnectors) },
    { label: '内置工具', value: capabilityLine(counts.builtinTools, plugin.declaredTools) },
  ]
}

export function InstalledPluginDetail({
  plugin,
  onBack,
  onAction,
  actionBusy = false,
  receipts,
  onRetryStep,
  onReconcile,
  affectedKnowledgeBases,
  receiptNotice,
  initialArmedUninstall = false,
}: {
  readonly plugin: InstalledPluginView
  readonly onBack: () => void
  readonly onAction?: ((action: PluginLifecycleAction, plugin: InstalledPluginView) => void) | undefined
  readonly actionBusy?: boolean
  readonly receipts?: readonly OperationStepReceipt[] | null | undefined
  readonly onRetryStep?: ((receipt: OperationStepReceipt) => void) | undefined
  readonly onReconcile?: ((receipt: OperationStepReceipt) => void) | undefined
  readonly affectedKnowledgeBases?: readonly string[] | undefined
  readonly receiptNotice?: string | null | undefined
  readonly initialArmedUninstall?: boolean
}): ReactNode {
  const [armed, setArmed] = useState<'update' | 'uninstall' | null>(initialArmedUninstall && !plugin.readOnly ? 'uninstall' : null)
  const [uninstallFocus, setUninstallFocus] = useState<'modal' | 'drawer'>('modal')
  const displayName = normalizeExtensionDisplayName(plugin.id, plugin.displayName)
  const uninstallModalOpen = armed === 'uninstall' && !plugin.readOnly && uninstallFocus === 'modal'
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isImeComposing(event) && event.key === 'Escape') {
        event.preventDefault()
        if (uninstallModalOpen) setArmed(null)
        else onBack()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onBack, uninstallModalOpen])
  const actionable = onAction !== undefined && !plugin.readOnly && plugin.packageName !== ''
  const points = EXTENSION_POINTS.filter((point) => plugin.extensionPoints.includes(point))
  const undeclared = plugin.extensionPoints.filter((point) => !(EXTENSION_POINTS as readonly string[]).includes(point))
  const fire = (action: PluginLifecycleAction) => {
    if (action === 'update' || action === 'uninstall') {
      if (armed !== action) {
        if (action === 'uninstall') setUninstallFocus('modal')
        setArmed(action)
        return
      }
      setArmed(null)
    }
    onAction?.(action, plugin)
  }
  return <>
    <div className="sage-drawer-scrim" data-uninstall-scrim={uninstallModalOpen ? 'true' : undefined} aria-hidden="true" onClick={uninstallModalOpen ? () => setArmed(null) : onBack} />
    <section className="plugin-drawer" role="dialog" aria-modal="true"
      aria-label={`${displayName}扩展包详情`} data-plugin-tier={plugin.tier}
      data-uninstall-layer={uninstallModalOpen ? 'behind' : 'front'}>
    <section className="plugin-drawer-body">
      <header className="plugin-drawer-head">
        <div>
          <strong>{displayName}</strong>
          <span className="page-note">{`${plugin.originLabel} · ${plugin.category} · ${formatPluginVersion(plugin.version)}`}</span>
          <span className="page-note" data-plugin-lifecycle={plugin.lifecycleState}>{LIFECYCLE_LABEL[plugin.lifecycleState]}</span>
        </div>
        <button type="button" className="text-button" aria-label="返回扩展包" onClick={onBack}>返回扩展包</button>
      </header>
      <p className="page-note">{plugin.summary}</p>

      <section aria-label="声明使用的受控扩展点">
        <h2>受控扩展点</h2>
        {points.length === 0 && undeclared.length === 0
          ? <p className="page-note" data-extension-points="none">未声明受控扩展点；此扩展包不调用主题、可视化、上下文管理、文件格式或系统工具接缝。</p>
          : <ul className="sg-list" data-extension-points="declared">
            {points.map((point) => <li key={point} className="matter-row">
              <span className="sg-count-badge sg-count-badge-brand">{EXTENSION_POINT_LABELS[point] ?? point}</span>
              <span className="page-note">{point}</span>
            </li>)}
          </ul>}
        {undeclared.length > 0
          ? <p className="page-note" role="alert" data-reason="extension-point-undeclared">声明了未注册的扩展点：{undeclared.join('、')}；受控调用会被拒绝。</p>
          : null}
      </section>

      <section aria-label="此扩展包贡献的能力">
        <h2>能力贡献</h2>
        <dl className="market-card-facts">
          <div><dt>包标识</dt><dd><details className="sage-tech-detail" data-tech-detail="true"><summary>查看技术标识</summary><span>{plugin.packageName}</span></details></dd></div>
          {capabilityRows(plugin.capabilityCounts, plugin).map((row) => <div key={row.label}>
            <dt>{row.label}</dt><dd>{row.value}</dd>
          </div>)}
          <div><dt>声明摘要</dt><dd>{plugin.contributions}</dd></div>
          <div><dt>权限</dt><dd>{plugin.permissions}</dd></div>
          <div><dt>运行状态</dt><dd>{plugin.runtimeDetail}</dd></div>
          {plugin.generation !== null ? <div><dt>版本批次</dt><dd>{plugin.generation}</dd></div> : null}
          {plugin.errorCode !== null ? <div><dt>错误码</dt><dd data-reason={plugin.errorCode}>{plugin.errorCode}</dd></div> : null}
        </dl>
      </section>

      <section aria-label="扩展包生命周期操作">
        <h2>生命周期</h2>
        {plugin.readOnly
          ? <button type="button" className="plugin-uninstall-locked" disabled
              title="随内核集成，不可卸载"
              aria-label={`${displayName} 随内核集成，不可卸载`}>随内核集成 · 不可卸载</button>
          : plugin.lifecycleState === 'uninstalled' || plugin.lifecycleState === 'uninstalled-pending-restart'
            ? <p className="page-note" role="status" data-plugin-uninstalled={plugin.lifecycleState}>
                {plugin.lifecycleState === 'uninstalled' ? '该扩展包已卸载。' : '该扩展包已卸载，待重启生效。'}
              </p>
            : actionable
              ? <div className="market-card-actions" role="group" aria-label="扩展包生命周期操作">
                <button type="button" className="text-button" disabled={actionBusy}
                  onClick={() => fire('toggle')}>{(plugin.lifecycleState === 'disabled' || plugin.lifecycleState === 'disabled-pending-restart') ? '启用' : '停用'}</button>
                <button type="button" className="text-button" disabled={actionBusy}
                  onClick={() => fire('check-update')}>检查更新</button>
                <button type="button" className="text-button" disabled={actionBusy}
                  onClick={() => fire('update')}>{armed === 'update' ? '确认更新' : '更新'}</button>
                <button type="button" className="text-button" disabled={actionBusy}
                  aria-label={armed === 'uninstall' ? '查看卸载影响面' : '卸载'}
                  onClick={() => fire('uninstall')}>{armed === 'uninstall' ? '查看影响面' : '卸载'}</button>
              </div>
              : <p className="page-note">当前安装清单没有提供可执行的生命周期入口。</p>}
        {armed === 'update' && !plugin.readOnly
          ? <p className="page-note" role="note">再次点击「确认更新」确认本次更新；更新会写入新版本批次，重启后生效。</p>
          : null}
      </section>

      {receiptNotice !== undefined && receiptNotice !== null && receiptNotice !== ''
        ? <p className="page-note" role="status">{receiptNotice}</p>
        : null}
      {Array.isArray(receipts) && receipts.some((r) => r.state === 'unknown_timeout')
        ? <p className="page-note" role="status" data-operation-reconcile-hint="true">结果待核对：操作请求超时，暂未收到回执；请先点击下方「核对结果」确认真实状态，请勿重复提交或盲目重建。</p>
        : null}
      <OperationReceiptPanel
        receipts={receipts}
        {...(onRetryStep === undefined ? {} : { onRetryStep })}
        {...(onReconcile === undefined ? {} : { onReconcile })}
      />
    </section>
  </section>
    {armed === 'uninstall' && !plugin.readOnly ? <>
      <div className="plugin-uninstall-mode-pill" role="group" aria-label="卸载确认与恢复视图切换">
        <button type="button" className="plugin-uninstall-mode-btn" aria-pressed={uninstallFocus === 'modal'}
          onClick={() => setUninstallFocus('modal')}>卸载影响确认弹窗</button>
        <button type="button" className="plugin-uninstall-mode-btn" aria-pressed={uninstallFocus === 'drawer'}
          onClick={() => setUninstallFocus('drawer')}>右侧单步恢复抽屉</button>
      </div>
      {uninstallFocus === 'modal' ? <div className="plugin-uninstall-modal-wrap" onClick={() => setArmed(null)}>
        <section className="plugin-uninstall-impact plugin-uninstall-modal" role="dialog" aria-modal="true"
          aria-label="卸载影响面" data-m5-screen="a16b" onClick={(event) => event.stopPropagation()}>
          <div className="plugin-uninstall-modal-head">
            <div>
              <span className="plugin-uninstall-danger-badge">高危操作确认 · 市场扩展包</span>
              <h3>{`停用并卸载「${displayName}」？`}</h3>
            </div>
            <span className="page-note">{formatPluginVersion(plugin.version)}</span>
          </div>
          <p className="page-note">卸载后将同步移除该扩展包提供的能力入口。请核对以下受影响范围：</p>
          <div className="plugin-uninstall-impact-rows">
            <div className="plugin-uninstall-impact-row">
              <span className="plugin-uninstall-impact-label">一并停用的技能</span>
              <span>{capabilityLine(plugin.capabilityCounts.skills, plugin.declaredSkills)}</span>
            </div>
            <div className="plugin-uninstall-impact-row">
              <span className="plugin-uninstall-impact-label">一并停用的连接器</span>
              <span>{capabilityLine(plugin.capabilityCounts.connectors, plugin.declaredConnectors)}</span>
            </div>
            {affectedKnowledgeBases === undefined ? null : <div className="plugin-uninstall-impact-row">
              <span className="plugin-uninstall-impact-label">受影响的知识库</span>
              <span>{affectedKnowledgeBases.length === 0 ? '无' : affectedKnowledgeBases.join('、')}</span>
            </div>}
          </div>
          <p className="page-note" data-impact-note="remote-unaffected">远端业务资料不受影响，已生成的任务成果与本地知识快照保留；修改将在重启后生效。</p>
          <footer className="plugin-uninstall-modal-foot">
            <button type="button" className="text-button" onClick={() => setArmed(null)}>取消</button>
            <button type="button" className="primary-button" disabled={actionBusy}
              aria-label={`确认卸载 ${displayName}`}
              onClick={() => { setArmed(null); onAction?.('uninstall', plugin) }}>确认卸载（重启后生效）</button>
          </footer>
        </section>
      </div> : null}
    </> : null}
  </>
}

export function InstalledPluginsSection({ projection, query, onOpen, onOpenMarket }: {
  readonly projection: PluginInventoryProjection
  readonly query: string
  readonly onOpen: (plugin: InstalledPluginView) => void
  readonly onOpenMarket: () => void
}): ReactNode {
  const preinstalled = projection.preinstalled.filter((item) => matchesQuery(item, query))
  const community = projection.community.filter((item) => matchesQuery(item, query))
  const uninstalled = (projection.uninstalled ?? []).filter((item) => matchesQuery(item, query))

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
            title={normalizeExtensionDisplayName(plugin.id, plugin.displayName)}
            badges={[
              { label: plugin.originLabel, badge: 'origin' },
              { label: LIFECYCLE_LABEL[plugin.lifecycleState], badge: 'state' },
              { label: plugin.category, badge: 'info' },
            ]}
            description={plugin.summary}
            note={`版本 ${formatPluginVersion(plugin.version)}`}
            facts={[
              { label: '贡献能力', value: plugin.contributions },
              { label: '运行状态', value: plugin.runtimeDetail },
            ]}
            onOpen={() => onOpen(plugin)} />)}
        </div>
        : <p className="page-note">当前筛选条件下没有匹配的预装插件。</p>}
    </section>

    <section className="preset-skills" aria-label="已安装扩展包">
      <div className="extensions-header">
        <p className="page-note extensions-section-label">
          {`已安装扩展包 · ${String(community.length)} 项${projection.pendingRestartCount > 0 ? `（${String(projection.pendingRestartCount)} 项待重启生效）` : ''}`}
        </p>
        <button type="button" className="text-button" aria-label="前往市场发现更多插件" onClick={onOpenMarket}>
          前往市场发现更多插件
        </button>
      </div>
      {community.length > 0
        ? <div className="market-snapshot-grid" role="region" aria-label="已安装扩展包列表">
          {community.map((plugin) => <ExtensionCard
            key={plugin.id}
            id={plugin.id}
            title={normalizeExtensionDisplayName(plugin.id, plugin.displayName)}
            badges={[
              { label: plugin.originLabel, badge: 'origin' },
              { label: LIFECYCLE_LABEL[plugin.lifecycleState], badge: 'state' },
            ]}
            description={plugin.summary}
            note={`版本 ${formatPluginVersion(plugin.version)}`}
            facts={[
              { label: '运行状态', value: plugin.runtimeDetail },
              { label: '贡献能力', value: plugin.contributions },
            ]}
            onOpen={() => onOpen(plugin)} />)}
        </div>
        : <p className="page-note">
          {query.trim() !== ''
            ? '当前筛选条件下没有匹配的已安装扩展。'
            : '尚未安装第三方扩展包；在「市场」官方目录完成安装后会立即显示在这里。'}
        </p>}
      {uninstalled.length > 0
        ? <p className="page-note" role="status" data-uninstalled-plugins="true">
            {`本次会话已卸载：${uninstalled.map((item) => `${normalizeExtensionDisplayName(item.id, item.displayName)}（${LIFECYCLE_LABEL[item.lifecycleState]}）`).join('、')}`}
          </p>
        : null}
    </section>
  </>
}
