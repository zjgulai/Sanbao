/**
 * Sage-owned semantic theme tokens.
 *
 * Literal palette values live here so renderer styles can consume semantic CSS variables without
 * creating a second palette. The `unknown` selector is intentionally only a visual fallback: it
 * follows the browser's system color-scheme media query without changing the authoritative
 * `data-sage-theme-effective="unknown"` observation.
 */

import { SAGE_APPROVED_PAINTS } from './theme-paints.js'

export const SAGE_THEME_TOKEN_NAMES = Object.freeze([
  'canvas',
  'sidebar',
  'surface',
  'raised',
  'overlay',
  'bubble',
  'highlight',
  'ink',
  'muted',
  'faint',
  'quaternary',
  'divider',
  'divider-hairline',
  'border',
  'border-tertiary',
  'brand-border',
  'brand',
  'focus',
  'success',
  'warning',
  'danger',
  'success-soft',
  'warning-soft',
  'danger-soft',
  'action',
  'action-hover',
  'action-pressed',
  'action-text',
  'brand-action',
  'brand-action-hover',
  'tag-text',
  'disabled',
  'disabled-text',
  // ADR-0440 / B7-3: the second saturated colour the style matrix uses (new-acid for 新锐,
  // orange-red for 极简). It exists so a style does not overload `brand` with two different jobs:
  // 极简 keeps `brand` black for controls and still needs one signal colour for badges.
  'accent',
  'primary',
  'primary-text',
  'unread',
  'unread-text',
  'attachment',
  'link',
  'field-border',
  'canvas-tertiary',
  's4',
  's4-border',
  'brand-soft',
  'skeleton-peak',
  'seal-ink',
  'd1',
  'd1-soft',
  'd2',
  'd2-soft',
  'd3',
  'd3-soft',
  'd4',
  'd4-soft',
  'd5',
  'd5-soft',
  'd6',
  'd6-soft',
  'radius',
  'shadow',
  'shadow-card',
  'scrim',
  'scrim-drawer',
  'spacing',
  'motion',
] as const)

export type SageThemeTokenName = (typeof SAGE_THEME_TOKEN_NAMES)[number]
export type SageResolvedTheme = 'light' | 'dark'
export type SageThemeTokens = Readonly<Record<SageThemeTokenName, string>>

// Figma 最终版（2026-11-06，锁定版本 2418744910092471861）实测调色板：颜色值逐节点取自
// figma.json 的 fills/strokes/text 样本（.scratch/figma-sync/palette-extract.json）。
// 语义角色：ink/muted/faint = 正文三级文字；#edf2f8 = 内容卡与选中面；#ebf1f8 = 选项 chip 与
// 徽标底；#dce5ee = 卡片/输入框描边；#eaf0f5 = 1px 发丝线；action = 实心品牌主按钮（白字）。
const LIGHT_THEME_TOKENS: SageThemeTokens = Object.freeze({
  canvas: '#ffffff',
  sidebar: '#f4f6f9',
  surface: '#ffffff',
  raised: '#eef2f7',
  overlay: '#e5ebf3',
  bubble: '#f4f6f9',
  highlight: '#0f151c',
  ink: '#0f151c',
  muted: '#424e5c',
  faint: '#5a6675',
  quaternary: '#b9c5d1',
  divider: '#d5dde7',
  'divider-hairline': '#eaf0f5',
  border: '#d5dde7',
  'border-tertiary': '#e6ebf2',
  'brand-border': '#396397',
  brand: '#396397',
  focus: '#0f151c',
  success: '#1f7a54',
  warning: '#b46914',
  danger: '#b53d24',
  'success-soft': '#edf6f1',
  'warning-soft': '#fbf4e9',
  'danger-soft': '#faeded',
  action: '#e5ebf3',
  'action-hover': '#d5dde7',
  'action-pressed': '#c5d1df',
  'action-text': '#0f151c',
  'brand-action': '#0f151c',
  'brand-action-hover': '#2d517d',
  'tag-text': '#396397',
  disabled: '#eef2f7',
  'disabled-text': '#5a6675',
  accent: '#396397',
  primary: '#396397',
  'primary-text': '#ffffff',
  unread: '#c8102e',
  'unread-text': '#ffffff',
  attachment: '#e5ebf3',
  link: '#0f151c',
  'field-border': '#0f151c',
  'canvas-tertiary': '#5a6675',
  s4: '#ffffff',
  's4-border': '#ccd6e2',
  'brand-soft': '#e8eff8',
  'skeleton-peak': '#f6f8fb',
  'seal-ink': '#ffffff',
  d1: '#b85a3a',
  'd1-soft': '#f7ebe5',
  d2: '#2d6a5b',
  'd2-soft': '#e9f3f0',
  d3: '#8a5a28',
  'd3-soft': '#f7efe6',
  d4: '#35597a',
  'd4-soft': '#ecf1f6',
  d5: '#7a3e54',
  'd5-soft': '#f6ecf0',
  d6: '#4a5559',
  'd6-soft': '#eef1f2',
  radius: '14px',
  shadow: '0 8px 24px rgba(22, 40, 60, 0.06)',
  'shadow-card': '0 1px 2px rgba(15, 21, 28, 0.04)',
  scrim: 'rgba(24, 20, 16, 0.48)',
  'scrim-drawer': 'rgba(24, 20, 16, 0.24)',
  spacing: '8px',
  motion: '140ms ease-out',
})

