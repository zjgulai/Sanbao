import { SAGE_DESKTOP_LIFECYCLE_CSS } from './styles-lifecycle.js'
import { SAGE_DESKTOP_OVERHAUL_CSS } from './styles-overhaul.js'
import { SAGE_DESKTOP_SIDEBAR_CSS } from './styles-sidebar.js'
import { SAGE_DESKTOP_SHELL_CSS } from './styles-shell.js'
import { SAGE_DESKTOP_UI_CSS } from './styles-ui.js'
import { SAGE_WAVE_H1_CSS } from './ui/styles-wave-h1.js'
import { SAGE_WAVE_H2_CSS } from './ui/styles-wave-h2.js'
import { SAGE_V2_FOUNDATION_CSS } from './ui/styles-v2-foundation.js'
import { SAGE_V2_SHELL_CSS } from './ui/styles-v2-shell.js'
import { SAGE_V2_DS1_CSS } from './ui/styles-v2-ds1.js'
import { SAGE_DESKTOP_WORKSPACE_CSS } from './workspace/styles-workspace.js'
import { SAGE_EXCEL_DIFF_CSS } from './windows/styles-excel-diff.js'
import { SAGE_MATTER_CLIPPER_CSS } from './windows/styles-matter-clipper.js'
import { SAGE_DOWNLOADS_PILL_CSS } from './composer/styles-downloads-pill.js'
import { SAGE_SESSION_CSS } from './session/styles-session.js'
import { SAGE_SESSION_EDITORIAL_CSS } from './session/styles-session-editorial.js'
import { SAGE_PREVIEW_PANEL_WIDTH } from '../../contracts.js'
import { SAGE_FONT_FAMILY } from '../../fonts.js'

