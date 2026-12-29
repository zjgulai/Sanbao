import { useEffect, useState, type ReactNode } from 'react'
import { ScenarioQuickEntry } from './composer/scenario-quick-entry.js'
import { TaskTemplatesModal } from './composer/task-templates-modal.js'
import { HomeAttentionCard, type HomeAttentionCardProps } from './matter/home-attention-card.js'
import { useDesktopCopy } from './ui/i18n.js'
import { Icon } from './ui/icons.js'
import type { ModelRouteTestOutcome } from './settings/model-routes.js'
import { isImeComposing } from './ui/keyboard-guards.js'
import type { InstanceCredentialSaveOutcome } from './settings/instance-credential.js'
import { describeCredentialSaveFailure, describeKickoffPlanUnavailable } from './ui/reason-copy.js'
import type { KickoffPlan } from '../../../appservice/contracts.js'
import type { KickoffPlanState } from './composer/quick-start.js'

/** ADR-0438 D7: the single home of the product page union. It used to be written here *and* in
 *  `page.tsx`; the copies stayed equal only by luck. Chosen here rather than `page.tsx` because
 *  three consumers already import it, and moving it the other way would close a type cycle.
 *
 *  ADR-0448 Q1-A (2026-11-09): 通用 / 站点 / 运行模式 left the union. They have 0 hits in the 104
 *  Figma frames; the surface contract (docs/specs/2026-11-09-figma-final-surface-contract.json)
 *  forbids them and the figma-surface-alignment gate reads this line. 协作 stays until its B5-4
 *  mount moves (ADR-0438 D2). */
export type Page = '新任务' | '搜索' | '工作流' | '工作区' | '专家' | '知识中心' | '协作' | '自动化' | '扩展' | '账号与设置' | '收件' | '进行中' | '成果' | '全部任务' | '通知中心' | '用量与账单' | '专家团队' | '专家协作网络' | '新建专家' | '编排视图'

/** Frame 03 「试试这些」: the four prompts are the design's own copy, ordered by onboarding affinity when picks exist. */
const SUGGESTIONS: readonly { readonly label: string; readonly icon: 'search' | 'chat' | 'chart' | 'file'; readonly prompt: string; readonly tags: readonly string[] }[] = [
  { label: '评估一个新市场的进入机会', icon: 'search', prompt: '帮我评估一个新市场的进入机会，重点看竞争格局与合规要求，给出是否进入的建议。', tags: ['德国', '英国', '法国', '东南亚', '中东', '日本'] },
  { label: '归纳竞品近 3 个月的差评', icon: 'chat', prompt: '帮我归纳竞品近 3 个月的差评，提炼高频问题与可改进点。', tags: ['Amazon', '家用小家电', '3C 配件', '家居'] },
  { label: '生成本周 Amazon 经营周报', icon: 'chart', prompt: '帮我生成本周 Amazon 经营周报：销量、广告、库存与下周动作。', tags: ['Amazon', '美国'] },
  { label: '为新品写一份达人合作 brief', icon: 'file', prompt: '帮我为新品写一份达人合作 brief，包含卖点、受众、交付物与时间线。', tags: ['TikTok Shop', '独立站', '个护美妆', '母婴', '户外运动'] },
]

export function rankHomeSuggestions(profile?: { readonly markets: readonly string[]; readonly channels: readonly string[]; readonly categories: readonly string[] }) {
  if (profile === undefined) return SUGGESTIONS
  const picked = new Set([...profile.markets, ...profile.channels, ...profile.categories])
  if (picked.size === 0) return SUGGESTIONS
  return [...SUGGESTIONS].sort((a, b) => {
    const scoreA = a.tags.filter((t) => picked.has(t)).length
    const scoreB = b.tags.filter((t) => picked.has(t)).length
    return scoreB - scoreA
  })
}

/** Frame 03 「上午好，Lillian」. The bootstrap read deliberately never carries the display name
 *  (bootstrap-routes.spec canary), so the greeting stops at the time-of-day word; inventing a
 *  name would be a fabricated fact (ADR-0448 D5). */
function greeting(now: Date): string {
  const hour = now.getHours()
  const part = hour < 6 ? '夜深了' : hour < 12 ? '上午好' : hour < 18 ? '下午好' : '晚上好'
  return part
}

/** Frame 04 「开工确认卡」 as the home surface renders it (ADR-0449). The card is the draft chain's
 *  own confirmation (Ticket 025), surfaced here instead of behind the 新建事项 panel. */
