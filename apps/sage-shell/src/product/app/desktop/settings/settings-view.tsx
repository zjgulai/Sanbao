import { CloudAccountSection } from './cloud-account-section.js'
import { ShortcutsPane } from './settings-shortcuts.js'
import { DiagnosticsExportSection, type DiagnosticsTrajectoryInput } from './diagnostics-export-section.js'
import { RecentRefusalsSection } from './recent-refusals-section.js'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'

import { resolveSageStyleTokens } from '../../../theme-tokens.js'
import { SAGE_TEXT_SCALES, resolveEffectiveDensity, type SageTextScale } from '../../../../appservice/contracts.js'
import { ExpertPortrait } from '../ui/expert-avatar.js'
import { Icon } from '../ui/icons.js'
import { ChoiceChip } from '../ui/field-controls.js'
import { SegmentedControl } from '../ui/choice-controls.js'
import type { DesktopReadoutDiagnostics, DesktopSettingsLeaf } from '../client/client.js'
import { EnterprisePane } from './enterprise-pane.js'
import {
  DEVICE_PREFERENCE_KEYS,
  DEVICE_PREFERENCE_OPTIONS,
  createDevicePreferencesController,
  isDevicePreferenceValue,
  type DevicePreferenceKey,
  type DevicePreferenceValues,
  type DevicePreferencesController,
  type DevicePreferencesControllerSnapshot, DEVICE_PREFERENCE_OPTION_LABELS } from './device-preferences.js'
import type { SettingsController } from './settings-controller.js'
import type { InstanceCredentialController } from './instance-credential.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
import { FeatureGateNotice } from '../ui/feature-gate-banner.js'
import { isFeatureWired } from '../../../feature-gate.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { PRODUCT_CLAIMS } from '../product-claims.js'
import { SettingsUpdaterSection } from './settings-updater-section.js'
import type { ModelRoutesController } from './model-routes.js'
import {
  SETTINGS_MISSING_PAGES,
  type SettingsObservedGroup,
} from './settings-observed.js'
import { ModelsPane } from './settings-models-pane.js'
import { MemoryPane } from './settings-memory-pane.js'
import { hydrateSessionWindowBagFromGeneral, readSessionWindowBag, writeSessionWindowBag } from '../session/session-window-bag.js'
import { ToolsCatalogPane } from './settings-tools-pane.js'
import type { DesktopToolsCatalog } from './tools-catalog-parser.js'
import { SETTINGS_FOLDED_GROUPS, SETTINGS_NAV_GROUPS, SETTINGS_PANES, filterSettingsPanes, type SettingsNavPaneId } from './settings-nav-schema.js'
import { SettingsNavDrawer } from './settings-nav-drawer.js'
import { NotificationsPane } from './settings-notifications-pane.js'
import { SettingsSandboxCompanionsSection } from './settings-sandbox-companions-pane.js'

export interface DesktopSettingsViewProps {
  /** Supplying the controller keeps tests and the eventual page glue on the same narrow seam. */
  readonly controller?: DevicePreferencesController
  /** ADR-0312: the eleven settings leaves (Ticket 046 machine). Absent = no leaf region. */
  readonly leaves?: readonly DesktopSettingsLeaf[]
  /** ADR-0334: the instance credential card (describe/set for DEEPSEEK_API_KEY). Supplying
   *  the controller makes the models pane's credential card real; absent keeps the pane shell
   *  only — the same narrow-seam rule as `controller`. */
  readonly credential?: InstanceCredentialController
  /** ADR-0339: the saved-model-routes controller. Supplying it makes the compatible-provider
   *  flow real (record/save/test/list); absent keeps the pane shell only. */
  readonly modelRoutes?: ModelRoutesController
  /** A17: the per-route telemetry aggregate; absent keeps the pane without that section. */
  readonly routeMetrics?: import('./route-metrics-parsers.js').DesktopRouteMetrics | null
  /** A17 ①: the per-preset routing rules. */
  readonly routing?: import('./route-metrics-parsers.js').DesktopRoutingPolicy
  /** A11: the global tool catalog. Absent keeps the pane's honest "not read" shell. */
  readonly toolsCatalog?: DesktopToolsCatalog | null
  /** The local settings controller. Supplying it makes the settings panes' saves real
   *  (GET/POST /.sage/settings) and reads the families on open; absent keeps those panes
   *  display-only with the honest disabled state. */
  readonly settings?: SettingsController
  /** R17-A (wave 1): the real account facts and the one real account action (login/logout).
   *  Absent keeps the profile pane read-only — display-only consumers never get a dead control. */
  readonly account?: {
    readonly auth: 'signed-in' | 'signed-out' | 'pending'
    readonly busy: boolean
    readonly onAction: (action: 'login' | 'logout') => void | Promise<void>
    /** P7-O1: re-read the account facts (bootstrap). Optional so display-only consumers that never
     *  pass it keep working — the pending refresh control only renders when it is present. */
    readonly onRefresh?: () => void | Promise<void>
  }
  /** R17-A: the observed 返回应用 navigation. Absent = no back control (display-only consumers). */
  readonly onBack?: () => void
  /** Cross-page navigation from settings entries that point to top-level desktop pages (扩展 / 工作区). */
  readonly onNavigatePage?: (page: '扩展' | '工作区') => void
  /** Deep-link pane: the ModelSelector's 前往模型设置 entry opens Settings directly on 模型;
   *  absent keeps the observed default landing pane (外观与显示). */
  readonly initialPane?: SettingsPane
  readonly diagnostics?: DesktopReadoutDiagnostics
  readonly activeSession?: DiagnosticsTrajectoryInput | null
  /** B03 (ADR-0526): the state-poll runtime-capabilities slot; the 安全 pane seeds its
   *  toggles from it instead of any renderer-local store. Absent keeps display defaults. */
  readonly runtimeCapabilities?: import('../client/client.js').DesktopRuntimeCapabilities
  /** Wave 1 P0: active approval grants and real revoke handler surfaced in Settings -> 安全. */
  readonly activeApprovalGrants?: readonly import('../session/session.js').DesktopApprovalGrant[]
  readonly onRevokeApprovalGrant?: (grantId: string) => Promise<import('../session/session-controls.js').SessionControlResult>
}

