import { useEffect, useState, type ReactNode } from 'react'

import { BUSINESS_SCENARIO_CATEGORIES } from '../../../../domain/business-scenarios-catalog.js'
import { AccessPlanPairingDrawer } from './access-plan-pairing-drawer.js'
import type { AccessPlanDeepLinkTrigger } from './use-access-plan-deeplink.js'
import { PluginMarketBoard } from './plugin-market.js'
import { UnifiedMarketBoard } from './unified-market-board.js'
import { MarketPrelaunchBlank, type MarketInstallErrorState } from './extensions-failure-surfaces.js'
import type { StoreResilienceState } from '../../../../domain/billing-account-state.js'
import { StoreMarketOfflineBanner, StoreMarketUnreachablePanel } from './store-resilience-views.js'
import { fetchMarketV2Sources } from '../market/market-v2-client.js'
import type { PluginInventoryProjection } from '../../../plugin-inventory-projection.js'
import type { ExtensionEntryView, ExtensionsRuntimeRead } from './extensions-controller.js'
import type { DesktopReadoutKnowledge } from '../client/client.js'
import { writeDesktopMcp } from '../lifecycle-actions.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { handleTablistKeyDown } from '../ui/tablist.js'
import { TabPanel } from '../ui/tab-panel.js'
import {
  CONNECTOR_ENTRIES,
  SKILLS_DEFAULT,
  SKILLS_FEATURED,
  SKILLS_LATEST,
  type MarketEntry,
  type MarketInstallPayload,
} from '../market/market-catalog.js'

export type { MarketDetailId } from '../market/market-catalog.js'

/** Loop-Q R11 line A + MECE P3 + P04 market details wave + T16 (ADR-0477) + ADR-0652 D2: the
 *  extension market shell. The 插件 tab is the real Sage plugin market — curated cards projected
 *  from the Sage-official plugin-market-registry, first batch BrowserSkill + ModLens. The
 *  observed PPT/Superpowers/Context7 snapshot was retired because it was never verified market
 *  data. 技能/连接器 keep their observed snapshots and the named provider status.
 *  W9-B-3 (ADR-0517 D5): entries carry typed install payloads in market-catalog.ts —
 *  a payload maps onto its governed write port, and entries without one stay
 *  visibly unconnected. */
export const MARKET_KINDS = ['扩展包', '连接器', '技能'] as const
export type MarketKind = (typeof MARKET_KINDS)[number]

const MARKET_HEADINGS: Record<MarketKind, readonly [string, string]> = {
  扩展包: ['扩展包', '预装与 Sage 官方策展扩展包；首批仅上架 BrowserSkill 与 ModLens。'],
  技能: ['技能', '聚焦 10 类经营场景与官方精选技能。'],
  连接器: ['连接器', '聚焦 6 类标准系统连接器，按需接入授权能力。'],
}

const MARKET_CATEGORIES: Record<MarketKind, readonly string[]> = {
  扩展包: ['全部', '精选', '可视化与画布', '上下文管理', '系统工具'],
  技能: ['全部', '精选', ...BUSINESS_SCENARIO_CATEGORIES.map((category) => category.nameZh)],
  连接器: ['全部', '精选', '电商平台', '广告与营销', '数据与搜索', '社媒与即时通讯', '文档与协同', 'ERP 与物流'],
}

const SKILL_SCENARIO_ZH: Readonly<Record<string, string>> = {
  'deep-research': '新品机会与老品改良',
  'tech-diagram': '品牌建设',
  'data-analyst-q': '经营复盘与财务',
  'frontend-design': '新市场进入与上架',
  'create-plan': '出海准备与政策',
  'code-analysis': '经营复盘与财务',
  'frontend-expert': '新市场进入与上架',
  'debug-helper': '客服、售后与质量事件',
  'image-to-excel': '补货、采购与履约',
  'doc-ocr-parse': '出海准备与政策',
  'db-operations': '经营复盘与财务',
  'skill-audit': '客服、售后与质量事件',
}

type InstallExtensionEntry = {
  readonly id: string
  readonly displayName: string
  readonly version: string
  readonly origin: 'user'
  readonly files?: readonly { readonly path: string, readonly content: string }[]
  readonly sourceToken?: string
  readonly catalogRef?: string
}

