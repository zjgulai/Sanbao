/**
 * Wave 7 B02 + B03 (ADR-0526): Security, Process Sandbox & 0.2.2 Native Capabilities Pane.
 *
 * Mounted inside `Settings › 安全` below the observed structure rows (with zero unsolicited
 * network call on mount so existing settings controller tests remain undisturbed). Persists
 * changes via `createDesktopKnowledgeBase({ kind: 'runtime-capabilities-update', ... })`, which
 * updates `$SAGE_ROOT/preferences/runtime-capabilities.json`, writes `cordis.local.patch.yml`,
 * and re-seals the active generation (`ADR-0518`).
 */
import { useEffect, useState, type ReactNode } from 'react'
import { sanitizeDisplayDataRoot } from '../../../../domain/security-display.js'
import { encodeQrMatrix, encodeQrPathData } from '../../../qr-encoder.js'
import { createDesktopKnowledgeBase, type DesktopReadoutDiagnostics } from '../client/client.js'
import type { SessionControlResult } from '../session/session-controls.js'
import type { DesktopApprovalGrant } from '../session/session.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { FeatureGateNotice } from '../ui/feature-gate-banner.js'
import { Switch } from '../ui/field-controls.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { explainRefusal } from '../ui/reason-copy.js'
import type { SettingsController } from './settings-controller.js'

export interface SandboxCapabilitiesViewState {
  readonly sandboxMode: 'workspace-write' | 'read-only'
  readonly agentTeamEnabled: boolean
  readonly worktreeIsolationEnabled: boolean
  readonly sessionSearchEnabled: boolean
  readonly commerceOperatorsMcpEnabled: boolean
  readonly knowledgeRecallMcpEnabled: boolean
  readonly companionBrowserEnabled: boolean
  readonly pairingCode: string | null
  readonly pairingExpiresAt?: string | null
  readonly pairingAllowLan?: boolean
  readonly pairingUrl?: string | null
  readonly pairingLanEnabled?: boolean
}

const DEFAULT_VIEW: SandboxCapabilitiesViewState = {
  sandboxMode: 'workspace-write',
  agentTeamEnabled: true,
  worktreeIsolationEnabled: false,
  sessionSearchEnabled: false,
  commerceOperatorsMcpEnabled: true,
  knowledgeRecallMcpEnabled: true,
  companionBrowserEnabled: false,
  pairingCode: null,
  pairingExpiresAt: null,
  pairingAllowLan: false,
  pairingUrl: null,
  pairingLanEnabled: false,
}

