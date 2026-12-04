import { useEffect, useState, type ReactNode } from 'react'

import { SAGE_DSH_PEER_VERSION } from '../../../../base/dsh-peer-version.js'
import {
  PLUGIN_MARKET_CATALOG_SOURCE,
  PLUGIN_MARKET_REGISTRY,
  type PluginMarketEntry,
  type PluginPeerStatus,
} from '../../../plugin-market-registry.generated.js'
import type { PluginCatalogItemView } from '../../../contracts.js'
import {
  readPluginCatalog,
  readPluginInstallStatus,
  requestPluginInstall,
  type ExtensionsRuntimeRead,
  type PluginCatalogReadResult,
  type PluginInstallStatusRead,
  type PluginInstallWriteResult,
} from './extensions-controller.js'
import { describeReasonFamily } from '../ui/reason-copy.js'

/** T16 (ADR-0477) + T17 (ADR-0486): the Sage plugin market board. Three layers —
 *  designated preinstalls, curated recommendations and the community catalog discovery
 *  feed — all driven by the generated registry projection; card content is never
 *  re-declared here. Preinstalled cards cite the host pluginManager `listPlugins` fold
 *  as mount evidence. The install button now rides the generational install route:
 *  POST /.sage/extensions/install stages the spec into the install ledger and runs a
 *  NEW-generation materialize — success means "将于重载后生效", never live in the
 *  current boot; failures surface the pipeline stage's own named code. */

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

export const PEER_STATUS_LABEL: Readonly<Record<PluginPeerStatus, string>> = {
  ok: `兼容 ${SAGE_DSH_PEER_VERSION}`,
  incompatible: `与 ${SAGE_DSH_PEER_VERSION} 不兼容`,
  unknown: '兼容性待验证',
}

function peerStatusTone(status: PluginPeerStatus): string {
  return status === 'ok' ? 'ok' : status === 'incompatible' ? 'bad' : 'unknown'
}

function registryEntryMatches(entry: PluginMarketEntry, query: string, category: string): boolean {
  if (category !== '全部' && category !== '精选' && entry.category !== category) return false
  if (category === '精选' && entry.tier !== 'recommended') return false
  if (query === '') return true
  const haystack = `${entry.name} ${entry.displayName} ${entry.summary} ${entry.ecomReason}`.toLowerCase()
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((term) => haystack.includes(term))
}

/** Match a registry entry to one live Loader row: `moduleName` is the exact specifier the
 *  Loader imported — accept the bare package name or a path tail carrying it. */
function runtimeEntryFor(entry: PluginMarketEntry, runtime: ExtensionsRuntimeRead | undefined) {
  if (runtime?.state !== 'read') return undefined
  return runtime.entries.find((row) => row.moduleName === entry.name || row.moduleName.endsWith(`/${entry.name}`))
}

function runtimeFactLine(entry: PluginMarketEntry, runtime: ExtensionsRuntimeRead | undefined): string {
  if (runtime === undefined) return '运行时未观测'
  if (runtime.state === 'unavailable') return '运行时目录暂时读不出来'
  const row = runtimeEntryFor(entry, runtime)
  if (row === undefined) return '运行时未装载'
  const phase = row.fiberPhase === null ? '' : `，${row.fiberPhase}`
  return row.enabled ? `运行时在位${phase}` : `在位但已停用${phase}`
}

/** The install state one card can be in, folded from the status read plus the live job.
 *  `installed`/`staged` come from the durable ledger, never from the runtime fold — a
 *  staged spec is intent, not presence. */
type CardInstallState =
  | { readonly kind: 'none' }
  | { readonly kind: 'running' }
  | { readonly kind: 'installed', readonly generation: string | null }
  | { readonly kind: 'staged' }
  | { readonly kind: 'failed', readonly code: string }

