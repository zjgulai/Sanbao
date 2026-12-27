/** T-W2-02 (UI-03 / UI-04, Stitch A17 / A18 / A18b): the 400px connector drawer.
 *
 * Four flat segments — account & credential state, exposed tools, the full bound-knowledge
 * list, and recent operations with folded diagnostics. The five product states stay separated
 * instead of collapsing into one badge: configuration, authorization and runtime each report
 * their own truth. Revocation lists the affected experts/workflows before the destructive
 * confirm, then deletes local credentials first and reports the remote axis honestly.
 */
import { useEffect, useState, type ReactNode } from 'react'

import { StatusDot } from '../ui/atelier-primitives.js'
import { ConfirmDialog } from '../ui/dialog.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { reconcileDesktopOperation, retryDesktopOperation } from '../client/external-governance.js'
import { parseOperationStepReceipts } from '../knowledge/operation-receipts.js'
import { LifecycleBoundaryLegend, OperationReceiptPanel } from '../knowledge/operation-receipts-view.js'
import { DIRTY_CLOSE_PROMPT_COPY, createDirtyCloseInterceptor } from './dirty-form-guard.js'
import { ConnectorSelfHealCard } from './connector-self-heal-card.js'
import { EffectiveToolsetInspector } from './effective-toolset-inspector.js'
import type { ConnectorInstanceDTO, ConnectorSystemCategory, OperationStepReceipt } from '../../../../domain/evo-contracts.js'
import { toConnectorInstanceDTO, type DesktopMcpServer, type DesktopMcpWriteOutcome } from './mcp-actions.js'

const CONNECTOR_CATEGORY_LABEL: Readonly<Record<ConnectorSystemCategory, string>> = {
  ecommerce: '电商平台',
  ads_marketing: '广告营销',
  data_search: '数据与检索',
  social_im: '社媒与消息',
  docs_collab: '文档与协作',
  erp_logistics: 'ERP 与物流',
}

export interface ConnectorStateFacts {
  readonly config: '已保存' | '待重启生效'
  readonly auth: '已授权' | '需重新授权' | '未授权' | '已撤销'
  readonly runtime: '运行已验证' | '旧配置运行中 · 待重启生效' | '当前不可用' | '未观测'
  readonly attention: 'none' | 'reauth' | 'unavailable' | 'legacy-config'
}

/** The five states are three axes, never one canned label. */
export function connectorStateFacts(server: DesktopMcpServer): ConnectorStateFacts {
  const config = server.configState === 'pending_restart' || server.state === 'saved' ? '待重启生效' : '已保存'
  const auth = server.authState === 'authorized'
    ? '已授权'
    : server.authState === 'reauth_required'
      ? '需重新授权'
      : server.authState === 'revoked'
        ? '已撤销'
        : '未授权'
  const runtime = server.runtimeState === 'running_legacy_config'
    ? '旧配置运行中 · 待重启生效'
    : server.runtimeState === 'verified_active' || server.state === 'mounted'
      ? '运行已验证'
      : server.state === 'saved-no-tools' ? '当前不可用' : '未观测'
  const attention = auth === '需重新授权' || auth === '已撤销'
    ? 'reauth'
    : runtime === '旧配置运行中 · 待重启生效'
      ? 'legacy-config'
      : runtime === '当前不可用' ? 'unavailable' : 'none'
  return { config, auth, runtime, attention }
}

function impactLine(label: string, values: readonly string[] | undefined): string {
  if (values === undefined) return `${label}：暂时无法核对`
  if (values.length === 0) return `${label}：无`
  return `${label}：${values.join('、')}`
}