const FIELD_LABELS: Readonly<Record<DevicePreferenceKey, string>> = {
  theme: '颜色模式',
  language: '语言',
  density: '界面密度',
  fontStyle: '字体风格',
  contentWidth: '内容宽度',
  terminalTheme: '终端主题',
  fileIcons: '文件图标',
  iconAppearance: '图标外观',
  style: '视觉风格',
}

const FIELD_IDS: Readonly<Record<DevicePreferenceKey, string>> = {
  theme: 'theme',
  language: 'language',
  density: 'density',
  fontStyle: 'font-style',
  contentWidth: 'content-width',
  terminalTheme: 'terminal-theme',
  fileIcons: 'file-icons',
  iconAppearance: 'icon-appearance',
  style: 'style',
}

/**
 * BR-40 / frame 730:2: the five prototype style cards. The stored `dark` style is a legacy
 * composite; it maps to the standard card plus the dark appearance mode on read, without
 * rewriting the stored value until the user saves.
 */
const APPEARANCE_STYLE_CARDS = [
  { value: 'sage', label: '商务 · 稳重', description: 'Sage 蓝 · 统一标准组件' },
  { value: 'sharp-electric', label: '新锐 · 电光', description: '电光紫 + 青柠 · 等距体块头像' },
  { value: 'fashion-editorial', label: '时尚 · 编辑', description: '墨黑 + 骨白 + 朱砂 · 编辑拼贴头像' },
  { value: 'comfortable-legible', label: '舒适 · 易读', description: '深海青 + 暖纸 · 易读字体' },
  { value: 'minimal-focus', label: '极简 · 专注', description: '黑白 + 电光橙 · 线性符号头像' },
] as const satisfies ReadonlyArray<{ readonly value: Exclude<DevicePreferenceValues['style'], 'dark'>; readonly label: string; readonly description: string }>

const APPEARANCE_THEME_OPTIONS = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
] as const

const APPEARANCE_DENSITY_OPTIONS = [
  { value: 'follow', label: '跟随风格' },
  { value: 'comfortable', label: '舒适' },
  { value: 'compact', label: '紧凑' },
] as const

const APPEARANCE_TEXT_SCALE_OPTIONS = [
  { value: 'compact', label: '紧凑' },
  { value: 'standard', label: '标准' },
  { value: 'large', label: '大号' },
  { value: 'x-large', label: '超大号' },
] as const

function isSageTextScale(value: unknown): value is SageTextScale {
  return typeof value === 'string' && (SAGE_TEXT_SCALES as readonly string[]).includes(value)
}

function readInitialTextScale(settingsSnap: ReturnType<SettingsController['snapshot']> | undefined): SageTextScale {
  if (settingsSnap?.read.kind === 'read') {
    const raw = (settingsSnap.read.value.accessibility as { readonly textScale?: unknown } | undefined)?.textScale
    if (isSageTextScale(raw)) return raw
  }
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-sage-text-scale')
    if (isSageTextScale(attr)) return attr
  }
  const bag = readSessionWindowBag().textScale
  return isSageTextScale(bag) ? bag : 'standard'
}

const ADVANCED_PREFERENCE_KEYS = DEVICE_PREFERENCE_KEYS.filter(
  (key) => key !== 'theme' && key !== 'density' && key !== 'style',
)

const OPTION_LABELS = DEVICE_PREFERENCE_OPTION_LABELS

function draftFrom(snapshot: DevicePreferencesControllerSnapshot): DevicePreferenceValues | null {
  if (snapshot.read.kind !== 'read') return null
  const requested = snapshot.read.value.requested
  // Legacy `dark` was a whole-surface composite; keep its visual result without mutating the
  // stored value until the user saves the new model.
  return requested.style === 'dark' ? { ...requested, style: 'sage', theme: 'dark' } : { ...requested }
}

function isLegacyDark(snapshot: DevicePreferencesControllerSnapshot): boolean {
  return snapshot.read.kind === 'read' && snapshot.read.value.requested.style === 'dark'
}