function cardInstallState(entry: PluginMarketEntry, install: PluginInstallStatusRead | undefined, pending: boolean): CardInstallState {
  if (pending) return { kind: 'running' }
  const job = install?.kind === 'read' ? install.job : null
  if (job !== null && job !== undefined && (job.mountId === entry.id || job.name === entry.name)) {
    if (job.phase === 'running') return { kind: 'running' }
    if (job.phase === 'installed') return { kind: 'installed', generation: job.generation }
    return { kind: 'failed', code: job.code ?? 'materialize-failed' }
  }
  const row = install?.kind === 'read'
    ? install.installs.find((item) => item.mountId === entry.id || item.name === entry.name)
    : undefined
  if (row === undefined) return { kind: 'none' }
  return row.state === 'installed' ? { kind: 'installed', generation: null } : { kind: 'staged' }
}

const INSTALL_STATE_LABEL: Readonly<Record<CardInstallState['kind'], string>> = {
  none: '',
  running: '物化中（新世代安装）',
  installed: '已安装 · 将于重载后生效',
  staged: '已登记 · 将于下次物化生效',
  failed: '安装失败',
}

function RegistryPluginCard({ entry, expanded, onToggle, pluginRuntime, installState, submitError, onInstall }: {
  readonly entry: PluginMarketEntry
  readonly expanded: boolean
  readonly onToggle: () => void
  readonly pluginRuntime?: ExtensionsRuntimeRead | undefined
  readonly installState: CardInstallState
  readonly submitError: string | null
  readonly onInstall: () => void
}): ReactNode {
  // A preinstalled plugin that the runtime fold reports as enabled is already live — the
  // install affordance is replaced by a disabled 已装载 state instead of offering a fake action.
  const mounted = runtimeEntryFor(entry, pluginRuntime)?.enabled === true
  const busy = installState.kind === 'running'
  const installed = installState.kind === 'installed' || installState.kind === 'staged'
  const failure = installState.kind === 'failed' ? installState.code : submitError
  const disabled = mounted || busy || installed
  const label = mounted ? '已装载'
    : busy ? '物化中'
    : installed ? '已安装'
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
    <span className="page-note">{entry.name}</span>
    <span className="page-note">{entry.summary}</span>
    <span className="page-note">{entry.ecomReason}</span>
    <dl className="market-card-facts">
      <div><dt>兼容性</dt><dd data-peer-status={peerStatusTone(entry.peerOk)}>{PEER_STATUS_LABEL[entry.peerOk]}{entry.peerRange !== null ? `（${entry.peerRange}）` : ''}</dd></div>
      {entry.peerNote !== null ? <div><dt>兼容说明</dt><dd>{entry.peerNote}</dd></div> : null}
      {entry.tier === 'preinstalled'
        ? <div><dt>运行时</dt><dd data-runtime-state={pluginRuntime?.state ?? 'unobserved'}
            {...(pluginRuntime?.state === 'unavailable' ? { 'data-reason': pluginRuntime.code } : {})}>{runtimeFactLine(entry, pluginRuntime)}</dd></div>
        : null}
      <div><dt>凭据</dt><dd>{entry.credentials.length === 0 ? '无' : entry.credentials.join('；')}</dd></div>
      <div><dt>权限</dt><dd>{entry.permissions}</dd></div>
    </dl>
    <div className="market-card-actions">
      <button type="button" className="text-button" aria-label={mounted ? `${entry.displayName} 已装载` : `安装 ${entry.displayName}`}
        onClick={onInstall} disabled={disabled} data-install-action={entry.name}>{label}</button>
      <button type="button" className="text-button" aria-label={`${entry.displayName} 安装说明`}
        aria-expanded={expanded} onClick={onToggle}>{expanded ? '收起说明' : '安装说明'}</button>
    </div>
    {installState.kind !== 'none'
      ? <p className="page-note" role="status" data-install-state-line={installState.kind}
          {...(failure === null ? {} : { 'data-reason': failure })}>
        {INSTALL_STATE_LABEL[installState.kind]}
        {installState.kind === 'installed' && installState.generation !== null ? `（世代 ${installState.generation.slice(0, 8)}）` : ''}
        {failure === null ? '' : `：${describeReasonFamily(failure)}`}
      </p>
      : null}
    {expanded
      ? <div className="market-card-install" role="note" aria-label={`${entry.displayName} 安装说明`}>
        <p className="page-note">安装规格：<code>{entry.installSpec}</code></p>
        <p className="page-note">权限说明：{entry.permissions}</p>
        <p className="page-note">安装即一次新世代物化：规格进入安装清单，经 attestation 后原子切换 active 世代——当前运行世代不变，插件将于重载后生效；物化失败会具名回滚。</p>
      </div>
      : null}
  </article>
}

