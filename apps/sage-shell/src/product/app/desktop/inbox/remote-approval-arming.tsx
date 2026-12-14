import { useState, type ReactNode } from 'react'

import type { InboxChannelEntry } from './inbox-directory.js'

/** S054: arm or revoke one IM principal for remote approval on a platform channel. The principal
 *  id is write-only on this surface: the channel read projection only carries the boolean
 *  `remoteApprovalArmed`, and the grant lives in process memory for this boot only. */
export function RemoteApprovalArming({
  channel,
  busy,
  onWrite,
}: {
  readonly channel: InboxChannelEntry
  readonly busy: boolean
  readonly onWrite: (body: Record<string, unknown>) => Promise<boolean>
}): ReactNode {
  const [principalId, setPrincipalId] = useState('')
  if (channel.source !== 'platform') return null
  const trimmed = principalId.trim()
  const armed = channel.remoteApprovalArmed === true
  const submit = async (flag: boolean): Promise<void> => {
    if (trimmed === '') return
    const ok = await onWrite({
      action: 'remote-approver-arm',
      channelId: channel.channelId,
      principalId: trimmed,
      armed: flag,
    })
    if (ok) setPrincipalId('')
  }
  return (
    <div className="inbox-remote-arming" data-remote-approval-arming={armed ? 'armed' : 'idle'}>
      <small>远程审批：{armed ? '已开启（本次启动有效，重启后需重新授权）' : '未开启'}</small>
      <input
        type="text"
        value={principalId}
        aria-label={`远程审批主体 ${channel.name}`}
        placeholder="IM 发信人主体 ID（如 ou_xxx）"
        onChange={(event) => setPrincipalId(event.currentTarget.value)}
      />
      <button
        type="button"
        className="text-button"
        disabled={busy || trimmed === ''}
        aria-label={`允许远程审批 ${channel.name}`}
        onClick={() => { void submit(true) }}
      >允许远程审批</button>
      <button
        type="button"
        className="text-button"
        disabled={busy || trimmed === ''}
        aria-label={`撤销远程审批 ${channel.name}`}
        onClick={() => { void submit(false) }}
      >撤销远程审批</button>
    </div>
  )
}
