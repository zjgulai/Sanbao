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
.sage-desktop[data-macos-traffic-lights="true"] .product-sidebar.collapsed .sidebar-top { height: auto; padding: 48px 8px 8px; justify-content: center; }`,
  // Sidebar groups (ADR-0491 D4): a quiet label per group; hidden when the rail is icon-only.
  `.sage-desktop .sidebar-group-label { margin: 16px 0 4px 12px; font-size: var(--sage-fs-xs); line-height: 16px; font-weight: 500; color: var(--sage-faint); }
@media (max-width: 860px) { .sage-desktop .product-sidebar:not(.mobile-expanded) .sidebar-group-label { display: none; } }`,
  // Workspace page (ADR-0491 D5): four titled blocks in reading order — the workspaces, their
  // look, the matters bound to them, their edit drafts. One elevation per block: a border.
  `.sage-desktop .workspace-page { gap: 28px; }
.sage-desktop {
.workspace-block { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.workspace-page h2 { margin: 0; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; color: var(--sage-ink); }
.workspace-page .workspace-create, .workspace-page .matter-section, .workspace-page .edit-drafts-section { box-shadow: none; border-radius: 14px; }
.workspace-page .matter-section { margin-top: 0; }
}
.sage-desktop .workspace-block .state-panel, .sage-desktop .matter-section .state-panel { padding: 28px 24px; border: 1px dashed var(--sage-border); border-radius: 14px; }`,
  // Diagnostics pane: the export is the pane's one action, so it reads as a button.
  `.sage-desktop .settings-pane > .page-note { margin: 8px 0 0; }
.sage-desktop {
.settings-pane > .diagnostics-export { margin: 20px 0 16px; }
.diagnostics-export .sg-row-actions > .text-button, .diagnostics-reverify-btn { height: 32px; min-height: 32px; padding: 0 14px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); white-space: nowrap; flex-shrink: 0; }
.diagnostics-export .sg-row-actions > .text-button:hover:not(:disabled), .diagnostics-reverify-btn:hover:not(:disabled) { background: var(--sage-raised); }
.diagnostics-export-host { min-width: 0; }
}
.sage-desktop .diagnostics-reverify-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 12px 0 0; }`,
  // Settings: folded technical detail (diagnostics readings, recent refusals).
  `.sage-desktop .settings-pane > details > summary { cursor: pointer; padding: 8px 0; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-muted); }
.sage-desktop .settings-pane > details > summary:hover { color: var(--sage-ink); }
.sage-desktop .settings-pane > details > summary:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); border-radius: 6px; }`,
  // Session page (B2, scoped): the rail's tabs stay on one row at any count, and a failed turn
  // shows one message — the failure card — instead of the card plus an empty-transcript line.
  `.sage-desktop .artifact-rail-tabs { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); }
.sage-desktop {
.turn-failure-note + .session-empty { display: none; }
.session-scroll-bottom-row { display: flex; justify-content: center; flex-shrink: 0; padding: 4px 12px; }
}
.sage-desktop .scroll-bottom-pill { position: static; padding: 8px 16px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); box-shadow: var(--sage-shadow); }`,
  // Browser-default surfaces.
  `.sage-desktop ::selection { background: color-mix(in oklab, var(--sage-brand) 24%, transparent); color: var(--sage-ink); }
