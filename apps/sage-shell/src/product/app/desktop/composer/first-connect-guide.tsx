/**
 * T-W2-04 / WP8.2 (EVO-R054): the in-session first-connect guide.
 *
 * It appears only when the active expert declares a RECOMMENDED knowledge binding that is not
 * configured yet — i.e. the first task genuinely needs store data that has no connection. It
 * never opens OAuth inside the conversation: 「去连接器」 writes a return marker and navigates to
 * 扩展 › 连接器; after authorizing, 「返回原会话」 brings the same session back.
 */
import { useState, type ReactNode } from 'react'

import type { ExpertRecord } from '../../../expert-registry.generated.js'
import type { DesktopReadoutKnowledge } from '../client/client.js'
import { writeSessionWindowBag } from '../session/session-window-bag.js'

export function FirstConnectGuide({ expert, readoutKnowledge, onOpenConnectors }: {
  readonly expert?: ExpertRecord | null | undefined
  readonly readoutKnowledge?: DesktopReadoutKnowledge | undefined
  readonly onOpenConnectors?: (() => void) | undefined
}): ReactNode {
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)
  if (expert === undefined || expert === null || onOpenConnectors === undefined) return null
  if (readoutKnowledge?.state !== 'read') return null
  const required = (readoutKnowledge.expertKnowledgeBindings ?? [])
    .filter((binding) => binding.expertId === expert.id && !binding.configured && binding.origin === 'recommended' && binding.serverName !== null)
  if (required.length === 0) return null
  const guideKey = `${expert.id}:${required.map((binding) => binding.displayName).join(',')}`
  if (dismissedKey === guideKey) return null
  const names = [...new Set(required.map((binding) => binding.displayName))].join('、')
  return <aside className="sg-card first-connect-guide" aria-label="首次连接引导" role="status" data-first-connect="required">
    <span className="sg-badge">首次需要店铺数据</span>
    <div>
      <strong>先连接：{names}</strong>
      <p>「{expert.alias}」的岗位默认库推荐了这些连接，但当前尚未接入。连接后回到原会话继续，不需要重新交办。</p>
    </div>
    <button type="button" className="primary-button" aria-label="去连接器授权"
      onClick={() => { writeSessionWindowBag({ sageReturnToSession: true }); onOpenConnectors() }}>去连接器</button>
    <button type="button" className="text-button" aria-label="稍后连接"
      onClick={() => setDismissedKey(guideKey)}>稍后</button>
  </aside>
}
