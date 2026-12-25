/** Wave M2 (ADR-0693): pixel-handshake overrides locking global shell geometry to V2 900px baselines.
 *  All colors consume var(--sage-*); all font sizes consume var(--sage-fs-*). Zero gradients or bare hex. */
export const SAGE_V2_SHELL_CSS: string = `
.sage-desktop.product-window { overflow: hidden; }
.sage-desktop .product-sidebar { width: 256px; height: 100%; overflow: hidden; }
.sage-desktop .sidebar-top { height: 42px; min-height: 42px; padding: 0 12px; gap: 8px; display: flex; align-items: center; justify-content: flex-start; }
.sage-desktop .window-dots { flex-shrink: 0; }
.sage-desktop .sg-brand-row { margin-right: auto; padding: 0; display: flex; align-items: center; flex-shrink: 0; }
.sage-desktop .product-sidebar.collapsed .sg-brand-row { display: none; }
.sage-desktop:not([data-macos-traffic-lights="true"]) .product-sidebar.collapsed .sidebar-top { height: 42px; min-height: 42px; padding: 0 8px; justify-content: center; }
.sage-desktop .sidebar-content { padding: 4px 10px 0; }
.sage-desktop .sidebar-row { height: 34px; min-height: 34px; padding: 0 10px; border-radius: 6px; margin-bottom: 2px; gap: 10px; font-size: var(--sage-fs-body-sm); }
.sage-desktop .sidebar-row.new-task { height: 36px; min-height: 36px; border-radius: 10px; border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); padding: 0 10px; margin-bottom: 8px; }
.sage-desktop .product-sidebar .sidebar-bottom { margin-top: 0; flex-shrink: 0; padding: 0; border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .account-row { height: 44px; min-height: 44px; padding: 0 10px; border-radius: 0; gap: 10px; }
.sage-desktop .account-row small { margin-top: 2px; line-height: 1.2; }
.sage-desktop .product-surface { display: flex; flex-direction: column; overflow: hidden; }
.sage-desktop .home-page { flex: 1 1 auto; min-height: 0; height: 100%; overflow-y: auto; position: relative; }
.sage-desktop .home-page:has(.welcome-content.sg-home) { height: 100dvh; max-height: 100dvh; overflow-y: auto; justify-content: safe center; gap: 8px; padding: 48px 0 24px; box-sizing: border-box; }
.sage-desktop .home-page:has(.welcome-content.sg-home) .welcome-content.sg-home > .welcome-suggestions { margin-top: 4px; }
.sage-desktop .home-page:has(.welcome-content.sg-home) .welcome-heading { margin-bottom: 4px; }
.sage-desktop .home-page:has(.settings-shell) { overflow: hidden; }
.sage-desktop .home-updater-float { position: absolute; top: 12px; right: 16px; z-index: 10; display: inline-flex; align-items: center; -webkit-app-region: no-drag; }
.sage-desktop .sg-page-header-zone0 { display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; -webkit-app-region: no-drag; }
.sage-desktop [data-zone0-inline="false"] .sg-page-header-zone0, .sage-desktop:has([role="dialog"][aria-modal="true"]) .sg-page-header-zone0, .sage-desktop:has(.plugin-drawer, .wf-detail-drawer, .sage-side-chat-drawer, .ds1-modal-backdrop, .sage-excel-diff-backdrop, .sage-modal-frosted-backdrop, .deliverable-preview-panel) .sg-page-header-zone0, :root:has(.sage-excel-diff-backdrop) .sage-desktop .sg-page-header-zone0 { display: none; }
.sage-desktop :is(.sg-page-header-zone0, .session-header-zone0, .home-updater-float) .shell-status { height: 28px; min-height: 28px; padding: 0 10px; border-radius: 999px; font-size: var(--sage-fs-xs); font-variant-numeric: tabular-nums; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; flex-shrink: 0; -webkit-app-region: no-drag; }
.sage-desktop :is(.sg-page-header-zone0, .session-header-zone0, .home-updater-float) .shell-status-dot { width: 6px; height: 6px; border-radius: 999px; flex: none; }
.sage-desktop :is(.sg-page-header-zone0, .session-header-zone0) .icon-button { width: 32px; height: 32px; min-height: 32px; border-radius: 6px; flex-shrink: 0; -webkit-app-region: no-drag; }
.sage-desktop :is(.sg-page-header-zone0, .session-header-zone0) .sidebar-badge { background: var(--sage-unread); color: var(--sage-unread-text); }
.sage-desktop .updater-popover-wrap { position: relative; display: inline-flex; align-items: center; -webkit-app-region: no-drag; }
.sage-desktop .updater-popover { position: absolute; top: calc(100% + 6px); right: 0; z-index: 50; width: 288px; padding: 14px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); color: var(--sage-ink); display: flex; flex-direction: column; gap: 10px; }
.sage-desktop .updater-popover p { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 1.45; color: var(--sage-muted); }
.sage-desktop .updater-popover-actions { display: flex; justify-content: flex-end; gap: 8px; }
.sage-desktop .welcome-content.sg-home > *, .sage-desktop .home-page:has(.welcome-content.sg-home) > .home-composer { width: min(760px, calc(100% - 48px)); max-width: 760px; }
.sage-desktop .session-page { flex: 1 1 auto; min-height: 0; height: 100%; overflow: hidden; }
.sage-desktop .session-header { height: 42px; min-height: 42px; max-height: 42px; flex-wrap: nowrap; padding: 0 12px 0 16px; gap: 10px; border-bottom: 1px solid var(--sage-border); background: var(--sage-canvas); }
.sage-desktop .session-header strong { font-size: var(--sage-fs-body); line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sage-desktop .session-header-zone0 { margin-left: auto; display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; -webkit-app-region: no-drag; }
.sage-desktop[data-macos-traffic-lights="true"] .product-sidebar.collapsed .sidebar-top { height: auto; min-height: 0; padding: 40px 8px 8px; justify-content: center; }
.sage-desktop[data-macos-traffic-lights="true"]:has(.product-sidebar.collapsed) .session-header { padding-left: 36px; }
.sage-desktop .session-context-warning { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 6px 16px; border-bottom: 1px solid var(--sage-border); background: var(--sage-warning-soft); color: var(--sage-warning); font-size: var(--sage-fs-sm); font-variant-numeric: tabular-nums; flex-shrink: 0; }
.sage-desktop .conversation-tail, .sage-desktop .message-scroll { width: min(100%, 760px); }
.sage-desktop .home-composer--session { width: min(760px, calc(100% - 48px)); }
.sage-desktop .artifact-rail { width: 300px; flex: 0 0 300px; }
.sage-desktop[data-content-width] .settings-shell, .sage-desktop .settings-shell { display: flex; gap: 0; width: 100%; max-width: none; height: 100%; min-height: 0; margin: 0; padding: 0; align-items: stretch; overflow: hidden; }
.sage-desktop .settings-nav-slot { width: 210px; flex: 0 0 210px; height: 100%; min-height: 0; border-right: 1px solid var(--sage-border); background: var(--sage-canvas); overflow-y: auto; }
.sage-desktop .settings-nav-panel { display: block; height: 100%; }
.sage-desktop .settings-nav { width: 100%; padding: 12px 10px; border: 0; border-radius: 0; background: transparent; gap: 2px; }
.sage-desktop .settings-nav ul { gap: 2px; margin: 0; }
.sage-desktop .settings-nav ul button { min-height: 32px; padding: 6px 10px; border-radius: 6px; font-size: var(--sage-fs-body-sm); line-height: 1.3; color: var(--sage-muted); font-weight: 500; }
.sage-desktop .settings-nav button[aria-current="page"] { background: var(--sage-overlay); color: var(--sage-ink); font-weight: 600; }
.sage-desktop .settings-shell > .settings-pane { flex: 1 1 auto; min-width: 0; max-width: none; height: 100%; min-height: 0; overflow-y: auto; padding: 24px 24px 48px; }
.sage-desktop .settings-pane > * { width: 100%; max-width: 840px; margin-inline: 0; }
.sage-desktop .settings-shell > .settings-pane > .settings-pane { width: 100%; max-width: 840px; margin-inline: 0; padding: 0; height: auto; overflow: visible; }
.sage-desktop .settings-shell > .settings-pane .welcome-content.partition-page.usage-page, .sage-desktop[data-content-width] .settings-pane .welcome-content.partition-page.usage-page { width: 100%; max-width: 840px; margin: 0; padding: 0; padding-bottom: 0 !important; }
.sage-desktop .settings-switch-toast { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 14px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-success-soft); color: var(--sage-success); font-size: var(--sage-fs-body-sm); }
.sage-desktop .settings-appearance .style-card-grid { display: flex; flex-direction: column; gap: 8px; width: 100%; }
.sage-desktop .settings-appearance .style-card { display: flex; flex-direction: row; align-items: center; gap: 14px; width: 100%; min-height: 68px; max-height: 76px; padding: 10px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); text-align: left; }
.sage-desktop .settings-appearance .style-card.is-selected { border-color: var(--sage-primary); box-shadow: 0 0 0 1px var(--sage-primary); }
.sage-desktop .settings-appearance .style-card-swatch-chip { width: 52px; height: 40px; flex: 0 0 52px; display: flex; align-items: center; justify-content: center; gap: 4px; border: 1px solid var(--sage-border); overflow: hidden; }
.sage-desktop .settings-appearance .style-card-swatch-bar { width: 10px; height: 22px; flex: none; }
.sage-desktop .settings-appearance .style-card-swatch-dot { width: 10px; height: 10px; border-radius: 999px; flex: none; }
.sage-desktop .settings-appearance .style-card-copy { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.sage-desktop .settings-appearance .style-card-head { display: flex; align-items: center; gap: 8px; }
.sage-desktop .settings-appearance .style-card-name { font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .settings-appearance .style-card-description { font-size: var(--sage-fs-sm); color: var(--sage-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sage-desktop .settings-appearance .style-card-status { margin-left: auto; flex: 0 0 auto; padding: 2px 10px; border-radius: 999px; background: var(--sage-primary); color: var(--sage-primary-text); font-size: var(--sage-fs-xs); font-weight: 600; }
.sage-desktop .enterprise-tabs { display: flex; align-items: center; gap: 6px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-divider-hairline); flex-wrap: wrap; }
.sage-desktop .enterprise-tab { padding: 6px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-muted); font-size: var(--sage-fs-body-sm); font-weight: 500; }
.sage-desktop .enterprise-tab[aria-selected="true"] { background: var(--sage-overlay); color: var(--sage-ink); border-color: var(--sage-ink); font-weight: 600; }
.sage-desktop .topup-confirm-modal { width: min(460px, calc(100vw - 32px)); max-width: 460px; border-radius: 14px; }
.sage-desktop .sg-dialog.sg-confirm-dialog { width: min(460px, calc(100vw - 32px)); max-width: 460px; }
.sage-desktop .sidebar-credits-num { font-variant-numeric: tabular-nums; }
.sage-desktop .usage-metric-val-pct { font-variant-numeric: tabular-nums; font-size: var(--sage-fs-xs); color: var(--sage-faint); }
.sage-desktop .deliverables-scope-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding-bottom: 8px; border-bottom: 1px solid var(--sage-divider-hairline); }
.sage-desktop .deliverables-scope-tabs { flex-shrink: 0; }
.sage-desktop .deliverables-scope-actions { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .deliverables-filter-bar { padding-top: 4px; }
.sage-desktop .deliverable-relay-section { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); display: grid; gap: 10px; }
.sage-desktop .deliverable-relay-head { display: flex; flex-direction: column; gap: 2px; }
.sage-desktop .deliverable-relay-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
.sage-desktop .deliverable-relay-card { padding: 12px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); display: flex; flex-direction: column; gap: 6px; }
.sage-desktop .deliverable-relay-title { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .deliverable-relay-desc { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); line-height: 1.45; }
.sage-desktop .deliverable-relay-cta { align-self: flex-start; margin-top: auto; }
.sage-desktop .inbox-decision-acceptance { display: grid; gap: 8px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .inbox-split-layout .sg-task-row { flex-direction: column; align-items: stretch; gap: 8px; }
.sage-desktop .inbox-split-layout .sg-task-row-title-line { flex-direction: column-reverse; align-items: flex-start; gap: 6px; width: 100%; }
.sage-desktop .inbox-split-layout .sg-task-row-badges { width: 100%; justify-content: flex-start; gap: 6px; flex-wrap: wrap; }
.sage-desktop .inbox-split-layout .sg-task-row-badges .control-item-badge { white-space: nowrap; }
.sage-desktop .inbox-split-layout .sg-task-row-title { width: 100%; min-width: 0; line-height: 1.4; word-break: keep-all; overflow-wrap: break-word; }
.sage-desktop .inbox-split-layout .sg-task-row-trailing { width: 100%; justify-content: space-between; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .inbox-return-form { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .inbox-return-form input { flex: 1 1 180px; min-height: 32px; padding: 0 10px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); }
.sage-desktop .rail-source-highlights { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); display: grid; gap: 8px; }
.sage-desktop .rail-source-card { padding: 10px; border-left: 2px solid var(--sage-border); background: var(--sage-raised); border-radius: 6px; display: grid; gap: 4px; }
.sage-desktop .rail-source-card[data-active="true"] { border-left-color: var(--sage-warning); background: var(--sage-warning-soft); }
.sage-desktop .rail-source-card-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .rail-source-excerpt { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); line-height: 1.45; }
.sage-desktop.first-run { justify-content: space-between; overflow: hidden; }
.sage-desktop .first-run-main { flex: 1 1 auto; min-height: 0; justify-content: safe center; padding: 32px 24px 28px; overflow-y: auto; }
.sage-desktop .first-run-brand { gap: 8px; margin-bottom: 16px; }
.sage-desktop.onboarding-page .first-run-brand { width: min(680px, 100%); }
.sage-desktop .first-run-panel { width: min(420px, 100%); padding: 28px 32px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); }
.sage-desktop .first-run-panel .login-primary { margin-top: 24px; }
.sage-desktop .first-run-panel .login-divider { margin: 20px 0; }
.sage-desktop .first-run-panel .login-terms { margin-top: 20px; text-align: center; }
.sage-desktop .first-run-footer { height: 40px; min-height: 40px; flex-shrink: 0; width: 100%; display: flex; align-items: center; justify-content: center; padding: 0 24px; }
.sage-desktop .first-run-version { font-size: var(--sage-fs-sm); color: var(--sage-faint); font-variant-numeric: tabular-nums; }
.sage-desktop .sg-dialog.knowledge-dialog.startup-gate-dialog { width: min(560px, calc(100vw - 32px)); max-width: min(560px, calc(100vw - 32px)); padding: 28px; border-radius: 14px; background: var(--sage-surface); border: 1px solid var(--sage-border); }
.sage-desktop .sg-dialog.knowledge-dialog.startup-gate-dialog:has(.startup-gate-body:not([data-gate-code="non-empty-unbound-dir"])) { border-left: 3px solid var(--sage-danger); }
.sage-desktop .startup-gate-body { display: flex; flex-direction: column; gap: 16px; }
.sage-desktop .startup-gate-header { flex-direction: column; align-items: flex-start; gap: 8px; }
.sage-desktop .startup-gate-header strong { font-size: var(--sage-fs-section); line-height: 1.35; color: var(--sage-ink); }
.sage-desktop .startup-gate-badge { display: inline-flex; align-items: center; padding: 2px 10px; border-radius: 999px; font-size: var(--sage-fs-xs); font-weight: 600; white-space: nowrap; }
.sage-desktop .startup-gate-badge[data-tone="warning"] { background: var(--sage-warning-soft); color: var(--sage-warning); border: 1px solid var(--sage-warning); }
.sage-desktop .startup-gate-badge[data-tone="danger"] { background: var(--sage-danger-soft); color: var(--sage-danger); border: 1px solid var(--sage-danger); }
.sage-desktop .startup-gate-footer { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; padding-top: 16px; border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .onboarding-card { width: min(680px, 100%); padding: 28px 32px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); }
.sage-desktop .onboarding-progress { margin-bottom: 16px; }
.sage-desktop .onboarding-presets { margin-top: 16px; }
.sage-desktop .onboarding-presets .page-note { margin: 0 0 8px; }
.sage-desktop .onboarding-groups { gap: 16px; margin-top: 18px; }
.sage-desktop .onboarding-group { gap: 8px; }
.sage-desktop .onboarding-group legend { margin-bottom: 6px; }
.sage-desktop .onboarding-chip.is-selected { border-color: var(--sage-primary); background: var(--sage-primary); color: var(--sage-primary-text); }
.sage-desktop .onboarding-chip.is-selected:hover:not(:disabled) { border-color: var(--sage-action-hover); background: var(--sage-action-hover); color: var(--sage-action-text); }
.sage-desktop .onboarding-actions { margin-top: 24px; padding-top: 16px; border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .state-panel-icon { border-radius: 10px; }
.sage-desktop .state-panel[data-tone="unavailable"] .state-panel-icon { background: var(--sage-warning-soft); color: var(--sage-warning); }
.sage-desktop .state-panel[data-tone="denied"] .state-panel-icon { background: var(--sage-danger-soft); color: var(--sage-danger); }
.sage-desktop .state-panel[data-variant="card"] { padding: 24px 20px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); box-shadow: none; justify-content: center; height: 100%; }
.sage-desktop .sg-dialog.appeal-dialog { width: min(460px, calc(100vw - 32px)); max-width: 460px; }
.sage-desktop .sg-dialog.automation-dialog { box-sizing: border-box; width: min(580px, calc(100vw - 32px)); max-width: 580px; max-height: calc(100dvh - 48px); display: flex; flex-direction: column; overflow: hidden; }
.sage-desktop .sg-dialog.automation-dialog:not(.deliverable-auto-modal) { overflow-y: auto; }
.sage-desktop .deliverable-auto-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; padding-right: 4px; }
.sage-desktop .sage-side-chat-drawer { position: fixed; top: 0; right: 0; bottom: 0; left: auto; width: min(400px, 100vw); z-index: 40; box-sizing: border-box; }
@media (max-width: 1100px) {
  .sage-desktop .session-page[data-rail="open"] .artifact-rail { position: fixed; top: 42px; right: 0; bottom: 0; z-index: 38; background: var(--sage-surface); border-left: 1px solid var(--sage-border); }
}
@media (max-width: 860px) {
  .sage-desktop .product-sidebar:not(.mobile-expanded) { width: 52px; }
  .sage-desktop .product-sidebar:not(.mobile-expanded) .sidebar-content { padding: 4px 4px 8px; }
  .sage-desktop .product-sidebar:not(.mobile-expanded) .sg-brand-row { display: none; }
  .sage-desktop .product-sidebar:not(.mobile-expanded) .window-dots { display: none; }
  .sage-desktop:not([data-macos-traffic-lights="true"]) .product-sidebar:not(.mobile-expanded) .sidebar-top { height: 42px; min-height: 42px; padding: 0 8px; justify-content: center; }
  .sage-desktop[data-macos-traffic-lights="true"] .product-sidebar:not(.mobile-expanded) .window-dots { display: none; }
  .sage-desktop[data-macos-traffic-lights="true"] .product-sidebar:not(.mobile-expanded) .sidebar-top { height: auto; min-height: 0; padding: 40px 8px 8px; justify-content: center; }
  .sage-desktop[data-macos-traffic-lights="true"]:has(.product-sidebar:not(.mobile-expanded)) .session-header { padding-left: 36px; }
  .sage-desktop[data-macos-traffic-lights="true"]:has(.product-sidebar:not(.mobile-expanded)) .settings-nav { padding-left: 36px; }
  .sage-desktop .settings-shell { flex-direction: column; }
  .sage-desktop .settings-nav-slot { width: 100%; flex: 0 0 auto; height: auto; border-right: 0; border-bottom: 1px solid var(--sage-divider-hairline); overflow-x: auto; overflow-y: hidden; scroll-snap-type: x proximity; }
  .sage-desktop .settings-nav-trigger, .sage-desktop .settings-nav-close, .sage-desktop .settings-nav-scrim { display: none; }
  .sage-desktop .settings-nav-panel { display: block; height: auto; }
  .sage-desktop .settings-nav { flex-direction: row; align-items: center; gap: 6px; padding: 4px 12px; overflow-x: auto; }
  .sage-desktop .settings-nav > .text-button, .sage-desktop .settings-nav .settings-search { display: none; }
  .sage-desktop .settings-nav ul { display: flex; flex-direction: row; gap: 6px; }
  .sage-desktop .settings-nav ul button { white-space: nowrap; scroll-snap-align: start; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; min-height: 28px; padding: 4px 10px; font-size: var(--sage-fs-xs); }
  .sage-desktop .settings-shell > .settings-pane { padding: 8px 16px 32px; }
  .sage-desktop .settings-appearance .style-card { max-height: none; }
  .sage-desktop .settings-appearance .style-card-description { white-space: normal; }
}
`
