import { resolveEffectiveDensity, SAGE_TEXT_SCALES, type SageTextScale } from '../appservice/contracts.js'
import type { Page } from '../product/app/desktop/desktop-home-content.js'
import { H1_SCENARIO_IDS, type H1ScenarioId } from './harness-scenario-presets-h1.js'
import { H2_SCENARIO_DEFAULT_PAGE, H2_SCENARIO_IDS, type H2ScenarioId } from './harness-scenario-presets-h2.js'
import { M2_SCENARIO_DEFAULT_PAGE, M2_SCENARIO_IDS, type M2ScenarioId } from './harness-scenario-presets-m2.js'
import { M3_SCENARIO_DEFAULT_PAGE, M3_SCENARIO_IDS, type M3ScenarioId } from './harness-scenario-presets-m3.js'
import { M4_SCENARIO_DEFAULT_PAGE, M4_SCENARIO_IDS, type M4ScenarioId } from './harness-scenario-presets-m4.js'
import { M5_SCENARIO_DEFAULT_PAGE, M5_SCENARIO_IDS, type M5ScenarioId } from './harness-scenario-presets-m5.js'
import { M61_SCENARIO_DEFAULT_PAGE, M61_SCENARIO_IDS, type M61ScenarioId } from './harness-scenario-presets-m61.js'
import { U3_SCENARIO_DEFAULT_PAGE, U3_SCENARIO_IDS, type U3ScenarioId } from './harness-scenario-presets-u3.js'
import { D85_SCENARIO_DEFAULT_PAGE, D85_SCENARIO_IDS, type D85ScenarioId } from './harness-scenario-presets-d85.js'

declare const __SAGE_HARNESS_LOCK_OFFLINE__: boolean | undefined

export const HARNESS_OFFLINE_LOCKED: boolean = typeof __SAGE_HARNESS_LOCK_OFFLINE__ !== 'undefined' && __SAGE_HARNESS_LOCK_OFFLINE__ === true

export type HarnessMode = 'fixture' | 'live'

export type HarnessThemeStyle =
  | 'fashion-editorial'
  | 'sage'
  | 'sharp-electric'
  | 'comfortable-legible'
  | 'minimal-focus'

export type HarnessColorMode = 'light' | 'dark'

export type HarnessViewportPreset =
  | 'full'
  | '1440x900'
  | '1024x900'
  | '800x900'
  | '1280x840'
  | '1024x840'
  | '800x840'

export type HarnessHudState = 'open' | 'hidden'

export type HarnessOverlayMode = 'off' | 'onion' | 'diff'

export type HarnessOverlayOpacity = 25 | 50 | 75

export type HarnessStageMode = '' | 'companion-browser' | 'parallel-subruns' | 'artifact'
import type { HarnessD4Scene } from './harness-d4-scenarios.js'

export const HARNESS_OVERLAY_OPACITIES: readonly HarnessOverlayOpacity[] = [25, 50, 75]

export type HarnessScenarioId =
  | 'streaming-chat'
  | 'action-dock-approval'
  | 'a05-quote-low-balance'
  | 'a08b-link-fuse-fallback'
  | 'a08c-missing-spend-roi-fuse'
  | 'a08d-market-insights-evidence'
  | 's23-content-review-partial'
  | 'a20c-store-access-plan'
  | 's83-honest-errors'
  | '83b-first-day-empty'
  | H1ScenarioId
  | H2ScenarioId
  | M2ScenarioId
  | M3ScenarioId
  | M4ScenarioId
  | M5ScenarioId
  | M61ScenarioId
  | U3ScenarioId
  | D85ScenarioId

export interface HarnessUrlState {
  readonly mode: HarnessMode
  readonly apiOrigin: string
  readonly theme: HarnessThemeStyle
  readonly colorMode: HarnessColorMode
  readonly scale: SageTextScale
  readonly viewport: HarnessViewportPreset
  readonly page: Page
  readonly scenario: HarnessScenarioId
  readonly hud: HarnessHudState
  readonly embedded: boolean
  readonly overlay: HarnessOverlayMode
  readonly opacity: HarnessOverlayOpacity
  readonly refScreen: string
  readonly stageMode?: HarnessStageMode
  readonly d4Scene?: HarnessD4Scene
}

