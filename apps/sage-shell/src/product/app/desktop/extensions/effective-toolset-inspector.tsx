/**
 * Effective Toolset Inspector (`SAGE-W3-03`, `ADR-0668`).
 *
 * Computes and renders the active pruned tool list, estimated parameter occupation count,
 * and `免审直通` vs `需人工确认` counts (`tabular-nums`) for both ConnectorDrawer and matter footer pills.
 */
import type { ReactNode } from 'react'

import { classifyMcpToolClass } from '../../../../base/mcp-tool-classifier.js'

export type ToolApprovalTier = 'direct_pass' | 'manual_confirm'

export interface EffectiveToolDescriptor {
  readonly name: string
  readonly displayLabel?: string
  readonly connectorLabel?: string
  readonly description?: string
  readonly parameterChars?: number
  readonly destructiveHint?: boolean
  readonly autoApproved?: boolean
}

export interface EvaluatedEffectiveTool {
  readonly name: string
  readonly displayLabel: string
  readonly connectorLabel: string | null
  readonly approvalTier: ToolApprovalTier
  readonly approvalLabelZh: '免审直通' | '需人工确认'
  readonly estimatedParamTokens: number
}

export interface EffectiveToolsetMetrics {
  readonly activeTools: readonly EvaluatedEffectiveTool[]
  readonly activeCount: number
  readonly totalRegisteredCount: number
  readonly prunedOutCount: number
  readonly estimatedParamTokens: number
  readonly directPassCount: number
  readonly manualConfirmCount: number
}

function cleanToolDisplayLabel(rawName: string, override?: string): string {
  if (override !== undefined && override.trim() !== '') return override.trim()
  const trimmed = rawName.trim()
  if (!trimmed.toLowerCase().startsWith('mcp__')) return trimmed
  const parts = trimmed.split('__')
  return parts.length >= 3 ? parts.slice(2).join('__') : trimmed
}

function estimateSingleToolTokens(tool: EffectiveToolDescriptor): number {
  const nameLen = tool.name.trim().length
  const descLen = (tool.description ?? '').trim().length
  const paramLen = Math.max(0, tool.parameterChars ?? 112)
  return Math.max(24, Math.ceil((nameLen + descLen + paramLen) / 3.5))
}

export function computeEffectiveToolsetMetrics(input: {
  readonly tools: readonly (string | EffectiveToolDescriptor)[]
  readonly activeAllowlist?: readonly string[] | undefined
  readonly allowFeedbackAutoPass?: boolean | undefined
}): EffectiveToolsetMetrics {
  const normalized: EffectiveToolDescriptor[] = input.tools.map((entry) =>
    typeof entry === 'string' ? { name: entry } : entry,
  )
  const allowSet = input.activeAllowlist === undefined
    ? null
    : new Set(input.activeAllowlist.map((n) => n.trim()))

  const activeDescriptors = allowSet === null
    ? normalized
    : normalized.filter((t) => allowSet.has(t.name.trim()))

  let directPassCount = 0
  let manualConfirmCount = 0
  let estimatedParamTokens = 0

  const activeTools: EvaluatedEffectiveTool[] = activeDescriptors.map((desc) => {
    const riskClass = classifyMcpToolClass(desc.name)
    const isDirect = desc.destructiveHint === true
      ? false
      : desc.autoApproved === true
        || riskClass === 'readonly'
        || (riskClass === 'feedback' && input.allowFeedbackAutoPass === true)

    const approvalTier: ToolApprovalTier = isDirect ? 'direct_pass' : 'manual_confirm'
    const approvalLabelZh = isDirect ? '免审直通' : '需人工确认'
    if (isDirect) directPassCount += 1
    else manualConfirmCount += 1

    const tokens = estimateSingleToolTokens(desc)
    estimatedParamTokens += tokens

    return {
      name: desc.name,
      displayLabel: cleanToolDisplayLabel(desc.name, desc.displayLabel),
      connectorLabel: desc.connectorLabel ?? null,
      approvalTier,
      approvalLabelZh,
      estimatedParamTokens: tokens,
    }
  })

  return {
    activeTools,
    activeCount: activeTools.length,
    totalRegisteredCount: normalized.length,
    prunedOutCount: Math.max(0, normalized.length - activeTools.length),
    estimatedParamTokens,
    directPassCount,
    manualConfirmCount,
  }
}

export function EffectiveToolsetInspector({
  tools,
  activeAllowlist,
  allowFeedbackAutoPass = false,
  connectorTitle,
  variant = 'drawer',
}: {
  readonly tools: readonly (string | EffectiveToolDescriptor)[]
  readonly activeAllowlist?: readonly string[]
  readonly allowFeedbackAutoPass?: boolean
  readonly connectorTitle?: string
  readonly variant?: 'drawer' | 'footer-pill'
}): ReactNode {
  const metrics = computeEffectiveToolsetMetrics({ tools, activeAllowlist, allowFeedbackAutoPass })

  return (
    <section
      className="sage-effective-toolset-inspector"
      data-variant={variant}
      aria-label="当前生效工具集检查器"
    >
      <header className="sage-toolset-head">
        <strong className="sage-toolset-title">
          {connectorTitle !== undefined ? `${connectorTitle} · 生效工具集` : '当前生效工具集'}
        </strong>
        {metrics.prunedOutCount > 0 ? (
          <span className="sage-toolset-pruned-badge">
            已按席位裁剪 {String(metrics.prunedOutCount)} 项无关工具
          </span>
        ) : null}
      </header>

      <div className="sage-toolset-metrics" aria-label="工具集概览统计">
        <span className="sage-toolset-pill" data-tone="neutral">生效工具 {String(metrics.activeCount)}</span>
        <span className="sage-toolset-pill" data-tone="neutral">预估参数占用 {String(metrics.estimatedParamTokens)}</span>
        <span className="sage-toolset-pill" data-tone="success">免审直通 {String(metrics.directPassCount)}</span>
        <span className="sage-toolset-pill" data-tone="warning">需人工确认 {String(metrics.manualConfirmCount)}</span>
      </div>

      {metrics.activeTools.length === 0 ? (
        <p className="sage-toolset-empty">当前阶段未挂载任何生效工具，参数占用为 0。</p>
      ) : (
        <ul className="sage-toolset-list" aria-label="生效工具明细列表">
          {metrics.activeTools.map((tool) => (
            <li key={tool.name} className="sage-toolset-item" data-tool-tier={tool.approvalTier}>
              <div className="sage-toolset-item-meta">
                <span className="sage-toolset-item-name" data-tech-detail="true">{tool.displayLabel}</span>
                {tool.connectorLabel !== null ? (
                  <span className="sage-toolset-item-conn">{tool.connectorLabel}</span>
                ) : null}
              </div>
              <div className="sage-toolset-item-right">
                <span className="sage-toolset-item-tokens">参数占用 {String(tool.estimatedParamTokens)}</span>
                <span className="sage-toolset-pill" data-tone={tool.approvalTier === 'direct_pass' ? 'success' : 'warning'}>
                  {tool.approvalLabelZh}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