function PairingCodeVisual({ code, url }: { readonly code: string; readonly url: string | null }): ReactNode {
  const payload = url !== null && url.trim() !== '' ? url : `sage-pair:${code}`
  const matrix = encodeQrMatrix(payload)
  const { total, pathData } = encodeQrPathData(matrix, 4)
  return (
    <svg
      width="72"
      height="72"
      viewBox={`0 0 ${String(total)} ${String(total)}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`手机审批配对二维码 ${code}`}
    >
      <rect width={total} height={total} fill="#ffffff" />
      <path d={pathData} fill="#000000" />
    </svg>
  )
}

const GRANT_SCOPE_TEXT: Readonly<Record<DesktopApprovalGrant['scope'], string>> = {
  matter: '当前任务内',
  workspace: '当前工作区内',
  connector: '连接器',
}

export function SettingsSandboxCompanionsSection({
  initialState,
  settings,
  diagnostics,
  activeApprovalGrants,
  onRevokeApprovalGrant,
  onLockWorkspace,
}: {
  readonly initialState?: Partial<SandboxCapabilitiesViewState> | undefined
  readonly settings?: SettingsController | undefined
  readonly diagnostics?: DesktopReadoutDiagnostics | undefined
  readonly activeApprovalGrants?: readonly DesktopApprovalGrant[] | undefined
  readonly onRevokeApprovalGrant?: ((grantId: string) => Promise<SessionControlResult>) | undefined
  readonly onLockWorkspace?: (() => void) | undefined
}): ReactNode {
  const copy = useDesktopCopy()
  const [state, setState] = useState<SandboxCapabilitiesViewState>(() => ({
    ...DEFAULT_VIEW,
    ...initialState,
  }))
  const [settingsSnap, setSettingsSnap] = useState(() => settings?.snapshot())
  const [protectBusy, setProtectBusy] = useState(false)
  const [protectNote, setProtectNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [revokingGrantId, setRevokingGrantId] = useState<string | null>(null)
  const [grantNote, setGrantNote] = useState('')
  const [grantRevokeState, setGrantRevokeState] = useState<'idle' | 'ok' | 'unknown' | 'failed'>('idle')
  const [note, setNote] = useState('')

  useEffect(() => {
    if (settings === undefined) return
    return settings.subscribe(setSettingsSnap)
  }, [settings])

  const uiSession = settingsSnap?.read.kind === 'read' ? settingsSnap.read.value.uiSession : undefined
  const canSaveProtection = settings?.saveUiSession !== undefined && !protectBusy

  const toggleProtection = (
    key: 'securityTouchIdConfirm' | 'securityNewDeviceAlert' | 'securityIdleLock15m',
    checked: boolean,
    label: string,
  ): void => {
    if (settings?.saveUiSession === undefined || protectBusy) return
    setProtectBusy(true)
    setProtectNote('')
    void settings.saveUiSession({ [key]: checked }).then((outcome) => {
      setProtectBusy(false)
      setProtectNote(
        outcome.outcome === 'saved'
          ? `${label}${checked ? '已开启' : '已关闭'}。`
          : '会话保护偏好保存未成功，请重试。',
      )
    }, () => {
      setProtectBusy(false)
      setProtectNote('会话保护偏好保存未成功，请重试。')
    })
  }

  const handleRevokeGrant = async (grantId: string) => {
    if (onRevokeApprovalGrant === undefined || revokingGrantId !== null) return
    setRevokingGrantId(grantId)
    setGrantNote('')
    try {
      const result = await onRevokeApprovalGrant(grantId)
      if (!result.ok) {
        setGrantRevokeState('failed')
        setGrantNote(explainRefusal('撤销自动放行授权未生效', result.code ?? 'unknown'))
      } else {
        setGrantRevokeState(result.receiptState === 'unknown' ? 'unknown' : 'ok')
        setGrantNote(result.receiptState === 'unknown' ? '撤销结果未知（已记录，待核对）。' : '已撤销该自动放行授权。')
      }
    } finally {
      setRevokingGrantId(null)
    }
  }

  const applyPatch = (
    patch: {
      readonly sandboxMode?: 'workspace-write' | 'read-only'
      readonly agentTeamEnabled?: boolean
      readonly worktreeIsolationEnabled?: boolean
      readonly sessionSearchEnabled?: boolean
      readonly commerceOperatorsMcpEnabled?: boolean
      readonly knowledgeRecallMcpEnabled?: boolean
      readonly companionBrowserEnabled?: boolean
      readonly mobilePairingAction?: 'mint' | 'revoke'
      readonly mobilePairingAllowLan?: boolean
    },
    successNote: string,
  ) => {
    setBusy(true)
    setNote('')
    void createDesktopKnowledgeBase({ kind: 'runtime-capabilities-update', ...patch }).then((outcome) => {
      setBusy(false)
      if (!outcome.ok) {
        setNote(explainRefusal('安全与基座策略更新未生效', outcome.code ?? 'knowledge-store-unavailable'))
        return
      }
      setState((prev) => ({
        sandboxMode: patch.sandboxMode ?? prev.sandboxMode,
        agentTeamEnabled: patch.agentTeamEnabled ?? prev.agentTeamEnabled,
        worktreeIsolationEnabled: patch.worktreeIsolationEnabled ?? prev.worktreeIsolationEnabled,
        sessionSearchEnabled: patch.sessionSearchEnabled ?? prev.sessionSearchEnabled,
        commerceOperatorsMcpEnabled: patch.commerceOperatorsMcpEnabled ?? prev.commerceOperatorsMcpEnabled,
        knowledgeRecallMcpEnabled: patch.knowledgeRecallMcpEnabled ?? prev.knowledgeRecallMcpEnabled,
        companionBrowserEnabled: patch.companionBrowserEnabled ?? prev.companionBrowserEnabled,
        pairingAllowLan: patch.mobilePairingAllowLan ?? prev.pairingAllowLan ?? false,
        pairingCode: patch.mobilePairingAction === 'mint'
          ? (outcome.baseId?.startsWith('PAIR:') ? outcome.baseId.slice(5) : '已签发')
          : patch.mobilePairingAction === 'revoke'
            ? null
            : prev.pairingCode,
        pairingExpiresAt: patch.mobilePairingAction === 'revoke'
          ? null
          : (outcome.pairing?.expiresAt ?? prev.pairingExpiresAt ?? null),
        pairingUrl: patch.mobilePairingAction === 'revoke'
          ? null
          : (outcome.pairing?.url ?? prev.pairingUrl ?? null),
        pairingLanEnabled: patch.mobilePairingAction === 'revoke'
          ? false
          : (outcome.pairing?.lanEnabled ?? prev.pairingLanEnabled ?? false),
      }))
      setNote(successNote)
    })
  }

  return (
    <section className="settings-observed-group" aria-label="文件与工具安全权限">
      <h3>{copy.settings.sandboxTitle}</h3>
      <ul>
        <li className="settings-observed-row">
          <span className="settings-row-text">
            <strong>文件与命令读写权限</strong>
            <small>默认只允许读写已授权的工作区文件夹；切到「只读保护」后只查看不改文件。</small>
          </span>
          <div className="sg-segmented" role="group" aria-label="文件权限模式选择">
            <button type="button" aria-pressed={state.sandboxMode === 'workspace-write'} disabled={busy}
              className={`sg-segmented-item${state.sandboxMode === 'workspace-write' ? ' is-selected active' : ''}`}
              onClick={() => applyPatch({ sandboxMode: 'workspace-write' }, '已切到「工作区读写」，重启应用后生效。')}>
              工作区读写
            </button>
            <button type="button" aria-pressed={state.sandboxMode === 'read-only'} disabled={busy}
              className={`sg-segmented-item${state.sandboxMode === 'read-only' ? ' is-selected active' : ''}`}
              onClick={() => applyPatch({ sandboxMode: 'read-only' }, '已切到「只读保护」，重启应用后生效。')}>
              只读保护
            </button>
          </div>
        </li>
        <li className="settings-observed-row">
          <span className="settings-row-text">
            <strong>多专家共同处理同一任务</strong>
            <small>允许多个岗位专家共享任务进度并协同推进。</small>
          </span>
          <Switch label="启用多专家共享任务板" checked={state.agentTeamEnabled} disabled={busy}
            onChange={(checked) => applyPatch({ agentTeamEnabled: checked }, checked ? '已开启多专家协同。' : '已关闭多专家协同。')} />
        </li>
        <li className="settings-observed-row">
          <span className="settings-row-text">
            <strong>多任务并行改文件隔离</strong>
            <small>多位专家同时修改文件时各自建副本，互不覆盖原文件。</small>
          </span>
          <Switch label="启用并行改文件隔离" checked={state.worktreeIsolationEnabled} disabled={busy}
            onChange={(checked) => applyPatch({ worktreeIsolationEnabled: checked }, checked ? '已开启并行改文件隔离，重启后生效。' : '已关闭并行改文件隔离。')} />
        </li>
        <li className="settings-observed-row">
          <span className="settings-row-text">
            <strong>历史对话全文快搜</strong>
            <small>首次搜索时建立本地索引，加快翻查过往任务记录。</small>
          </span>
          <Switch label="启用历史对话全文快搜" checked={state.sessionSearchEnabled} disabled={busy}
            onChange={(checked) => applyPatch({ sessionSearchEnabled: checked }, checked ? '已开启历史对话快搜。' : '已关闭历史对话快搜。')} />
        </li>
        <li className="settings-observed-row">
          <span className="settings-row-text">
            <strong>跨境电商利润与运费计算工具</strong>
            <small>提供毛利、材积重、1688 到仓成本和站点合规检查计算工具。</small>
          </span>
          <Switch label="启用跨境电商计算工具" checked={state.commerceOperatorsMcpEnabled} disabled={busy}
            onChange={(checked) => applyPatch({ commerceOperatorsMcpEnabled: checked }, checked ? '已开启跨境计算工具，重启后生效。' : '已停用跨境计算工具。')} />
        </li>
        <li className="settings-observed-row">
          <span className="settings-row-text">
            <strong>本地知识库与记忆召回工具（标准工具连接）</strong>
            <small>默认开启，允许助手按需检索全局个人知识库与过往记忆（遵循工作区隔离）。</small>
          </span>
          <Switch label="启用本地知识库与记忆召回工具" checked={state.knowledgeRecallMcpEnabled} disabled={busy}
            onChange={(checked) => applyPatch({ knowledgeRecallMcpEnabled: checked }, checked ? '已开启本地知识召回工具，重启后生效。' : '已停用本地知识召回工具，重启后生效。')} />
        </li>
        <li className="settings-observed-row">
          <span className="settings-row-text">
            <strong>对话内受控网页浏览</strong>
            <small>开启后可在任务旁打开隔离网页窗口查看店铺或竞品页面。</small>
          </span>
          <Switch label="启用受控网页浏览" checked={state.companionBrowserEnabled} disabled={busy}
            onChange={(checked) => applyPatch({ companionBrowserEnabled: checked }, checked ? '已开启受控网页浏览。' : '已关闭受控网页浏览。')} />
        </li>
        <li className="settings-observed-row">
          <span className="settings-row-text">
            <strong>手机审批一次性配对码与二维码</strong>
            <small>
              {state.pairingCode !== null
                ? `当前 6 位配对码：${state.pairingCode}${state.pairingExpiresAt ? ` · 有效期至 ${state.pairingExpiresAt}` : '（10 分钟内有效）'}${state.pairingUrl ? ` · 访问地址：${state.pairingUrl}（${state.pairingLanEnabled ? '局域网可达' : '仅本机 127.0.0.1'}）` : ''}`
                : '默认关闭；点击生成 10 分钟有效的一次性 6 位配对码与扫码地址。'}
            </small>
          </span>
          {state.pairingCode !== null ? <PairingCodeVisual code={state.pairingCode} url={state.pairingUrl ?? null} /> : null}
          {state.pairingCode === null ? (
            <button type="button" className="text-button" disabled={busy} aria-label="生成手机配对码"
              onClick={() => applyPatch({ mobilePairingAction: 'mint' }, '已生成 6 位配对码（10 分钟内有效）。')}>
              生成配对码
            </button>
          ) : (
            <button type="button" className="text-button" disabled={busy} aria-label="停用手机配对码"
              onClick={() => applyPatch({ mobilePairingAction: 'revoke' }, '已停用当前配对码。')}>
              停用配对
            </button>
          )}
        </li>
        <li className="settings-observed-row">
          <span className="settings-row-text">
            <strong>允许局域网手机访问</strong>
            <small>默认仅在本机内部使用，不对外开放；开启后仅在当前局域网内可见，方便同局域网手机扫码审批。注意：局域网模式下数据未加密传输，配对码与授权信息可能被同网段设备截获，请仅在可信网络临时开启。</small>
          </span>
          <Switch
            label="允许局域网手机访问"
            checked={state.pairingAllowLan === true}
            disabled={busy}
            onChange={(checked) => applyPatch(
              { mobilePairingAllowLan: checked },
              checked ? '已开启局域网手机访问，扫码地址将优先使用局域网地址。' : '已关闭局域网手机访问，配对服务仅在本机使用。',
            )}
          />
        </li>
        <li className="settings-observed-row">
          <span className="settings-row-text">
            <strong>桌面自动点击控制</strong>
            <small>涉及系统辅助功能与录屏高权限，当前默认锁定关闭。</small>
          </span>
          <span className="settings-observed-state">默认锁定</span>
        </li>
      </ul>
      <FeatureGateNotice gateId="automation.computer-use" variant="inline" compact />
      {note !== '' ? <p className="page-note" role="status">{note}</p> : null}
      {activeApprovalGrants !== undefined
        ? <section className="settings-observed-group" aria-label="已保存的自动放行授权">
          <h3>已保存的自动放行授权</h3>
          <p className="page-note">授权按任务、工作区或连接器限定；撤销后下一次调用会重新询问，不影响已有任务结果。</p>
          {activeApprovalGrants.length === 0
            ? <p className="page-note">当前任务暂无已保存的长期自动放行授权。</p>
            : <ul>
              {activeApprovalGrants.map((grant) => (
                <li key={grant.grantId} className="settings-observed-row">
                  <span className="settings-row-text" data-grant-scope={grant.scope}>
                    <strong>{`${GRANT_SCOPE_TEXT[grant.scope]} · ${grant.ref}`}</strong>
                    <small>{grant.expiresAt === null ? '长期有效' : `有效期至 ${grant.expiresAt}`}</small>
                  </span>
                  {onRevokeApprovalGrant !== undefined
                    ? <button
                        type="button"
                        className="text-button danger-button"
                        disabled={revokingGrantId !== null}
                        aria-label={`撤销授权 ${grant.ref}`}
                        onClick={() => { void handleRevokeGrant(grant.grantId) }}>
                        {revokingGrantId === grant.grantId ? '撤销中…' : '撤销'}
                      </button>
                    : <span className="settings-observed-state">仅查看</span>}
                </li>
              ))}
            </ul>}
          {grantNote !== '' ? <p className="page-note" role="status" data-revoke-result={grantRevokeState}>{grantNote}</p> : null}
        </section>
        : null}

      <section className="settings-observed-group settings-observed-card d7-card" aria-label="数据目录归属与启动保护">
        <div className="models-section-head">
          <h3>数据目录归属与启动保护</h3>
          <span data-seal-state={diagnostics?.rootSealSummary?.state ?? (diagnostics?.dataRoot ? 'sealed' : 'pending')}>
            <StatusDot
              tone={diagnostics?.rootSealSummary?.state === 'sealed' || (diagnostics?.rootSealSummary?.state === undefined && (diagnostics?.dataRoot ?? '') !== '') ? 'success' : 'warning'}
              label={diagnostics?.rootSealSummary?.state === 'sealed' || (diagnostics?.rootSealSummary?.state === undefined && (diagnostics?.dataRoot ?? '') !== '') ? '仅本机可读 · 已安全保护' : '待核验'}
            />
          </span>
        </div>
        <p className="page-note">
          当前数据目录绑定本机安全存储与当前账号，跨账号或越权写入会被启动保护拦截。
        </p>
        <div className="d7-pw ds1-num">
          {sanitizeDisplayDataRoot(diagnostics?.rootSealSummary?.displayRootPath ?? diagnostics?.dataRoot)}
        </div>
        <details className="matter-admin-details" data-owner-receipt="true" data-tech-detail="true">
          <summary>查看归属回执</summary>
          <p className="page-note">
            {`安全保护：${diagnostics?.rootSealSummary?.state === 'sealed' || (diagnostics?.rootSealSummary?.state === undefined && (diagnostics?.dataRoot ?? '') !== '') ? '仅本机可读 · 已安全保护' : '待核验'} · 安全存储：${diagnostics?.rootSealSummary?.keychainStatus?.includes('已绑定') === true ? '已绑定本机安全存储' : diagnostics?.rootSealSummary?.keychainStatus ? '本机安全存储暂不可用' : '已绑定本机安全存储'}`}
          </p>
          <p className="page-note ds1-num">
            {`数据目录：${sanitizeDisplayDataRoot(diagnostics?.rootSealSummary?.displayRootPath ?? diagnostics?.dataRoot)} · 清单摘要：${diagnostics?.rootSealSummary?.manifestSha256Short ?? diagnostics?.manifestSha256Short ?? '未读到'}${diagnostics?.rootSealSummary?.lastVerifiedAt ? ` · 最近校验：${diagnostics.rootSealSummary.lastVerifiedAt.slice(0, 19).replace('T', ' ')}` : ''}`}
          </p>
        </details>
      </section>

      <section className="settings-observed-group settings-observed-card d7-card" aria-label="高风险操作与会话保护">
        <div className="models-section-head">
          <h3>高风险操作与会话保护</h3>
          <button
            type="button"
            className="text-button d7-lt"
            aria-label="立即锁定工作台"
            disabled={onLockWorkspace === undefined}
            title={onLockWorkspace === undefined ? '当前仅预览，接入主窗口后可锁定工作区' : '立即锁定工作区，后台自动化继续运行'}
            onClick={() => onLockWorkspace?.()}
          >
            立即锁定工作区
          </button>
        </div>
        <ul className="d7-sl">
          <li className="settings-observed-row">
            <span className="settings-row-text">
              <strong>外部发布与付费动作需生物识别复核</strong>
              <small>
                {diagnostics?.biometricSupported === false
                  ? '当前设备不支持 Touch ID，已自动降级为二次显式确认。'
                  : '包含发送对外邮件、变更账单限额与授权新连接器前进行本机身份复核。'}
              </small>
            </span>
            <Switch
              label="外部发布与付费动作需生物识别复核"
              checked={uiSession?.securityTouchIdConfirm === true}
              disabled={!canSaveProtection}
              onChange={(checked) => toggleProtection('securityTouchIdConfirm', checked, '高风险生物识别复核')}
            />
          </li>
          <li className="settings-observed-row">
            <span className="settings-row-text">
              <strong>新设备登录即时提醒</strong>
              <small>有新终端验证登录时记录提醒并要求本机复核。</small>
            </span>
            <Switch
              label="新设备登录即时提醒"
              checked={uiSession?.securityNewDeviceAlert === true}
              disabled={!canSaveProtection}
              onChange={(checked) => toggleProtection('securityNewDeviceAlert', checked, '新设备登录即时提醒')}
            />
          </li>
          <li className="settings-observed-row">
            <span className="settings-row-text">
              <strong>闲置 15 分钟后自动锁定桌面端</strong>
              <small>锁定期间本地自动化与调度规则保持按计划执行。</small>
            </span>
            <Switch
              label="闲置 15 分钟后自动锁定桌面端"
              checked={uiSession?.securityIdleLock15m === true}
              disabled={!canSaveProtection}
              onChange={(checked) => toggleProtection('securityIdleLock15m', checked, '闲置 15 分钟自动锁定')}
            />
          </li>
        </ul>
        {settings === undefined
          ? <p className="page-note">当前仅展示，连接本机设置服务后可保存本地会话保护偏好。</p>
          : null}
        {protectNote !== '' ? <p className="page-note" role="status">{protectNote}</p> : null}
      </section>

      <section className="settings-observed-group settings-observed-card d7-card" aria-label="多端登录设备">
        <div className="models-section-head">
          <h3>已登录设备</h3>
          <StatusDot tone="success" label="当前设备 · 在线" />
        </div>
        <p className="page-note">
          当前桌面版本仅追踪本机单设备会话与一次性手机配对审批码；跨设备远程下线能力随云端账户同步服务一并开放。
        </p>
      </section>
    </section>
  )
}