export const HARNESS_THEMES: ReadonlyArray<{ readonly id: HarnessThemeStyle; readonly label: string }> = [
  { id: 'fashion-editorial', label: '时尚 · 编辑' },
  { id: 'sage', label: '标准 · 稳重' },
  { id: 'sharp-electric', label: '新锐 · 电光' },
  { id: 'comfortable-legible', label: '舒适 · 易读' },
  { id: 'minimal-focus', label: '极简 · 专注' },
]

export const HARNESS_SCALE_OPTIONS: ReadonlyArray<{ readonly id: SageTextScale; readonly label: string }> = [
  { id: 'compact', label: '紧凑' },
  { id: 'standard', label: '标准' },
  { id: 'large', label: '大号' },
  { id: 'x-large', label: '超大' },
]

export const HARNESS_VIEWPORTS: ReadonlyArray<{
  readonly id: HarnessViewportPreset
  readonly label: string
  readonly width: number | null
  readonly height: number | null
}> = [
  { id: 'full', label: '全宽', width: null, height: null },
  { id: '1440x900', label: '1440×900', width: 1440, height: 900 },
  { id: '1024x900', label: '1024×900', width: 1024, height: 900 },
  { id: '800x900', label: '800×900', width: 800, height: 900 },
]

const LEGACY_VIEWPORT_SPECS: Readonly<Partial<Record<HarnessViewportPreset, { readonly id: HarnessViewportPreset; readonly label: string; readonly width: number; readonly height: number }>>> = {
  '1280x840': { id: '1280x840', label: '1280×840', width: 1280, height: 840 },
  '1024x840': { id: '1024x840', label: '1024×840', width: 1024, height: 840 },
  '800x840': { id: '800x840', label: '800×840', width: 800, height: 840 },
}

export function resolveHarnessViewportSpec(preset: HarnessViewportPreset): { readonly id: HarnessViewportPreset; readonly label: string; readonly width: number | null; readonly height: number | null } {
  return HARNESS_VIEWPORTS.find((item) => item.id === preset) ?? LEGACY_VIEWPORT_SPECS[preset] ?? HARNESS_VIEWPORTS[0]!
}

const LEGACY_VIEWPORT_IDS = new Set<string>(['1280x840', '1024x840', '800x840'])

export const HARNESS_PAGES: readonly Page[] = [
  '新任务',
  '收件',
  '进行中',
  '成果',
  '全部任务',
  '工作流',
  '工作区',
  '专家',
  '知识中心',
  '自动化',
  '扩展',
  '通知中心',
  '用量与账单',
  '账号与设置',
  '编排视图',
]

export const HARNESS_SCENARIO_IDS: readonly HarnessScenarioId[] = [
  'streaming-chat',
  'action-dock-approval',
  'a05-quote-low-balance',
  'a08b-link-fuse-fallback',
  'a08c-missing-spend-roi-fuse',
  'a08d-market-insights-evidence',
  's23-content-review-partial',
  'a20c-store-access-plan',
  's83-honest-errors',
  '83b-first-day-empty',
  ...H1_SCENARIO_IDS,
  ...H2_SCENARIO_IDS,
  ...M2_SCENARIO_IDS,
  ...M3_SCENARIO_IDS,
  ...M4_SCENARIO_IDS,
  ...M5_SCENARIO_IDS,
  ...M61_SCENARIO_IDS,
  ...U3_SCENARIO_IDS,
  ...D85_SCENARIO_IDS,
]