function statusText(snapshot: DevicePreferencesControllerSnapshot): string {
  if (snapshot.saving) return '正在保存，完成后立即生效。'
  if (snapshot.lastSave === 'refused') {
    return snapshot.read.kind === 'read'
      ? '没保存成功，已恢复之前的设置。'
      : '没保存成功，请重试。'
  }
  if (snapshot.read.kind !== 'read') return '暂时没加载到本机显示设置。'
  const saved = snapshot.read.value.savedAt === null
    ? '还没有保存过自定义外观。'
    : `上次保存：${snapshot.read.value.savedAt}`
  const effective = snapshot.read.value.effectiveTheme === null
    ? '系统明暗模式待检查。'
    : `当前明暗：${OPTION_LABELS[snapshot.read.value.effectiveTheme] ?? snapshot.read.value.effectiveTheme}。`
  return `${saved} ${effective}`
}

/** The Settings appearance slice. Native controls preserve keyboard/focus behavior; unavailable
 *  reads show no invented defaults, and the controller owns all POST + authoritative GET logic. */
function AppearancePane({ controller: suppliedController, leaves, settings }: {
  readonly controller?: DevicePreferencesController
  readonly leaves?: readonly DesktopSettingsLeaf[]
  readonly settings?: SettingsController
}): ReactNode {
  const copy = useDesktopCopy()
  const [controller] = useState(() => suppliedController ?? createDevicePreferencesController())
  const [snapshot, setSnapshot] = useState(() => controller.snapshot())
  const [draft, setDraft] = useState<DevicePreferenceValues | null>(() => draftFrom(controller.snapshot()))
  const [settingsSnap, setSettingsSnap] = useState(() => settings?.snapshot())
  const [textScale, setTextScale] = useState<SageTextScale>(() => readInitialTextScale(settings?.snapshot()))
  const [textScaleNote, setTextScaleNote] = useState<string>('')
  useEffect(() => {
    if (settings === undefined) return
    const unsub = settings.subscribe((next) => {
      setSettingsSnap(next)
      if (next.read.kind === 'read') {
        hydrateSessionWindowBagFromGeneral(next.read.value.general)
        const scale = (next.read.value.accessibility as { readonly textScale?: unknown } | undefined)?.textScale
        if (isSageTextScale(scale)) {
          setTextScale(scale)
          if (typeof document !== 'undefined') document.documentElement.setAttribute('data-sage-text-scale', scale)
          writeSessionWindowBag({ textScale: scale })
        }
      }
    })
    void settings.refresh()
    return unsub
  }, [settings])
  const handleTextScaleChange = (next: SageTextScale): void => {
    const previous = textScale
    setTextScale(next)
    if (typeof document !== 'undefined') document.documentElement.setAttribute('data-sage-text-scale', next)
    writeSessionWindowBag({ textScale: next })
    if (settings?.saveAccessibility === undefined) {
      setTextScaleNote('已按当前窗口预览；连接设置服务后会自动持久保存。')
      return
    }
    setTextScaleNote('正在保存字号偏好…')
    void settings.saveAccessibility({ textScale: next }).then((res) => {
      if (res.outcome === 'saved' && res.read.kind === 'read') {
        setTextScaleNote('字号已保存并立即生效。')
      } else {
        const rawRestored = res.read.kind === 'read'
          ? (res.read.value.accessibility as { readonly textScale?: unknown } | undefined)?.textScale
          : undefined
        const restored = isSageTextScale(rawRestored) ? rawRestored : previous
        setTextScale(restored)
        if (typeof document !== 'undefined') document.documentElement.setAttribute('data-sage-text-scale', restored)
        writeSessionWindowBag({ textScale: restored })
        setTextScaleNote('字号保存未成功，已恢复之前的字号设置。')
      }
    })
  }
  // Acceptance finding (2026-10-11): an authoritative read that lands WHILE the user is editing
  // (the mount refresh can resolve mid-interaction) must never discard the unsaved draft. The
  // draft is only re-adopted from a snapshot while it is clean; a submit re-arms the adoption so
  // the read-back (saved or refused) still restores the authoritative values.
  const dirty = useRef(false)
  const [dirtyState, setDirtyState] = useState(false)

  useEffect(() => {
    const unsubscribe = controller.subscribe((next) => {
      setSnapshot(next)
      if (dirty.current) return
      const nextDraft = draftFrom(next)
      setDraft(nextDraft)
      setDirtyState(false)
      if (nextDraft !== null) applyDraftPreview(nextDraft, next)
    })
    void controller.refresh()
    return unsubscribe
  }, [controller])

  const applyDraftPreview = (nextDraft: DevicePreferenceValues, observation = snapshot): void => {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    const resolvedTheme = nextDraft.theme === 'system'
      ? (observation.read.kind === 'read' ? observation.read.value.effectiveTheme ?? 'unknown' : 'unknown')
      : nextDraft.theme
    root.setAttribute('data-sage-theme-requested', nextDraft.theme)
    root.setAttribute('data-sage-theme-effective', nextDraft.style === 'dark' ? 'dark' : resolvedTheme)
    root.setAttribute('data-sage-density', resolveEffectiveDensity(nextDraft.density, nextDraft.style))
    root.setAttribute('data-sage-style', nextDraft.style)
    const win = document.querySelector<HTMLElement>('.sage-desktop.product-window')
    if (win !== null) {
      win.setAttribute('data-content-width', nextDraft.contentWidth)
      win.setAttribute('data-font-style', nextDraft.fontStyle)
      win.setAttribute('data-terminal-theme', nextDraft.terminalTheme)
      win.setAttribute('data-icon-appearance', nextDraft.iconAppearance)
      win.setAttribute('data-file-icons', nextDraft.fileIcons)
      win.setAttribute('data-sage-language', nextDraft.language)
    }
  }

  const update = (key: DevicePreferenceKey, value: string): void => {
    if (!isDevicePreferenceValue(key, value)) return
    dirty.current = true
    setDirtyState(true)
    setDraft(current => {
      if (current === null) return null
      const next = { ...current, [key]: value } as DevicePreferenceValues
      applyDraftPreview(next)
      return next
    })
  }

  const resetPreview = (): void => {
    const authoritative = draftFrom(snapshot)
    dirty.current = false
    setDirtyState(false)
    setDraft(authoritative)
    if (authoritative !== null) applyDraftPreview(authoritative)
  }

  const save = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (draft === null || snapshot.saving) return
    // The submitted values are now the candidate authority: re-arm adoption so the read-back
    // (saved → the sent values; refused → the previous authority) lands on the form.
    dirty.current = false
    setDirtyState(false)
    void controller.save(draft)
  }

  const unavailable = draft === null

  return <section className="settings-appearance" aria-labelledby="device-preferences-title">
    <header>
      <div className="settings-pane-head">
        <h2 id="device-preferences-title">{copy.settings.appearanceTitle}</h2>
        {snapshot.lastSave === 'saved' ? <span className="settings-saved-pill">✓ 已保存</span> : null}
      </div>
      <p>{copy.settings.appearanceSubtitle}</p>
      {snapshot.read.kind === 'read' ? <small className="settings-language-note" data-sage-language={snapshot.read.value.requested.language}>{snapshot.read.value.requested.language === 'en' ? 'Active locale: English' : '当前界面语言：简体中文'}</small> : null}
      {isLegacyDark(snapshot) ? <p className="settings-observed-note" role="status">当前使用的是旧版深色外观，保存后会自动切到新外观设置。</p> : null}
    </header>
    <form onSubmit={save} aria-busy={snapshot.saving}>
      <fieldset disabled={unavailable || snapshot.saving}>
        <legend>本设备设置</legend>
        <div className="appearance-style-block">
          <span className="appearance-field-label">主题风格</span>
          <div className="style-card-grid" role="radiogroup" aria-label="主题风格">
            {APPEARANCE_STYLE_CARDS.map((card) => {
              const effective = draft === null ? null : draft.theme === 'system'
                ? (snapshot.read.kind === 'read' ? snapshot.read.value.effectiveTheme : null)
                : draft.theme
              const tokens = effective === null ? null : resolveSageStyleTokens(card.value, effective)
              return <button key={card.value} type="button" role="radio"
              aria-checked={draft?.style === card.value} className={`style-card${draft?.style === card.value ? ' is-selected' : ''}`}
              disabled={unavailable || snapshot.saving}
              onClick={() => update('style', card.value)}>
              <span className="style-card-mini style-card-preview" data-preview-style={card.value} aria-hidden="true"
                hidden={tokens === null}
                style={tokens === null ? undefined : { backgroundColor: tokens.canvas, borderColor: tokens.border, borderTopColor: tokens.primary }}>
                {tokens === null ? null : <>
                  <span className="style-card-mini-rail" style={{ backgroundColor: tokens.sidebar }}>
                    <span className="style-card-mini-dot" style={{ backgroundColor: tokens.accent }} />
                    <span className="style-card-mini-bar" style={{ backgroundColor: tokens.ink }} />
                  </span>
                  <span className="style-card-mini-main">
                    <span className="style-card-mini-bar" style={{ backgroundColor: tokens.ink }} />
                    <span className="style-card-mini-input" style={{ backgroundColor: tokens.surface, borderColor: tokens.primary }} />
                    <span className="style-card-mini-foot">
                      <span className="style-card-mini-avatars">
                        <ExpertPortrait expertId="MGT-001" alias="天" size={20} styleOverride={card.value} className="style-card-mini-avatar" />
                        <ExpertPortrait expertId="AGT-001" alias="顾" size={20} styleOverride={card.value} className="style-card-mini-avatar" />
                      </span>
                      <span className="style-card-font-sample" data-preview-font={card.value} style={{ color: tokens.ink }}>Aa · 智绘</span>
                    </span>
                  </span>
                </>}
              </span>
              <span className="style-card-head">
                <span className="style-card-name">{card.label}</span>
                <span className="style-card-radio" aria-hidden="true" />
              </span>
              <span className="style-card-description">{card.description}</span>
            </button>
            })}
          </div>
        </div>
        <div className="appearance-inline-row">
          <span className="appearance-field-label">外观模式</span>
          <div className="appearance-choice-row" role="radiogroup" aria-label="外观模式">
            {APPEARANCE_THEME_OPTIONS.map((option) => <ChoiceChip key={option.value} role="radio"
              label={option.label} selected={draft?.theme === option.value}
              disabled={unavailable || snapshot.saving}
              onToggle={() => update('theme', option.value)} />)}
          </div>
        </div>
        <div className="appearance-inline-row">
          <span className="appearance-field-label">界面密度</span>
          <SegmentedControl options={APPEARANCE_DENSITY_OPTIONS} value={draft?.density ?? 'follow'}
            onChange={(value) => update('density', value)} label="界面密度" />
        </div>
        {ADVANCED_PREFERENCE_KEYS.map((key) => {
          const id = `device-preferences-${FIELD_IDS[key]}`
          return <label key={key} htmlFor={id}>
            <span>{FIELD_LABELS[key]}</span>
            <select
              id={id}
              name={key}
              value={draft?.[key] ?? ''}
              disabled={unavailable || snapshot.saving}
              onChange={event => update(key, event.currentTarget.value)}
            >
              {unavailable ? <option value="">暂不可选</option> : null}
              {DEVICE_PREFERENCE_OPTIONS[key].map(value => <option key={value} value={value}>
                {OPTION_LABELS[value] ?? value}
              </option>)}
            </select>
          </label>
        })}
        <div className="appearance-actions">
          <button type="button" className="text-button" onClick={resetPreview}
            disabled={unavailable || snapshot.saving || !dirtyState}>取消预览</button>
          <button type="submit" disabled={unavailable || snapshot.saving}>保存到本设备</button>
        </div>
      </fieldset>
    </form>
    <p role="status" aria-live="polite">{statusText(snapshot)}</p>
    {!isFeatureWired('i18n.english-pack') ? <FeatureGateNotice gateId="i18n.english-pack" variant="inline" compact /> : null}
    <details className="settings-leaves matter-admin-details" aria-label="风格矩阵说明">
      <summary>风格说明</summary>
      <p className="settings-observed-note">上方五种预置风格（商务 · 稳重、新锐 · 电光、时尚 · 编辑、舒适 · 易读、极简 · 专注）实时预览并保存，明暗由「外观模式」独立控制，其余参数组合继续独立可调。</p>
    </details>
    <section className="settings-observed-group" aria-label="文字大小与动态字号">
      <div className="settings-observed-row">
        <span className="settings-row-text">
          <strong>文字大小</strong>
          <small>
            {textScaleNote !== ''
              ? textScaleNote
              : '按 7 级动态字号阶梯同步缩放正文、标题与控件，保留行高呼吸感与不裁切布局。'}
          </small>
        </span>
        <SegmentedControl
          options={APPEARANCE_TEXT_SCALE_OPTIONS}
          value={textScale}
          disabled={settingsSnap?.saving === true}
          onChange={handleTextScaleChange}
          label="文字大小"
        />
      </div>
    </section>
    {settings !== undefined
      ? <section className="settings-observed-group" aria-label="下一步建议">
        <div className="settings-observed-row">
          <span className="settings-row-text">
            <strong>回复后生成下一步建议</strong>
            <small>
              {settingsSnap?.read.kind === 'read'
                ? '每轮完成后生成 2–3 条建议（额外使用少量模型额度），关闭后不再发起请求。'
                : '设置尚未加载，暂不可保存建议偏好。'}
            </small>
          </span>
          <input
            type="checkbox"
            className="sg-toggle-input"
            aria-label="回复后生成下一步建议"
            checked={settingsSnap?.read.kind === 'read' ? settingsSnap.read.value.general.promptSuggestions !== false : false}
            disabled={settingsSnap === undefined || settingsSnap.read.kind !== 'read' || settingsSnap.saving || settings.saveGeneral === undefined}
            onChange={(event) => {
              const checked = event.currentTarget.checked
              void settings.saveGeneral?.({ promptSuggestions: checked })
            }}
          />
        </div>
      </section>
      : null}
    {leaves !== undefined
      ? <details className="settings-leaves matter-admin-details" aria-label="技术详情：设备配置状态">
        <summary>技术详情：设备配置状态</summary>
        <ul>
          {leaves.map((leaf) => <li key={leaf.leafId} className="settings-leaf" data-leaf-state={leaf.state}>
            <strong>{leaf.title}</strong>
            <span className="settings-leaf-state">{leaf.state === 'read' ? '正常' : '待检查'}</span>
            <small>来源：{leaf.source} · {leaf.note}</small>
          </li>)}
        </ul>
      </details>
      : null}
  </section>
}

