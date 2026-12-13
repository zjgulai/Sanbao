import { useEffect, useRef, useState, type ReactNode } from 'react'

import { ComposerContextRing } from './composer-context-ring.js'
import { ModelSelector } from './model-selector.js'
import type { ModelRoutesController } from '../settings/model-routes.js'
import type { DesktopCompactionView, DesktopContextUsage } from '../session/session-compaction.js'
import { Icon } from '../ui/icons.js'

/**
 * X-C03 (ADR-0546 D5): the 高级 popover — the engineering readouts the default binding
 * row no longer shows (model, context pressure, cache hit, offloaded images, compaction,
 * slash-command help pointer). One disclosure; the facts inside are the same projection
 * the old binding row carried, moved — not a second home (P-07).
 */

/** A07: the newest compaction as one compact line. The released figure is the runtime's
 *  heuristic estimate, not a bill; the title carries the detail the row cannot. */
function CompactionNote({ compaction }: { readonly compaction: DesktopCompactionView }): ReactNode {
  if (compaction.error !== null) {
    return <span className="composer-compaction-note" data-state="failed"
      title={`上次压缩失败：${compaction.error}`}>上次压缩失败</span>
  }
  const time = compaction.at === null ? null : new Date(compaction.at).toTimeString().slice(0, 5)
  const trigger = compaction.trigger === 'manual' ? '手动' : '自动'
  const kind = compaction.kind === 'summary' ? '摘要' : compaction.kind === 'prune' ? '仅裁剪' : '未完成'
  const released = compaction.shadowedTokens === null
    ? null
    : `释放约 ${compaction.shadowedTokens >= 1000 ? `${(compaction.shadowedTokens / 1000).toFixed(1)}k` : String(compaction.shadowedTokens)}`
  const model = compaction.provider !== null && compaction.model !== null ? `${compaction.provider}/${compaction.model}` : null
  const parts = [time, trigger, kind, released, model].filter((part): part is string => part !== null)
  const line = `上次压缩 ${parts.join(' · ')}`
  return <span className="composer-compaction-note" data-state="done"
    title={`${line}；释放量为估算值，不是账单`}>{line}</span>
}

import { isImeComposing } from '../ui/keyboard-guards.js'

