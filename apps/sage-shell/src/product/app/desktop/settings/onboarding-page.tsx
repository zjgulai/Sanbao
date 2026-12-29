/** S002 首次引导: the three-step first-run guide, inside the shared first-run frame.
 *
 *  W6 (ADR-0507) reordered the steps to the plan's 首启三步: 欢迎（含主题快选）→ 接通模型/凭证
 *  → 你的业务与第一个任务. Step 2 embeds the same InstanceCredentialCard the settings models
 *  pane uses — one credential surface, not a second implementation. Skipping the credential
 *  step does NOT write `credentialPromptDismissed`: that flag belongs to the home guide card,
 *  which stays the persistent entry (「可跳过但留入口」). 「使用其他模型服务」 expands the
 *  provider entry on step 2 itself without leaving the guide or writing `completed` (SANBAO-18).
 *
 *  Step 3's market / channel / category pick lists are the closed option sets from
 *  `ONBOARDING_*` in contracts; the theme pick writes the real theme preference
 *  (light/dark/system → `/.sage/preferences`).
 *
 *  Copy states only what is true today: the picks are saved on this device and feed the home
 *  greeting/suggestions through `onboardingProfile`; nothing else consumes them yet.
 *
 *  Persistence: every transition saves the `onboarding` settings family through the same
 *  save-then-reread discipline as the other panes. A refused save keeps the wizard honest —
 *  the status line names it — and the completed flag is only claimed after the store confirms.
 */
import { useEffect, useState, type ReactNode } from 'react'
import {
  ONBOARDING_CATEGORIES,
  ONBOARDING_CHANNELS,
  ONBOARDING_MARKETS,
  type OnboardingSettingsValues,
} from '../../../../appservice/contracts.js'
import { resolveSageStyleTokens } from '../../../theme-tokens.js'
import type { DevicePreferencesController } from './device-preferences.js'
import { FirstRunFrame } from '../first-run-frame.js'
import type { InstanceCredentialController } from './instance-credential.js'
import type { SettingsController } from './settings-controller.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { DemoSandboxStageDrawer, launchDeX1DemoSandbox, type D97DemoSandboxPayload } from '../desktop-home-content.js'
import { InstanceCredentialCard } from './settings-models-controls.js'
import { PROVIDER_GROUPS } from './settings-models.js'

const TOTAL_STEPS = 3

type ThemeChoice = 'light' | 'dark' | 'system'
type StyleChoice = 'sage' | 'sharp-electric' | 'fashion-editorial' | 'comfortable-legible' | 'minimal-focus'
const THEME_OPTIONS: readonly { readonly value: ThemeChoice; readonly label: string; readonly hint: string }[] = [
  { value: 'light', label: '浅色', hint: '亮色界面' },
  { value: 'dark', label: '深色', hint: '暗色界面' },
  { value: 'system', label: '跟随系统', hint: '随 macOS 外观切换' },
]
/** Figma 2333:242 (帧 02 主题风格): five named style identities persisted onto device-preferences.style. */
const STYLE_OPTIONS: readonly { readonly value: StyleChoice; readonly label: string }[] = [
  { value: 'sage', label: '商务 · 稳重' },
  { value: 'fashion-editorial', label: '时尚 · 编辑' },
  { value: 'sharp-electric', label: '新锐 · 电光' },
  { value: 'comfortable-legible', label: '舒适 · 易读' },
  { value: 'minimal-focus', label: '极简 · 专注' },
]

/** A miniature of the real shell (sidebar, canvas, composer, action) painted from the theme's
 *  own tokens, so the preview cannot drift from what the choice actually applies. */
function ThemeSwatch({ choice, style }: { readonly choice: ThemeChoice; readonly style: StyleChoice }): ReactNode {
  const pane = (theme: 'light' | 'dark', x: number, width: number): ReactNode => {
    const t = resolveSageStyleTokens(style, theme)
    const rail = Math.round(width * 0.3)
    return <g>
      <rect x={x} y={0} width={width} height={72} fill={t.canvas} />
      <rect x={x} y={0} width={rail} height={72} fill={t.sidebar} />
      <rect x={x + 6} y={12} width={rail - 12} height={4} rx={2} fill={t.quaternary} />
      <rect x={x + 6} y={22} width={rail - 16} height={4} rx={2} fill={t.quaternary} />
      <rect x={x + rail + 8} y={14} width={width - rail - 30} height={5} rx={2.5} fill={t.ink} />
      <rect x={x + rail + 8} y={34} width={width - rail - 16} height={22} rx={5} fill={t.surface} stroke={t.border} />
      <rect x={x + width - 22} y={41} width={9} height={9} rx={3} fill={t.primary} />
    </g>
  }
  return <span className="onboarding-theme-swatch" data-theme={choice} aria-hidden="true">
    <svg viewBox="0 0 132 72" focusable="false">
      {choice === 'system' ? <>{pane('light', 0, 66)}{pane('dark', 66, 66)}</> : pane(choice, 0, 132)}
    </svg>
  </span>
}

