import { useEffect, useState, type ReactNode } from 'react'

import {
  INBOX_CHANNEL_SOURCE_LABELS,
  INBOX_CHANNEL_STATUS_LABELS,
  INBOX_CHANNEL_TYPE_LABELS,
  INBOX_DELIVERY_MODE_LABELS,
  fetchInboxChannels,
  postInboxChannel,
  type InboxChannelEntry,
  type InboxChannelType,
  type InboxChannelsReadResult,
  type InboxDeliveryMode,
} from './inbox-directory.js'
import {
  FEISHU_PLATFORM_CREDENTIAL,
  WECOM_PLATFORM_CREDENTIAL,
  describePlatformCredential,
  platformCredentialNameFor,
  saveFeishuAppCredential,
  saveWecomWebhookCredential,
  type PlatformCredentialRead,
} from './inbox-platform-credential.js'
import { InboxExtraPlatformCredentials } from './inbox-extra-platform-credentials.js'
import { RemoteApprovalArming } from './remote-approval-arming.js'
import { formatRelativeTime } from '../ui/relative-time.js'
import { explainRefusal } from '../ui/reason-copy.js'

/** S047/S051/S052 (Figma 收件 › 消息渠道): the channel-configuration section over
 *  `/.sage/inbox/channels`. Every card is a real store record — feishu/wecom type,
 *  file or platform source (ADR-0515), and the approved local-first poll wake policy.
 *  The 平台凭据 card writes the Feishu app credential through `/.sage/credentials`
 *  (value crosses once, never returns). Unavailable reads show the named code;
 *  writes re-read the route afterwards — the receipt is never painted as the list. */

const STATUS_TONE: Record<string, string> = {
  active: 'settings-models-status-ok',
  paused: '',
  error: 'settings-models-status-bad',
}

/** Poll outcomes and config writes land in the main-side store; nothing pushes them
 *  here, so the section re-reads on the same slow cadence as the message ledger —
 *  「上次轮询」stays honest without a remount. */
const INBOX_CHANNELS_POLL_MS = 15_000

function pollLabel(channel: InboxChannelEntry): string {
  if (channel.wakePolicy.mode === 'webhook') return '本机消息回调'
  if (channel.wakePolicy.mode === 'websocket') return '飞书长连接'
  return `本地轮询 · 每 ${String(channel.wakePolicy.intervalSec)} 秒`
}

function deliveryLabel(channel: InboxChannelEntry): string {
  return `新消息：${INBOX_DELIVERY_MODE_LABELS[channel.deliveryMode]}`
}

function credentialLabel(channel: InboxChannelEntry): string {
  return channel.credentialsRef === null ? '未填授权密钥' : '已配置授权密钥'
}

function platformCredentialLabel(read: PlatformCredentialRead | 'loading'): string {
  if (read === 'loading') return '正在读取授权状态…'
  if (read.kind === 'unavailable') return explainRefusal('授权状态没读到', read.code ?? 'unrecognised')
  if (!read.configured) return '未配置'
  return '已配置（本机保存）'
}

function lastPollLabel(channel: InboxChannelEntry): string {
  if (channel.lastError !== null) return `上次轮询失败：${channel.lastError}`
  const at = channel.lastPollAt === null ? null : formatRelativeTime(channel.lastPollAt)
  return at === null ? '尚未轮询' : `上次轮询 ${at}`
}

