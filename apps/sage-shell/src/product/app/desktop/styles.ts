import { SAGE_DESKTOP_LIFECYCLE_CSS } from './styles-lifecycle.js'
import { SAGE_DESKTOP_OVERHAUL_CSS } from './styles-overhaul.js'
import { SAGE_DESKTOP_SIDEBAR_CSS } from './styles-sidebar.js'
import { SAGE_DESKTOP_SHELL_CSS } from './styles-shell.js'
import { SAGE_DESKTOP_UI_CSS } from './styles-ui.js'
import { SAGE_DESKTOP_WORKSPACE_CSS } from './workspace/styles-workspace.js'
import { SAGE_EXCEL_DIFF_CSS } from './windows/styles-excel-diff.js'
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
.sage-desktop [hidden] { display: none !important; }
.sage-desktop button, .sage-desktop input, .sage-desktop textarea, .sage-desktop select { font: inherit; color: inherit; }
.sage-desktop button { border: 0; background: none; cursor: pointer; transition: background-color var(--sage-motion), border-color var(--sage-motion); }
.sage-desktop button:hover:not(:disabled) { background: var(--sage-bubble); }
.sage-desktop button:disabled { cursor: not-allowed; color: var(--sage-disabled-text); }
.sage-desktop button:focus-visible, .sage-desktop input:focus-visible, .sage-desktop textarea:focus-visible, .sage-desktop select:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop svg { flex-shrink: 0; }
.sage-desktop p, .sage-desktop h1, .sage-desktop h2, .sage-desktop h3 { margin: 0; }
.sage-sr-only, .sg-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -4px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }

/* Brand SVG semantic fills */
.sage-desktop .sage-ribbon-body { color: var(--sage-brand-action); }
.sage-desktop .sage-ribbon-upper { color: var(--sage-brand); }
.sage-desktop .sage-ribbon-fold { color: var(--sage-brand-border); }
.sage-desktop .sage-ribbon-lower { color: var(--sage-brand); }
.sage-desktop .sage-ribbon-star { color: var(--sage-brand-border); }
.sage-desktop .sage-wordmark-path { color: var(--sage-highlight); }

.sage-desktop.product-window { min-width: 0; display: flex; height: 100dvh; padding: 0; background: var(--sage-canvas); position: relative; }
/* The trial banner is a fixed body-level bar; offset the window so the top bar, ReadStatus
   and page headers are never clipped underneath it. */
