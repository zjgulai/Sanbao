import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'

import { SAGE_TEXT_SCALES, resolveEffectiveDensity, type SageTextScale } from '../../../../appservice/contracts.js'
import { SegmentedControl } from '../ui/choice-controls.js'
import type { DesktopSettingsLeaf } from '../client/client.js'
import {
  DEVICE_PREFERENCE_KEYS,
  DEVICE_PREFERENCE_OPTIONS,
  DEVICE_PREFERENCE_OPTION_LABELS,
  createDevicePreferencesController,
  isDevicePreferenceValue,
  type DevicePreferenceKey,
  type DevicePreferenceValues,
  type DevicePreferencesController,
  type DevicePreferencesControllerSnapshot,
} from './device-preferences.js'
import type { SettingsController } from './settings-controller.js'
import { FeatureGateNotice } from '../ui/feature-gate-banner.js'
import { isFeatureWired } from '../../../feature-gate.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { hydrateSessionWindowBagFromGeneral, readSessionWindowBag, writeSessionWindowBag } from '../session/session-window-bag.js'
import { AppearanceLivePreview } from './appearance-live-preview.js'
import { APPEARANCE_STYLE_CARDS, ThemePreviewCards } from './theme-preview-cards.js'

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
  return requested.style === 'dark' ? { ...requested, style: 'sage', theme: 'dark' } : { ...requested }
}

function isLegacyDark(snapshot: DevicePreferencesControllerSnapshot): boolean {
  return snapshot.read.kind === 'read' && snapshot.read.value.requested.style === 'dark'
}