export {
  generalToggleValue,
  hydrateSessionWindowBagFromGeneral,
  readGeneralToggle,
  readPreferredSendShortcut,
  readSessionWindowBag,
  writeSessionWindowBag,
} from '../session/session-window-bag.js'

/** R17-A (wave 1): one observed page reproduced as structure. Every row carries its observed
 *  label and description verbatim; a row with no wired control answers the honest featureUnavailable state.
 *  ADR-0474 removed the 常规 toggles, so no row in this pane exposes a switch anymore; the only
 *  surviving action is the 扩展管理 → 前往扩展页 cross-page jump. */
function ObservedGroupsPane({ heading, note, groups, settings, onNavigatePage, runtimeCapabilities, activeApprovalGrants, onRevokeApprovalGrant }: {
  readonly heading: string
  readonly note: string
  readonly groups: readonly SettingsObservedGroup[]
  readonly settings?: SettingsController
  readonly onNavigatePage?: (page: '扩展' | '工作区') => void
  readonly runtimeCapabilities?: import('../client/client.js').DesktopRuntimeCapabilities
  readonly activeApprovalGrants?: readonly import('../session/session.js').DesktopApprovalGrant[]
  readonly onRevokeApprovalGrant?: (grantId: string) => Promise<import('../session/session-controls.js').SessionControlResult>
}): ReactNode {
  const [readKind, setReadKind] = useState<'pending' | 'read' | 'unavailable'>(settings === undefined ? 'unavailable' : 'pending')
  useEffect(() => {
    if (settings === undefined) return
    const unsubscribe = settings.subscribe((snapshot) => {
      setReadKind(snapshot.read.kind === 'read' ? 'read' : 'unavailable')
    })
    void settings.refresh()
    return unsubscribe
  }, [settings])
  const copy = settings === undefined
    ? note
    : readKind === 'pending'
      ? `${note}（正在加载…）`
      : readKind === 'read'
        ? note
        : `${note}（暂时没加载出来）`
  return <section className="settings-observed" aria-label={heading}>
    <header>
      <h2>{heading}</h2>
      <p>{copy}</p>
    </header>
    {groups.map((group) => <section className="settings-observed-group" key={group.group} aria-label={group.group}>
      <h3>{group.group}</h3>
      <ul>
        {group.rows.map((row) => {
          const isJumpExtension = heading === '扩展管理' && row.label === '已安装扩展'
          return <li className="settings-observed-row" key={row.label}>
            <span className="settings-row-tile" aria-hidden="true"><Icon name={group.icon} size={16} /></span>
            <span className="settings-row-text">
              <strong>{row.label}</strong>
              <small>{row.note}</small>
            </span>
            {isJumpExtension && onNavigatePage !== undefined
              ? <button type="button" className="text-button" aria-label="打开扩展页"
                onClick={() => onNavigatePage('扩展')}>去管理扩展</button>
              : null}
            <span className="settings-observed-state">
              {row.stateLabel !== undefined
                ? row.stateLabel
                : settings === undefined
                  ? DESKTOP_COPY.common.featureUnavailable
                  : isJumpExtension && onNavigatePage !== undefined
                    ? '可用'
                    : DESKTOP_COPY.common.featureUnavailable}
            </span>
          </li>
        })}
      </ul>
    </section>)}
    {heading === '安全' ? <SettingsSandboxCompanionsSection
      {...(runtimeCapabilities?.state === 'read' ? { initialState: runtimeCapabilities } : {})}
      {...(activeApprovalGrants === undefined ? {} : { activeApprovalGrants })}
      {...(onRevokeApprovalGrant === undefined ? {} : { onRevokeApprovalGrant })}
    /> : null}
  </section>
}

