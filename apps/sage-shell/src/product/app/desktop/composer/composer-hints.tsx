import type { ReactNode } from 'react'

import type { DesktopLocalTokenLimits } from '../client/client.js'
import type { DesktopContextUsage } from '../session/session-compaction.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
import type { DesktopCopyCatalog } from '../ui/copy-catalog-en.js'
import { useDesktopCopy } from '../ui/i18n.js'

/**
 * X-C03 (ADR-0546 §5.4.1): the plain-language hint strip — speaks only when a condition
 * actually holds; absence of pressure never reads as a percentage. One line at a time,
 * the strongest fact first.
 */

const HINT_THRESHOLD_PCT = 80

export function tokenLimitHintOf(limits: DesktopLocalTokenLimits | null | undefined, copy: DesktopCopyCatalog = DESKTOP_COPY): string | null {
  if (limits == null) return null
  if (limits.state === 'unavailable') {
    return limits.dailyTokenLimit !== null || limits.sessionTokenLimit !== null || limits.reason === 'token-limit-store-unavailable'
      ? copy.localTokenLimits.bannerUnavailable
      : null
  }
  if (limits.status !== 'exceeded') return null
  const daily = limits.exceededKinds.includes('daily')
  const session = limits.exceededKinds.includes('session')
  if (daily && session) return copy.localTokenLimits.bannerBothExceeded
  if (daily) return copy.localTokenLimits.bannerDailyExceeded
  if (session) return copy.localTokenLimits.bannerSessionExceeded
  return null
}

export function composerHintOf(contextUsage: DesktopContextUsage | null): string | null {
  if (contextUsage === null) return null
  if (contextUsage.compaction != null && contextUsage.compaction.error !== null) {
    return '上一次整理历史记录没有完成——会话还能继续，但内容可能记不全，可稍后再试。'
  }
  if (contextUsage.pressureTokens !== null && contextUsage.contextWindow !== null && contextUsage.contextWindow > 0) {
    const pct = Math.round((contextUsage.pressureTokens / contextUsage.contextWindow) * 100)
    if (pct >= HINT_THRESHOLD_PCT) {
      return '对话内容接近容量上限——较早的内容可能被概括。重要结论建议先保存为成果或知识卡。'
    }
  }
  return null
}

export function ComposerHints({
  contextUsage,
  localTokenLimits = null,
}: {
  readonly contextUsage: DesktopContextUsage | null
  readonly localTokenLimits?: DesktopLocalTokenLimits | null
}): ReactNode {
  const copy = useDesktopCopy()
  const tokenHint = tokenLimitHintOf(localTokenLimits, copy)
  if (tokenHint !== null) {
    return <p className="composer-hint-strip" role="status" data-hint-active="true" data-token-limit-alert="true">{tokenHint}</p>
  }
  const hint = composerHintOf(contextUsage)
  return hint === null ? null : <p className="composer-hint-strip" role="status" data-hint-active="true">{hint}</p>
}