// Figma 深色模式（S096–S098）实测：canvas #0f151c、sidebar #141b24、卡片 #1d2631/#1c2a3b、
// 最高表面 #2a3644；正文 #e6edf5/#a7b4c2/#8593a3；主按钮 #4a76ad 白字；品牌胶囊 #396397。
// 语义徽标在深色下保持高对比度（ADR-0728 统一五套主题深色语义色）。
const DARK_THEME_TOKENS: SageThemeTokens = Object.freeze({
  canvas: '#0f151c',
  sidebar: '#151d26',
  surface: '#1a232e',
  raised: '#222d3b',
  overlay: '#2b3849',
  bubble: '#151d26',
  highlight: '#f0f4f8',
  ink: '#f0f4f8',
  muted: '#b4c0ce',
  faint: '#98a6b8',
  quaternary: '#3a4757',
  divider: '#2e3c4e',
  'divider-hairline': '#1f2933',
  border: '#2e3c4e',
  'border-tertiary': '#242f3e',
  'brand-border': '#7aa3d9',
  brand: '#7aa3d9',
  focus: '#f0f4f8',
  success: '#3fb884',
  warning: '#e29a3b',
  danger: '#e86f54',
  'success-soft': '#142620',
  'warning-soft': '#272015',
  'danger-soft': '#291a1e',
  action: '#7aa3d9',
  'action-hover': '#92b6e6',
  // 派生：color-mix(in oklab, primary 80%, primary-text)（同 styles-craft.ts:31 的 active 公式）
  'action-pressed': '#6283af',
  'action-text': '#0f151c',
  'brand-action': '#7aa3d9',
  'brand-action-hover': '#92b6e6',
  'tag-text': '#e6edf5',
  disabled: '#222d3b',
  'disabled-text': '#98a6b8',
  accent: '#7aa3d9',
  primary: '#7aa3d9',
  'primary-text': '#0f151c',
  unread: '#f25f71',
  'unread-text': '#0f151c',
  attachment: '#2b3849',
  link: '#f0f4f8',
  'field-border': '#f0f4f8',
  'canvas-tertiary': '#98a6b8',
  s4: '#263342',
  's4-border': '#354558',
  'brand-soft': '#1b2a3c',
  'skeleton-peak': '#2a3747',
  'seal-ink': '#141210',
  d1: '#e07a57',
  'd1-soft': '#2d1e18',
  d2: '#66b8a3',
  'd2-soft': '#162723',
  d3: '#d69e5c',
  'd3-soft': '#292015',
  d4: '#78a5cc',
  'd4-soft': '#17222c',
  d5: '#c9829b',
  'd5-soft': '#281a20',
  d6: '#95a5ab',
  'd6-soft': '#1c2022',
  radius: '14px',
  shadow: '0 8px 24px rgba(0, 0, 0, 0.4)',
  'shadow-card': 'none',
  scrim: 'rgba(11, 10, 9, 0.48)',
  'scrim-drawer': 'rgba(11, 10, 9, 0.36)',
  spacing: '8px',
  motion: '140ms ease-out',
})

export const SAGE_THEME_TOKENS: Readonly<Record<SageResolvedTheme, SageThemeTokens>> = Object.freeze({
  light: LIGHT_THEME_TOKENS,
  dark: DARK_THEME_TOKENS,
})

/**
 * ADR-0440 / B7-3: the four named visual styles plus dark mode, from Figma frames 84-98.
 *
 * These are OVERLAYS, not a second palette. Each style only names the roles that make it
 * recognisable; every role it does not name falls through to the pinned light/dark palette above.
 * That keeps one owner (D1 of ADR-0257) while making "新锐·电光" expressible, and it means a future
 * token addition does not force four more literals.
 *
 * Every value below was sampled from the shipped frame PNG at
 * `assets/figma-reference/2026-11-06-final/` — measured, not chosen:
 *   - canvas / sidebar / brand / accent came from a full-row histogram of the frame
 *   - `canvas` is the most frequent surface colour on the body row
 *   - `sidebar` is the most frequent colour down the left rail
 *   - `brand` is the dominant saturated colour in the upper band (badges, update button, links)
 *   - `accent` is the second, deliberately different saturated colour where the design uses one
 */
