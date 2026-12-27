import { useEffect, useState, type ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import { useDesktopCopy } from '../ui/i18n.js'
import type { DesktopMatterList, DesktopReadoutDiagnostics, DesktopReadoutKnowledge } from '../client/client.js'
import type { DesktopAutomation } from '../lifecycle-actions.js'
import type { SettingsController } from './settings-controller.js'
import type { SettingsObservedGroup } from './settings-observed.js'
import { SettingsSandboxCompanionsSection } from './settings-sandbox-companions-pane.js'

/** R17-A (wave 1): one observed page reproduced as structure. Every row carries its observed
 *  label and description verbatim; a row with no wired control answers the honest featureUnavailable state.
 *  ADR-0474 removed the 常规 toggles, so no row in this pane exposes a switch anymore; the only
 *  surviving action is the 扩展管理 → 前往扩展页 cross-page jump. */
export function ObservedGroupsPane({ heading, note, groups, settings, onNavigatePage, runtimeCapabilities, diagnostics, activeApprovalGrants, onRevokeApprovalGrant, onLockWorkspace }: {
  readonly heading: string
  readonly note: string
  readonly groups: readonly SettingsObservedGroup[]
  readonly settings?: SettingsController
  readonly onNavigatePage?: (page: '扩展' | '工作区') => void
  readonly runtimeCapabilities?: import('../client/client.js').DesktopRuntimeCapabilities
  readonly diagnostics?: DesktopReadoutDiagnostics
  readonly activeApprovalGrants?: readonly import('../session/session.js').DesktopApprovalGrant[]
  readonly onRevokeApprovalGrant?: (grantId: string) => Promise<import('../session/session-controls.js').SessionControlResult>
  readonly onLockWorkspace?: () => void
  readonly automation?: DesktopAutomation
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly matterList?: DesktopMatterList
}): ReactNode {
  const i18n = useDesktopCopy()
  const [readKind, setReadKind] = useState<'pending' | 'read' | 'unavailable'>(settings === undefined ? 'unavailable' : 'pending')
  useEffect(() => {
    if (settings === undefined) return
    const unsubscribe = settings.subscribe((snapshot) => {
      setReadKind(snapshot.read.kind === 'read' ? 'read' : 'unavailable')
    })
    void settings.refresh()
    return unsubscribe
  }, [settings])
  const copy = settings === undefined
    ? note
    : readKind === 'pending'
      ? `${note}（正在加载…）`
      : readKind === 'read'
        ? note
        : `${note}（暂时没加载出来）`
  return <section className="settings-observed" aria-label={heading}>
    <header>
      <h2>{heading}</h2>
      <p>{copy}</p>
    </header>
    {groups.map((group) => <section className="settings-observed-group settings-observed-card d7-card" key={group.group} aria-label={group.group}>
      <h3>{group.group}</h3>
      <ul>
        {group.rows.map((row) => {
          const isJumpExtension = heading === '扩展管理' && row.label === '已安装扩展'
          return <li className="settings-observed-row" key={row.label}>
            <span className="settings-row-tile" aria-hidden="true"><Icon name={group.icon} size={16} /></span>
            <span className="settings-row-text">
              <strong>{row.label}</strong>
              <small>{row.note}</small>
            </span>
            {isJumpExtension && onNavigatePage !== undefined
              ? <button type="button" className="text-button" aria-label="打开扩展页"
                onClick={() => onNavigatePage('扩展')}>去管理扩展</button>
              : null}
            <span className="settings-observed-state">
              {row.stateLabel !== undefined
                ? row.stateLabel
                : settings === undefined
                  ? i18n.common.featureUnavailable
                  : isJumpExtension && onNavigatePage !== undefined
                    ? '可用'
                    : i18n.common.featureUnavailable}
            </span>
          </li>
        })}
      </ul>
    </section>)}
    {heading === '安全' ? <SettingsSandboxCompanionsSection
      {...(runtimeCapabilities?.state === 'read' ? { initialState: runtimeCapabilities } : {})}
      {...(settings === undefined ? {} : { settings })}
      {...(diagnostics === undefined ? {} : { diagnostics })}
      {...(activeApprovalGrants === undefined ? {} : { activeApprovalGrants })}
      {...(onRevokeApprovalGrant === undefined ? {} : { onRevokeApprovalGrant })}
      {...(onLockWorkspace === undefined ? {} : { onLockWorkspace })}
    /> : null}
  </section>
}
