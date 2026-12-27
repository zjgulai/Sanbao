import { useEffect, useState, type ReactNode } from 'react'

import {
  PLUGIN_MARKET_REGISTRY,
  type PluginMarketEntry,
} from '../../../plugin-market-registry.generated.js'
import {
  readPluginInstallStatus,
  requestPluginInstall,
  type ExtensionsRuntimeRead,
  type PluginInstallStatusRead,
  type PluginInstallWriteResult,
} from './extensions-controller.js'
import { InfoPopover } from '../ui/atelier-primitives.js'
import { FloatingToast } from '../ui/floating-toast.js'
import {
  describeMarketInstallFailure,
  isRetiredMarketPlugin,
  sanitizeCapabilityTerm,
  type MarketInstallErrorState,
} from './extensions-failure-surfaces.js'
import { MarketPluginDrawer } from './market-plugin-drawer.js'
import {
  cardInstallState,
  INSTALL_STATE_LABEL,
  PEER_STATUS_LABEL,
  peerStatusTone,
  runtimeEntryFor,
  runtimeFactLine,
  type CardInstallState,
} from './plugin-market-runtime.js'

/** T16 (ADR-0477) + T17 (ADR-0486) + ADR-0652 D2: the Sage plugin market board. Two layers —
 *  designated preinstalls and the first curated batch — all driven by the generated registry
 *  projection; card content is never re-declared here. The community catalog feed is retired:
 *  the market keeps only the Sage-official curated source. Preinstalled cards cite the host
 *  pluginManager `listPlugins` fold as mount evidence. The install button rides the generational
 *  install route: POST /.sage/extensions/install stages the spec into the install ledger and runs
 *  a NEW-generation materialize — success means "将于重载后生效", never live in the current boot;
 *  failures surface the pipeline stage's own named code. */

const TRUST_LABEL: Readonly<Record<PluginMarketEntry['trust'], string>> = {
  official: '官方',
  verified: '社区验证',
  unverified: '未验证',
}

const ORIGIN_LABEL: Readonly<Record<PluginMarketEntry['origin'], string>> = {
  official: '官方',
  community: '社区',
}

const TIER_LABEL: Readonly<Record<PluginMarketEntry['tier'], string>> = {
  preinstalled: '预装',
  recommended: '推荐',
}

const EXTENSION_POINT_CATEGORIES: Readonly<Record<string, readonly string[]>> = {
  可视化与画布: ['内容创作'],
  上下文管理: ['电商运营'],
  系统工具: ['自动化', '效率工具'],
}

function registryEntryMatches(entry: PluginMarketEntry, query: string, category: string): boolean {
  if (category !== '全部' && category !== '精选') {
    const mapped = EXTENSION_POINT_CATEGORIES[category]
    if (mapped !== undefined ? !mapped.includes(entry.category) : entry.category !== category) {
      return false
    }
  }
  if (category === '精选' && entry.tier !== 'recommended') return false
  if (query === '') return true
  const haystack = `${entry.name} ${entry.displayName} ${entry.summary} ${entry.ecomReason}`.toLowerCase()
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((term) => haystack.includes(term))
}

