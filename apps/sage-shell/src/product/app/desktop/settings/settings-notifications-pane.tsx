import { useEffect, useRef, useState, type ReactNode } from 'react'

import type { NotificationSettingsValues } from '../../../../appservice/contracts.js'
import { isFeatureWired } from '../../../feature-gate.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { FeatureGateNotice } from '../ui/feature-gate-banner.js'
import type { SettingsController, SettingsControllerSnapshot } from './settings-controller.js'

const MATRIX_ROWS: readonly {
  readonly key: 'needsAction' | 'taskDone' | 'mention' | 'billing'
  readonly label: string
  readonly note: string
}[] = [
  { key: 'needsAction', label: '需要我处理', note: '审批、待补充、待验收、邀请' },
  { key: 'taskDone', label: '任务完成', note: '我负责或参与的任务完成时' },
  { key: 'mention', label: '@ 与分配给我', note: '在对话里提到我或分配给我时' },
  { key: 'billing', label: '账务', note: '额度偏低、续费、支付结果' },
]

const CHANNELS = [
  { key: 'inApp', label: 'App 内提醒' },
  { key: 'push', label: '系统推送' },
  { key: 'email', label: '邮件' },
] as const

function cellKey(type: string, channel: string): keyof NotificationSettingsValues {
  return `${type}${channel === 'inApp' ? 'InApp' : channel === 'push' ? 'Push' : 'Email'}` as keyof NotificationSettingsValues
}

function matrixValue(values: NotificationSettingsValues, type: string, channel: string): boolean {
  return values[cellKey(type, channel)] as boolean
}