export const SAGE_STYLE_NAMES = Object.freeze([
  'sage',
  'sharp-electric',
  'fashion-editorial',
  'comfortable-legible',
  'minimal-focus',
  'dark',
] as const)

export type SageStyleName = (typeof SAGE_STYLE_NAMES)[number]

/** Human labels, matching the frame notes verbatim so the selector and the design agree. */
export const SAGE_STYLE_LABELS: Readonly<Record<SageStyleName, string>> = Object.freeze({
  sage: '标准',
  'sharp-electric': '新锐 · 电光',
  'fashion-editorial': '时尚 · 编辑',
  'comfortable-legible': '舒适 · 易读',
  'minimal-focus': '极简 · 专注',
  dark: '深色模式',
})

/** Only the roles a style actually restates. Absent roles fall through to the base palette. */
export type SageStyleOverlay = Readonly<Partial<Record<SageThemeTokenName, string>>>

/** Frame 84-86: cold lavender rail, electric violet brand, acid-lime second accent, big radii. */
const SHARP_ELECTRIC: SageStyleOverlay = Object.freeze({
  canvas: '#ffffff',
  sidebar: '#f8f7ff',
  surface: '#ffffff',
  raised: '#eceaf7',
  overlay: '#e2dff3',
  bubble: '#f4f3fa',
  highlight: '#0b0a14',
  ink: '#14122b',
  muted: '#4a4766',
  faint: '#5c5870',
  quaternary: '#9a96b5',
  divider: '#d5d1ea',
  'divider-hairline': '#f1effc',
  border: '#d5d1ea',
  'border-tertiary': '#e7e4f4',
  'brand-border': '#5b3df5',
  brand: '#5b3df5',
  focus: '#0b0a14',
  action: '#e2dff3',
  'action-hover': '#d5d1ea',
  'action-pressed': '#ccc2fd',
  'action-text': '#0b0a14',
  'brand-action': '#0b0a14',
  'brand-action-hover': '#482cd6',
  'tag-text': '#4f3fbd',
  accent: '#c6f432',
  success: '#1f7a54',
  warning: '#b46914',
  danger: '#b53d24',
  disabled: '#eceaf7',
  'disabled-text': '#5c5870',
  s4: '#ffffff',
  's4-border': '#cac5e4',
  'brand-soft': '#eeebfe',
  'skeleton-peak': '#f6f5fc',
  radius: '16px',
  shadow: '0 12px 32px rgba(20, 18, 43, 0.08), 0 2px 6px rgba(20, 18, 43, 0.04)',
  'shadow-card': '0 1px 2px rgba(20, 18, 43, 0.04)',
  motion: '160ms cubic-bezier(0.22, 1, 0.36, 1)',
})

/** Atelier 3.0 Editorial Alabaster (light): S0 #f3f0ea / S1 #fcfbf8 / S2 #ffffff / S3 #efece5 / S4 #ffffff. */
const FASHION_EDITORIAL: SageStyleOverlay = Object.freeze({
  canvas: '#fcfbf8',
  sidebar: '#f3f0ea',
  surface: '#ffffff',
  raised: '#efece5',
  overlay: '#ebe6dc',
  bubble: '#f3f0ea',
  highlight: '#1c1917',
  ink: '#1c1917',
  muted: '#57524b',
  faint: '#6b655d',
  quaternary: '#756e65',
  divider: '#e2dcd2',
  'divider-hairline': '#efeae1',
  border: '#eae4da',
  'border-tertiary': '#e2dcd2',
  'brand-border': '#b85a3a',
  brand: '#b85a3a',
  'brand-soft': '#f7ebe5',
  focus: '#b85a3a',
  action: '#efece5',
  'action-hover': '#ebe6dc',
  'action-pressed': '#e2dbd0',
  'action-text': '#1c1917',
  'brand-action': '#1c1917',
  'brand-action-hover': '#332f2a',
  'tag-text': '#9e472a',
  accent: '#b85a3a',
  success: '#1f7a54',
  'success-soft': '#eaf4ee',
  warning: '#b46914',
  'warning-soft': '#fbf2e3',
  danger: '#b53d24',
  'danger-soft': '#f9ecea',
  disabled: '#f1ede5',
  'disabled-text': '#6b655d',
  s4: '#ffffff',
  's4-border': '#e2dcd2',
  'skeleton-peak': '#f8f6f1',
  'seal-ink': '#ffffff',
  d1: '#b85a3a',
  'd1-soft': '#f7ebe5',
  d2: '#2d6a5b',
  'd2-soft': '#e9f3f0',
  d3: '#8a5a28',
  'd3-soft': '#f7efe6',
  d4: '#35597a',
  'd4-soft': '#ecf1f6',
  d5: '#7a3e54',
  'd5-soft': '#f6ecf0',
  d6: '#4a5559',
  'd6-soft': '#eef1f2',
  radius: '12px',
  shadow: '0 8px 24px rgba(24, 20, 16, 0.08), 0 1px 2px rgba(24, 20, 16, 0.04)',
  'shadow-card': '0 1px 2px rgba(24, 20, 16, 0.035)',
  motion: '160ms cubic-bezier(0.22, 1, 0.36, 1)',
})

