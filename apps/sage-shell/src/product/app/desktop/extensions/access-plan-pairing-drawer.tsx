/**
 * AP-T03: Embedded《Store 接入计划核验与装配确认单》drawer for「扩展 → 市场」.
 *
 * Visual & Security invariants:
 * - 100% reuses `.plugin-drawer` geometry & semantic tokens (`var(--sage-*)`), zero CSS gradients,
 *   zero `opacity: 0.4/0.5`, `tabular-nums` on every version, count, and credit figure.
 * - Zero silent auto-mounting: Deep Link wake or manual code input ONLY performs a read-only
 *   preview (`GET /.sage/cloud-commerce?resource=store-access-plan-preview`). Disk writes run
 *   exclusively on explicit user click of「确认执行装配」with `(code, frozenPlanDigest)` TOCTOU check.
 * - Zero forbidden engineering terms in seller-visible JSX text or attributes.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import {
  ACCESS_PLAN_CODE_RE,
  ACCESS_PLAN_SEVEN_DIMENSIONS,
  type AccessPlanKind,
  type AccessPlanSanbaoBucketLabel,
  type AccessPlanSevenDimensionKey,
  type AccessReceiptItemState,
  type AccessReceiptOverallState,
  type StoreAccessPlanConfirmRead,
  type StoreAccessPlanPreviewComponentDTO,
  type StoreAccessPlanPreviewRead,
  type StoreAccessPlanReceiptSyncDTO,
} from '../../../../domain/access-plan-contracts.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import { describeReasonFamily } from '../ui/reason-copy.js'
import {
  confirmStoreAccessPlan,
  flushStoreAccessPlanReceipts,
  previewStoreAccessPlan,
  type AccessPlanAuthIssue,
} from './access-plan-client.js'
import {
  buildAccessPlanComponentLookup,
  resolveAccessPlanItemView,
} from './access-plan-display.js'

const FIVE_BUCKETS: readonly AccessPlanSanbaoBucketLabel[] = [
  '工作流',
  '专家',
  '知识中心',
  '扩展',
  '自动化',
]

const PLAN_KIND_LABEL: Readonly<Record<AccessPlanKind, string>> = {
  initial: '首次装配方案',
  upgrade: '版本升级方案',
  scope_change: '权限与范围变更',
}

const ITEM_STATE_LABEL: Readonly<Record<AccessReceiptItemState, string>> = {
  succeeded: '成功',
  failed: '失败',
  pending: '待决（待重启应用或完成连接授权后生效）',
  unknown: '未知',
}

const OVERALL_STATE_LABEL: Readonly<Record<AccessReceiptOverallState, string>> = {
  succeeded: '全部就绪',
  partial_blocked: '部分阻塞（安全锁定）',
  failed: '装配未通过',
  pending: '待决生效',
  unknown: '状态待核实',
}

const SEVEN_DIM_LABEL: Readonly<Record<AccessPlanSevenDimensionKey, string>> = {
  mounted: '挂载',
  observed: '观测',
  enabled: '启用',
  approved: '核准',
  compatible: '兼容',
  authorized: '授权',
  available: '可用',
}

function countPassedDimensions(dim: Readonly<Record<AccessPlanSevenDimensionKey, boolean>>): number {
  let count = 0
  for (const key of ACCESS_PLAN_SEVEN_DIMENSIONS) {
    if (dim[key]) count += 1
  }
  return count
}

function formatIsoDisplay(iso: string): string {
  const parsed = Date.parse(iso)
  if (!Number.isFinite(parsed)) return iso
  return iso.replace('T', ' ').replace(/\.\d+Z$/u, ' UTC').replace(/Z$/u, ' UTC')
}

export function AccessPlanPairingDrawer({
  initialPlanCode,
  triggerSeq,
  onClose,
  onMounted,
  onRequestDesktopLogin,
}: {
  readonly initialPlanCode?: string | null
  readonly triggerSeq?: number
  readonly onClose: () => void
  readonly onMounted?: () => void
  readonly onRequestDesktopLogin?: () => void
}): ReactNode {
  const [codeInput, setCodeInput] = useState<string>(() => (initialPlanCode ?? '').trim().toUpperCase())
  const [pullBusy, setPullBusy] = useState(false)
  const [confirmBusy, setConfirmBusy] = useState(false)
  const [flushBusy, setFlushBusy] = useState(false)
  const [retainSafeComponents, setRetainSafeComponents] = useState(true)
  const [authIssue, setAuthIssue] = useState<{ readonly kind: AccessPlanAuthIssue; readonly code: string } | null>(null)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [preview, setPreview] = useState<StoreAccessPlanPreviewRead | null>(null)
  const [mountResult, setMountResult] = useState<StoreAccessPlanConfirmRead | null>(null)
  const [receiptSync, setReceiptSync] = useState<StoreAccessPlanReceiptSyncDTO | null>(null)
  const lastAutoPulledKeyRef = useRef<string>('')

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isImeComposing(event) && event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const runPreviewPull = useCallback(async (rawTargetCode: string) => {
    const normalized = rawTargetCode.trim().toUpperCase()
    setCodeInput(normalized)
    if (!ACCESS_PLAN_CODE_RE.test(normalized)) {
      setErrorCode('invalid-plan-code')
      setAuthIssue(null)
      return
    }
    setPullBusy(true)
    setErrorCode(null)
    setAuthIssue(null)
    setMountResult(null)
    setReceiptSync(null)
    const outcome = await previewStoreAccessPlan(normalized)
    setPullBusy(false)
    if (outcome.kind === 'ok') {
      setPreview(outcome.data)
      return
    }
    setPreview(null)
    if (outcome.kind === 'auth_required') {
      setAuthIssue({ kind: outcome.authIssue, code: outcome.code })
      return
    }
    setErrorCode(outcome.code)
  }, [])

  useEffect(() => {
    const candidate = (initialPlanCode ?? '').trim().toUpperCase()
    if (!ACCESS_PLAN_CODE_RE.test(candidate)) return
    const pullKey = `${candidate}:${String(triggerSeq ?? 0)}`
    if (lastAutoPulledKeyRef.current === pullKey) return
    lastAutoPulledKeyRef.current = pullKey
    void runPreviewPull(candidate)
  }, [initialPlanCode, triggerSeq, runPreviewPull])

  const handleConfirmMount = async (): Promise<void> => {
    if (preview === null || confirmBusy) return
    setConfirmBusy(true)
    setErrorCode(null)
    setAuthIssue(null)
    const outcome = await confirmStoreAccessPlan({
      code: preview.planCode,
      frozenPlanDigest: preview.frozenPlanDigest,
      retainSafeComponents,
    })
    setConfirmBusy(false)
    if (outcome.kind === 'ok') {
      setMountResult(outcome.data)
      setReceiptSync(outcome.data.receiptSync)
      onMounted?.()
      return
    }
    if (outcome.kind === 'auth_required') {
      setAuthIssue({ kind: outcome.authIssue, code: outcome.code })
      return
    }
    setErrorCode(outcome.code)
  }

  const handleFlushReceipt = async (): Promise<void> => {
    if (flushBusy || receiptSync?.syncState === 'failed_terminal') return
    const targetCode = mountResult?.planCode ?? preview?.planCode
    setFlushBusy(true)
    const outcome = await flushStoreAccessPlanReceipts(targetCode)
    setFlushBusy(false)
    if (outcome.kind === 'ok') {
      const matched = targetCode === undefined
        ? outcome.data.entries[0] ?? null
        : outcome.data.entries.find((entry) => entry.planCode === targetCode) ?? receiptSync
      setReceiptSync(matched)
      return
    }
    if (outcome.kind === 'auth_required') {
      setAuthIssue({ kind: outcome.authIssue, code: outcome.code })
      return
    }
    setErrorCode(outcome.code)
  }

  const addedByBucket = (bucket: AccessPlanSanbaoBucketLabel): readonly StoreAccessPlanPreviewComponentDTO[] =>
    preview === null ? [] : preview.addedComponents.filter((item) => item.bucketLabel === bucket)

  const previewLookup = useMemo(
    () => buildAccessPlanComponentLookup([
      ...(preview?.reusedComponents ?? []),
      ...(preview?.addedComponents ?? []),
    ]),
    [preview],
  )
  const receiptSyncState = receiptSync?.syncState ?? 'pending'
  const receiptSyncTerminal = receiptSyncState === 'failed_terminal'

  const pullDisabled = pullBusy || confirmBusy
  const confirmDisabled = preview === null || confirmBusy || pullBusy

  return (
    <>
      <div className="sage-drawer-scrim" aria-hidden="true" onClick={onClose} />
      <section
        className="plugin-drawer access-plan-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Store 接入计划核验与装配确认单"
        data-access-plan-drawer="true"
      >
      <section className="plugin-drawer-body">
        <header className="plugin-drawer-head">
          <div>
            <strong>Store 接入计划核验与装配确认单</strong>
            <span className="page-note">受控拉取签名快照 · 显式确认后幂等写入本机数据根</span>
          </div>
          <button
            type="button"
            className="text-button"
            aria-label="关闭 Store 接入计划抽屉"
            title="关闭 Store 接入计划抽屉"
            onClick={onClose}
          >
            关闭
          </button>
        </header>

        <section aria-label="引用码核验入口">
          <h2>离线引用码或唤起编码</h2>
          <p className="page-note">
            未能从浏览器直接唤起时，可在此粘贴 Store 生成的只读引用码拉取核验快照。
          </p>
          <div className="access-plan-code-row">
            <input
              className="access-plan-code-input access-plan-num"
              aria-label="Store 接入计划引用码"
              placeholder="如 AP-20261217-XXXX"
              value={codeInput}
              onChange={(event) => setCodeInput(event.target.value.toUpperCase())}
            />
            <button
              type="button"
              className={pullDisabled ? 'plugin-uninstall-locked' : 'primary-button'}
              aria-label="拉取核验快照"
              disabled={pullDisabled}
              onClick={() => { void runPreviewPull(codeInput) }}
            >
              {pullBusy ? '核验中' : '拉取快照'}
            </button>
          </div>

          {authIssue !== null ? (
            <div
              className="access-plan-notice access-plan-notice-warn"
              role="alert"
              data-auth-guidance={authIssue.kind}
              data-reason={authIssue.code}
            >
              <strong>
                {authIssue.kind === 'scope_denied'
                  ? '缺少桌面 Store 访问授权'
                  : '需要先登录云端 Sage 账号'}
              </strong>
              <p className="page-note">
                {authIssue.kind === 'scope_denied'
                  ? '当前账号令牌未包含桌面 Store 授权范围（desktop.store）。请重新登录并授予桌面访问权限后再核验。'
                  : '拉取签名接入计划需要有效的 Sage 云端登录态。请先完成桌面账号登录，再继续拉取与确认装配。'}
              </p>
              {onRequestDesktopLogin !== undefined ? (
                <button
                  type="button"
                  className="primary-button"
                  aria-label="前往登录或重新授权 Sage 账号"
                  onClick={onRequestDesktopLogin}
                >
                  {authIssue.kind === 'scope_denied' ? '重新授权账号' : '前往账号登录'}
                </button>
              ) : null}
            </div>
          ) : null}

          {errorCode !== null ? (
            <p
              className="access-plan-notice access-plan-notice-danger"
              role="alert"
              data-reason={errorCode}
            >
              {errorCode === 'invalid-plan-code'
                ? '引用码格式不正确，请输入形如 AP-20261217-XXXX 的只读引用码。'
                : `核验或装配未通过：${describeReasonFamily(errorCode)}`}
            </p>
          ) : null}
        </section>

        {preview !== null && mountResult === null ? (
          <>
            <section aria-label="冻结快照与计费账户">
              <div className="access-plan-freeze-banner" role="status" data-frozen-banner="true">
                <strong>快照已冻结，确认前不写入本地数据根</strong>
              </div>
              <dl className="market-card-facts">
                <div>
                  <dt>目标计费账户</dt>
                  <dd>{preview.accountLabel}</dd>
                </div>
                <div>
                  <dt>计划引用码</dt>
                  <dd className="access-plan-num">{preview.planCode}</dd>
                </div>
                <div>
                  <dt>方案类型</dt>
                  <dd>{PLAN_KIND_LABEL[preview.planKind]}</dd>
                </div>
                <div>
                  <dt>快照有效期至</dt>
                  <dd className="access-plan-num">{formatIsoDisplay(preview.expiresAt)}</dd>
                </div>
              </dl>
              <details className="sage-tech-detail-flat" data-tech-detail="true">
                <summary>校验指纹</summary>
                <code className="access-plan-num">{preview.frozenPlanDigest.replace(/^sha256:/iu, '')}</code>
              </details>
            </section>

            <section aria-label="可直接复用的本地既有组件">
              <div className="access-plan-section-head">
                <h2>可直接复用的本地既有组件</h2>
                <span className="access-plan-count access-plan-num" data-reused-count={String(preview.reusedComponents.length)}>
                  {`${String(preview.reusedComponents.length)} 项`}
                </span>
              </div>
              {preview.reusedComponents.length === 0 ? (
                <p className="page-note">本机暂无同版本既有组件可直接复用。</p>
              ) : (
                <ul className="access-plan-list">
                  {preview.reusedComponents.map((item) => {
                    const view = resolveAccessPlanItemView(item, previewLookup)
                    return (
                      <li
                        key={item.slug}
                        className="access-plan-item-row"
                        data-disposition="reused"
                        data-component-slug={item.slug}
                      >
                        <div>
                          <strong>{view.displayName}</strong>
                          <span className="page-note">{`${item.bucketLabel} · 直接复用（零覆盖）`}</span>
                        </div>
                        <span className="access-plan-version access-plan-num">{view.versionLabel}</span>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>

            <section aria-label="本次新增挂载的五类归口组件">
              <div className="access-plan-section-head">
                <h2>本次新增挂载的五类归口组件</h2>
                <span className="access-plan-count access-plan-num" data-added-count={String(preview.quotaSummary.addedCount)}>
                  {`${String(preview.quotaSummary.addedCount)} 项`}
                </span>
              </div>
              <div className="access-plan-bucket-groups">
                {FIVE_BUCKETS.map((bucket) => {
                  if (bucket === '自动化') {
                    return (
                      <div key={bucket} className="access-plan-bucket" data-bucket={bucket}>
                        <div className="access-plan-section-head">
                          <h3>自动化</h3>
                          <span className="page-note access-plan-num">{`${String(preview.automationSlugs.length)} 项`}</span>
                        </div>
                        {preview.automationSlugs.length === 0 ? (
                          <p className="page-note">无新增自动化调度项</p>
                        ) : (
                          <ul className="access-plan-list">
                            {preview.automationSlugs.map((slug) => {
                              const view = resolveAccessPlanItemView({ slug, bucketLabel: '自动化' }, previewLookup)
                              return (
                                <li
                                  key={slug}
                                  className="access-plan-item-row"
                                  data-disposition="added"
                                  data-component-slug={slug}
                                >
                                  <div>
                                    <strong>{view.displayName}</strong>
                                    <span className="page-note">默认安全停用，待 7 维门禁全过才允许启用</span>
                                  </div>
                                  <span className="access-plan-version access-plan-num">{view.versionLabel}</span>
                                </li>
                              )
                            })}
                          </ul>
                        )}
                      </div>
                    )
                  }
                  const bucketItems = addedByBucket(bucket)
                  return (
                    <div key={bucket} className="access-plan-bucket" data-bucket={bucket}>
                      <div className="access-plan-section-head">
                        <h3>{bucket}</h3>
                        <span className="page-note access-plan-num">{`${String(bucketItems.length)} 项`}</span>
                      </div>
                      {bucketItems.length === 0 ? (
                        <p className="page-note">{`无新增${bucket}项`}</p>
                      ) : (
                        <ul className="access-plan-list">
                          {bucketItems.map((item) => {
                            const view = resolveAccessPlanItemView(item, previewLookup)
                            return (
                              <li
                                key={item.slug}
                                className="access-plan-item-row"
                                data-disposition="added"
                                data-component-slug={item.slug}
                              >
                                <div>
                                  <strong>{view.displayName}</strong>
                                  <span className="page-note">{item.required ? '必选依赖' : '可选组件'}</span>
                                </div>
                                <span className="access-plan-version access-plan-num">{view.versionLabel}</span>
                              </li>
                            )
                          })}
                        </ul>
                      )}
                      {bucket === '知识中心' ? (
                        <p className="access-plan-kb-layer-row" data-kb-ownership-layer="official-readonly">
                          知识包归属层：Sage 知识包（官方只读） · 官方策展只读快照，不覆盖本地资料
                        </p>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </section>

            <section aria-label="权限范围与预留额度变化">
              <h2>权限范围与预留额度变化</h2>
              <dl className="market-card-facts">
                <div>
                  <dt>最高权限级别</dt>
                  <dd>只读受控接入（零静默外发）</dd>
                </div>
                <div>
                  <dt>预留额度变化</dt>
                  <dd className="access-plan-num">
                    {preview.quotaSummary.reservedCredits !== null
                      ? `${String(preview.quotaSummary.reservedCredits)} 点`
                      : '0 点（不额外冻结额度）'}
                  </dd>
                </div>
                <div>
                  <dt>必选组件数</dt>
                  <dd className="access-plan-num">{`${String(preview.quotaSummary.requiredCount)} 项`}</dd>
                </div>
                <div>
                  <dt>涉及连接器</dt>
                  <dd>
                    {preview.permissionSummary.requestedConnectors.length === 0
                      ? '无额外外部连接器依赖'
                      : preview.permissionSummary.requestedConnectors.join('、')}
                  </dd>
                </div>
              </dl>
              {preview.permissionSummary.scopeNotes.map((note) => (
                <p key={note} className="page-note">{note}</p>
              ))}
              <label className="access-plan-checkbox-row">
                <input
                  type="checkbox"
                  checked={retainSafeComponents}
                  onChange={(event) => setRetainSafeComponents(event.target.checked)}
                />
                <span>部分组件未就绪时保留已通过核验的安全组件</span>
              </label>
              {(() => {
                const reusedCount = preview.reusedComponents.length
                const addedCount = preview.addedComponents.length + preview.automationSlugs.length
                const totalCount = Math.max(1, reusedCount + addedCount)
                const pct = Math.round((reusedCount / totalCount) * 100)
                return (
                  <div className="access-plan-progress-block" aria-label="四态回执预期汇总">
                    <div
                      className="access-plan-progress-track"
                      role="progressbar"
                      aria-label="预检就绪进度"
                      aria-valuemin={0}
                      aria-valuemax={totalCount}
                      aria-valuenow={reusedCount}
                    >
                      <div className="access-plan-progress-fill" data-tone="success" style={{ width: `${String(pct)}%` }} />
                    </div>
                    <div className="access-plan-dot-table">
                      <div className="access-plan-dot-cell" data-item-state="succeeded">
                        <StatusDot tone="success" label={`复用已就绪 ${String(reusedCount)}`} />
                      </div>
                      <div className="access-plan-dot-cell">
                        <StatusDot tone="neutral" label={`本次新增 ${String(addedCount)}`} />
                      </div>
                      <div className="access-plan-dot-cell" data-item-state="pending">
                        <StatusDot tone="warning" label="待补齐 0" />
                      </div>
                      <div className="access-plan-dot-cell">
                        <StatusDot tone="neutral" label="已跳过 0" />
                      </div>
                    </div>
                  </div>
                )
              })()}
              <div className="access-plan-dot-table" aria-label="7 维运行就绪门禁">
                {ACCESS_PLAN_SEVEN_DIMENSIONS.map((dimKey) => (
                  <div key={dimKey} className="access-plan-dot-cell" data-dim-key={dimKey}>
                    <StatusDot tone="neutral" label={`${SEVEN_DIM_LABEL[dimKey]} · 待核验`} />
                  </div>
                ))}
              </div>
            </section>

            <footer className="plugin-drawer-foot">
              <button type="button" className="text-button" onClick={onClose}>取消</button>
              <button
                type="button"
                className={confirmDisabled ? 'plugin-uninstall-locked' : 'primary-button'}
                aria-label="确认执行装配"
                disabled={confirmDisabled}
                onClick={() => { void handleConfirmMount() }}
              >
                {confirmBusy ? '装配执行中' : '确认执行装配'}
              </button>
            </footer>
          </>
        ) : null}

        {mountResult !== null ? (
          <>
            <section aria-label="整单装配结论与远端回执同步">
              <div className="access-plan-section-head">
                <h2>装配执行与四态回执</h2>
                <span
                  className="access-plan-badge"
                  data-overall-state={mountResult.overallState === 'partial_blocked' ? 'partial-locked' : mountResult.overallState}
                >
                  {OVERALL_STATE_LABEL[mountResult.overallState]}
                </span>
              </div>

              {mountResult.overallState === 'partial_blocked' ? (
                <div
                  className="access-plan-notice access-plan-notice-warn"
                  role="alert"
                  data-partial-blocked-alert="true"
                >
                  <strong>
                    已保留就绪的安全组件，但整套方案尚未全过 7 维门禁，关联自动化与运行派发已安全锁定
                  </strong>
                </div>
              ) : null}

              {receiptSyncTerminal ? (
                <div
                  className="access-plan-notice access-plan-notice-warn"
                  role="status"
                  data-terminal-sync-guidance="true"
                >
                  <strong>回执已进入终态，系统不会再次自动重试</strong>
                  <p className="page-note">
                    该接入计划的回执已终止同步；请在官网 Store 核对回执状态，或联系管理员处理。
                  </p>
                </div>
              ) : null}

              <div className="access-plan-sync-bar" role="status" data-receipt-sync={receiptSyncState}>
                <div>
                  <strong>
                    {receiptSyncState === 'synced'
                      ? '已同步至 Store'
                      : receiptSyncTerminal
                        ? '回执同步已终止'
                        : '离线队列待重试'}
                  </strong>
                  <span className="page-note access-plan-num">
                    {`回执上报尝试 ${String(receiptSync?.attemptCount ?? 1)} 次`}
                  </span>
                </div>
                {receiptSyncState !== 'synced' && !receiptSyncTerminal ? (
                  <button
                    type="button"
                    className={flushBusy ? 'plugin-uninstall-locked' : 'primary-button'}
                    aria-label="立即重试回执同步"
                    disabled={flushBusy}
                    onClick={() => { void handleFlushReceipt() }}
                  >
                    {flushBusy ? '重试中' : '立即重试'}
                  </button>
                ) : null}
              </div>
            </section>

            <section aria-label="分项四态回执与 7 维门禁灯">
              <h2>分项四态回执与 7 维门禁结果</h2>
              {(() => {
                const totalItems = Math.max(1, mountResult.items.length)
                const okItems = mountResult.items.filter((i) => i.state === 'succeeded').length
                const reusedOk = mountResult.items.filter((i) => i.disposition === 'reused' && i.state === 'succeeded').length
                const addedOk = mountResult.items.filter((i) => i.disposition === 'added' && i.state === 'succeeded').length
                const pendingCount = mountResult.items.filter((i) => i.state !== 'succeeded').length
                const progressPct = Math.round((okItems / totalItems) * 100)
                const barTone = mountResult.overallState === 'succeeded' ? 'success' : mountResult.overallState === 'failed' ? 'danger' : 'warning'
                return (
                  <div className="access-plan-progress-block" aria-label="四态回执汇总">
                    <div
                      className="access-plan-progress-track"
                      role="progressbar"
                      aria-label="装配就绪进度"
                      aria-valuemin={0}
                      aria-valuemax={totalItems}
                      aria-valuenow={okItems}
                    >
                      <div className="access-plan-progress-fill" data-tone={barTone} style={{ width: `${String(progressPct)}%` }} />
                    </div>
                    <div className="access-plan-dot-table">
                      <div className="access-plan-dot-cell" data-item-state="succeeded">
                        <StatusDot tone="success" label={`复用已就绪 ${String(reusedOk)}`} />
                      </div>
                      <div className="access-plan-dot-cell" data-item-state="succeeded">
                        <StatusDot tone="success" label={`本次新增 ${String(addedOk)}`} />
                      </div>
                      <div className="access-plan-dot-cell" data-item-state="pending">
                        <StatusDot tone={pendingCount > 0 ? 'warning' : 'neutral'} label={`待补齐 ${String(pendingCount)}`} />
                      </div>
                      <div className="access-plan-dot-cell">
                        <StatusDot tone="neutral" label="已跳过 0" />
                      </div>
                    </div>
                  </div>
                )
              })()}
              <ul className="access-plan-list">
                {mountResult.items.map((item) => {
                  const passedCount = countPassedDimensions(item.sevenDim)
                  const view = resolveAccessPlanItemView(item, previewLookup)
                  const itemTone = item.state === 'succeeded' ? 'success' : item.state === 'failed' ? 'danger' : item.state === 'pending' ? 'warning' : 'neutral'
                  return (
                    <li
                      key={item.slug}
                      className="access-plan-receipt-card"
                      data-receipt-item={item.slug}
                      data-receipt-state={item.state}
                      data-reason={item.reasonCode}
                    >
                      <div className="access-plan-section-head">
                        <strong>{view.displayName}</strong>
                        <StatusDot tone={itemTone} label={ITEM_STATE_LABEL[item.state]} />
                      </div>
                      <div className="access-plan-meta-line">
                        <span className="page-note">
                          {`${item.bucketLabel} · ${item.disposition === 'reused' ? '复用既有' : '新增挂载'}${item.retainedSafe ? ' · 已安全保留' : ''}`}
                        </span>
                        <span className="access-plan-num page-note">{`门禁 ${String(passedCount)}/7`}</span>
                      </div>
                      <div className="access-plan-dot-table" aria-label={`${view.displayName} 7 维门禁状态`}>
                        {ACCESS_PLAN_SEVEN_DIMENSIONS.map((dimKey) => {
                          const ok = item.sevenDim[dimKey]
                          return (
                            <div
                              key={dimKey}
                              className="access-plan-dot-cell"
                              data-dim-key={dimKey}
                              data-dim-pass={ok ? 'true' : 'false'}
                            >
                              <StatusDot
                                tone={ok ? 'success' : 'danger'}
                                label={`${SEVEN_DIM_LABEL[dimKey]}${ok ? '✓' : '×'}`}
                              />
                            </div>
                          )
                        })}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>

            <footer className="plugin-drawer-foot">
              <button type="button" className="primary-button" onClick={onClose}>完成并关闭</button>
            </footer>
          </>
        ) : null}
      </section>
    </section>
    </>
  )
}