function RegistryPluginCard({ entry, expanded, onToggle, onInspect, pluginRuntime, installState, submitError, onInstall, offlineReadonly = false }: {
  readonly entry: PluginMarketEntry
  readonly expanded: boolean
  readonly onToggle: () => void
  readonly onInspect: () => void
  readonly pluginRuntime?: ExtensionsRuntimeRead | undefined
  readonly installState: CardInstallState
  readonly submitError: string | null
  readonly onInstall: () => void
  readonly offlineReadonly?: boolean
}): ReactNode {
  // A preinstalled plugin that the runtime fold reports as enabled is already live — the
  // install affordance is replaced by a disabled 已装载 state instead of offering a fake action.
  const mounted = runtimeEntryFor(entry, pluginRuntime)?.enabled === true
  const busy = installState.kind === 'running'
  const installed = installState.kind === 'installed' || installState.kind === 'staged'
  const failure = installState.kind === 'failed' ? installState.code : submitError
  const disabled = mounted || busy || installed || offlineReadonly
  const label = mounted ? '已装载'
    : busy ? '安装中'
    : installed ? '已安装'
    : offlineReadonly ? '离线只读'
    : '安装'
  return <article className="market-snapshot-card" data-market-entry={entry.name}
    data-tier={entry.tier} data-trust={entry.trust} data-peer-status={entry.peerOk}
    data-install-state={installState.kind}>
    <header className="market-card-head">
      <strong>{entry.displayName}</strong>
      <span className="market-badge" data-badge="tier">{TIER_LABEL[entry.tier]}</span>
      <span className="market-badge" data-badge="trust">{TRUST_LABEL[entry.trust]}</span>
      <span className="market-badge" data-badge="origin">{ORIGIN_LABEL[entry.origin]}</span>
    </header>
    <span className="page-note">{sanitizeCapabilityTerm(entry.summary)}</span>
    <span className="page-note">{sanitizeCapabilityTerm(entry.ecomReason)}</span>
    <dl className="market-card-facts">
      <div><dt>兼容性</dt><dd data-peer-status={peerStatusTone(entry.peerOk)}>{PEER_STATUS_LABEL[entry.peerOk]}{entry.peerRange !== null ? `（${entry.peerRange}）` : ''}</dd></div>
      {entry.tier === 'preinstalled'
        ? <div><dt>运行时</dt><dd data-runtime-state={pluginRuntime?.state ?? 'unobserved'}
            {...(pluginRuntime?.state === 'unavailable' ? { 'data-reason': pluginRuntime.code } : {})}>{runtimeFactLine(entry, pluginRuntime)}</dd></div>
        : null}
      <div><dt>凭据</dt><dd>{entry.credentials.length === 0 ? '无' : entry.credentials.join('；')}</dd></div>
      {entry.ownerExpert !== undefined && entry.ownerExpert !== null
        ? <div><dt>归属</dt><dd data-owner-expert={entry.ownerExpert.expertId}>属于专家 {entry.ownerExpert.expertAlias}（{entry.ownerExpert.expertTitle}）</dd></div>
        : null}
      <div><dt>权限</dt><dd>{sanitizeCapabilityTerm(entry.permissions)}</dd></div>
    </dl>
    <details className="sage-tech-detail-flat" data-tech-detail="true">
      <summary>兼容性验证详情</summary>
      <p className="page-note">{entry.name}</p>
      {entry.peerNote !== null ? <p className="page-note">{sanitizeCapabilityTerm(entry.peerNote)}</p> : null}
    </details>
    <div className="market-card-actions">
      <button type="button" className={offlineReadonly ? 'text-button ds1-solid-disabled' : 'text-button'}
        aria-label={mounted ? `${entry.displayName} 已装载` : `安装 ${entry.displayName}`}
        title={offlineReadonly ? '网络连接暂时中断，恢复后可在线安装' : undefined}
        onClick={onInstall} disabled={disabled} data-install-action={entry.name}>{label}</button>
      <button type="button" className="text-button" aria-label={`查看 ${entry.displayName} 详情`}
        onClick={onInspect}>查看详情</button>
      <button type="button" className="text-button" aria-label={`${entry.displayName} 安装说明`}
        aria-expanded={expanded} onClick={onToggle}>{expanded ? '收起说明' : '安装说明'}</button>
    </div>
    {installState.kind !== 'none'
      ? <p className="page-note" role="status" data-install-state-line={installState.kind}
          {...(failure === null ? {} : { 'data-reason': failure })}>
        {INSTALL_STATE_LABEL[installState.kind]}
        {installState.kind === 'installed' && installState.generation !== null ? `（版本记录 #${installState.generation.slice(0, 8)}）` : ''}
        {failure === null ? '' : `：${describeMarketInstallFailure(failure)}`}
      </p>
      : null}
    {expanded
      ? <div className="market-card-install" role="note" aria-label={`${entry.displayName} 安装说明`}>
        <p className="page-note">安装规格：<code>{entry.installSpec}</code></p>
        <p className="page-note">权限说明：{entry.permissions}</p>
        <p className="page-note">安装会写入本地扩展清单并通过完整性校验，当前运行环境不受影响；如安装未完成可在下方查看失败记录并清理。</p>
      </div>
      : null}
  </article>
}

