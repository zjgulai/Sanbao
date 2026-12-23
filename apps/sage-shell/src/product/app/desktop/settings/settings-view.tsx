import { AppearancePane } from './settings-appearance-pane.js'
import { ObservedGroupsPane } from './settings-observed-groups-pane.js'
import { ShortcutsPane } from './settings-shortcuts.js'
import { type DiagnosticsTrajectoryInput } from './diagnostics-export-section.js'
import { ProfilePane } from './settings-profile-pane.js'
import { DiagnosticsPane } from './settings-diagnostics-pane.js'
import { useEffect, useState, type ReactNode } from 'react'

import type { DesktopCloudBillingSnapshot, DesktopLocalTokenLimits, DesktopMatterList, DesktopReadoutDiagnostics, DesktopReadoutDomainStores, DesktopReadoutKnowledge, DesktopSettingsLeaf, DesktopUsage, DesktopUsageTokens } from '../client/client.js'
import type { DesktopAutomation } from '../lifecycle-actions.js'
import { EnterprisePane } from './enterprise-pane.js'
import { UsageBillingPage } from './usage-billing-page.js'
import type { DesktopAgentPresetMetrics } from './route-metrics-parsers.js'
import type { Page } from '../desktop-home-content.js'
import type { DevicePreferencesController } from './device-preferences.js'
import type { SettingsController } from './settings-controller.js'
import type { InstanceCredentialController } from './instance-credential.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { PRODUCT_CLAIMS } from '../product-claims.js'
import { sanitizeDisplayDataRoot } from '../../../../domain/security-display.js'
import { SettingsUpdaterSection } from './settings-updater-section.js'
import type { ModelRoutesController } from './model-routes.js'
import { SETTINGS_MISSING_PAGES } from './settings-observed.js'
import { ModelsPane } from './settings-models-pane.js'
import { MemoryPane } from './settings-memory-pane.js'
import { ToolsCatalogPane } from './settings-tools-pane.js'
import type { DesktopToolsCatalog } from './tools-catalog-parser.js'
import {
  SETTINGS_V2_VISIBLE_NAV,
  filterSettingsV2Nav,
  resolveEnterpriseTab,
  resolveV2NavId,
  type EnterpriseTabId,
  type SettingsNavPaneId,
  type SettingsV2NavItemId,
} from './settings-nav-schema.js'
import { SettingsNavDrawer } from './settings-nav-drawer.js'
import { NotificationsPane } from './settings-notifications-pane.js'