.sage-desktop {
* { scrollbar-width: thin; scrollbar-color: var(--sage-quaternary) transparent; }
time, table, .sidebar-badge, .partition-count, kbd { font-variant-numeric: tabular-nums; }
}
.sage-desktop :is(.primary-button, .sg-button, .send-button, .text-button, .icon-button, .login-primary, .login-trial, .suggestion-card) { transition: transform var(--sage-motion), background-color var(--sage-motion), border-color var(--sage-motion), color var(--sage-motion), box-shadow var(--sage-motion); }
.sage-desktop :is(.primary-button, .sg-button, .send-button, .text-button, .icon-button, .suggestion-card):active:not(:disabled) { transform: scale(0.96); }
@keyframes sageDialogEnter { from { opacity: 0; transform: translateY(4px) scale(0.97); } to { opacity: 1; transform: translateY(0) scale(1); } }
.sage-desktop :is(.sg-dialog, .automation-dialog, .knowledge-dialog) { animation: sageDialogEnter var(--sage-motion) both; }
.sage-desktop .settings-memory-item { display: grid; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop :is(.expert-card p, .market-snapshot-card .page-note, .extension-card-desc, .knowledge-entry-summary) { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }`,
  // Reading order on home: greeting, setup card, confirmation card, composer, then examples and
  // in-progress. The composer is a sibling of the content wrapper in the DOM, so the wrapper is
  // display:contents and each block is ordered as a direct flex item of the page column.
  `.sage-desktop .welcome-content.sg-home { display: contents; }
.sage-desktop {
.welcome-content.sg-home > *, .home-page:has(.welcome-content.sg-home) > .home-composer { width: min(760px, calc(100% - 56px)); max-width: none; margin: 0 auto; flex-shrink: 0; }
.welcome-content.sg-home > .welcome-heading { order: 1; }
.welcome-content.sg-home > .sg-credential-guide, .welcome-content.sg-home > .sg-home-saved { order: 2; }
.welcome-content.sg-home > .sg-kickoff-card { order: 3; }
.home-page:has(.welcome-content.sg-home) > .home-composer { order: 4; }
.welcome-content.sg-home > .welcome-suggestions { order: 6; margin-top: 8px; }
.welcome-content.sg-home > .home-attention-card { order: 7; margin-top: 8px; }
}
.sage-desktop .welcome-content.sg-home .welcome-heading { gap: 8px; margin-bottom: 8px; }`,
  `.sage-desktop .welcome-content.sg-home .welcome-heading .home-hero-title { font-family: ${SAGE_BRAND_FONT_FAMILY}; }`,
  `.sage-desktop .welcome-content.sg-home .welcome-heading .home-hero-title { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; letter-spacing: -0.02em; color: var(--sage-ink); text-wrap: balance; }
@media (min-width: 1120px) {
  .sage-desktop .welcome-suggestions .suggestion-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
}
.sage-desktop {
.welcome-content.sg-home .welcome-heading .sg-task-kicker { font-size: var(--sage-fs-body); line-height: 22px; color: var(--sage-canvas-tertiary); }
.home-page:has(.welcome-content.sg-home) .composer { padding: 16px 16px 12px; border-radius: 14px; }
.settings-appearance fieldset > legend { float: left; width: 100%; margin: 0 0 12px; padding: 0; }
.settings-appearance fieldset > legend + * { clear: both; }
}
.sage-desktop .home-page:has(.welcome-content.sg-home) .composer textarea { min-height: 52px; font-size: var(--sage-fs-body); line-height: 26px; }
.sage-desktop .home-page:has(.welcome-content.sg-home) .home-composer > p { margin: 12px 0 0; font-size: var(--sage-fs-sm); }`,
  // Home cards: the parts the base rules in styles-lifecycle.ts do not carry.
  `.sage-desktop .sg-credential-guide .page-note { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 22px; color: var(--sage-muted); }
.sage-desktop {
.sg-credential-form { display: flex; gap: 8px; margin-top: 8px; }
.sg-credential-form input { flex: 1; min-width: 0; height: 36px; padding: 0 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sg-credential-form input::placeholder { color: var(--sage-faint); }
.sg-credential-form .primary-button { min-height: 36px; border-radius: 6px; flex-shrink: 0; }
.sg-credential-form .primary-button:disabled { background: var(--sage-surface); color: var(--sage-faint); box-shadow: inset 0 0 0 1px var(--sage-border); }
.sg-credential-status { margin: 4px 0 0; font-size: var(--sage-fs-sm); line-height: 20px; color: var(--sage-danger); }
.sg-home-saved { margin: 0; text-align: center; font-size: var(--sage-fs-body-sm); color: var(--sage-success); }
.sg-kickoff-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.sg-kickoff-meta { margin: 0; font-size: var(--sage-fs-sm); line-height: 20px; color: var(--sage-faint); }
.sg-kickoff-plan-note { margin: 0; padding: 12px 12px; border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-body-sm); line-height: 22px; color: var(--sage-muted); }
}
.sage-desktop .sg-kickoff-actions .primary-button { min-height: 36px; padding: 8px 20px; border-radius: 6px; }`,
  // State panel: the single shape for empty / unavailable / signed-out surfaces. One sentence of
  // what happened, one of what it means, at most two actions. Reason codes stay in data-reason.
  `.sage-desktop .state-panel { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 48px 24px; text-align: center; }
.sage-desktop {
.state-panel-icon { display: grid; place-items: center; width: 44px; height: 44px; margin-bottom: 8px; border-radius: 14px; background: var(--sage-raised); color: var(--sage-muted); }
.state-panel[data-tone="unavailable"] .state-panel-icon { color: var(--sage-warning); }
.state-panel h3 { font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; color: var(--sage-ink); text-wrap: balance; }
.state-panel p { max-width: 30em; font-size: var(--sage-fs-body-sm); line-height: 22px; color: var(--sage-muted); text-wrap: pretty; }
.state-panel-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 12px; }
.state-panel-actions .sg-button, .state-panel-actions .sg-button-secondary { min-height: 36px; border-radius: 6px; }
.state-panel-actions .sg-button-secondary { background: var(--sage-surface); color: var(--sage-ink); border-color: var(--sage-border); }
}
.sage-desktop .state-panel-actions .sg-button-secondary:hover:not(:disabled) { background: var(--sage-raised); }`,
  // First-run frame (login S001, onboarding S002): centered single-card frame matching Stitch 2.7.
  `.sage-desktop.first-run { position: fixed; inset: 0; z-index: 40; display: flex; flex-direction: column; align-items: center; justify-content: flex-start; overflow-y: auto; background: var(--sage-canvas); }
.sage-desktop .first-run-brand { display: flex; flex-direction: column; align-items: center; gap: 12px; width: min(440px, 100%); margin-bottom: 24px; text-align: center; -webkit-app-region: drag; }`,
  `.sage-desktop .first-run-tagline { font-family: ${SAGE_BRAND_FONT_FAMILY}; }`,
  `.sage-desktop .first-run-tagline { font-size: var(--sage-fs-page); line-height: 34px; font-weight: 600; letter-spacing: -0.02em; color: var(--sage-ink); }
.sage-desktop {
.first-run-tagline span { display: block; }
.first-run-main { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: flex-start; width: 100%; min-width: 0; padding: clamp(56px, 12vh, 112px) 24px 40px; }
.first-run-main::before { content: ""; position: absolute; top: 0; left: 0; right: 0; height: 44px; -webkit-app-region: drag; }
.first-run-panel { display: flex; flex-direction: column; width: min(440px, 100%); }
.first-run-panel h1 { font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; letter-spacing: -0.02em; color: var(--sage-ink); text-wrap: balance; }
.first-run-lede { margin-top: 12px; font-size: var(--sage-fs-body); line-height: 24px; color: var(--sage-muted); text-wrap: pretty; }
}