/** R17-A: the profile pane keeps only real facts — the identity session state and the real
 *  login/logout action. Account metering, subscription, editing and the credential buttons are
 *  named as unwired rather than reproduced with fabricated readings. */
function ProfilePane({ account, settings }: {
  readonly account: DesktopSettingsViewProps['account']
  readonly settings?: SettingsController
}): ReactNode {
  const [settingsSnap, setSettingsSnap] = useState(() => settings?.snapshot() ?? null)
  useEffect(() => {
    if (settings === undefined) return
    const unsubscribe = settings.subscribe(setSettingsSnap)
    void settings.refresh()
    return unsubscribe
  }, [settings])
  const onboarding = settingsSnap?.read.kind === 'read' ? settingsSnap.read.value.onboarding : null
  const scopeItems = onboarding === null
    ? []
    : [...onboarding.markets, ...onboarding.channels, ...onboarding.categories].filter((part) => part.trim() !== '')
  const authLabel = account === undefined
    ? '身份状态未知'
    : ({ 'signed-in': '已登录', 'signed-out': '未登录', pending: '登录中' } as const)[account.auth]
  return <section className="settings-observed settings-profile" aria-label="个人资料">
    <header>
      <h2>个人资料</h2>
      <p>查看当前登录账号和经营范围，不会显示密码或密钥。</p>
    </header>
    <section className="settings-observed-group settings-observed-card" aria-label="身份">
      <h3>当前账号</h3>
      <div className="settings-profile-row">
        <div className="settings-profile-identity">
          <span className="settings-profile-avatar" aria-hidden="true">S</span>
          <span><strong>{authLabel}</strong><small>Sage 桌面账号</small></span>
        </div>
        {account !== undefined && account.auth !== 'pending'
          ? <button type="button" className={account.auth === 'signed-in' ? 'text-button danger-button' : 'primary-button'} disabled={account.busy}
            aria-label={account.auth === 'signed-in' ? '退出登录' : '登录'}
            onClick={() => { void account.onAction(account.auth === 'signed-in' ? 'logout' : 'login') }}>
            {account.auth === 'signed-in' ? '退出登录' : '登录'}
          </button>
          : null}
        {account !== undefined && account.auth === 'pending' && account.onRefresh !== undefined
          ? <button type="button" className="text-button" disabled={account.busy}
            aria-label="重新读取身份状态" onClick={() => { void account.onRefresh?.() }}>
            重新读取身份状态
          </button>
          : null}
      </div>
    </section>
    {account !== undefined ? <CloudAccountSection auth={account.auth} busy={account.busy} /> : null}
    {scopeItems.length > 0
      ? <section className="settings-observed-group settings-observed-card" aria-label="业务范围">
        <h3>业务范围</h3>
        <p className="settings-observed-note">{scopeItems.join(' · ')}</p>
      </section>
      : null}
    <section className="settings-observed-group settings-observed-card" aria-label="订阅">
      <h3>套餐与用量</h3>
      <FeatureGateNotice gateId="billing.cloud-quota" variant="inline" />
    </section>
  </section>
}