body:has(#sage-trial-banner) .sage-desktop.product-window { padding-top: 36px; }
.sage-desktop .product-sidebar { width: 256px; flex-shrink: 0; display: flex; flex-direction: column; background: var(--sage-sidebar); border-right: 1px solid var(--sage-border); transition: width var(--sage-motion); }
.sage-desktop .sidebar-top { height: 42px; flex-shrink: 0; padding: 16px 12px 0; display: flex; align-items: center; justify-content: space-between; }
.sage-desktop .sidebar-top .icon-button { width: 28px; height: 28px; border-radius: 6px; }
.sage-desktop .sg-brand-row { padding: 20px 8px 16px; display: flex; align-items: center; }
.sage-desktop .sidebar-content { padding: 0 12px 12px; display: flex; flex-direction: column; flex: 1; min-height: 0; overflow-y: auto; overflow-x: visible; }
.sage-desktop .sidebar-row { min-height: 34px; width: 100%; padding: 0 12px; display: flex; align-items: center; gap: 12px; border-radius: 6px; text-align: left; font-size: var(--sage-fs-body); font-weight: 400; color: var(--sage-muted); margin-bottom: 4px; }
.sage-desktop .sidebar-row svg { color: var(--sage-muted); }
.sage-desktop .sidebar-row:hover:not(:disabled) { background: var(--sage-bubble); }
.sage-desktop .sidebar-row.new-task { background: var(--sage-surface); border: 1px solid var(--sage-border); min-height: 36px; border-radius: 10px; font-weight: 500; color: var(--sage-ink); margin-bottom: 12px; }
.sage-desktop .sidebar-row.active { background: var(--sage-overlay); color: var(--sage-ink); font-weight: 500; }
.sage-desktop .sidebar-row.active svg { color: var(--sage-ink); }
.sage-desktop .sidebar-label { margin: 12px 4px 4px 12px; font-size: var(--sage-fs-sm); font-weight: 500; letter-spacing: 0.02em; display: flex; align-items: center; justify-content: space-between; color: var(--sage-muted); }
.sage-desktop .icon-button { height: 28px; width: 28px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; border-radius: 6px; padding: 4px; color: var(--sage-muted); }
.sage-desktop .sidebar-label .icon-button { width: 28px; height: 28px; }
.sage-desktop .workspace-mark { background: none; width: 15px; height: 15px; flex-shrink: 0; display: grid; place-items: center; color: var(--sage-muted); }
.sage-desktop .workspace-row { min-height: 30px; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); gap: 8px; }
.sage-desktop .workspace-row > span:nth-child(2) { min-width: 0; overflow-wrap: anywhere; }
.sage-desktop .workspace-row > svg { margin-left: auto; }
.sage-desktop .sidebar-bottom { margin-top: auto; padding-top: 16px; }
.sage-desktop .sidebar-divider { height: 1px; background: var(--sage-divider); margin: 8px 4px; }
.sage-desktop .account-row { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 44px; padding: 0 8px; border-radius: 10px; text-align: left; }
.sage-desktop .account-row:hover:not(:disabled), .sage-desktop .account-row[aria-expanded="true"] { background: var(--sage-overlay); }
.sage-desktop .account-row strong { font-size: var(--sage-fs-body); font-weight: 500; display: block; color: var(--sage-ink); }
.sage-desktop .account-row small { font-size: var(--sage-fs-sm); color: var(--sage-faint); display: block; margin-top: 4px; }
.sage-desktop .account-row > svg { margin-left: auto; color: var(--sage-muted); }
.sage-desktop .avatar { height: 28px; width: 28px; flex-shrink: 0; display: grid; place-items: center; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-sm); font-weight: 600; border-radius: 50%; }
.sage-desktop .product-sidebar.collapsed { width: 52px; }
.sage-desktop .product-sidebar.collapsed .sidebar-top { padding: 12px 8px; justify-content: center; }
.sage-desktop .product-surface { background: var(--sage-canvas); flex: 1; min-width: 0; position: relative; overflow: auto; }
.sage-desktop .home-page { height: 100%; min-height: 100%; display: flex; flex-direction: column; }
.sage-desktop .text-button { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; padding: 8px 12px; border-radius: 6px; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-muted); }
.sage-desktop .primary-button, .sage-desktop .sg-button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 32px; padding: 8px 16px; border-radius: 6px; background: var(--sage-primary); color: var(--sage-primary-text); font-size: var(--sage-fs-body-sm); line-height: 1.4; font-weight: 500; text-decoration: none; }
.sage-desktop .primary-button:hover:not(:disabled), .sage-desktop .sg-button:hover:not(:disabled) { background: var(--sage-action-hover); color: var(--sage-action-text); }
.sage-desktop .primary-button:active:not(:disabled), .sage-desktop .sg-button:active:not(:disabled) { background: var(--sage-action-pressed); color: var(--sage-action-text); }
.sage-desktop .primary-button:disabled, .sage-desktop .sg-button:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sage-desktop .sg-button-secondary { border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: transparent; color: var(--sage-muted); padding: 8px 16px; min-height: 32px; font-size: var(--sage-fs-body-sm); }
.sage-desktop .danger-button { color: var(--sage-danger); border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 8px 16px; min-height: 32px; }
.sage-desktop .switch-pill { position: relative; display: inline-flex; align-items: center; padding: 4px; width: 36px; height: 22px; border-radius: 999px; background: var(--sage-disabled); border: 1px solid var(--sage-border-tertiary); flex-shrink: 0; transition: background var(--sage-motion), border-color var(--sage-motion); }
.sage-desktop .switch-pill::after { content: ""; width: 14px; height: 14px; border-radius: 50%; background: var(--sage-faint); transition: transform var(--sage-motion), background var(--sage-motion); }
.sage-desktop .switch-pill.active, .sage-desktop .switch-pill[aria-checked="true"] { background: var(--sage-action); border-color: var(--sage-action-hover); }
.sage-desktop .switch-pill.active::after, .sage-desktop .switch-pill[aria-checked="true"]::after { transform: translateX(14px); background: var(--sage-action-text); }
.sage-desktop .welcome-content { width: min(1360px, calc(100% - 56px)); margin: 8px auto 16px; flex-shrink: 0; }
.sage-desktop .welcome-heading { display: flex; flex-direction: column; align-items: center; justify-content: center; margin-bottom: 12px; gap: 8px; text-align: center; }
.sage-desktop .welcome-heading h1 { font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; color: var(--sage-ink); }
.sage-desktop .welcome-heading p { font-size: var(--sage-fs-body-sm); color: var(--sage-muted); margin: 0; }
.sage-desktop .sg-task-kicker { font-size: var(--sage-fs-body-sm); color: var(--sage-canvas-tertiary); text-align: center; }
.sage-desktop .tree-stamp { width: 44px; flex-shrink: 0; display: flex; justify-content: center; color: var(--sage-brand); }
.sage-desktop .tree-stamp svg { display: block; width: 100%; height: auto; }
.sage-desktop .activity-card { padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .home-composer { width: min(1360px, calc(100% - 56px)); margin: 0 auto 24px; flex-shrink: 0; }
.sage-desktop .home-composer > p { text-align: center; font-size: var(--sage-fs-sm); color: var(--sage-faint); margin-top: 12px; }
.sage-desktop .composer { border: 1px solid var(--sage-border-tertiary); border-radius: 14px; background: var(--sage-surface); box-shadow: var(--sage-shadow); padding: 16px 16px 12px; transition: border-color var(--sage-motion); }
.sage-desktop .composer:focus-within { border-color: var(--sage-field-border); }
.sage-desktop .composer-with-context { position: relative; }
.sage-desktop .composer textarea { display: block; resize: none; border: 0; outline: none; background: var(--sage-surface); width: 100%; min-height: 28px; max-height: 240px; field-sizing: content; font-size: var(--sage-fs-body); line-height: 24px; padding: 4px; color: var(--sage-ink); }
.sage-desktop .composer textarea::placeholder { color: var(--sage-faint); }
.sage-desktop .composer-toolbar { display: flex; justify-content: space-between; align-items: center; min-height: 37px; gap: 8px; margin-top: 8px; }
.sage-desktop .composer-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.sage-desktop .send-button { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; min-width: 36px; height: 36px; padding: 0; border-radius: 10px; background: var(--sage-primary); color: var(--sage-primary-text); font-weight: 500; white-space: nowrap; }
.sage-desktop .send-button:not(:disabled):hover { background: var(--sage-action-hover); color: var(--sage-action-text); box-shadow: 0 0 0 1px var(--sage-focus); }
.sage-desktop .send-button:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sage-desktop .composer-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 4px 0 8px; }
.sage-desktop .composer-mode-chip { display: inline-flex; align-items: center; gap: 4px; font-size: var(--sage-fs-sm); color: var(--sage-ink); background: var(--sage-raised); border: 0; border-radius: 6px; padding: 4px 8px 4px 12px; }
.sage-desktop .composer-mode-chip button { display: inline-flex; align-items: center; justify-content: center; min-width: 24px; min-height: 24px; margin: -4px -4px -4px 0; font-size: var(--sage-fs-xs); color: var(--sage-muted); border-radius: 999px; }
.sage-desktop .composer-mode-chip button:hover { color: var(--sage-ink); background: var(--sage-overlay); }
.sage-desktop .composer-mode-chip[data-attachment-stage] { background: var(--sage-attachment); }
.sage-desktop .shell-topline .sidebar-badge { background: var(--sage-unread); color: var(--sage-unread-text); }
.sage-desktop .composer-site-tag { color: var(--sage-faint); flex-shrink: 0; }
.sage-desktop .relative { position: relative; }
.sage-desktop .small-menu { position: absolute; bottom: 100%; left: 0; min-width: 196px; max-height: min(320px, 60dvh); overflow-y: auto; z-index: 40; background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: 14px; padding: 8px; box-shadow: var(--sage-shadow); }
.sage-desktop .small-menu button { text-align: left; width: 100%; padding: 8px 12px; font-size: var(--sage-fs-body-sm); border-radius: 6px; }
.sage-desktop .small-menu.context-menu { width: 224px; max-width: calc(100vw - 60px); max-height: min(390px, 60dvh); overflow: auto; bottom: calc(100% + 8px); }
.sage-desktop .small-menu.context-menu > button { display: flex; align-items: center; justify-content: space-between; gap: 16px; font-size: var(--sage-fs-body-sm); min-height: 36px; }
.sage-desktop .composer-context-item { display: flex; align-items: center; gap: 8px; min-width: 0; }
.sage-desktop .context-menu small { font-size: var(--sage-fs-xs); color: var(--sage-faint); }
.sage-desktop .composer-local-note { font-size: var(--sage-fs-sm); line-height: 1.6; color: var(--sage-muted); border-top: 1px solid var(--sage-divider); padding: 8px 0 4px; margin: 8px 0 0; overflow-wrap: anywhere; }
.sage-desktop .desktop-read { width: min(1360px, calc(100% - 56px)); margin: 8px auto 12px; padding: 8px 16px; border: 1px solid var(--sage-border); border-radius: 10px; display: flex; align-items: center; gap: 12px; background: var(--sage-raised); }
.sage-desktop .desktop-read[data-desktop-read="read"] { padding: 8px 12px; border-color: var(--sage-divider-hairline); background: var(--sage-surface); }
.sage-desktop .home-page > .desktop-read:first-child { margin-top: 20px; }
.sage-desktop .desktop-read[data-desktop-read="read"] #desktop-read-status strong { color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-desktop #desktop-read-status { min-width: 0; display: grid; gap: 4px; color: var(--sage-muted); font-size: var(--sage-fs-sm); overflow-wrap: anywhere; }
.sage-desktop #desktop-read-status strong { color: var(--sage-ink); font-weight: 500; font-size: var(--sage-fs-body-sm); }
.sage-desktop [data-desktop-read="blocked"] #desktop-read-status strong { color: var(--sage-warning); }
.sage-desktop #desktop-read-retry { margin-left: auto; flex-shrink: 0; border: 1px solid var(--sage-border); }
.sage-desktop .outstanding-feature { padding: 32px 0; }
.sage-desktop .outstanding-feature h1 { font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; }
.sage-desktop .outstanding-feature p { margin: 12px 0; color: var(--sage-muted); font-size: var(--sage-fs-body); }
.sage-desktop .workspace-page { width: min(1360px, calc(100% - 56px)); margin: 0 auto 28px; padding: var(--sage-density-main-padding) 0; display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.sage-desktop .workspace-list { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sage-density-row-gap); }
.sage-desktop .workspace-note { margin: 8px 0 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .workspace-rules { flex-basis: 100%; display: grid; gap: 8px; padding: 12px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: var(--sage-radius); background: var(--sage-raised); }
.sage-desktop .workspace-rules-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.sage-desktop .workspace-rule-entry { display: grid; gap: 4px; padding: 8px 12px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .workspace-rule-entry strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .workspace-rule-entry small { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .workspace-rule-body { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); white-space: pre-wrap; overflow-wrap: anywhere; }
.sage-desktop .workspace-rule-history { margin: 4px 0 0; padding-left: 20px; display: grid; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .workspace-rule-history li { display: grid; gap: 4px; }
.sage-desktop .workspace-rules textarea { width: 100%; font: inherit; color: var(--sage-ink); background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: var(--sage-radius); padding: 8px 8px; resize: vertical; }
.sage-desktop .workspace-create { display: flex; flex-direction: column; gap: 12px; margin: 0; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .workspace-create h2 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .workspace-create-field { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .workspace-create-field > span { flex-shrink: 0; }
.sage-desktop .workspace-create-field input { flex: 1; min-width: 140px; max-width: 240px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .workspace-create-field [aria-pressed] { padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-desktop .workspace-create-field [aria-pressed].active { color: var(--sage-ink); background: var(--sage-overlay); border-color: var(--sage-brand); font-weight: 600; }
.sage-desktop .new-matter { display: flex; flex-direction: column; gap: 12px; margin-top: 12px; padding: 16px 20px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); min-width: 0; }
.sage-desktop .new-matter h2 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .new-matter-field { display: flex; flex-direction: column; gap: 8px; min-width: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .new-matter-field textarea, .sage-desktop .new-matter-field input { width: 100%; min-width: 0; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); resize: vertical; }
.sage-desktop .new-matter-field textarea:focus-visible, .sage-desktop .new-matter-field input:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .new-matter-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.sage-desktop .new-matter-card { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); min-width: 0; }
.sage-desktop .new-matter-card p { margin: 0; overflow-wrap: anywhere; }
.sage-desktop .new-matter-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .new-matter-steps { display: flex; gap: 4px; margin: 0; padding: 0; list-style: none; }
.sage-desktop .new-matter-steps li { padding: 4px 12px; border-radius: 999px; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .new-matter-steps li[data-done] { color: var(--sage-muted); }
.sage-desktop .new-matter-steps li[aria-current="step"] { background: var(--sage-raised); color: var(--sage-ink); font-weight: 600; }
.sage-desktop .new-matter-step-hint { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .welcome-content.search-page { width: min(1360px, calc(100% - 56px)); margin: 0 auto 28px; padding: 28px 0; display: flex; flex-direction: column; gap: 16px; }
.sage-desktop .search-page > .text-button { align-self: flex-start; border: 1px solid var(--sage-border-tertiary); padding: 8px 16px; border-radius: 999px; }
.sage-desktop .search-page { padding: var(--sage-density-main-padding); min-width: 0; }
.sage-desktop .search-page h1 { font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; }
.sage-desktop .search-form { display: flex; align-items: center; gap: 12px; min-width: 0; margin: 16px 0 0; }
.sage-desktop .search-form textarea { flex: 1; min-width: 0; resize: vertical; border: 1px solid var(--sage-border-tertiary); border-radius: var(--sage-radius); background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body); line-height: 22px; padding: 8px 12px; min-block-size: 40px; min-height: 40px; max-height: 120px; overflow-wrap: anywhere; }
.sage-desktop .search-form textarea::placeholder { color: var(--sage-faint); }
.sage-desktop .search-form button { flex-shrink: 0; min-height: 40px; border: 0; border-radius: 999px; background: var(--sage-primary); color: var(--sage-primary-text); font-weight: 500; padding: 8px 20px; }
.sage-desktop .search-form button:hover:not(:disabled) { background: var(--sage-action-hover); color: var(--sage-action-text); }
.sage-desktop .search-form button:active:not(:hover):not(:disabled) { background: var(--sage-action); color: var(--sage-action-text); }
.sage-desktop .search-form button:disabled { background: var(--sage-action); color: var(--sage-action-text); }
.sage-desktop .search-section { min-width: 0; margin-top: 24px; }
.sage-desktop .search-section h2 { margin: 0 0 12px; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-muted); }
.sage-desktop .search-hits, .sage-desktop .search-sessions { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sage-density-row-gap); min-width: 0; }
.sage-desktop .search-hit, .sage-desktop .search-session { min-width: 0; display: grid; gap: 4px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .search-hit strong { min-width: 0; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .search-hit small { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .search-hit code, .sage-desktop .search-session code { min-width: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .search-session span { min-width: 0; font-size: var(--sage-fs-body); color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .search-result-active { background: var(--sage-overlay); border-color: var(--sage-brand); }
.sage-desktop .search-hit:focus-visible, .sage-desktop .search-session:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .search-note { margin: 16px 0 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .search-note code { color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .settings-appearance { min-width: 0; display: grid; gap: 24px; padding: 0; }
.sage-desktop .settings-appearance header { margin-bottom: 0; }
.sage-desktop .settings-appearance h2 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; }
.sage-desktop .settings-appearance header p, .sage-desktop .settings-appearance [role="status"] { margin-top: 12px; color: var(--sage-muted); font-size: var(--sage-fs-body); overflow-wrap: anywhere; }
.sage-desktop .settings-appearance fieldset { min-width: 0; display: grid; gap: 0; margin: 0; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .settings-appearance legend { padding: 0; margin-bottom: 8px; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .settings-appearance label { min-width: 0; display: grid; grid-template-columns: minmax(110px, 1fr) minmax(140px, 1fr); align-items: center; gap: var(--sage-density-row-gap); padding: 12px 0; font-size: var(--sage-fs-body); }
.sage-desktop .settings-appearance label + label { border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .settings-appearance select { min-width: 0; min-height: 38px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 8px 12px; background: var(--sage-surface); font-size: var(--sage-fs-body-sm); }
.sage-desktop .settings-appearance button[type="submit"] { justify-self: end; min-height: 40px; margin-top: 16px; padding: 8px 20px; border: 0; border-radius: 999px; background: var(--sage-action); color: var(--sage-action-text); font-weight: 500; }
.sage-desktop .settings-appearance .appearance-style-block { display: grid; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--sage-divider-hairline); }
.sage-desktop .settings-appearance .appearance-field-label { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .settings-appearance .style-card-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; min-width: 0; }
.sage-desktop .settings-appearance .style-card { display: grid; gap: 8px; min-width: 0; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); text-align: left; }
.sage-desktop .settings-appearance .style-card.is-selected { border-color: var(--sage-brand); box-shadow: inset 0 0 0 1px var(--sage-brand); }
.sage-desktop .settings-appearance .style-card-preview { height: 36px; border-radius: 6px; border-top: 3px solid var(--sage-action); background: var(--sage-raised); }
.sage-desktop .settings-appearance .style-card-name { font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .settings-appearance .style-card-description { font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .settings-appearance .appearance-inline-row { display: grid; grid-template-columns: minmax(110px, 1fr) minmax(0, 1fr); align-items: center; gap: var(--sage-density-row-gap); padding: 12px 0; border-bottom: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-body); }
.sage-desktop .settings-appearance .appearance-choice-row { display: flex; flex-wrap: wrap; gap: 8px; min-width: 0; }
.sage-desktop .settings-appearance .appearance-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.sage-desktop .settings-appearance .appearance-actions button[type="submit"] { justify-self: auto; margin-top: 0; }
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
.sage-desktop .settings-nav-group { display: grid; gap: 4px; }
.sage-desktop .settings-nav-group-label { margin: 12px 8px 4px; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-faint); }
.sage-desktop .settings-nav ul { display: grid; gap: 4px; margin: 4px 0 0; padding: 0; list-style: none; }
.sage-desktop .settings-nav ul button { display: block; width: 100%; text-align: left; padding: 8px 12px; border-radius: 10px; font-size: var(--sage-fs-body); color: var(--sage-ink); }
.sage-desktop .settings-nav ul button:hover:not(:disabled) { background: var(--sage-bubble); }
.sage-desktop .settings-nav button[aria-current="page"] { font-weight: 600; color: var(--sage-ink); background: var(--sage-overlay); border-radius: 10px; }
.sage-desktop .settings-search { display: grid; gap: 8px; font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-muted); }
.sage-desktop .settings-search input { min-width: 0; min-height: 38px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 8px 12px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .settings-nav-empty { margin: 0; color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .settings-pane { min-width: 0; width: 100%; max-width: 100%; margin: 0; }
.sage-desktop .settings-observed { min-width: 0; display: grid; gap: 24px; }
.sage-desktop .settings-observed h2 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; color: var(--sage-ink); }
.sage-desktop .settings-observed header p, .sage-desktop .settings-observed-note { margin: 12px 0 0; color: var(--sage-muted); font-size: var(--sage-fs-body); overflow-wrap: anywhere; }
.sage-desktop .settings-observed-detail { display: block; margin-top: 8px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); overflow-wrap: anywhere; }
.sage-desktop .settings-observed-group { min-width: 0; display: grid; gap: 8px; padding: 0; border: 0; background: none; box-shadow: none; }
.sage-desktop .settings-observed-group.settings-observed-card { padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .settings-observed-group h3 { margin: 0; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-faint); }
.sage-desktop .settings-observed-group ul { display: grid; margin: 0; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); list-style: none; }
.sage-desktop .settings-observed-group li + li { border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .settings-observed-row { min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 12px 0; }
.sage-desktop .settings-row-tile { width: 32px; height: 32px; flex-shrink: 0; display: inline-grid; place-items: center; border-radius: 10px; background: var(--sage-bubble); color: var(--sage-brand); }
.sage-desktop .settings-row-text { min-width: 0; flex: 1 1 200px; display: grid; gap: 4px; }
.sage-desktop .settings-row-text strong { font-weight: 500; font-size: var(--sage-fs-body); color: var(--sage-ink); }
.sage-desktop .settings-row-text small { font-variant-numeric: tabular-nums; }
.sage-desktop .settings-observed-row small { color: var(--sage-muted); font-size: var(--sage-fs-sm); line-height: 18px; overflow-wrap: anywhere; }
.sage-desktop .settings-observed-state { padding: 4px 8px; border-radius: 6px; background: var(--sage-bubble); font-size: var(--sage-fs-xs); color: var(--sage-tag-text); white-space: nowrap; flex-shrink: 0; }
.sage-desktop .settings-profile-identity { display: flex; align-items: center; gap: 12px; }
.sage-desktop .settings-profile-identity span { display: grid; }
.sage-desktop .settings-profile-avatar { width: 36px; height: 36px; display: inline-grid; place-items: center; border-radius: 50%; border: 1px solid var(--sage-border); background: var(--sage-brand-action); color: var(--sage-action-text); font-weight: 600; }
.sage-desktop .settings-observed-row > .text-button { border: 1px solid var(--sage-border-tertiary); background: var(--sage-surface); color: var(--sage-ink); border-radius: 6px; padding: 4px 12px; font-size: var(--sage-fs-sm); }
.sage-desktop .settings-observed-row > .text-button:hover:not(:disabled) { background: var(--sage-action); color: var(--sage-action-text); border-color: var(--sage-action-hover); }
.sage-desktop .settings-inline-input { display: flex; align-items: center; gap: 8px; }
.sage-desktop .settings-inline-input .text-button { border: 1px solid var(--sage-border-tertiary); background: var(--sage-action); color: var(--sage-action-text); border-radius: 6px; padding: 8px 12px; font-size: var(--sage-fs-sm); }
.sage-desktop .settings-models-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-desktop .settings-models-credential, .sage-desktop .settings-models-list { display: grid; gap: 12px; margin: 0; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); list-style: none; }
.sage-desktop .settings-models-credential h3 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; }
.sage-desktop .settings-models-credential p { margin: 0; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.sage-desktop .settings-models-row { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: var(--sage-density-row-gap); padding: 12px 0; }
.sage-desktop .settings-models-row + .settings-models-row { border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .settings-models-row-main { min-width: 0; display: grid; gap: 4px; }
.sage-desktop .settings-models-row-main strong { font-weight: 500; font-size: var(--sage-fs-body); overflow-wrap: anywhere; }
.sage-desktop .settings-models-row-sub, .sage-desktop .settings-models-row-meta { font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .settings-models-status { font-size: var(--sage-fs-sm); min-width: 0; overflow-wrap: anywhere; }
.sage-desktop .settings-models-row-actions { flex: 0 0 auto; position: relative; }
.sage-desktop .settings-models-status-ok { color: var(--sage-success); }
.sage-desktop .settings-models-status-warn { color: var(--sage-warning); }
.sage-desktop .settings-models-status-bad { color: var(--sage-danger); }
/* ADR-0437 D7: the undo bar had no rule; reserved height keeps it from reflowing. */
.sage-desktop .settings-observed-note-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 40px; padding: 8px 0; flex-wrap: wrap; }
.sage-desktop .settings-observed-note-bar > .settings-observed-note { margin: 0; min-width: 0; flex: 1 1 auto; overflow-wrap: anywhere; }
.sage-desktop .settings-observed-note-bar > .text-button { flex: 0 0 auto; }
/* S069: the notification matrix and its toggle rows reuse the observed-group card language. */
.sage-desktop .settings-notification-matrix { width: 100%; border-collapse: collapse; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); overflow: hidden; }
.sage-desktop .settings-notification-matrix th, .sage-desktop .settings-notification-matrix td { padding: 12px 16px; text-align: left; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .settings-notification-matrix thead th { font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-faint); background: var(--sage-bubble); }
.sage-desktop .settings-notification-matrix tbody th { font-weight: 500; }
.sage-desktop .settings-notification-matrix tbody th small { display: block; margin-top: 4px; font-weight: 400; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .settings-notification-matrix tbody tr + tr th, .sage-desktop .settings-notification-matrix tbody tr + tr td { border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .settings-notification-matrix td { text-align: center; }
.sage-desktop .settings-toggle-row { display: flex; align-items: center; gap: 12px; min-height: 40px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); font-size: var(--sage-fs-body-sm); color: var(--sage-ink); cursor: pointer; }
.sage-desktop .settings-toggle-row input { accent-color: var(--sage-brand); }
.sage-desktop .settings-notification-window { margin: 0; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); font-size: var(--sage-fs-body-sm); color: var(--sage-ink); font-variant-numeric: tabular-nums; }
.sage-desktop .settings-notification-window input[type="time"] { margin-left: 8px; font: inherit; color: var(--sage-ink); background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 4px 8px; }

/* Sage 2.0 UI Kit Account Menu & About Dialog */
.sage-desktop .account-root { position: relative; }
.sage-desktop .small-menu.account-menu, .sage-desktop .sg-account-menu { width: 100%; min-width: 196px; max-width: calc(100vw - 24px); max-height: min(520px, 75dvh); overflow-y: auto; bottom: calc(100% + 8px); left: 0; padding: 12px; border-radius: 14px; border: 1px solid var(--sage-border-tertiary); background: var(--sage-surface); box-shadow: var(--sage-shadow); }
.sage-desktop .sg-account-profile { display: flex; align-items: center; gap: 12px; padding: 8px; margin-bottom: 8px; }
.sage-desktop .sg-account-profile .sg-account-avatar { width: 34px; height: 34px; }
.sage-desktop .sg-account-profile strong { display: block; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); margin-bottom: 4px; }
.sage-desktop .account-menu-status { margin: 0; font-size: var(--sage-fs-xs); color: var(--sage-faint); overflow-wrap: anywhere; display: block; }
.sage-desktop .sg-menu-item { width: 100%; min-height: 40px; display: flex; align-items: center; gap: 12px; padding: 8px 12px; border: 0; border-radius: 10px; background: transparent; color: var(--sage-ink); text-align: left; font-size: var(--sage-fs-body); line-height: 22px; font-weight: 500; }
.sage-desktop .sg-menu-item:hover:not(:disabled) { background: var(--sage-bubble); }
.sage-desktop .sg-menu-item[data-danger="true"] { color: var(--sage-danger); }
.sage-desktop .sg-menu-item > svg:last-child:not(:first-child) { margin-left: auto; color: var(--sage-faint); }
.sage-desktop .sg-dialog-backdrop { position: fixed; inset: 0; z-index: 80; display: grid; place-items: center; background: color-mix(in oklab, var(--sage-canvas) 65%, transparent); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); }
.sage-desktop .sg-dialog { position: relative; width: 560px; max-width: calc(100vw - 32px); max-height: calc(100dvh - 48px); overflow: auto; padding: 24px; display: flex; flex-direction: column; gap: 12px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); color: var(--sage-ink); box-shadow: var(--sage-shadow); }
.sage-desktop .sg-dialog.knowledge-dialog, .sage-desktop .sg-dialog.automation-dialog { width: auto; }
.sage-desktop .sg-about { min-height: 480px; padding: 44px 40px 28px; display: flex; flex-direction: column; justify-content: center; }
.sage-desktop .sg-dialog-close { position: absolute; right: 14px; top: 14px; }
.sage-desktop .sg-about-content { text-align: center; }
.sage-desktop .sg-about-mark { display: inline-flex; justify-content: center; margin: 0 auto; }
.sage-desktop .sg-about-content h2 { font-size: var(--sage-fs-display); font-weight: 600; margin: 16px 0 32px; color: var(--sage-ink); }
.sage-desktop .sg-about-content dl { display: grid; grid-template-columns: 80px 1fr; gap: 16px; text-align: left; margin: 0 0 24px; font-size: var(--sage-fs-body); }
.sage-desktop .sg-about-content dt { color: var(--sage-faint); }
.sage-desktop .sg-about-content dd { margin: 0; color: var(--sage-ink); }
.sage-desktop .sg-divider { height: 1px; background: var(--sage-border); border: 0; margin: 28px 0 20px; }
.sage-desktop .sg-about-content > p { color: var(--sage-faint); font-size: var(--sage-fs-sm); margin: 0; }

/* Sage 2.0 UI Kit Experts Page & Employee Profile (4-column grid, 88px avatar, role-first hierarchy) */
.sage-desktop .experts-page { min-width: 0; display: flex; flex-direction: column; gap: 16px; padding: 28px 32px; overflow-y: auto; }
.sage-desktop .experts-header, .sage-desktop .sg-heading-row { display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: 20px; }
.sage-desktop .experts-header h1 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; letter-spacing: -0.02em; color: var(--sage-ink); }
.sage-desktop .experts-header p { margin: 8px 0 8px; font-size: var(--sage-fs-body); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .experts-header-actions { position: relative; display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.sage-desktop .experts-count, .sage-desktop .experts-result-count { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .sg-create { position: relative; display: inline-flex; align-items: center; gap: 8px; background: var(--sage-primary); border: 0; border-radius: 6px; min-height: 36px; padding: 0 16px; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-primary-text); }
.sage-desktop .sg-create:hover:not(:disabled) { background: var(--sage-action-hover); color: var(--sage-action-text); }
.sage-desktop .sg-create:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sage-desktop .sg-popover { position: absolute; right: 0; top: calc(100% + 8px); width: 246px; max-width: calc(100vw - 24px); padding: 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-surface); box-shadow: var(--sage-shadow); z-index: 41; text-align: left; }
.sage-desktop .sg-popover strong { display: block; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .sg-popover p { font-size: var(--sage-fs-sm); line-height: 19px; margin: 8px 0 0; color: var(--sage-muted); }
.sage-desktop .experts-tools, .sage-desktop .sg-toolbar { min-width: 0; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 16px; padding-bottom: 16px; border-bottom: 1px solid var(--sage-border); }
.sage-desktop .experts-filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.sage-desktop .experts-filters button { min-height: 40px; padding: 8px 16px; border-radius: 6px; font-size: var(--sage-fs-body-sm); line-height: 20px; color: var(--sage-muted); background: transparent; }
.sage-desktop .experts-filters button:hover:not(:disabled) { background: var(--sage-raised); }
.sage-desktop .experts-filters button[aria-pressed="true"] { color: var(--sage-ink); background: var(--sage-overlay); font-weight: 600; }
.sage-desktop .experts-tools-side { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; min-width: 0; max-width: 100%; }
.sage-desktop .experts-domain-filter { order: -1; box-sizing: border-box; height: 38px; min-height: 38px; width: auto; max-width: 220px; min-width: 0; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); line-height: 20px; }
.sage-desktop .experts-search, .sage-desktop .sg-input-wrap { position: relative; display: flex; align-items: center; width: min(320px, 100%); min-width: 0; color: var(--sage-faint); }
.sage-desktop .sg-input-wrap > svg:first-of-type { position: absolute; left: 12px; pointer-events: none; color: var(--sage-faint); }
.sage-desktop .experts-search input { box-sizing: border-box; width: 100%; min-width: 0; height: 38px; min-height: 38px; padding: 8px 36px 8px 40px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); line-height: 20px; }
.sage-desktop .experts-search input::placeholder { color: var(--sage-faint); }
.sage-desktop .expert-catalogue-note, .sage-desktop .sg-directory-note { display: flex; align-items: center; gap: 8px; color: var(--sage-faint); font-size: var(--sage-fs-sm); line-height: 18px; overflow-wrap: anywhere; }
.sage-desktop .experts-sections { display: flex; flex-direction: column; gap: 24px; }
.sage-desktop .experts-group-title { display: flex; align-items: baseline; gap: 12px; margin: 0 0 16px; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; color: var(--sage-ink); }
.sage-desktop .experts-group-title .extensions-count { font-size: var(--sage-fs-sm); font-weight: 400; color: var(--sage-faint); }
.sage-desktop .sg-employee-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 16px; margin: 0; padding: 4px; list-style: none; }
/* Keep group columns aligned, capped at six without changing the user's content width. */
.sage-desktop .experts-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, max(196px, calc((100% - 60px) / 6))), 1fr)); gap: 12px; margin: 0; padding: 4px; list-style: none; }
.sage-desktop .expert-card, .sage-desktop .sg-employee-card { min-width: 0; min-height: 316px; display: flex; flex-direction: column; align-items: stretch; gap: 0; padding: 20px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); box-shadow: none; text-align: left; transition: border-color var(--sage-motion); }
.sage-desktop .expert-card { cursor: pointer; min-height: 0; padding: 12px; }
.sage-desktop .expert-card .sg-identity { min-height: 0; align-items: flex-start; }
.sage-desktop .expert-card .expert-directory-avatar { width: 48px; height: 48px; }
.sage-desktop .expert-card .expert-avatar-initial { font-size: 20px; }
.sage-desktop .expert-card .expert-role-heading { margin-bottom: 4px; font-size: var(--sage-fs-section); line-height: 1.35; }
.sage-desktop .expert-card .expert-alias { font-size: var(--sage-fs-sm); line-height: 18px; }
.sage-desktop .expert-card .expert-mission { min-height: 0; flex: none; margin: 12px 0; line-height: 20px; }
.sage-desktop .expert-card .expert-actions { gap: 8px; justify-content: space-between; flex-wrap: wrap; }
.sage-desktop .expert-card .expert-runtime-tag { font-size: var(--sage-fs-sm); white-space: normal; overflow-wrap: anywhere; }
.sage-desktop .expert-card .expert-actions .sg-button { width: auto; min-height: 32px; padding: 4px 8px; margin-left: auto; }
.sage-desktop .expert-card:hover { border-color: var(--sage-action-hover); }
.sage-desktop .sg-identity { display: flex; align-items: center; gap: 12px; min-height: 88px; }
.sage-desktop .sg-identity-text { min-width: 0; flex: 1; }
.sage-desktop .sg-avatar { display: inline-flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: 14px; background: var(--sage-raised); overflow: hidden; flex-shrink: 0; }
.sage-desktop .sg-avatar--88 { width: 88px; height: 88px; border-radius: 14px; }
.sage-desktop .sg-avatar--128 { width: 128px; height: 128px; border-radius: 14px; flex-shrink: 0; }
.sage-desktop .expert-avatar { width: 100%; height: 100%; display: block; object-fit: cover; border-radius: 14px; }
.sage-desktop .expert-avatar.sg-avatar--128 { width: 128px; height: 128px; border-radius: 14px; flex-shrink: 0; }
.sage-desktop .expert-avatar-initial { display: inline-flex; align-items: center; justify-content: center; width: 100%; height: 100%; font-size: 34px; font-weight: 600; color: var(--sage-muted); background: var(--sage-raised); border-radius: 14px; user-select: none; }
.sage-desktop .expert-avatar-initial--128 { width: 128px; height: 128px; border-radius: 14px; flex-shrink: 0; font-size: 48px; }
.sage-desktop .expert-role-heading { margin: 0 0 8px; font-size: var(--sage-fs-page); line-height: 1.35; font-weight: 600; letter-spacing: -0.015em; color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .expert-alias, .sage-desktop .sg-employee-name { margin: 0; font-size: var(--sage-fs-body); line-height: 23px; font-weight: 400; color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .expert-mission, .sage-desktop .sg-mission { margin: 16px 0 12px; font-size: var(--sage-fs-body); line-height: 24px; font-weight: 400; color: var(--sage-muted); flex: 1; min-height: 72px; overflow-wrap: anywhere; }
.sage-desktop .sg-traits { display: flex; align-items: flex-start; gap: 8px; flex-wrap: wrap; margin: 0 0 16px; min-height: 26px; }
.sage-desktop .sg-tag { display: inline-flex; align-items: center; padding: 4px 8px; border-radius: 6px; font-size: var(--sage-fs-xs); line-height: 16px; font-weight: 400; color: var(--sage-tag-text); background: var(--sage-bubble); white-space: nowrap; }
.sage-desktop .expert-actions { display: flex; justify-content: center; width: 100%; margin-top: auto; padding-top: 4px; }
.sage-desktop .expert-actions .sg-button { width: 100%; }
.sage-desktop .experts-empty, .sage-desktop .sg-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 36px 20px; border: 1px dashed var(--sage-border); border-radius: var(--sage-radius); color: var(--sage-faint); text-align: center; }
.sage-desktop .sg-empty h3 { font-size: var(--sage-fs-section); line-height: 24px; color: var(--sage-ink); font-weight: 500; margin: 4px 0; }
.sage-desktop .sg-empty p { font-size: var(--sage-fs-body-sm); line-height: 22px; margin: 0 0 12px; }

/* Employee Profile Page */
.sage-desktop .sg-breadcrumbs { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; color: var(--sage-faint); font-size: var(--sage-fs-body-sm); }
.sage-desktop .sg-breadcrumb-back { padding: 4px 8px; min-height: 32px; color: var(--sage-muted); }
.sage-desktop .sg-profile-scroll { display: flex; flex-direction: column; gap: 24px; }
.sage-desktop .sg-profile-hero { display: flex; align-items: center; gap: 24px; padding: 16px 0 28px; border-bottom: 1px solid var(--sage-border); flex-wrap: wrap; }
.sage-desktop .sg-profile-identity { flex: 1; min-width: 220px; }
.sage-desktop .sg-profile-kicker { font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-faint); margin: 0 0 8px; }
.sage-desktop .sg-profile-hero h1 { font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; margin: 0 0 8px; color: var(--sage-ink); }
.sage-desktop .sg-profile-name { font-size: var(--sage-fs-section); color: var(--sage-muted); margin: 0 0 12px; }
.sage-desktop .sg-profile-hero > .sg-button { min-width: 124px; }
.sage-desktop .sg-profile-layout { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(280px, 1fr); gap: 24px; align-items: start; }
.sage-desktop .sg-card { border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); padding: 28px; min-width: 0; }
.sage-desktop .sg-profile-layout h2 { margin: 0 0 16px; font-size: var(--sage-fs-page); line-height: 1.4; font-weight: 600; color: var(--sage-ink); }
.sage-desktop .sg-profile-layout p { margin: 0; font-size: var(--sage-fs-body); line-height: 24px; color: var(--sage-muted); }
.sage-desktop .sg-profile-list { list-style: none; padding: 0; margin: 20px 0; display: grid; gap: 20px; }
.sage-desktop .sg-profile-list li { display: flex; gap: 16px; }
.sage-desktop .sg-profile-list li > span { font-size: var(--sage-fs-xs); color: var(--sage-brand); background: var(--sage-bubble); border-radius: 10px; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; font-weight: 600; }
.sage-desktop .sg-profile-list strong { display: block; font-size: var(--sage-fs-body); font-weight: 500; color: var(--sage-ink); margin: 4px 0 8px; }
.sage-desktop .sg-profile-list p { font-size: var(--sage-fs-body-sm); line-height: 22px; }
.sage-desktop .sg-assignment-card { background: var(--sage-sidebar); }
.sage-desktop .sg-badge { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border-radius: 6px; font-size: var(--sage-fs-xs); line-height: 18px; color: var(--sage-muted); background: var(--sage-raised); margin-bottom: 16px; }
.sage-desktop .sg-assignment-prompt { padding: 16px; border: 1px solid var(--sage-border-tertiary); background: var(--sage-surface); border-radius: 10px; margin: 20px 0; font-size: var(--sage-fs-body); line-height: 24px; color: var(--sage-muted); }
.sage-desktop .sg-assignment-card > .sg-button { width: 100%; margin-bottom: 16px; }
.sage-desktop .sg-help { display: block; font-size: var(--sage-fs-sm); line-height: 20px; color: var(--sage-faint); margin-top: 8px; }