export function ConnectorDrawer({
  server,
  onClose,
  onEdit,
  onProbe,
  onRevoke,
  onQuickBindKb,
  onRestartHost,
  isDirty = false,
  onSaveDirty,
}: {
  readonly server: DesktopMcpServer
  readonly onClose: () => void
  readonly onEdit?: (server: DesktopMcpServer) => void
  readonly onProbe?: (server: DesktopMcpServer) => Promise<{ readonly ok: boolean; readonly durationMs: number; readonly message?: string }>
  readonly onRevoke?: (server: DesktopMcpServer) => Promise<DesktopMcpWriteOutcome>
  readonly onQuickBindKb?: (server: DesktopMcpServer) => void
  readonly onRestartHost?: () => void
  readonly isDirty?: boolean
  readonly onSaveDirty?: () => void | Promise<void>
}): ReactNode {
  const dto: ConnectorInstanceDTO = toConnectorInstanceDTO(server)
  const facts = connectorStateFacts(server)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [dirtyPromptOpen, setDirtyPromptOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ readonly text: string; readonly reason?: string } | null>(null)
  const [probe, setProbe] = useState<{ readonly ok: boolean; readonly durationMs: number; readonly message?: string } | null>(null)
  const [receipts, setReceipts] = useState<readonly OperationStepReceipt[] | null | undefined>(undefined)
  const title = dto.displayName
  const boundIds = server.boundKnowledgeBaseIds
  const probeFailureCode = probe !== null && !probe.ok
    ? (probe.message !== undefined && probe.message.trim() !== '' ? probe.message : 'connector-probe-failed')
    : null
  const stateFailureCode = facts.attention === 'reauth'
    ? (server.authState === 'revoked' ? 'connector-revoked-401' : 'connector-reauth-required-401')
    : server.state === 'saved-no-tools' ? 'connector-saved-no-tools-manifest' : null
  const selfHealCode = probe !== null && probe.ok ? null : probeFailureCode ?? stateFailureCode
  const closeGuard = createDirtyCloseInterceptor({
    isDirty: () => isDirty,
    onCloseImmediate: onClose,
    onPromptDirtyClose: () => setDirtyPromptOpen(true),
  })

  useEffect(() => {
    if (confirmOpen) return undefined
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isImeComposing(event) && event.key === 'Escape') {
        closeGuard.handleEscapeKey(event)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [confirmOpen, isDirty, onClose])

  const runProbe = (): void => {
    if (onProbe === undefined) return
    setBusy(true)
    void onProbe(server).then((result) => {
      setProbe(result)
      setBusy(false)
    })
  }

  const runRetryStep = (receipt: import('../../../../domain/evo-contracts.js').OperationStepReceipt): void => {
    setBusy(true)
    void retryDesktopOperation(receipt.operationId, receipt.stepKey).then((outcome) => {
      setBusy(false)
      if (outcome.state === 'unavailable' && receipt.stepKey === 'verify_auth') { runProbe(); return }
      if (outcome.state === 'read') {
        const parsed = parseOperationStepReceipts(outcome.operationSteps)
        if (parsed !== null) setReceipts(parsed)
        setNotice({ text: '已执行单步重试；结果以回执为准。' })
        return
      }
      setNotice({ text: explainRefusal('单步重试未生效', outcome.reason), reason: outcome.reason })
    })
  }

  const runReconcile = (receipt: import('../../../../domain/evo-contracts.js').OperationStepReceipt): void => {
    setBusy(true)
    void reconcileDesktopOperation(receipt.operationId).then((outcome) => {
      setBusy(false)
      if (outcome.state === 'unavailable' && receipt.stepKey === 'verify_auth') { runProbe(); return }
      if (outcome.state === 'read') {
        const parsed = parseOperationStepReceipts(outcome.operationSteps)
        if (parsed !== null) setReceipts(parsed)
        setNotice({ text: '已核对结果；未重建任何对象。' })
        return
      }
      setNotice({ text: explainRefusal('结果核对未完成', outcome.reason), reason: outcome.reason })
    })
  }

  const runRevoke = (): void => {
    if (onRevoke === undefined) {
      setConfirmOpen(false)
      setNotice({ text: '此连接暂不支持撤销。', reason: 'connector-revoke-unavailable' })
      return
    }
    setBusy(true)
    void onRevoke(server).then((outcome) => {
      setBusy(false)
      setConfirmOpen(false)
      if (outcome.kind === 'revoked') {
        setReceipts(outcome.operationSteps ?? null)
        setNotice({
          text: outcome.remote === 'revoked'
            ? '已撤销本机授权，并已通知远端服务。'
            : outcome.remote === 'unavailable'
              ? '已撤销本机授权；远端服务未提供吊销接口，结果待核对。'
              : '已撤销本机授权；远端吊销失败，结果待核对。',
          ...(outcome.code === undefined ? {} : { reason: outcome.code }),
        })
        return
      }
      if (outcome.kind === 'refused' || outcome.kind === 'unavailable') {
        if (outcome.code === 'mcp-revoke-timeout') {
          setReceipts([{
            operationId: `mcp-revoke-timeout:${server.serverName}`,
            stepKey: 'verify_auth',
            state: 'unknown_timeout',
            retainedObjectSummary: '撤销请求超时，请核对本机与远端授权状态，不要盲目重试。',
            retryableSingleStep: false,
          }])
          setNotice({ text: '撤销结果待核对：请点击下方「核对结果」确认状态。', reason: outcome.code })
          return
        }
        setNotice({ text: explainRefusal('撤销连接未生效', outcome.code), reason: outcome.code })
        return
      }
      setNotice({ text: '撤销结果待核对。', reason: 'connector-revoke-unknown' })
    })
  }

  return <>
    <div className="sage-drawer-scrim" aria-hidden="true" onClick={() => { closeGuard.requestClose() }} />
    <section className="connector-drawer" role="dialog" aria-modal="true" aria-label="连接详情"
      onClick={(e) => { closeGuard.handleBackdropClick(e) }}>
    <section className="connector-drawer-body" aria-label={`${server.serverName} 连接器详情`}>
      <header className="connector-drawer-head">
        <div>
          <strong>{title}</strong>
          <span className="page-note">{server.serverName}</span>
        </div>
        <button type="button" className="text-button" aria-label="返回连接器" title="返回连接器列表" onClick={() => { closeGuard.requestClose() }}>返回连接器</button>
      </header>
      {dirtyPromptOpen
        ? <div className="sg-dirty-close-bar" role="alert" aria-label={DIRTY_CLOSE_PROMPT_COPY.headline}>
          <span>{DIRTY_CLOSE_PROMPT_COPY.headline}</span>
          <div className="page-tools">
            {onSaveDirty !== undefined
              ? <button type="button" className="text-button" aria-label={DIRTY_CLOSE_PROMPT_COPY.saveLabel}
                onClick={() => { setDirtyPromptOpen(false); void onSaveDirty() }}>{DIRTY_CLOSE_PROMPT_COPY.saveLabel}</button>
              : null}
            <button type="button" className="text-button" aria-label={DIRTY_CLOSE_PROMPT_COPY.discardLabel}
              onClick={() => { setDirtyPromptOpen(false); onClose() }}>{DIRTY_CLOSE_PROMPT_COPY.discardLabel}</button>
            <button type="button" className="text-button" aria-label={DIRTY_CLOSE_PROMPT_COPY.continueLabel}
              onClick={() => setDirtyPromptOpen(false)}>{DIRTY_CLOSE_PROMPT_COPY.continueLabel}</button>
          </div>
        </div>
        : null}

      <section aria-label="账号与授权凭据状态">
        <h2>账号与授权凭据状态</h2>
        <dl className="market-card-facts">
          <div><dt>显示名称</dt><dd>{title}</dd></div>
          <div><dt>执行目标</dt><dd>{server.serverName}</dd></div>
          <div><dt>系统分类</dt><dd data-connector-category={dto.systemCategory}>{CONNECTOR_CATEGORY_LABEL[dto.systemCategory]}</dd></div>
          <div><dt>连接器类型</dt><dd>{server.connectorType ?? '未标注'}</dd></div>
          <div><dt>账号标识</dt><dd>{server.accountId ?? '未标注'}</dd></div>
          <div><dt>已核验账号</dt><dd>{dto.verifiedAccountSummary ?? '未知'}</dd></div>
          <div><dt>配置</dt><dd data-connector-config={dto.configState}><StatusDot tone={facts.config === '已保存' ? 'success' : 'warning'} label={facts.config} /></dd></div>
          <div><dt>授权</dt><dd data-connector-auth={dto.authState}><StatusDot tone={facts.auth === '已授权' ? 'success' : facts.auth === '需重新授权' ? 'warning' : facts.auth === '已撤销' ? 'danger' : 'neutral'} label={facts.auth} /></dd></div>
          <div><dt>运行</dt><dd data-connector-runtime={server.runtimeState ?? server.state}><StatusDot tone={facts.runtime === '运行已验证' ? 'success' : facts.runtime === '当前不可用' ? 'danger' : facts.runtime === '旧配置运行中 · 待重启生效' ? 'warning' : 'neutral'} label={facts.runtime} /></dd></div>
          <div><dt>权限档位</dt><dd data-permission-tier={dto.permissionTier}>{dto.permissionTier === 'execute' ? '已声明高危执行（未开放）' : dto.permissionTier === 'draft_write' ? '只读 / 写草稿' : '只读'}</dd></div>
        </dl>
        <div className="page-tools">
          {onEdit !== undefined
            ? <button type="button" className="text-button" aria-label={`编辑 ${server.serverName} 配置`}
              onClick={() => onEdit(server)}>编辑</button>
            : null}
          {onProbe !== undefined
            ? <button type="button" className="text-button" aria-label={`测试连接 ${server.serverName}`}
              disabled={busy} onClick={runProbe}>测试连接</button>
            : null}
          {(server.state === 'saved' || server.configState === 'pending_restart') && onRestartHost !== undefined
            ? <button type="button" className="text-button" aria-label={`重启挂载 ${server.serverName}`}
              onClick={() => onRestartHost()}>重启挂载</button>
            : null}
        </div>
        {probe !== null
          ? <div className="sg-mcp-probe-card" data-ok={String(probe.ok)} role="status">
            <span className="sg-mcp-probe-meta">{probe.ok ? '连接成功' : '连接失败'} · {String(probe.durationMs)} ms</span>
            {probe.message !== undefined ? <p className="page-note">{probe.message}</p> : null}
          </div>
          : null}
        {selfHealCode !== null
          ? <ConnectorSelfHealCard errorCode={selfHealCode} busy={busy} {...(onProbe === undefined ? {} : { onRecheck: runProbe })} />
          : null}
      </section>

      <section aria-label="暴露工具">
        <h2>暴露工具 <span>{String(server.tools.length)}</span></h2>
        <EffectiveToolsetInspector tools={server.tools} connectorTitle={title} allowFeedbackAutoPass={server.allowFeedbackWithReadonly === true} />
        {server.tools.length === 0
          ? <p className="page-note">当前没有可见工具。</p>
          : <ul className="extension-tool-list" aria-label="连接工具列表">
            {server.tools.map((tool) => <li key={tool} className="extension-tool-row" data-tool-name={tool}>
              <strong>{tool}</strong>
            </li>)}
          </ul>}
      </section>

      <section aria-label="关联知识库">
        <h2>关联知识库</h2>
        {boundIds === undefined
          ? <p className="page-note" data-reason="connector-kb-list-unavailable">关联知识库列表暂时无法核对。</p>
          : boundIds.length === 0
            ? <p className="page-note">未关联知识库。</p>
            : <ul className="settings-list" aria-label="关联知识库列表">
              {boundIds.map((baseId) => <li key={baseId} className="settings-observed-row">
                <span className="settings-row-text"><strong>{baseId}</strong></span>
              </li>)}
            </ul>}
        {onQuickBindKb !== undefined && (boundIds === undefined || boundIds.length === 0)
          ? <button type="button" className="text-button" aria-label={`绑定 ${server.serverName} 知识库`}
            onClick={() => onQuickBindKb(server)}>绑定知识库</button>
          : null}
      </section>

      <section aria-label="最近操作与折叠诊断">
        <h2>最近操作与诊断</h2>
        {notice !== null
          ? <p className="page-note" role="status" {...(notice.reason === undefined ? {} : { 'data-reason': notice.reason })}>{notice.text}</p>
          : <p className="page-note">本次会话暂无操作记录。</p>}
        <OperationReceiptPanel receipts={receipts}
          onRetryStep={(receipt) => {
            runRetryStep(receipt)
          }}
          onReconcile={(receipt) => {
            runReconcile(receipt)
          }} />
        <details className="sage-tech-detail-flat" data-tech-detail="true">
          <summary>技术诊断</summary>
          <dl className="market-card-facts">
            <div><dt>实例标识</dt><dd>{dto.connectionId}</dd></div>
            <div><dt>执行目标</dt><dd>{server.serverName}</dd></div>
            <div><dt>传输</dt><dd>{server.transport}</dd></div>
            <div><dt>更新时间</dt><dd>{server.updatedAt ?? '未记录'}</dd></div>
          </dl>
        </details>
        <LifecycleBoundaryLegend />
        <div className="connector-revoke-row">
          <button
            type="button"
            className="text-button connector-revoke-btn"
            aria-label={`撤销连接 ${server.serverName}`}
            title="断开并撤销本机与远端授权"
            disabled={busy}
            onClick={() => setConfirmOpen(true)}
          >
            断开并撤销授权
          </button>
        </div>
      </section>
    </section>

    {confirmOpen
      ? <ConfirmDialog title="确认撤销此连接？"
        className="connector-revoke-dialog"
        backdropClassName="connector-revoke-backdrop"
        message={`撤销前请确认影响面。${impactLine('受影响专家', server.affectedExpertIds)} ${impactLine('受影响工作流', server.affectedWorkflowSlugs)} ${impactLine('关联知识库', server.boundKnowledgeBaseIds)} 确认后立即删除本机授权。`}
        confirmLabel="确认撤销" cancelLabel="取消" variant="danger"
        onConfirm={runRevoke} onCancel={() => setConfirmOpen(false)} />
      : null}
  </section>
  </>
}