type OnInstallExtension = (kind: MarketKind, entry: InstallExtensionEntry, onRecorded?: (ok: boolean, code: string | null) => void) => void

function MarketDetailView({ entry, onBackToMarket, onInstallExtension }: {
  readonly entry: MarketEntry
  readonly onBackToMarket: () => void
  readonly onInstallExtension?: OnInstallExtension
}): ReactNode {
  const [detailNote, setDetailNote] = useState('')
  const [bearerToken, setBearerToken] = useState('')

  const runMarketInstall = (payload: MarketInstallPayload | undefined) => {
    if (payload === undefined) {
      setDetailNote('该扩展暂不支持在线下载，请先查看说明。')
      return
    }
    if (payload.kind === 'skill-files') {
      if (onInstallExtension === undefined) {
        setDetailNote('暂不支持在线安装，请从本地导入技能文件夹。')
        return
      }
      setDetailNote('正在安装技能…')
      onInstallExtension('技能', {
        id: payload.id,
        displayName: payload.displayName,
        version: payload.version,
        origin: 'user',
        catalogRef: payload.id,
      }, (ok, code) => {
        setDetailNote(ok
          ? `已安装「${payload.displayName}」，刷新后可在输入框选择使用。`
          : `安装没成功：${explainRefusal('保存技能文件失败', code)}`)
      })
      return
    }
    const cleanToken = bearerToken.trim()
    const saveRequest = cleanToken === ''
      ? payload.save
      : { ...payload.save, headers: { ...(payload.save.headers ?? {}), Authorization: `Bearer ${cleanToken}` } }
    setBearerToken('')
    setDetailNote('正在保存连接器…')
    void writeDesktopMcp(saveRequest).then((outcome) => {
      if (outcome.kind === 'saved') {
        setDetailNote(cleanToken !== ''
          ? `已保存并绑定密钥（${outcome.server.serverName}），重启应用后生效。`
          : `已保存 ${outcome.server.serverName}，重启应用后生效。如需认证，可在上方填入访问密钥后重新保存。`)
        return
      }
      if (outcome.kind === 'refused') {
        setDetailNote(explainRefusal('保存没成功', outcome.code))
        return
      }
      if (outcome.kind === 'unavailable') {
        setDetailNote(explainRefusal('工具连接服务暂时连不上', outcome.code, '本次没有保存。'))
        return
      }
      setDetailNote('保存结果异常，请在「自定义工具连接」里核对后再试。')
    })
  }

  if (entry.detail === 'deep-research') {
    return <section className="extension-detail" aria-label="深入研究技能详情">
      <nav className="extension-detail-breadcrumb" aria-label="市场详情导航">
        <button type="button" className="text-button" aria-label="返回技能市场" onClick={onBackToMarket}>技能</button>
        <span> / </span><span aria-current="page">深入研究</span>
      </nav>
      <header className="extension-detail-header">
        <div>
          <h1>深入研究</h1>
          <p className="page-note">v1.0.0 · @Jose-Luis-Nunez · Knowledge</p>
        </div>
        <button type="button" className="text-button" aria-label="获取 深入研究"
          onClick={() => runMarketInstall(entry.install)}>获取</button>
      </header>
      <p className="page-note">围绕技术主题收集资料，验证来源并进行交叉比对，整理为有引用支持的研究报告。</p>
      <section className="extension-detail-section" aria-label="Skill 说明">
        <h2>Skill 说明</h2>
        <h3>Deep Research</h3>
        <h4>Decision Tree</h4>
        <pre aria-label="Decision Tree代码内容"><code>{'Research question\n├─ Define scope and evidence needs\n├─ Gather and cross-check sources\n└─ Synthesize findings with citations'}</code></pre>
        <h4>Report Template</h4>
        <pre aria-label="Report Template代码内容"><code>{'# Research report\n\n## Question and scope\n## Findings and supporting evidence'}</code></pre>
      </section>
      {detailNote !== '' ? <p className="page-note" role="status">{detailNote}</p> : null}
    </section>
  }

  if (entry.detail === 'github') {
    return <section className="extension-detail" aria-label="GitHub连接器详情">
      <nav className="extension-detail-breadcrumb" aria-label="市场详情导航">
        <button type="button" className="text-button" aria-label="返回连接器市场" onClick={onBackToMarket}>连接器</button>
        <span> / </span><span aria-current="page">GitHub</span>
      </nav>
      <header className="extension-detail-header">
        <div>
          <h1>GitHub</h1>
          <p className="page-note">v1.0.1 · @GitHub · Coding</p>
        </div>
        <button type="button" className="text-button" aria-label="获取 GitHub"
          onClick={() => runMarketInstall(entry.install)}>获取</button>
      </header>
      <p className="page-note">通过标准工具连接汇集 GitHub 仓库、议题、Pull Request 与评论等研发上下文。</p>
      <section className="extension-detail-section" aria-label="连接服务">
        <h2>连接服务 <span>1</span></h2>
        <p>传输协议：Streamable HTTP · 认证方式：Authorization 请求头（Bearer token）· 服务地址：https://api.githubcopilot.com/mcp/</p>
      </section>
      <section className="extension-detail-section" aria-label="一站式凭据绑定">
        <h2>访问凭据（可选一站式填入）</h2>
        <p className="page-note">{entry.install?.kind === 'mcp-save' ? entry.install.authHint : ''}</p>
        <label className="mcp-field">访问密钥（Bearer）
          <input type="password" aria-label="连接器访问凭据" placeholder="粘贴访问密钥（留空则仅保存连接地址）"
            value={bearerToken} onChange={(e) => setBearerToken(e.currentTarget.value)} />
        </label>
      </section>
      <section className="extension-detail-section" aria-label="Connector 说明">
        <h2>Connector 说明</h2>
        <p>连接后可在会话中按需检索仓库文件、议题与变更记录；写操作默认触发运行前授权确认。</p>
      </section>
      {detailNote !== '' ? <p className="page-note" role="status">{detailNote}</p> : null}
    </section>
  }

  return <section className="extension-detail" aria-label={`${entry.name}详情`}>
    <nav className="extension-detail-breadcrumb" aria-label="市场详情导航">
      <button type="button" className="text-button" aria-label={entry.install?.kind === 'mcp-save' ? '返回连接器市场' : '返回技能市场'} onClick={onBackToMarket}>
        {entry.install?.kind === 'mcp-save' ? '连接器' : '技能'}
      </button>
      <span> / </span><span aria-current="page">{entry.name}</span>
    </nav>
    <header className="extension-detail-header">
      <div>
        <h1>{entry.name}</h1>
        <p className="page-note">{entry.summary}</p>
      </div>
      <button type="button" className="text-button" aria-label={`获取 ${entry.name}`}
        onClick={() => runMarketInstall(entry.install)}>获取</button>
    </header>
    {entry.install?.kind === 'mcp-save'
      ? <section className="extension-detail-section" aria-label="访问密钥绑定">
          <h2>访问密钥（可选，可直接填入）</h2>
          <p className="page-note">{entry.install.authHint ?? `服务地址：${entry.install.save.url ?? ''}`}</p>
          <label className="mcp-field">访问密钥
            <input type="password" aria-label="连接器访问凭据" placeholder="如有访问密钥可在此直接填入（留空即可连接公开服务）"
              value={bearerToken} onChange={(e) => setBearerToken(e.currentTarget.value)} />
          </label>
        </section>
      : entry.install?.kind === 'skill-files'
        ? <section className="extension-detail-section" aria-label="Skill 说明">
            <h2>Skill 说明</h2>
            <pre aria-label="Skill 模板内容"><code>{entry.install.files[0]?.content ?? ''}</code></pre>
          </section>
        : null}
    {detailNote !== '' ? <p className="page-note" role="status">{detailNote}</p> : null}
  </section>
}

