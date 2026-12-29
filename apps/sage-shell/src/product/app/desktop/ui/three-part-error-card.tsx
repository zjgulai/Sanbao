/**
 * Wave D9.7 (ADR-0734 / Loop 16): Three-part plain-language error recovery card.
 * Always presents: (1) plain cause, (2) asset & credits safety confirmation, (3) single action.
 */
import type { ReactNode } from 'react'

export type D97ErrorCardCode = '401' | '402' | '429' | 'PROXY_TIMEOUT' | 'OFFLINE' | 'UNKNOWN'

export type D97ErrorCardActionKind =
  | 'open-settings'
  | 'open-billing'
  | 'retry'
  | 'open-diagnostics'
  | 'view-local-history'

export interface D97ErrorCardClassification {
  readonly code: D97ErrorCardCode
  readonly title: string
  readonly reason: string
  readonly safetyGuarantee: string
  readonly actionLabel: string
  readonly actionKind: D97ErrorCardActionKind
}

export type D97ErrorCardInput =
  | string
  | {
    readonly code?: string | number | null | undefined
    readonly message?: string | null | undefined
    readonly techDetail?: string | null | undefined
  }

export function classifyThreePartError(input: D97ErrorCardInput): D97ErrorCardClassification {
  const codeText = typeof input === 'string' ? '' : String(input.code ?? '')
  const messageText = typeof input === 'string' ? input : `${input.message ?? ''} ${input.techDetail ?? ''}`
  const hay = `${codeText} ${messageText}`.toLowerCase()

  if (/\b401\b/u.test(hay) || hay.includes('auth_failed') || hay.includes('unauthorized')
    || hay.includes('invalid api key') || hay.includes('incorrect api key')
    || hay.includes('密钥无效') || hay.includes('鉴权失败') || hay.includes('错 key')) {
    return {
      code: '401',
      title: '密钥验证未通过',
      reason: '当前模型服务商的 API Key 无效或已失效，暂时无法发起请求。',
      safetyGuarantee: '本地会话、知识库与 credits 余额均安全完好，本次未发生扣费。',
      actionLabel: '重新填写密钥',
      actionKind: 'open-settings',
    }
  }
  if (/\b402\b/u.test(hay) || hay.includes('insufficient_balance') || hay.includes('payment required')
    || hay.includes('欠费') || hay.includes('余额不足')) {
    return {
      code: '402',
      title: '账户余额不足',
      reason: '当前账户余额或 credits 不足，服务商已暂停本轮请求。',
      safetyGuarantee: '已完成的历史结果与本地文件均已安全保留，本次未发生额外扣费。',
      actionLabel: '查看余额与充值',
      actionKind: 'open-billing',
    }
  }
  if (/\b429\b/u.test(hay) || hay.includes('rate_limit') || hay.includes('rate limit')
    || hay.includes('too many requests') || hay.includes('限流')) {
    return {
      code: '429',
      title: '请求过于频繁',
      reason: '当前请求频率达到服务商上限，已触发保护性限流。',
      safetyGuarantee: '你的指令与本地草稿已安全保留，本次未重复扣除 credits。',
      actionLabel: '稍后重试',
      actionKind: 'retry',
    }
  }
  if (hay.includes('proxy_timeout') || hay.includes('proxy') || hay.includes('etimedout')
    || /\b407\b/u.test(hay) || /\b504\b/u.test(hay) || hay.includes('econnrefused')
    || hay.includes('代理') || hay.includes('网关超时')) {
    return {
      code: 'PROXY_TIMEOUT',
      title: '代理或网关连接超时',
      reason: '系统代理或网络网关响应超时，暂时无法连通模型服务。',
      safetyGuarantee: '本地文件、历史记录与 credits 余额安全无损，可先运行连通探测。',
      actionLabel: '前往三路连通探测',
      actionKind: 'open-diagnostics',
    }
  }
  if (hay.includes('offline') || hay.includes('enotfound') || hay.includes('eai_again')
    || hay.includes('err_internet_disconnected') || hay.includes('断网')
    || hay.includes('网络中断') || hay.includes('离线')) {
    return {
      code: 'OFFLINE',
      title: '当前处于离线状态',
      reason: '设备已断开网络连接，暂时无法调用云端模型或同步远端数据。',
      safetyGuarantee: '所有历史记录、本地检索与回滚操作均可在离线状态下安全使用。',
      actionLabel: '查看本地记录',
      actionKind: 'view-local-history',
    }
  }
  return {
    code: 'UNKNOWN',
    title: '这一步未完成',
    reason: '当前步骤未能顺利完成，可重试或展开技术详情排查。',
    safetyGuarantee: '本地文件、历史记录与 credits 余额均安全完好。',
    actionLabel: '重试',
    actionKind: 'retry',
  }
}

export function ThreePartErrorCard({
  info,
  onPrimaryAction,
}: {
  readonly info: D97ErrorCardClassification
  readonly onPrimaryAction?: (kind: D97ErrorCardActionKind) => void
}): ReactNode {
  return (
    <div className="d7-err3" data-error-code={info.code} data-three-part-error="true">
      <p className="d7-err3-reason" data-error-part="reason">{info.reason}</p>
      <p className="d7-err3-safety" data-error-part="safety">{info.safetyGuarantee}</p>
      <div className="d7-err3-action" data-error-part="action">
        <button
          type="button"
          className="primary-button d7-btn"
          data-error-action={info.actionKind}
          aria-label={info.actionLabel}
          onClick={onPrimaryAction === undefined ? undefined : () => onPrimaryAction(info.actionKind)}
        >
          {info.actionLabel}
        </button>
      </div>
    </div>
  )
}