.sage-desktop {
.login-primary, .login-trial { display: inline-flex; align-items: center; justify-content: center; gap: 8px; width: 100%; min-height: 44px; padding: 0 16px; border-radius: 10px; font-size: var(--sage-fs-body); font-weight: 600; }
.login-primary { margin-top: 32px; background: var(--sage-primary); color: var(--sage-primary-text); }
.login-primary:hover:not(:disabled) { background: var(--sage-action-hover); color: var(--sage-action-text); }
.login-primary:active:not(:disabled) { background: var(--sage-action-pressed); color: var(--sage-action-text); transform: scale(0.96); }
.login-primary:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.login-hint { margin-top: 12px; font-size: var(--sage-fs-sm); line-height: 20px; color: var(--sage-faint); }
.login-note { margin-top: 12px; font-size: var(--sage-fs-body-sm); line-height: 22px; color: var(--sage-warning); }
.login-divider { height: 1px; margin: 28px 0; border: 0; background: var(--sage-divider-hairline); }
.login-trial { border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); font-weight: 500; }
.login-trial:hover:not(:disabled) { background: var(--sage-raised); }
.login-local-byok { margin-bottom: 10px; }
.login-terms { margin-top: 28px; font-size: var(--sage-fs-sm); line-height: 20px; color: var(--sage-faint); }
}

.sage-desktop {
.onboarding-card { display: flex; flex-direction: column; width: min(520px, 100%); }
.onboarding-steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 0 0 12px; padding: 0; list-style: none; }
.onboarding-steps li { height: 3px; border-radius: 999px; background: var(--sage-divider); transition: background-color var(--sage-motion); }
.onboarding-steps li[data-reached="true"] { background: var(--sage-brand); }
.onboarding-progress { margin-bottom: 28px; font-size: var(--sage-fs-sm); line-height: 20px; color: var(--sage-faint); font-variant-numeric: tabular-nums; }
.onboarding-step { display: flex; flex-direction: column; }
.onboarding-title { font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; letter-spacing: -0.02em; color: var(--sage-ink); text-wrap: balance; }
.onboarding-lede { margin-top: 12px; font-size: var(--sage-fs-body); line-height: 24px; color: var(--sage-muted); text-wrap: pretty; }
.onboarding-groups { display: flex; flex-direction: column; gap: 24px; margin-top: 28px; }
.onboarding-group { display: flex; flex-direction: column; gap: 12px; margin: 0; padding: 0; border: 0; }
.onboarding-group legend { padding: 0; margin-bottom: 12px; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.onboarding-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.onboarding-chip { min-height: 34px; padding: 8px 16px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); transition: background-color var(--sage-motion), border-color var(--sage-motion), color var(--sage-motion); }
.onboarding-chip:hover:not(:disabled) { background: var(--sage-raised); }
.onboarding-chip.is-selected { border-color: var(--sage-action); background: var(--sage-action); color: var(--sage-action-text); }
.onboarding-chip.is-selected:hover:not(:disabled) { background: var(--sage-action-hover); }
.onboarding-chip.is-preset { border-style: dashed; color: var(--sage-muted); }
.onboarding-presets { margin-top: 20px; }
.onboarding-presets .page-note { margin: 0 0 12px; }
.onboarding-actions { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 36px; }
.onboarding-actions-right { display: flex; align-items: center; gap: 12px; margin-left: auto; }
.onboarding-actions .sg-button, .onboarding-actions .sg-button-secondary { min-height: 40px; padding: 0 20px; border-radius: 10px; font-size: var(--sage-fs-body); }
.onboarding-actions .sg-button-secondary { border-color: var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); }
.onboarding-actions .sg-button-secondary:hover:not(:disabled) { background: var(--sage-raised); }
.onboarding-actions .onboarding-skip { border-color: transparent; background: none; color: var(--sage-muted); padding: 0 12px; }
.onboarding-themes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 28px; }
.onboarding-theme { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); text-align: left; transition: border-color var(--sage-motion), background-color var(--sage-motion); }
.onboarding-theme:hover:not(:disabled) { background: var(--sage-raised); }
.onboarding-theme.is-selected { border-color: var(--sage-action); box-shadow: 0 0 0 1px var(--sage-action); background: var(--sage-surface); }
.onboarding-theme-swatch { display: block; width: 100%; margin-bottom: 8px; border: 1px solid var(--sage-divider-hairline); border-radius: 10px; overflow: hidden; }
.onboarding-theme-swatch svg { display: block; width: 100%; height: auto; }
.onboarding-theme strong { padding: 0 4px; font-size: var(--sage-fs-body); line-height: 22px; color: var(--sage-ink); }
.onboarding-theme small { padding: 0 4px; font-size: var(--sage-fs-sm); line-height: 20px; color: var(--sage-muted); }
.onboarding-status { margin-top: 16px; font-size: var(--sage-fs-body-sm); line-height: 22px; color: var(--sage-warning); }
.onboarding-alt { margin: 12px 0 0; font-size: var(--sage-fs-body-sm); }
.onboarding-alt .text-button { padding: 0; }
}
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
.sage-desktop .home-composer--session { width: min(760px, calc(100% - 48px)); }`,
  // Shell + home (W2, 2026-11-20): the topline carries a glanceable connection chip beside
  // the bell, the search page's page-hits show their keyboard shortcut, and the home's
  // needs-action section mirrors the in-progress list with a warning-tinted head.
  `.sage-desktop .shell-status { display: inline-flex; align-items: center; gap: 6px; padding: 4px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; background: var(--sage-surface); color: var(--sage-muted); font-family: inherit; font-size: var(--sage-fs-sm); line-height: 18px; cursor: pointer; -webkit-app-region: no-drag; }