export function ComposerAdvancedPopover({
  contextUsage,
  modelRoutesController,
  catalogDefault,
  onConfigureModels,
  reasoningDepth,
  onChangeReasoningDepth,
  companionBrowserOpen,
  onToggleCompanionBrowser,
  knowledgeBoundarySummary,
}: {
  readonly contextUsage: DesktopContextUsage | null
  readonly modelRoutesController: ModelRoutesController
  readonly catalogDefault?: string
  readonly onConfigureModels?: () => void
  readonly reasoningDepth?: 'deep' | 'fast'
  readonly onChangeReasoningDepth?: (next: 'deep' | 'fast') => void
  readonly companionBrowserOpen?: boolean
  readonly onToggleCompanionBrowser?: (next: boolean) => void
  readonly knowledgeBoundarySummary?: string
}): ReactNode {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLSpanElement | null>(null)
  useEffect(() => {
    if (!open) return undefined
    const onDocClick = (event: MouseEvent): void => {
      if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (isImeComposing(event)) return
      if (event.key === 'Escape') { setOpen(false); event.stopPropagation() }
    }
    document.addEventListener('click', onDocClick)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('click', onDocClick)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])
  const customCount = (reasoningDepth === 'deep' ? 1 : 0)
    + (companionBrowserOpen === true ? 1 : 0)
    + (knowledgeBoundarySummary !== undefined && knowledgeBoundarySummary !== '' ? 1 : 0)
  return <span className="composer-advanced" ref={rootRef}>
    <button type="button" className="composer-advanced-toggle" aria-haspopup="dialog"
      aria-expanded={open} aria-label="高级设置：模型与上下文读数"
      data-advanced-open={open ? 'true' : undefined}
      onClick={() => { setOpen(!open) }}>
      <Icon name="settings" size={16} />
      <span aria-hidden="true">{customCount > 0 ? `高阶参数 · ${String(customCount)}` : '高级'}</span>
    </button>
    {open
      ? <div className="composer-advanced-popover" role="dialog" aria-label="高级设置">
        {onChangeReasoningDepth !== undefined
          ? <div className="composer-advanced-row composer-advanced-task-row" data-reasoning-depth={reasoningDepth ?? 'fast'}>
            <span className="composer-advanced-label">模型与推理深度</span>
            <div className="sg-segmented composer-advanced-seg" role="group" aria-label="推理深度选择">
              <button type="button"
                className={reasoningDepth === 'deep' ? 'sg-segmented-item is-selected' : 'sg-segmented-item'}
                aria-pressed={reasoningDepth === 'deep'}
                onClick={() => onChangeReasoningDepth('deep')}>深度推理</button>
              <button type="button"
                className={reasoningDepth !== 'deep' ? 'sg-segmented-item is-selected' : 'sg-segmented-item'}
                aria-pressed={reasoningDepth !== 'deep'}
                onClick={() => onChangeReasoningDepth('fast')}>极速响应</button>
            </div>
          </div>
          : null}
        {onToggleCompanionBrowser !== undefined
          ? <div className="composer-advanced-row composer-advanced-task-row">
            <span className="composer-advanced-label">伴生浏览器观察</span>
            <button type="button" className="text-button"
              aria-pressed={companionBrowserOpen === true}
              onClick={() => onToggleCompanionBrowser(!(companionBrowserOpen === true))}>
              {companionBrowserOpen === true ? '已开启' : '未开启'}
            </button>
          </div>
          : null}
        {knowledgeBoundarySummary !== undefined && knowledgeBoundarySummary !== ''
          ? <div className="composer-advanced-row composer-advanced-task-row" data-knowledge-boundary="true">
            <span className="composer-advanced-label">知识库查询边界</span>
            <span className="composer-scope-note" data-state="scope">{`${knowledgeBoundarySummary} · 不静默回退全工作区`}</span>
          </div>
          : null}
        <div className="composer-advanced-row">
          <ModelSelector binding controller={modelRoutesController}
            {...(catalogDefault !== undefined ? { initialDefault: catalogDefault } : {})}
            {...(onConfigureModels === undefined ? {} : { onConfigureModels })} />
        </div>
        {contextUsage?.cacheHitPercent === undefined ? null
          : <div className="composer-advanced-row"><span className="composer-compaction-note" data-state="cache" title={`本轮前缀缓存（KV Cache）命中率 ${String(contextUsage.cacheHitPercent)}%`}>{`缓存命中 ${String(contextUsage.cacheHitPercent)}%`}</span></div>}
        {contextUsage?.imageOffloadCount === undefined ? null
          : <div className="composer-advanced-row"><span className="composer-compaction-note" data-state="offload" title={`为保护上下文预算，已自动省略 ${String(contextUsage.imageOffloadCount)} 张早期图片`}>{`已省略图片 ${String(contextUsage.imageOffloadCount)}`}</span></div>}
        {contextUsage?.compaction === undefined ? null
          : <div className="composer-advanced-row"><CompactionNote compaction={contextUsage.compaction} /></div>}
        <div className="composer-advanced-row">
          <ComposerContextRing
            pressureTokens={contextUsage?.pressureTokens ?? null}
            contextWindow={contextUsage?.contextWindow ?? null} />
          {contextUsage?.pressureTokens != null && contextUsage.contextWindow != null && contextUsage.contextWindow > 0
            ? <span className="composer-advanced-readout">上下文占用 {String(Math.round((contextUsage.pressureTokens / contextUsage.contextWindow) * 100))}%</span>
            : null}
        </div>
      </div>
      : null}
  </span>
}