export function ExtensionsMarketView({ kind, onKind, onBack, onAddConnector, installedPluginsCount, installedConnectorsCount, onInstallExtension, pluginRuntime, pluginProjection, installedSkills, readoutKnowledge, onMarketInstalled, accessPlanTrigger, onRequestDesktopLogin, storeResilience, onRetryStore, marketPrelaunch = false, initialMarketEntryId = null, initialMarketInstallError = null }: {
  readonly kind: MarketKind
  readonly onKind: (next: MarketKind) => void
  readonly onBack: () => void
  readonly onAddConnector?: () => void
  readonly installedPluginsCount?: number | null
  /** T-W2-02: existing connector instances; null means the read has not answered yet. */
  readonly installedConnectorsCount?: number | null
  readonly onInstallExtension?: OnInstallExtension
  /** T16 (ADR-0477): the host pluginManager inventory fold — preinstalled cards cite it as
   *  mount evidence; absent/unavailable keeps the honest "运行时未观测" line. */
  readonly pluginRuntime?: ExtensionsRuntimeRead | undefined
  /** Wave M3 (ADR-0533): unified 4-view market projection shared with 扩展 › 插件. */
  readonly pluginProjection?: PluginInventoryProjection | null | undefined
  readonly installedSkills?: readonly ExtensionEntryView[] | undefined
  readonly readoutKnowledge?: DesktopReadoutKnowledge | undefined
  readonly onMarketInstalled?: (() => void) | undefined
  readonly accessPlanTrigger?: AccessPlanDeepLinkTrigger | null | undefined
  readonly onRequestDesktopLogin?: (() => void) | undefined
  readonly storeResilience?: StoreResilienceState | null | undefined
  readonly onRetryStore?: (() => void) | undefined
  readonly marketPrelaunch?: boolean
  readonly initialMarketEntryId?: string | null
  readonly initialMarketInstallError?: MarketInstallErrorState | null
}): ReactNode {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<'热门' | '最新'>('热门')
  const [category, setCategory] = useState<string>('全部')
  const [detailEntry, setDetailEntry] = useState<MarketEntry | null>(null)
  const [marketV2Ready, setMarketV2Ready] = useState(false)
  const [accessPlanDrawerOpen, setAccessPlanDrawerOpen] = useState<boolean>(() => accessPlanTrigger != null)
  const [activeAccessPlanCode, setActiveAccessPlanCode] = useState<string | null>(() => accessPlanTrigger?.planCode ?? null)
  const [activeAccessPlanSeq, setActiveAccessPlanSeq] = useState<number>(() => accessPlanTrigger?.seq ?? 0)
  const storeVerified = installedPluginsCount !== null && installedPluginsCount !== undefined
  useEffect(() => {
    setCategory('全部')
    setSort('热门')
    setQuery('')
    setDetailEntry(null)
  }, [kind])
  useEffect(() => {
    if (accessPlanTrigger === undefined || accessPlanTrigger === null) return
    setDetailEntry(null)
    setActiveAccessPlanCode(accessPlanTrigger.planCode)
    setActiveAccessPlanSeq(accessPlanTrigger.seq)
    setAccessPlanDrawerOpen(true)
  }, [accessPlanTrigger])
  useEffect(() => {
    if (!storeVerified || pluginProjection === undefined || pluginProjection === null) return
    let cancelled = false
    void fetchMarketV2Sources().then((res) => {
      if (!cancelled && res.state === 'read') setMarketV2Ready(true)
    })
    return () => { cancelled = true }
  }, [storeVerified, pluginProjection])

  if (detailEntry !== null) {
    return <MarketDetailView
      entry={detailEntry}
      onBackToMarket={() => setDetailEntry(null)}
      {...(onInstallExtension === undefined ? {} : { onInstallExtension })}
    />
  }

  const [enKind, subtitle] = MARKET_HEADINGS[kind]
  const categories = MARKET_CATEGORIES[kind]
  const CONNECTOR_CATEGORY_MAP: Readonly<Record<string, readonly string[]>> = {
    电商平台: [],
    广告与营销: [],
    数据与搜索: ['Context7'],
    社媒与即时通讯: [],
    文档与协同: ['GitHub', 'Context7'],
    'ERP 与物流': [],
  }
  const skillPool = category === '精选'
    ? SKILLS_FEATURED
    : sort === '最新'
      ? SKILLS_LATEST
      : SKILLS_DEFAULT
  const baseCatalog = kind === '连接器'
    ? (category === '全部' || category === '精选'
      ? (sort === '最新' ? [...CONNECTOR_ENTRIES].reverse() : CONNECTOR_ENTRIES)
      : CONNECTOR_ENTRIES.filter((entry) => (CONNECTOR_CATEGORY_MAP[category] ?? []).includes(entry.name)))
    : category === '全部' || category === '精选'
      ? skillPool
      : [...SKILLS_DEFAULT, ...SKILLS_FEATURED, ...SKILLS_LATEST].filter((entry) =>
        entry.detail !== undefined && SKILL_SCENARIO_ZH[entry.detail] === category)
  const q = query.trim().toLowerCase()
  const filteredCatalog = q === ''
    ? baseCatalog
    : baseCatalog.filter((entry) => entry.name.toLowerCase().includes(q) || entry.summary.toLowerCase().includes(q))

  const storeOffline = storeResilience?.mode === 'market_offline_readonly'
  return <>
    <div className="page-tools market-topbar" aria-label="市场工具"
      data-installed-plugins-count={!storeVerified ? 'unverified' : String(installedPluginsCount)}>
      <div className="page-tabs market-tabs" role="tablist" aria-label="市场分类" onKeyDown={handleTablistKeyDown}>
        {MARKET_KINDS.map((label) => <button key={label} type="button" role="tab" aria-label={label}
          id={`extensions-kind-tab-${label}`}
          aria-controls="extensions-kind-panel"
          aria-selected={kind === label} tabIndex={kind === label ? 0 : -1} className={kind === label ? 'active' : ''}
          onClick={() => onKind(label)}>{label}</button>)}
      </div>
      <div className="market-topbar-actions">
        <input aria-label="搜索市场" placeholder="搜索名称/说明/标签" value={query}
          onChange={(event) => setQuery(event.target.value)} />
        {/* ADR-0437 D7: the clear control keeps its slot so the toolbar height never changes on
            the first keystroke; a hidden button is not tabbable, so this adds no dead stop. */}
        <span className="market-search-slot">
          <button type="button" className="text-button" aria-label="清空市场搜索"
            data-hidden={q === '' ? 'true' : 'false'}
            tabIndex={q === '' ? -1 : 0}
            aria-hidden={q === '' ? true : undefined}
            onClick={() => setQuery('')}>清空搜索</button>
        </span>
        <button
          type="button"
          className="market-back"
          aria-label="导入 Store 接入计划"
          onClick={() => {
            setActiveAccessPlanCode(null)
            setAccessPlanDrawerOpen(true)
          }}
        >导入 Store 接入计划</button>
        <button type="button" className="market-back" aria-label="已安装" onClick={onBack}>已安装</button>
        {kind === '连接器' && onAddConnector !== undefined
          ? <button type="button" className="market-add" aria-label="添加连接器"
            onClick={onAddConnector}>添加连接器</button>
          : null}
      </div>
    </div>
    <TabPanel id="extensions-kind-panel" labelledBy={`extensions-kind-tab-${kind}`}>
    {storeResilience?.mode === 'market_unreachable'
      ? <StoreMarketUnreachablePanel onRetry={() => onRetryStore?.()} onViewInstalled={onBack} />
      : marketPrelaunch
        ? <MarketPrelaunchBlank headingLabel={`市场 · ${enKind}`} />
        : <>
    {storeOffline ? <StoreMarketOfflineBanner onRetry={() => onRetryStore?.()} /> : null}
    <div className="market-heading-row">
      <h1>发现 <span className="market-kind">{enKind}</span></h1>
      <p className="page-note market-inline-subtitle">{subtitle}</p>
    </div>
    <div className="market-filter-row">
      <div className="page-tools" aria-label="市场类别">
        {categories.map((label) => <button key={label} type="button"
          aria-pressed={category === label} className={category === label ? 'active' : ''}
          onClick={() => setCategory(label)}>{label}</button>)}
      </div>
      {kind !== '扩展包'
        ? <div className="page-tools market-sort" aria-label="市场排序">
          {(['热门', '最新'] as const).map((label) => <button key={label} type="button"
            aria-pressed={sort === label} className={sort === label ? 'active' : ''}
            onClick={() => setSort(label)}>{label}</button>)}
        </div>
        : null}
    </div>
    {marketV2Ready && storeVerified && pluginProjection !== undefined && pluginProjection !== null && (kind === '扩展包' || kind === '技能')
      ? <UnifiedMarketBoard
          assetKind={kind === '扩展包' ? 'plugin' : 'skill'}
          query={q}
          pluginProjection={pluginProjection}
          installedSkills={installedSkills}
          {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })}
          onInstalled={onMarketInstalled} />
      : kind === '扩展包'
      ? <PluginMarketBoard
          query={q}
          category={category}
          pluginRuntime={pluginRuntime}
          offlineReadonly={storeOffline}
          initialSelectedEntryId={initialMarketEntryId}
          initialInstallError={initialMarketInstallError}
        />
      : kind === '连接器'
      ? <>
        <section className="usage-card" aria-label="我的连接">
          <p className="page-note">我的连接 · 已连 {installedConnectorsCount === null || installedConnectorsCount === undefined ? '—' : String(installedConnectorsCount)} 个</p>
          <button type="button" className="text-button" aria-label="去扩展管理" onClick={onBack}>去扩展管理</button>
        </section>
        <p className="page-note" role="status">已接入标准连接目录，查看详情后可直接写入本机连接配置。</p>
        <p className="page-note">可添加连接器</p>
        {filteredCatalog.length === 0
          ? <div className="market-search-empty" role="region" aria-label="没有匹配的扩展">
            <h2>没有匹配的扩展</h2>
            <p className="page-note">换个关键词，或切换扩展包、连接器、技能分类查看。</p>
          </div>
          : <div className="market-snapshot-grid" role="region" aria-label={`${kind}目录`}>
            {filteredCatalog.map((entry) => (
              <article className="market-snapshot-card" key={entry.name} data-market-entry={entry.name}>
                <strong>{entry.name}</strong>
                <span className="page-note">{entry.summary}</span>
                {entry.detail !== undefined
                  ? <button type="button" className={storeOffline ? 'text-button ds1-solid-disabled' : 'text-button'}
                    disabled={storeOffline}
                    title={storeOffline ? '网络恢复后可在线安装或查看详情' : undefined}
                    aria-label={`查看 ${entry.name} 详情`}
                    onClick={() => setDetailEntry(entry)}>{storeOffline ? '离线只读' : '查看详情'}</button>
                  : null}
              </article>
            ))}
          </div>}
      </>
      : <>
        {!storeVerified
          ? <div className="extensions-empty" role="status" data-reason="market-provider-unavailable">扩展市场即将开放，目前可从本地文件夹导入扩展。</div>
          : null}
        {storeVerified
          ? (filteredCatalog.length === 0
            ? <div className="market-search-empty" role="region" aria-label="没有匹配的扩展">
              <h2>没有匹配的扩展</h2>
              <p className="page-note">换个关键词，或切换扩展包、连接器、技能分类查看。</p>
            </div>
            : <div className="market-snapshot-grid" role="region" aria-label={`${kind}目录`}>
              {filteredCatalog.map((entry) => (
                <article className="market-snapshot-card" key={entry.name} data-market-entry={entry.name}>
                  <strong>{entry.name}</strong>
                  <span className="page-note">{entry.summary}</span>
                  {entry.detail !== undefined
                    ? <button type="button" className="text-button" aria-label={`查看 ${entry.name} 详情`}
                      onClick={() => setDetailEntry(entry)}>查看详情</button>
                    : null}
                </article>
              ))}
            </div>)
          : null}
      </>}
    </>}
    </TabPanel>
    {accessPlanDrawerOpen ? (
      <AccessPlanPairingDrawer
        initialPlanCode={activeAccessPlanCode}
        triggerSeq={activeAccessPlanSeq}
        onClose={() => setAccessPlanDrawerOpen(false)}
        {...(onMarketInstalled === undefined ? {} : { onMounted: onMarketInstalled })}
        {...(onRequestDesktopLogin === undefined ? {} : { onRequestDesktopLogin })}
      />
    ) : null}
  </>
}