export function InboxChannelsSection({
  onChannelsChange,
}: {
  readonly onChannelsChange?: (channels: readonly InboxChannelEntry[]) => void
} = {}): ReactNode {
  const [snapshot, setSnapshot] = useState<InboxChannelsReadResult | 'loading'>('loading')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [draftType, setDraftType] = useState<InboxChannelType>('feishu')
  const [draftSource, setDraftSource] = useState<'file' | 'platform'>('platform')
  const [draftName, setDraftName] = useState('')
  const [draftChatId, setDraftChatId] = useState('')
  const [draftInterval, setDraftInterval] = useState('300')
  const [draftFeishuWakeMode, setDraftFeishuWakeMode] = useState<'poll' | 'websocket'>('poll')
  const [draftDelivery, setDraftDelivery] = useState<InboxDeliveryMode>('realtime')
  const [credential, setCredential] = useState<PlatformCredentialRead | 'loading'>('loading')
  const [credentialOpen, setCredentialOpen] = useState(false)
  const [credAppId, setCredAppId] = useState('')
  const [credAppSecret, setCredAppSecret] = useState('')
  const [credBusy, setCredBusy] = useState(false)
  const [credNotice, setCredNotice] = useState<string | null>(null)
  const [wecomCred, setWecomCred] = useState<PlatformCredentialRead | 'loading'>('loading')
  const [wecomCredOpen, setWecomCredOpen] = useState(false)
  const [wecomVerifyKey, setWecomVerifyKey] = useState('')
  const [wecomHmacSecret, setWecomHmacSecret] = useState('')
  const [wecomWebhookKey, setWecomWebhookKey] = useState('')
  const [wecomCredBusy, setWecomCredBusy] = useState(false)
  const [wecomCredNotice, setWecomCredNotice] = useState<string | null>(null)

  const reload = () => { void fetchInboxChannels().then(setSnapshot) }
  useEffect(() => {
    reload()
    void describePlatformCredential(FEISHU_PLATFORM_CREDENTIAL).then(setCredential)
    void describePlatformCredential(WECOM_PLATFORM_CREDENTIAL).then(setWecomCred)
    const timer = setInterval(reload, INBOX_CHANNELS_POLL_MS)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    if (snapshot !== 'loading' && snapshot.state === 'read') {
      onChannelsChange?.(snapshot.channels)
    }
  }, [snapshot, onChannelsChange])

  const write = async (body: Record<string, unknown>) => {
    setBusy(true)
    setNotice(null)
    try {
      const result = await postInboxChannel(body)
      if (result.state === 'saved') {
        reload()
        return true
      }
      setNotice(result.message ?? explainRefusal('写入未保存', result.code ?? result.state))
      return false
    } finally {
      setBusy(false)
    }
  }

  const submitCreate = async () => {
    const interval = Number.parseInt(draftInterval, 10)
    const platform = draftSource === 'platform'
    const isWecomWebhook = platform && draftType === 'wecom'
    const isDingtalkWebhook = platform && draftType === 'dingtalk'
    const isWebhookChannel = isWecomWebhook || isDingtalkWebhook
    const isFeishuWs = platform && draftType === 'feishu' && draftFeishuWakeMode === 'websocket'
    const ok = await write({
      action: 'channel-create',
      type: draftType,
      name: draftName.trim(),
      source: draftSource,
      ...(platform
        ? {
            ...(draftChatId.trim() === '' ? {} : { chatId: draftChatId.trim() }),
            credentialsRef: platformCredentialNameFor(draftType),
          }
        : {}),
      wakePolicy: isWebhookChannel
        ? { mode: 'webhook', intervalSec: 300 }
        : isFeishuWs
          ? { mode: 'websocket', intervalSec: 300 }
          : { mode: 'poll', intervalSec: Number.isSafeInteger(interval) ? interval : 300 },
      deliveryMode: draftDelivery,
    })
    if (ok) {
      setAdding(false)
      setDraftName('')
      setDraftChatId('')
      setDraftSource('platform')
      setDraftInterval('300')
      setDraftFeishuWakeMode('poll')
      setDraftDelivery('realtime')
    }
  }

  const submitWecomCredential = async () => {
    const verifyKey = wecomVerifyKey.trim()
    const hmacSecret = wecomHmacSecret.trim()
    const webhookKey = wecomWebhookKey.trim()
    if (verifyKey === '' || verifyKey.length > 128) {
      setWecomCredNotice('请填写企业微信校验密钥。')
      return
    }
    if (JSON.stringify({
      verifyKey,
      ...(hmacSecret === '' ? {} : { hmacSecret }),
      ...(webhookKey === '' ? {} : { webhookKey }),
    }).length > 512) {
      setWecomCredNotice('密钥内容过长：请控制在 512 字符以内。')
      return
    }
    setWecomCredBusy(true)
    setWecomCredNotice(null)
    try {
      const result = await saveWecomWebhookCredential(verifyKey, hmacSecret, webhookKey)
      if (result.kind === 'saved') {
        setWecomVerifyKey('')
        setWecomHmacSecret('')
        setWecomWebhookKey('')
        setWecomCredOpen(false)
        setWecomCred(await describePlatformCredential(WECOM_PLATFORM_CREDENTIAL))
        return
      }
      setWecomCredNotice(result.kind === 'refused'
        ? explainRefusal('企业微信密钥没保存', result.code ?? 'unrecognised')
        : '暂时连不上密钥服务，没保存成功。')
    } finally {
      setWecomCredBusy(false)
    }
  }

  const submitCredential = async () => {
    const appId = credAppId.trim()
    const appSecret = credAppSecret.trim()
    // Mirror the two contracts the value crosses: the provider parses appId ≤128 /
    // appSecret ≤512 (inbox-provider-platform.ts), the credential store accepts a
    // trimmed 8–512 char value with no control characters — the composed JSON must fit.
    if (appId === '' || appId.length > 128 || appSecret === '') {
      setCredNotice('请填写飞书应用的应用编号与应用密钥。')
      return
    }
    if (JSON.stringify({ appId, appSecret }).length > 512) {
      setCredNotice('密钥内容过长：请控制在 512 字符以内。')
      return
    }
    setCredBusy(true)
    setCredNotice(null)
    try {
      const result = await saveFeishuAppCredential(appId, appSecret)
      if (result.kind === 'saved') {
        setCredAppId('')
        setCredAppSecret('')
        setCredentialOpen(false)
        setCredential(await describePlatformCredential(FEISHU_PLATFORM_CREDENTIAL))
        return
      }
      setCredNotice(result.kind === 'refused'
        ? explainRefusal('授权信息没保存', result.code ?? 'unrecognised')
        : '暂时连不上密钥服务，没保存成功。')
    } finally {
      setCredBusy(false)
    }
  }

  const channels = snapshot !== 'loading' && snapshot.state === 'read' ? snapshot.channels : []
  const isWecomWebhook = draftType === 'wecom' && draftSource === 'platform'
  const isDingtalkWebhook = draftType === 'dingtalk' && draftSource === 'platform'
  const isWebhookChannel = isWecomWebhook || isDingtalkWebhook
  const isFeishuWs = draftType === 'feishu' && draftSource === 'platform' && draftFeishuWakeMode === 'websocket'
  const isTelegram = draftType === 'telegram' && draftSource === 'platform'

  return <section className="inbox-channels" aria-label="消息渠道">
    <header className="inbox-channels-header">
      <div>
        <h2>消息渠道</h2>
        <p className="page-note">从本地文件夹、飞书、企业微信、钉钉或 Telegram 收发消息并转成待办。</p>
      </div>
      <button type="button" className="sg-button sg-button-secondary" disabled={busy}
        aria-label="添加消息渠道" onClick={() => setAdding((open) => !open)}>
        {adding ? '收起' : '添加渠道'}
      </button>
    </header>

    <div className="inbox-platform-credential" aria-label="平台授权">
      <div className="inbox-platform-credential-head">
        <strong>飞书审批机器人回调与授权</strong>
        <span className="matter-partition-links">
          <span className="control-item-badge">{platformCredentialLabel(credential)}</span>
        </span>
        <button type="button" className="text-button" disabled={credBusy}
          aria-label={credentialOpen ? '收起授权配置' : '配置飞书应用授权'}
          onClick={() => setCredentialOpen((open) => !open)}>
          {credentialOpen ? '收起' : credential !== 'loading' && credential.kind === 'read' && credential.configured ? '更新' : '配置'}
        </button>
      </div>
      {credentialOpen
        ? <div className="inbox-channel-form" role="form" aria-label="飞书应用授权">
          <label className="inbox-field">
            <span>应用编号</span>
            <input type="text" value={credAppId} aria-label="飞书应用编号" aria-required="true" placeholder="cli_xxxxxxxxxxxxxxxx"
              onChange={(event) => setCredAppId(event.currentTarget.value)} />
          </label>
          <label className="inbox-field">
            <span>应用密钥</span>
            <input type="password" value={credAppSecret} aria-label="飞书应用密钥" aria-required="true" placeholder="输入飞书应用的应用密钥"
              onChange={(event) => setCredAppSecret(event.currentTarget.value)} />
          </label>
          <div className="inbox-channel-form-actions">
            <button type="button" className="primary-button" disabled={credBusy || credAppId.trim() === '' || credAppSecret.trim() === ''}
              aria-label="保存飞书授权" aria-describedby="inbox-feishu-credential-note" onClick={() => { void submitCredential() }}>保存授权</button>
            <button type="button" className="text-button" disabled={credBusy}
              aria-label="取消授权配置" onClick={() => setCredentialOpen(false)}>取消</button>
          </div>
          <p id="inbox-feishu-credential-note" className="page-note">应用编号与应用密钥必填。填写这两项后才能保存授权。密钥只保存在系统加密库中，所有飞书渠道共用，不会明文显示。</p>
          {credNotice !== null ? <p className="workspace-note" role="alert">{credNotice}</p> : null}
        </div>
        : null}
      <hr className="inbox-channel-divider" />
      <div className="inbox-platform-credential-head">
        <strong>企业微信通知与回调验签</strong>
        <span className="matter-partition-links">
          <span className="control-item-badge">{platformCredentialLabel(wecomCred)}</span>
        </span>
        <button type="button" className="text-button" disabled={wecomCredBusy}
          aria-label={wecomCredOpen ? '收起企业微信配置' : '配置企业微信验签'}
          onClick={() => setWecomCredOpen((open) => !open)}>
          {wecomCredOpen ? '收起' : wecomCred !== 'loading' && wecomCred.kind === 'read' && wecomCred.configured ? '更新' : '配置'}
        </button>
      </div>
      {wecomCredOpen
        ? <div className="inbox-channel-form" role="form" aria-label="企业微信回调验签">
          <label className="inbox-field">
            <span>校验密钥</span>
            <input type="password" value={wecomVerifyKey} aria-label="企业微信校验密钥" aria-required="true" placeholder="输入企业微信后台配置的校验密钥"
              onChange={(event) => setWecomVerifyKey(event.currentTarget.value)} />
          </label>
          <label className="inbox-field">
            <span>签名密钥（可选）</span>
            <input type="password" value={wecomHmacSecret} aria-label="企业微信签名密钥" placeholder="用于校验企业微信回调签名（可选）"
              onChange={(event) => setWecomHmacSecret(event.currentTarget.value)} />
          </label>
          <label className="inbox-field">
            <span>群机器人回调密钥（可选，用于确认后外发回复）</span>
            <input type="password" value={wecomWebhookKey} aria-label="企业微信机器人回调密钥" placeholder="用于确认后外发企业微信群回复（可选）"
              onChange={(event) => setWecomWebhookKey(event.currentTarget.value)} />
          </label>
          <div className="inbox-channel-form-actions">
            <button type="button" className="primary-button" disabled={wecomCredBusy || wecomVerifyKey.trim() === ''}
              aria-label="保存企业微信密钥" aria-describedby="inbox-wecom-credential-note" onClick={() => { void submitWecomCredential() }}>保存企业微信密钥</button>
            <button type="button" className="text-button" disabled={wecomCredBusy}
              aria-label="取消企业微信配置" onClick={() => setWecomCredOpen(false)}>取消</button>
          </div>
          <p id="inbox-wecom-credential-note" className="page-note">校验密钥必填，签名密钥可选。填好后才能保存企业微信密钥。密钥只保存在系统加密库中，供本机企业微信回调服务核对签名，不会明文回显。</p>
          {wecomCredNotice !== null ? <p className="workspace-note" role="alert">{wecomCredNotice}</p> : null}
        </div>
        : null}
      <hr className="inbox-channel-divider" />
      <InboxExtraPlatformCredentials formatStatus={platformCredentialLabel} />
      <p className="page-note">本地文件投递收件目录示例：~/Documents/Sage-Inbox（每条外部消息写入一个消息文件，按轮询间隔自动导入收件箱）。</p>
    </div>

    {adding
      ? <div className="inbox-channel-form" role="form" aria-label="新建消息渠道">
        <label className="inbox-field">
          <span>渠道类型</span>
          <select value={draftType} aria-label="渠道类型"
            onChange={(event) => setDraftType(event.currentTarget.value as InboxChannelType)}>
            <option value="feishu">飞书</option>
            <option value="wecom">企业微信</option>
            <option value="dingtalk">钉钉</option>
            <option value="telegram">Telegram</option>
          </select>
        </label>
        <label className="inbox-field">
          <span>接入方式</span>
          <select value={draftSource} aria-label="接入方式"
            onChange={(event) => setDraftSource(event.currentTarget.value as 'file' | 'platform')}>
            <option value="file">文件投放（本机目录）</option>
            <option value="platform">平台接入（飞书/企业微信/钉钉/Telegram）</option>
          </select>
        </label>
        <label className="inbox-field">
          <span>名称</span>
          <input type="text" value={draftName} aria-label="渠道名称" aria-required="true" placeholder="例如：产品讨论群"
            onChange={(event) => setDraftName(event.currentTarget.value)} />
        </label>
        {draftSource === 'platform'
          ? isWecomWebhook
            ? <p className="page-note">
              {`企业微信平台接入采用本机消息回调，保存后自动生成接收地址，并使用上方配置的企业微信密钥核对来源。`}
            </p>
            : isDingtalkWebhook
              ? <p className="page-note">
                {`钉钉平台接入采用本机消息回调，保存后自动生成接收地址，并使用上方配置的钉钉密钥核对来源。`}
              </p>
            : <>
              {draftType === 'feishu'
                ? <label className="inbox-field">
                  <span>接收方式</span>
                  <select value={draftFeishuWakeMode} aria-label="飞书接收方式"
                    onChange={(event) => setDraftFeishuWakeMode(event.currentTarget.value as 'poll' | 'websocket')}>
                    <option value="poll">定时轮询</option>
                    <option value="websocket">飞书长连接（免公网）</option>
                  </select>
                </label>
                : null}
              <label className="inbox-field">
                <span>{isFeishuWs || isTelegram ? '会话编号（可选）' : '会话编号'}</span>
                <input type="text" value={draftChatId} aria-label="平台会话编号" aria-required={isFeishuWs || isTelegram ? undefined : 'true'}
                  placeholder={isTelegram ? '例如：-100123456789（留空接收全部会话）' : '例如：oc_xxxxxxxxxxxxxxxx'}
                  onChange={(event) => setDraftChatId(event.currentTarget.value)} />
              </label>
              <p className="page-note">
                {`授权信息请在上方「平台授权」中完成配置；${isFeishuWs ? '长连接模式下无需公网回调地址' : '未配置时会提示需要先完成授权'}。`}
              </p>
            </>
          : null}
        {isWebhookChannel || isFeishuWs ? null : (
          <label className="inbox-field">
            <span>轮询间隔（秒）</span>
            <input type="number" min={30} max={3600} step={30} value={draftInterval} aria-label="轮询间隔秒数"
              onChange={(event) => setDraftInterval(event.currentTarget.value)} />
          </label>
        )}
        <label className="inbox-field">
          <span>新消息通知</span>
          <select value={draftDelivery} aria-label="新消息通知策略"
            onChange={(event) => setDraftDelivery(event.currentTarget.value as InboxDeliveryMode)}>
            <option value="realtime">实时通知</option>
            <option value="digest">摘要通知</option>
            <option value="silent">静默（只入账）</option>
          </select>
        </label>
        <div className="inbox-channel-form-actions">
          <button type="button" className="primary-button"
            disabled={busy || draftName.trim() === '' || (draftSource === 'platform' && !isWebhookChannel && !isFeishuWs && !isTelegram && draftChatId.trim() === '')}
            aria-label="保存新渠道" aria-describedby="inbox-channel-required-note" onClick={() => { void submitCreate() }}>保存渠道</button>
          <button type="button" className="text-button" disabled={busy}
            aria-label="取消新建渠道" onClick={() => setAdding(false)}>取消</button>
        </div>
        <p id="inbox-channel-required-note" className="page-note">{draftSource === 'platform'
          ? `${isWebhookChannel || isFeishuWs || isTelegram ? '名称必填' : '名称与会话 ID 必填'}。填好后才能保存渠道。授权信息只保存在系统密钥库里，不会出现在渠道列表里。`
          : '名称必填。填好后才能保存渠道。请将消息文件放入该渠道的收件目录（如 ~/Documents/Sage-Inbox），Sage 会定时导入。'}</p>
      </div>
      : null}

    {snapshot === 'loading'
      ? <p className="workspace-note" role="status">正在加载消息渠道…</p>
      : snapshot.state !== 'read'
        ? <p className="workspace-note" role="status" data-reason={snapshot.code ?? 'inbox-channels-unavailable'}>消息渠道没加载出来，请刷新再试。</p>
        : channels.length === 0
          ? <div className="sg-empty" role="status">
            <h3>还没有接入消息渠道。</h3>
            <p>添加渠道后，把每条消息写成一个消息文件放进该渠道的收件目录，Sage 会按你设定的间隔在本机读取；也可以接入飞书平台真实拉取消息。</p>
          </div>
          : <ul className="inbox-channel-list" aria-label="已配置消息渠道">
            {channels.map((channel) => <li className="inbox-channel-card" key={channel.channelId} data-channel-id={channel.channelId}>
              <div className="inbox-channel-main">
                <div className="inbox-channel-row-head">
                  <strong>{INBOX_CHANNEL_TYPE_LABELS[channel.type]} · {channel.name}</strong>
                  <button
                    type="button"
                    role="switch"
                    className={`switch-pill${channel.status === 'active' ? ' active' : ''}`}
                    aria-checked={channel.status === 'active'}
                    aria-label={`切换渠道开关 ${channel.name}`}
                    title={channel.status === 'active' ? `暂停渠道 ${channel.name}` : `启用渠道 ${channel.name}`}
                    disabled={busy}
                    onClick={() => {
                      void write({
                        action: 'channel-update',
                        channelId: channel.channelId,
                        status: channel.status === 'active' ? 'paused' : 'active',
                      })
                    }}
                  />
                </div>
                <span className="matter-partition-links">
                  <span className={`control-item-badge ${STATUS_TONE[channel.status] ?? ''}`}>{INBOX_CHANNEL_STATUS_LABELS[channel.status]}</span>
                  <span className="control-item-badge">{INBOX_CHANNEL_SOURCE_LABELS[channel.source]}</span>
                  <span className="control-item-badge">{pollLabel(channel)}</span>
                  <span className="control-item-badge">{deliveryLabel(channel)}</span>
                </span>
                <small>{credentialLabel(channel)} · {lastPollLabel(channel)}</small>
                {channel.chatId === null || channel.chatId === undefined
                  ? null
                  : <small>会话编号：{channel.chatId}</small>}
                {channel.dropDirectory === null || channel.dropDirectory === undefined
                  ? null
                  : <small>收件目录：{channel.dropDirectory}</small>}
                {channel.webhookEndpoint === null || channel.webhookEndpoint === undefined
                  ? null
                  : <small>消息接收地址：{channel.webhookEndpoint}</small>}
              </div>
              <RemoteApprovalArming channel={channel} busy={busy} onWrite={write} />
              <div className="inbox-channel-actions">
                <select className="inbox-delivery-select" value={channel.deliveryMode} disabled={busy}
                  aria-label={`新消息通知策略 ${channel.name}`}
                  onChange={(event) => { void write({ action: 'channel-update', channelId: channel.channelId, deliveryMode: event.currentTarget.value }) }}>
                  <option value="realtime">实时通知</option>
                  <option value="digest">摘要通知</option>
                  <option value="silent">静默</option>
                </select>
                {channel.status === 'paused'
                  ? <button type="button" className="text-button" disabled={busy}
                    aria-label={`恢复渠道 ${channel.name}`}
                    onClick={() => { void write({ action: 'channel-update', channelId: channel.channelId, status: 'active' }) }}>恢复</button>
                  : <button type="button" className="text-button" disabled={busy}
                    aria-label={`暂停渠道 ${channel.name}`}
                    onClick={() => { void write({ action: 'channel-update', channelId: channel.channelId, status: 'paused' }) }}>暂停</button>}
                <button type="button" className="text-button danger-button" disabled={busy}
                  aria-label={`移除渠道 ${channel.name}`}
                  onClick={() => { void write({ action: 'channel-remove', channelId: channel.channelId }) }}>移除</button>
              </div>
            </li>)}
          </ul>}

    {notice !== null ? <p className="workspace-note" role="alert">{notice}</p> : null}
  </section>
}