function CatalogPluginCard({ item }: { readonly item: PluginCatalogItemView }): ReactNode {
  return <article className="market-snapshot-card" data-market-entry={item.name}
    data-tier="catalog" data-peer-status={item.peerStatus}>
    <header className="market-card-head">
      <strong>{item.title}</strong>
      <span className="market-badge" data-badge="tier">目录</span>
      <span className="market-badge" data-badge="trust">未验证</span>
    </header>
    <span className="page-note">{item.name}{item.version !== null ? ` · ${item.version}` : ''}</span>
    {item.description !== null ? <span className="page-note">{item.description}</span> : null}
    <dl className="market-card-facts">
      <div><dt>兼容性</dt><dd data-peer-status={peerStatusTone(item.peerStatus)}>{PEER_STATUS_LABEL[item.peerStatus]}{item.enginesDsh !== null ? `（${item.enginesDsh}）` : ''}</dd></div>
      <div><dt>权限</dt><dd>第三方包，安装时可能执行 install/build scripts；装前须由 pluginManager.inspect 校验</dd></div>
    </dl>
    {item.homepage !== null ? <span className="page-note">来源：{item.homepage}</span> : null}
  </article>
}

type CatalogState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'read', readonly capturedAt: string, readonly total: number, readonly items: readonly PluginCatalogItemView[] }
  | { readonly kind: 'unavailable', readonly code: string | null }

