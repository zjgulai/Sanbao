import { SAGE_BRAND_FONT_FAMILY } from '../../fonts.js'
import { SAGE_DESKTOP_MCP_CSS } from './extensions/styles-mcp.js'
import { SAGE_DESKTOP_PLUGIN_DRAWER_CSS } from './extensions/styles-plugin-drawer.js'
import { SAGE_DESKTOP_CRAFT_CSS } from './ui/styles-craft.js'
import { SAGE_DESKTOP_STATIC_SURFACE_CSS } from './ui/styles-static-surface.js'

/** Shell, first-run and state-panel styles (2026-11-15 overhaul, batch B1).
 *
 *  Appended last in SAGE_DESKTOP_CSS, so a rule here wins over an equal-specificity rule in
 *  the older sheets. It owns four things: the hiddenInset window chrome (drag regions and the
 *  traffic-light reserve), the browser-default surfaces no other sheet themed (selection,
 *  scrollbars, reduced motion), the first-run frame shared by login and onboarding, and the
 *  one state panel every empty / unavailable surface should converge on.
 *
 *  Comments sit between the chunks, not inside them: text inside the string ships in the
 *  renderer bundle, and the bundle has a byte budget (paper-tiger census, Wave 51-54). */
export const SAGE_DESKTOP_SHELL_CSS: string = [
  // Window chrome: the native title bar is hidden (window.ts), so the sidebar top and the bell
  // row are the drag handles. Every control inside a drag region opts out explicitly.
  `.sage-desktop .sidebar-top { -webkit-app-region: drag; }
.sage-desktop .sidebar-top .icon-button { -webkit-app-region: no-drag; }
.sage-desktop .window-dots { width: 60px; height: 12px; }
.sage-desktop .product-sidebar.collapsed .window-dots { display: none; }
.sage-desktop .product-sidebar.collapsed .sidebar-top { height: auto; padding: 48px 8px 8px; justify-content: center; }
.sage-desktop .shell-topline { min-height: 42px; padding: 16px 16px 0; -webkit-app-region: drag; }
.sage-desktop .shell-topline .icon-button { -webkit-app-region: no-drag; }`,
  // Sidebar groups (ADR-0491 D4): a quiet label per group; hidden when the rail is icon-only.
  `.sage-desktop .sidebar-group-label { margin: 16px 0 4px 12px; font-size: var(--sage-fs-xs); line-height: 16px; font-weight: 500; color: var(--sage-faint); }
@media (max-width: 860px) { .sage-desktop .product-sidebar:not(.mobile-expanded) .sidebar-group-label { display: none; } }`,
  // Settings nav: the folded 企业管理 group (ADR-0491 B4).
  `.sage-desktop .settings-nav-fold > summary { display: flex; align-items: center; gap: 8px; cursor: pointer; list-style: none; border-radius: 6px; }
.sage-desktop .settings-nav-fold > summary::-webkit-details-marker { display: none; }
.sage-desktop .settings-nav-fold > summary::after { content: ""; width: 6px; height: 6px; margin-left: auto; margin-right: 8px; border-right: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor; transform: rotate(-45deg); transition: transform var(--sage-motion); }
.sage-desktop .settings-nav-fold[open] > summary::after { transform: rotate(45deg); }
.sage-desktop .settings-nav-fold > summary small { font-size: var(--sage-fs-xs); font-weight: 400; color: var(--sage-faint); }
.sage-desktop .settings-nav-fold > summary:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }`,
  // Expert cards: the whole card opens the profile, so 对话 is a quiet secondary control that
  // fills only on the card being pointed at — 53 solid buttons no longer compete (ADR-0491 B4).
  `.sage-desktop .expert-card .expert-actions .sg-button { background: var(--sage-surface); color: var(--sage-ink); box-shadow: inset 0 0 0 1px var(--sage-border); transition: background-color var(--sage-motion), color var(--sage-motion), transform var(--sage-motion); }
.sage-desktop .expert-card:hover .expert-actions .sg-button:not(:disabled), .sage-desktop .expert-card .expert-actions .sg-button:focus-visible { background: var(--sage-action); color: var(--sage-action-text); box-shadow: inset 0 0 0 1px var(--sage-action); }
.sage-desktop .expert-card .expert-actions .sg-button:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); box-shadow: none; }`,
  // Workspace page (ADR-0491 D5): four titled blocks in reading order — the workspaces, their
  // look, the matters bound to them, their edit drafts. One elevation per block: a border.
  `.sage-desktop .workspace-page { gap: 28px; }
.sage-desktop .workspace-block { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.sage-desktop .workspace-page h2 { margin: 0; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; color: var(--sage-ink); }
.sage-desktop .workspace-page .workspace-create, .sage-desktop .workspace-page .matter-section, .sage-desktop .workspace-page .edit-drafts-section { box-shadow: none; border-radius: 14px; }
.sage-desktop .workspace-page .matter-section { margin-top: 0; }
.sage-desktop .workspace-block .state-panel, .sage-desktop .matter-section .state-panel { padding: 28px 24px; border: 1px dashed var(--sage-border); border-radius: 14px; }`,
  // Diagnostics pane: the export is the pane's one action, so it reads as a button.
  `.sage-desktop .settings-pane > .page-note { margin: 8px 0 0; }
.sage-desktop .settings-pane > .diagnostics-export { margin: 20px 0 16px; }
.sage-desktop .diagnostics-export > .text-button { min-height: 36px; padding: 0 16px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); }
.sage-desktop .diagnostics-export > .text-button:hover:not(:disabled) { background: var(--sage-raised); }`,
  // Settings: folded technical detail (diagnostics readings, recent refusals).
  `.sage-desktop .settings-pane > details > summary { cursor: pointer; padding: 8px 0; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-muted); }
.sage-desktop .settings-pane > details > summary:hover { color: var(--sage-ink); }
.sage-desktop .settings-pane > details > summary:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); border-radius: 6px; }`,
  // Session page (B2, scoped): the rail's tabs stay on one row at any count, and a failed turn
  // shows one message — the failure card — instead of the card plus an empty-transcript line.
  `.sage-desktop .artifact-rail-tabs { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); }
.sage-desktop .turn-failure-note + .session-empty { display: none; }
.sage-desktop .session-scroll-bottom-row { display: flex; justify-content: center; flex-shrink: 0; padding: 4px 12px; }
.sage-desktop .scroll-bottom-pill { position: static; padding: 8px 16px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); box-shadow: var(--sage-shadow); }`,
  // Browser-default surfaces.
  `.sage-desktop ::selection { background: color-mix(in oklab, var(--sage-brand) 24%, transparent); color: var(--sage-ink); }
.sage-desktop * { scrollbar-width: thin; scrollbar-color: var(--sage-quaternary) transparent; }
.sage-desktop time, .sage-desktop table, .sage-desktop .sidebar-badge, .sage-desktop .partition-count, .sage-desktop kbd { font-variant-numeric: tabular-nums; }
.sage-desktop .primary-button, .sage-desktop .sg-button, .sage-desktop .send-button, .sage-desktop .text-button, .sage-desktop .icon-button, .sage-desktop .login-primary, .sage-desktop .login-trial, .sage-desktop .suggestion-card { transition: transform var(--sage-motion), background-color var(--sage-motion), border-color var(--sage-motion), color var(--sage-motion), box-shadow var(--sage-motion); }
.sage-desktop .primary-button:active:not(:disabled), .sage-desktop .sg-button:active:not(:disabled), .sage-desktop .send-button:active:not(:disabled), .sage-desktop .text-button:active:not(:disabled), .sage-desktop .icon-button:active:not(:disabled), .sage-desktop .suggestion-card:active:not(:disabled) { transform: scale(0.96); }
@keyframes sageDialogEnter { from { opacity: 0; transform: translateY(4px) scale(0.97); } to { opacity: 1; transform: translateY(0) scale(1); } }
.sage-desktop .sg-dialog, .sage-desktop .automation-dialog, .sage-desktop .knowledge-dialog { animation: sageDialogEnter var(--sage-motion) both; }
.sage-desktop .settings-memory-item { display: grid; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .expert-card p, .sage-desktop .market-snapshot-card .page-note, .sage-desktop .extension-card-desc { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
@media (prefers-reduced-motion: reduce) {
  .sage-desktop *, .sage-desktop *::before, .sage-desktop *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; }
}`,
  // Reading order on home: greeting, setup card, confirmation card, composer, then examples and
  // in-progress. The composer is a sibling of the content wrapper in the DOM, so the wrapper is
  // display:contents and each block is ordered as a direct flex item of the page column.
  `.sage-desktop .welcome-content.sg-home { display: contents; }
.sage-desktop .welcome-content.sg-home > *, .sage-desktop .home-page:has(.welcome-content.sg-home) > .home-composer { width: min(760px, calc(100% - 56px)); max-width: none; margin: 0 auto; flex-shrink: 0; }
.sage-desktop .welcome-content.sg-home > .welcome-heading { order: 1; }
.sage-desktop .welcome-content.sg-home > .sg-credential-guide, .sage-desktop .welcome-content.sg-home > .sg-home-saved { order: 2; }
.sage-desktop .welcome-content.sg-home > .sg-kickoff-card { order: 3; }
.sage-desktop .home-page:has(.welcome-content.sg-home) > .home-composer { order: 4; }
.sage-desktop .welcome-content.sg-home > .welcome-suggestions { order: 6; margin-top: 8px; }
.sage-desktop .welcome-content.sg-home > .home-attention-card { order: 7; margin-top: 8px; }
.sage-desktop .welcome-content.sg-home .welcome-heading { gap: 8px; margin-bottom: 8px; }
.sage-desktop .welcome-content.sg-home .welcome-heading .home-hero-title { margin: 0; font-family: ${SAGE_BRAND_FONT_FAMILY}; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; letter-spacing: -0.02em; color: var(--sage-ink); text-wrap: balance; }
@media (min-width: 1120px) {
  .sage-desktop .welcome-suggestions .suggestion-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
}
.sage-desktop .welcome-content.sg-home .welcome-heading .sg-task-kicker { font-size: var(--sage-fs-body); line-height: 22px; color: var(--sage-canvas-tertiary); }
.sage-desktop .home-page:has(.welcome-content.sg-home) .composer { padding: 16px 16px 12px; border-radius: 14px; }
.sage-desktop .composer textarea:focus-visible { outline: none; box-shadow: none; }
.sage-desktop .settings-appearance fieldset > legend { float: left; width: 100%; margin: 0 0 12px; padding: 0; }
.sage-desktop .settings-appearance fieldset > legend + * { clear: both; }
.sage-desktop .home-page:has(.welcome-content.sg-home) .composer textarea { min-height: 52px; font-size: var(--sage-fs-body); line-height: 26px; }
.sage-desktop .home-page:has(.welcome-content.sg-home) .home-composer > p { margin: 12px 0 0; font-size: var(--sage-fs-sm); }`,
  // Home cards: the parts the base rules in styles-lifecycle.ts do not carry.
  `.sage-desktop .sg-credential-guide .page-note { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 22px; color: var(--sage-muted); }
.sage-desktop .sg-credential-form { display: flex; gap: 8px; margin-top: 8px; }
.sage-desktop .sg-credential-form input { flex: 1; min-width: 0; height: 36px; padding: 0 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .sg-credential-form input::placeholder { color: var(--sage-faint); }
.sage-desktop .sg-credential-form .primary-button { min-height: 36px; border-radius: 6px; flex-shrink: 0; }
.sage-desktop .sg-credential-form .primary-button:disabled { background: var(--sage-surface); color: var(--sage-faint); box-shadow: inset 0 0 0 1px var(--sage-border); }
.sage-desktop .sg-credential-status { margin: 4px 0 0; font-size: var(--sage-fs-sm); line-height: 20px; color: var(--sage-danger); }
.sage-desktop .sg-home-saved { margin: 0; text-align: center; font-size: var(--sage-fs-body-sm); color: var(--sage-success); }
.sage-desktop .sg-kickoff-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.sage-desktop .sg-kickoff-meta { margin: 0; font-size: var(--sage-fs-sm); line-height: 20px; color: var(--sage-faint); }
.sage-desktop .sg-kickoff-plan-note { margin: 0; padding: 12px 12px; border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-body-sm); line-height: 22px; color: var(--sage-muted); }
.sage-desktop .sg-kickoff-actions .primary-button { min-height: 36px; padding: 8px 20px; border-radius: 6px; }`,
  // State panel: the single shape for empty / unavailable / signed-out surfaces. One sentence of
  // what happened, one of what it means, at most two actions. Reason codes stay in data-reason.
  `.sage-desktop .state-panel { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 48px 24px; text-align: center; }
.sage-desktop .state-panel-icon { display: grid; place-items: center; width: 44px; height: 44px; margin-bottom: 8px; border-radius: 14px; background: var(--sage-raised); color: var(--sage-muted); }
.sage-desktop .state-panel[data-tone="unavailable"] .state-panel-icon { color: var(--sage-warning); }
.sage-desktop .state-panel h3 { font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; color: var(--sage-ink); text-wrap: balance; }
.sage-desktop .state-panel p { max-width: 30em; font-size: var(--sage-fs-body-sm); line-height: 22px; color: var(--sage-muted); text-wrap: pretty; }
.sage-desktop .state-panel-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 12px; }
.sage-desktop .state-panel-actions .sg-button, .sage-desktop .state-panel-actions .sg-button-secondary { min-height: 36px; border-radius: 6px; }
.sage-desktop .state-panel-actions .sg-button-secondary { background: var(--sage-surface); color: var(--sage-ink); border-color: var(--sage-border); }
.sage-desktop .state-panel-actions .sg-button-secondary:hover:not(:disabled) { background: var(--sage-raised); }`,
  // First-run frame (login S001, onboarding S002): centered single-card frame matching Stitch 2.7.
  `.sage-desktop.first-run { position: fixed; inset: 0; z-index: 40; display: flex; flex-direction: column; align-items: center; justify-content: flex-start; overflow-y: auto; background: var(--sage-canvas); }
.sage-desktop .first-run-brand { display: flex; flex-direction: column; align-items: center; gap: 12px; width: min(440px, 100%); margin-bottom: 24px; text-align: center; -webkit-app-region: drag; }
.sage-desktop .first-run-tagline { font-family: ${SAGE_BRAND_FONT_FAMILY}; font-size: var(--sage-fs-page); line-height: 34px; font-weight: 600; letter-spacing: -0.02em; color: var(--sage-ink); }
.sage-desktop .first-run-tagline span { display: block; }
.sage-desktop .first-run-main { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: flex-start; width: 100%; min-width: 0; padding: clamp(56px, 12vh, 112px) 24px 40px; }
.sage-desktop .first-run-main::before { content: ""; position: absolute; top: 0; left: 0; right: 0; height: 44px; -webkit-app-region: drag; }
.sage-desktop .first-run-panel { display: flex; flex-direction: column; width: min(440px, 100%); }
.sage-desktop .first-run-panel h1 { font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; letter-spacing: -0.02em; color: var(--sage-ink); text-wrap: balance; }
.sage-desktop .first-run-lede { margin-top: 12px; font-size: var(--sage-fs-body); line-height: 24px; color: var(--sage-muted); text-wrap: pretty; }

.sage-desktop .login-primary, .sage-desktop .login-trial { display: inline-flex; align-items: center; justify-content: center; gap: 8px; width: 100%; min-height: 44px; padding: 0 16px; border-radius: 10px; font-size: var(--sage-fs-body); font-weight: 600; }
.sage-desktop .login-primary { margin-top: 32px; background: var(--sage-primary); color: var(--sage-primary-text); }
.sage-desktop .login-primary:hover:not(:disabled) { background: var(--sage-action-hover); color: var(--sage-action-text); }
.sage-desktop .login-primary:active:not(:disabled) { background: var(--sage-action-pressed); color: var(--sage-action-text); transform: scale(0.96); }
.sage-desktop .login-primary:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sage-desktop .login-hint { margin-top: 12px; font-size: var(--sage-fs-sm); line-height: 20px; color: var(--sage-faint); }
.sage-desktop .login-note { margin-top: 12px; font-size: var(--sage-fs-body-sm); line-height: 22px; color: var(--sage-warning); }
.sage-desktop .login-divider { height: 1px; margin: 28px 0; border: 0; background: var(--sage-divider-hairline); }
.sage-desktop .login-trial { border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); font-weight: 500; }
.sage-desktop .login-trial:hover:not(:disabled) { background: var(--sage-raised); }
.sage-desktop .login-local-byok { margin-bottom: 10px; }
.sage-desktop .login-terms { margin-top: 28px; font-size: var(--sage-fs-sm); line-height: 20px; color: var(--sage-faint); }

.sage-desktop .onboarding-card { display: flex; flex-direction: column; width: min(520px, 100%); }
.sage-desktop .onboarding-steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 0 0 12px; padding: 0; list-style: none; }
.sage-desktop .onboarding-steps li { height: 3px; border-radius: 999px; background: var(--sage-divider); transition: background-color var(--sage-motion); }
.sage-desktop .onboarding-steps li[data-reached="true"] { background: var(--sage-brand); }
.sage-desktop .onboarding-progress { margin-bottom: 28px; font-size: var(--sage-fs-sm); line-height: 20px; color: var(--sage-faint); font-variant-numeric: tabular-nums; }
.sage-desktop .onboarding-step { display: flex; flex-direction: column; }
.sage-desktop .onboarding-title { font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; letter-spacing: -0.02em; color: var(--sage-ink); text-wrap: balance; }
.sage-desktop .onboarding-lede { margin-top: 12px; font-size: var(--sage-fs-body); line-height: 24px; color: var(--sage-muted); text-wrap: pretty; }
.sage-desktop .onboarding-groups { display: flex; flex-direction: column; gap: 24px; margin-top: 28px; }
.sage-desktop .onboarding-group { display: flex; flex-direction: column; gap: 12px; margin: 0; padding: 0; border: 0; }
.sage-desktop .onboarding-group legend { padding: 0; margin-bottom: 12px; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .onboarding-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.sage-desktop .onboarding-chip { min-height: 34px; padding: 8px 16px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); transition: background-color var(--sage-motion), border-color var(--sage-motion), color var(--sage-motion); }
.sage-desktop .onboarding-chip:hover:not(:disabled) { background: var(--sage-raised); }
.sage-desktop .onboarding-chip.is-selected { border-color: var(--sage-action); background: var(--sage-action); color: var(--sage-action-text); }
.sage-desktop .onboarding-chip.is-selected:hover:not(:disabled) { background: var(--sage-action-hover); }
.sage-desktop .onboarding-chip.is-preset { border-style: dashed; color: var(--sage-muted); }
.sage-desktop .onboarding-presets { margin-top: 20px; }
.sage-desktop .onboarding-presets .page-note { margin: 0 0 12px; }
.sage-desktop .onboarding-actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 36px; }
.sage-desktop .onboarding-actions-right { display: flex; align-items: center; gap: 12px; margin-left: auto; }
.sage-desktop .onboarding-actions .sg-button, .sage-desktop .onboarding-actions .sg-button-secondary { min-height: 40px; padding: 0 20px; border-radius: 10px; font-size: var(--sage-fs-body); }
.sage-desktop .onboarding-actions .sg-button-secondary { border-color: var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); }
.sage-desktop .onboarding-actions .sg-button-secondary:hover:not(:disabled) { background: var(--sage-raised); }
.sage-desktop .onboarding-actions .onboarding-skip { border-color: transparent; background: none; color: var(--sage-muted); padding: 0 12px; }
.sage-desktop .onboarding-themes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 28px; }
.sage-desktop .onboarding-theme { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); text-align: left; transition: border-color var(--sage-motion), background-color var(--sage-motion); }
.sage-desktop .onboarding-theme:hover:not(:disabled) { background: var(--sage-raised); }
.sage-desktop .onboarding-theme.is-selected { border-color: var(--sage-action); box-shadow: 0 0 0 1px var(--sage-action); background: var(--sage-surface); }
.sage-desktop .onboarding-theme-swatch { display: block; width: 100%; margin-bottom: 8px; border: 1px solid var(--sage-divider-hairline); border-radius: 10px; overflow: hidden; }
.sage-desktop .onboarding-theme-swatch svg { display: block; width: 100%; height: auto; }
.sage-desktop .onboarding-theme strong { padding: 0 4px; font-size: var(--sage-fs-body); line-height: 22px; color: var(--sage-ink); }
.sage-desktop .onboarding-theme small { padding: 0 4px; font-size: var(--sage-fs-sm); line-height: 20px; color: var(--sage-muted); }
.sage-desktop .onboarding-status { margin-top: 16px; font-size: var(--sage-fs-body-sm); line-height: 22px; color: var(--sage-warning); }
.sage-desktop .onboarding-alt { margin: 12px 0 0; font-size: var(--sage-fs-body-sm); }
.sage-desktop .onboarding-alt .text-button { padding: 0; }
@media (max-width: 760px) {
  .sage-desktop .first-run-brand { gap: 10px; margin-bottom: 16px; }
  .sage-desktop .first-run-tagline { max-width: none; font-size: var(--sage-fs-page); line-height: 1.4; }
  .sage-desktop .first-run-main { align-items: center; padding: 36px 20px 28px; }
  .sage-desktop .first-run-main::before { display: none; }
  .sage-desktop .onboarding-themes { grid-template-columns: minmax(0, 1fr); }
  .sage-desktop .sg-kickoff-fields { grid-template-columns: minmax(0, 1fr); }
}`,
  // Session page (W1, 2026-11-20 redesign — direction A column + direction C stage rail):
  // the transcript centers at 780px, assistant replies read as an open column instead of one
  // card per message, the header carries the authoritative stage rail, and the composer
  // narrows to the same column while a session is on screen.
  `.sage-desktop .assistant-message { width: 100%; min-width: 0; max-width: 100%; margin-bottom: 24px; padding: 0; border: 0; border-radius: var(--sage-radius); background: transparent; }
.sage-desktop .home-composer--session { width: min(780px, calc(100% - 48px)); }`,
  // Shell + home (W2, 2026-11-20): the topline carries a glanceable connection chip beside
  // the bell, the search page's page-hits show their keyboard shortcut, and the home's
  // needs-action section mirrors the in-progress list with a warning-tinted head.
  `.sage-desktop .shell-topline { display: flex; align-items: center; justify-content: flex-end; gap: 12px; }
.sage-desktop .shell-status { display: inline-flex; align-items: center; gap: 6px; padding: 4px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; background: var(--sage-surface); color: var(--sage-muted); font-family: inherit; font-size: var(--sage-fs-sm); line-height: 18px; cursor: pointer; -webkit-app-region: no-drag; }
.sage-desktop .shell-status:hover { background: var(--sage-raised); color: var(--sage-ink); }
.sage-desktop .shell-status-dot { width: 6px; height: 6px; flex: none; border-radius: 999px; background: var(--sage-faint); }
.sage-desktop .shell-status[data-runtime="ready"] .shell-status-dot { background: var(--sage-success); }
.sage-desktop .shell-status[data-runtime="recovering"] .shell-status-dot { background: var(--sage-warning); }
.sage-desktop .shell-status[data-runtime="unavailable"] .shell-status-dot, .sage-desktop .shell-status[data-runtime="blocked"] .shell-status-dot { background: var(--sage-danger); }
.sage-desktop .shell-topline .icon-button { width: 32px; height: 32px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-muted); }
.sage-desktop .shell-topline .icon-button:hover { background: var(--sage-raised); color: var(--sage-ink); }
.sage-desktop .search-page-hit .search-page-kbd { margin-left: auto; padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-raised); color: var(--sage-faint); font-family: inherit; font-size: var(--sage-fs-xs); }`,
  // F01 (Figma Page 2 anti-overflow + compact density + contentWidth + fontStyle + hovercard):
  `:root[data-sage-density="compact"] .sage-desktop .sidebar-row { min-height: 28px; margin-bottom: 4px; }
:root[data-sage-density="compact"] .sage-desktop .sidebar-tree-matter, :root[data-sage-density="compact"] .sage-desktop .sidebar-tree-workspace { min-height: 26px; }
:root[data-sage-density="compact"] .sage-desktop .matter-row { padding-top: 8px; padding-bottom: 8px; }
.sage-desktop.product-window[data-content-width="wide"] .message-scroll, .sage-desktop.product-window[data-content-width="wide"] .conversation-tail, .sage-desktop.product-window[data-content-width="wide"] .home-composer--session { width: min(100%, 1080px); }
.sage-desktop.product-window[data-font-style="serif"] .assistant-message, .sage-desktop.product-window[data-font-style="serif"] .knowledge-entry-full { font-family: Georgia, "Songti SC", "Noto Serif SC", serif; }
.sage-desktop .market-snapshot-card > .page-note, .sage-desktop .knowledge-entry-summary, .sage-desktop .expert-card p { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.sage-desktop .market-badge, .sage-desktop .sidebar-badge, .sage-desktop .control-item-badge { flex-shrink: 0; }
.sage-desktop .sidebar-ws-hovercard { margin: 4px 12px 8px; padding: 8px 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); box-shadow: var(--sage-shadow); display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .sidebar-ws-hovercard strong { font-size: var(--sage-fs-sm); color: var(--sage-ink); }
.sage-desktop .sidebar-ws-hovercard small { font-size: var(--sage-fs-xs); color: var(--sage-muted); }`,
  // Typography optical precision, safe oklab hairlines, and floating-only atmospheric glass (DESIGN.md 2.0).
  `.sage-desktop :is(h1, h2, h3, th) { text-wrap: balance; }
.sage-desktop :is(.page-note, .workspace-note, .sg-page-header-subtitle, .reply-body p) { text-wrap: pretty; }
.sage-desktop .product-surface { scrollbar-gutter: stable; }
.sage-desktop .sg-header-actions { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop :is(.sg-page-header h1, .sg-count-badge, .sg-badge-brand, .sidebar-badge, .control-item-badge, .market-badge, .sage-tone-badge, .page-tabs [role="tab"], .sg-segmented-item, .primary-button, .sg-button, .sg-button-secondary, .text-button) { text-box: trim-both cap alphabetic; }
.sage-desktop :is(.small-menu, .composer-slash-menu, .model-selector-menu, .search-dialog, .settings-modal, .inbox-channels-drawer, .sg-dialog, .sage-action-dock, .knowledge-dialog, .automation-dialog, .scroll-bottom-pill) { background: color-mix(in oklab, var(--sage-surface) 86%, transparent); backdrop-filter: blur(14px) saturate(1.12); -webkit-backdrop-filter: blur(14px) saturate(1.12); }
.sage-desktop .sidebar-nav-section { display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .login-page, .sage-desktop .onboarding-page { overflow: hidden; }
.sage-desktop .sage-brand-logo { display: block; flex-shrink: 0; }
.sage-desktop .sg-list { margin: 8px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .sg-field-label { font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-muted); }
.sage-desktop .sg-tabs { display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.sage-desktop .sg-pagehead { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 16px; min-width: 0; }
.sage-desktop .sg-profile-page { gap: 20px; }
.sage-desktop .sg-deliverable-workflow { display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .sg-kb-chip { border: 1px solid var(--sage-border-tertiary); background: var(--sage-surface); }
.sage-desktop .experts-group { display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .expert-title { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .preset-skills, .sage-desktop .preset-skills-group { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.sage-desktop .unified-market-board { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.sage-desktop .settings-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .settings-profile, .sage-desktop .settings-memory, .sage-desktop .settings-notifications { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.sage-desktop .settings-language-note { display: block; margin-top: 4px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .settings-shortcuts-reset { display: flex; justify-content: flex-end; margin-top: 12px; }
.sage-desktop .recent-refusals { margin-top: 16px; }
.sage-desktop .workspace-adopt-note { margin-top: 8px; color: var(--sage-muted); }
.sage-desktop .automation-runs-panel { gap: 12px; }
.sage-desktop .automation-unsaved-confirm { max-width: 440px; }
.sage-desktop .automation-workspace-status { margin: 4px 0 0; }
.sage-desktop .knowledge-dialog-notice { color: var(--sage-warning); }
.sage-desktop .knowledge-wiki-drawer { margin-top: 12px; gap: 12px; }
.sage-desktop .knowledge-wiki-page { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.sage-desktop .context-plugin-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 8px; font-size: var(--sage-fs-sm); color: var(--sage-ink); border-radius: 6px; }
.sage-desktop .context-plugin-row:hover { background: var(--sage-raised); }`,
  SAGE_DESKTOP_MCP_CSS,
  SAGE_DESKTOP_PLUGIN_DRAWER_CSS,
  SAGE_DESKTOP_STATIC_SURFACE_CSS,
  `.sage-desktop .settings-appearance .style-card-mini.style-card-preview { height: auto; min-height: 68px; overflow: visible; }`,
  SAGE_DESKTOP_CRAFT_CSS,
  `
.sage-desktop .sage-store-quote, .sage-desktop .sage-store-result { display: flex; flex-direction: column; gap: 12px; padding: 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-canvas); }
.sage-desktop .sage-store-quote__head h2, .sage-desktop .sage-store-result__head h2 { font-size: var(--sage-fs-section); }
.sage-desktop .sage-store-quote__head p, .sage-desktop .sage-store-result__head p { color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-desktop .sage-store-quote__steps { display: flex; flex-direction: column; gap: 12px; margin: 0; padding: 0; list-style: none; }
.sage-desktop .sage-store-quote__steps > li { display: flex; flex-direction: column; gap: 6px; padding-top: 12px; border-top: 1px solid var(--sage-border-tertiary); }
.sage-desktop .sage-store-quote__choice { padding: 4px 10px; border: 1px solid var(--sage-border); border-radius: 999px; color: var(--sage-ink); }
.sage-desktop .sage-store-quote__choice.is-active { border-color: var(--sage-brand-border); background: var(--sage-raised); }
.sage-desktop .sage-store-quote__estimate, .sage-desktop .sage-store-quote__message { color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-desktop .sage-store-quote__reminder { padding: 8px 10px; border-left: 2px solid var(--sage-warning); background: var(--sage-raised); font-size: var(--sage-fs-sm); }
.sage-desktop .sage-store-quote__confirm { display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; }
.sage-desktop .sage-store-result__sample { padding: 10px 12px; border-left: 2px solid var(--sage-border); background: var(--sage-raised); }
.sage-desktop .sage-store-result__sample[data-tone="low"] { border-left-color: var(--sage-warning); }
.sage-desktop .sage-store-result__sample[data-tone="insufficient"] { border-left-color: var(--sage-danger); }
.sage-desktop .sage-store-result__deliverables { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
.sage-desktop .sage-store-result__deliverables > li { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .sage-store-result__filename { color: var(--sage-muted); font-size: var(--sage-fs-sm); font-variant-numeric: tabular-nums; }
.sage-desktop .sage-store-result__appeal { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: var(--sage-fs-sm); }
.sage-desktop .sage-store-result__handoffs { display: flex; flex-direction: column; gap: 6px; padding-top: 10px; border-top: 1px solid var(--sage-border-tertiary); font-size: var(--sage-fs-sm); }
.sage-desktop .sage-store-result__handoffs > ul { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
.sage-desktop .sage-store-handoff { display: flex; align-items: center; gap: 8px; }
.sage-desktop .sage-store-handoff__state { color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-desktop .sage-store-handoff__state[data-state="reviewed_ready"] { color: var(--sage-success); }
.sage-desktop .sage-store-handoff__state[data-state="lvh_reviewing"] { color: var(--sage-warning); }
`,
  `.sage-desktop .welcome-suggestions-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
.sage-desktop .welcome-suggestions-head .welcome-suggestions-title { margin: 0; }
.sage-desktop .welcome-templates-trigger { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .welcome-templates-trigger:hover { color: var(--sage-ink); }
.sage-desktop .sg-dialog.task-templates-modal { width: min(880px, calc(100% - 32px)); max-height: 84vh; display: flex; flex-direction: column; gap: 16px; padding: 24px; border-radius: 14px; overflow: hidden; }
.sage-desktop .task-templates-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .task-templates-head-copy { display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .task-templates-breadcrumb { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .task-templates-head h2 { margin: 0; font-size: var(--sage-fs-page); line-height: 28px; color: var(--sage-ink); }
.sage-desktop .task-templates-subtitle { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .task-templates-close { width: 28px; height: 28px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-muted); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex: none; }
.sage-desktop .task-templates-close:hover { background: var(--sage-raised); color: var(--sage-ink); }
.sage-desktop .task-templates-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-desktop .task-templates-search { flex: 1; min-width: 220px; display: flex; align-items: center; gap: 8px; padding: 6px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-faint); }
.sage-desktop .task-templates-search input { flex: 1; min-width: 0; border: 0; background: transparent; color: var(--sage-ink); font-family: inherit; font-size: var(--sage-fs-body-sm); outline: none; }
.sage-desktop .task-templates-cats { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .task-templates-cat { padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-muted); font-family: inherit; font-size: var(--sage-fs-xs); font-weight: 600; cursor: pointer; font-variant-numeric: tabular-nums; }
.sage-desktop .task-templates-cat.is-active { background: var(--sage-raised); color: var(--sage-ink); }
.sage-desktop .task-templates-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; overflow-y: auto; padding-right: 4px; }
.sage-desktop .task-template-card { display: flex; flex-direction: column; justify-content: space-between; gap: 12px; padding: 16px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); }
.sage-desktop .task-template-card h3 { margin: 0; font-size: var(--sage-fs-section); line-height: 22px; color: var(--sage-ink); }
.sage-desktop .task-template-meta { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sage-desktop .task-template-tag { padding: 4px 8px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); font-weight: 600; }
.sage-desktop .task-template-time { font-size: var(--sage-fs-sm); color: var(--sage-faint); font-variant-numeric: tabular-nums; }
.sage-desktop .task-template-desc { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 20px; color: var(--sage-muted); flex: 1; }
.sage-desktop .task-template-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 10px; border-top: 1px solid var(--sage-border-tertiary); }
.sage-desktop .task-template-experts { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .task-templates-empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 32px 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.sage-desktop .task-templates-empty p { margin: 0; }
.sage-desktop .sg-credential-guide { background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: 14px; padding: 20px; box-shadow: var(--sage-shadow); display: flex; flex-direction: column; gap: 14px; }
.sage-desktop .sg-credential-guide-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-desktop .sg-credential-guide-title { display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .sg-credential-badge { display: inline-flex; align-items: center; padding: 4px 8px; border-radius: 999px; border: 1px solid var(--sage-border); background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); font-weight: 600; white-space: nowrap; flex: none; }
.sage-desktop .sg-credential-badge[data-tone="warning"] { border-color: color-mix(in oklab, var(--sage-warning) 35%, transparent); background: var(--sage-warning-soft); color: var(--sage-warning); }
.sage-desktop .sg-credential-badge[data-tone="danger"] { border-color: color-mix(in oklab, var(--sage-danger) 35%, transparent); background: var(--sage-danger-soft); color: var(--sage-danger); }
.sage-desktop .sg-credential-live, .sage-desktop .sg-credential-status { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 10px; border-top: 1px solid var(--sage-border-tertiary); font-size: var(--sage-fs-sm); line-height: 20px; }
.sage-desktop .sg-credential-live { color: var(--sage-ink); }
.sage-desktop .sg-credential-live-copy { display: inline-flex; align-items: center; gap: 8px; }
.sage-desktop .sg-credential-dot { width: 8px; height: 8px; border-radius: 999px; flex: none; background: var(--sage-brand); }
.sage-desktop .sg-credential-dot[data-tone="danger"] { background: var(--sage-danger); }
.sage-desktop .sg-credential-guide-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 12px; border-top: 1px solid var(--sage-border-tertiary); flex-wrap: wrap; }
.sage-desktop .sg-credential-trust { display: inline-flex; align-items: center; gap: 6px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .sg-credential-trust svg { color: var(--sage-success); flex: none; }
.sage-desktop .usage-menu { width: 340px; padding: 16px; gap: 12px; border-radius: 14px; }
.sage-desktop .usage-menu-head { align-items: flex-start; gap: 10px; }
.sage-desktop .usage-menu-head-copy { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.sage-desktop .usage-menu-title-row { display: flex; align-items: center; gap: 8px; }
.sage-desktop .usage-status-pill { padding: 4px 8px; border-radius: 999px; border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-muted); font-size: var(--sage-fs-xs); font-weight: 600; }
.sage-desktop .usage-status-pill[data-state="ready"] { border-color: color-mix(in oklab, var(--sage-success) 35%, transparent); color: var(--sage-success); }
.sage-desktop .usage-close-btn { width: 28px; height: 28px; border: 0; border-radius: 6px; background: transparent; color: var(--sage-muted); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex: none; }
.sage-desktop .usage-close-btn:hover { background: var(--sage-raised); color: var(--sage-ink); }
.sage-desktop .usage-metric-box { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-canvas); }
.sage-desktop .usage-metric-title { font-size: var(--sage-fs-xs); font-weight: 600; color: var(--sage-faint); }
.sage-desktop .usage-metric-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.sage-desktop .usage-metric-cell { display: flex; flex-direction: column; gap: 2px; }
.sage-desktop .usage-metric-label { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .usage-metric-val { font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-ink); font-variant-numeric: tabular-nums; }
.sage-desktop .appearance-live-preview { display: flex; flex-direction: column; gap: 8px; padding: 12px 0 20px; border-bottom: 1px solid var(--sage-divider-hairline); }
.sage-desktop .appearance-preview-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-desktop .appearance-preview-head h3 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .appearance-preview-meta { padding: 4px 10px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); font-weight: 600; }
.sage-desktop .appearance-preview-stage { display: flex; flex-direction: column; gap: 12px; padding: 16px; border: 1px solid var(--sage-border); border-radius: 14px; }
.sage-desktop .appearance-preview-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-desktop .appearance-preview-bar-title { display: flex; align-items: center; gap: 8px; }
.sage-desktop .appearance-preview-bar-title strong { font-size: var(--sage-fs-section); font-weight: 600; }
.sage-desktop .appearance-preview-badge { padding: 4px 8px; border-radius: 999px; font-size: var(--sage-fs-xs); font-weight: 600; font-variant-numeric: tabular-nums; }
.sage-desktop .appearance-preview-pack { font-size: var(--sage-fs-sm); }
.sage-desktop .appearance-preview-experts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
@media (max-width: 720px) { .sage-desktop .appearance-preview-experts { grid-template-columns: 1fr; } }
.sage-desktop .appearance-preview-card { display: flex; align-items: center; gap: 8px; padding: 10px; border: 1px solid var(--sage-border); border-radius: 10px; min-width: 0; }
.sage-desktop .appearance-preview-avatar { flex: none; }
.sage-desktop .appearance-preview-expert-meta { display: flex; flex-direction: column; min-width: 0; }
.sage-desktop .appearance-preview-expert-meta strong { font-size: var(--sage-fs-body-sm); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sage-desktop .appearance-preview-expert-meta span { font-size: var(--sage-fs-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sage-desktop .appearance-preview-sample { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; flex-wrap: wrap; }
.sage-desktop .appearance-preview-sample-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.sage-desktop .appearance-preview-sample-copy strong { font-size: var(--sage-fs-body-sm); font-weight: 600; }
.sage-desktop .appearance-preview-sample-copy span { font-size: var(--sage-fs-sm); }
.sage-desktop .appearance-preview-sample-actions { display: flex; align-items: center; gap: 8px; flex: none; }
.sage-desktop .appearance-preview-chip-secondary, .sage-desktop .appearance-preview-chip-primary { padding: 6px 12px; border-radius: 6px; font-size: var(--sage-fs-body-sm); font-weight: 500; white-space: nowrap; }
.sage-desktop .appearance-preview-chip-secondary { border: 1px solid var(--sage-border); }
.sage-desktop .sg-toast { position: fixed; right: 24px; bottom: 24px; z-index: 60; min-width: 280px; max-width: min(460px, calc(100vw - 32px)); min-height: 44px; padding: 8px 16px; border-radius: 10px; background: var(--sage-primary); color: var(--sage-primary-text); box-shadow: var(--sage-shadow); display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.sage-desktop .sg-toast[data-toast-tone="danger"] { background: var(--sage-danger); color: var(--sage-action-text); }
.sage-desktop .sg-toast-message { font-size: var(--sage-fs-body-sm); line-height: 1.4; }
.sage-desktop .sg-toast-actions { display: inline-flex; align-items: center; gap: 8px; flex: none; }
.sage-desktop .sg-toast-countdown { font-size: var(--sage-fs-xs); font-variant-numeric: tabular-nums; color: inherit; }
.sage-desktop .sg-toast-action { padding: 4px 12px; border-radius: 6px; border: 0; background: color-mix(in oklab, var(--sage-primary-text) 16%, transparent); color: inherit; font-size: var(--sage-fs-xs); font-weight: 500; }
.sage-desktop .sg-toast-action:hover:not(:disabled) { background: color-mix(in oklab, var(--sage-primary-text) 26%, transparent); }
.sage-desktop .sg-toast-close { width: 24px; height: 24px; border-radius: 6px; border: 0; background: transparent; color: inherit; display: inline-flex; align-items: center; justify-content: center; font-size: var(--sage-fs-body); }
.sage-desktop .state-panel[data-tone="denied"] .state-panel-icon { color: var(--sage-danger); }
.sage-desktop .state-panel-skeleton { display: flex; flex-direction: column; align-items: center; gap: 8px; width: 180px; margin-bottom: 8px; }
.sage-desktop .state-panel-skeleton-bar { width: 100%; height: 12px; border-radius: 6px; background: var(--sage-raised); }
.sage-desktop .state-panel-skeleton-bar:last-child { width: 65%; }`,
  `.sage-desktop .sg-keyboard-approval-slot { display: flex; flex-direction: column; gap: 8px; }`,
  // Experts directory aligned to Stitch 2.7 baseline (node_16841272954448933559):
  // full-bleed header with search + create, underline filter tabs, Sage assistant banner,
  // and 3/2/1-column cards with 32px avatars, trait pills, and footer actions.
  `.sage-desktop .experts-page,
.sage-desktop[data-content-width="standard"] .experts-page,
.sage-desktop[data-content-width="wide"] .experts-page { width: 100%; max-width: none; margin: 0; padding: 0; gap: 0; overflow-y: auto; }
.sage-desktop .experts-header-block { flex-shrink: 0; display: flex; flex-direction: column; gap: 12px; padding: 16px 16px 0; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .experts-header.sg-page-header { display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: 12px 16px; margin: 0; min-width: 0; }
.sage-desktop .experts-header .sg-page-header-text { flex: 1 1 260px; gap: 4px; }
.sage-desktop .experts-header .sg-page-header-title-row { gap: 8px; }
.sage-desktop .experts-header .partition-count { display: none; }
:root .sage-desktop .experts-header h1 { margin: 0; font-size: var(--sage-fs-display); line-height: 36px; font-weight: 600; letter-spacing: -0.025em; color: var(--sage-ink); }
.sage-desktop .experts-header .sg-page-header-subtitle { margin: 0; max-width: none; font-size: var(--sage-fs-body-sm); line-height: 20px; font-weight: 500; color: var(--sage-muted); }
.sage-desktop .experts-header .sg-page-header-actions { flex: 0 0 auto; align-items: center; flex-wrap: nowrap; gap: 8px; }
.sage-desktop .experts-header-actions { position: relative; display: flex; align-items: center; flex-wrap: nowrap; gap: 8px; }
.sage-desktop .experts-header-actions .experts-search { width: 170px; }
.sage-desktop .experts-header-actions .experts-search input { height: 30px; min-height: 30px; padding: 4px 12px 4px 32px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); line-height: 20px; }
.sage-desktop .experts-header-actions .experts-search input::placeholder { color: var(--sage-faint); }
.sage-desktop .experts-header-actions .sg-input-wrap > svg:first-of-type { left: 10px; width: 14px; height: 14px; }
.sage-desktop .experts-header-actions .text-button { min-height: 30px; padding: 4px 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .experts-header-actions .sg-create { min-height: 30px; padding: 4px 16px; gap: 6px; border: 0; border-radius: 6px; background: var(--sage-primary); color: var(--sage-primary-text); font-size: var(--sage-fs-body-sm); line-height: 20px; font-weight: 500; white-space: nowrap; }
.sage-desktop .experts-header-actions .sg-create svg { width: 14px; height: 14px; }
.sage-desktop .experts-header-actions .sg-create:hover:not(:disabled) { background: var(--sage-action-hover); color: var(--sage-action-text); }
.sage-desktop .experts-tabs-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-desktop .experts-filters.sg-tabs { display: flex; align-items: center; gap: 16px; flex-wrap: nowrap; }
.sage-desktop .experts-filters .experts-filter-tab { display: inline-flex; align-items: center; gap: 4px; min-height: 0; padding: 0 0 12px; border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: transparent; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); line-height: 20px; font-weight: 500; white-space: nowrap; }
.sage-desktop .experts-filters .experts-filter-tab:hover:not(:disabled) { background: transparent; color: var(--sage-ink); }
.sage-desktop .experts-filters .experts-filter-tab[aria-pressed="true"] { color: var(--sage-ink); border-bottom-color: var(--sage-primary); }
.sage-desktop .experts-filter-count { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; padding: 2px 6px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); line-height: 16px; font-weight: 600; font-variant-numeric: tabular-nums; }
.sage-desktop .experts-filter-tab[aria-pressed="true"] .experts-filter-count { color: var(--sage-ink); }
.sage-desktop .experts-tools-side { display: flex; align-items: center; flex-wrap: nowrap; gap: 8px; min-width: 0; }
.sage-desktop .experts-scenario-filter { position: relative; }
.sage-desktop .experts-filter-pill { display: inline-flex; align-items: center; height: 30px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); line-height: 18px; font-weight: 400; white-space: nowrap; }
.sage-desktop .experts-filter-pill:hover:not(:disabled) { background: var(--sage-raised); }
.sage-desktop .experts-scenario-popover { position: absolute; right: 0; top: calc(100% + 6px); z-index: 30; width: 380px; max-width: calc(100vw - 32px); padding: 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-surface); box-shadow: var(--sage-shadow); }
.sage-desktop .experts-scenario-popover[hidden] { display: none; }
.sage-desktop .experts-scenario-popover .sg-facet-row { margin: 0; gap: 6px; }
.sage-desktop .experts-domain-pill { display: inline-flex; align-items: center; height: 30px; padding: 4px 8px 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); line-height: 18px; font-weight: 400; white-space: nowrap; }
.sage-desktop .experts-domain-pill > span { color: var(--sage-ink); }
.sage-desktop .experts-domain-pill .experts-domain-filter { order: 0; height: 22px; min-height: 22px; max-width: 140px; padding: 0 16px 0 0; border: 0; border-radius: 0; background: transparent; color: var(--sage-ink); font-size: var(--sage-fs-sm); line-height: 18px; }
.sage-desktop .experts-body { display: flex; flex-direction: column; gap: 24px; padding: 16px; min-width: 0; }
.sage-desktop .sg-assistant-card { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 16px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); }
.sage-desktop .sg-assistant-main { display: flex; align-items: center; gap: 12px; min-width: 0; }
.sage-desktop .sg-assistant-avatar { display: grid; place-items: center; width: 40px; height: 40px; flex: none; border-radius: 999px; background: var(--sage-primary); color: var(--sage-primary-text); font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; }
.sage-desktop .sg-assistant-copy { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.sage-desktop .sg-assistant-title-row { display: flex; align-items: center; gap: 8px; }
.sage-desktop .sg-assistant-title-row h2 { margin: 0; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; letter-spacing: -0.012em; color: var(--sage-ink); }
.sage-desktop .sg-assistant-badge { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); line-height: 16px; font-weight: 600; white-space: nowrap; }
.sage-desktop .sg-assistant-copy p { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 20px; font-weight: 500; color: var(--sage-muted); }
.sage-desktop .sg-assistant-chat { flex: none; min-height: 30px; padding: 4px 16px; border-radius: 6px; background: var(--sage-primary); color: var(--sage-primary-text); font-size: var(--sage-fs-body-sm); line-height: 20px; font-weight: 500; }
.sage-desktop .sg-assistant-chat:hover:not(:disabled) { background: var(--sage-action-hover); color: var(--sage-action-text); }
.sage-desktop .experts-result-count { margin: 0; }
.sage-desktop .experts-sections { display: flex; flex-direction: column; gap: 24px; }
.sage-desktop .experts-group { display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .experts-group-title { display: flex; align-items: center; gap: 8px; margin: 0; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; letter-spacing: -0.012em; color: var(--sage-ink); }
.sage-desktop .experts-group-count { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); line-height: 16px; font-weight: 600; font-variant-numeric: tabular-nums; }
.sage-desktop .experts-grid { display: grid; grid-template-columns: minmax(0, 1fr); align-items: stretch; gap: 16px; margin: 0; padding: 0; list-style: none; }
@media (min-width: 768px) { .sage-desktop .experts-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.sage-desktop .expert-card.sg-employee-card { display: flex; flex-direction: column; justify-content: space-between; align-items: stretch; gap: 16px; min-width: 0; min-height: 0; height: auto; padding: 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); box-shadow: none; text-align: left; transition: border-color var(--sage-motion); }
.sage-desktop .expert-card:hover { border-color: var(--sage-brand-border); }
.sage-desktop .expert-card-main { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.sage-desktop .expert-card .sg-identity { display: flex; align-items: center; gap: 8px; min-height: 0; }
.sage-desktop .expert-card .expert-directory-avatar { width: 32px; height: 32px; border-radius: 999px; flex: none; }
.sage-desktop .expert-card .expert-avatar { display: block; width: 32px; height: 32px; border-radius: 999px; object-fit: cover; }
.sage-desktop .expert-card .expert-avatar-initial { width: 32px; height: 32px; border-radius: 999px; font-size: 12px; }
.sage-desktop .expert-card .sg-identity-text { display: flex; flex-direction: column; gap: 0; min-width: 0; flex: 1; }
:root .sage-desktop .expert-card .expert-role-heading { margin: 0; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; letter-spacing: -0.012em; color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .expert-card .expert-role-caption { font-size: var(--sage-fs-sm); line-height: 18px; font-weight: 400; letter-spacing: 0.01em; color: var(--sage-faint); overflow-wrap: anywhere; }
:root .sage-desktop .expert-card .expert-mission { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; flex: none; min-height: 0; margin: 0; font-size: var(--sage-fs-body-sm); line-height: 20px; font-weight: 500; color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .expert-card .expert-traits { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 4px; min-height: 0; margin: 0; padding-top: 4px; }
.sage-desktop .expert-card .sg-trait { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); line-height: 16px; font-weight: 600; }
.sage-desktop .expert-card .expert-actions { display: flex; align-items: center; justify-content: space-between; flex-wrap: nowrap; gap: 8px; width: auto; margin: 0; padding-top: 12px; border-top: 1px solid var(--sage-border-tertiary); }
.sage-desktop .expert-card .expert-runtime-tag { display: inline-flex; align-items: center; min-width: 0; padding: 2px 8px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-muted); font-size: var(--sage-fs-xs); line-height: 16px; font-weight: 600; white-space: normal; overflow-wrap: anywhere; }
.sage-desktop .expert-card .expert-runtime-tag[data-runtime-state="runnable"] { border-color: color-mix(in oklab, var(--sage-success) 40%, transparent); color: var(--sage-success); }
.sage-desktop .expert-card .expert-turn-tag { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); line-height: 16px; }
.sage-desktop .expert-card .expert-actions .sg-button, .sage-desktop .expert-card .expert-actions .expert-chat-button { flex: none; width: auto; min-height: 30px; padding: 4px 12px; gap: 4px; margin-left: auto; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); box-shadow: none; font-size: var(--sage-fs-body-sm); line-height: 20px; font-weight: 500; }
.sage-desktop .expert-card .expert-actions .sg-button svg { width: 14px; height: 14px; }
.sage-desktop .expert-card:hover .expert-actions .sg-button:not(:disabled), .sage-desktop .expert-card .expert-actions .sg-button:focus-visible { background: var(--sage-raised); color: var(--sage-ink); box-shadow: none; }
.sage-desktop .expert-card .expert-actions .sg-button:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); border-color: transparent; box-shadow: none; }
@media (min-width: 1280px) {
  .sage-desktop .experts-header-block { padding: 24px 32px 0; }
  .sage-desktop .experts-header-actions .experts-search { width: 220px; }
  .sage-desktop .experts-filters.sg-tabs { gap: 24px; }
  .sage-desktop .experts-body { padding: 32px; }
  .sage-desktop .experts-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 767px) {
  .sage-desktop .experts-header .sg-page-header-actions { width: 100%; flex: 0 1 auto; max-width: 100%; }
  .sage-desktop .experts-header-actions { width: 100%; max-width: 100%; min-width: 0; flex-wrap: wrap; }
  .sage-desktop .experts-header-actions .experts-search { width: 100%; flex: 1 1 100%; min-width: 0; }
  .sage-desktop .experts-filters.sg-tabs { flex-wrap: wrap; gap: 12px; }
  .sage-desktop .experts-tools-side { flex-wrap: wrap; }
}`,
].join('\n')