// Sage 2.0 UI Kit (2026-10-22 DESIGN_SPEC.md / components.css / screens.css) merged with
// the desktop geometry contract. All colors, shadows, radii and motion consume semantic CSS
// variables from product/theme-tokens.ts (zero literal hex/rgb/rgba/var-fallback).
export const SAGE_DESKTOP_CSS: string =
  `html, body, #sage-desktop-root { margin: 0; width: 100%; min-height: 100%; }\n`
  + `body { background: var(--sage-canvas); color: var(--sage-ink); font-family: ${SAGE_FONT_FAMILY}; -webkit-font-smoothing: antialiased; }\n`
  + `
.sage-desktop, .sage-desktop * { box-sizing: border-box; }
.sage-desktop { font-size: var(--sage-fs-body); line-height: 1.5; interpolate-size: allow-keywords; }
.sage-desktop {
[hidden] { display: none !important; }
button, input, textarea, select { font: inherit; color: inherit; }
button { border: 0; background: none; cursor: pointer; transition: background-color var(--sage-motion), border-color var(--sage-motion); }
button:hover:not(:disabled) { background: var(--sage-bubble); }
button:disabled { cursor: not-allowed; color: var(--sage-disabled-text); }
button:focus-visible, input:focus-visible, textarea:focus-visible, select:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
svg { flex-shrink: 0; }
p, h1, h2, h3 { margin: 0; }
}
.sage-sr-only, .sg-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -4px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }

/* Brand SVG semantic fills */
.sage-desktop {
.sage-ribbon-body { color: var(--sage-brand-action); }
.sage-ribbon-upper { color: var(--sage-brand); }
.sage-ribbon-fold { color: var(--sage-brand-border); }
.sage-ribbon-lower { color: var(--sage-brand); }
.sage-ribbon-star { color: var(--sage-brand-border); }
.sage-wordmark-path { color: var(--sage-highlight); }
}

.sage-desktop.product-window { min-width: 0; display: flex; height: 100dvh; padding: 0; background: var(--sage-canvas); position: relative; }
/* The trial banner is a fixed body-level bar; offset the window so the top bar, ReadStatus
   and page headers are never clipped underneath it. */
body:has(#sage-trial-banner) .sage-desktop.product-window { padding-top: 36px; }
.sage-desktop .product-sidebar { width: 256px; flex-shrink: 0; display: flex; flex-direction: column; background: var(--sage-sidebar); border-right: 1px solid var(--sage-border); transition: width var(--sage-motion); }
.sage-desktop .sidebar-top { height: 42px; flex-shrink: 0; padding: 16px 12px 0; display: flex; align-items: center; justify-content: space-between; }
.sage-desktop .sidebar-top .icon-button { width: 28px; height: 28px; border-radius: 6px; }
.sage-desktop {
.sg-brand-row { padding: 20px 8px 16px; display: flex; align-items: center; }
.sidebar-content { padding: 0 12px 12px; display: flex; flex-direction: column; flex: 1; min-height: 0; overflow-y: auto; overflow-x: visible; }
.sidebar-row { min-height: 34px; width: 100%; padding: 0 12px; display: flex; align-items: center; gap: 12px; border-radius: 6px; text-align: left; font-size: var(--sage-fs-body); font-weight: 400; color: var(--sage-muted); margin-bottom: 4px; }
.sidebar-row svg { color: var(--sage-muted); }
.sidebar-row:hover:not(:disabled) { background: var(--sage-bubble); }
.sidebar-row.new-task { background: var(--sage-surface); border: 1px solid var(--sage-border); min-height: 36px; border-radius: 10px; font-weight: 500; color: var(--sage-ink); margin-bottom: 12px; }
.sidebar-row.active { background: var(--sage-overlay); color: var(--sage-ink); font-weight: 500; }
.sidebar-row.active svg { color: var(--sage-ink); }
.sidebar-label { margin: 12px 4px 4px 12px; font-size: var(--sage-fs-sm); font-weight: 500; letter-spacing: 0.02em; display: flex; align-items: center; justify-content: space-between; color: var(--sage-muted); }
.icon-button { height: 28px; width: 28px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; border-radius: 6px; padding: 4px; color: var(--sage-muted); }
.sidebar-label .icon-button { width: 28px; height: 28px; }
.workspace-mark { background: none; width: 15px; height: 15px; flex-shrink: 0; display: grid; place-items: center; color: var(--sage-muted); }
.workspace-row { min-height: 30px; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); gap: 8px; }
.workspace-row > span:nth-child(2) { min-width: 0; overflow-wrap: anywhere; }
.workspace-row > svg { margin-left: auto; }
.sidebar-bottom { margin-top: auto; padding-top: 16px; }
.sidebar-divider { height: 1px; background: var(--sage-divider); margin: 8px 4px; }
.account-row { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 44px; padding: 0 8px; border-radius: 10px; text-align: left; }
.account-row:hover:not(:disabled), .account-row[aria-expanded="true"] { background: var(--sage-overlay); }
.account-row strong { font-size: var(--sage-fs-body); font-weight: 500; display: block; color: var(--sage-ink); }
.account-row small { font-size: var(--sage-fs-sm); color: var(--sage-faint); display: block; margin-top: 4px; }
.account-row > svg { margin-left: auto; color: var(--sage-muted); }
.avatar { height: 28px; width: 28px; flex-shrink: 0; display: grid; place-items: center; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-sm); font-weight: 600; border-radius: 50%; }
}
.sage-desktop .product-sidebar.collapsed { width: 52px; }
.sage-desktop .product-sidebar.collapsed .sidebar-top { padding: 12px 8px; justify-content: center; }
.sage-desktop .product-surface { background: var(--sage-canvas); flex: 1; min-width: 0; position: relative; overflow: auto; }
.sage-desktop .home-page { height: 100%; min-height: 100%; display: flex; flex-direction: column; }
.sage-desktop {
.text-button { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; padding: 8px 12px; border-radius: 6px; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-muted); }
.primary-button, .sg-button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 32px; padding: 8px 16px; border-radius: 6px; background: var(--sage-primary); color: var(--sage-primary-text); font-size: var(--sage-fs-body-sm); line-height: 1.4; font-weight: 500; text-decoration: none; }
.primary-button:hover:not(:disabled), .sg-button:hover:not(:disabled) { background: var(--sage-action-hover); color: var(--sage-action-text); }
.primary-button:active:not(:disabled), .sg-button:active:not(:disabled) { background: var(--sage-action-pressed); color: var(--sage-action-text); }
.primary-button:disabled, .sg-button:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sg-button-secondary { border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: transparent; color: var(--sage-muted); padding: 8px 16px; min-height: 32px; font-size: var(--sage-fs-body-sm); }
.danger-button { color: var(--sage-danger); border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 8px 16px; min-height: 32px; }
.switch-pill { position: relative; display: inline-flex; align-items: center; padding: 4px; width: 36px; height: 22px; border-radius: 999px; background: var(--sage-disabled); border: 1px solid var(--sage-border-tertiary); flex-shrink: 0; transition: background var(--sage-motion), border-color var(--sage-motion); }
.switch-pill::after { content: ""; width: 14px; height: 14px; border-radius: 50%; background: var(--sage-faint); transition: transform var(--sage-motion), background var(--sage-motion); }
}
.sage-desktop .switch-pill.active, .sage-desktop .switch-pill[aria-checked="true"] { background: var(--sage-primary); border-color: var(--sage-primary); }
.sage-desktop .switch-pill.active::after, .sage-desktop .switch-pill[aria-checked="true"]::after { transform: translateX(14px); background: var(--sage-primary-text); }
.sage-desktop {
.welcome-content { width: min(1360px, calc(100% - 56px)); margin: 8px auto 16px; flex-shrink: 0; }
.welcome-heading { display: flex; flex-direction: column; align-items: center; justify-content: center; margin-bottom: 12px; gap: 8px; text-align: center; }
.welcome-heading h1 { font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; color: var(--sage-ink); }
.welcome-heading p { font-size: var(--sage-fs-body-sm); color: var(--sage-muted); margin: 0; }
.sg-task-kicker { font-size: var(--sage-fs-body-sm); color: var(--sage-canvas-tertiary); text-align: center; }
.tree-stamp { width: 44px; flex-shrink: 0; display: flex; justify-content: center; color: var(--sage-brand); }
.tree-stamp svg { display: block; width: 100%; height: auto; }
.activity-card { padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.home-composer { width: min(1360px, calc(100% - 56px)); margin: 0 auto 24px; flex-shrink: 0; }
.home-composer > p { text-align: center; font-size: var(--sage-fs-sm); color: var(--sage-faint); margin-top: 12px; }
.composer { border: 1px solid var(--sage-border-tertiary); border-radius: 14px; background: var(--sage-surface); box-shadow: var(--sage-shadow); padding: 16px 16px 12px; transition: border-color var(--sage-motion); }
.composer:focus-within { border-color: var(--sage-field-border); }
.composer-with-context { position: relative; }
}
.sage-desktop .composer textarea { display: block; resize: none; border: 0; outline: none; background: var(--sage-surface); width: 100%; min-height: 28px; max-height: 240px; field-sizing: content; font-size: var(--sage-fs-body); line-height: 24px; padding: 4px; color: var(--sage-ink); }
.sage-desktop .composer-toolbar { display: flex; justify-content: space-between; align-items: center; min-height: 37px; gap: 8px; margin-top: 8px; }
.sage-desktop {
.composer textarea::placeholder { color: var(--sage-faint); }
.composer-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.send-button { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; min-width: 36px; height: 36px; padding: 0; border-radius: 10px; background: var(--sage-primary); color: var(--sage-primary-text); font-weight: 500; white-space: nowrap; }
.send-button:not(:disabled):hover { background: var(--sage-action-hover); color: var(--sage-action-text); box-shadow: 0 0 0 1px var(--sage-focus); }
.send-button:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.composer-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 4px 0 8px; }
.composer-mode-chip { display: inline-flex; align-items: center; gap: 4px; font-size: var(--sage-fs-sm); color: var(--sage-ink); background: var(--sage-raised); border: 0; border-radius: 6px; padding: 4px 8px 4px 12px; }
.composer-mode-chip button { display: inline-flex; align-items: center; justify-content: center; min-width: 24px; min-height: 24px; margin: -4px -4px -4px 0; font-size: var(--sage-fs-xs); color: var(--sage-muted); border-radius: 999px; }
.composer-mode-chip button:hover { color: var(--sage-ink); background: var(--sage-overlay); }
.composer-mode-chip[data-attachment-stage] { background: var(--sage-attachment); }
.composer-site-tag { color: var(--sage-faint); flex-shrink: 0; }
.relative { position: relative; }
.small-menu { position: absolute; bottom: 100%; left: 0; min-width: 196px; max-height: min(320px, 60dvh); overflow-y: auto; z-index: 40; background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: 14px; padding: 8px; box-shadow: var(--sage-shadow); }
.small-menu button { text-align: left; width: 100%; padding: 8px 12px; font-size: var(--sage-fs-body-sm); border-radius: 6px; }
.small-menu.context-menu { width: 224px; max-width: calc(100vw - 60px); max-height: min(390px, 60dvh); overflow: auto; bottom: calc(100% + 8px); }
.small-menu.context-menu > button { display: flex; align-items: center; justify-content: space-between; gap: 16px; font-size: var(--sage-fs-body-sm); min-height: 36px; }
.composer-context-item { display: flex; align-items: center; gap: 8px; min-width: 0; }
.context-menu small { font-size: var(--sage-fs-xs); color: var(--sage-faint); }
.composer-local-note { font-size: var(--sage-fs-sm); line-height: 1.6; color: var(--sage-muted); border-top: 1px solid var(--sage-divider); padding: 8px 0 4px; margin: 8px 0 0; overflow-wrap: anywhere; }
.desktop-read { width: min(1360px, calc(100% - 56px)); margin: 8px auto 12px; padding: 8px 16px; border: 1px solid var(--sage-border); border-radius: 10px; display: flex; align-items: center; gap: 12px; background: var(--sage-raised); }
.desktop-read[data-desktop-read="read"] { padding: 8px 12px; border-color: var(--sage-divider-hairline); background: var(--sage-surface); }
.home-page > .desktop-read:first-child { margin-top: 20px; }
.desktop-read[data-desktop-read="read"] #desktop-read-status strong { color: var(--sage-muted); font-size: var(--sage-fs-sm); }
#desktop-read-status { min-width: 0; display: grid; gap: 4px; color: var(--sage-muted); font-size: var(--sage-fs-sm); overflow-wrap: anywhere; }
#desktop-read-status strong { color: var(--sage-ink); font-weight: 500; font-size: var(--sage-fs-body-sm); }
[data-desktop-read="blocked"] #desktop-read-status strong { color: var(--sage-warning); }
#desktop-read-retry { margin-left: auto; flex-shrink: 0; border: 1px solid var(--sage-border); }
.outstanding-feature { padding: 32px 0; }
.outstanding-feature h1 { font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; }
.outstanding-feature p { margin: 12px 0; color: var(--sage-muted); font-size: var(--sage-fs-body); }
.workspace-page { width: min(1360px, calc(100% - 56px)); margin: 0 auto 28px; padding: var(--sage-density-main-padding) 0; display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.workspace-list { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sage-density-row-gap); }
.workspace-note { margin: 8px 0 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.workspace-rules { flex-basis: 100%; display: grid; gap: 8px; padding: 12px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: var(--sage-radius); background: var(--sage-raised); }
.workspace-rules-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.workspace-rule-entry { display: grid; gap: 4px; padding: 8px 12px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.workspace-rule-entry strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }
.workspace-rule-entry small { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.workspace-rule-body { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); white-space: pre-wrap; overflow-wrap: anywhere; }
.workspace-rules textarea { width: 100%; font: inherit; color: var(--sage-ink); background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: var(--sage-radius); padding: 8px 8px; resize: vertical; }
.workspace-create { display: flex; flex-direction: column; gap: 12px; margin: 0; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.workspace-create h2 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.workspace-create-field { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.workspace-create-field > span { flex-shrink: 0; }
.workspace-create-field input { flex: 1; min-width: 140px; max-width: 240px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.workspace-create-field [aria-pressed] { padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.workspace-create-field [aria-pressed].active { color: var(--sage-ink); background: var(--sage-overlay); border-color: var(--sage-brand); font-weight: 600; }
.new-matter { display: flex; flex-direction: column; gap: 12px; margin-top: 12px; padding: 16px 20px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); min-width: 0; }
.new-matter h2 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.new-matter-field { display: flex; flex-direction: column; gap: 8px; min-width: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.new-matter-field textarea, .new-matter-field input { width: 100%; min-width: 0; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); resize: vertical; }
.new-matter-field textarea:focus-visible, .new-matter-field input:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.new-matter-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.new-matter-card { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); min-width: 0; }
.new-matter-card p { margin: 0; overflow-wrap: anywhere; }
.new-matter-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.new-matter-steps { display: flex; gap: 4px; margin: 0; padding: 0; list-style: none; }
.new-matter-steps li { padding: 4px 12px; border-radius: 999px; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.new-matter-steps li[data-done] { color: var(--sage-muted); }
.new-matter-steps li[aria-current="step"] { background: var(--sage-raised); color: var(--sage-ink); font-weight: 600; }
.new-matter-step-hint { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.welcome-content.search-page { width: min(1360px, calc(100% - 56px)); margin: 0 auto 28px; padding: 28px 0; display: flex; flex-direction: column; gap: 16px; }
.search-page > .text-button { align-self: flex-start; border: 1px solid var(--sage-border-tertiary); padding: 8px 16px; border-radius: 999px; }
.search-page { padding: var(--sage-density-main-padding); min-width: 0; }
.search-page h1 { font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; }
.search-form { display: flex; align-items: center; gap: 12px; min-width: 0; margin: 16px 0 0; }
.search-form textarea { flex: 1; min-width: 0; resize: vertical; border: 1px solid var(--sage-border-tertiary); border-radius: var(--sage-radius); background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body); line-height: 22px; padding: 8px 12px; min-block-size: 40px; min-height: 40px; max-height: 120px; overflow-wrap: anywhere; }
.search-form textarea::placeholder { color: var(--sage-faint); }
.search-form button { flex-shrink: 0; min-height: 40px; border: 0; border-radius: 999px; background: var(--sage-primary); color: var(--sage-primary-text); font-weight: 500; padding: 8px 20px; }
.search-form button:hover:not(:disabled) { background: var(--sage-action-hover); color: var(--sage-action-text); }
.search-form button:active:not(:hover):not(:disabled) { background: var(--sage-action); color: var(--sage-action-text); }
.search-form button:disabled { background: var(--sage-action); color: var(--sage-action-text); }
.search-section { min-width: 0; margin-top: 24px; }
.search-section h2 { margin: 0 0 12px; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-muted); }
.search-hits, .search-sessions { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sage-density-row-gap); min-width: 0; }
.search-hit, .search-session { min-width: 0; display: grid; gap: 4px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.search-hit strong { min-width: 0; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }
.search-hit small { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.search-hit code, .search-session code { min-width: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.search-session span { min-width: 0; font-size: var(--sage-fs-body); color: var(--sage-ink); overflow-wrap: anywhere; }
.search-result-active { background: var(--sage-overlay); border-color: var(--sage-brand); }
.search-hit:focus-visible, .search-session:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.search-note { margin: 16px 0 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.search-note code { color: var(--sage-ink); overflow-wrap: anywhere; }
.settings-appearance { min-width: 0; display: grid; gap: 24px; padding: 0; }
.settings-appearance header { margin-bottom: 0; }
.settings-appearance h2 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; }
.settings-appearance header p, .settings-appearance [role="status"] { margin-top: 12px; color: var(--sage-muted); font-size: var(--sage-fs-body); overflow-wrap: anywhere; }
.settings-appearance fieldset { min-width: 0; display: grid; gap: 0; margin: 0; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.settings-appearance legend { padding: 0; margin-bottom: 8px; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.settings-appearance label { min-width: 0; display: grid; grid-template-columns: minmax(110px, 1fr) minmax(140px, 1fr); align-items: center; gap: var(--sage-density-row-gap); padding: 12px 0; font-size: var(--sage-fs-body); }
.settings-appearance label + label { border-top: 1px solid var(--sage-divider-hairline); }
.settings-appearance select { min-width: 0; min-height: 38px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 8px 12px; background: var(--sage-surface); font-size: var(--sage-fs-body-sm); }
.settings-appearance button[type="submit"] { justify-self: end; min-height: 40px; margin-top: 16px; padding: 8px 20px; border: 0; border-radius: 999px; background: var(--sage-action); color: var(--sage-action-text); font-weight: 500; }
.settings-appearance .appearance-style-block { display: grid; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--sage-divider-hairline); }
.settings-appearance .appearance-field-label { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.settings-appearance .style-card-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; min-width: 0; }
.settings-appearance .style-card { display: grid; gap: 8px; min-width: 0; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); text-align: left; }
.settings-appearance .style-card.is-selected { border-color: var(--sage-brand); box-shadow: inset 0 0 0 1px var(--sage-brand); }
.settings-appearance .style-card-name { font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.settings-appearance .style-card-description { font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.settings-appearance .appearance-inline-row { display: grid; grid-template-columns: minmax(110px, 1fr) minmax(0, 1fr); align-items: center; gap: var(--sage-density-row-gap); padding: 12px 0; border-bottom: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-body); }
.settings-appearance .appearance-choice-row { display: flex; flex-wrap: wrap; gap: 8px; min-width: 0; }
.settings-appearance .appearance-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.settings-appearance .appearance-actions button[type="submit"] { justify-self: auto; margin-top: 0; }
}
@media (max-width: 920px) {
  .sage-desktop .settings-appearance label, .sage-desktop .settings-appearance .appearance-inline-row { grid-template-columns: 1fr; }
  .sage-desktop .settings-appearance .style-card-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 620px) {
  .sage-desktop .settings-appearance .style-card-grid { grid-template-columns: 1fr; }
}
.sage-desktop .settings-shell { min-width: 0; display: grid; grid-template-columns: minmax(160px, 210px) minmax(0, 1fr); gap: 24px; width: min(1360px, calc(100% - 56px)); margin: 0 auto 28px; padding: var(--sage-density-main-padding) 0; }
/* T-W1-02 (Stitch 68): above 1024px the 210px directory column is always visible, so the trigger
   stays hidden and the wrapper is a plain grid cell. */
.sage-desktop .settings-nav-trigger { display: none; }
.sage-desktop .settings-nav-slot { min-width: 0; }
.sage-desktop .settings-nav-panel { min-width: 0; display: contents; }
.sage-desktop .settings-nav-scrim, .sage-desktop .settings-nav-close { display: none; }
@media (max-width: 1024px) {
  .sage-desktop .settings-shell { grid-template-columns: minmax(0, 1fr); width: calc(100% - 32px); }
  .sage-desktop .settings-nav-trigger { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; min-height: 40px; padding: 8px 14px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body); font-weight: 500; text-align: left; }
  .sage-desktop .settings-nav-trigger-current { color: var(--sage-faint); font-weight: 400; font-size: var(--sage-fs-sm); }
  .sage-desktop .settings-nav-panel { display: none; }
  .sage-desktop .settings-nav-panel[data-drawer="open"] { display: flex; flex-direction: column; gap: 12px; position: fixed; top: 0; right: 0; bottom: 0; z-index: 40; width: min(320px, calc(100% - 48px)); padding: 16px; overflow-y: auto; background: var(--sage-sidebar); border-left: 1px solid var(--sage-border); border-radius: 0; box-shadow: none; }
  .sage-desktop .settings-nav-panel[data-drawer="open"] .settings-nav { position: static; max-height: none; padding: 0; border: 0; background: transparent; }
  .sage-desktop .settings-nav-scrim { display: block; position: fixed; inset: 0; z-index: 39; background: color-mix(in oklab, var(--sage-ink) 24%, transparent); }
  .sage-desktop .settings-nav-close { display: inline-flex; align-self: flex-end; }
}
.sage-desktop .settings-nav { min-width: 0; display: flex; flex-direction: column; gap: 12px; align-self: start; padding: 16px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-sidebar); box-shadow: none; }
.sage-desktop .settings-nav > .text-button { justify-content: flex-start; font-weight: 600; color: var(--sage-brand); background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: 10px; padding: 8px 12px; }
.sage-desktop .settings-nav ul { display: grid; gap: 4px; margin: 4px 0 0; padding: 0; list-style: none; }
.sage-desktop .settings-nav ul button { display: block; width: 100%; text-align: left; padding: 8px 12px; border-radius: 10px; font-size: var(--sage-fs-body); color: var(--sage-ink); }
.sage-desktop .settings-nav ul button:hover:not(:disabled) { background: var(--sage-bubble); }
.sage-desktop .settings-nav button[aria-current="page"] { font-weight: 600; color: var(--sage-ink); background: var(--sage-overlay); border-radius: 10px; }
.sage-desktop {
.settings-search { display: grid; gap: 8px; font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-muted); }
.settings-search input { min-width: 0; min-height: 38px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 8px 12px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
}
.sage-desktop .settings-nav-empty { margin: 0; color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop {
.settings-pane { min-width: 0; width: 100%; max-width: 100%; margin: 0; }
.settings-observed { min-width: 0; display: grid; gap: 24px; }
.settings-observed h2 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; color: var(--sage-ink); }
.settings-observed header p, .settings-observed-note { margin: 12px 0 0; color: var(--sage-muted); font-size: var(--sage-fs-body); overflow-wrap: anywhere; }
.settings-observed-detail { display: block; margin-top: 8px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); overflow-wrap: anywhere; }
.settings-observed-group { min-width: 0; display: grid; gap: 8px; padding: 0; border: 0; background: none; box-shadow: none; }
.settings-observed-group.settings-observed-card { padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.settings-observed-group h3 { margin: 0; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-faint); }
.settings-observed-group ul { display: grid; margin: 0; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); list-style: none; }
.settings-observed-group li + li { border-top: 1px solid var(--sage-divider-hairline); }
.settings-observed-row { min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 12px 0; }
.settings-row-tile { width: 32px; height: 32px; flex-shrink: 0; display: inline-grid; place-items: center; border-radius: 10px; background: var(--sage-bubble); color: var(--sage-brand); }
.settings-row-text { min-width: 0; flex: 1 1 200px; display: grid; gap: 4px; }
.settings-row-text strong { font-weight: 500; font-size: var(--sage-fs-body); color: var(--sage-ink); }
.settings-row-text small { font-variant-numeric: tabular-nums; }
.settings-observed-row small { color: var(--sage-muted); font-size: var(--sage-fs-sm); line-height: 18px; overflow-wrap: anywhere; }
.settings-observed-state { padding: 4px 8px; border-radius: 6px; background: var(--sage-bubble); font-size: var(--sage-fs-xs); color: var(--sage-tag-text); white-space: nowrap; flex-shrink: 0; }
.settings-profile-identity { display: flex; align-items: center; gap: 12px; }
.settings-profile-identity span { display: grid; }
.settings-profile-avatar { width: 36px; height: 36px; display: inline-grid; place-items: center; border-radius: 50%; border: 1px solid var(--sage-border); background: var(--sage-brand-action); color: var(--sage-action-text); font-weight: 600; }
.settings-observed-row > .text-button { border: 1px solid var(--sage-border-tertiary); background: var(--sage-surface); color: var(--sage-ink); border-radius: 6px; padding: 4px 12px; font-size: var(--sage-fs-sm); }
.settings-observed-row > .text-button:hover:not(:disabled) { background: var(--sage-action); color: var(--sage-action-text); border-color: var(--sage-action-hover); }
.settings-inline-input { display: flex; align-items: center; gap: 8px; }
.settings-inline-input .text-button { border: 1px solid var(--sage-border-tertiary); background: var(--sage-action); color: var(--sage-action-text); border-radius: 6px; padding: 8px 12px; font-size: var(--sage-fs-sm); }
.settings-models-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.settings-models-credential, .settings-models-list { display: grid; gap: 12px; margin: 0; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); list-style: none; }
.settings-models-credential h3 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; }
.settings-models-credential p { margin: 0; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.settings-models-row { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: var(--sage-density-row-gap); padding: 12px 0; }
.settings-models-row + .settings-models-row { border-top: 1px solid var(--sage-divider-hairline); }
.settings-models-row-main { min-width: 0; display: grid; gap: 4px; }
.settings-models-row-main strong { font-weight: 500; font-size: var(--sage-fs-body); overflow-wrap: anywhere; }
.settings-models-row-sub, .settings-models-row-meta { font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.settings-models-status { font-size: var(--sage-fs-sm); min-width: 0; overflow-wrap: anywhere; }
.settings-models-row-actions { flex: 0 0 auto; position: relative; }
.settings-models-status-ok { color: var(--sage-success); }
.settings-models-status-warn { color: var(--sage-warning); }
.settings-models-status-bad { color: var(--sage-danger); }
}
/* ADR-0437 D7: the undo bar had no rule; reserved height keeps it from reflowing. */
.sage-desktop {
.settings-observed-note-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 40px; padding: 8px 0; flex-wrap: wrap; }
.settings-observed-note-bar > .settings-observed-note { margin: 0; min-width: 0; flex: 1 1 auto; overflow-wrap: anywhere; }
.settings-observed-note-bar > .text-button { flex: 0 0 auto; }
}
/* S069: the notification matrix and its toggle rows reuse the observed-group card language. */
.sage-desktop {
.settings-notification-matrix { width: 100%; border-collapse: collapse; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); overflow: hidden; }
.settings-notification-matrix th, .settings-notification-matrix td { padding: 12px 16px; text-align: left; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.settings-notification-matrix thead th { font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-faint); background: var(--sage-bubble); }
.settings-notification-matrix tbody th { font-weight: 500; }
.settings-notification-matrix tbody th small { display: block; margin-top: 4px; font-weight: 400; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.settings-notification-matrix tbody tr + tr th, .settings-notification-matrix tbody tr + tr td { border-top: 1px solid var(--sage-divider-hairline); }
.settings-notification-matrix td { text-align: center; }
.settings-toggle-row { display: flex; align-items: center; gap: 12px; min-height: 40px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); font-size: var(--sage-fs-body-sm); color: var(--sage-ink); cursor: pointer; }
.settings-toggle-row input { accent-color: var(--sage-brand); }
.settings-notification-window { margin: 0; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); font-size: var(--sage-fs-body-sm); color: var(--sage-ink); font-variant-numeric: tabular-nums; }
.settings-notification-window input[type="time"] { margin-left: 8px; font: inherit; color: var(--sage-ink); background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 4px 8px; }
}

/* Sage 2.0 UI Kit Account Menu & About Dialog */
.sage-desktop {
.account-root { position: relative; }
.small-menu.account-menu, .sg-account-menu { width: 100%; min-width: 196px; max-width: calc(100vw - 24px); max-height: min(520px, 75dvh); overflow-y: auto; bottom: calc(100% + 8px); left: 0; padding: 12px; border-radius: 14px; border: 1px solid var(--sage-border-tertiary); background: var(--sage-surface); box-shadow: var(--sage-shadow); }
.sg-account-profile { display: flex; align-items: center; gap: 12px; padding: 8px; margin-bottom: 8px; }
.sg-account-profile .sg-account-avatar { width: 34px; height: 34px; }
.sg-account-profile strong { display: block; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); margin-bottom: 4px; }
.account-menu-status { margin: 0; font-size: var(--sage-fs-xs); color: var(--sage-faint); overflow-wrap: anywhere; display: block; }
.sg-menu-item { width: 100%; min-height: 40px; display: flex; align-items: center; gap: 12px; padding: 8px 12px; border: 0; border-radius: 10px; background: transparent; color: var(--sage-ink); text-align: left; font-size: var(--sage-fs-body); line-height: 22px; font-weight: 500; }
.sg-menu-item:hover:not(:disabled) { background: var(--sage-bubble); }
.sg-menu-item[data-danger="true"] { color: var(--sage-danger); }
.sg-menu-item > svg:last-child:not(:first-child) { margin-left: auto; color: var(--sage-faint); }
.sg-dialog-backdrop { position: fixed; inset: 0; z-index: 80; display: grid; place-items: center; background: color-mix(in oklab, var(--sage-canvas) 65%, transparent); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); }
.sg-dialog { position: relative; width: 560px; max-width: calc(100vw - 32px); max-height: calc(100dvh - 48px); overflow: auto; padding: 24px; display: flex; flex-direction: column; gap: 12px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); color: var(--sage-ink); box-shadow: var(--sage-shadow); }
.sg-dialog.knowledge-dialog, .sg-dialog.automation-dialog { width: auto; }
.sg-about { min-height: 480px; padding: 44px 40px 28px; display: flex; flex-direction: column; justify-content: center; }
.sg-dialog-close { position: absolute; right: 14px; top: 14px; }
.sg-about-content { text-align: center; }
.sg-about-mark { display: inline-flex; justify-content: center; margin: 0 auto; }
.sg-about-content h2 { font-size: var(--sage-fs-display); font-weight: 600; margin: 16px 0 32px; color: var(--sage-ink); }
.sg-about-content dl { display: grid; grid-template-columns: 80px 1fr; gap: 16px; text-align: left; margin: 0 0 24px; font-size: var(--sage-fs-body); }
.sg-about-content dt { color: var(--sage-faint); }
.sg-about-content dd { margin: 0; color: var(--sage-ink); }
.sg-divider { height: 1px; background: var(--sage-border); border: 0; margin: 28px 0 20px; }
.sg-about-content > p { color: var(--sage-faint); font-size: var(--sage-fs-sm); margin: 0; }
}

/* Sage 2.0 UI Kit Experts Page & Employee Profile (4-column grid, 88px avatar, role-first hierarchy) */
.sage-desktop {
.experts-page { min-width: 0; display: flex; flex-direction: column; gap: 16px; padding: 28px 32px; overflow-y: auto; }
.experts-header { display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: 20px; }
.experts-header h1 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; letter-spacing: -0.02em; color: var(--sage-ink); }
.experts-header p { margin: 8px 0 8px; font-size: var(--sage-fs-body); color: var(--sage-muted); overflow-wrap: anywhere; }
.experts-header-actions { position: relative; display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.experts-result-count { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sg-create { position: relative; display: inline-flex; align-items: center; gap: 8px; background: var(--sage-primary); border: 0; border-radius: 6px; min-height: 36px; padding: 0 16px; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-primary-text); }
.sg-create:hover:not(:disabled) { background: var(--sage-action-hover); color: var(--sage-action-text); }
.sg-create:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sg-popover { position: absolute; right: 0; top: calc(100% + 8px); width: 246px; max-width: calc(100vw - 24px); padding: 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-surface); box-shadow: var(--sage-shadow); z-index: 41; text-align: left; }
.sg-popover strong { display: block; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.sg-popover p { font-size: var(--sage-fs-sm); line-height: 19px; margin: 8px 0 0; color: var(--sage-muted); }
.experts-tools, .sg-toolbar { min-width: 0; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 16px; padding-bottom: 16px; border-bottom: 1px solid var(--sage-border); }
.experts-filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.experts-filters button { min-height: 40px; padding: 8px 16px; border-radius: 6px; font-size: var(--sage-fs-body-sm); line-height: 20px; color: var(--sage-muted); background: transparent; }
.experts-filters button:hover:not(:disabled) { background: var(--sage-raised); }
.experts-filters button[aria-pressed="true"] { color: var(--sage-ink); background: var(--sage-overlay); font-weight: 600; }
.experts-tools-side { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; min-width: 0; max-width: 100%; }
.experts-domain-filter { order: -1; box-sizing: border-box; height: 38px; min-height: 38px; width: auto; max-width: 220px; min-width: 0; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); line-height: 20px; }
.experts-search, .sg-input-wrap { position: relative; display: flex; align-items: center; width: min(320px, 100%); min-width: 0; color: var(--sage-faint); }
.sg-input-wrap > svg:first-of-type { position: absolute; left: 12px; pointer-events: none; color: var(--sage-faint); }
.experts-search input { box-sizing: border-box; width: 100%; min-width: 0; height: 38px; min-height: 38px; padding: 8px 36px 8px 40px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); line-height: 20px; }
.experts-search input::placeholder { color: var(--sage-faint); }
.expert-catalogue-note { display: flex; align-items: center; gap: 8px; color: var(--sage-faint); font-size: var(--sage-fs-sm); line-height: 18px; overflow-wrap: anywhere; }
.experts-sections { display: flex; flex-direction: column; gap: 24px; }
.experts-group-title { display: flex; align-items: baseline; gap: 12px; margin: 0 0 16px; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; color: var(--sage-ink); }
.experts-group-title .extensions-count { font-size: var(--sage-fs-sm); font-weight: 400; color: var(--sage-faint); }
}
/* Keep group columns aligned, capped at six without changing the user's content width. */
.sage-desktop {
.experts-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, max(196px, calc((100% - 60px) / 6))), 1fr)); gap: 12px; margin: 0; padding: 4px; list-style: none; }
.expert-card, .sg-employee-card { min-width: 0; min-height: 316px; display: flex; flex-direction: column; align-items: stretch; gap: 0; padding: 20px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); box-shadow: none; text-align: left; transition: border-color var(--sage-motion); }
.expert-card { cursor: pointer; min-height: 0; padding: 12px; }
.expert-card .sg-identity { min-height: 0; align-items: flex-start; }
.expert-card .expert-directory-avatar { width: 48px; height: 48px; }
.expert-card .expert-avatar-initial { font-size: 20px; }
.expert-card .expert-role-heading { margin-bottom: 4px; font-size: var(--sage-fs-section); line-height: 1.35; }
.expert-card .expert-alias { font-size: var(--sage-fs-sm); line-height: 18px; }
.expert-card .expert-mission { min-height: 0; flex: none; margin: 12px 0; line-height: 20px; }
.expert-card .expert-actions { gap: 8px; justify-content: space-between; flex-wrap: wrap; }
.expert-card .expert-runtime-tag { font-size: var(--sage-fs-sm); white-space: normal; overflow-wrap: anywhere; }
.expert-card .expert-actions .sg-button { width: auto; min-height: 32px; padding: 4px 8px; margin-left: auto; }
.expert-card:hover { border-color: var(--sage-action-hover); }
.sg-identity { display: flex; align-items: center; gap: 12px; min-height: 88px; }
.sg-identity-text { min-width: 0; flex: 1; }
.sg-avatar { display: inline-flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: 14px; background: var(--sage-raised); overflow: hidden; flex-shrink: 0; }
.sg-avatar--128 { width: 128px; height: 128px; border-radius: 14px; flex-shrink: 0; }
.expert-avatar { width: 100%; height: 100%; display: block; object-fit: cover; border-radius: 14px; }
.expert-avatar.sg-avatar--128 { width: 128px; height: 128px; border-radius: 14px; flex-shrink: 0; }
.expert-avatar-initial { display: inline-flex; align-items: center; justify-content: center; width: 100%; height: 100%; font-size: 34px; font-weight: 600; color: var(--sage-muted); background: var(--sage-raised); border-radius: 14px; user-select: none; }
.expert-avatar-initial--128 { width: 128px; height: 128px; border-radius: 14px; flex-shrink: 0; font-size: 48px; }
.expert-role-heading { margin: 0 0 8px; font-size: var(--sage-fs-page); line-height: 1.35; font-weight: 600; letter-spacing: -0.015em; color: var(--sage-ink); overflow-wrap: anywhere; }
.expert-alias, .sg-employee-name { margin: 0; font-size: var(--sage-fs-body); line-height: 23px; font-weight: 400; color: var(--sage-muted); overflow-wrap: anywhere; }
.expert-mission, .sg-mission { margin: 16px 0 12px; font-size: var(--sage-fs-body); line-height: 24px; font-weight: 400; color: var(--sage-muted); flex: 1; min-height: 72px; overflow-wrap: anywhere; }
.sg-traits { display: flex; align-items: flex-start; gap: 8px; flex-wrap: wrap; margin: 0 0 16px; min-height: 26px; }
.sg-tag { display: inline-flex; align-items: center; padding: 4px 8px; border-radius: 6px; font-size: var(--sage-fs-xs); line-height: 16px; font-weight: 400; color: var(--sage-tag-text); background: var(--sage-bubble); white-space: nowrap; }
.expert-actions { display: flex; justify-content: center; width: 100%; margin-top: auto; padding-top: 4px; }
.expert-actions .sg-button { width: 100%; }
.experts-empty, .sg-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 36px 20px; border: 1px dashed var(--sage-border); border-radius: var(--sage-radius); color: var(--sage-faint); text-align: center; }
.sg-empty h3 { font-size: var(--sage-fs-section); line-height: 24px; color: var(--sage-ink); font-weight: 500; margin: 4px 0; }
.sg-empty p { font-size: var(--sage-fs-body-sm); line-height: 22px; margin: 0 0 12px; }
}

/* Employee Profile Page */
.sage-desktop {
.sg-breadcrumbs { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; color: var(--sage-faint); font-size: var(--sage-fs-body-sm); }
.sg-breadcrumb-back { padding: 4px 8px; min-height: 32px; color: var(--sage-muted); }
.sg-profile-scroll { display: flex; flex-direction: column; gap: 24px; }
.sg-profile-hero { display: flex; align-items: center; gap: 24px; padding: 16px 0 28px; border-bottom: 1px solid var(--sage-border); flex-wrap: wrap; }
.sg-profile-identity { flex: 1; min-width: 220px; }
.sg-profile-kicker { font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-faint); margin: 0 0 8px; }
.sg-profile-hero h1 { font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; margin: 0 0 8px; color: var(--sage-ink); }
.sg-profile-name { font-size: var(--sage-fs-section); color: var(--sage-muted); margin: 0 0 12px; }
.sg-profile-hero > .sg-button { min-width: 124px; }
.sg-profile-layout { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(280px, 1fr); gap: 24px; align-items: start; }
.sg-card { border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); padding: 28px; min-width: 0; }
.sg-profile-layout h2 { margin: 0 0 16px; font-size: var(--sage-fs-page); line-height: 1.4; font-weight: 600; color: var(--sage-ink); }
.sg-profile-layout p { margin: 0; font-size: var(--sage-fs-body); line-height: 24px; color: var(--sage-muted); }
.sg-profile-list { list-style: none; padding: 0; margin: 20px 0; display: grid; gap: 20px; }
.sg-profile-list li { display: flex; gap: 16px; } .sg-profile-list li > .text-button { align-self: center; flex-shrink: 0; white-space: nowrap; }
.sg-profile-list li > span { font-size: var(--sage-fs-xs); color: var(--sage-brand); background: var(--sage-bubble); border-radius: 10px; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; font-weight: 600; }
.sg-profile-list strong { display: block; font-size: var(--sage-fs-body); font-weight: 500; color: var(--sage-ink); margin: 4px 0 8px; }
.sg-profile-list p { font-size: var(--sage-fs-body-sm); line-height: 22px; }
.sg-assignment-card { background: var(--sage-sidebar); }
.sg-badge { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border-radius: 6px; font-size: var(--sage-fs-xs); line-height: 18px; color: var(--sage-muted); background: var(--sage-raised); margin-bottom: 16px; }
.sg-assignment-prompt { padding: 16px; border: 1px solid var(--sage-border-tertiary); background: var(--sage-surface); border-radius: 10px; margin: 20px 0; font-size: var(--sage-fs-body); line-height: 24px; color: var(--sage-muted); }
.sg-assignment-card > .sg-button { width: 100%; margin-bottom: 16px; }
.sg-help { display: block; font-size: var(--sage-fs-sm); line-height: 20px; color: var(--sage-faint); margin-top: 8px; }
}

@media (max-width: 1279px) {
  .sage-desktop .sg-profile-layout { grid-template-columns: 1fr; }
}
@media (max-width: 700px) { .sage-desktop .settings-shell { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 950px) {
  .sage-desktop .product-sidebar { width: 185px; }
  .sage-desktop .welcome-content { margin-bottom: 24px; }
}
@media (max-width: 700px) {
  .sage-desktop .product-sidebar { width: 157px; }
  .sage-desktop .sidebar-content { padding: 0 8px 12px; }
  .sage-desktop .sidebar-top { padding: 12px; }
  .sage-desktop .welcome-content, .sage-desktop .home-composer, .sage-desktop .desktop-read { width: calc(100% - 30px); }
  .sage-desktop .welcome-heading h1 { font-size: var(--sage-fs-page); }
  .sage-desktop .tree-stamp { width: 48px; margin-right: 0; }
  .sage-desktop .home-composer { margin-bottom: 12px; }
  .sage-desktop .desktop-read { flex-wrap: wrap; }
  .sage-desktop .account-row { padding: 4px; gap: 4px; }
  .sage-desktop .experts-page { padding: 20px 16px; }
}
@media (max-width: 520px) {
  .sage-desktop.product-window { height: auto; min-height: 100dvh; flex-direction: column; padding: 0 4px 4px; }
  .sage-desktop .product-sidebar, .sage-desktop .product-sidebar.collapsed { width: 100%; border-right: 0; border-bottom: 1px solid var(--sage-border); }
  .sage-desktop .sidebar-top { height: 40px; }
  .sage-desktop .sg-brand-row { display: none; }
  .sage-desktop .sidebar-content { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; overflow: visible; }
  .sage-desktop .sidebar-primary, .sage-desktop .sidebar-bottom { display: contents; }
  .sage-desktop .sidebar-label, .sage-desktop .workspace-row, .sage-desktop .usage-root, .sage-desktop .account-row, .sage-desktop .sidebar-divider { grid-column: 1 / -1; }
  .sage-desktop .sidebar-label { margin-top: 4px; }
  .sage-desktop .sidebar-divider { margin: 4px 4px; }
  .sage-desktop .account-row { padding: 4px 8px; }
  .sage-desktop .product-surface { overflow: visible; }
  .sage-desktop .home-page { min-height: 620px; }
  .sage-desktop .welcome-heading { gap: 8px; }
  .sage-desktop .tree-stamp { width: 44px; }
  .sage-desktop .small-menu.context-menu { max-width: calc(100vw - 70px); }
}
@media (prefers-reduced-motion: reduce) {
  .sage-desktop, .sage-desktop *, .sage-desktop *::before, .sage-desktop *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
}
.sage-desktop {
.session-page { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }
.session-header { min-height: 42px; border-bottom: 1px solid var(--sage-border); display: flex; flex-wrap: nowrap; align-items: center; justify-content: space-between; padding: 0 16px; gap: 10px; flex-shrink: 0; }
.session-header strong { flex: 1; min-width: 0; font-size: var(--sage-fs-section); font-weight: 600; white-space: pre-wrap; overflow-wrap: anywhere; }
.session-state { font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.session-state[data-session-state="paused"] { color: var(--sage-warning); }
.session-state[data-session-state="interrupted"] { color: var(--sage-danger); }
.session-layout { display: flex; flex: 1; min-width: 0; min-height: 0; }
.session-main { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }
}
` + `.sage-desktop .session-layout.preview-open { padding-right: ${SAGE_PREVIEW_PANEL_WIDTH}px; }\n`
+ SAGE_V2_FOUNDATION_CSS
+ `\n` + SAGE_DESKTOP_OVERHAUL_CSS
+ `\n` + SAGE_DESKTOP_LIFECYCLE_CSS
+ `\n` + SAGE_DESKTOP_SIDEBAR_CSS
+ `\n` + SAGE_DESKTOP_UI_CSS
+ `\n` + SAGE_DESKTOP_SHELL_CSS
+ `\n` + SAGE_DESKTOP_WORKSPACE_CSS
+ `\n` + SAGE_SESSION_CSS
+ `\n` + SAGE_SESSION_EDITORIAL_CSS
+ `\n` + SAGE_EXCEL_DIFF_CSS
+ `\n` + SAGE_MATTER_CLIPPER_CSS
+ `\n` + SAGE_DOWNLOADS_PILL_CSS
+ `\n` + SAGE_WAVE_H1_CSS
+ `\n` + SAGE_WAVE_H2_CSS
+ `\n` + SAGE_V2_SHELL_CSS
+ `\n` + SAGE_V2_DS1_CSS