.sage-desktop {
.shell-status:hover { background: var(--sage-raised); color: var(--sage-ink); }
.shell-status-dot { width: 6px; height: 6px; flex: none; border-radius: 999px; background: var(--sage-faint); }
.shell-status[data-runtime="ready"] .shell-status-dot { background: var(--sage-success); }
.shell-status[data-runtime="recovering"] .shell-status-dot { background: var(--sage-warning); }
.shell-status[data-runtime="unavailable"] .shell-status-dot, .shell-status[data-runtime="blocked"] .shell-status-dot { background: var(--sage-danger); }
}
.sage-desktop .search-page-hit .search-page-kbd { margin-left: auto; padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-raised); color: var(--sage-faint); font-family: inherit; font-size: var(--sage-fs-xs); }`,
  // F01 (Figma Page 2 anti-overflow + compact density + contentWidth + fontStyle + hovercard):
  `:root[data-sage-density="compact"] .sage-desktop .sidebar-row { min-height: 28px; margin-bottom: 4px; }
:root[data-sage-density="compact"] .sage-desktop .sidebar-tree-matter, :root[data-sage-density="compact"] .sage-desktop .sidebar-tree-workspace { min-height: 26px; }
:root[data-sage-density="compact"] .sage-desktop .matter-row { padding-top: 8px; padding-bottom: 8px; }
.sage-desktop.product-window[data-content-width="wide"] .message-scroll, .sage-desktop.product-window[data-content-width="wide"] .conversation-tail, .sage-desktop.product-window[data-content-width="wide"] .home-composer--session { width: min(100%, 1080px); }
.sage-desktop.product-window[data-font-style="serif"] .assistant-message, .sage-desktop.product-window[data-font-style="serif"] .knowledge-entry-full { font-family: Georgia, "Songti SC", "Noto Serif SC", serif; }
.sage-desktop {
.market-badge, .sidebar-badge, .control-item-badge { flex-shrink: 0; }
.sidebar-ws-hovercard { margin: 4px 12px 8px; padding: 8px 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); box-shadow: var(--sage-shadow); display: flex; flex-direction: column; gap: 4px; }
.sidebar-ws-hovercard strong { font-size: var(--sage-fs-sm); color: var(--sage-ink); }
}
.sage-desktop .sidebar-ws-hovercard small { font-size: var(--sage-fs-xs); color: var(--sage-muted); }`,
  // Typography optical precision, safe oklab hairlines, and floating-only atmospheric glass (DESIGN.md 2.0).
  `.sage-desktop :is(h1, h2, h3, th) { text-wrap: balance; }