/** Frame 90-92: soft warm paper, deep teal throughout, medium radii, generous leading. */
const COMFORTABLE_LEGIBLE: SageStyleOverlay = Object.freeze({
  canvas: '#ffffff',
  sidebar: '#f9f8f5',
  surface: '#ffffff',
  raised: '#e9f0f1',
  overlay: '#dfeaec',
  bubble: '#f2f6f6',
  highlight: '#0c1416',
  ink: '#14201e',
  muted: '#3e4a48',
  faint: '#516367',
  quaternary: '#8f9b98',
  divider: '#cde0e2',
  'divider-hairline': '#eff0ea',
  border: '#cde0e2',
  'border-tertiary': '#e1ecee',
  'brand-border': '#0f5e6b',
  brand: '#0f5e6b',
  focus: '#0c1416',
  action: '#dfeaec',
  'action-hover': '#cde0e2',
  'action-pressed': '#b4d6d9',
  'action-text': '#0c1416',
  'brand-action': '#0c1416',
  'brand-action-hover': '#0b4a54',
  'tag-text': '#0a5b64',
  accent: '#0f5e6b',
  success: '#1f7a54',
  warning: '#b46914',
  danger: '#b53d24',
  disabled: '#e9f0f1',
  'disabled-text': '#516367',
  s4: '#ffffff',
  's4-border': '#bfd5d8',
  'brand-soft': '#e6f2f4',
  'skeleton-peak': '#f4f8f8',
  radius: '12px',
  shadow: '0 12px 32px rgba(20, 32, 30, 0.08), 0 2px 6px rgba(20, 32, 30, 0.04)',
  'shadow-card': '0 1px 2px rgba(20, 32, 30, 0.04)',
  motion: '160ms cubic-bezier(0.22, 1, 0.36, 1)',
})

/** Frame 93-95: neutral white, almost no colour, vermilion only on badges, small crisp radii. */
const MINIMAL_FOCUS: SageStyleOverlay = Object.freeze({
  canvas: '#ffffff',
  sidebar: '#fbfbfb',
  surface: '#ffffff',
  raised: '#efefef',
  overlay: '#e5e5e5',
  bubble: '#f6f6f6',
  highlight: '#0a0a0a',
  ink: '#0a0a0a',
  muted: '#525252',
  faint: '#616161',
  quaternary: '#999999',
  divider: '#d8d8d8',
  'divider-hairline': '#f2f2f2',
  border: '#d8d8d8',
  'border-tertiary': '#eaeaea',
  'brand-border': '#b53508',
  brand: '#b53508',
  focus: '#0a0a0a',
  action: '#e5e5e5',
  'action-hover': '#d8d8d8',
  'action-pressed': '#cccccc',
  'action-text': '#0a0a0a',
  'brand-action': '#0a0a0a',
  'brand-action-hover': '#2b2b2b',
  'tag-text': '#4a4a4a',
  accent: '#b53508',
  success: '#1f7a54',
  warning: '#b46914',
  danger: '#b53d24',
  disabled: '#efefef',
  'disabled-text': '#616161',
  s4: '#ffffff',
  's4-border': '#cfcfcf',
  'brand-soft': '#faeae5',
  'skeleton-peak': '#f7f7f7',
  radius: '7px',
  shadow: '0 12px 32px rgba(10, 10, 10, 0.07), 0 2px 6px rgba(10, 10, 10, 0.04)',
  'shadow-card': '0 1px 2px rgba(10, 10, 10, 0.04)',
  motion: '160ms cubic-bezier(0.22, 1, 0.36, 1)',
})