type SettingsPane = SettingsNavPaneId

export type { SettingsPane }

/** R17-A (wave 1, QDR.P06) + SUI-09 (ADR-0589): the settings surface — 3+1 seller-semantic
 *  navigation schema covering all 15 SettingsPane keys, deep-link initialPane, and bilingual
 *  keyword filtering; default pane remains 外观与显示. */
export function DesktopSettingsView({ controller, credential, modelRoutes, routeMetrics, routing, toolsCatalog, leaves, account, settings, onBack, onNavigatePage, initialPane, diagnostics, activeSession, runtimeCapabilities, activeApprovalGrants, onRevokeApprovalGrant }: DesktopSettingsViewProps): ReactNode {
  const [pane, setPane] = useState<SettingsPane>('appearance')
  const [enterpriseOpen, setEnterpriseOpen] = useState(false)
  // Deep-link: a caller (ModelSelector → 前往模型设置) may name the opening pane; ordinary
  // navigation keeps landing on 外观与显示 because it never passes the prop.
  useEffect(() => { if (initialPane !== undefined) setPane(initialPane) }, [initialPane])
  const [query, setQuery] = useState('')
  const qTrim = query.trim().toLowerCase()
  const visible = filterSettingsPanes(query)
  const extraPage = SETTINGS_MISSING_PAGES.find((item) => item.pane === pane)
  const currentPaneLabel = SETTINGS_PANES.find((entry) => entry.pane === pane)?.label ?? '设置'
  return <div className="settings-shell">
    <SettingsNavDrawer currentLabel={currentPaneLabel}>
    <nav className="settings-nav" aria-label="设置导航">
      {onBack !== undefined
        ? <button type="button" className="text-button" aria-label="返回应用" onClick={() => onBack()}>返回应用</button>
        : null}
      <label className="settings-search">
        <span>搜索设置</span>
        <input type="search" value={query} aria-label="搜索设置" placeholder="搜索设置..."
          onChange={event => setQuery(event.currentTarget.value)} />
      </label>
      {visible.length === 0
        ? <p className="settings-nav-empty">没有匹配的设置项。<button type="button" className="text-button"
          aria-label="清空搜索" onClick={() => setQuery('')}>清空搜索</button></p>
        : SETTINGS_NAV_GROUPS.map((group) => {
          const items = visible.filter((entry) => entry.group === group)
          if (items.length === 0) return null
          const list = <ul>
              {items.map((entry) => <li key={entry.pane}>
                <button type="button" className="text-button" aria-current={pane === entry.pane ? 'page' : undefined}
                  aria-label={`设置项 ${entry.label}`} onClick={() => setPane(entry.pane)}>{entry.label}</button>
              </li>)}
            </ul>
          return SETTINGS_FOLDED_GROUPS.has(group)
            ? <details className="settings-nav-group settings-nav-fold" key={group}
              open={enterpriseOpen || qTrim !== '' || pane.startsWith('enterprise-')}
              onToggle={(event) => setEnterpriseOpen(event.currentTarget.open)}>
              <summary className="settings-nav-group-label">{group}<small>即将支持</small></summary>
              {list}
            </details>
            : <div className="settings-nav-group" key={group}>
              <p className="settings-nav-group-label">{group}</p>
              {list}
            </div>
        })}
    </nav>
    </SettingsNavDrawer>
    <div className="settings-pane">
      {pane === 'appearance'
        ? <AppearancePane {...(controller === undefined ? {} : { controller })} {...(leaves === undefined ? {} : { leaves })} {...(settings === undefined ? {} : { settings })} />
        : pane === 'profile'
          ? <ProfilePane account={account} {...(settings === undefined ? {} : { settings })} />
          : pane === 'shortcuts'
            ? <ShortcutsPane {...(settings === undefined ? {} : { settings })} />
            : pane === 'models'
              ? <ModelsPane
                  {...(credential === undefined ? {} : { credential })}
                  {...(modelRoutes === undefined ? {} : { modelRoutes })}
                  {...(routeMetrics === undefined ? {} : { routeMetrics })}
                  {...(routing === undefined ? {} : { routing })} />
              : pane === 'notifications'
                ? <NotificationsPane {...(settings === undefined ? {} : { settings })} />
                : pane === 'memory'
                  ? <MemoryPane />
                  : pane === 'tools'
                    ? <ToolsCatalogPane {...(toolsCatalog === undefined ? {} : { toolsCatalog })} />
              : pane === 'enterprise-members'
                ? <EnterprisePane id="members" />
                : pane === 'enterprise-quota'
                  ? <EnterprisePane id="quota" />
                  : pane === 'enterprise-policy'
                    ? <EnterprisePane id="policy" />
                    : pane === 'enterprise-offboarding'
                      ? <EnterprisePane id="offboarding" />
                      : pane === 'about'
                        ? <AboutPane {...(diagnostics === undefined ? {} : { diagnostics })} />
                        : pane === 'diagnostics'
                          ? <DiagnosticsPane {...(diagnostics === undefined ? {} : { diagnostics })} {...(activeSession === undefined ? {} : { activeSession })} />
                          : extraPage !== undefined
                            ? <ObservedGroupsPane heading={extraPage.title} groups={extraPage.groups}
                              {...(settings === undefined ? {} : { settings })}
                              {...(onNavigatePage === undefined ? {} : { onNavigatePage })}
                              {...(runtimeCapabilities === undefined ? {} : { runtimeCapabilities })}
                              {...(activeApprovalGrants === undefined ? {} : { activeApprovalGrants })}
                              {...(onRevokeApprovalGrant === undefined ? {} : { onRevokeApprovalGrant })}
                              note={extraPage.note} />
                            : <section className="settings-pane" aria-label={DESKTOP_COPY.common.featureUnavailable}><p>{DESKTOP_COPY.common.featureUnavailable}</p></section>}
    </div>
  </div>
}