@media (max-width: 1279px) {
  .sage-desktop .sg-employee-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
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
  .sage-desktop .desktop-read, .sage-desktop .activity-caption { flex-wrap: wrap; }
  .sage-desktop .account-row { padding: 4px; gap: 4px; }
  .sage-desktop .experts-page { padding: 20px 16px; }
  .sage-desktop .sg-employee-grid { grid-template-columns: minmax(0, 1fr); }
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
.sage-desktop .session-page { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }
.sage-desktop .session-header { min-height: 56px; border-bottom: 1px solid var(--sage-border); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; padding: 16px 32px; gap: 12px; flex-shrink: 0; }
.sage-desktop .session-header strong { flex: 1; min-width: 0; font-size: var(--sage-fs-section); font-weight: 600; white-space: pre-wrap; overflow-wrap: anywhere; }
.sage-desktop .session-state { font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .session-state[data-session-state="paused"] { color: var(--sage-warning); }
.sage-desktop .session-state[data-session-state="interrupted"] { color: var(--sage-danger); }
.sage-desktop .session-layout { display: flex; flex: 1; min-width: 0; min-height: 0; }
.sage-desktop .session-main { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }
` + `.sage-desktop .session-layout.preview-open { padding-right: ${SAGE_PREVIEW_PANEL_WIDTH}px; }\n` + `
.sage-desktop .turn-failure-note { margin: 0 0 20px; padding: 12px 16px; border: 1px solid var(--sage-danger); border-radius: var(--sage-radius); background: var(--sage-surface); display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.sage-desktop .turn-failure-label { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-danger); }
.sage-desktop .turn-failure-summary { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .approvals-section { display: flex; flex-direction: column; gap: 8px; margin: 0 32px 16px; padding: 16px 16px; border: 1px solid var(--sage-border); border-left: 3px solid var(--sage-warning); border-left-width: 3px; border-left-style: solid; border-left-color: var(--sage-warning); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .approval-card { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .approval-tool { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); font-weight: 500; }
.sage-desktop .approval-reason { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .approval-actions { display: flex; gap: 12px; }
.sage-desktop .approval-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .model-queue-card { display: flex; flex-direction: column; gap: 8px; margin: 0 32px 16px; padding: 16px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .queue-retry, .sage-desktop .queue-reason { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .side-chats-section, .sage-desktop .session-archive-section, .sage-desktop .terminal-section, .sage-desktop .tool-results-section, .sage-desktop .control-list, .sage-desktop .materials-section, .sage-desktop .orchestration-section { display: flex; flex-direction: column; gap: 8px; margin: 0 32px 12px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .side-chats-section > strong, .sage-desktop .terminal-section > strong, .sage-desktop .tool-results-section > strong, .sage-desktop .session-archive-section > strong, .sage-desktop .control-list > strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .session-drawer-body { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .session-drawer-body > strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .side-chats-section > .text-button, .sage-desktop .session-drawer-body > .text-button { align-self: flex-start; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 4px 12px; }
.sage-desktop .archive-group { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .archive-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-weight: 500; color: var(--sage-ink); }
.sage-desktop .archive-head .text-button { border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 4px 8px; }
.sage-desktop .archive-runs, .sage-desktop .archive-selected, .sage-desktop .side-chats-section ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .archive-runs li, .sage-desktop .archive-selected li, .sage-desktop .side-chats-section li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); }
.sage-desktop .conversation > .control-note, .sage-desktop .conversation-tail > .control-note { margin: 0 32px 12px; padding: 12px 16px; border: 1px dashed var(--sage-border-tertiary); border-radius: var(--sage-radius); background: var(--sage-raised); }
.sage-desktop .control-list ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .control-list li { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .control-item-text { flex: 1; min-width: 0; overflow-wrap: anywhere; color: var(--sage-ink); }
.sage-desktop .control-item-badge { padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-xs); }
.sage-desktop .control-item-scope { flex-basis: 100%; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .control-item-lock { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .control-note { margin: 4px 0 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .tool-results-section ul, .sage-desktop .terminal-section ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .tool-results-section li, .sage-desktop .terminal-section li { display: flex; align-items: center; gap: 8px; }
.sage-desktop .tool-result-row { display: flex; flex-direction: column; align-items: stretch; }
.sage-desktop .tool-result-text { margin: 0; padding: 8px 12px; border: 0; border-radius: var(--sage-radius); background: var(--sage-raised); white-space: pre-wrap; word-break: break-word; font-size: var(--sage-fs-sm); }
.sage-desktop .tool-result-raw > summary { cursor: pointer; color: var(--sage-muted); font-size: var(--sage-fs-sm); padding: 4px 0; }
.sage-desktop .tool-result-raw > summary:hover { color: var(--sage-ink); }
.sage-desktop .tool-result-kvs { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.sage-desktop .tool-result-table th, .sage-desktop .tool-result-table td { border: 1px solid var(--sage-border); padding: 4px 8px; text-align: left; }
.sage-desktop .tool-result-link { color: var(--sage-muted); }
.sage-desktop .tool-result-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .terminal-output { margin: 0; padding: 8px 12px; border: 0; border-radius: var(--sage-radius); background: var(--sage-raised); white-space: pre-wrap; word-break: break-word; font-size: var(--sage-fs-sm); max-height: 260px; overflow: auto; }
.sage-desktop .artifact-kind-note { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .matter-section { display: flex; flex-direction: column; gap: 8px; margin-top: 16px; }
.sage-desktop .matter-section, .sage-desktop .draft-section, .sage-desktop .edit-drafts-section { display: flex; flex-direction: column; gap: 12px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .matter-section h2, .sage-desktop .draft-section h2, .sage-desktop .edit-drafts-section h2 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .matter-drawer { border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-surface); padding: 8px 12px; }
.sage-desktop .matter-drawer > summary { cursor: pointer; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-muted); padding: 4px 0; }
.sage-desktop .matter-admin-card { display: flex; flex-direction: column; gap: 8px; border: 1px solid var(--sage-border); border-radius: 10px; padding: 12px 12px; margin-top: 8px; }
.sage-desktop .clarifications-section { display: flex; flex-direction: column; gap: 8px; margin: 0 32px 16px; }
.sage-desktop .clarification-card { display: flex; flex-direction: column; gap: 8px; padding: 16px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .clarification-heading { display: flex; align-items: center; gap: 8px; color: var(--sage-ink); font-size: var(--sage-fs-body-sm); font-weight: 500; }
.sage-desktop .clarification-question { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .clarification-header { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .clarification-prompt { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .clarification-detail { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .clarification-options { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .clarification-option { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; text-align: left; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .clarification-option.selected { background: var(--sage-bubble); border-color: var(--sage-brand-border); }
.sage-desktop .clarification-badge { width: 22px; height: 22px; display: inline-grid; place-items: center; border-radius: 6px; background: var(--sage-overlay); color: var(--sage-ink); font-size: var(--sage-fs-xs); flex-shrink: 0; }
.sage-desktop .clarification-custom { width: 100%; resize: vertical; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; padding: 8px 12px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .clarification-footer { display: flex; justify-content: flex-end; }
.sage-desktop .plan-roster { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .plan-roster-title { margin: 0; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .plan-step-readiness { color: var(--sage-ink); }
.sage-desktop .settings-leaves { margin-top: 20px; }
.sage-desktop .settings-leaves h3 { margin: 0 0 8px; font-size: var(--sage-fs-body); font-weight: 600; }
.sage-desktop .settings-leaves ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .settings-leaf { display: flex; flex-direction: column; gap: 4px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; }
.sage-desktop .settings-leaf strong { font-size: var(--sage-fs-body-sm); }
.sage-desktop .settings-leaf-state { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .settings-leaf[data-leaf-state="unavailable"] .settings-leaf-state { color: var(--sage-warning); }
.sage-desktop .settings-leaf small { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .small-menu.context-menu.files-open, .sage-desktop .small-menu.context-menu.submenu-open { overflow: visible; }
.sage-desktop .context-files { position: relative; }
.sage-desktop .context-files-menu, .sage-desktop .context-submenu { position: absolute; left: calc(100% + 6px); bottom: 0; top: auto; min-width: 228px; max-height: min(390px, 60dvh); overflow-y: auto; display: flex; flex-direction: column; background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: 14px; padding: 8px; box-shadow: var(--sage-shadow); z-index: 42; }
.sage-desktop .context-files-search { margin: 8px 8px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; font-size: var(--sage-fs-body-sm); }
.sage-desktop .context-files-note, .sage-desktop .composer-menu-note { margin: 4px 12px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .extensions-page { width: min(1360px, calc(100% - 56px)); margin: 0 auto; display: flex; flex-direction: column; gap: 16px; padding: 28px 0; overflow-y: auto; }
.sage-desktop .extensions-page h1 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; }
.sage-desktop .extensions-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-desktop .extensions-install-row { justify-content: space-between; }
.sage-desktop .extensions-install-tools { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: wrap; }
.sage-desktop .extensions-section-label { font-weight: 500; color: var(--sage-faint); }
.sage-desktop .market-topbar { justify-content: space-between; }
.sage-desktop .market-topbar-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: nowrap; }
/* ADR-0437 D7: wrap let the clear button add a line; the slot reserves its place. */
.sage-desktop .market-search-slot { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }
.sage-desktop .market-search-slot .text-button[data-hidden="true"] { visibility: hidden; }
.sage-desktop .market-tabs [role="tab"].active { box-shadow: inset 0 -2px 0 var(--sage-ink); }
.sage-desktop .market-back { padding: 8px 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-overlay); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .market-add { padding: 8px 16px; border: 0; border-radius: 999px; background: var(--sage-action); color: var(--sage-action-text); font-size: var(--sage-fs-body-sm); font-weight: 500; }
.sage-desktop .market-kind { color: var(--sage-brand); }
.sage-desktop .market-filter-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.sage-desktop .market-sort { margin-left: auto; }
.sage-desktop .market-snapshot-card { min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 16px 16px; background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); }
.sage-desktop .extension-detail { display: flex; flex-direction: column; gap: 16px; }
.sage-desktop .extension-detail-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 16px 16px; background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); }
.sage-desktop .extension-detail-section, .sage-desktop .market-detail-failure { display: flex; flex-direction: column; gap: 8px; padding: 16px 16px; background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); }
.sage-desktop .extensions-note { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .extensions-count { margin-left: 8px; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .extensions-empty, .sage-desktop .empty-card { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 48px 24px; border: 1px dashed var(--sage-border-tertiary); border-radius: var(--sage-radius); background: var(--sage-surface); font-size: var(--sage-fs-body-sm); color: var(--sage-muted); text-align: center; }
.sage-desktop .extensions-empty strong { font-size: var(--sage-fs-body); font-weight: 500; color: var(--sage-ink); }
.sage-desktop .extensions-add-menu { position: static; margin-top: 4px; display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .extensions-add-menu button { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; text-align: left; }
.sage-desktop .extensions-add-menu strong { font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); }
.sage-desktop .extensions-add-menu small { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .mcp-form { position: relative; display: flex; flex-direction: column; gap: 12px; padding: 24px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); box-shadow: var(--sage-shadow); }
.sage-desktop .mcp-form-header { display: flex; align-items: center; justify-content: space-between; padding-bottom: 12px; border-bottom: 1px solid var(--sage-divider); }
.sage-desktop .mcp-tabs { display: flex; gap: 8px; }
.sage-desktop .mcp-tabs [role="tab"] { padding: 8px 12px; border: 1px solid var(--sage-border); border-radius: 999px; background: transparent; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.sage-desktop .mcp-tabs [role="tab"].active { color: var(--sage-ink); background: var(--sage-overlay); border-color: var(--sage-brand); font-weight: 600; }
.sage-desktop .mcp-form-body { display: flex; flex-direction: column; gap: 12px; max-height: 46dvh; overflow-y: auto; }
.sage-desktop .mcp-field { display: flex; flex-direction: column; gap: 4px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .mcp-field input, .sage-desktop .mcp-field select, .sage-desktop .mcp-field textarea, .sage-desktop .mcp-row input, .sage-desktop .mcp-form-body textarea { border: 1px solid var(--sage-border-tertiary); border-radius: 6px; min-height: 38px; padding: 8px 12px; background: var(--sage-surface); color: var(--sage-ink); font-family: inherit; font-size: var(--sage-fs-body-sm); }
.sage-desktop .mcp-name-preview, .sage-desktop .mcp-hint { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .mcp-rows-section { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.sage-desktop .mcp-row { display: flex; gap: 8px; align-items: center; width: 100%; }
.sage-desktop .mcp-row input { flex: 1; min-width: 0; }
.sage-desktop .mcp-notice { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-warning); }
.sage-desktop .mcp-form-footer { display: flex; justify-content: flex-end; gap: 12px; padding-top: 12px; border-top: 1px solid var(--sage-divider); }
.sage-desktop .mcp-discard { position: absolute; inset: 0; display: flex; flex-direction: column; gap: 8px; padding: 24px; background: var(--sage-surface); background: color-mix(in oklab, var(--sage-surface) 72%, transparent); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); border: 0; border-radius: 14px; }
.sage-desktop .mcp-discard p { margin: 0; font-size: var(--sage-fs-body); color: var(--sage-ink); }
.sage-desktop .mcp-discard-actions { display: flex; gap: 12px; }
.sage-desktop .mcp-discard-confirm { color: var(--sage-danger); }
.sage-desktop .knowledge-page, .sage-desktop .sites-page, .sage-desktop .automation-page { width: min(1360px, calc(100% - 56px)); margin: 0 auto 28px; display: flex; flex-direction: column; gap: 16px; padding: 28px 0; overflow-y: auto; }
.sage-desktop .knowledge-page h1, .sage-desktop .sites-page h1, .sage-desktop .automation-page h1 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; }
.sage-desktop .knowledge-bases { list-style: none; margin: 0; padding: 0; }
.sage-desktop .knowledge-bases > li { min-width: 0; }
.sage-desktop .knowledge-topbar, .sage-desktop .sites-topbar, .sage-desktop .automation-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-desktop .knowledge-topbar, .sage-desktop .collaboration-topbar, .sage-desktop .sites-topbar { padding-bottom: 12px; border-bottom: 1px solid var(--sage-divider-hairline); }
.sage-desktop .knowledge-topbar-tools { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: wrap; }
.sage-desktop .knowledge-topbar-tools input, .sage-desktop .sites-topbar input { min-width: 140px; max-width: 240px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .automation-banner { display: flex; flex-direction: row; align-items: center; justify-content: space-between; gap: 12px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .automation-banner div { display: grid; gap: 4px; min-width: 0; }
.sage-desktop .automation-banner span { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .usage-root { position: relative; }
.sage-desktop .usage-menu { width: 100%; display: flex; flex-direction: column; gap: 8px; padding: 12px 12px; }
.sage-desktop .usage-heading { font-size: var(--sage-fs-sm); color: var(--sage-faint); margin: 4px 0 0; }
.sage-desktop .usage-row { font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .usage-actions { display: flex; justify-content: flex-end; gap: 8px; border-top: 1px solid var(--sage-divider-hairline); padding-top: 8px; }
.sage-desktop .page-tabs { display: flex; gap: 16px; }
.sage-desktop .page-tabs [role="tab"] { padding: 8px 12px; border: 0; border-radius: 6px; background: none; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.sage-desktop .page-tabs [role="tab"].active { color: var(--sage-ink); background: var(--sage-overlay); font-weight: 600; }
.sage-desktop .page-tools { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; border: 0; margin: 0; padding: 0; min-width: 0; }
.sage-desktop .page-tools [aria-pressed] { padding: 8px 12px; border: 0; border-radius: 6px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.sage-desktop .page-tools [aria-pressed].active { background: var(--sage-overlay); color: var(--sage-ink); font-weight: 600; }
.sage-desktop .page-tools input { flex: 1; min-width: 140px; max-width: 240px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .page-tools input::placeholder { color: var(--sage-faint); }
.sage-desktop .page-note { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .knowledge-graph { display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .knowledge-graph-toolbar { display: flex; align-items: center; gap: 12px; }
.sage-desktop .knowledge-graph-toolbar input { flex: 0 1 280px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .knowledge-graph-toolbar input::placeholder { color: var(--sage-faint); }
.sage-desktop .knowledge-graph-count { font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .knowledge-graph-readonly { font-size: var(--sage-fs-sm); color: var(--sage-faint); border: 1px solid var(--sage-border-tertiary); border-radius: 999px; padding: 4px 12px; }
.sage-desktop .knowledge-graph-filters { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .knowledge-graph-filters button { padding: 4px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; background: none; color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-desktop .knowledge-graph-filters button.active { background: var(--sage-overlay); color: var(--sage-ink); border-color: transparent; font-weight: 600; }
.sage-desktop .knowledge-graph-body { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 16px; align-items: start; }
.sage-desktop .knowledge-graph-canvas { border: 1px solid var(--sage-border-tertiary); border-radius: 14px; background: var(--sage-surface); overflow: hidden; }
.sage-desktop .knowledge-graph-canvas svg { display: block; width: 100%; height: auto; }
.sage-desktop .kg-edge { stroke: var(--sage-divider); stroke-width: 1; }
.sage-desktop .kg-edge-business { stroke: var(--sage-faint); }
.sage-desktop .kg-edge-collab { stroke: var(--sage-accent); stroke-dasharray: 4 3; opacity: .55; }
.sage-desktop .kg-edge-handoff { stroke: var(--sage-warning); stroke-dasharray: 2 3; opacity: .7; }
.sage-desktop .kg-edge-label { font-size: var(--sage-fs-xs); fill: var(--sage-faint); }
.sage-desktop .kg-node { cursor: pointer; }
.sage-desktop .kg-node-circle { stroke: var(--sage-surface); stroke-width: 2; }
.sage-desktop .kg-node-market { fill: var(--sage-accent); }
.sage-desktop .kg-node-competitor { fill: var(--sage-focus); }
.sage-desktop .kg-node-regulation { fill: var(--sage-warning); }
.sage-desktop .kg-node-product { fill: var(--sage-success); }
.sage-desktop .kg-node-channel { fill: var(--sage-muted); }
.sage-desktop .kg-node-matter { fill: var(--sage-ink); }
.sage-desktop .kg-node-expert { fill: var(--sage-overlay); stroke: var(--sage-divider); }
.sage-desktop .kg-node-superseded { opacity: .45; }
.sage-desktop .kg-node-selected { stroke: var(--sage-ink); stroke-width: 3; }
.sage-desktop .kg-node-label { font-size: var(--sage-fs-xs); fill: var(--sage-surface); font-weight: 600; pointer-events: none; }
.sage-desktop .kg-node-expert .kg-node-label { fill: var(--sage-ink); }
.sage-desktop .kg-node-sub { font-size: var(--sage-fs-xs); fill: var(--sage-muted); pointer-events: none; }
.sage-desktop .knowledge-graph-detail { border: 1px solid var(--sage-border-tertiary); border-radius: 14px; padding: 16px; background: var(--sage-surface); display: flex; flex-direction: column; gap: 8px; max-height: 560px; overflow-y: auto; }
.sage-desktop .knowledge-graph-detail h3 { margin: 0; font-size: var(--sage-fs-section); }
.sage-desktop .knowledge-graph-detail h4 { margin: 8px 0 4px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .knowledge-graph-detail p { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .kg-detail-meta { font-size: var(--sage-fs-sm) !important; color: var(--sage-muted) !important; }
.sage-desktop .kg-facts, .sage-desktop .knowledge-graph-detail ul { margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 8px; font-size: var(--sage-fs-sm); }
.sage-desktop .kg-facts li { display: flex; flex-direction: column; }
.sage-desktop .kg-facts em, .sage-desktop .knowledge-graph-detail li em { font-style: normal; color: var(--sage-faint); font-size: var(--sage-fs-xs); }
.sage-desktop .kg-fact-superseded { opacity: .55; }
.sage-desktop .knowledge-dialog { min-width: 300px; max-width: 440px; display: flex; flex-direction: column; gap: 12px; padding: var(--sage-density-card-padding); background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: 14px; box-shadow: var(--sage-shadow); }
.sage-desktop .knowledge-dialog-header { display: flex; align-items: center; justify-content: space-between; }
.sage-desktop .automation-dialog { min-width: 340px; max-width: 520px; display: flex; flex-direction: column; gap: 12px; padding: var(--sage-density-card-padding); background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: 14px; box-shadow: var(--sage-shadow); }
.sage-desktop .automation-check { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .knowledge-scope { display: flex; gap: 16px; border: 0; margin: 0; padding: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .knowledge-scope label { display: flex; align-items: center; gap: 8px; }
.sage-desktop .knowledge-workspace-scope { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.sage-desktop .knowledge-workspace-menu { position: static; margin-top: 4px; }
.sage-desktop .knowledge-chips { display: flex; gap: 8px; flex-wrap: wrap; }
.sage-desktop .knowledge-chip { padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-sm); color: var(--sage-ink); }
.sage-desktop .collaboration-page { width: min(1360px, calc(100% - 56px)); margin: 0 auto 28px; display: flex; flex-direction: column; gap: 16px; padding: 28px 0; overflow-y: auto; }
.sage-desktop .collaboration-page h1 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; }
.sage-desktop .collaboration-topbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-desktop .collaboration-topbar-tools { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: wrap; }
.sage-desktop .collaboration-topbar-tools input { min-width: 140px; max-width: 220px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .collaboration-topbar-tools input::placeholder { color: var(--sage-faint); }
.sage-desktop .collaboration-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .collaboration-row { min-width: 0; display: flex; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .collaboration-row-main { flex: 1; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "title status" "summary summary" "meta meta"; gap: 4px 12px; padding: 12px 16px; border: 0; background: none; text-align: start; color: var(--sage-ink); font: inherit; cursor: pointer; }
.sage-desktop .collaboration-row-main:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); border-radius: 6px; }
.sage-desktop .collaboration-row-main strong { grid-area: title; font-size: var(--sage-fs-body); font-weight: 600; overflow-wrap: anywhere; }
.sage-desktop .collaboration-row-main > span:nth-of-type(1) { grid-area: summary; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .collaboration-row-main .collaboration-status { grid-area: status; align-self: start; white-space: nowrap; padding: 4px 8px; border-radius: 999px; font-size: var(--sage-fs-xs); color: var(--sage-muted); background: var(--sage-overlay); }
.sage-desktop .collaboration-row-main .collaboration-status.active { color: var(--sage-success); }
.sage-desktop .collaboration-row-main .collaboration-status.waiting { color: var(--sage-warning); }
.sage-desktop .collaboration-row-main .collaboration-status.done { color: var(--sage-faint); }
.sage-desktop .collaboration-row-main .collaboration-meta { grid-area: meta; font-size: var(--sage-fs-sm); color: var(--sage-faint); overflow-wrap: anywhere; }
.sage-desktop .collaboration-run-output { margin: 0; padding: 12px 12px; border: 0; border-radius: var(--sage-radius); background: var(--sage-raised); white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; font-size: var(--sage-fs-sm); max-height: 320px; overflow-y: auto; }
.sage-desktop .collaboration-pending { padding: var(--sage-density-card-padding); border: 1px dashed var(--sage-border); border-radius: var(--sage-radius); color: var(--sage-muted); }
.sage-desktop .collaboration-unavailable { padding: var(--sage-density-card-padding); border: 1px solid var(--sage-danger); border-radius: var(--sage-radius); background: var(--sage-surface); color: var(--sage-danger); }
.sage-desktop .collaboration-unavailable .page-note { color: inherit; }
.sage-desktop .collaboration-detail { display: flex; flex-direction: column; gap: 8px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .collaboration-detail strong { font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .collaboration-detail ul { margin: 0; padding-inline-start: 16px; display: flex; flex-direction: column; gap: 4px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .collaboration-draft { display: flex; flex-direction: column; gap: 12px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .collaboration-draft input, .sage-desktop .collaboration-draft textarea { box-sizing: border-box; width: 100%; min-height: 38px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-raised); color: var(--sage-ink); font: inherit; }
.sage-desktop .collaboration-draft label { display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .collaboration-draft select { box-sizing: border-box; width: 100%; min-height: 38px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-raised); color: var(--sage-ink); font: inherit; }
.sage-desktop .collaboration-draft select:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .collaboration-draft textarea { min-height: 64px; resize: vertical; }
.sage-desktop .collaboration-draft input:focus-visible, .sage-desktop .collaboration-draft textarea:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .collaboration-draft .primary-button { align-self: flex-start; }
@media (max-width: 480px) {
  .sage-desktop .collaboration-page { width: calc(100% - 32px); }
  .sage-desktop .collaboration-row-main { grid-template-columns: minmax(0, 1fr); grid-template-areas: "title" "status" "summary" "meta"; }
  .sage-desktop .collaboration-row-main .collaboration-status { justify-self: start; }
  .sage-desktop .collaboration-topbar-tools input { max-width: none; width: 100%; }
}
.sage-desktop .appearance-menu { position: static; width: 100%; margin: 4px 0 8px; display: flex; flex-direction: column; gap: 8px; padding: 8px 12px; background: var(--sage-raised); border-radius: 10px; border: 1px solid var(--sage-border); box-shadow: none; }
.sage-desktop .appearance-field { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-ink); min-width: 0; }
.sage-desktop .appearance-field select { max-width: 108px; min-width: 0; padding: 4px 8px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); font-size: var(--sage-fs-sm); }
.sage-desktop .appearance-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .diff-hunk { margin-top: 8px; border: 1px solid var(--sage-border); border-radius: 10px; overflow: hidden; }
.sage-desktop .diff-hunk pre { margin: 0; padding: 8px 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--sage-fs-sm); line-height: 1.55; overflow-x: auto; }
.sage-desktop .diff-old { background: color-mix(in oklab, var(--sage-danger) 12%, transparent); color: var(--sage-danger); }
.sage-desktop .diff-new { background: color-mix(in oklab, var(--sage-success) 12%, transparent); color: var(--sage-success); }
.sage-desktop .artifact-rail { width: 300px; flex: 0 0 300px; display: flex; flex-direction: column; gap: 12px; padding: 20px 16px; border-left: 1px solid var(--sage-border); overflow-y: auto; }
/* ADR-0458: the session-owned panels moved into rail tabs keep their inner layout but drop
   the conversation-column card chrome — the rail-section already provides the card. */
.sage-desktop .artifact-rail .side-chats-section, .sage-desktop .artifact-rail .session-archive-section, .sage-desktop .artifact-rail .terminal-section, .sage-desktop .artifact-rail .materials-section, .sage-desktop .artifact-rail .orchestration-section { margin: 0; padding: 0; border: 0; background: transparent; box-shadow: none; }
.sage-desktop .rail-section { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); }
.sage-desktop .rail-section h2 { margin: 0; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-faint); }
.sage-desktop .rail-thread { padding: 0; background: none; border: 0; box-shadow: none; }
.sage-desktop .rail-thread-title { margin: 0; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .rail-thread-updated, .sage-desktop .rail-env-row { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .rail-thread-tool { border-top: 1px solid var(--sage-divider-hairline); padding-top: 8px; margin-top: 8px; }
.sage-desktop .rail-thread-tool > summary { cursor: pointer; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-faint); list-style-position: inside; }
.sage-desktop .rail-thread-tool[open] > summary { margin-bottom: 8px; }
.sage-desktop .rail-participant-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .rail-participant-list li { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: var(--sage-fs-body-sm); }
.sage-desktop .rail-participant-role { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .artifact-rail-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .artifact-empty { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .artifact-card { display: flex; flex-direction: column; gap: 8px; padding: 8px 0; background: none; border: 0; box-shadow: none; }
.sage-desktop .artifact-card + .artifact-card { border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .artifact-card-title { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; min-width: 0; }
.sage-desktop .artifact-name { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .artifact-kind { font-size: var(--sage-fs-xs); color: var(--sage-muted); border: 1px solid var(--sage-border); border-radius: 999px; padding: 4px 8px; white-space: nowrap; }
.sage-desktop .artifact-card-meta { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .artifact-card-actions { display: flex; gap: 12px; flex-wrap: wrap; }
.sage-desktop .artifact-menu { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .artifact-menu summary { cursor: pointer; list-style: none; }
.sage-desktop .artifact-menu summary::-webkit-details-marker { display: none; }
.sage-desktop .artifact-menu-body { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding-top: 8px; }
.sage-desktop .artifact-versions-entry { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .artifact-versions-entry > .text-button { padding: 0; }
.sage-desktop .artifact-versions { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; }
.sage-desktop .artifact-versions-title { margin: 0; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .artifact-versions-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .artifact-versions-list { margin: 0; padding-left: 20px; font-size: var(--sage-fs-sm); color: var(--sage-muted); display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .artifact-versions-compare { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .artifact-versions-field { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .artifact-versions-field select { font-size: var(--sage-fs-sm); }
.sage-desktop .artifact-versions-diff { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .artifact-versions-diff-head { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .artifact-versions-hunks { margin: 0; padding: 12px 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-sm); line-height: 1.5; white-space: pre-wrap; word-break: break-word; max-height: 320px; overflow-y: auto; }
.sage-desktop .artifact-hunk-added { display: block; color: var(--sage-success); }
.sage-desktop .artifact-hunk-removed { display: block; color: var(--sage-danger); }
.sage-desktop .artifact-hunk-unchanged { display: block; color: var(--sage-muted); }
.sage-desktop .artifact-preview-status { display: flex; flex-direction: column; gap: 8px; padding: 12px 12px; border: 1px dashed var(--sage-border); border-radius: 10px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .artifact-preview-status p { margin: 0; }
.sage-desktop .conversation { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; overflow-y: auto; scrollbar-gutter: stable; }
.sage-desktop .conversation-tail { display: flex; flex-direction: column; flex-shrink: 0; min-width: 0; width: min(100%, 780px); margin-inline: auto; }
.sage-desktop .message-scroll { min-width: 0; padding: 28px 32px; width: min(100%, 780px); margin-inline: auto; }
.sage-desktop .conversation:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--sage-focus); }
.sage-desktop .user-message { display: flex; justify-content: flex-end; margin-bottom: 24px; font-size: var(--sage-fs-body); line-height: 24px; }
.sage-desktop .user-message > span { min-width: 0; max-width: 85%; padding: 16px 20px; background: var(--sage-action); color: var(--sage-action-text); border: 0; border-radius: 14px; white-space: pre-wrap; overflow-wrap: anywhere; }
.sage-desktop .assistant-heading { display: flex; align-items: center; gap: 12px; margin-bottom: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .assistant-heading strong { font-weight: 600; }
.sage-desktop .reply-body { font-size: var(--sage-fs-body); line-height: 24px; color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .reply-body p { margin: 0 0 12px; }
.sage-desktop .reply-body > :last-child { margin-bottom: 0; }
.sage-desktop .reply-body h1, .sage-desktop .reply-body h2, .sage-desktop .reply-body h3,
.sage-desktop .reply-body h4 { margin: 16px 0 12px; line-height: 1.5; }
.sage-desktop .reply-body h1 { font-size: var(--sage-fs-page); }
.sage-desktop .reply-body h2 { font-size: var(--sage-fs-page); }
.sage-desktop .reply-body h3, .sage-desktop .reply-body h4 { font-size: var(--sage-fs-section); }
.sage-desktop .reply-body ul, .sage-desktop .reply-body ol { margin: 0 0 12px; padding-left: 20px; }
.sage-desktop .reply-body li { margin: 4px 0; }
.sage-desktop .reply-body pre { margin: 0 0 12px; padding: 12px 16px; background: var(--sage-raised); border: 1px solid var(--sage-border); border-radius: 10px; overflow-x: auto; }
.sage-desktop .reply-body pre code { background: none; border: 0; padding: 0; }
.sage-desktop .reply-body code { padding: 4px 4px; background: var(--sage-raised); border: 1px solid var(--sage-border); border-radius: 6px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--sage-fs-sm); }
.sage-desktop .reply-body blockquote { margin: 0 0 12px; padding-left: 12px; border-left: 2px solid var(--sage-border); color: var(--sage-muted); }
.sage-desktop .reply-body table { border-collapse: collapse; margin: 0 0 12px; }
.sage-desktop .reply-body th, .sage-desktop .reply-body td { border: 1px solid var(--sage-border); padding: 8px 12px; }
`
+ `\n` + SAGE_DESKTOP_OVERHAUL_CSS
+ `\n` + SAGE_DESKTOP_LIFECYCLE_CSS
+ `\n` + SAGE_DESKTOP_SIDEBAR_CSS
+ `\n` + SAGE_DESKTOP_UI_CSS
+ `\n` + SAGE_DESKTOP_SHELL_CSS
+ `\n` + SAGE_DESKTOP_WORKSPACE_CSS
+ `\n` + SAGE_SESSION_CSS
+ `\n` + SAGE_SESSION_EDITORIAL_CSS
+ `\n` + SAGE_EXCEL_DIFF_CSS