/** Frame 96-98 深色模式兼容别名（ADR-0641）：保留冷石板深色表面层级，并将语义/次级文字、
 *  链接、未读徽标、悬停主按钮与交互边框全部提升至 WCAG AA / 1.4.11 达标对比度，与
 *  `SAGE_APPROVED_PAINTS.sage.dark` 对齐，且在任何 theme-effective 下都不回落到亮色语义值。 */
const DARK_MODE_STYLE: SageStyleOverlay = Object.freeze({
  canvas: '#0f151c',
  sidebar: '#141b24',
  surface: '#1d2631',
  raised: '#1c2a3b',
  overlay: '#202b38',
  bubble: '#2a3644',
  highlight: '#e6edf5',
  ink: '#e6edf5',
  muted: '#a7b4c2',
  faint: '#9aa8b8',
  quaternary: '#617386',
  divider: '#4d5f73',
  'divider-hairline': '#2a3644',
  border: '#6e8196',
  'border-tertiary': '#394859',
  'brand-border': '#7ca6d6',
  brand: '#7ca6d6',
  focus: '#7ca6d6',
  success: '#3fb884',
  warning: '#e29a3b',
  danger: '#e86f54',
  'success-soft': '#142620',
  'warning-soft': '#272015',
  'danger-soft': '#291a1e',
  action: '#4a76ad',
  'action-hover': '#3d69a0',
  'action-pressed': '#396397',
  'action-text': '#ffffff',
  'brand-action': '#396397',
  'brand-action-hover': '#4a76ad',
  'tag-text': '#e6edf5',
  disabled: '#2a3644',
  'disabled-text': '#8a9aad',
  accent: '#e0a458',
  primary: '#4a76ad',
  'primary-text': '#ffffff',
  unread: '#396397',
  'unread-text': '#ffffff',
  attachment: '#1d2631',
  link: '#8fb0d6',
  'field-border': '#7ca6d6',
  'canvas-tertiary': '#9aa8b8',
  s4: '#263342',
  's4-border': '#7d92a8',
  'brand-soft': '#1b2a3c',
  'skeleton-peak': '#2a3747',
  'seal-ink': '#141210',
  d1: '#e07a57',
  'd1-soft': '#2d1e18',
  d2: '#66b8a3',
  'd2-soft': '#162723',
  d3: '#d69e5c',
  'd3-soft': '#292015',
  d4: '#78a5cc',
  'd4-soft': '#17222c',
  d5: '#c9829b',
  'd5-soft': '#281a20',
  d6: '#95a5ab',
  'd6-soft': '#1c2022',
  radius: '14px',
  shadow: '0 8px 24px rgba(0, 0, 0, 0.4)',
  'shadow-card': 'none',
  scrim: 'rgba(11, 10, 9, 0.48)',
  'scrim-drawer': 'rgba(11, 10, 9, 0.36)',
  motion: '140ms ease-out',
})

/** `sage` restates nothing: it is the pinned Sage 2.0 kit exactly as shipped. */
export const SAGE_STYLE_OVERLAYS: Readonly<Record<SageStyleName, SageStyleOverlay>> = Object.freeze({
  sage: Object.freeze({}),
  'sharp-electric': SHARP_ELECTRIC,
  'fashion-editorial': FASHION_EDITORIAL,
  'comfortable-legible': COMFORTABLE_LEGIBLE,
  'minimal-focus': MINIMAL_FOCUS,
  dark: DARK_MODE_STYLE,
})

/** Geometry-only density roles stay independent from the light/dark palette. */
export const SAGE_DENSITY_TOKEN_NAMES = Object.freeze([
  'nav-item-padding',
  'main-padding',
  'card-padding',
  'row-gap',
  'control-min-height',
] as const)

export type SageDensityTokenName = (typeof SAGE_DENSITY_TOKEN_NAMES)[number]
export type SageResolvedDensity = 'comfortable' | 'compact'
export type SageDensityTokens = Readonly<Record<SageDensityTokenName, string>>

const COMFORTABLE_DENSITY_TOKENS: SageDensityTokens = Object.freeze({
  'nav-item-padding': '.72rem .75rem',
  'main-padding': '1.5rem clamp(1.25rem, 4vw, 4rem) 2rem',
  'card-padding': '1.25rem',
  'row-gap': '.55rem',
  'control-min-height': '2.5rem',
})

const COMPACT_DENSITY_TOKENS: SageDensityTokens = Object.freeze({
  'nav-item-padding': '.5rem .6rem',
  'main-padding': '1rem clamp(.9rem, 3vw, 2.5rem) 1.25rem',
  'card-padding': '1rem',
  'row-gap': '.4rem',
  'control-min-height': '2rem',
})

