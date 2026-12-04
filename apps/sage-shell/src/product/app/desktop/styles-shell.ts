import { SAGE_BRAND_FONT_FAMILY } from '../../fonts.js'
import { SAGE_DESKTOP_MCP_CSS } from './extensions/styles-mcp.js'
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
  `.sage-desktop .sidebar-group-label { margin: 16px 0 4px 12px; font-size: 11px; line-height: 16px; font-weight: 500; color: var(--sage-faint); }
@media (max-width: 860px) { .sage-desktop .product-sidebar:not(.mobile-expanded) .sidebar-group-label { display: none; } }`,
  // Settings nav: the folded 企业管理 group (ADR-0491 B4).
  `.sage-desktop .settings-nav-fold > summary { display: flex; align-items: center; gap: 8px; cursor: pointer; list-style: none; border-radius: 6px; }
.sage-desktop .settings-nav-fold > summary::-webkit-details-marker { display: none; }
.sage-desktop .settings-nav-fold > summary::after { content: ""; width: 6px; height: 6px; margin-left: auto; margin-right: 8px; border-right: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor; transform: rotate(-45deg); transition: transform var(--sage-motion); }
.sage-desktop .settings-nav-fold[open] > summary::after { transform: rotate(45deg); }
.sage-desktop .settings-nav-fold > summary small { font-size: 11px; font-weight: 400; color: var(--sage-faint); }
.sage-desktop .settings-nav-fold > summary:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }`,
  // Expert cards: the whole card opens the profile, so 对话 is a quiet secondary control that
  // fills only on the card being pointed at — 53 solid buttons no longer compete (ADR-0491 B4).
  `.sage-desktop .expert-card .expert-actions .sg-button { background: var(--sage-surface); color: var(--sage-ink); box-shadow: inset 0 0 0 1px var(--sage-border); transition: background-color var(--sage-motion), color var(--sage-motion), transform var(--sage-motion); }
.sage-desktop .expert-card:hover .expert-actions .sg-button:not(:disabled), .sage-desktop .expert-card .expert-actions .sg-button:focus-visible { background: var(--sage-action); color: var(--sage-action-text); box-shadow: inset 0 0 0 1px var(--sage-action); }
.sage-desktop .expert-card .expert-actions .sg-button:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); box-shadow: none; }`,
  // Workspace page (ADR-0491 D5): four titled blocks in reading order — the workspaces, their
  // look, the matters bound to them, their edit drafts. One elevation per block: a border.
  `.sage-desktop .workspace-page { gap: 28px; }
.sage-desktop .workspace-header { align-items: flex-start; }
.sage-desktop .workspace-lede { max-width: 52em; margin: 8px 0 0; font-size: 14px; line-height: 22px; color: var(--sage-muted); text-wrap: pretty; }
.sage-desktop .workspace-block { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.sage-desktop .workspace-page h2 { margin: 0; font-size: 16px; line-height: 24px; font-weight: 600; color: var(--sage-ink); }
.sage-desktop .workspace-page .workspace-create, .sage-desktop .workspace-page .matter-section, .sage-desktop .workspace-page .edit-drafts-section, .sage-desktop .workspace-page .workspace-entry { box-shadow: none; border-radius: 14px; }
.sage-desktop .workspace-page .matter-section { margin-top: 0; }
.sage-desktop .workspace-block .state-panel, .sage-desktop .matter-section .state-panel { padding: 28px 24px; border: 1px dashed var(--sage-border); border-radius: 14px; }
.sage-desktop .workspace-entry { justify-content: flex-start; }
.sage-desktop .workspace-entry > small { margin-right: auto; }
.sage-desktop .workspace-entry .workspace-entry-mark { display: grid; place-items: center; width: 28px; height: 28px; flex-shrink: 0; border-radius: 6px; background: var(--sage-raised); color: var(--sage-muted); }
.sage-desktop .workspace-entry .workspace-entry-mark[data-tone="success"] { color: var(--sage-success); }
.sage-desktop .workspace-entry .workspace-entry-mark[data-tone="brand"] { color: var(--sage-brand); }
.sage-desktop .workspace-entry .workspace-entry-mark[data-tone="warning"] { color: var(--sage-warning); }`,
  // Diagnostics pane: the export is the pane's one action, so it reads as a button.
  `.sage-desktop .settings-pane > .page-note { margin: 8px 0 0; }
.sage-desktop .settings-pane > .diagnostics-export { margin: 20px 0 16px; }
.sage-desktop .diagnostics-export > .text-button { min-height: 36px; padding: 0 16px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); }
.sage-desktop .diagnostics-export > .text-button:hover:not(:disabled) { background: var(--sage-raised); }`,
  // Settings: folded technical detail (diagnostics readings, recent refusals).
  `.sage-desktop .settings-pane > details > summary { cursor: pointer; padding: 8px 0; font-size: 13px; font-weight: 500; color: var(--sage-muted); }
.sage-desktop .settings-pane > details > summary:hover { color: var(--sage-ink); }
.sage-desktop .settings-pane > details > summary:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); border-radius: 6px; }`,
  // Session page (B2, scoped): the rail's tabs stay on one row at any count, and a failed turn
  // shows one message — the failure card — instead of the card plus an empty-transcript line.
  `.sage-desktop .artifact-rail-tabs { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); }
.sage-desktop .turn-failure-note + .session-empty { display: none; }
.sage-desktop .scroll-bottom-pill { position: sticky; bottom: 12px; align-self: center; z-index: 5; padding: 8px 16px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-ink); font-size: 12px; box-shadow: var(--sage-shadow); }`,
  // Browser-default surfaces.
  `.sage-desktop ::selection { background: color-mix(in srgb, var(--sage-brand) 24%, transparent); color: var(--sage-ink); }
.sage-desktop * { scrollbar-width: thin; scrollbar-color: var(--sage-quaternary) transparent; }
.sage-desktop time, .sage-desktop table, .sage-desktop .sidebar-badge, .sage-desktop .partition-count, .sage-desktop kbd { font-variant-numeric: tabular-nums; }
.sage-desktop .primary-button, .sage-desktop .sg-button, .sage-desktop .send-button, .sage-desktop .text-button, .sage-desktop .icon-button, .sage-desktop .login-primary, .sage-desktop .login-trial, .sage-desktop .suggestion-card { transition: transform var(--sage-motion), background-color var(--sage-motion), border-color var(--sage-motion), color var(--sage-motion), box-shadow var(--sage-motion); }
.sage-desktop .primary-button:active:not(:disabled), .sage-desktop .sg-button:active:not(:disabled), .sage-desktop .send-button:active:not(:disabled), .sage-desktop .text-button:active:not(:disabled), .sage-desktop .icon-button:active:not(:disabled), .sage-desktop .suggestion-card:active:not(:disabled) { transform: scale(0.96); }
@keyframes sageDialogEnter { from { opacity: 0; transform: translateY(4px) scale(0.97); } to { opacity: 1; transform: translateY(0) scale(1); } }
.sage-desktop .sg-dialog, .sage-desktop .automation-dialog, .sage-desktop .knowledge-dialog { animation: sageDialogEnter var(--sage-motion) both; }
.sage-desktop .settings-memory-item { padding: 12px 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-surface); }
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
.sage-desktop .welcome-content.sg-home .welcome-heading .home-hero-title { margin: 0; font-family: ${SAGE_BRAND_FONT_FAMILY}; font-size: 28px; line-height: 36px; font-weight: 600; letter-spacing: -0.02em; color: var(--sage-ink); text-wrap: balance; }
@media (min-width: 1120px) {
  .sage-desktop .welcome-suggestions .suggestion-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
}
.sage-desktop .welcome-content.sg-home .welcome-heading .sg-task-kicker { font-size: 14px; line-height: 22px; color: var(--sage-muted); }
.sage-desktop .home-page:has(.welcome-content.sg-home) .composer { padding: 16px 16px 12px; border-radius: 14px; }
.sage-desktop .composer textarea:focus-visible { outline: none; box-shadow: none; }
.sage-desktop .settings-appearance fieldset > legend { float: left; width: 100%; margin: 0 0 12px; padding: 0; }
.sage-desktop .settings-appearance fieldset > legend + * { clear: both; }
.sage-desktop .home-page:has(.welcome-content.sg-home) .composer textarea { min-height: 52px; font-size: 14px; line-height: 26px; }
.sage-desktop .home-page:has(.welcome-content.sg-home) .home-composer > p { margin: 12px 0 0; font-size: 12px; }`,
  // Home cards: the parts the base rules in styles-lifecycle.ts do not carry.
  `.sage-desktop .sg-credential-guide .page-note { margin: 0; font-size: 13px; line-height: 22px; color: var(--sage-muted); }
.sage-desktop .sg-credential-form { display: flex; gap: 8px; margin-top: 8px; }
.sage-desktop .sg-credential-form input { flex: 1; min-width: 0; height: 36px; padding: 0 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: 13px; }
.sage-desktop .sg-credential-form input::placeholder { color: var(--sage-faint); }
.sage-desktop .sg-credential-form .primary-button { min-height: 36px; border-radius: 6px; flex-shrink: 0; }
.sage-desktop .sg-credential-form .primary-button:disabled { background: var(--sage-surface); color: var(--sage-faint); box-shadow: inset 0 0 0 1px var(--sage-border); }
.sage-desktop .sg-credential-status { margin: 4px 0 0; font-size: 12px; line-height: 20px; color: var(--sage-danger); }
.sage-desktop .sg-home-saved { margin: 0; text-align: center; font-size: 13px; color: var(--sage-success); }
.sage-desktop .sg-kickoff-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.sage-desktop .sg-kickoff-meta { margin: 0; font-size: 12px; line-height: 20px; color: var(--sage-faint); }
.sage-desktop .sg-kickoff-plan-note { margin: 0; padding: 12px 12px; border-radius: 10px; background: var(--sage-raised); font-size: 13px; line-height: 22px; color: var(--sage-muted); }
.sage-desktop .sg-kickoff-actions .primary-button { min-height: 36px; padding: 8px 20px; border-radius: 6px; }`,
  // State panel: the single shape for empty / unavailable / signed-out surfaces. One sentence of
  // what happened, one of what it means, at most two actions. Reason codes stay in data-reason.
  `.sage-desktop .state-panel { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 48px 24px; text-align: center; }
.sage-desktop .state-panel-icon { display: grid; place-items: center; width: 44px; height: 44px; margin-bottom: 8px; border-radius: 14px; background: var(--sage-raised); color: var(--sage-muted); }
.sage-desktop .state-panel[data-tone="unavailable"] .state-panel-icon { color: var(--sage-warning); }
.sage-desktop .state-panel h3 { font-size: 16px; line-height: 24px; font-weight: 600; color: var(--sage-ink); text-wrap: balance; }
.sage-desktop .state-panel p { max-width: 30em; font-size: 13px; line-height: 22px; color: var(--sage-muted); text-wrap: pretty; }
.sage-desktop .state-panel-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 12px; }
.sage-desktop .state-panel-actions .sg-button, .sage-desktop .state-panel-actions .sg-button-secondary { min-height: 36px; border-radius: 6px; }
.sage-desktop .state-panel-actions .sg-button-secondary { background: var(--sage-surface); color: var(--sage-ink); border-color: var(--sage-border); }
.sage-desktop .state-panel-actions .sg-button-secondary:hover:not(:disabled) { background: var(--sage-raised); }`,
  // First-run frame (login S001, onboarding S002): a brand column that says what Sage does and
  // a task column that holds the one thing to do next. Replaces the floating card on blank canvas.
  `.sage-desktop.first-run { position: fixed; inset: 0; z-index: 40; display: grid; grid-template-columns: minmax(320px, 5fr) minmax(0, 7fr); background: var(--sage-canvas); }
.sage-desktop .first-run-brand { display: flex; flex-direction: column; gap: 32px; min-width: 0; padding: clamp(76px, 15vh, 140px) 48px 40px; background: var(--sage-sidebar); border-right: 1px solid var(--sage-divider-hairline); -webkit-app-region: drag; }
.sage-desktop .first-run-tagline { font-family: ${SAGE_BRAND_FONT_FAMILY}; font-size: 20px; line-height: 34px; font-weight: 600; letter-spacing: -0.02em; color: var(--sage-ink); }
.sage-desktop .first-run-tagline span { display: block; }
.sage-desktop .first-run-points { display: grid; gap: 24px; margin: 0; padding: 0; list-style: none; }
.sage-desktop .first-run-points li { display: grid; grid-template-columns: 20px minmax(0, 1fr); column-gap: 16px; align-items: start; }
.sage-desktop .first-run-points svg { margin-top: 4px; color: var(--sage-brand); }
.sage-desktop .first-run-points strong { display: block; font-size: 14px; line-height: 22px; font-weight: 600; color: var(--sage-ink); }
.sage-desktop .first-run-points span { display: block; margin-top: 4px; font-size: 13px; line-height: 21px; color: var(--sage-muted); }
.sage-desktop .first-run-foot { margin-top: auto; font-size: 12px; line-height: 20px; color: var(--sage-faint); }
.sage-desktop .first-run-main { position: relative; display: flex; align-items: flex-start; justify-content: center; min-width: 0; padding: clamp(88px, 19vh, 176px) 48px 40px; overflow-y: auto; }
.sage-desktop .first-run-main::before { content: ""; position: absolute; top: 0; left: 0; right: 0; height: 44px; -webkit-app-region: drag; }
.sage-desktop .first-run-panel { display: flex; flex-direction: column; width: min(440px, 100%); }
.sage-desktop .first-run-panel h1 { font-size: 28px; line-height: 36px; font-weight: 600; letter-spacing: -0.02em; color: var(--sage-ink); text-wrap: balance; }
.sage-desktop .first-run-lede { margin-top: 12px; font-size: 14px; line-height: 24px; color: var(--sage-muted); text-wrap: pretty; }

.sage-desktop .login-primary, .sage-desktop .login-trial { display: inline-flex; align-items: center; justify-content: center; gap: 8px; width: 100%; min-height: 44px; padding: 0 16px; border-radius: 10px; font-size: 14px; font-weight: 600; }
.sage-desktop .login-primary { margin-top: 32px; background: var(--sage-action); color: var(--sage-action-text); }
.sage-desktop .login-primary:hover:not(:disabled) { background: var(--sage-action-hover); }
.sage-desktop .login-primary:active:not(:disabled) { background: var(--sage-action-pressed); transform: scale(0.96); }
.sage-desktop .login-primary:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sage-desktop .login-hint { margin-top: 12px; font-size: 12px; line-height: 20px; color: var(--sage-faint); }
.sage-desktop .login-note { margin-top: 12px; font-size: 13px; line-height: 22px; color: var(--sage-warning); }
.sage-desktop .login-divider { height: 1px; margin: 28px 0; border: 0; background: var(--sage-divider-hairline); }
.sage-desktop .login-trial { border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); font-size: 13px; font-weight: 500; }
.sage-desktop .login-trial:hover:not(:disabled) { background: var(--sage-raised); }
.sage-desktop .login-terms { margin-top: 28px; font-size: 12px; line-height: 20px; color: var(--sage-faint); }

.sage-desktop .onboarding-card { display: flex; flex-direction: column; width: min(520px, 100%); }
.sage-desktop .onboarding-steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 0 0 12px; padding: 0; list-style: none; }
.sage-desktop .onboarding-steps li { height: 3px; border-radius: 999px; background: var(--sage-divider); transition: background-color var(--sage-motion); }
.sage-desktop .onboarding-steps li[data-reached="true"] { background: var(--sage-brand); }
.sage-desktop .onboarding-progress { margin-bottom: 28px; font-size: 12px; line-height: 20px; color: var(--sage-faint); font-variant-numeric: tabular-nums; }
.sage-desktop .onboarding-step { display: flex; flex-direction: column; }
.sage-desktop .onboarding-title { font-size: 28px; line-height: 36px; font-weight: 600; letter-spacing: -0.02em; color: var(--sage-ink); text-wrap: balance; }
.sage-desktop .onboarding-lede { margin-top: 12px; font-size: 14px; line-height: 24px; color: var(--sage-muted); text-wrap: pretty; }
.sage-desktop .onboarding-groups { display: flex; flex-direction: column; gap: 24px; margin-top: 28px; }
.sage-desktop .onboarding-group { display: flex; flex-direction: column; gap: 12px; margin: 0; padding: 0; border: 0; }
.sage-desktop .onboarding-group legend { padding: 0; margin-bottom: 12px; font-size: 13px; font-weight: 600; color: var(--sage-ink); }
.sage-desktop .onboarding-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.sage-desktop .onboarding-chip { min-height: 34px; padding: 8px 16px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-ink); font-size: 13px; transition: background-color var(--sage-motion), border-color var(--sage-motion), color var(--sage-motion); }
.sage-desktop .onboarding-chip:hover:not(:disabled) { background: var(--sage-raised); }
.sage-desktop .onboarding-chip.is-selected { border-color: var(--sage-action); background: var(--sage-action); color: var(--sage-action-text); }
.sage-desktop .onboarding-chip.is-selected:hover:not(:disabled) { background: var(--sage-action-hover); }
.sage-desktop .onboarding-chip.is-preset { border-style: dashed; color: var(--sage-muted); }
.sage-desktop .onboarding-presets { margin-top: 20px; }
.sage-desktop .onboarding-presets .page-note { margin: 0 0 12px; }
.sage-desktop .onboarding-actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 36px; }
.sage-desktop .onboarding-actions-right { display: flex; align-items: center; gap: 12px; margin-left: auto; }
.sage-desktop .onboarding-actions .sg-button, .sage-desktop .onboarding-actions .sg-button-secondary { min-height: 40px; padding: 0 20px; border-radius: 10px; font-size: 14px; }
.sage-desktop .onboarding-actions .sg-button-secondary { border-color: var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); }
.sage-desktop .onboarding-actions .sg-button-secondary:hover:not(:disabled) { background: var(--sage-raised); }
.sage-desktop .onboarding-actions .onboarding-skip { border-color: transparent; background: none; color: var(--sage-muted); padding: 0 12px; }
.sage-desktop .onboarding-themes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 28px; }
.sage-desktop .onboarding-theme { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); text-align: left; transition: border-color var(--sage-motion), background-color var(--sage-motion); }
.sage-desktop .onboarding-theme:hover:not(:disabled) { background: var(--sage-raised); }
.sage-desktop .onboarding-theme.is-selected { border-color: var(--sage-action); box-shadow: 0 0 0 1px var(--sage-action); background: var(--sage-surface); }
.sage-desktop .onboarding-theme-swatch { display: block; width: 100%; margin-bottom: 8px; border: 1px solid var(--sage-divider-hairline); border-radius: 10px; overflow: hidden; }
.sage-desktop .onboarding-theme-swatch svg { display: block; width: 100%; height: auto; }
.sage-desktop .onboarding-theme strong { padding: 0 4px; font-size: 14px; line-height: 22px; color: var(--sage-ink); }
.sage-desktop .onboarding-theme small { padding: 0 4px; font-size: 12px; line-height: 20px; color: var(--sage-muted); }
.sage-desktop .onboarding-status { margin-top: 16px; font-size: 13px; line-height: 22px; color: var(--sage-warning); }
.sage-desktop .onboarding-alt { margin: 12px 0 0; font-size: 13px; }
.sage-desktop .onboarding-alt .text-button { padding: 0; }
@media (max-width: 760px) {
  .sage-desktop.first-run { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  .sage-desktop .first-run-brand { gap: 12px; padding: 56px 24px 20px; border-right: 0; border-bottom: 1px solid var(--sage-divider-hairline); }
  .sage-desktop .first-run-tagline { max-width: none; font-size: 20px; line-height: 28px; }
  .sage-desktop .first-run-points, .sage-desktop .first-run-foot { display: none; }
  .sage-desktop .first-run-main { align-items: flex-start; padding: 28px 24px; }
  .sage-desktop .first-run-main::before { display: none; }
  .sage-desktop .onboarding-themes { grid-template-columns: minmax(0, 1fr); }
  .sage-desktop .sg-kickoff-fields { grid-template-columns: minmax(0, 1fr); }
}`,
  // Session page (W1, 2026-11-20 redesign — direction A column + direction C stage rail):
  // the transcript centers at 780px, assistant replies read as an open column instead of one
  // card per message, the header carries the authoritative stage rail, and the composer
  // narrows to the same column while a session is on screen.
  `.sage-desktop .session-stages { flex: none; }
.sage-desktop .session-stages ol { display: flex; align-items: center; flex-wrap: wrap; list-style: none; margin: 0; padding: 0; }
.sage-desktop .session-stages li { display: flex; align-items: center; gap: 4px; font-size: 11px; line-height: 16px; color: var(--sage-faint); white-space: nowrap; }
.sage-desktop .session-stages li + li::before { content: ""; width: 12px; height: 1px; background: var(--sage-divider); margin: 0 8px; flex: none; }
.sage-desktop .session-stage-dot { width: 7px; height: 7px; flex: none; border-radius: 50%; border: 1.5px solid var(--sage-faint); }
.sage-desktop .session-stages li[data-stage-state="done"] { color: var(--sage-muted); }
.sage-desktop .session-stages li[data-stage-state="done"] .session-stage-dot { background: var(--sage-success); border-color: var(--sage-success); }
.sage-desktop .session-stages li[data-stage-state="active"] { color: var(--sage-ink); font-weight: 600; }
.sage-desktop .session-stages li[data-stage-state="active"] .session-stage-dot { background: var(--sage-brand); border-color: var(--sage-brand); }
.sage-desktop .session-stages li[data-stage-state="waiting"] { color: var(--sage-warning); font-weight: 600; }
.sage-desktop .session-stages li[data-stage-state="waiting"] .session-stage-dot { background: var(--sage-warning); border-color: var(--sage-warning); }
.sage-desktop .session-stages li[data-stage-state="error"] { color: var(--sage-danger); font-weight: 600; }
.sage-desktop .session-stages li[data-stage-state="error"] .session-stage-dot { background: var(--sage-danger); border-color: var(--sage-danger); }
.sage-desktop .session-stage-hint { font-weight: 400; opacity: .8; }
.sage-desktop .session-pending-scroll { width: min(100%, 780px); margin-inline: auto; }
.sage-desktop .message-scroll { width: min(100%, 780px); margin-inline: auto; }
.sage-desktop .conversation-tail { width: min(100%, 780px); margin-inline: auto; }
.sage-desktop .assistant-message { padding: 0; border: 0; background: transparent; }
.sage-desktop .assistant-heading { margin-bottom: 8px; }
.sage-desktop .home-composer--session { width: min(780px, calc(100% - 48px)); }`,
  // Shell + home (W2, 2026-11-20): the topline carries a glanceable connection chip beside
  // the bell, the search page's page-hits show their keyboard shortcut, and the home's
  // needs-action section mirrors the in-progress list with a warning-tinted head.
  `.sage-desktop .shell-topline { display: flex; align-items: center; gap: 12px; }
.sage-desktop .shell-status { display: inline-flex; align-items: center; gap: 8px; margin-right: auto; padding: 4px 12px; border: 0; border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-family: inherit; font-size: 11px; line-height: 16px; cursor: pointer; -webkit-app-region: no-drag; }
.sage-desktop .shell-status:hover { background: var(--sage-border); }
.sage-desktop .shell-status-dot { width: 7px; height: 7px; flex: none; border-radius: 50%; background: var(--sage-faint); }
.sage-desktop .shell-status[data-runtime="ready"] .shell-status-dot { background: var(--sage-success); }
.sage-desktop .shell-status[data-runtime="recovering"] .shell-status-dot { background: var(--sage-warning); }
.sage-desktop .shell-status[data-runtime="unavailable"] .shell-status-dot, .sage-desktop .shell-status[data-runtime="blocked"] .shell-status-dot { background: var(--sage-danger); }
.sage-desktop .search-page-hit .search-page-kbd { margin-left: auto; padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-raised); color: var(--sage-faint); font-family: inherit; font-size: 11px; }`,
  // F01 (Figma Page 2 anti-overflow + compact density + contentWidth + fontStyle + hovercard):
  `:root[data-sage-density="compact"] .sage-desktop .sidebar-row { min-height: 28px; margin-bottom: 4px; }
:root[data-sage-density="compact"] .sage-desktop .sidebar-tree-matter, :root[data-sage-density="compact"] .sage-desktop .sidebar-tree-workspace { min-height: 26px; }
:root[data-sage-density="compact"] .sage-desktop .matter-row { padding-top: 8px; padding-bottom: 8px; }
.sage-desktop.product-window[data-content-width="wide"] .message-scroll, .sage-desktop.product-window[data-content-width="wide"] .session-pending-scroll, .sage-desktop.product-window[data-content-width="wide"] .conversation-tail, .sage-desktop.product-window[data-content-width="wide"] .home-composer--session { width: min(100%, 1080px); }
.sage-desktop.product-window[data-font-style="serif"] .assistant-message, .sage-desktop.product-window[data-font-style="serif"] .knowledge-entry-full { font-family: Georgia, "Songti SC", "Noto Serif SC", serif; }
.sage-desktop .market-snapshot-card > .page-note, .sage-desktop .extension-card-note, .sage-desktop .knowledge-entry-summary, .sage-desktop .expert-card p { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.sage-desktop .market-badge, .sage-desktop .sidebar-badge, .sage-desktop .control-item-badge { flex-shrink: 0; }
.sage-desktop .sidebar-ws-hovercard { margin: 4px 12px 8px; padding: 8px 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); box-shadow: var(--sage-shadow); display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .sidebar-ws-hovercard strong { font-size: 12px; color: var(--sage-ink); }
.sage-desktop .sidebar-ws-hovercard small { font-size: 11px; color: var(--sage-muted); }`,
  SAGE_DESKTOP_MCP_CSS,
  SAGE_DESKTOP_STATIC_SURFACE_CSS,
].join('\n')
