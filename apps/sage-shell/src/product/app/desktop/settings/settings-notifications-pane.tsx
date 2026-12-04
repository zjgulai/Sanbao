import { useEffect, useState, type ReactNode } from 'react'

import type { NotificationSettingsValues } from '../../../../appservice/contracts.js'
import { isFeatureWired } from '../../../feature-gate.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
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
  const [snapshot, setSnapshot] = useState<SettingsControllerSnapshot | null>(settings?.snapshot() ?? null)
  const [readKind, setReadKind] = useState<'pending' | 'read' | 'unavailable'>(settings === undefined ? 'unavailable' : 'pending')
  const [saveNotice, setSaveNotice] = useState<string | null>(null)

  useEffect(() => {
    if (settings === undefined) return
    const unsubscribe = settings.subscribe((next) => {
      setSnapshot(next)
      setReadKind(next.read.kind === 'read' ? 'read' : 'unavailable')
    })
    void settings.refresh()
    return unsubscribe
  }, [settings])

  const values: NotificationSettingsValues | null =
    snapshot?.read.kind === 'read' ? snapshot.read.value.notifications : null
  const saving = snapshot?.saving ?? false
  const canSave = settings !== undefined && settings.saveNotifications !== undefined && values !== null && !saving

  const persist = (patch: Partial<NotificationSettingsValues>): void => {
    if (settings?.saveNotifications === undefined) {
      setSaveNotice('当前仅展示，修改不会保存到本机。')
      return
    }
    void settings.saveNotifications(patch).then((result) => {
      setSaveNotice(result.outcome === 'saved' ? '已保存' : '没保存成功，请检查填写内容')
    })
  }

  const headerNote = settings === undefined
    ? `${DESKTOP_COPY.settings.notificationsSubtitle}（当前只读）`
    : readKind === 'pending'
      ? `${DESKTOP_COPY.settings.notificationsSubtitle}（正在加载…）`
      : readKind === 'read'
        ? DESKTOP_COPY.settings.notificationsSubtitle
        : `${DESKTOP_COPY.settings.notificationsSubtitle}（设置没加载出来）`

  return <section className="settings-observed settings-notifications" aria-label="通知">
    <header>
      <h2>通知</h2>
      <p>{headerNote}</p>
      {saveNotice !== null ? <p className="settings-observed-note" role="status">{saveNotice}</p> : null}
    </header>

    <section className="settings-observed-group" aria-label="通知方式">
      <h3>通知方式</h3>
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
                const checked = values !== null && matrixValue(values, row.key, channel.key)
                const emailLocked = channel.key === 'email' && !isFeatureWired('notifications.email')
                return <td key={channel.key}>
                  <input
                    type="checkbox"
                    aria-label={`${row.label} · ${channel.label}`}
                    checked={checked}
                    disabled={!canSave || emailLocked}
                    onChange={(event) => persist({ [cellKey(row.key, channel.key)]: event.currentTarget.checked })}
                  />
                </td>
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <FeatureGateNotice gateId="notifications.email" variant="inline" />
    </section>

    <section className="settings-observed-group" aria-label="勿扰时段">
      <h3>勿扰时段</h3>
      <label className="settings-toggle-row">
        <input
          type="checkbox"
          aria-label="启用勿扰时段"
          checked={values?.dndEnabled ?? false}
          disabled={!canSave}
          onChange={(event) => persist({ dndEnabled: event.currentTarget.checked })}
        />
        <span>勿扰期间只保留“需要我处理”的系统推送</span>
      </label>
      <p className="settings-notification-window">
        {values !== null ? (
          <>
            <input type="time" aria-label="勿扰开始时间" value={values.dndStart} disabled={!canSave}
              onChange={(event) => persist({ dndStart: event.currentTarget.value })} />
            {' – '}
            <input type="time" aria-label="勿扰结束时间" value={values.dndEnd} disabled={!canSave}
              onChange={(event) => persist({ dndEnd: event.currentTarget.value })} />
          </>
        ) : (
          '22:00 – 08:00'
        )}
      </p>
    </section>

    <section className="settings-observed-group" aria-label="App 图标角标">
      <h3>App 图标角标</h3>
      <label className="settings-toggle-row">
        <input
          type="checkbox"
          aria-label="显示需要我处理的数量"
          checked={values?.badgeNeedsAction ?? false}
          disabled={!canSave}
          onChange={(event) => persist({ badgeNeedsAction: event.currentTarget.checked })}
        />
        <span>显示“需要我处理”的数量</span>
      </label>
    </section>
  </section>
}