export const SAGE_DENSITY_TOKENS: Readonly<Record<SageResolvedDensity, SageDensityTokens>> = Object.freeze({
  comfortable: COMFORTABLE_DENSITY_TOKENS,
  compact: COMPACT_DENSITY_TOKENS,
})

function renderDeclarations(theme: SageResolvedTheme, indentation = '  '): string {
  const tokens = resolveSageStyleTokens('sage', theme)
  return [
    `${indentation}color-scheme: ${theme};`,
    ...SAGE_THEME_TOKEN_NAMES.map((name) => `${indentation}--sage-${name}: ${tokens[name]};`),
  ].join('\n')
}

function renderExplicitTheme(theme: SageResolvedTheme): string {
  return `:root[data-sage-theme-effective="${theme}"] {\n${renderDeclarations(theme)}\n}`
}

function renderSystemFallback(theme: SageResolvedTheme): string {
  return [
    `@media (prefers-color-scheme: ${theme}) {`,
    '  :root[data-sage-theme-effective="unknown"],',
    '  :root:not([data-sage-theme-effective]) {',
    renderDeclarations(theme, '    '),
    '  }',
    '}',
  ].join('\n')
}

// Per-style hue-matched dark tonal overlays so non-standard styles keep their own charcoal/indigo/pine/carbon surfaces instead of falling back to cold slate blue.
const DARK_STYLE_OVERRIDES: Readonly<Partial<Record<SageStyleName, SageStyleOverlay>>> = Object.freeze({
  'sharp-electric': Object.freeze({
    surface: '#171429',
    raised: '#201c38',
    overlay: '#2a2548',
    bubble: '#121021',
    highlight: '#f2f0ff',
    faint: '#9c96be',
    quaternary: '#47426a',
    divider: '#322c52',
    'divider-hairline': '#201c3a',
    border: '#322c52',
    'border-tertiary': '#252040',
    'brand-border': '#a190ff',
    brand: '#a190ff',
    focus: '#f2f0ff',
    success: '#3fb884',
    warning: '#e29a3b',
    danger: '#e86f54',
    action: '#a190ff',
    'action-hover': '#b7a9ff',
    // 派生：color-mix(in oklab, primary 80%, primary-text)（同 styles-craft.ts:31 的 active 公式）
    'action-pressed': '#7f72ca',
    'action-text': '#0b0a14',
    'brand-action': '#a190ff',
    'brand-action-hover': '#b7a9ff',
    'tag-text': '#c6bfff',
    accent: '#c6f432',
    disabled: '#201c38',
    'disabled-text': '#9c96be',
    s4: '#252041',
    's4-border': '#38315c',
    'brand-soft': '#231d47',
    'skeleton-peak': '#292448',
    'shadow-card': 'none',
    shadow: '0 14px 36px rgba(6, 5, 18, 0.50), 0 2px 8px rgba(6, 5, 18, 0.32)',
  }),
  'fashion-editorial': Object.freeze({
    surface: '#181613',
    raised: '#1f1c18',
    overlay: '#27231e',
    bubble: '#0b0a09',
    highlight: '#f2ede6',
    faint: '#9c9589',
    quaternary: '#8e867b',
    divider: '#28241f',
    'divider-hairline': '#221f1b',
    border: '#28241f',
    'border-tertiary': '#24201b',
    'brand-border': '#e07a57',
    brand: '#e07a57',
    'brand-soft': '#2d1e18',
    focus: '#e07a57',
    success: '#3fb884',
    'success-soft': '#16261e',
    warning: '#e29a3b',
    'warning-soft': '#292014',
    danger: '#e86f54',
    'danger-soft': '#2b1817',
    action: '#f2ede6',
    'action-hover': '#e4dfd6',
    'action-pressed': '#d4cdc2',
    'action-text': '#141210',
    'brand-action': '#e07a57',
    'brand-action-hover': '#e4dfd6',
    'tag-text': '#e88b6a',
    accent: '#e07a57',
    disabled: '#201d19',
    'disabled-text': '#8e867b',
    s4: '#23201b',
    's4-border': '#302b24',
    'skeleton-peak': '#26221d',
    'seal-ink': '#141210',
    d1: '#e07a57',
    'd1-soft': '#2d1e18',
    d2: '#66b8a3',
    'd2-soft': '#162723',
    d3: '#d69e5c',
    'd3-soft': '#292015',
    d4: '#78a5cc',
    'd4-soft': '#17222c',
    d5: '#c9829b',
    'd5-soft': '#281a20',
    d6: '#95a5ab',
    'd6-soft': '#1c2022',
    'shadow-card': 'none',
    shadow: '0 12px 28px rgba(0, 0, 0, 0.48), 0 2px 8px rgba(0, 0, 0, 0.32)',
  }),
  'comfortable-legible': Object.freeze({
    surface: '#172428',
    raised: '#1f3035',
    overlay: '#283d43',
    bubble: '#121c1f',
    highlight: '#eef4f5',
    faint: '#9ab0b4',
    quaternary: '#3b5256',
    divider: '#2e444a',
    'divider-hairline': '#1b2c30',
    border: '#2e444a',
    'border-tertiary': '#223338',
    'brand-border': '#58b4c4',
    brand: '#58b4c4',
    focus: '#eef4f5',
    success: '#3fb884',
    warning: '#e29a3b',
    danger: '#e86f54',
    action: '#58b4c4',
    'action-hover': '#72c5d3',
    // 派生：color-mix(in oklab, primary 80%, primary-text)（同 styles-craft.ts:31 的 active 公式）
    'action-pressed': '#48909d',
    'action-text': '#0c1416',
    'brand-action': '#58b4c4',
    'brand-action-hover': '#72c5d3',
    'tag-text': '#9fdce4',
    accent: '#58b4c4',
    disabled: '#1f3035',
    'disabled-text': '#9ab0b4',
    s4: '#24373d',
    's4-border': '#354e55',
    'brand-soft': '#162d33',
    'skeleton-peak': '#283c42',
    'shadow-card': 'none',
    shadow: '0 14px 36px rgba(4, 12, 14, 0.48), 0 2px 8px rgba(4, 12, 14, 0.32)',
  }),
  'minimal-focus': Object.freeze({
    surface: '#171717',
    raised: '#212121',
    overlay: '#2c2c2c',
    bubble: '#121212',
    highlight: '#f5f5f5',
    faint: '#9b9b9b',
    quaternary: '#474747',
    divider: '#303030',
    'divider-hairline': '#1f1f1f',
    border: '#303030',
    'border-tertiary': '#222222',
    'brand-border': '#ff8a5c',
    brand: '#ff8a5c',
    focus: '#f5f5f5',
    success: '#3fb884',
    warning: '#e29a3b',
    danger: '#e86f54',
    action: '#f5f5f5',
    'action-hover': '#dcdcdc',
    'action-pressed': '#bfbfbf',
    'action-text': '#0a0a0a',
    'brand-action': '#ff8a5c',
    'brand-action-hover': '#dcdcdc',
    'tag-text': '#d4d4d4',
    accent: '#ff8a5c',
    disabled: '#212121',
    'disabled-text': '#9b9b9b',
    s4: '#262626',
    's4-border': '#383838',
    'brand-soft': '#2d1c16',
    'skeleton-peak': '#2a2a2a',
    'shadow-card': 'none',
    shadow: '0 14px 36px rgba(0, 0, 0, 0.52), 0 2px 8px rgba(0, 0, 0, 0.34)',
  }),
})