/** Frame 79. Diagnostics already has a real read behind it (`readoutDiagnostics`); this pane
 *  surfaces those values and the route into the run monitor instead of inventing a copy action. */
function DiagnosticsPane({ diagnostics, activeSession }: {
  readonly diagnostics?: DesktopReadoutDiagnostics
  readonly activeSession?: DiagnosticsTrajectoryInput | null
}): ReactNode {
  return <section className="settings-pane" aria-label={DESKTOP_COPY.settings.diagnosticsTitle}>
    <h1>{DESKTOP_COPY.settings.diagnosticsTitle}</h1>
    <p className="page-note">{DESKTOP_COPY.settings.diagnosticsSubtitle}</p>
    <DiagnosticsExportSection {...(activeSession === undefined ? {} : { activeSession })} />
    {/* ADR-0491 D5: runtime identifiers are support detail, not the first thing on the pane. */}
    <details className="settings-observed-group">
      <summary>技术详情：运行环境</summary>
      <ul className="workspace-list" aria-label="诊断读数">
        <li className="matter-row partition-row"><div className="partition-row-main"><strong>内核版本</strong><small>{diagnostics?.harnessVersion ?? '未读到'}</small></div></li>
        <li className="matter-row partition-row"><div className="partition-row-main"><strong>配置版本</strong><small>{diagnostics?.profileGeneration ?? '未读到'}</small></div></li>
        <li className="matter-row partition-row"><div className="partition-row-main"><strong>清单校验</strong><small>{diagnostics?.manifestSha256Short ?? '未读到'}</small></div></li>
      </ul>
    </details>
    <RecentRefusalsSection />
  </section>
}