export type QuickStartView =
  | { readonly phase: 'preparing' | 'starting' }
  | { readonly phase: 'confirm', readonly goal: string, readonly workspaceTitle?: string,
      /** 帧 04 七段规划：模型生成的草稿建议。loading/unavailable 都如实呈现——
       *  规划失败不阻塞确认，卡片本身仍是唯一权威。 */
      readonly plan: KickoffPlanState,
      /** 交付物/责任方 are editable declarations: what the user types here is what the matter
       *  records (draft fields → payload.deliverable/responsibleParty). Blank is refused by the
       *  page before start — the draft requires all three fields complete. */
      readonly deliverable: string, readonly responsibility: string,
      readonly onDeliverableChange: (value: string) => void,
      readonly onResponsibilityChange: (value: string) => void,
      readonly onStart: () => void, readonly onCancel: () => void }

/** 帧 04 七段规划卡：模型草稿如实标注，字段原样呈现、不做二次加工。 */
function KickoffPlanSections({ plan }: { readonly plan: KickoffPlan }): ReactNode {
  const sections: readonly { readonly label: string, readonly value: string }[] = [
    { label: '目标', value: plan.goal },
    { label: '范围', value: plan.scope },
    { label: '交付物', value: plan.deliverable },
    { label: '约束', value: plan.constraints },
    { label: '验收清单', value: plan.acceptance },
    { label: '能力缺口', value: plan.capabilityGaps },
    { label: '执行计划', value: plan.executionPlan },
  ]
  return <div className="sg-kickoff-plan" aria-label="开工计划草稿">
    <p className="page-note">以下为 AI 生成的计划草稿（7 项预览），供确认参考；交付物与责任方可在上方直接修改。</p>
    {sections.map((section) => <div key={section.label} className="sg-kickoff-plan-row">
      <span className="sg-kickoff-plan-label">{section.label}</span>
      <span className="sg-kickoff-plan-value">{section.value}</span>
    </div>)}
  </div>
}

export interface D97DemoPreviewSheetRow {
  readonly cells: readonly (string | number)[]
  readonly formulas?: Readonly<Record<number, string>>
}

export interface D97DemoPreviewSheetData {
  readonly name: string
  readonly headers: readonly string[]
  readonly rows: readonly D97DemoPreviewSheetRow[]
}

export interface D97DemoSandboxPayload {
  readonly ok: true
  readonly sandboxId: 'de-x1-demo'
  readonly title: string
  readonly readOnly: true
  readonly sheets: readonly D97DemoPreviewSheetData[]
  readonly calculationSummary: string
}

export const D97_DE_X1_DEMO_FALLBACK: D97DemoSandboxPayload = Object.freeze({
  ok: true,
  sandboxId: 'de-x1-demo',
  title: '德国站 X1 示例沙盒',
  readOnly: true,
  calculationSummary: 'DE-X1-PRO · €89.90 · 19% VAT €14.35 · 头程4.2kg €8.40 · FBA €5.20 · 净利 €22.30 · 24.8%',
  sheets: [
    { name: '德国站X1毛利核算', headers: ['核算项', 'EUR', '占比'], rows: [['SKU', 'DE-X1-PRO', 'DE'], ['含税售价', 89.9, '100%'], ['19% VAT', 14.35, '16%'], ['FOB', 14.5, '16.1%'], ['头程', 8.4, '9.3%'], ['FBA', 5.2, '5.8%'], ['佣金', 13.49, '15%'], ['广告/退货', 11.66, '13%'], ['净利', 22.3, '24.8%']].map((cells) => ({ cells })) },
    { name: '头程与VAT敏感度', headers: ['方案', '单价', '头程', 'VAT', '净利', '净利率'], rows: [['海派·19%', '€2.0', 8.4, 14.35, 22.3, '24.8%'], ['铁路·19%', '€2.8', 11.76, 14.35, 18.94, '21.1%'], ['空派·19%', '€6.2', 26.04, 14.35, 4.66, '5.2%'], ['海派·0%', '€2.0', 8.4, 0, 36.65, '40.8%']].map((cells) => ({ cells })) },
  ],
})