function darkStyleOverlay(style: SageStyleName): SageStyleOverlay {
  if (style === 'sage' || style === 'dark') return {}
  return DARK_STYLE_OVERRIDES[style] ?? {}
}

function renderExplicitStyle(style: SageStyleName): string {
  return (['light', 'dark'] as const).map(base => {
    const declarations = Object.entries(resolveSageStyleTokens(style, base))
      .map(([name, value]) => `  --sage-${name}: ${value};`).join('\n')
    return `html[data-sage-theme-effective="${base}"][data-sage-style="${style}"] {\n${declarations}\n}\n`
      + `@media (prefers-color-scheme: ${base}) {\n`
      + `  html[data-sage-theme-effective="unknown"][data-sage-style="${style}"],\n`
      + `  html:not([data-sage-theme-effective])[data-sage-style="${style}"] {\n${declarations}\n  }\n}`
  }).join('\n')
}

/** Render the style overlay sheet, keyed on a root attribute so no JS component owns colour. */
export function renderSageStyleTokenCss(): string {
  return SAGE_STYLE_NAMES
    .map((style) => renderExplicitStyle(style))
    .filter((sheet) => sheet !== '')
    .join('\n\n')
}

/** Resolve one style against its base palette — the read used by tests and by the settings UI. */
export function resolveSageStyleTokens(style: SageStyleName, base: SageResolvedTheme): SageThemeTokens {
  const overlay = SAGE_STYLE_OVERLAYS[style]
  const tokens = SAGE_THEME_TOKENS[base]
  const resolved = { ...tokens }
  for (const name of SAGE_THEME_TOKEN_NAMES) {
    const value = overlay[name]
    if (value !== undefined) resolved[name] = value
  }
  if (base === 'dark') Object.assign(resolved, darkStyleOverlay(style))
  if (style !== 'dark') Object.assign(resolved, SAGE_APPROVED_PAINTS[style][base])
  return Object.freeze(resolved)
}

