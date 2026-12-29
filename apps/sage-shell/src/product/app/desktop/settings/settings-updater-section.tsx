import { useEffect, useState, type ReactNode } from 'react'

import type { UpdateChannel } from '../../../../appservice/contracts.js'
import type { DesktopAppUpdaterStatus } from '../client/client-readout-parsers.js'
import { runDesktopUpdaterAction } from '../session/governance.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { useDesktopLocale } from '../ui/i18n.js'
import type { SettingsController } from './settings-controller.js'

function describeUpdaterStatus(updater: DesktopAppUpdaterStatus | undefined, locale: 'zh' | 'en'): {
  readonly headline: string
  readonly detail: string
} {
  if (updater === undefined) {
    return locale === 'en'
      ? { headline: 'Desktop auto-updates', detail: 'Update status is available once the local runtime finishes connecting.' }
      : { headline: '应用内自动更新', detail: '连接本机服务后即可查看自动更新状态。' }
  }
  switch (updater.state) {
    case 'disabled-unnotarized':
      return locale === 'en'
        ? { headline: 'Manual package upgrades only', detail: 'Automatic in-app updates are enabled only on notarized release builds.' }
        : { headline: '仅公证正式版支持在线更新', detail: '当前为开发或内测未公证构建，暂不检查更新，请通过新版安装包覆盖升级。' }
    case 'unsupported':
      return locale === 'en'
        ? { headline: 'Platform not supported', detail: 'In-app Squirrel.Mac updates are supported on macOS only.' }
        : { headline: '当前系统暂不支持', detail: '应用内自动更新仅在 macOS 公证发行版提供。' }
    case 'unconfigured':
      return locale === 'en'
        ? { headline: 'Update feed not configured', detail: 'No verified release feed URL is configured for this build.' }
        : { headline: '尚未配置更新源', detail: '当前构建未绑定静态发布清单地址，暂不检查更新。' }
    case 'checking':
      return locale === 'en'
        ? { headline: 'Checking for updates…', detail: `Current version ${updater.currentVersion}` }
        : { headline: '正在检查更新…', detail: `当前版本 ${updater.currentVersion}` }
    case 'available':
      return locale === 'en'
        ? { headline: `Update available${updater.availableVersion ? `: ${updater.availableVersion}` : ''}`, detail: updater.releaseNotes ?? 'Downloading notarized release package in the background.' }
        : { headline: `发现可用更新${updater.availableVersion ? `：${updater.availableVersion}` : ''}`, detail: updater.releaseNotes ?? '正在后台下载公证更新包。' }
    case 'downloading':
      return locale === 'en'
        ? { headline: 'Downloading update…', detail: updater.availableVersion ?? 'Preparing signed update package.' }
        : { headline: '正在下载更新…', detail: updater.availableVersion ?? '正在获取已签名公证更新包。' }
    case 'downloaded':
      return locale === 'en'
        ? { headline: `Ready to install${updater.availableVersion ? ` (${updater.availableVersion})` : ''}`, detail: updater.releaseNotes ?? 'Restart Sage to complete installation.' }
        : { headline: `更新已就绪${updater.availableVersion ? `（${updater.availableVersion}）` : ''}`, detail: updater.releaseNotes ?? '重启 Sage 后即可完成更新安装。' }
    case 'up-to-date':
      return locale === 'en'
        ? { headline: 'Sage is up to date', detail: `Version ${updater.currentVersion} matches the latest notarized release.` }
        : { headline: '当前已是最新版本', detail: `版本 ${updater.currentVersion} 已为最新公证发行版。` }
    case 'error': {
      const integrityBlocked = typeof updater.reason === 'string' && updater.reason.includes('完整性校验未通过')
      if (integrityBlocked) {
        return locale === 'en'
          ? { headline: 'Update package integrity check failed', detail: 'Update package integrity check failed. Installation was blocked; click Retry to download again.' }
          : { headline: '更新包完整性校验未通过', detail: updater.reason! }
      }
      return locale === 'en'
        ? { headline: 'Update check could not complete', detail: 'Check network connectivity and retry shortly.' }
        : { headline: '检查更新未完成', detail: '请确认网络连接后重试。' }
    }
    case 'idle':
    default:
      return locale === 'en'
        ? { headline: 'Automatic updates ready', detail: `Current version ${updater.currentVersion}. Click Check for Updates to query the release feed.` }
        : { headline: '自动更新已就绪', detail: `当前版本 ${updater.currentVersion}，可随时手动检查公证更新。` }
  }
}