export function PluginMarketBoard({ query, category, pluginRuntime, installReader, installWriter, offlineReadonly = false, initialSelectedEntryId = null, initialInstallError = null }: {
  readonly query: string
  readonly category: string
  readonly pluginRuntime?: ExtensionsRuntimeRead | undefined
  /** T17 (ADR-0486): injectable so specs never hit the wire; defaults ride the real route. */
  readonly installReader?: () => Promise<PluginInstallStatusRead>
  readonly installWriter?: (request: { readonly name: string, readonly spec: string, readonly mountId: string, readonly peerRange?: string | null }) => Promise<PluginInstallWriteResult>
  readonly offlineReadonly?: boolean
  readonly initialSelectedEntryId?: string | null
  readonly initialInstallError?: MarketInstallErrorState | null
}): ReactNode {
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(initialSelectedEntryId)
  const [install, setInstall] = useState<PluginInstallStatusRead | undefined>(undefined)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [submitErrors, setSubmitErrors] = useState<Readonly<Record<string, string>>>(() => (
    initialInstallError === null ? {} : { [initialInstallError.entryId]: initialInstallError.code }
  ))
  const [submitErrorDetails, setSubmitErrorDetails] = useState<Readonly<Record<string, string | null>>>(() => (
    initialInstallError === null ? {} : { [initialInstallError.entryId]: initialInstallError.detail ?? null }
  ))
  const [toastFailure, setToastFailure] = useState<{ readonly entryId: string; readonly code: string; readonly detail: string | null } | null>(() => (
    initialInstallError !== null && initialInstallError.surface === 'list'
      ? { entryId: initialInstallError.entryId, code: initialInstallError.code, detail: initialInstallError.detail ?? null }
      : null
  ))
  const [lastFailureSource, setLastFailureSource] = useState<'list' | 'drawer' | null>(initialInstallError?.surface ?? null)
  const [dismissedJobId, setDismissedJobId] = useState<string | null>(null)
  const readInstall = installReader ?? (() => readPluginInstallStatus())
  const writeInstall = installWriter ?? ((request) => requestPluginInstall(request))

  // T17: one install status read on mount, then a 2 s poll ONLY while a job reports
  // 'running' — the materialize transaction takes minutes and the card must show the
  // honest phase instead of a spinner with no owner.
  const jobRunning = install?.kind === 'read' && install.job?.phase === 'running'
  useEffect(() => {
    let cancelled = false
    void readInstall().then((read) => { if (!cancelled) setInstall(read) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- readInstall identity is stable per render
  }, [])
  useEffect(() => {
    if (!jobRunning) return
    let cancelled = false
    const timer = setInterval(() => {
      void readInstall().then((read) => { if (!cancelled) setInstall(read) })
    }, 2000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- readInstall identity is stable per render
  }, [jobRunning])

  const submitInstall = (entry: PluginMarketEntry, source: 'list' | 'drawer'): void => {
    if (pendingId !== null || jobRunning) return
    setPendingId(entry.id)
    if (source === 'list') setToastFailure(null)
    void writeInstall({
      name: entry.name,
      spec: entry.installSpec,
      mountId: entry.id,
      peerRange: entry.peerRange,
    }).then((outcome) => {
      setPendingId(null)
      if (outcome.kind === 'accepted') {
        setSubmitErrors((current) => ({ ...current, [entry.id]: '' }))
        setSubmitErrorDetails((current) => ({ ...current, [entry.id]: null }))
        setToastFailure((current) => (current?.entryId === entry.id ? null : current))
        setLastFailureSource(null)
        setInstall({ kind: 'read', job: outcome.job, installs: install?.kind === 'read' ? install.installs : [] })
        return
      }
      const code = outcome.kind === 'refused' ? outcome.code : (outcome.code ?? 'plugin-install-unavailable')
      setSubmitErrors((current) => ({ ...current, [entry.id]: code }))
      setSubmitErrorDetails((current) => ({ ...current, [entry.id]: null }))
      setLastFailureSource(source)
      if (source === 'list') setToastFailure({ entryId: entry.id, code, detail: null })
    })
  }

  const eligibleEntries = PLUGIN_MARKET_REGISTRY.filter((entry) => !isRetiredMarketPlugin(entry.id) && !isRetiredMarketPlugin(entry.name))
  const curated = eligibleEntries.filter((entry) => registryEntryMatches(entry, query, category))
  const preinstalled = curated.filter((entry) => entry.tier === 'preinstalled')
  const recommended = curated.filter((entry) => entry.tier === 'recommended')
  const selectedEntry = selectedEntryId === null
    ? null
    : eligibleEntries.find((entry) => entry.id === selectedEntryId) ?? null
  const jobFailure = install?.kind === 'read' && install.job?.phase === 'failed' && dismissedJobId !== install.job.id
    ? install.job
    : null
  const activeToast = selectedEntry !== null
    ? null
    : toastFailure !== null
      ? (() => {
          const entry = eligibleEntries.find((item) => item.id === toastFailure.entryId)
          return entry === undefined ? null : { entry, code: toastFailure.code, detail: toastFailure.detail, jobId: null as string | null }
        })()
      : jobFailure !== null && lastFailureSource !== 'drawer'
        ? (() => {
            const entry = eligibleEntries.find((item) => item.id === jobFailure.mountId || item.name === jobFailure.name)
            return entry === undefined ? null : { entry, code: jobFailure.code ?? 'plugin-install-unavailable', detail: jobFailure.detail, jobId: jobFailure.id }
          })()
        : null

  return <section aria-label="插件市场">
    <section aria-label="预装插件">
      <div className="market-section-head">
        <h2>预装 <span>{preinstalled.length}</span></h2>
        <InfoPopover
          label="查看官方源与生效说明"
          content="仅展示 Sage 官方源 · 配置修改需重启生效；安装无需二次确认。"
        />
      </div>
      <p className="page-note">随 Sage 自带的预装插件。</p>
      {preinstalled.length === 0
        ? <p className="page-note" role="status">没有匹配的预装插件</p>
        : <div className="market-snapshot-grid" role="region" aria-label="预装插件清单">
          {preinstalled.map((entry) => <RegistryPluginCard key={entry.id} entry={entry}
            expanded={expandedId === entry.id}
            pluginRuntime={pluginRuntime}
            installState={cardInstallState(entry, install, pendingId === entry.id)}
            submitError={submitErrors[entry.id] === '' ? null : (submitErrors[entry.id] ?? null)}
            offlineReadonly={offlineReadonly}
            onInstall={() => submitInstall(entry, 'list')}
            onInspect={() => setSelectedEntryId(entry.id)}
            onToggle={() => setExpandedId((current) => (current === entry.id ? null : entry.id))} />)}
        </div>}
    </section>
    <section aria-label="推荐插件">
      <h2>推荐 <span>{recommended.length}</span></h2>
      <p className="page-note">精选推荐扩展包；首批仅上架 BrowserSkill 与 ModLens，安装前请先查看所需权限和密钥说明。</p>
      {recommended.length === 0
        ? <p className="page-note" role="status">没有匹配的推荐插件</p>
        : <div className="market-snapshot-grid" role="region" aria-label="推荐插件清单">
          {recommended.map((entry) => <RegistryPluginCard key={entry.id} entry={entry}
            expanded={expandedId === entry.id}
            installState={cardInstallState(entry, install, pendingId === entry.id)}
            submitError={submitErrors[entry.id] === '' ? null : (submitErrors[entry.id] ?? null)}
            offlineReadonly={offlineReadonly}
            onInstall={() => submitInstall(entry, 'list')}
            onInspect={() => setSelectedEntryId(entry.id)}
            onToggle={() => setExpandedId((current) => (current === entry.id ? null : entry.id))} />)}
        </div>}
    </section>
    {selectedEntry !== null
      ? <MarketPluginDrawer
          entry={selectedEntry}
          pluginRuntime={pluginRuntime}
          installState={cardInstallState(selectedEntry, install, pendingId === selectedEntry.id)}
          submitError={submitErrors[selectedEntry.id] === '' ? null : (submitErrors[selectedEntry.id] ?? null)}
          errorDetail={submitErrorDetails[selectedEntry.id] ?? (jobFailure && (jobFailure.mountId === selectedEntry.id || jobFailure.name === selectedEntry.name) ? jobFailure.detail : null)}
          onInstall={() => submitInstall(selectedEntry, 'drawer')}
          onClose={() => setSelectedEntryId(null)} />
      : null}
    {activeToast !== null ? (
      <FloatingToast
        tone="danger"
        message={`「${activeToast.entry.displayName}」安装失败：${describeMarketInstallFailure(activeToast.code, activeToast.detail)}`}
        actionLabel="重试"
        actionBusy={pendingId !== null || jobRunning}
        onAction={() => submitInstall(activeToast.entry, 'list')}
        onDismiss={() => {
          setToastFailure(null)
          if (activeToast.jobId !== null) setDismissedJobId(activeToast.jobId)
        }}
      />
    ) : null}
  </section>
}