/** Render the complete token sheet for the Sage product document. */
export function renderSageThemeTokenCss(): string {
  return [
    renderExplicitTheme('light'),
    renderExplicitTheme('dark'),
    renderSystemFallback('light'),
    renderSystemFallback('dark'),
  ].join('\n\n')
}

function renderDensityDeclarations(density: SageResolvedDensity, indentation = '  '): string {
  const tokens = SAGE_DENSITY_TOKENS[density]
  return SAGE_DENSITY_TOKEN_NAMES
    .map((name) => `${indentation}--sage-density-${name}: ${tokens[name]};`)
    .join('\n')
}

function renderExplicitDensity(density: SageResolvedDensity): string {
  return `:root[data-sage-density="${density}"] {\n${renderDensityDeclarations(density)}\n}`
}

function renderUnknownDensityFallback(): string {
  return [
    ':root[data-sage-density="unknown"],',
    ':root:not([data-sage-density]) {',
    renderDensityDeclarations('comfortable'),
    '}',
  ].join('\n')
}

/** Render density geometry without changing theme, typography, or business state. */
export function renderSageDensityTokenCss(): string {
  return [
    renderExplicitDensity('comfortable'),
    renderExplicitDensity('compact'),
    renderUnknownDensityFallback(),
  ].join('\n\n')
}

export type SageTextScaleName = 'compact' | 'standard' | 'large' | 'x-large'

export const SAGE_TEXT_SCALE_TOKEN_NAMES = [
  'xs',
  'sm',
  'body-sm',
  'body',
  'section',
  'page',
  'display',
] as const

export type SageTextScaleTokenName = (typeof SAGE_TEXT_SCALE_TOKEN_NAMES)[number]
export type SageTextScaleTokens = Readonly<Record<SageTextScaleTokenName, string>>

/** Wave 2 (ADR-0636) + Track 4A (ADR-0640): 7-tier Dynamic Type semantic scale.
 *  `compact` provides a ~90% high-density option with a 10px readability floor; `standard` equals
 *  the locked 11 / 12 / 13 / 14 / 16 / 20 / 28 px DESIGN.md baseline; `large` and `x-large` scale
 *  body and UI tiers generously while growing display titles sub-linearly so headings stay balanced. */
export const SAGE_TEXT_SCALE_TOKENS: Readonly<Record<SageTextScaleName, SageTextScaleTokens>> = Object.freeze({
  compact: Object.freeze({
    xs: '10px',
    sm: '11px',
    'body-sm': '12px',
    body: '12.5px',
    section: '14.5px',
    page: '18px',
    display: '25px',
  }),
  standard: Object.freeze({
    xs: '11px',
    sm: '12px',
    'body-sm': '13px',
    body: '14px',
    section: '16px',
    page: '20px',
    display: '28px',
  }),
  large: Object.freeze({
    xs: '12px',
    sm: '13px',
    'body-sm': '14.5px',
    body: '16px',
    section: '18px',
    page: '22px',
    display: '30px',
  }),
  'x-large': Object.freeze({
    xs: '13px',
    sm: '15px',
    'body-sm': '16px',
    body: '18px',
    section: '20px',
    page: '25px',
    display: '34px',
  }),
})

function renderTextScaleDeclarations(scale: SageTextScaleName, indentation = '  '): string {
  const tokens = SAGE_TEXT_SCALE_TOKENS[scale]
  return SAGE_TEXT_SCALE_TOKEN_NAMES
    .map((name) => `${indentation}--sage-fs-${name}: ${tokens[name]};`)
    .join('\n')
}

/** Render Dynamic Type semantic font-size tokens keyed on `:root[data-sage-text-scale]`. */
export function renderSageTextScaleTokenCss(): string {
  return [
    `:root[data-sage-text-scale="compact"] {\n${renderTextScaleDeclarations('compact')}\n}`,
    `:root,\n:root[data-sage-text-scale="standard"] {\n${renderTextScaleDeclarations('standard')}\n}`,
    `:root[data-sage-text-scale="large"] {\n${renderTextScaleDeclarations('large')}\n}`,
    `:root[data-sage-text-scale="x-large"] {\n${renderTextScaleDeclarations('x-large')}\n}`,
  ].join('\n\n')
}
