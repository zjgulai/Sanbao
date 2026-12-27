/**
 * Wave R4 (Stitch 2.7 `app_a21`): 400px right-edge docked detail drawer for Market extension
 * packages (`BrowserSkill`, `ModLens`, preinstalled/recommended Sage official plugins).
 *
 * Uses the same `.plugin-drawer` contract as `InstalledPluginDetail` (0px radius, zero shadow,
 * flat 1px dividers, solid disabled install state, Escape-to-close).
 */
import { useEffect, type ReactNode } from 'react'

import type { PluginMarketEntry } from '../../../plugin-market-registry.generated.js'
import type { ExtensionsRuntimeRead } from './extensions-controller.js'
import {
  INSTALL_STATE_LABEL,
  PEER_STATUS_LABEL,
  runtimeEntryFor,
  runtimeFactLine,
  type CardInstallState,
} from './plugin-market-runtime.js'
import { describeMarketInstallFailure, sanitizeCapabilityTerm } from './extensions-failure-surfaces.js'
import { isImeComposing } from '../ui/keyboard-guards.js'

export function MarketPluginDrawer({
  entry,
  pluginRuntime,
  installState,
  submitError,
  errorDetail,
  onInstall,
  onClose,
}: {
  readonly entry: PluginMarketEntry
  readonly pluginRuntime?: ExtensionsRuntimeRead | undefined
  readonly installState: CardInstallState
  readonly submitError: string | null
  readonly errorDetail?: string | null
  readonly onInstall: () => void
  readonly onClose: () => void
}): ReactNode {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isImeComposing(event) && event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const isBrowserSkill = entry.id.includes('browser') || entry.displayName.includes('BrowserSkill')
  const runtimeLine = runtimeFactLine(entry, pluginRuntime)
  const mounted = runtimeEntryFor(entry, pluginRuntime)?.enabled === true
  const busy = installState.kind === 'running'
  const installed = installState.kind === 'installed' || installState.kind === 'staged'
  const failure = installState.kind === 'failed' ? installState.code : submitError
  const disabled = mounted || busy || installed
  const buttonLabel = mounted
    ? '已装载'
    : busy
      ? '物化中'
      : installed
        ? '已安装'
        : failure !== null
          ? '重试安装'
          : '安装'

  return (
    <>
      <div className="sage-drawer-scrim" aria-hidden="true" onClick={onClose} />
      <section
        className="plugin-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`扩展包市场详情 ${entry.displayName}`}
        data-market-drawer={entry.id}
      >
      <section className="plugin-drawer-body">
        <header className="plugin-drawer-head">
          <div>
            <strong>{entry.displayName}</strong>
            <span className="page-note">
              {`Sage 官方源 · ${entry.name} · ${entry.tier === 'preinstalled' ? '预装' : '推荐'}`}
            </span>
          </div>
          <button
            type="button"
            className="text-button"
            aria-label="关闭扩展包详情抽屉"
            title="关闭扩展包详情抽屉"
            onClick={onClose}
          >
            关闭
          </button>
        </header>

        <p className="page-note">{sanitizeCapabilityTerm(entry.summary)}</p>
        <p className="page-note">{sanitizeCapabilityTerm(entry.ecomReason)}</p>

        <section aria-label="兼容性与受控扩展点">
          <h2>兼容性与受控扩展点</h2>
          <dl className="market-card-facts">
            {isBrowserSkill ? (
              <div>
                <dt>核心能力</dt>
                <dd>页面结构快照</dd>
              </div>
            ) : null}
            <div>
              <dt>兼容性</dt>
              <dd>
                {PEER_STATUS_LABEL[entry.peerOk]}
                {entry.peerRange !== null ? `（${entry.peerRange}）` : ''}
              </dd>
            </div>
            <div>
              <dt>运行时</dt>
              <dd>{runtimeLine}</dd>
            </div>
            <div>
              <dt>权限</dt>
              <dd>{sanitizeCapabilityTerm(entry.permissions)}</dd>
            </div>
            <div>
              <dt>凭据</dt>
              <dd>{entry.credentials.length === 0 ? '无' : entry.credentials.join('；')}</dd>
            </div>
            {entry.ownerExpert !== undefined && entry.ownerExpert !== null ? (
              <div>
                <dt>归属</dt>
                <dd>{`属于专家 ${entry.ownerExpert.expertAlias}（${entry.ownerExpert.expertTitle}）`}</dd>
              </div>
            ) : null}
          </dl>
          <p className="page-note">
            所有扩展包均限定在 5 大受控扩展点内运行（主题 / 可视化 / 上下文管理 / 文件格式 / 系统工具）。
          </p>
        </section>

        <section aria-label="启用步骤">
          <h2>启用步骤</h2>
          <div className="plugin-drawer-step">
            <div className="plugin-drawer-step-head">
              <span className="plugin-drawer-step-num">1</span>
              <strong>直接安装扩展包</strong>
              <button
                type="button"
                className={disabled ? 'plugin-uninstall-locked' : 'primary-button'}
                aria-label={`抽屉安装 ${entry.displayName}`}
                disabled={disabled}
                onClick={onInstall}
              >
                {buttonLabel}
              </button>
            </div>
            {!mounted && !busy && !installed && failure !== null ? (
              <p
                className="m5-drawer-inline-error"
                role="alert"
                data-install-error-inline="true"
                data-reason={failure}
              >
                {`安装失败：${describeMarketInstallFailure(failure, errorDetail)}`}
              </p>
            ) : null}
            <p className="page-note">点击直接安装，不弹二次确认框；安装后按受控扩展点注册能力。</p>
          </div>
          <div className="plugin-drawer-step">
            <div className="plugin-drawer-step-head">
              <span className="plugin-drawer-step-num">2</span>
              <strong>在任务中授权</strong>
            </div>
            <p className="page-note">专家第一次使用时，会通过确认卡请你授权本次调用。</p>
          </div>
        </section>

        <section aria-label="安装规格与生效边界">
          <h2>安装规格</h2>
          <p className="page-note"><code>{entry.installSpec}</code></p>
          <p className="page-note">安装后会写入本地扩展清单并在重载后生效；安装失败会自动回滚。</p>
          {installState.kind !== 'none' && (mounted || busy || installed || failure === null) ? (
            <p
              className="page-note"
              role="status"
              data-install-state-line={installState.kind}
              {...(failure === null ? {} : { 'data-reason': failure })}
            >
              {INSTALL_STATE_LABEL[installState.kind]}
              {failure === null ? '' : `：${describeMarketInstallFailure(failure, errorDetail)}`}
            </p>
          ) : null}
        </section>

        <footer className="plugin-drawer-foot">
          <span className="page-note">
            {disabled ? buttonLabel : failure !== null ? '未安装 · 可插拔一键卸载 · 安装失败' : '未安装 · 可插拔一键卸载'}
          </span>
        </footer>
      </section>
    </section>
    </>
  )
}