export interface DesktopSettingsViewProps {
  /** Supplying the controller keeps tests and the eventual page glue on the same narrow seam. */
  readonly controller?: DevicePreferencesController
  /** ADR-0312: the eleven settings leaves (Ticket 046 machine). Absent = no leaf region. */
  readonly leaves?: readonly DesktopSettingsLeaf[]
  /** ADR-0334: the instance credential card (describe/set for DEEPSEEK_API_KEY). Supplying
   *  the controller makes the models pane's credential card real; absent keeps the pane shell
   *  only — the same narrow-seam rule as `controller`. */
  readonly credential?: InstanceCredentialController
  /** ADR-0339: the saved-model-routes controller. Supplying it makes the compatible-provider
   *  flow real (record/save/test/list); absent keeps the pane shell only. */
  readonly modelRoutes?: ModelRoutesController
  /** A17: the per-route telemetry aggregate; absent keeps the pane without that section. */
  readonly routeMetrics?: import('./route-metrics-parsers.js').DesktopRouteMetrics | null
  /** A17 ①: the per-preset routing rules. */
  readonly routing?: import('./route-metrics-parsers.js').DesktopRoutingPolicy
  /** A11: the global tool catalog. Absent keeps the pane's honest "not read" shell. */
  readonly toolsCatalog?: DesktopToolsCatalog | null
  /** The local settings controller. Supplying it makes the settings panes' saves real
   *  (GET/POST /.sage/settings) and reads the families on open; absent keeps those panes
   *  display-only with the honest disabled state. */
  readonly settings?: SettingsController
  /** R17-A (wave 1): the real account facts and the one real account action (login/logout).
   *  Absent keeps the profile pane read-only — display-only consumers never get a dead control. */
  readonly account?: {
    readonly auth: 'signed-in' | 'signed-out' | 'pending'
    readonly busy: boolean
    readonly onAction: (action: 'login' | 'logout') => void | Promise<void>
    /** P7-O1: re-read the account facts (bootstrap). Optional so display-only consumers that never
     *  pass it keep working — the pending refresh control only renders when it is present. */
    readonly onRefresh?: () => void | Promise<void>
  }
  /** R17-A: the observed 返回应用 navigation. Absent = no back control (display-only consumers). */
  readonly onBack?: () => void
  /** Cross-page navigation from settings entries that point to top-level desktop pages (扩展 / 工作区). */
  readonly onNavigatePage?: (page: '扩展' | '工作区') => void
  /** Cross-page jump from ProfilePane to Usage & Billing page. */
  readonly onOpenUsage?: () => void
  /** Deep-link pane: the ModelSelector's 前往模型设置 entry opens Settings directly on 模型;
   *  absent keeps the observed default landing pane (外观与显示). */
  readonly initialPane?: SettingsPane | SettingsV2NavItemId
  readonly usageBilling?: {
    readonly usage?: DesktopUsage | undefined
    readonly tokens?: DesktopUsageTokens | undefined
    readonly localTokenLimits?: DesktopLocalTokenLimits | undefined
    readonly agentPresetMetrics?: DesktopAgentPresetMetrics | null
    readonly domainStores?: DesktopReadoutDomainStores | null
    readonly contextUsage?: Parameters<typeof UsageBillingPage>[0]['contextUsage']
    readonly onRefreshState?: () => void
    readonly navigate?: (page: Page) => void
    readonly billingAccounts?: import('../../../../domain/billing-account-state.js').BillingAccountProjection | null
    readonly cloudBilling?: DesktopCloudBillingSnapshot | null
    readonly cloudSyncEnabled?: boolean
    readonly onRelogin?: () => void
  }
  readonly diagnostics?: DesktopReadoutDiagnostics
  readonly activeSession?: DiagnosticsTrajectoryInput | null
  /** B03 (ADR-0526): the state-poll runtime-capabilities slot; the 安全 pane seeds its
   *  toggles from it instead of any renderer-local store. Absent keeps display defaults. */
  readonly runtimeCapabilities?: import('../client/client.js').DesktopRuntimeCapabilities
  /** Wave 1 P0: active approval grants and real revoke handler surfaced in Settings -> 安全. */
  readonly activeApprovalGrants?: readonly import('../session/session.js').DesktopApprovalGrant[]
  readonly onRevokeApprovalGrant?: (grantId: string) => Promise<import('../session/session-controls.js').SessionControlResult>
  readonly onLockWorkspace?: () => void
  readonly automation?: DesktopAutomation
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly matterList?: DesktopMatterList
}

export {
  generalToggleValue,
  hydrateSessionWindowBagFromGeneral,
  readGeneralToggle,
  readPreferredSendShortcut,
  readSessionWindowBag,
  writeSessionWindowBag,
} from '../session/session-window-bag.js'

const APPEARANCE_UNAVAILABLE_NOTE = '暂时没加载到本机显示设置。'

type SettingsPane = SettingsNavPaneId | SettingsV2NavItemId

export type { SettingsPane }

const V2_NAV_GROUPS = ['个人与外观', '能力与安全', '系统与支持'] as const

/** Wave M2 (ADR-0693 / Stitch 68): 210px flush directory showing strictly 12 V2 items,
 *  folding enterprise sub-views into segmented tabs and embedding Usage & Billing inline. */