export function NotificationsPane({ settings }: { readonly settings?: SettingsController } = {}): ReactNode {
  const copy = useDesktopCopy()
  const [snapshot, setSnapshot] = useState<SettingsControllerSnapshot | null>(settings?.snapshot() ?? null)
  const [readKind, setReadKind] = useState<'pending' | 'read' | 'unavailable'>(settings === undefined ? 'unavailable' : 'pending')
  const [saveNotice, setSaveNotice] = useState<string | null>(null)
  const [pendingPatch, setPendingPatch] = useState<Partial<NotificationSettingsValues>>({})
  const [trayEnabled, setTrayEnabled] = useState(false)
  const [trayPending, setTrayPending] = useState(false)
  const keySeqRef = useRef<Record<string, number>>({})
  const mountedRef = useRef(true)

  const toggleMacosTray = (nextEnabled: boolean): void => {
    setTrayEnabled(nextEnabled)
    setTrayPending(true)
    if (typeof fetch !== 'function') { setTrayPending(false); return }
    void fetch('/.sage/diagnostics/open-crash-dumps?d97=tray-and-missed-schedule', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'set-tray', enabled: nextEnabled }),
    }).then((res) => {
      if (!mountedRef.current) return
      setTrayPending(false)
      if (res.ok) setSaveNotice(nextEnabled ? '已在菜单栏显示 Sage 快捷图标' : '已隐藏菜单栏快捷图标')
    }, () => {
      if (mountedRef.current) setTrayPending(false)
    })
  }

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    if (settings === undefined) return
    const unsubscribe = settings.subscribe((next) => {
      setSnapshot(next)
      setReadKind(next.read.kind === 'read' ? 'read' : 'unavailable')
    })
    void settings.refresh()
    return unsubscribe
  }, [settings])

  const storedValues: NotificationSettingsValues | null =
    snapshot?.read.kind === 'read' ? snapshot.read.value.notifications : null
  const values: NotificationSettingsValues | null =
    storedValues === null ? null : { ...storedValues, ...pendingPatch }
  const saving = snapshot?.saving ?? false
  const canSave = settings !== undefined && settings.saveNotifications !== undefined && values !== null && !saving
  const isFieldPending = (key: keyof NotificationSettingsValues): boolean =>
    Object.prototype.hasOwnProperty.call(pendingPatch, key)

  const persist = (patch: Partial<NotificationSettingsValues>): void => {
    if (settings?.saveNotifications === undefined) {
      setSaveNotice('当前仅展示，修改不会保存到本机。')
      return
    }
    const keys = Object.keys(patch) as (keyof NotificationSettingsValues)[]
    const tokens = new Map<keyof NotificationSettingsValues, number>()
    for (const key of keys) {
      const seq = (keySeqRef.current[key] ?? 0) + 1
      keySeqRef.current[key] = seq
      tokens.set(key, seq)
    }
    setPendingPatch((prev) => ({ ...prev, ...patch }))
    const clearKeys = () => {
      if (!mountedRef.current) return
      setPendingPatch((prev) => {
        let changed = false
        const next: Record<string, unknown> = { ...prev }
        for (const [key, seq] of tokens.entries()) {
          if (keySeqRef.current[key] === seq && Object.prototype.hasOwnProperty.call(next, key)) {
            delete next[key]
            changed = true
          }
        }
        return changed ? (next as Partial<NotificationSettingsValues>) : prev
      })
    }
    void settings.saveNotifications(patch).then((result) => {
      clearKeys()
      if (!mountedRef.current) return
      setSaveNotice(result.outcome === 'saved' ? '已保存' : '没保存成功，已恢复原设置')
    }, () => {
      clearKeys()
      if (mountedRef.current) setSaveNotice('没保存成功，已恢复原设置')
    })
  }

  const headerNote = settings === undefined
    ? `${copy.settings.notificationsSubtitle}（当前只读）`
    : readKind === 'pending'
      ? `${copy.settings.notificationsSubtitle}（正在加载…）`
      : readKind === 'read'
        ? copy.settings.notificationsSubtitle
        : `${copy.settings.notificationsSubtitle}（设置没加载出来）`

  return <section className="settings-observed settings-notifications" aria-label="通知">
    <header>
      <div className="settings-pane-head">
        <h2>通知</h2>
        {saveNotice === '已保存' ? <span className="settings-saved-pill" role="status">✓ 已保存</span> : null}
      </div>
      <p>{headerNote}</p>
      {saveNotice !== null && saveNotice !== '已保存' ? <p className="settings-observed-note" role="status">{saveNotice}</p> : null}
    </header>

    <section className="settings-group-block" aria-label="通知方式">
      <h3 className="settings-group-eyebrow">通知方式</h3>
      <div className="settings-grouped-card">
        <table className="settings-notification-matrix">
          <thead>
            <tr>
              <th scope="col">类型</th>
              {CHANNELS.map((channel) => <th scope="col" key={channel.key}>{channel.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {MATRIX_ROWS.map((row) => (
              <tr key={row.key}>
                <th scope="row">
                  {row.label}
                  <small>{row.note}</small>
                </th>
                {CHANNELS.map((channel) => {
                  const fieldKey = cellKey(row.key, channel.key)
                  const checked = values !== null && matrixValue(values, row.key, channel.key)
                  const pending = isFieldPending(fieldKey)
                  const emailLocked = channel.key === 'email' && !isFeatureWired('notifications.email')
                  return <td key={channel.key}>
                    <input
                      type="checkbox"
                      className="sg-toggle-input"
                      role="switch"
                      aria-checked={checked}
                      aria-label={`${row.label} · ${channel.label}`}
                      data-pending={pending ? 'true' : undefined}
                      aria-busy={pending || undefined}
                      checked={checked}
                      disabled={!canSave || emailLocked}
                      onChange={(event) => persist({ [fieldKey]: event.currentTarget.checked })}
                    />
                  </td>
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="settings-grouped-row">
          <FeatureGateNotice gateId="notifications.email" variant="inline" />
        </div>
      </div>
    </section>

    <section className="settings-group-block" aria-label="勿扰时段">
      <h3 className="settings-group-eyebrow">勿扰时段</h3>
      <div className="settings-grouped-card">
        <label className="settings-toggle-row">
          <span>勿扰期间只保留“需要我处理”的系统推送</span>
          <input
            type="checkbox"
            className="sg-toggle-input"
            role="switch"
            aria-checked={values?.dndEnabled ?? false}
            aria-label="启用勿扰时段"
            data-pending={isFieldPending('dndEnabled') ? 'true' : undefined}
            aria-busy={isFieldPending('dndEnabled') || undefined}
            checked={values?.dndEnabled ?? false}
            disabled={!canSave}
            onChange={(event) => persist({ dndEnabled: event.currentTarget.checked })}
          />
        </label>
        <p className="settings-notification-window">
          <span>免打扰时间段</span>
          {values !== null ? (
            <span className="settings-dnd-times">
              <input type="time" aria-label="勿扰开始时间" data-pending={isFieldPending('dndStart') ? 'true' : undefined} value={values.dndStart} disabled={!canSave}
                onChange={(event) => persist({ dndStart: event.currentTarget.value })} />
              <span className="settings-dnd-sep" aria-hidden="true">–</span>
              <input type="time" aria-label="勿扰结束时间" data-pending={isFieldPending('dndEnd') ? 'true' : undefined} value={values.dndEnd} disabled={!canSave}
                onChange={(event) => persist({ dndEnd: event.currentTarget.value })} />
            </span>
          ) : (
            <span className="settings-dnd-times">22:00 – 08:00</span>
          )}
        </p>
      </div>
    </section>

    <section className="settings-group-block" aria-label="多端推送通道">
      <h3 className="settings-group-eyebrow">多端推送通道</h3>
      <div className="settings-grouped-card">
        <label className="settings-toggle-row">
          <span>离开桌面 3 分钟未响应时自动转发审批提醒至飞书（需在「扩展 › 连接器」完成飞书授权）</span>
          <input
            type="checkbox"
            className="sg-toggle-input"
            role="switch"
            aria-checked={values?.feishuForwardAfter3m === true}
            aria-label="飞书机器人审批同步"
            data-pending={isFieldPending('feishuForwardAfter3m') ? 'true' : undefined}
            aria-busy={isFieldPending('feishuForwardAfter3m') || undefined}
            checked={values?.feishuForwardAfter3m === true}
            disabled={!canSave}
            onChange={(event) => persist({ feishuForwardAfter3m: event.currentTarget.checked })}
          />
        </label>
      </div>
    </section>

    <section className="settings-group-block" aria-label="App 图标角标">
      <h3 className="settings-group-eyebrow">App 图标角标</h3>
      <div className="settings-grouped-card">
        <label className="settings-toggle-row">
          <span>显示“需要我处理”的数量</span>
          <input
            type="checkbox"
            className="sg-toggle-input"
            role="switch"
            aria-checked={values?.badgeNeedsAction ?? false}
            aria-label="显示需要我处理的数量"
            data-pending={isFieldPending('badgeNeedsAction') ? 'true' : undefined}
            aria-busy={isFieldPending('badgeNeedsAction') || undefined}
            checked={values?.badgeNeedsAction ?? false}
            disabled={!canSave}
            onChange={(event) => persist({ badgeNeedsAction: event.currentTarget.checked })}
          />
        </label>
        <label className="settings-toggle-row">
          <span>在菜单栏显示 Sage 快捷图标</span>
          <input
            type="checkbox"
            className="sg-toggle-input"
            role="switch"
            aria-checked={trayEnabled}
            aria-label="在菜单栏显示 Sage 快捷图标"
            data-testid="toggle-macos-tray"
            data-pending={trayPending ? 'true' : undefined}
            aria-busy={trayPending || undefined}
            checked={trayEnabled}
            disabled={!canSave || trayPending}
            onChange={(event) => toggleMacosTray(event.currentTarget.checked)}
          />
        </label>
      </div>
    </section>
  </section>
}