function statusText(snapshot: DevicePreferencesControllerSnapshot, unavailableNote: string): string {
  if (snapshot.saving) return '正在保存，完成后立即生效。'
  if (snapshot.lastSave === 'refused') {
    return snapshot.read.kind === 'read'
      ? '没保存成功，已恢复之前的设置。'
      : '没保存成功，请重试。'
  }
  if (snapshot.read.kind !== 'read') return unavailableNote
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
export function AppearancePane({ controller: suppliedController, leaves, settings, unavailableNote }: {
  readonly controller?: DevicePreferencesController
  readonly leaves?: readonly DesktopSettingsLeaf[]
  readonly settings?: SettingsController
  readonly unavailableNote: string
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
  const dirty = useRef(false)
  const [dirtyState, setDirtyState] = useState(false)
  const [switchToast, setSwitchToast] = useState<{ readonly label: string; readonly prevStyle: DevicePreferenceValues['style'] } | null>(null)
  const [reducedMotion, setReducedMotion] = useState(() => readSessionWindowBag().reducedMotion === true)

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
    if (key === 'style' && draft !== null && draft.style !== value) {
      const styleLabel = APPEARANCE_STYLE_CARDS.find((c) => c.value === value)?.label ?? value
      setSwitchToast({ label: styleLabel, prevStyle: draft.style })
    }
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
    dirty.current = false
    setDirtyState(false)
    void controller.save(draft)
  }

  const unavailable = draft === null
  const effectiveTheme = draft === null
    ? null
    : draft.theme === 'system'
      ? (snapshot.read.kind === 'read' ? snapshot.read.value.effectiveTheme : null)
      : draft.theme

  return <section className="settings-appearance" aria-labelledby="device-preferences-title">
    <header>
      <div className="settings-pane-head">
        <h2 id="device-preferences-title">{copy.settings.appearanceTitle}</h2>
        {snapshot.lastSave === 'saved' ? <span className="settings-saved-pill">✓ 已保存</span> : null}
      </div>
      <p>{copy.settings.appearanceSubtitle}</p>
      {snapshot.read.kind === 'read' ? <small className="settings-language-note" data-sage-language={snapshot.read.value.requested.language}>{snapshot.read.value.requested.language === 'en' ? 'Active locale: English' : '当前界面语言：简体中文（完整支持）'}</small> : null}
      {isLegacyDark(snapshot) ? <p className="settings-observed-note" role="status">当前使用的是旧版深色外观，保存后会自动切到新外观设置。</p> : null}
    </header>
    {switchToast !== null ? (
      <div className="settings-switch-toast" role="status" aria-live="polite">
        <span>{`已切换至「${switchToast.label}」，所有页面立即生效`}</span>
        <button type="button" className="text-button" onClick={() => {
          const prev = switchToast.prevStyle
          setSwitchToast(null)
          dirty.current = true
          setDirtyState(true)
          setDraft((current) => {
            if (current === null) return null
            const next = { ...current, style: prev }
            applyDraftPreview(next)
            return next
          })
        }}>撤销</button>
      </div>
    ) : null}
    <form onSubmit={save} aria-busy={snapshot.saving}>
      <fieldset disabled={unavailable || snapshot.saving}>
        <legend>本设备设置</legend>
        <div className="appearance-style-block settings-group-block">
          <span className="settings-group-eyebrow appearance-field-label">主题风格</span>
          <ThemePreviewCards
            selectedStyle={draft?.style}
            effectiveTheme={effectiveTheme}
            disabled={unavailable || snapshot.saving}
            onSelect={(style) => update('style', style)}
          />
        </div>
        {draft !== null && effectiveTheme !== null
          ? <AppearanceLivePreview style={draft.style} effectiveTheme={effectiveTheme} />
          : null}
        <div className="settings-group-block">
          <span className="settings-group-eyebrow">基础外观</span>
          <div className="settings-grouped-card">
            <div className="appearance-inline-row">
              <span className="appearance-field-label">外观模式</span>
              <SegmentedControl
                options={APPEARANCE_THEME_OPTIONS}
                value={draft?.theme ?? 'system'}
                disabled={unavailable || snapshot.saving}
                roleMode="radiogroup"
                onChange={(value) => update('theme', value)}
                label="外观模式"
              />
            </div>
            <div className="appearance-inline-row">
              <span className="appearance-field-label">界面密度</span>
              <SegmentedControl
                options={APPEARANCE_DENSITY_OPTIONS}
                value={draft?.density ?? 'follow'}
                disabled={unavailable || snapshot.saving}
                onChange={(value) => update('density', value)}
                label="界面密度"
              />
            </div>
          </div>
        </div>
        <div className="settings-group-block">
          <span className="settings-group-eyebrow">语言、字体与显示</span>
          <div className="settings-grouped-card">
            {ADVANCED_PREFERENCE_KEYS.map((key) => {
              const id = `device-preferences-${FIELD_IDS[key]}`
              if (key === 'language' && !isFeatureWired('i18n.english-pack')) {
                return <label key={key} htmlFor={id} className="settings-appearance-select-row">
                  <span>{FIELD_LABELS[key]}</span>
                  <select
                    key={unavailable ? 'lang-unavailable' : 'lang-zh'}
                    id={id}
                    name={key}
                    className="settings-field-well"
                    defaultValue={unavailable ? '' : 'zh'}
                    disabled
                    aria-disabled="true"
                  >
                    {unavailable ? <option value="">暂不可选</option> : null}
                    <option value="zh">跟随系统（简体中文）</option>
                    <option value="en" disabled>English (US)（暂未支持）</option>
                    <option value="de" disabled>Deutsch（暂未支持）</option>
                  </select>
                </label>
              }
              return <label key={key} htmlFor={id} className="settings-appearance-select-row">
                <span>{FIELD_LABELS[key]}</span>
                <select
                  id={id}
                  name={key}
                  className="settings-field-well"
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
            <label htmlFor="device-preferences-reduced-motion" className="settings-appearance-select-row">
              <span>减少动态效果</span>
              <input
                id="device-preferences-reduced-motion"
                type="checkbox"
                className="sg-toggle-input"
                aria-label="减少动态效果"
                checked={reducedMotion}
                onChange={(event) => {
                  const checked = event.currentTarget.checked
                  setReducedMotion(checked)
                  writeSessionWindowBag({ reducedMotion: checked })
                }}
              />
            </label>
          </div>
        </div>
        <div className="appearance-actions">
          <button type="button" className="text-button" onClick={resetPreview}
            disabled={unavailable || snapshot.saving || !dirtyState}>取消预览</button>
          <button type="submit" disabled={unavailable || snapshot.saving}>保存到本设备</button>
        </div>
      </fieldset>
    </form>
    <p role="status" aria-live="polite">{statusText(snapshot, unavailableNote)}</p>
    {!isFeatureWired('i18n.english-pack') ? <FeatureGateNotice gateId="i18n.english-pack" variant="inline" compact /> : null}
    <details className="settings-leaves matter-admin-details" aria-label="风格矩阵说明">
      <summary>风格说明</summary>
      <p className="settings-observed-note">上方五种预置风格（商务 · 稳重、时尚 · 编辑、新锐 · 电光、舒适 · 易读、极简 · 专注）实时预览并保存，明暗由「外观模式」独立控制，其余参数组合继续独立可调。</p>
    </details>
    <div className="settings-group-block">
      <span className="settings-group-eyebrow">阅读与建议偏好</span>
      <div className="settings-grouped-card">
        <section className="settings-grouped-row" aria-label="文字大小与动态字号">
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
          ? <section className="settings-grouped-row" aria-label="下一步建议">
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
      </div>
    </div>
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