export function DesktopSettingsView({ controller, credential, modelRoutes, routeMetrics, routing, toolsCatalog, leaves, account, settings, onBack, onNavigatePage, onOpenUsage, initialPane, usageBilling, diagnostics, activeSession, runtimeCapabilities, activeApprovalGrants, onRevokeApprovalGrant, onLockWorkspace, automation, readoutKnowledge, matterList }: DesktopSettingsViewProps): ReactNode {
  const copy = useDesktopCopy()
  const [pane, setPane] = useState<SettingsV2NavItemId>(() => (initialPane === undefined ? 'appearance' : resolveV2NavId(initialPane)))
  const [enterpriseTab, setEnterpriseTab] = useState<EnterpriseTabId>(() => (initialPane === undefined ? 'policy' : resolveEnterpriseTab(initialPane)))
  useEffect(() => {
    if (initialPane === undefined) return
    setPane(resolveV2NavId(initialPane))
    if (initialPane.startsWith('enterprise')) setEnterpriseTab(resolveEnterpriseTab(initialPane))
  }, [initialPane])
  const [query, setQuery] = useState('')
  const visible = filterSettingsV2Nav(query)
  const extraPage = SETTINGS_MISSING_PAGES.find((item) => item.pane === pane)
  const currentPaneLabel = SETTINGS_V2_VISIBLE_NAV.find((entry) => entry.id === pane)?.label ?? '设置'
  return <div className="settings-shell">
    <SettingsNavDrawer currentLabel={currentPaneLabel}>
    <nav className="settings-nav" aria-label="设置导航">
      {onBack !== undefined
        ? <button type="button" className="text-button" aria-label="返回应用" onClick={() => onBack()}>返回应用</button>
        : null}
      <label className="settings-search">
        <span>搜索设置</span>
        <input type="search" value={query} aria-label="搜索设置" placeholder="搜索设置..."
          onChange={event => setQuery(event.currentTarget.value)} />
      </label>
      {visible.length === 0
        ? <p className="settings-nav-empty">没有匹配的设置项。<button type="button" className="text-button"
          aria-label="清空搜索" onClick={() => setQuery('')}>清空搜索</button></p>
        : V2_NAV_GROUPS.map((group) => {
          const items = visible.filter((entry) => entry.group === group)
          if (items.length === 0) return null
          return <div className="settings-nav-group" key={group}>
            <p className="settings-nav-group-label">{group}</p>
            <ul>
              {items.map((entry) => <li key={entry.id}>
                <button type="button" className="text-button" aria-current={pane === entry.id ? 'page' : undefined}
                  aria-label={`设置项 ${entry.label}`} onClick={() => setPane(entry.id)}>{entry.label}</button>
              </li>)}
            </ul>
          </div>
        })}
    </nav>
    </SettingsNavDrawer>
    <div className="settings-pane">
      {pane === 'appearance'
        ? <AppearancePane unavailableNote={APPEARANCE_UNAVAILABLE_NOTE} {...(controller === undefined ? {} : { controller })} {...(leaves === undefined ? {} : { leaves })} {...(settings === undefined ? {} : { settings })} />
        : pane === 'usage'
          ? <UsageBillingPage
              usage={usageBilling?.usage}
              {...(usageBilling?.tokens === undefined ? {} : { tokens: usageBilling.tokens })}
              {...(usageBilling?.localTokenLimits === undefined ? {} : { localTokenLimits: usageBilling.localTokenLimits })}
              routeMetrics={routeMetrics ?? null}
              agentPresetMetrics={usageBilling?.agentPresetMetrics ?? null}
              domainStores={usageBilling?.domainStores ?? null}
              contextUsage={usageBilling?.contextUsage ?? null}
              {...(usageBilling?.onRefreshState === undefined ? {} : { onRefreshState: usageBilling.onRefreshState })}
              {...(usageBilling?.navigate === undefined ? {} : { navigate: usageBilling.navigate })}
              {...(usageBilling?.billingAccounts === undefined ? {} : { billingAccounts: usageBilling.billingAccounts })}
              {...(usageBilling?.cloudBilling === undefined ? {} : { cloudBilling: usageBilling.cloudBilling })}
              {...(usageBilling?.cloudSyncEnabled === undefined ? {} : { cloudSyncEnabled: usageBilling.cloudSyncEnabled })}
              {...(usageBilling?.onRelogin === undefined ? {} : { onRelogin: usageBilling.onRelogin })}
              {...(settings === undefined ? {} : { settings })}
            />
        : pane === 'profile'
          ? <ProfilePane
              account={account}
              {...(settings === undefined ? {} : { settings })}
              {...(diagnostics === undefined ? {} : { diagnostics })}
              {...(usageBilling?.billingAccounts === undefined ? {} : { billingAccounts: usageBilling.billingAccounts })}
              {...(usageBilling?.cloudBilling === undefined ? {} : { cloudBilling: usageBilling.cloudBilling })}
              {...(usageBilling?.onRefreshState === undefined ? {} : { onRefreshState: usageBilling.onRefreshState })}
              onOpenUsage={() => { setPane('usage'); onOpenUsage?.() }}
            />
          : pane === 'shortcuts'
            ? <ShortcutsPane {...(settings === undefined ? {} : { settings })} />
            : pane === 'models'
              ? <ModelsPane
                  {...(credential === undefined ? {} : { credential })}
                  {...(modelRoutes === undefined ? {} : { modelRoutes })}
                  {...(routeMetrics === undefined ? {} : { routeMetrics })}
                  {...(routing === undefined ? {} : { routing })}
                  {...(settings === undefined ? {} : { settings })}
                  {...(runtimeCapabilities === undefined ? {} : { runtimeCapabilities })}
                  {...(onNavigatePage === undefined ? {} : { onNavigatePage })} />
              : pane === 'notifications'
                ? <NotificationsPane {...(settings === undefined ? {} : { settings })} />
                : pane === 'memory'
                  ? <MemoryPane />
                  : pane === 'tools'
                    ? <ToolsCatalogPane {...(toolsCatalog === undefined ? {} : { toolsCatalog })}
                        {...(onNavigatePage === undefined ? {} : { onNavigatePage })} />
                    : pane === 'enterprise'
                      ? <EnterprisePane
                          id={enterpriseTab}
                          showTabs={true}
                          onSelectTab={setEnterpriseTab}
                          {...(automation === undefined ? {} : { automation })}
                          {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })}
                          {...(matterList === undefined ? {} : { matterList })}
                          {...(diagnostics === undefined ? {} : { diagnostics })}
                          {...(runtimeCapabilities === undefined ? {} : { runtimeCapabilities })}
                          {...(activeApprovalGrants === undefined ? {} : { activeApprovalGrants })}
                          {...(toolsCatalog === undefined ? {} : { toolsCatalog })}
                          {...(usageBilling?.billingAccounts === undefined ? {} : { billingAccounts: usageBilling.billingAccounts })}
                        />
                      : pane === 'about'
                        ? <AboutPane {...(diagnostics === undefined ? {} : { diagnostics })} {...(settings === undefined ? {} : { settings })} />
                        : pane === 'diagnostics'
                          ? <DiagnosticsPane
                              {...(diagnostics === undefined ? {} : { diagnostics })}
                              {...(activeSession === undefined ? {} : { activeSession })}
                              onOpenAbout={() => setPane('about')}
                            />
                          : extraPage !== undefined
                            ? <ObservedGroupsPane heading={extraPage.title} groups={extraPage.groups}
                              {...(settings === undefined ? {} : { settings })}
                              {...(onNavigatePage === undefined ? {} : { onNavigatePage })}
                              {...(runtimeCapabilities === undefined ? {} : { runtimeCapabilities })}
                              {...(diagnostics === undefined ? {} : { diagnostics })}
                              {...(activeApprovalGrants === undefined ? {} : { activeApprovalGrants })}
                              {...(onRevokeApprovalGrant === undefined ? {} : { onRevokeApprovalGrant })}
                              {...(onLockWorkspace === undefined ? {} : { onLockWorkspace })}
                              note={extraPage.note} />
                            : <section className="settings-pane" aria-label={copy.common.featureUnavailable}><p>{copy.common.featureUnavailable}</p></section>}
    </div>
  </div>
}

