/**
 * Stage 2 extra IM platform credential drawers (DingTalk robot + Telegram Bot),
 * kept separate from `inbox-channels-section.tsx` so both files stay compact and modular.
 */
import { useEffect, useState, type ReactNode } from 'react'

import { explainRefusal } from '../ui/reason-copy.js'
import {
  DINGTALK_PLATFORM_CREDENTIAL,
  TELEGRAM_PLATFORM_CREDENTIAL,
  describePlatformCredential,
  saveDingtalkCredential,
  saveTelegramBotCredential,
  type PlatformCredentialRead,
} from './inbox-platform-credential.js'

export function InboxExtraPlatformCredentials({
  formatStatus,
}: {
  readonly formatStatus: (read: PlatformCredentialRead | 'loading') => string
}): ReactNode {
  const [dtCred, setDtCred] = useState<PlatformCredentialRead | 'loading'>('loading')
  const [dtOpen, setDtOpen] = useState(false)
  const [dtSecret, setDtSecret] = useState('')
  const [dtToken, setDtToken] = useState('')
  const [dtBusy, setDtBusy] = useState(false)
  const [dtNotice, setDtNotice] = useState<string | null>(null)

  const [tgCred, setTgCred] = useState<PlatformCredentialRead | 'loading'>('loading')
  const [tgOpen, setTgOpen] = useState(false)
  const [tgToken, setTgToken] = useState('')
  const [tgBusy, setTgBusy] = useState(false)
  const [tgNotice, setTgNotice] = useState<string | null>(null)

  useEffect(() => {
    void describePlatformCredential(DINGTALK_PLATFORM_CREDENTIAL).then(setDtCred)
    void describePlatformCredential(TELEGRAM_PLATFORM_CREDENTIAL).then(setTgCred)
  }, [])

  const submitDingtalk = async () => {
    const secret = dtSecret.trim()
    const accessToken = dtToken.trim()
    if (secret === '' || secret.length > 128) {
      setDtNotice('请填写钉钉机器人加签密钥。')
      return
    }
    if (JSON.stringify({ verifyKey: secret, secret, ...(accessToken === '' ? {} : { accessToken }) }).length > 512) {
      setDtNotice('凭据材料超长：合成值需在 512 字符以内，请缩短参数。')
      return
    }
    setDtBusy(true)
    setDtNotice(null)
    try {
      const result = await saveDingtalkCredential(secret, accessToken)
      if (result.kind === 'saved') {
        setDtSecret('')
        setDtToken('')
        setDtOpen(false)
        setDtCred(await describePlatformCredential(DINGTALK_PLATFORM_CREDENTIAL))
        return
      }
      setDtNotice(result.kind === 'refused'
        ? explainRefusal('钉钉密钥没保存', result.code ?? 'unrecognised')
        : '暂时连不上密钥服务，没保存成功。')
    } finally {
      setDtBusy(false)
    }
  }

  const submitTelegram = async () => {
    const token = tgToken.trim()
    if (token === '' || !token.includes(':') || token.length > 256) {
      setTgNotice('请填写有效的 Telegram 机器人密钥。')
      return
    }
    setTgBusy(true)
    setTgNotice(null)
    try {
      const result = await saveTelegramBotCredential(token)
      if (result.kind === 'saved') {
        setTgToken('')
        setTgOpen(false)
        setTgCred(await describePlatformCredential(TELEGRAM_PLATFORM_CREDENTIAL))
        return
      }
      setTgNotice(result.kind === 'refused'
        ? explainRefusal('Telegram 机器人密钥没保存', result.code ?? 'unrecognised')
        : '暂时连不上密钥服务，没保存成功。')
    } finally {
      setTgBusy(false)
    }
  }

  return <>
    <div className="inbox-platform-credential-head">
      <strong>钉钉机器人授权</strong>
      <span className="matter-partition-links">
        <span className="control-item-badge">{formatStatus(dtCred)}</span>
      </span>
      <button type="button" className="text-button" disabled={dtBusy}
        aria-label={dtOpen ? '收起钉钉配置' : '配置钉钉机器人授权'}
        onClick={() => setDtOpen((open) => !open)}>
        {dtOpen ? '收起' : dtCred !== 'loading' && dtCred.kind === 'read' && dtCred.configured ? '更新' : '配置'}
      </button>
    </div>
    {dtOpen
      ? <div className="inbox-channel-form" role="form" aria-label="钉钉机器人授权">
        <label className="inbox-field">
          <span>加签密钥（Secret）</span>
          <input type="password" value={dtSecret} aria-label="钉钉加签密钥" aria-required="true" placeholder="SECxxxxxxxxxxxxxxxx"
            onChange={(event) => setDtSecret(event.currentTarget.value)} />
        </label>
        <label className="inbox-field">
          <span>群机器人访问令牌（可选，用于外发回复）</span>
          <input type="password" value={dtToken} aria-label="钉钉机器人访问令牌" placeholder="输入自定义机器人访问令牌（可选）"
            onChange={(event) => setDtToken(event.currentTarget.value)} />
        </label>
        <div className="inbox-channel-form-actions">
          <button type="button" className="primary-button" disabled={dtBusy || dtSecret.trim() === ''}
            aria-label="保存钉钉密钥" aria-describedby="inbox-dingtalk-credential-note" onClick={() => { void submitDingtalk() }}>保存钉钉密钥</button>
          <button type="button" className="text-button" disabled={dtBusy}
            aria-label="取消钉钉配置" onClick={() => setDtOpen(false)}>取消</button>
        </div>
        <p id="inbox-dingtalk-credential-note" className="page-note">加签密钥必填，机器人访问令牌可选。填好后保存，密钥只存在系统加密库中。</p>
        {dtNotice !== null ? <p className="workspace-note" role="alert">{dtNotice}</p> : null}
      </div>
      : null}

    <div className="inbox-platform-credential-head">
      <strong>Telegram 机器人授权</strong>
      <span className="matter-partition-links">
        <span className="control-item-badge">{formatStatus(tgCred)}</span>
      </span>
      <button type="button" className="text-button" disabled={tgBusy}
        aria-label={tgOpen ? '收起 Telegram 配置' : '配置 Telegram 机器人授权'}
        onClick={() => setTgOpen((open) => !open)}>
        {tgOpen ? '收起' : tgCred !== 'loading' && tgCred.kind === 'read' && tgCred.configured ? '更新' : '配置'}
      </button>
    </div>
    {tgOpen
      ? <div className="inbox-channel-form" role="form" aria-label="Telegram 机器人授权">
        <label className="inbox-field">
          <span>机器人密钥</span>
          <input type="password" value={tgToken} aria-label="Telegram 机器人密钥" aria-required="true" placeholder="123456789:AAHxxxxxxxx"
            onChange={(event) => setTgToken(event.currentTarget.value)} />
        </label>
        <div className="inbox-channel-form-actions">
          <button type="button" className="primary-button" disabled={tgBusy || !tgToken.trim().includes(':')}
            aria-label="保存 Telegram 机器人密钥" aria-describedby="inbox-telegram-credential-note" onClick={() => { void submitTelegram() }}>保存机器人密钥</button>
          <button type="button" className="text-button" disabled={tgBusy}
            aria-label="取消 Telegram 配置" onClick={() => setTgOpen(false)}>取消</button>
        </div>
        <p id="inbox-telegram-credential-note" className="page-note">机器人密钥必填。仅保存在系统加密库中，用于拉取消息与确认后回复。</p>
        {tgNotice !== null ? <p className="workspace-note" role="alert">{tgNotice}</p> : null}
      </div>
      : null}
  </>
}