const SCENARIO_DEFAULT_PAGE: Readonly<Partial<Record<HarnessScenarioId, Page>>> = {
  'a20c-store-access-plan': '扩展',
  'a17-a18-connectors-4states': '扩展',
  '39b-external-kb-6layer': '知识中心',
  '56-58-automation-3way': '自动化',
  '81-enterprise-offboarding': '账号与设置',
  ...H2_SCENARIO_DEFAULT_PAGE,
  ...M2_SCENARIO_DEFAULT_PAGE,
  ...M3_SCENARIO_DEFAULT_PAGE,
  ...M4_SCENARIO_DEFAULT_PAGE,
  ...M5_SCENARIO_DEFAULT_PAGE,
  ...M61_SCENARIO_DEFAULT_PAGE,
  ...U3_SCENARIO_DEFAULT_PAGE,
  ...D85_SCENARIO_DEFAULT_PAGE,
}

export const DEFAULT_HARNESS_URL_STATE: HarnessUrlState = {
  mode: 'fixture',
  apiOrigin: '',
  theme: 'fashion-editorial',
  colorMode: 'light',
  scale: 'standard',
  viewport: 'full',
  page: '新任务',
  scenario: 'streaming-chat',
  hud: 'open',
  embedded: false,
  overlay: 'off',
  opacity: 50,
  refScreen: '',
  stageMode: '',
  d4Scene: '',
}

const THEME_SET = new Set<string>(HARNESS_THEMES.map((item) => item.id))
const SCALE_SET = new Set<string>(SAGE_TEXT_SCALES)
const VIEWPORT_SET = new Set<string>(HARNESS_VIEWPORTS.map((item) => item.id))
const PAGE_SET = new Set<string>(HARNESS_PAGES)
const SCENARIO_SET = new Set<string>(HARNESS_SCENARIO_IDS)

function sanitizeApiOrigin(raw: string | null): string {
  if (raw === null || raw.trim() === '') return ''
  try {
    const parsed = new URL(raw.trim())
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
      || (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost' && parsed.hostname !== '[::1]')) {
      return ''
    }
    return parsed.origin
  } catch {
    return ''
  }
}

export function readHarnessUrlState(search: string): HarnessUrlState {
  const params = new URLSearchParams(search)
  const modeRaw = params.get('mode')
  const themeRaw = params.get('theme')
  const colorRaw = params.get('colorMode')
  const scaleRaw = params.get('scale')
  const viewportRaw = params.get('viewport')
  const pageRaw = params.get('page')
  const scenarioRaw = params.get('scenario')
  const hudRaw = params.get('hud')
  const embeddedRaw = params.get('embedded')
  const overlayRaw = params.get('overlay')
  const opacityRaw = params.get('opacity')
  const refScreenRaw = params.get('refScreen')
  const stageModeRaw = params.get('stageMode')
  const stageMode: HarnessStageMode = stageModeRaw === 'companion-browser' || stageModeRaw === 'parallel-subruns' || stageModeRaw === 'artifact'
    ? stageModeRaw
    : (scenarioRaw === 'd85-101b-narrow-1024-dual-stage' ? 'companion-browser' : '')
  const d4Raw = params.get('d4Scene')
  const d4Scene: HarnessD4Scene = d4Raw === 'a08g' || d4Raw === 'a08h'
    ? d4Raw
    : (scenarioRaw === 'a08g' || scenarioRaw === 'a08g-multimodal-stage'
      ? 'a08g'
      : (scenarioRaw === 'a08h' || scenarioRaw === 'a08h-visual-clarify-draft' ? 'a08h' : ''))

  const overlay: HarnessOverlayMode = overlayRaw === 'onion' || overlayRaw === 'diff' ? overlayRaw : 'off'
  const opacityNum = opacityRaw === null ? Number.NaN : Number(opacityRaw)
  const opacity: HarnessOverlayOpacity = opacityNum === 25 || opacityNum === 50 || opacityNum === 75 ? opacityNum : 50
  const refScreen = refScreenRaw !== null && /^[0-9A-Za-z_-]{1,40}$/u.test(refScreenRaw.trim())
    ? refScreenRaw.trim()
    : ''

  const scenario: HarnessScenarioId = scenarioRaw !== null && SCENARIO_SET.has(scenarioRaw)
    ? (scenarioRaw as HarnessScenarioId)
    : DEFAULT_HARNESS_URL_STATE.scenario

  return {
    mode: !HARNESS_OFFLINE_LOCKED && modeRaw === 'live' ? 'live' : 'fixture',
    apiOrigin: HARNESS_OFFLINE_LOCKED ? '' : sanitizeApiOrigin(params.get('apiOrigin')),
    theme: themeRaw !== null && THEME_SET.has(themeRaw)
      ? (themeRaw as HarnessThemeStyle)
      : DEFAULT_HARNESS_URL_STATE.theme,
    colorMode: colorRaw === 'dark' ? 'dark' : 'light',
    scale: scaleRaw !== null && SCALE_SET.has(scaleRaw)
      ? (scaleRaw as SageTextScale)
      : DEFAULT_HARNESS_URL_STATE.scale,
    viewport: viewportRaw !== null && (VIEWPORT_SET.has(viewportRaw) || LEGACY_VIEWPORT_IDS.has(viewportRaw))
      ? (viewportRaw as HarnessViewportPreset)
      : DEFAULT_HARNESS_URL_STATE.viewport,
    page: pageRaw !== null && PAGE_SET.has(pageRaw)
      ? (pageRaw as Page)
      : (SCENARIO_DEFAULT_PAGE[scenario] ?? DEFAULT_HARNESS_URL_STATE.page),
    scenario,
    hud: hudRaw === 'hidden' ? 'hidden' : 'open',
    embedded: embeddedRaw === '1' || embeddedRaw === 'true',
    overlay,
    opacity,
    refScreen,
    stageMode,
    d4Scene,
  }
}