/** B5: the product's own identity pane. Every row is a fact main can prove — the shell version,
 *  the packaged build stamp (or an honest "开发构建" when no stamp exists), and the data root.
 *  The signing lines say exactly what the artifact is: channel, mode, notarization. */
function AboutPane({ diagnostics, settings }: {
  readonly diagnostics?: DesktopReadoutDiagnostics
  readonly settings?: SettingsController
}): ReactNode {
  const copy = useDesktopCopy()
  const [copiedNote, setCopiedNote] = useState('')
  const build = diagnostics?.build ?? null
  const buildLabel = build === null
    ? (diagnostics === undefined ? '未读到' : '开发构建')
    : build.distribution === 'internal'
      ? (build.trialBuild ? '内测试用版' : PRODUCT_CLAIMS.internalChannel)
      : build.distribution === 'release'
        ? PRODUCT_CLAIMS.releaseChannel
        : build.distribution
  const signingLabel = build === null
    ? null
    : build.notarized
      ? (build.signingMode === 'developer-id' ? PRODUCT_CLAIMS.notarizedDisclosure : '已公证')
      : build.signingMode === 'local-self-signed'
        ? PRODUCT_CLAIMS.signingDisclosure
        : build.signingMode === 'developer-id'
          ? PRODUCT_CLAIMS.developerIdDisclosure
          : build.signingMode
  const copyVersionInfo = (): void => {
    const info = [
      `版本: ${diagnostics?.appVersion ?? '未读到'}`,
      `构建: ${buildLabel}`,
      ...(signingLabel === null ? [] : [`签名: ${signingLabel}`]),
      `内核: ${diagnostics?.harnessVersion ?? '未读到'}`,
    ].join('\n')
    const writeText = typeof navigator !== 'undefined' ? navigator.clipboard?.writeText : undefined
    if (typeof writeText === 'function') {
      void writeText.call(navigator.clipboard, info).then(
        () => setCopiedNote('已复制版本信息。'),
        () => setCopiedNote('剪贴板写入未授权。'),
      )
    } else {
      setCopiedNote('已生成版本摘要。')
    }
  }
  return <section className="settings-pane" aria-label={copy.settings.aboutTitle}>
    <div className="settings-pane-head">
      <h1>{copy.settings.aboutTitle}</h1>
      <button type="button" className="text-button" aria-label="复制版本信息" onClick={copyVersionInfo}>复制版本信息</button>
    </div>
    <p className="page-note">{copy.settings.aboutSubtitle}</p>
    {copiedNote !== '' ? <p className="page-note" role="status">{copiedNote}</p> : null}
    <ul className="workspace-list" aria-label="版本信息">
      <li className="matter-row partition-row"><div className="partition-row-main"><strong>版本</strong><small>{diagnostics?.appVersion ?? '未读到'}</small></div></li>
      <li className="matter-row partition-row"><div className="partition-row-main"><strong>构建</strong><small>{buildLabel}</small></div></li>
      {signingLabel === null ? null : (
        <li className="matter-row partition-row"><div className="partition-row-main"><strong>签名</strong><small>{signingLabel}</small></div></li>
      )}
      <li className="matter-row partition-row"><div className="partition-row-main"><strong>数据位置</strong><small>{sanitizeDisplayDataRoot(diagnostics?.dataRoot)}</small></div></li>
    </ul>
    {build !== null && !build.notarized ? (
      <p className="page-note">{build.distribution === 'internal'
        ? `这是内测构建：${PRODUCT_CLAIMS.gatekeeperWarning}按 DMG 窗口里的说明操作即可。`
        : `${PRODUCT_CLAIMS.gatekeeperWarning}${PRODUCT_CLAIMS.gatekeeperReason}`}</p>
    ) : null}
    <SettingsUpdaterSection updater={diagnostics?.updater} {...(settings === undefined ? {} : { settings })} />
  </section>
}