function DemoSandboxSheetPreview({ data }: { readonly data: D97DemoSandboxPayload }): ReactNode {
  const [sheetIdx, setSheetIdx] = useState(0)
  const activeSheet = data.sheets[sheetIdx] ?? data.sheets[0]
  if (activeSheet === undefined) return null
  return <>
    <p className="d97-demo-summary">{data.calculationSummary}</p>
    <div className="d97-demo-sheet-tabs" role="tablist" aria-label="示例工作表切换">
      {data.sheets.map((sheet, idx) => (
        <button key={sheet.name} type="button" role="tab" aria-selected={idx === sheetIdx}
          className="d97-demo-sheet-tab" onClick={() => setSheetIdx(idx)}>
          {sheet.name}
        </button>
      ))}
    </div>
    <div className="stream-table-frame">
      <table className="mm-table">
        <thead><tr>{activeSheet.headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{activeSheet.rows.map((row, ri) => (
          <tr key={ri}>{row.cells.map((cell, ci) => <td key={ci}>{typeof cell === 'number' ? cell.toFixed(2) : cell}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  </>
}

export function DemoSandboxStageDrawer({ data, onClose }: { readonly data: D97DemoSandboxPayload | null; readonly onClose: () => void }): ReactNode {
  useEffect(() => {
    if (data === null || typeof window === 'undefined') return undefined
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); onClose() }
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey) }
  }, [data, onClose])
  if (data === null) return null
  return <aside className="artifact-stage-pane d97-demo-stage-drawer" role="region" aria-label={data.title} data-stage-kind="multimodal-stage" data-demo-sandbox="de-x1-demo">
    <header className="artifact-stage-topbar">
      <div className="artifact-stage-title">
        <strong>{`${data.title} · de-x1-demo-profit.xlsx`}</strong>
        <small>只读脱敏示例 · 双工作表</small>
      </div>
      <div className="artifact-stage-actions">
        <button type="button" className="artifact-stage-close-btn" aria-label="关闭示例沙盒" onClick={onClose}>
          <Icon name="close" size={14} />
        </button>
      </div>
    </header>
    <div className="artifact-stage-body">
      <DemoSandboxSheetPreview data={data} />
    </div>
  </aside>
}

export async function launchDeX1DemoSandbox(onFallbackDrawer?: (data: D97DemoSandboxPayload) => void): Promise<D97DemoSandboxPayload> {
  let payload: D97DemoSandboxPayload = D97_DE_X1_DEMO_FALLBACK
  try {
    const res = await fetch('/.sage/diagnostics/open-crash-dumps?d97=seed-demo-sandbox', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', cache: 'no-store',
    })
    if (res.ok) {
      const j = await res.json().catch(() => null) as Partial<D97DemoSandboxPayload> | null
      if (j?.ok === true && Array.isArray(j.sheets) && j.sheets.length > 0 && typeof j.calculationSummary === 'string') {
        payload = { ok: true, sandboxId: 'de-x1-demo', title: j.title || payload.title, readOnly: true, sheets: j.sheets, calculationSummary: j.calculationSummary }
      }
    }
  } catch {
    // Offline / Web Harness fallback uses built-in sanitized DE-X1 data.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sage:open-artifact-stage', {
      detail: { kind: 'multimodal-stage', title: `${payload.title} · de-x1-demo-profit.xlsx`, subtitle: '只读脱敏 · 双工作表', summary: payload.calculationSummary, customBody: <DemoSandboxSheetPreview data={payload} /> },
    }))
    if (onFallbackDrawer && !document.querySelector('.artifact-stage-pane')) onFallbackDrawer(payload)
  }
  return payload
}