export function PluginMarketBoard({ query, category, catalogReader, pluginRuntime, installReader, installWriter }: {
  readonly query: string
  readonly category: string
  readonly catalogReader?: (request: { readonly query: string, readonly limit: number }) => Promise<PluginCatalogReadResult>
  readonly pluginRuntime?: ExtensionsRuntimeRead | undefined
  /** T17 (ADR-0486): injectable so specs never hit the wire; defaults ride the real route. */
  readonly installReader?: () => Promise<PluginInstallStatusRead>
  readonly installWriter?: (request: { readonly name: string, readonly spec: string, readonly mountId: string, readonly peerRange?: string | null }) => Promise<PluginInstallWriteResult>
}): ReactNode {
  const [catalog, setCatalog] = useState<CatalogState>({ kind: 'idle' })
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [install, setInstall] = useState<PluginInstallStatusRead | undefined>(undefined)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [submitErrors, setSubmitErrors] = useState<Readonly<Record<string, string>>>({})
  const reader = catalogReader ?? ((request) => readPluginCatalog(request))
  const readInstall = installReader ?? (() => readPluginInstallStatus())
  const writeInstall = installWriter ?? ((request) => requestPluginInstall(request))

  useEffect(() => {
    let cancelled = false
    const handle = setTimeout(() => {
      setCatalog({ kind: 'loading' })
      reader({ query, limit: 24 }).then((read) => {
        if (cancelled) return
        setCatalog(read.kind === 'read'
          ? { kind: 'read', capturedAt: read.capturedAt, total: read.total, items: read.items }
          : { kind: 'unavailable', code: read.code })
      })
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(handle)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reader identity is stable per render
  }, [query])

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

  const submitInstall = (entry: PluginMarketEntry): void => {
    if (pendingId !== null || jobRunning) return
    setPendingId(entry.id)
    void writeInstall({
      name: entry.name,
      spec: entry.installSpec,
      mountId: entry.id,
      peerRange: entry.peerRange,
    }).then((outcome) => {
      setPendingId(null)
      if (outcome.kind === 'accepted') {
        setSubmitErrors((current) => ({ ...current, [entry.id]: '' }))
        setInstall({ kind: 'read', job: outcome.job, installs: install?.kind === 'read' ? install.installs : [] })
        return
      }
      const code = outcome.kind === 'refused' ? outcome.code : (outcome.code ?? 'plugin-install-unavailable')
      setSubmitErrors((current) => ({ ...current, [entry.id]: code }))
    })
  }

  const curated = PLUGIN_MARKET_REGISTRY.filter((entry) => registryEntryMatches(entry, query, category))
  const preinstalled = curated.filter((entry) => entry.tier === 'preinstalled')
  const recommended = curated.filter((entry) => entry.tier === 'recommended')

  return <section aria-label="插件市场">
    <section aria-label="预装插件">
      <h2>预装 <span>{preinstalled.length}</span></h2>
      <p className="page-note">随 Sage 自带的预装插件；安装新插件后重启应用生效。</p>
      {preinstalled.length === 0
        ? <p className="page-note" role="status">没有匹配的预装插件</p>
        : <div className="market-snapshot-grid" role="region" aria-label="预装插件清单">
          {preinstalled.map((entry) => <RegistryPluginCard key={entry.id} entry={entry}
            expanded={expandedId === entry.id}
            pluginRuntime={pluginRuntime}
            installState={cardInstallState(entry, install, pendingId === entry.id)}
            submitError={submitErrors[entry.id] === '' ? null : (submitErrors[entry.id] ?? null)}
            onInstall={() => submitInstall(entry)}
            onToggle={() => setExpandedId((current) => (current === entry.id ? null : entry.id))} />)}
        </div>}
    </section>
    <section aria-label="推荐插件">
      <h2>推荐 <span>{recommended.length}</span></h2>
      <p className="page-note">精选推荐插件；安装第三方插件前请先查看所需权限和密钥说明。</p>
      {recommended.length === 0
        ? <p className="page-note" role="status">没有匹配的推荐插件</p>
        : <div className="market-snapshot-grid" role="region" aria-label="推荐插件清单">
          {recommended.map((entry) => <RegistryPluginCard key={entry.id} entry={entry}
            expanded={expandedId === entry.id}
            installState={cardInstallState(entry, install, pendingId === entry.id)}
            submitError={submitErrors[entry.id] === '' ? null : (submitErrors[entry.id] ?? null)}
            onInstall={() => submitInstall(entry)}
            onToggle={() => setExpandedId((current) => (current === entry.id ? null : entry.id))} />)}
        </div>}
    </section>
    <section aria-label="社区目录">
      <h2>目录发现</h2>
      <p className="page-note">来源 {PLUGIN_MARKET_CATALOG_SOURCE.id}（{PLUGIN_MARKET_CATALOG_SOURCE.license}），
        经本机代理读取 CDN 索引并按 {SAGE_DSH_PEER_VERSION} 预审兼容性；{PLUGIN_MARKET_CATALOG_SOURCE.note}。</p>
      {catalog.kind === 'loading'
        ? <div className="extensions-empty" role="status">正在读取社区目录…</div>
        : null}
      {catalog.kind === 'unavailable'
        ? <div className="extensions-empty" role="status" data-reason={catalog.code ?? 'plugin-catalog-unavailable'}>社区目录暂时读不出来，请稍后重试。</div>
        : null}
      {catalog.kind === 'read'
        ? (catalog.items.length === 0
          ? <div className="market-search-empty" role="region" aria-label="没有匹配的目录条目">
            <h2>没有匹配的目录条目</h2>
            <p className="page-note">换个关键词重试；目录条目只做发现与预审，不构成可信安装源。</p>
          </div>
          : <>
            <p className="page-note" role="status">匹配 {catalog.total} 条，显示前 {catalog.items.length} 条</p>
            <div className="market-snapshot-grid" role="region" aria-label="社区目录条目">
              {catalog.items.map((item) => <CatalogPluginCard key={item.name} item={item} />)}
            </div>
          </>)
        : null}
    </section>
  </section>
}