function togglePick(list: readonly string[], value: string): readonly string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value]
}

/** 常用起点: one tap fills all three pick lists with a coherent cross-border combo. The picks
 *  remain ordinary selections afterwards — the preset only writes the same three lists the
 *  fieldsets own, so nothing downstream can tell preset-filled values from hand-picked ones. */
const ONBOARDING_PRESETS: readonly {
  readonly label: string
  readonly markets: readonly string[]
  readonly channels: readonly string[]
  readonly categories: readonly string[]
}[] = [
  { label: '亚马逊 · 美国 · 家电', markets: ['美国'], channels: ['Amazon'], categories: ['家用小家电'] },
  { label: '独立站 · 欧洲 · 个护', markets: ['德国', '英国', '法国'], channels: ['独立站'], categories: ['个护美妆'] },
  { label: 'TikTok Shop · 东南亚 · 3C', markets: ['东南亚'], channels: ['TikTok Shop'], categories: ['3C 配件'] },
]

export function OnboardingPage({ controller, preferences, credential, onFinished }: {
  readonly controller: SettingsController
  readonly preferences: DevicePreferencesController
  readonly credential: InstanceCredentialController
  readonly onFinished: () => void
  /** Retained for host compatibility. 「使用其他模型服务」 now expands the provider entry on
   *  step 2 without leaving the guide, writing `completed`, or invoking this callback (SANBAO-18). */
  readonly onConfigureModels?: () => void
}): ReactNode {
  const copy = useDesktopCopy()
  const [hydrated, setHydrated] = useState<OnboardingSettingsValues | null>(null)
  const [step, setStep] = useState(1)
  const [otherModelsOpen, setOtherModelsOpen] = useState(false)
  const [selectedOtherModel, setSelectedOtherModel] = useState<string | null>(null)
  const [roleTitle, setRoleTitle] = useState('')
  const [markets, setMarkets] = useState<readonly string[]>([])
  const [channels, setChannels] = useState<readonly string[]>([])
  const [categories, setCategories] = useState<readonly string[]>([])
  const [theme, setTheme] = useState<ThemeChoice>('system')
  const [styleChoice, setStyleChoice] = useState<StyleChoice>('sage')
  const [status, setStatus] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [demoStageData, setDemoStageData] = useState<D97DemoSandboxPayload | null>(null)

  useEffect(() => {
    let live = true
    void controller.refresh().then((read) => {
      if (!live) return
      if (read.kind === 'read') {
        const saved = read.value.onboarding
        setHydrated(saved)
        setStep(Math.min(Math.max(saved.step, 1), TOTAL_STEPS))
        setRoleTitle(saved.roleTitle ?? '')
        setMarkets(saved.markets)
        setChannels(saved.channels)
        setCategories(saved.categories)
        const current = preferences.snapshot()
        if (current.read.kind === 'read') {
          setTheme(current.read.value.requested.theme)
          const st = current.read.value.requested.style
          if (st !== 'dark') setStyleChoice(st)
        }
      } else {
        // The guide cannot persist without a settings read; the caller's gate only shows this
        // page on a confirmed-incomplete read, so an unavailable refresh here is a named state.
        setStatus('引导状态不可读，这次的选择可能不会被保存；仍然可以继续。')
        setHydrated({ completed: false, step: 1, markets: [], channels: [], categories: [], credentialPromptDismissed: false })
      }
    })
    return () => { live = false }
  }, [controller, preferences])

  const saveOnboarding = async (patch: Partial<OnboardingSettingsValues>): Promise<boolean> => {
    if (controller.saveOnboarding === undefined) return false
    setSaving(true)
    try {
      const result = await controller.saveOnboarding(patch)
      return result.outcome === 'saved'
    } finally {
      setSaving(false)
    }
  }

  const selections = {
    ...(roleTitle.trim() === '' ? {} : { roleTitle: roleTitle.trim() }),
    markets,
    channels,
    categories,
  }

  const goNext = async () => {
    const next = Math.min(step + 1, TOTAL_STEPS)
    const saved = await saveOnboarding({ step: next, ...selections })
    setStatus(saved ? null : '引导进度未能保存；本次仍可继续。')
    setStep(next)
  }

  const goBack = () => {
    setStep((value) => Math.max(value - 1, 1))
    void saveOnboarding({ step: Math.max(step - 1, 1), ...selections })
  }

  const finish = async (skipped: boolean) => {
    const saved = await saveOnboarding({ completed: true, step: TOTAL_STEPS, ...selections })
    setStatus(saved || skipped
      ? null
      : '引导状态未能保存；下次启动会再次出现引导。')
    onFinished()
  }

  /** 「使用其他模型服务」: expands the other-model entry on step 2 itself. Keeping the user on
   *  step 2 and never writing `completed` avoids marking onboarding done before they finish. */
  const toggleOtherModels = async () => {
    setOtherModelsOpen((prev) => !prev)
    const saved = await saveOnboarding({ step: 2, ...selections })
    setStatus(saved ? null : '引导进度未能保存；本次仍可继续。')
  }

  const pickTheme = (value: ThemeChoice) => {
    setTheme(value)
    void preferences.save({ theme: value })
  }
  const pickStyle = (value: StyleChoice) => {
    setStyleChoice(value)
    void preferences.save({ style: value })
  }

  if (hydrated === null) {
    return <FirstRunFrame screen="S002" className="onboarding-page">
      <p className="onboarding-status" role="status">正在读取引导状态…</p>
    </FirstRunFrame>
  }

  return <FirstRunFrame screen="S002" className="onboarding-page">
    <div className="onboarding-card">
      <ol className="onboarding-steps" aria-hidden="true">
        {[1, 2, 3].map((index) => <li key={index} data-reached={index <= step ? 'true' : 'false'} />)}
      </ol>
      <p className="onboarding-progress">第 {step} 步，共 {TOTAL_STEPS} 步</p>
      {step === 1 ? <section className="onboarding-step">
        <h1 className="onboarding-title">{copy.firstRun.onboardingWelcomeTitle}</h1>
        <p className="onboarding-lede">{copy.firstRun.onboardingWelcomeLead}</p>
        <div className="onboarding-themes" role="radiogroup" aria-label="主题风格">
          {THEME_OPTIONS.map((option) => <button key={option.value} type="button" role="radio"
            aria-checked={theme === option.value}
            className={theme === option.value ? 'onboarding-theme is-selected' : 'onboarding-theme'}
            onClick={() => pickTheme(option.value)}>
            <ThemeSwatch choice={option.value} style={styleChoice} />
            <strong>{option.label}</strong>
            <small>{option.hint}</small>
          </button>)}
        </div>
        <fieldset className="onboarding-group onboarding-presets" aria-label="视觉风格选择">
          <legend>视觉风格</legend>
          <div className="onboarding-chips">
            {STYLE_OPTIONS.map((item) => <button key={item.value} type="button"
              className={styleChoice === item.value ? 'onboarding-chip is-selected' : 'onboarding-chip'}
              aria-pressed={styleChoice === item.value}
              onClick={() => pickStyle(item.value)}>{item.label}</button>)}
          </div>
        </fieldset>
        <div className="onboarding-actions">
          <div className="onboarding-actions-right">
            <button type="button" className={`sg-button${saving ? ' ds1-solid-disabled' : ''}`} aria-label="下一步：接通模型" onClick={() => { void goNext() }} disabled={saving} aria-disabled={saving || undefined}>下一步</button>
          </div>
        </div>
      </section> : null}
      {step === 2 ? <section className="onboarding-step">
        <h1 className="onboarding-title">{copy.firstRun.onboardingModelsTitle}</h1>
        <p className="onboarding-lede">{copy.firstRun.onboardingModelsLead}</p>
        <InstanceCredentialCard controller={credential} />
        {otherModelsOpen ? (
          <section id="onboarding-other-models" className="onboarding-other-models" aria-label="其他模型服务" role="region">
            <h2>其他模型服务</h2>
            <p className="page-note">
              当前引导保持在第 2 步，不会提前标记完成；选择要使用的其他模型服务后，可填写密钥或继续下一步。
            </p>
            {PROVIDER_GROUPS.map((group) => (
              <div key={group.group} className="onboarding-group">
                <span className="page-note">{group.group}</span>
                <div className="onboarding-chips" role="group" aria-label={`其他模型服务 · ${group.group}`}>
                  {group.names.map((name) => (
                    <button
                      key={name}
                      type="button"
                      className={selectedOtherModel === name ? 'onboarding-chip is-selected' : 'onboarding-chip'}
                      aria-pressed={selectedOtherModel === name}
                      onClick={() => setSelectedOtherModel(name)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {selectedOtherModel !== null ? (
              <p className="page-note" role="status">
                {`已选择「${selectedOtherModel}」：配置入口在「设置 › 模型」，引导仍停留在第 2 步。`}
              </p>
            ) : null}
          </section>
        ) : null}
        <div className="onboarding-actions">
          <button type="button" className={`sg-button sg-button-secondary onboarding-skip${saving ? ' ds1-solid-disabled' : ''}`} onClick={() => { void goNext() }} disabled={saving} aria-disabled={saving || undefined}>稍后再说</button>
          <div className="onboarding-actions-right">
            <button type="button" className={`sg-button sg-button-secondary${saving ? ' ds1-solid-disabled' : ''}`} onClick={goBack} disabled={saving} aria-disabled={saving || undefined}>上一步</button>
            <button type="button" className={`sg-button${saving ? ' ds1-solid-disabled' : ''}`} aria-label="下一步：你的业务与第一个任务" onClick={() => { void goNext() }} disabled={saving} aria-disabled={saving || undefined}>下一步</button>
          </div>
        </div>
        <p className="onboarding-alt"><button type="button" className={`text-button${saving ? ' ds1-solid-disabled' : ''}`}
          aria-expanded={otherModelsOpen}
          aria-controls="onboarding-other-models"
          onClick={() => { void toggleOtherModels() }} disabled={saving} aria-disabled={saving || undefined}>
          {otherModelsOpen ? '收起其他模型服务' : '使用其他模型服务'}
        </button></p>
      </section> : null}
      {step === 3 ? <section className="onboarding-step">
        <h1 className="onboarding-title">{copy.firstRun.onboardingBusinessTitle}</h1>
        <p className="onboarding-lede">{copy.firstRun.onboardingBusinessLead}</p>
        <div className="onboarding-group">
          <label className="settings-inline-field">
            <span>角色职责</span>
            <input type="text" aria-label="角色职责" maxLength={60}
              placeholder="例如：亚马逊北美运营负责人" value={roleTitle}
              disabled={saving} onChange={(event) => setRoleTitle(event.currentTarget.value)} />
          </label>
        </div>
        <fieldset className="onboarding-group onboarding-presets">
          <legend>常用起点</legend>
          <p className="page-note">点一项自动填入下方选项，之后仍可逐项调整。</p>
          <div className="onboarding-chips">
            {ONBOARDING_PRESETS.map((preset) => <button key={preset.label} type="button"
              className="onboarding-chip is-preset"
              onClick={() => { setMarkets(preset.markets); setChannels(preset.channels); setCategories(preset.categories) }}>{preset.label}</button>)}
          </div>
        </fieldset>
        <div className="onboarding-groups">
          <fieldset className="onboarding-group">
            <legend>目标市场</legend>
            <div className="onboarding-chips">
              {ONBOARDING_MARKETS.map((option) => <button key={option} type="button"
                className={markets.includes(option) ? 'onboarding-chip is-selected' : 'onboarding-chip'}
                aria-pressed={markets.includes(option)}
                onClick={() => setMarkets(togglePick(markets, option))}>{option}</button>)}
            </div>
          </fieldset>
          <fieldset className="onboarding-group">
            <legend>主要渠道</legend>
            <div className="onboarding-chips">
              {ONBOARDING_CHANNELS.map((option) => <button key={option} type="button"
                className={channels.includes(option) ? 'onboarding-chip is-selected' : 'onboarding-chip'}
                aria-pressed={channels.includes(option)}
                onClick={() => setChannels(togglePick(channels, option))}>{option}</button>)}
            </div>
          </fieldset>
          <fieldset className="onboarding-group">
            <legend>品类</legend>
            <div className="onboarding-chips">
              {ONBOARDING_CATEGORIES.map((option) => <button key={option} type="button"
                className={categories.includes(option) ? 'onboarding-chip is-selected' : 'onboarding-chip'}
                aria-pressed={categories.includes(option)}
                onClick={() => setCategories(togglePick(categories, option))}>{option}</button>)}
            </div>
          </fieldset>
        </div>
        <div className="onboarding-actions">
          <button type="button" className={`sg-button sg-button-secondary onboarding-skip${saving ? ' ds1-solid-disabled' : ''}`} onClick={() => { void finish(true) }} disabled={saving} aria-disabled={saving || undefined}>跳过</button>
          <div className="onboarding-actions-right">
            <button type="button" className="text-button d97-demo-entry-btn" data-action="launch-demo-sandbox" onClick={() => { void launchDeX1DemoSandbox(setDemoStageData) }}>用示例商品体验 1 分钟</button>
            <button type="button" className={`sg-button sg-button-secondary${saving ? ' ds1-solid-disabled' : ''}`} onClick={goBack} disabled={saving} aria-disabled={saving || undefined}>上一步</button>
            <button type="button" className={`sg-button${saving ? ' ds1-solid-disabled' : ''}`} onClick={() => { void finish(false) }} disabled={saving} aria-disabled={saving || undefined}>完成</button>
          </div>
        </div>
      </section> : null}
      {status !== null ? <p className="onboarding-status" role="status">{status}</p> : null}
    </div>
    <DemoSandboxStageDrawer data={demoStageData} onClose={() => setDemoStageData(null)} />
  </FirstRunFrame>
}
