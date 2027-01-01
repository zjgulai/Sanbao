import type { DesktopAcceptance, DesktopArtifacts, DesktopReviews } from '../client/client.js'
import { explainTurnFailure } from '../../turn-failure.js'
import type { ConversationNode, DeliveryAcceptanceViewModel, ReviewReportViewModel } from './session-assembly.js'
import type { ArtifactStageRequest } from './artifact-stage-pane.js'
import type { DesktopToolResults } from './session.js'
import { artifactKindLabel } from './session-copy.js'
import type { DeliverableContractCheck } from './delivery-acceptance-card.js'
import type { DesktopTurnStream } from './session-turns.js'

const DESKTOP_LICENSE_AUTH_PATTERN = /\b(?:403|permission|forbidden|license|subscription|seat|entitlement|plan)\b|许可证|权限|订阅|席位/iu

/** ADR-0409 (QDR.S12): map canonical base LLM failure codes to user-readable explanations. */
export function explainDesktopTurnFailure(error: { readonly code: string, readonly message: string } | undefined): {
  readonly kind: string
  readonly label: string
  readonly summary: string
  readonly nextStep: string | null
} {
  if (error !== undefined) {
    if (error.code === 'QUOTA' || error.code === 'ACCOUNT_QUOTA') {
      return {
        kind: 'quota',
        label: '配额耗尽',
        summary: '当前模型服务商报告配额或余额不足，这一轮没有完成。',
        nextStep: '到模型设置里切换到其他可用模型，或在服务商侧补充额度后再发送。',
      }
    }
    if (error.code === 'RATE_LIMIT') {
      return {
        kind: 'throttled',
        label: '请求受限',
        summary: '模型服务提示请求太频繁，这一轮没有完成。',
        nextStep: '稍等几秒再发送，或在模型设置里换一个服务商。',
      }
    }
    if (error.code === 'AUTH') {
      if (DESKTOP_LICENSE_AUTH_PATTERN.test(error.message)) {
        return {
          kind: 'license',
          label: '账号授权受限',
          summary: '当前账号或套餐没有调用权限，这一轮没有完成。',
          nextStep: '去「设置 › 模型」检查授权，或改用其他模型。',
        }
      }
      return {
        kind: 'credential',
        label: '缺少凭证',
        summary: '这次调用提供的凭证未被模型服务接受，这一轮没有完成。',
        nextStep: '到设置的模型配置里核对凭证后重新发送。',
      }
    }
    if (error.code === 'INVALID_CREDENTIAL' || error.code === 'ACCOUNT_SIGN_IN_REQUIRED' || error.code === 'ACCOUNT_TOKEN_INVALID') {
      return {
        kind: 'credential',
        label: '缺少凭证',
        summary: '这次调用没有可用的有效凭证，请求没有发出去。',
        nextStep: '到设置的模型配置里补上凭证后重新发送。',
      }
    }
    if (error.code === 'SERVER') {
      return {
        kind: 'model-unavailable',
        label: '模型不可用',
        summary: '当前模型暂时无法响应，这一轮没有完成。',
        nextStep: '换一个模型，或稍后重新发送。',
      }
    }
  }
  return explainTurnFailure(error)
}

export function turnFailureSummary(error: { readonly code: string, readonly message: string } | undefined): string {
  const explained = explainDesktopTurnFailure(error)
  return explained.nextStep === null ? explained.summary : `${explained.summary} ${explained.nextStep}`
}

export function buildDeliveryAcceptanceViewModel(params: {
  readonly artifacts?: DesktopArtifacts
  readonly visibleTurns: readonly DesktopTurnStream[]
  readonly messagesCount: number
  readonly lastAssistantIndex: number
  readonly matterRef?: string
  readonly acceptance?: DesktopAcceptance
}): DeliveryAcceptanceViewModel | null {
  const { artifacts, visibleTurns, messagesCount, lastAssistantIndex, matterRef, acceptance } = params
  if (
    artifacts?.state !== 'read'
    || artifacts.cards.length === 0
    || (visibleTurns.length === 0 && !(messagesCount > 0 && lastAssistantIndex === messagesCount - 1))
  ) {
    return null
  }
  return {
    ...(matterRef === undefined ? {} : { matterRef }),
    summary: `本轮共生成 ${String(artifacts.cards.length)} 份成果`,
    verdict: matterRef !== undefined && acceptance?.state === 'read' && acceptance.locks.some((l) => l.matterRef === matterRef)
      ? 'locked'
      : matterRef !== undefined && acceptance?.state === 'read'
        ? (acceptance.decisions.filter((d) => d.matterRef === matterRef).at(-1)?.outcome ?? 'pending')
        : acceptance?.state === 'unavailable' ? 'unavailable' : 'pending',
    items: artifacts.cards.map((c) => ({ name: c.name, state: c.state })),
  }
}

export function buildReviewReportViewModel(
  reviews: DesktopReviews | undefined,
  matterRef: string | undefined,
): ReviewReportViewModel | null {
  const scopedReports = reviews?.state === 'read' && matterRef !== undefined
    ? reviews.reports.filter((r) => r.matterId === matterRef)
    : []
  return scopedReports.length > 0 && reviews?.state === 'read'
    ? { report: scopedReports[0]!, findings: reviews.findings.filter((f) => f.reportId === scopedReports[0]!.reportId) }
    : null
}