export function serializeHarnessUrlState(state: HarnessUrlState, baseHref: string): string {
  const url = new URL(baseHref)
  const params = new URLSearchParams()
  if (!HARNESS_OFFLINE_LOCKED && state.mode !== DEFAULT_HARNESS_URL_STATE.mode) params.set('mode', state.mode)
  if (!HARNESS_OFFLINE_LOCKED && state.apiOrigin !== '') params.set('apiOrigin', state.apiOrigin)
  params.set('theme', state.theme)
  params.set('colorMode', state.colorMode)
  params.set('scale', state.scale)
  if (state.viewport !== DEFAULT_HARNESS_URL_STATE.viewport) params.set('viewport', state.viewport)
  if (state.page !== DEFAULT_HARNESS_URL_STATE.page) params.set('page', state.page)
  if (state.scenario !== DEFAULT_HARNESS_URL_STATE.scenario) params.set('scenario', state.scenario)
  if (state.hud !== DEFAULT_HARNESS_URL_STATE.hud) params.set('hud', state.hud)
  if (state.embedded) params.set('embedded', '1')
  if (state.overlay !== DEFAULT_HARNESS_URL_STATE.overlay) params.set('overlay', state.overlay)
  if (state.opacity !== DEFAULT_HARNESS_URL_STATE.opacity) params.set('opacity', String(state.opacity))
  if (state.refScreen !== DEFAULT_HARNESS_URL_STATE.refScreen) params.set('refScreen', state.refScreen)
  if (state.stageMode !== undefined && state.stageMode !== '') params.set('stageMode', state.stageMode)
  if (state.d4Scene !== undefined && state.d4Scene !== '') params.set('d4Scene', state.d4Scene)
  url.search = params.toString()
  return url.toString()
}

export function syncHarnessUrlState(state: HarnessUrlState): void {
  if (typeof window === 'undefined' || typeof window.history?.replaceState !== 'function') return
  const next = serializeHarnessUrlState(state, window.location.href)
  if (next !== window.location.href) {
    window.history.replaceState(null, '', next)
  }
}

export function applyHarnessDocumentAttrs(
  root: { setAttribute(name: string, value: string): void } | null,
  state: HarnessUrlState,
): void {
  if (root === null) return
  root.setAttribute('data-sage-style', state.theme)
  root.setAttribute('data-sage-theme-requested', state.colorMode)
  root.setAttribute('data-sage-theme-effective', state.colorMode)
  root.setAttribute('data-sage-text-scale', state.scale)
  root.setAttribute('data-sage-density', resolveEffectiveDensity('follow', state.theme))
}