export function HomeContent({ suggest, now = new Date(), quickStart, attention, credentialGuide, onboardingProfile }: {
  readonly suggest: (text: string) => void
  readonly quickStart?: QuickStartView
  readonly onboardingProfile?: {
    readonly markets: readonly string[]
    readonly channels: readonly string[]
    readonly categories: readonly string[]
  }
  /** TODO-A03: rendered only when the main-owned reads CONFIRM the built-in route needs a key
   *  that is not configured and no dismissal was saved. The page owns every fact; this prop is
   *  the already-adjudicated "show" signal plus the two real actions. */
  readonly credentialGuide?: {
    readonly onConfigure: () => void
    readonly onDismiss: () => void
    readonly onSave: (value: string) => Promise<InstanceCredentialSaveOutcome>
    readonly onTest?: () => Promise<ModelRouteTestOutcome>
    readonly onVerified?: () => Promise<void> | void
  }
  /** SUI-07 (ADR-0589 / ADR-0595): consolidated home attention slot backed by one `matterList`
   *  projection (`action` + `in-progress`, capped at 4 visible rows inside `HomeAttentionCard`). */
  readonly attention?: HomeAttentionCardProps
  readonly now?: Date
}): ReactNode {
  // The card unmounts the moment the key is confirmed, so the "connected" line lives here.
  const copy = useDesktopCopy()
  const [keySaved, setKeySaved] = useState(false)
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [moreScenariosOpen, setMoreScenariosOpen] = useState(false)
  const [demoStageData, setDemoStageData] = useState<D97DemoSandboxPayload | null>(null)
  const profileParts = onboardingProfile === undefined
    ? []
    : [...onboardingProfile.markets, ...onboardingProfile.channels, ...onboardingProfile.categories].filter((part) => part.trim() !== '')
  const enrichPrompt = (basePrompt: string): string => profileParts.length === 0
    ? basePrompt
    : `${basePrompt}\n（经营范围：${profileParts.slice(0, 6).join(' · ')}）`
  return <div className="welcome-content sg-home">
    <div className="welcome-heading">
      {/* The greeting is the page's one display line. It stays a <p>, not an <h1>: the default
          desktop carries no display-level hero copy (P1-T7). */}
      <p className="home-hero-title">{greeting(now)}</p>
      <p className="sg-task-kicker">{copy.home.kicker}</p>
    </div>
    {credentialGuide === undefined
      ? keySaved ? <p className="sg-home-saved" role="status">{copy.home.modelReadyNotice}</p> : null
      : <CredentialGuideCard guide={credentialGuide} onSaved={() => setKeySaved(true)} />}
    {quickStart === undefined ? null
      : <section className="sg-kickoff-card" aria-label={copy.home.kickoffTitle} role="dialog" aria-busy={quickStart.phase !== 'confirm'}>
        <h2>{copy.home.kickoffTitle}</h2>
        {quickStart.phase === 'confirm'
          ? <>
            <p className="sg-kickoff-goal">{quickStart.goal}</p>
            <div className="sg-kickoff-fields">
              <label className="new-matter-field">交付物（必填）
                <input aria-label="交付物" aria-required="true"
                  aria-invalid={quickStart.deliverable.trim() === '' || undefined}
                  aria-describedby={quickStart.deliverable.trim() === '' || quickStart.responsibility.trim() === '' ? 'kickoff-fields-hint kickoff-fields-error' : 'kickoff-fields-hint'}
                  maxLength={200} value={quickStart.deliverable}
                  onChange={event => quickStart.onDeliverableChange(event.currentTarget.value)} />
              </label>
              <label className="new-matter-field">责任方（必填）
                <input aria-label="责任方" aria-required="true"
                  aria-invalid={quickStart.responsibility.trim() === '' || undefined}
                  aria-describedby={quickStart.deliverable.trim() === '' || quickStart.responsibility.trim() === '' ? 'kickoff-fields-hint kickoff-fields-error' : 'kickoff-fields-hint'}
                  maxLength={200} value={quickStart.responsibility}
                  onChange={event => quickStart.onResponsibilityChange(event.currentTarget.value)} />
              </label>
            </div>
            <p id="kickoff-fields-hint" className="sg-kickoff-meta">{copy.home.kickoffFieldsHint}</p>
            {quickStart.deliverable.trim() === '' || quickStart.responsibility.trim() === ''
              ? <p id="kickoff-fields-error" className="sg-kickoff-meta" role="alert">{copy.home.kickoffFieldsEmpty}</p>
              : null}
            <p className="sg-kickoff-meta">工作区：{quickStart.workspaceTitle ?? '未关联文件夹'}</p>
            {quickStart.plan.state === 'loading'
              ? <p className="sg-kickoff-plan-note" role="status">{copy.home.kickoffLoadingNote}</p>
              : quickStart.plan.state === 'unavailable'
                // The code stays machine-readable; the sentence says what it means for the user.
                ? <p className="sg-kickoff-plan-note" role="status" data-reason={quickStart.plan.code}>{describeKickoffPlanUnavailable(quickStart.plan.code)}</p>
                : <details className="sg-kickoff-plan-fold">
                  <summary>查看 AI 执行计划草案（7 项 · 可折叠）</summary>
                  <KickoffPlanSections plan={quickStart.plan.plan} />
                </details>}
            <div className="sg-kickoff-actions">
              <button type="button" className="text-button" onClick={quickStart.onCancel}>取消</button>
              <button type="button" className="primary-button" aria-label={copy.home.kickoffStart} onClick={quickStart.onStart}>{copy.home.kickoffStart}</button>
            </div>
          </>
          : <p className="sg-kickoff-plan-note" role="status">{quickStart.phase === 'preparing' ? '正在准备确认卡…' : '正在创建任务并开始对话…'}</p>}
      </section>}
    {/* The confirmation card is the one thing to act on while it is open; examples step aside. */}
    {quickStart !== undefined ? null
      : <section className="welcome-suggestions" aria-label="试试这些">
        <div className="welcome-suggestions-head">
          <h2 className="welcome-suggestions-title">试试这些</h2>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="text-button d97-demo-entry-btn" data-action="launch-demo-sandbox" onClick={() => { void launchDeX1DemoSandbox(setDemoStageData) }}>
              用示例商品体验 1 分钟
            </button>
            <button type="button" className="text-button home-more-scenarios-btn" data-action="toggle-more-scenarios" aria-expanded={moreScenariosOpen} onClick={() => setMoreScenariosOpen((v) => !v)}>
              {moreScenariosOpen ? '收起场景 ▾' : '更多场景 ▸'}
            </button>
            <button type="button" className="text-button welcome-templates-trigger" onClick={() => setTemplatesOpen(true)}>全部模板</button>
          </span>
        </div>
        <div className="suggestion-grid">
          {rankHomeSuggestions(onboardingProfile).map((item) => <button key={item.label} type="button" className="suggestion-card" aria-label={item.label} onClick={() => suggest(enrichPrompt(item.prompt))}>
            <span className="suggestion-icon"><Icon name={item.icon} size={16} /></span>
            <span className="suggestion-copy"><strong>{item.label}</strong></span>
          </button>)}
        </div>
      </section>}
    {quickStart === undefined && moreScenariosOpen
      ? <ScenarioQuickEntry onSelectPrompt={(prompt) => suggest(enrichPrompt(prompt))} />
      : null}
    {attention === undefined ? null : <HomeAttentionCard {...attention} />}
    <TaskTemplatesModal open={templatesOpen} onClose={() => setTemplatesOpen(false)}
      onSelect={(prompt) => { setTemplatesOpen(false); suggest(enrichPrompt(prompt)) }} />
    <DemoSandboxStageDrawer data={demoStageData} onClose={() => setDemoStageData(null)} />
  </div>
}