.sage-desktop :is(.page-note, .workspace-note, .sg-page-header-subtitle, .reply-body p) { text-wrap: pretty; }
.sage-desktop {
.product-surface { scrollbar-gutter: stable; }
.sg-header-actions { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
}
.sage-desktop :is(.sg-page-header h1, .sg-count-badge, .sg-badge-brand, .sidebar-badge, .control-item-badge, .market-badge, .sage-tone-badge) { text-box: trim-both cap alphabetic; }
.sage-desktop :is(.small-menu, .composer-slash-menu, .model-selector-menu, .search-dialog, .settings-modal, .inbox-channels-drawer, .sg-dialog, .sage-action-dock, .knowledge-dialog, .automation-dialog, .scroll-bottom-pill) { background: color-mix(in oklab, var(--sage-surface) 86%, transparent); backdrop-filter: blur(14px) saturate(1.12); -webkit-backdrop-filter: blur(14px) saturate(1.12); }
.sage-desktop {
.sidebar-nav-section { display: flex; flex-direction: column; gap: 4px; }
.login-page, .onboarding-page { overflow: hidden; }
.sage-brand-logo { display: block; flex-shrink: 0; }
.sg-list { margin: 8px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; }
.sg-field-label { font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-muted); }
.sg-tabs { display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.sg-pagehead { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 16px; min-width: 0; }
.sg-profile-page { gap: 20px; }
.sg-deliverable-workflow { display: flex; flex-direction: column; gap: 12px; }
.sg-kb-chip { border: 1px solid var(--sage-border-tertiary); background: var(--sage-surface); }
.expert-title { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.preset-skills, .preset-skills-group { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.unified-market-board { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.settings-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.settings-profile, .settings-memory, .settings-notifications { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.settings-language-note { display: block; margin-top: 4px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.settings-shortcuts-reset { display: flex; justify-content: flex-end; margin-top: 12px; }
.recent-refusals { margin-top: 16px; }
.workspace-adopt-note { margin-top: 8px; color: var(--sage-muted); }
.automation-runs-panel { gap: 12px; }
.automation-unsaved-confirm { max-width: 440px; }
.automation-workspace-status { margin: 4px 0 0; }
.knowledge-dialog-notice { color: var(--sage-warning); }
.knowledge-wiki-drawer { margin-top: 12px; gap: 12px; }
.knowledge-wiki-page { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.context-plugin-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 8px; font-size: var(--sage-fs-sm); color: var(--sage-ink); border-radius: 6px; }
}
.sage-desktop .context-plugin-row:hover { background: var(--sage-raised); }`,
  SAGE_DESKTOP_MCP_CSS,
  SAGE_DESKTOP_PLUGIN_DRAWER_CSS,
  SAGE_DESKTOP_STATIC_SURFACE_CSS,
  SAGE_DESKTOP_CRAFT_CSS,
  `
.sage-desktop {
.sage-store-quote, .sage-store-result { display: flex; flex-direction: column; gap: 12px; padding: 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-canvas); }
.sage-store-quote__head h2, .sage-store-result__head h2 { font-size: var(--sage-fs-section); }
.sage-store-quote__head p, .sage-store-result__head p { color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-store-quote__steps { display: flex; flex-direction: column; gap: 12px; margin: 0; padding: 0; list-style: none; }
.sage-store-quote__steps > li { display: flex; flex-direction: column; gap: 6px; padding-top: 12px; border-top: 1px solid var(--sage-border-tertiary); }
.sage-store-quote__choice { padding: 4px 10px; border: 1px solid var(--sage-border); border-radius: 999px; color: var(--sage-ink); }
.sage-store-quote__choice.is-active { border-color: var(--sage-brand-border); background: var(--sage-raised); }
.sage-store-quote__estimate, .sage-store-quote__message { color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-store-quote__reminder { padding: 8px 10px; border-left: 2px solid var(--sage-warning); background: var(--sage-raised); font-size: var(--sage-fs-sm); }
.sage-store-quote__confirm { display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 0; background: var(--sage-surface); border-radius: 10px; }
.sage-store-result__sample { padding: 10px 12px; border-left: 2px solid var(--sage-border); background: var(--sage-raised); }
.sage-store-result__sample[data-tone="low"] { border-left-color: var(--sage-warning); }
.sage-store-result__sample[data-tone="insufficient"] { border-left-color: var(--sage-danger); }
.sage-store-result__deliverables { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
.sage-store-result__deliverables > li { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-store-result__filename { color: var(--sage-muted); font-size: var(--sage-fs-sm); font-variant-numeric: tabular-nums; }
.sage-store-result__appeal { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: var(--sage-fs-sm); }
.sage-store-result__handoffs { display: flex; flex-direction: column; gap: 6px; padding-top: 16px; border-top: 1px solid var(--sage-border-tertiary); font-size: var(--sage-fs-sm); }
.sage-store-result__handoffs > ul { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
.sage-store-handoff { display: flex; align-items: center; gap: 8px; }
.sage-store-handoff__state { color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-store-handoff__state[data-state="reviewed_ready"] { color: var(--sage-success); }
.sage-store-handoff__state[data-state="lvh_reviewing"] { color: var(--sage-warning); }
}
`,
  `.sage-desktop .welcome-suggestions-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
.sage-desktop {
.welcome-suggestions-head .welcome-suggestions-title { margin: 0; }
.welcome-templates-trigger { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.welcome-templates-trigger:hover { color: var(--sage-ink); }
.sg-dialog.task-templates-modal { width: min(880px, calc(100% - 32px)); max-height: 84vh; display: flex; flex-direction: column; gap: 16px; padding: 24px 24px 16px; border-radius: 14px; overflow: hidden; }
.task-templates-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-border-tertiary); }
.task-templates-head-copy { display: flex; flex-direction: column; gap: 4px; }
.task-templates-breadcrumb { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.task-templates-head h2 { margin: 0; font-size: var(--sage-fs-page); line-height: 28px; color: var(--sage-ink); }
.task-templates-subtitle { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.task-templates-close { width: 28px; height: 28px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-muted); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex: none; }
.task-templates-close:hover { background: var(--sage-raised); color: var(--sage-ink); }
.task-templates-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.task-templates-search { flex: 1; min-width: 220px; display: flex; align-items: center; gap: 8px; padding: 6px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-faint); }
.task-templates-search input { flex: 1; min-width: 0; border: 0; background: transparent; color: var(--sage-ink); font-family: inherit; font-size: var(--sage-fs-body-sm); outline: none; }
.task-templates-cats { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.task-templates-cat { padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-muted); font-family: inherit; font-size: var(--sage-fs-xs); font-weight: 600; cursor: pointer; font-variant-numeric: tabular-nums; }
.task-templates-cat.is-active { background: var(--sage-raised); color: var(--sage-ink); }
.task-templates-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; overflow-y: auto; padding-right: 4px; }
.task-template-card { display: flex; flex-direction: column; justify-content: space-between; gap: 12px; padding: 16px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); }
.task-template-card h3 { margin: 0; font-size: var(--sage-fs-section); line-height: 22px; color: var(--sage-ink); }
.task-template-meta { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.task-template-tag { padding: 4px 8px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); font-weight: 600; }
.task-template-time { font-size: var(--sage-fs-sm); color: var(--sage-faint); font-variant-numeric: tabular-nums; }
.task-template-desc { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 20px; color: var(--sage-muted); flex: 1; }
.task-template-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 16px; border-top: 1px solid var(--sage-border-tertiary); }
.task-template-experts { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.task-templates-empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 32px 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.task-templates-empty p { margin: 0; }
.sg-credential-guide { background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: 14px; padding: 20px 20px 16px; box-shadow: var(--sage-shadow); display: flex; flex-direction: column; gap: 14px; }
.sg-credential-guide-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sg-credential-guide-title { display: flex; flex-direction: column; gap: 4px; }
.sg-credential-badge { display: inline-flex; align-items: center; padding: 4px 8px; border-radius: 999px; border: 1px solid var(--sage-border); background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); font-weight: 600; white-space: nowrap; flex: none; }
.sg-credential-badge[data-tone="warning"] { border-color: color-mix(in oklab, var(--sage-warning) 35%, transparent); background: var(--sage-warning-soft); color: var(--sage-warning); }
.sg-credential-badge[data-tone="danger"] { border-color: color-mix(in oklab, var(--sage-danger) 35%, transparent); background: var(--sage-danger-soft); color: var(--sage-danger); }
.sg-credential-live, .sg-credential-status { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 10px; border-top: 1px solid var(--sage-border-tertiary); font-size: var(--sage-fs-sm); line-height: 20px; }
.sg-credential-live { color: var(--sage-ink); }
.sg-credential-live-copy { display: inline-flex; align-items: center; gap: 8px; }
.sg-credential-dot { width: 8px; height: 8px; border-radius: 999px; flex: none; background: var(--sage-brand); }
.sg-credential-dot[data-tone="danger"] { background: var(--sage-danger); }
.sg-credential-guide-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 16px; border-top: 1px solid var(--sage-border-tertiary); flex-wrap: wrap; }
.sg-credential-trust { display: inline-flex; align-items: center; gap: 6px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sg-credential-trust svg { color: var(--sage-success); flex: none; }
.usage-menu { width: 340px; padding: 16px; gap: 12px; border-radius: 14px; }
.usage-menu-head { align-items: flex-start; gap: 10px; }
.usage-menu-head-copy { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.usage-menu-title-row { display: flex; align-items: center; gap: 8px; }
.usage-status-pill { padding: 4px 8px; border-radius: 999px; border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-muted); font-size: var(--sage-fs-xs); font-weight: 600; }
.usage-status-pill[data-state="ready"] { border-color: color-mix(in oklab, var(--sage-success) 35%, transparent); color: var(--sage-success); }
.usage-close-btn { width: 28px; height: 28px; border: 0; border-radius: 6px; background: transparent; color: var(--sage-muted); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex: none; }
.usage-close-btn:hover { background: var(--sage-raised); color: var(--sage-ink); }
.usage-metric-box { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 0; border-radius: 10px; background: var(--sage-raised); }
.usage-metric-title { font-size: var(--sage-fs-xs); font-weight: 600; color: var(--sage-faint); }
.usage-metric-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.usage-metric-cell { display: flex; flex-direction: column; gap: 2px; }
.usage-metric-label { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.usage-metric-val { font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-ink); font-variant-numeric: tabular-nums; }
.appearance-live-preview { display: flex; flex-direction: column; gap: 8px; padding: 12px 0 20px; border-bottom: 1px solid var(--sage-divider-hairline); }
.appearance-preview-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.appearance-preview-head h3 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.appearance-preview-meta { padding: 4px 10px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); font-weight: 600; }
.appearance-preview-stage { display: flex; flex-direction: column; gap: 12px; padding: 16px; border: 0; background: var(--sage-raised); border-radius: 14px; }
.appearance-preview-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.appearance-preview-bar-title { display: flex; align-items: center; gap: 8px; }
.appearance-preview-bar-title strong { font-size: var(--sage-fs-section); font-weight: 600; }
.appearance-preview-badge { padding: 4px 8px; border-radius: 999px; font-size: var(--sage-fs-xs); font-weight: 600; font-variant-numeric: tabular-nums; }
.appearance-preview-pack { font-size: var(--sage-fs-sm); }
.appearance-preview-experts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
}
@media (max-width: 720px) { .sage-desktop .appearance-preview-experts { grid-template-columns: 1fr; } }
.sage-desktop {
.appearance-preview-card { display: flex; align-items: center; gap: 8px; padding: 10px; border: 1px solid var(--sage-border); border-radius: 10px; min-width: 0; }
.appearance-preview-avatar { flex: none; }
.appearance-preview-expert-meta { display: flex; flex-direction: column; min-width: 0; }
.appearance-preview-expert-meta strong { font-size: var(--sage-fs-body-sm); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.appearance-preview-expert-meta span { font-size: var(--sage-fs-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.appearance-preview-sample { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; flex-wrap: wrap; }
.appearance-preview-sample-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.appearance-preview-sample-copy strong { font-size: var(--sage-fs-body-sm); font-weight: 600; }
.appearance-preview-sample-copy span { font-size: var(--sage-fs-sm); }
.appearance-preview-sample-actions { display: flex; align-items: center; gap: 8px; flex: none; }
.appearance-preview-chip-secondary, .appearance-preview-chip-primary { padding: 6px 12px; border-radius: 6px; font-size: var(--sage-fs-body-sm); font-weight: 500; white-space: nowrap; }
.appearance-preview-chip-secondary { border: 1px solid var(--sage-border); }
}
.sage-desktop .sg-toast { position: fixed; right: 24px; bottom: 24px; z-index: 60; min-width: 280px; max-width: min(460px, calc(100vw - 32px)); min-height: 44px; padding: 8px 16px; border-radius: 10px; background: var(--sage-primary); color: var(--sage-primary-text); box-shadow: var(--sage-shadow); display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.sage-desktop {
.sg-toast[data-toast-tone="danger"] { background: var(--sage-danger); color: var(--sage-action-text); }
.sg-toast-message { font-size: var(--sage-fs-body-sm); line-height: 1.4; }
.sg-toast-actions { display: inline-flex; align-items: center; gap: 8px; flex: none; }
.sg-toast-countdown { font-size: var(--sage-fs-xs); font-variant-numeric: tabular-nums; color: inherit; }
.sg-toast-action { padding: 4px 12px; border-radius: 6px; border: 0; background: color-mix(in oklab, var(--sage-primary-text) 16%, transparent); color: inherit; font-size: var(--sage-fs-xs); font-weight: 500; }
.sg-toast-action:hover:not(:disabled) { background: color-mix(in oklab, var(--sage-primary-text) 26%, transparent); }
.sg-toast-close { width: 24px; height: 24px; border-radius: 6px; border: 0; background: transparent; color: inherit; display: inline-flex; align-items: center; justify-content: center; font-size: var(--sage-fs-body); }
.state-panel[data-tone="denied"] .state-panel-icon { color: var(--sage-danger); }
.state-panel-skeleton { display: flex; flex-direction: column; align-items: center; gap: 8px; width: 180px; margin-bottom: 8px; }
.state-panel-skeleton-bar { width: 100%; height: 12px; border-radius: 6px; background: var(--sage-raised); }
}
.sage-desktop .state-panel-skeleton-bar:last-child { width: 65%; }`,
  `.sage-desktop .sg-keyboard-approval-slot { display: flex; flex-direction: column; gap: 8px; }`,
  // Experts directory aligned to Stitch 2.7 baseline (node_16841272954448933559):
  // full-bleed header with search + create, underline filter tabs, Sage assistant banner,
  // and 3/2/1-column cards with 32px avatars, trait pills, and footer actions.
  `.sage-desktop .experts-page,
.sage-desktop[data-content-width="standard"] .experts-page,
.sage-desktop[data-content-width="wide"] .experts-page { width: 100%; max-width: none; margin: 0; padding: 0; gap: 0; overflow-y: auto; }
.sage-desktop {
.experts-header-block { flex-shrink: 0; display: flex; flex-direction: column; gap: 12px; padding: 16px 16px 0; border-bottom: 1px solid var(--sage-border-tertiary); }
.experts-header.sg-page-header { display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: 12px 16px; margin: 0; min-width: 0; }
.experts-header .sg-page-header-text { flex: 1 1 260px; gap: 4px; }
.experts-header .sg-page-header-title-row { gap: 8px; }
.experts-header .partition-count { display: none; }
}
:root .sage-desktop .experts-header h1 { margin: 0; font-size: var(--sage-fs-display); line-height: 36px; font-weight: 600; letter-spacing: -0.025em; color: var(--sage-ink); }
.sage-desktop {
.experts-header .sg-page-header-subtitle { margin: 0; max-width: none; font-size: var(--sage-fs-body-sm); line-height: 20px; font-weight: 500; color: var(--sage-muted); }
.experts-header .sg-page-header-actions { flex: 0 0 auto; align-items: center; flex-wrap: nowrap; gap: 8px; }
.experts-header-actions { position: relative; display: flex; align-items: center; flex-wrap: nowrap; gap: 8px; }
.experts-header-actions .experts-search { width: 170px; }
.experts-header-actions .experts-search input { height: 30px; min-height: 30px; padding: 4px 12px 4px 32px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); line-height: 20px; }
.experts-header-actions .experts-search input::placeholder { color: var(--sage-faint); }
.experts-header-actions .sg-input-wrap > svg:first-of-type { left: 10px; width: 14px; height: 14px; }
.experts-header-actions .text-button { min-height: 30px; padding: 4px 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.experts-header-actions .sg-create { height: 36px; min-height: 36px; padding: 4px 16px; gap: 6px; border: 0; border-radius: 6px; background: var(--sage-primary); color: var(--sage-primary-text); font-size: var(--sage-fs-body-sm); line-height: 20px; font-weight: 500; white-space: nowrap; }
.experts-header-actions .sg-create svg { width: 14px; height: 14px; }
.experts-header-actions .sg-create:hover:not(:disabled) { background: var(--sage-action-hover); color: var(--sage-action-text); }
.experts-tabs-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.experts-filters.sg-tabs { display: flex; align-items: center; gap: 16px; flex-wrap: nowrap; }
.experts-filters .experts-filter-tab { display: inline-flex; align-items: center; gap: 4px; min-height: 32px; padding: 0 0 12px; border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: transparent; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); line-height: 20px; font-weight: 500; white-space: nowrap; }
.experts-filters .experts-filter-tab:hover:not(:disabled) { background: transparent; color: var(--sage-ink); }
.experts-filters .experts-filter-tab[aria-pressed="true"] { color: var(--sage-ink); border-bottom-color: var(--sage-primary); }
.experts-filter-count { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; padding: 2px 6px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); line-height: 16px; font-weight: 600; font-variant-numeric: tabular-nums; }
.experts-filter-tab[aria-pressed="true"] .experts-filter-count { color: var(--sage-ink); }
.experts-tools-side { display: flex; align-items: center; flex-wrap: nowrap; gap: 8px; min-width: 0; }
.experts-scenario-filter { position: relative; }
.experts-filter-pill { display: inline-flex; align-items: center; height: 30px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); line-height: 18px; font-weight: 400; white-space: nowrap; }
.experts-filter-pill:hover:not(:disabled) { background: var(--sage-raised); }
.experts-scenario-popover { position: absolute; right: 0; top: calc(100% + 6px); z-index: 30; width: 380px; max-width: calc(100vw - 32px); padding: 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-surface); box-shadow: var(--sage-shadow); }
.experts-scenario-popover[hidden] { display: none; }
.experts-scenario-popover .sg-facet-row { margin: 0; gap: 6px; }
.experts-domain-pill { display: inline-flex; align-items: center; height: 30px; padding: 4px 8px 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); line-height: 18px; font-weight: 400; white-space: nowrap; }
.experts-domain-pill > span { color: var(--sage-ink); }
.experts-domain-pill .experts-domain-filter { order: 0; height: 22px; min-height: 22px; max-width: 140px; padding: 0 16px 0 0; border: 0; border-radius: 0; background: transparent; color: var(--sage-ink); font-size: var(--sage-fs-sm); line-height: 18px; }
.experts-body { display: flex; flex-direction: column; gap: 24px; padding: 16px; min-width: 0; }
.sg-assistant-card { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 16px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); }
.sg-assistant-main { display: flex; align-items: center; gap: 12px; min-width: 0; }
.sg-assistant-avatar { display: grid; place-items: center; width: 40px; height: 40px; flex: none; border-radius: 999px; background: var(--sage-primary); color: var(--sage-primary-text); font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; }
.sg-assistant-copy { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.sg-assistant-title-row { display: flex; align-items: center; gap: 8px; }
.sg-assistant-title-row h2 { margin: 0; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; letter-spacing: -0.012em; color: var(--sage-ink); }
.sg-assistant-badge { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); line-height: 16px; font-weight: 600; white-space: nowrap; }
.sg-assistant-copy p { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 20px; font-weight: 500; color: var(--sage-muted); }
.sg-assistant-chat { flex: none; height: 36px; min-height: 36px; padding: 4px 16px; border-radius: 6px; background: var(--sage-primary); color: var(--sage-primary-text); font-size: var(--sage-fs-body-sm); line-height: 20px; font-weight: 500; }
.sg-assistant-chat:hover:not(:disabled) { background: var(--sage-action-hover); color: var(--sage-action-text); }
.experts-result-count { margin: 0; }
.experts-sections { display: flex; flex-direction: column; gap: 24px; }
}
.sage-desktop .experts-group { display: flex; flex-direction: column; gap: 12px; }
.sage-desktop {
.experts-group-title { display: flex; align-items: center; gap: 8px; margin: 0; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; letter-spacing: -0.012em; color: var(--sage-ink); }
.experts-group-count { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); line-height: 16px; font-weight: 600; font-variant-numeric: tabular-nums; }
.experts-grid { display: grid; grid-template-columns: minmax(0, 1fr); align-items: stretch; gap: 16px; margin: 0; padding: 0; list-style: none; }
}
@media (min-width: 768px) { .sage-desktop .experts-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.sage-desktop {
.expert-card.sg-employee-card { display: flex; flex-direction: column; justify-content: space-between; align-items: stretch; gap: 16px; min-width: 0; min-height: 0; height: auto; padding: 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); box-shadow: none; text-align: left; transition: border-color var(--sage-motion); }
.expert-card:hover { border-color: var(--sage-brand-border); }
.expert-card-main { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.expert-card .sg-identity { display: flex; align-items: center; gap: 8px; min-height: 0; }
.expert-card .expert-directory-avatar { width: 32px; height: 32px; border-radius: 999px; flex: none; }
.expert-card .expert-avatar { display: block; width: 32px; height: 32px; border-radius: 999px; object-fit: cover; }
.expert-card .expert-avatar-initial { width: 32px; height: 32px; border-radius: 999px; font-size: 12px; }
.expert-card .sg-identity-text { display: flex; flex-direction: column; gap: 0; min-width: 0; flex: 1; }
}
:root .sage-desktop .expert-card .expert-role-heading { margin: 0; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; letter-spacing: -0.012em; color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .expert-card .expert-role-caption { font-size: var(--sage-fs-sm); line-height: 18px; font-weight: 400; letter-spacing: 0.01em; color: var(--sage-faint); overflow-wrap: anywhere; }
:root .sage-desktop .expert-card .expert-mission { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; flex: none; min-height: 0; margin: 0; font-size: var(--sage-fs-body-sm); line-height: 20px; font-weight: 500; color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop {
.expert-card .expert-traits { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 4px; min-height: 0; margin: 0; padding-top: 4px; }
.expert-card .sg-trait { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); line-height: 16px; font-weight: 600; }
.expert-card .expert-actions { display: flex; align-items: center; justify-content: space-between; flex-wrap: nowrap; gap: 8px; width: auto; margin: 0; padding-top: 16px; border-top: 1px solid var(--sage-border-tertiary); }
.expert-card .expert-runtime-tag { display: inline-flex; align-items: center; min-width: 0; padding: 2px 8px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-muted); font-size: var(--sage-fs-xs); line-height: 16px; font-weight: 600; white-space: normal; overflow-wrap: anywhere; }
.expert-card .expert-runtime-tag[data-runtime-state="runnable"] { border-color: color-mix(in oklab, var(--sage-success) 40%, transparent); color: var(--sage-success); }
.expert-card .expert-turn-tag { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); line-height: 16px; }
.expert-card .expert-actions .sg-button, .expert-card .expert-actions .expert-chat-button { flex: none; width: auto; min-height: 32px; padding: 4px 12px; gap: 4px; margin-left: auto; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); box-shadow: none; font-size: var(--sage-fs-body-sm); line-height: 20px; font-weight: 500; }
.expert-card .expert-actions .sg-button svg { width: 14px; height: 14px; }
.expert-card:hover .expert-actions .sg-button:not(:disabled), .expert-card .expert-actions .sg-button:focus-visible { background: var(--sage-raised); color: var(--sage-ink); box-shadow: none; }
.expert-card .expert-actions .sg-button:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); border-color: transparent; box-shadow: none; }
}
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