/** B5: the product's own identity pane. Every row is a fact main can prove — the shell version,
 *  the packaged build stamp (or an honest "开发构建" when no stamp exists), and the data root.
 *  The signing lines say exactly what the artifact is: channel, mode, notarization. */
function AboutPane({ diagnostics }: {
  readonly diagnostics?: DesktopReadoutDiagnostics
}): ReactNode {
  const copy = useDesktopCopy()
  const build = diagnostics?.build ?? null
  const buildLabel = build === null
    ? (diagnostics === undefined ? '未读到' : '开发构建')
    : build.distribution === 'internal'
      ? (build.trialBuild ? '内测试用版' : PRODUCT_CLAIMS.internalChannel)
      : build.distribution === 'release'
        ? PRODUCT_CLAIMS.releaseChannel
        : build.distribution
  const signingLabel = build === null
    ? null
    : build.notarized
      ? (build.signingMode === 'developer-id' ? PRODUCT_CLAIMS.notarizedDisclosure : '已公证')
      : build.signingMode === 'local-self-signed'
        ? PRODUCT_CLAIMS.signingDisclosure
        : build.signingMode === 'developer-id'
          ? PRODUCT_CLAIMS.developerIdDisclosure
          : build.signingMode
  return <section className="settings-pane" aria-label={DESKTOP_COPY.settings.aboutTitle}>
    <h1>{copy.settings.aboutTitle}</h1>
    <p className="page-note">{copy.settings.aboutSubtitle}</p>
    <ul className="workspace-list" aria-label="版本信息">
      <li className="matter-row partition-row"><div className="partition-row-main"><strong>版本</strong><small>{diagnostics?.appVersion ?? '未读到'}</small></div></li>
      <li className="matter-row partition-row"><div className="partition-row-main"><strong>构建</strong><small>{buildLabel}</small></div></li>
      {signingLabel === null ? null : (
        <li className="matter-row partition-row"><div className="partition-row-main"><strong>签名</strong><small>{signingLabel}</small></div></li>
      )}
      <li className="matter-row partition-row"><div className="partition-row-main"><strong>数据位置</strong><small>{diagnostics?.dataRoot || '未读到'}</small></div></li>
    </ul>
    {build !== null && !build.notarized ? (
      <p className="page-note">{build.distribution === 'internal'
        ? `这是内测构建：${PRODUCT_CLAIMS.gatekeeperWarning}按 DMG 窗口里的说明操作即可。`
        : `${PRODUCT_CLAIMS.gatekeeperWarning}${PRODUCT_CLAIMS.gatekeeperReason}`}</p>
    ) : null}
    <SettingsUpdaterSection updater={diagnostics?.updater} />
  </section>
}