const UPDATE_CHANNEL_CARDS: readonly {
  readonly id: UpdateChannel
  readonly title: string
  readonly description: string
}[] = [
  { id: 'stable', title: '稳定版通道 (Stable)', description: '面向生产环境，每两周发布一次全量回归版本。' },
  { id: 'beta', title: '先行体验通道 (Beta)', description: '提前体验新工作台组件与实验性多专家编排能力。' },
]

export function SettingsUpdaterSection({
  updater,
  settings,
  activeRunningTasks = 0,
}: {
  readonly updater?: DesktopAppUpdaterStatus | undefined
  readonly settings?: SettingsController
  readonly activeRunningTasks?: number
}): ReactNode {
  const locale = useDesktopLocale()
  const [liveStatus, setLiveStatus] = useState<DesktopAppUpdaterStatus | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [deferredInstall, setDeferredInstall] = useState(false)
  const [actionMessage, setActionMessage] = useState('')
  const [settingsSnap, setSettingsSnap] = useState(() => settings?.snapshot())
  const [channelBusy, setChannelBusy] = useState(false)
  const [channelNote, setChannelNote] = useState('')

  useEffect(() => {
    if (settings === undefined) return
    const unsub = settings.subscribe(setSettingsSnap)
    return unsub
  }, [settings])

  const selectedChannel: UpdateChannel =
    settingsSnap?.read.kind === 'read' && settingsSnap.read.value.uiSession?.updateChannel !== undefined
      ? settingsSnap.read.value.uiSession.updateChannel
      : 'stable'

  const effective = liveStatus ?? updater
  const summary = describeUpdaterStatus(effective, locale)
  const checkEligible = effective !== undefined
    && effective.state !== 'disabled-unnotarized'
    && effective.state !== 'unconfigured'
    && effective.state !== 'unsupported'
  const canInstall = effective?.state === 'downloaded'

  const selectChannel = async (channel: UpdateChannel): Promise<void> => {
    if (channelBusy) return
    if (settings?.saveUiSession === undefined) {
      setChannelNote('当前仅展示，连接本机设置服务后可保存更新通道偏好。')
      return
    }
    setChannelBusy(true)
    setChannelNote('')
    const outcome = await settings.saveUiSession({ updateChannel: channel })
    setChannelBusy(false)
    setChannelNote(
      outcome.outcome === 'saved'
        ? '已保存更新通道偏好，将在公证发布源接入后生效。'
        : '更新通道保存未成功，请重试。',
    )
  }

  const triggerCheck = async (): Promise<void> => {
    if (busy) return
    if (!checkEligible) {
      setActionMessage(summary.detail)
      return
    }
    setBusy(true)
    setActionMessage('')
    const outcome = await runDesktopUpdaterAction({ action: 'check' })
    setBusy(false)
    if (outcome.status !== undefined) setLiveStatus(outcome.status)
    if (outcome.state === 'refused') {
      setActionMessage(locale === 'en' ? 'Unable to check for updates right now.' : '当前构建暂不可检查更新。')
    }
  }

  useEffect(() => {
    if (!deferredInstall || activeRunningTasks > 0 || busy) return
    setDeferredInstall(false)
    setBusy(true)
    void runDesktopUpdaterAction({ action: 'install' }).then((outcome) => {
      if (outcome.status !== undefined) setLiveStatus(outcome.status)
    }).finally(() => setBusy(false))
  }, [deferredInstall, activeRunningTasks, busy])

  const triggerInstall = async (): Promise<void> => {
    if (busy || !canInstall) return
    if (activeRunningTasks > 0) {
      setDeferredInstall(true)
      setActionMessage('当前有运行中任务，完成后自动重启更新')
      return
    }
    setBusy(true)
    setActionMessage('')
    const outcome = await runDesktopUpdaterAction({ action: 'install' })
    setBusy(false)
    if (outcome.status !== undefined) setLiveStatus(outcome.status)
    if (outcome.state === 'refused') {
      setActionMessage(locale === 'en' ? 'Unable to launch installer right now.' : '更新包尚未完成安装准备。')
    }
  }

  const showProgress = effective?.state === 'checking' || effective?.state === 'downloading' || effective?.state === 'downloaded'
  const rawPct = typeof effective?.downloadPercent === 'number' && Number.isFinite(effective.downloadPercent)
    ? Math.max(0, Math.min(100, Math.round(effective.downloadPercent)))
    : null
  const progressPct = effective?.state === 'downloaded' ? 100 : effective?.state === 'downloading' ? (rawPct ?? 64) : 24

  return (
    <section className="settings-observed-group d7-card" aria-label="软件更新" data-updater-panel="true">
      <div className="settings-observed-row">
        <span className="settings-row-text">
          <strong>{summary.headline}</strong>
          <small>{summary.detail}</small>
        </span>
        <div className="page-tools">
          <button
            type="button"
            className={canInstall ? 'text-button' : 'primary-button'}
            aria-label="检查应用更新"
            disabled={busy}
            onClick={() => { void triggerCheck() }}
          >
            {effective?.state === 'error'
              ? (locale === 'en' ? 'Retry' : '重试')
              : (locale === 'en' ? 'Check for Updates' : '检查更新')}
          </button>
          {canInstall ? (
            <button
              type="button"
              className="primary-button"
              aria-label="重启并安装更新"
              disabled={busy}
              onClick={() => { void triggerInstall() }}
            >
              {locale === 'en' ? 'Restart to Update' : '重启并安装更新'}
            </button>
          ) : null}
        </div>
      </div>
      {showProgress ? (
        <div
          className="d7-pt"
          role="progressbar"
          aria-label="更新下载进度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progressPct}
          data-updater-progress="true"
        >
          <div className="d7-pf" style={{ width: `${String(progressPct)}%` }} />
        </div>
      ) : null}
      {actionMessage !== '' ? <p className="page-note" role="status" data-deferred-update={deferredInstall ? 'true' : undefined}>{actionMessage}</p> : null}

      <div className="settings-channel-block">
        <h4>更新通道与安装策略</h4>
        <div className="d7-sg" role="radiogroup" aria-label="更新通道">
          {UPDATE_CHANNEL_CARDS.map((card) => {
            const active = selectedChannel === card.id
            return (
              <button
                key={card.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`settings-strategy-card d7-sc${active ? ' is-selected' : ''}`}
                disabled={channelBusy || settings?.saveUiSession === undefined}
                onClick={() => { void selectChannel(card.id) }}
              >
                <div className="models-section-head">
                  <strong>{card.title}</strong>
                  <StatusDot tone={active ? 'success' : 'neutral'} label={active ? '当前' : '切换'} />
                </div>
                <small>{card.description}</small>
              </button>
            )
          })}
        </div>
        {channelNote !== '' ? <p className="page-note" role="status">{channelNote}</p> : null}
      </div>

      <section className="settings-observed-group" aria-label="发行说明">
        <h4>当前版本发行说明</h4>
        {effective?.releaseNotes ? (
          <p className="page-note">{effective.releaseNotes}</p>
        ) : (
          <ul className="d7-list">
            <li className="d7-row"><div className="partition-row-main"><strong>Side-Chat 独立侧边追问</strong><small>支持在不中断主任务的情况下检索规则并采纳建议。</small></div></li>
            <li className="d7-row"><div className="partition-row-main"><strong>安全写回与审批记忆</strong><small>本地文件写回前自动校验内容完整性，防止并发覆盖。</small></div></li>
            <li className="d7-row"><div className="partition-row-main"><strong>实时用量浮层与离线诊断导出</strong><small>展示非缓存输入与缓存读取占比，诊断包自动脱敏。</small></div></li>
          </ul>
        )}
      </section>

      <section className="settings-observed-group" aria-label="法律与开源声明">
        <details className="matter-admin-details">
          <summary>服务条款</summary>
          <p className="page-note">本地计算、工作区文件与密码钥匙串始终留在当前设备；高风险外部动作受用户显式审批控制。</p>
        </details>
        <details className="matter-admin-details">
          <summary>隐私政策</summary>
          <p className="page-note">模型密钥由本机安全存储加密保管，诊断包与轨迹导出自动剥离本机路径与密钥片段。</p>
        </details>
        <details className="matter-admin-details">
          <summary>第三方开源许可声明</summary>
          <p className="page-note">Sage Desktop 基于 Electron、React、Chromium 与本地开源运行时组件构建，随发行包附带完整许可文本。</p>
        </details>
      </section>
    </section>
  )
}
