/**
 * Wave R4 (Stitch 2.7 `app_a18b`): 连接配置「2. 分步执行与状态反馈」面板。
 *
 * Strictly reflects real probe / OAuth / save outcomes from `McpFormV2` (zero mock states).
 * Timeout keeps the current draft and offers explicit 「核对结果」 / 「仅重试保存」 actions.
 */
import type { ReactNode } from 'react'

import type { McpProbeOutcome } from './mcp-form-v2.js'

export interface ConnectorOAuthStepState {
  readonly status: 'idle' | 'ok' | 'timeout' | 'failed'
  readonly ref?: string | undefined
  readonly detail?: string | undefined
}

export interface ConnectorSaveStepState {
  readonly status: 'idle' | 'saved' | 'timeout' | 'failed'
  readonly restartRequired?: boolean | undefined
  readonly detail?: string | undefined
}

export function ConnectorStepFeedback({
  probeResult,
  oauthState,
  saveState,
  busy,
  onRetrySave,
  onCheckList,
}: {
  readonly probeResult: McpProbeOutcome | null
  readonly oauthState: ConnectorOAuthStepState
  readonly saveState: ConnectorSaveStepState
  readonly busy: boolean
  readonly onRetrySave?: () => void
  readonly onCheckList?: () => void
}): ReactNode {
  const overallLabel = saveState.status === 'timeout' || oauthState.status === 'timeout'
    ? '结果待核对'
    : saveState.status === 'failed' || oauthState.status === 'failed' || (probeResult !== null && !probeResult.ok)
      ? '部分步骤未完成'
      : saveState.status === 'saved' && saveState.restartRequired
        ? '待重启生效'
        : saveState.status === 'saved'
          ? '已保存生效'
          : '就绪'

  const probeStatusText = probeResult === null
    ? '未执行'
    : probeResult.ok
      ? `测试通过 · ${String(probeResult.durationMs)} ms${probeResult.truncated ? '（已截断，完整清单以授权后为准）' : ''}`
      : `连接失败 · ${String(probeResult.durationMs)} ms`

  const oauthStatusText = oauthState.status === 'idle'
    ? '未发起'
    : oauthState.status === 'ok'
      ? `授权完成（已写入凭据库 ${oauthState.ref ?? ''}）`
      : oauthState.status === 'timeout'
        ? '授权结果待核对'
        : `授权未完成${oauthState.detail ? `（${oauthState.detail}）` : ''}`

  const saveStatusText = saveState.status === 'idle'
    ? '未保存'
    : saveState.status === 'saved'
      ? `配置已保存${saveState.restartRequired ? ' · 待重启生效' : ''}`
      : saveState.status === 'timeout'
        ? '结果待核对'
        : '保存失败'

  return (
    <section className="mcp-a18b-steps" role="region" aria-label="分步执行与状态反馈">
      <div className="mcp-a18b-steps-head">
        <strong>2. 分步执行与状态反馈</strong>
        <span className="market-badge" data-badge={saveState.status === 'timeout' ? 'state' : 'info'}>
          {overallLabel}
        </span>
      </div>

      <div className="mcp-a18b-step-row" data-step="probe" data-state={probeResult === null ? 'idle' : probeResult.ok ? 'ok' : 'failed'}>
        <span>步骤 1 · 测试连接</span>
        <span className="mcp-a18b-step-meta">{probeStatusText}</span>
      </div>

      <div className="mcp-a18b-step-row" data-step="oauth" data-state={oauthState.status}>
        <span>步骤 2 · 授权验证</span>
        <span className="mcp-a18b-step-meta">{oauthStatusText}</span>
      </div>

      <div className="mcp-a18b-step-row" data-step="save" data-state={saveState.status}>
        <span>步骤 3 · 保存配置</span>
        <span className="mcp-a18b-step-meta">{saveStatusText}</span>
        {saveState.status === 'timeout' ? (
          <div className="page-tools">
            <p className="page-note">请求超时，已保留当前草稿；请先核对连接列表，再决定是否重试，避免重复创建。</p>
            {onCheckList !== undefined ? (
              <button
                type="button"
                className="text-button"
                aria-label="核对连接保存结果"
                disabled={busy}
                onClick={onCheckList}
              >
                核对结果
              </button>
            ) : null}
            {onRetrySave !== undefined ? (
              <button
                type="button"
                className="text-button"
                aria-label="仅重试保存配置"
                disabled={busy}
                onClick={onRetrySave}
              >
                仅重试保存
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  )
}