export function deriveDeliverableContractFromArtifacts(artifacts: DesktopArtifacts | undefined): DeliverableContractCheck | undefined {
  if (artifacts?.state !== 'read' || artifacts.cards.length === 0) return undefined
  const checkedCards = artifacts.cards.filter((card) => card.preflight !== undefined)
  if (checkedCards.length === 0) return undefined
  return {
    items: checkedCards.map((card) => ({
      label: `${card.name} · ${card.preflight!.summary}`,
      satisfied: card.preflight!.status === 'passed',
      required: card.preflight!.status === 'failed',
    })),
  }
}

export interface StageAutoOpenCandidate {
  readonly signature: string
  readonly request: ArtifactStageRequest
}

/**
 * Resolve the latest deliverable eligible for auto-opening in the 840px Live Artifact Stage:
 * deterministic commerce calculator cards take priority, followed by conversation artifact/calc
 * nodes, followed by ready artifact cards.
 */
export function resolveStageAutoOpenCandidate(input: {
  readonly toolResults?: DesktopToolResults | null | undefined
  readonly nodes: readonly ConversationNode[]
  readonly artifacts?: DesktopArtifacts | undefined
}): StageAutoOpenCandidate | null {
  const dvReq = (view: Extract<ConversationNode, { kind: 'deliverable-view' }>['view']) => ({ kind: 'workbench-deliverable' as const, title: view.title, subtitle: '只读交付', payload: { kind: 'workbench-deliverable' as const, view } })
  if (input.toolResults?.state === 'read') {
    for (let i = input.toolResults.results.length - 1; i >= 0; i -= 1) {
      const result = input.toolResults.results[i]!
      if (result.state === 'read' && result.businessCard?.kind === 'deliverable-view') return { signature: `deliverable:${result.resultId}`, request: dvReq(result.businessCard.view) }
      if (result.state === 'read' && result.businessCard?.kind === 'deterministic-calculator') {
        return {
          signature: `calc:${result.resultId}`,
          request: {
            kind: 'workbench-a08f',
            title: '确定性核算工作台',
            subtitle: '精准计算 · 缺参诚实弃权',
            payload: { kind: 'workbench-a08f', card: result.businessCard.card },
          },
        }
      }
    }
  }
  for (let i = input.nodes.length - 1; i >= 0; i -= 1) {
    const node = input.nodes[i]!
    if (node.kind === 'deliverable-view') return { signature: `node:${node.key}`, request: dvReq(node.view) }
    if (node.kind === 'deterministic-calculator') {
      return {
        signature: `node:${node.key}`,
        request: {
          kind: 'workbench-a08f',
          title: '确定性核算工作台',
          subtitle: '精准计算 · 缺参诚实弃权',
          payload: { kind: 'workbench-a08f', card: node.card },
        },
      }
    }
    if (node.kind === 'artifact' && node.state === 'ready') {
      return {
        signature: `artifact:${node.artifactRef}`,
        request: {
          kind: 'artifact',
          title: node.title,
          subtitle: artifactKindLabel(node.artifactType) ?? '文件',
          summary: node.summary ?? '可实时预览交付内容',
          artifactId: node.artifactRef,
        },
      }
    }
  }
  if (input.artifacts?.state === 'read') {
    for (let i = input.artifacts.cards.length - 1; i >= 0; i -= 1) {
      const card = input.artifacts.cards[i]!
      if (card.state === 'ready') {
        return {
          signature: `artifact:${card.artifactId}`,
          request: {
            kind: 'artifact',
            title: card.name,
            subtitle: artifactKindLabel(card.kind) ?? '文件',
            summary: card.preflight?.summary ?? '可实时预览交付内容',
            artifactId: card.artifactId,
          },
        }
      }
    }
  }
  return null
}

/**
 * Resolve side-chat quoted excerpt: prefer a non-empty user text selection captured on drawer
 * open, otherwise fall back to the latest assistant message/turn text excerpt (<= 160 chars).
 * Never falls back to turnStatusSummary.
 */
export function resolveSideChatQuotedExcerpt(input: {
  readonly selection?: string | null | undefined
  readonly messages: readonly { readonly role: 'user' | 'assistant'; readonly text: string }[]
  readonly turns?: readonly DesktopTurnStream[] | undefined
}): string | null {
  const rawSel = (input.selection !== undefined ? input.selection : (typeof window !== 'undefined' ? window.getSelection()?.toString() : '')) ?? ''
  const trimmedSel = rawSel.trim()
  if (trimmedSel !== '') return trimmedSel.slice(0, 160)
  for (let i = input.messages.length - 1; i >= 0; i -= 1) {
    const msg = input.messages[i]
    if (msg?.role === 'assistant' && msg.text.trim() !== '') {
      return msg.text.trim().slice(0, 160)
    }
  }
  const turns = input.turns ?? []
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const parts = turns[i]!.parts
    for (let j = parts.length - 1; j >= 0; j -= 1) {
      const part = parts[j]!
      if (part.kind === 'text' && part.text.trim() !== '') {
        return part.text.trim().slice(0, 160)
      }
    }
  }
  return null
}