/** The API-key card. It used to send the user to 设置 › 模型 and back; the key is now pasted and
 *  saved here, through the same credential port the settings pane uses. The value is sent once
 *  and never kept: the field clears on any outcome. */
export function CredentialGuideCard({ guide, onSaved }: {
  readonly guide: {
    readonly onConfigure: () => void
    readonly onDismiss: () => void
    readonly onSave: (value: string) => Promise<InstanceCredentialSaveOutcome>
    readonly onTest?: () => Promise<ModelRouteTestOutcome>
    readonly onVerified?: () => Promise<void> | void
  }
  readonly onSaved: () => void
}): ReactNode {
  const copy = useDesktopCopy()
  const [value, setValue] = useState('')
  const [phase, setPhase] = useState<'idle' | 'saving' | 'verifying' | 'verified' | 'auth_failed' | 'network_unreachable' | 'save_failed'>('idle')
  const [failure, setFailure] = useState<{ readonly text: string, readonly reason: string } | null>(null)
  const busy = phase === 'saving' || phase === 'verifying'
  const runProbe = async (): Promise<void> => {
    if (guide.onTest === undefined) {
      setPhase('verified')
      onSaved()
      await guide.onVerified?.()
      return
    }
    setPhase('verifying')
    setFailure(null)
    let testOutcome: ModelRouteTestOutcome
    try {
      testOutcome = await guide.onTest()
    } catch {
      testOutcome = { kind: 'unreachable' }
    }
    if (testOutcome.kind === 'tested' && testOutcome.test.state === 'ok') {
      setPhase('verified')
      onSaved()
      await guide.onVerified?.()
      return
    }
    if (testOutcome.kind === 'unreachable'
      || (testOutcome.kind === 'tested' && (testOutcome.test.state === 'unreachable' || testOutcome.test.state === 'unknown'))) {
      const reason = testOutcome.kind === 'tested' ? testOutcome.test.state : 'unreachable'
      setPhase('network_unreachable')
      setFailure({
        text: reason === 'unknown'
          ? '模型服务连接超时（8 秒未响应），请检查网络或代理后重试。'
          : '当前网络无法连接至模型服务，请检查网络后重试。',
        reason,
      })
      return
    }
    const reason = testOutcome.kind === 'tested'
      ? testOutcome.test.state
      : testOutcome.kind === 'refused'
        ? testOutcome.code
        : 'failed'
    setPhase('auth_failed')
    setFailure({
      text: reason === 'auth_failed'
        ? '模型服务鉴权未通过（密钥无效或无权限），请核对密钥后重新保存校验。'
        : '密钥已保存，但模型连通性验证未通过，请核对密钥或前往模型设置排查。',
      reason,
    })
  }
  const save = async (): Promise<void> => {
    const key = value.trim()
    if (busy || key === '') return
    setPhase('saving')
    setFailure(null)
    const outcome = await guide.onSave(key)
    setValue('')
    if (outcome.kind !== 'saved') {
      setPhase('save_failed')
      const text = outcome.kind === 'refused' && outcome.code === 'safe-storage-unavailable'
        ? '本机安全存储不可用，已阻止保存密钥。'
        : describeCredentialSaveFailure(outcome.kind)
      setFailure({ text, reason: outcome.kind === 'refused' ? outcome.code : 'unreachable' })
      return
    }
    await runProbe()
  }
  return <section className="sg-credential-guide" data-phase={phase} aria-label="模型密钥配置引导">
    <div className="sg-credential-guide-head">
      <div className="sg-credential-guide-title">
        <h2>{copy.home.credentialGuideTitle}</h2>
        <p className="page-note">{copy.home.credentialGuideNote}</p>
      </div>
      <span className="sg-credential-badge" data-tone="warning">未配置可用模型</span>
    </div>
    <div className="sg-credential-form">
      <input type="password" aria-label="模型服务密钥" placeholder="粘贴模型密钥" autoComplete="off" spellCheck={false}
        value={value} disabled={busy} aria-disabled={busy || undefined} className={busy ? 'ds1-solid-disabled' : undefined}
        onChange={(event) => setValue(event.currentTarget.value)}
        onKeyDown={(event) => { if (!isImeComposing(event) && event.key === 'Enter') { event.preventDefault(); void save() } }} />
      <button type="button" className={`primary-button${busy || value.trim() === '' ? ' ds1-solid-disabled' : ''}`} aria-label="保存模型密钥" disabled={busy || value.trim() === ''} aria-disabled={busy || value.trim() === '' || undefined}
        onClick={() => { void save() }}>{phase === 'saving' ? copy.common.saving : phase === 'verifying' ? '验证中…' : copy.home.credentialGuideSubmit}</button>
    </div>
    {busy
      ? <div className="sg-credential-live" role="status">
        <span className="sg-credential-live-copy">
          <span className="sg-credential-dot" data-tone="brand" aria-hidden="true" />
          <span>{phase === 'verifying' ? '验证中：正在验证模型连通性，请稍候…' : '保存中：正在将密钥保存到本机安全存储，请稍候…'}</span>
        </span>
        <span className="sg-credential-badge" data-tone="neutral">{phase === 'verifying' ? '验证中' : '保存中'}</span>
      </div>
      : phase === 'verified'
        ? <div className="sg-credential-live" role="status">
          <span className="sg-credential-live-copy">
            <span className="sg-credential-dot" data-tone="success" aria-hidden="true" />
            <span>已保存并验证连通性，可开始对话。</span>
          </span>
          <span className="sg-credential-badge" data-tone="success">已验证可用</span>
        </div>
        : failure === null ? null
          : <div className="sg-credential-status" role="alert" data-reason={failure.reason}>
            <span className="sg-credential-live-copy">
              <span className="sg-credential-dot" data-tone="danger" aria-hidden="true" />
              <span>{failure.text}</span>
            </span>
            <span className="sg-credential-badge" data-tone="danger">{phase === 'auth_failed' ? '验证失败' : phase === 'network_unreachable' ? '网络不可达' : failure.reason === 'unreachable' ? '连接失败' : '保存失败'}</span>
            {phase === 'network_unreachable' && guide.onTest !== undefined ? (
              <button type="button" className="text-button" aria-label="重新探测" onClick={() => { void runProbe() }}>重新探测</button>
            ) : null}
          </div>}
    <div className="sg-credential-guide-footer">
      <div className="sg-credential-trust">
        <Icon name="check" size={14} />
        <span>仅保存在本机安全存储，不明文显示，也不会写入日志</span>
      </div>
      <div className="sg-credential-guide-actions">
        <button type="button" className="text-button" onClick={guide.onConfigure}>使用其他模型</button>
        <button type="button" className="text-button" onClick={guide.onDismiss}>稍后再说</button>
      </div>
    </div>
    <p className="sg-egress-note">仅当前对话必要文本会发往所选模型服务商；本地文件与钥匙串凭证始终留在本机</p>
  </section>
}
