export const SAGE_WAVE_D8_LAYER7_CSS: string = `
html[data-sage-style="comfortable-legible"] .sage-desktop { line-height: 1.7; }
.sage-desktop .sage-node-slot:has(.content-review-card) { content-visibility: visible; }
.sage-desktop :is(
  [data-desktop-read="blocked"] #desktop-read-status strong, .settings-models-status-warn,
  .session-state[data-session-state="paused"], .session-context-warning,
  .startup-gate-badge[data-tone="warning"], .sage-kbd-dock-pill[data-pill="destructive-lock"],
  .sage-toolset-pill[data-tone="warning"], .sage-self-heal-badge, .session-receipt-pending,
  .content-review-risk-warning, .ds1-banner[data-tone="warning"], .ds1-quote-badge,
  .u3-status-pill[data-tone="warning"], .u3-tone-strip[data-tone="warning"],
  .settings-leaf[data-leaf-state="unavailable"] .settings-leaf-state, .collaboration-status.waiting,
  .message-flag-badge, .user-message [data-message-flag="on"], .model-selector-failures,
  dd[data-peer-status="unknown"], .composer-status-line[data-composer-status="paused"],
  .composer-status-line[data-composer-status="blocked"], .usage-watermark[data-triggered="true"],
  .automation-definition-reason, .usage-watermark-current[data-triggered="true"],
  .automation-runs-head .control-item-badge[data-scheduler-state="stopped"],
  .automation-run-outcome[data-outcome="skipped"], .state-panel[data-tone="unavailable"] .state-panel-icon,
  .login-note, .onboarding-status, .knowledge-dialog-notice,
  .sage-store-handoff__state[data-state="lvh_reviewing"], .sg-credential-badge[data-tone="warning"],
  .sidebar-attention-badge[data-attention-kind="approval"], .access-plan-notice-warn,
  .access-plan-badge[data-overall-state="partial-locked"], .ws-card-badge[data-tone="warning"],
  .ws-path-verification[data-verification="missing"], .ws-undo-badge[data-tone="warning"],
  .ws-undo-state-pill[data-state="conflict"], .excel-diff-redline[data-state="warn"] .excel-diff-redline-state,
  .excel-diff-kind[data-kind="value-changed"], .excel-diff-kind[data-kind="value-and-formula-changed"],
  .commerce-diagnostics-status, .commerce-derived-badge, .market-evidence-badge[data-tone="warning"],
  .market-insight-speculative, .market-ref-outside-badge, .content-review-note,
  .knowledge-query-state[data-tone="warning"], .shell-status[data-stale-offline="true"],
  .d7-ls, .settings-shortcut-conflict, .sg-status-dot[data-tone="warning"] .sg-status-dot-label
) { color: color-mix(in oklab, var(--sage-warning) 76%, var(--sage-ink)); }
html:root .sage-desktop.sage-desktop :is(.settings-nav-scrim, .sage-drawer-scrim) { background: var(--sage-scrim-drawer); }
html:root .sage-desktop.sage-desktop :is(
  .sg-dialog-backdrop, .settings-modal-backdrop, .ds1-modal-backdrop, .u3-modal-scrim,
  .sage-modal-frosted-backdrop, .sage-excel-diff-backdrop, .cmdk-backdrop
) { background: var(--sage-scrim); }
.sage-desktop :is(
  .icon-button, .sg-info-popover-trigger, .artifact-stage-close-btn, .stage-rail-expand-btn,
  .sg-dialog-close, .md-copy-btn, .knowledge-graph-toolbar button, .wf-refresh-icon
) { min-width: 28px; min-height: 28px; justify-content: center; }
.sage-desktop :is(.sidebar-top, .artifact-stage-topbar, .session-header) { -webkit-app-region: drag; }
.sage-desktop :is(.sidebar-top, .artifact-stage-topbar, .session-header) :is(
  button, a, input, select, textarea, [role="button"], [role="tab"], [tabindex]
) { -webkit-app-region: no-drag; }
.sage-desktop :is(.product-surface, .message-scroll, .artifact-stage-body, .settings-pane) {
  min-width: 0; min-height: 0; overscroll-behavior: contain; scrollbar-gutter: stable;
}
.sage-desktop .conversation > .message-scroll { flex-shrink: 0; }
.sage-desktop :is(
  .wf-card, .wf-card-head-copy, .wf-card-summary, .sg-task-row, .sg-task-row-title,
  .partition-row-main, .matter-row, .all-tasks-table td, .d7-ptb td, .u3-ledger-table td,
  .kb-auth-table td, .excel-diff-table td, .sg-card, .d7-card, .usage-card, .expert-card
) { overflow-wrap: anywhere; }
.sage-desktop :is(
  .wf-card, .wf-card-head-copy, .sg-task-row, .sg-task-row-title,
  .partition-row-main, .sg-card, .d7-card, .usage-card, .expert-card
) { min-width: 0; }
:root[data-sage-text-scale="x-large"] .sage-desktop {
  :is(
    .primary-button, .sg-button, .sg-button-secondary, .sg-button-outlined, .text-button,
    .danger-button, [role="tab"], .sg-segmented-item, .sg-choice-chip, .wf-card-secondary,
    .wf-billing-switcher, .d7-af, .d7-qbtn, .d7-ec, .d7-tc, .d7-lt, .d7-rt,
    .atelier-empty-cta, .atelier-empty-secondary
  ) { min-height: 36px; white-space: nowrap; }
  :is(
    .sidebar-row, .sidebar-label-link, .workspace-row,
    .sidebar-tree-workspace, .sidebar-tree-matter, .sidebar-tree-more
  ) { min-height: 36px; height: auto; }
  .account-row { min-height: 52px; height: auto; padding: 6px 10px; }
  :is(
    .plugin-drawer, .wf-detail-drawer, .connector-drawer,
    .inbox-channels-drawer, .sage-side-chat-drawer
  ) button { min-height: 36px; white-space: nowrap; }
  :is(
    .tnum, .ds1-num, .enterprise-num, .d7-pkv, .usage-kpi-value,
    .u3-kpi-tile strong, .u3-kpi-tile > span, .u3-status-pill,
    .sg-status-dot, .sg-status-dot-label,
    .excel-diff-table td, .u3-ledger-table td.is-num
  ) { white-space: nowrap; flex-shrink: 0; }
  .u3-kpi-grid, .u3-kpi-grid.is-3 { grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
  :is(
    .product-surface, .home-page, .settings-pane, .settings-shell, .wf-card-grid, .wf-card,
    .d7-pg, .d7-ps, .d7-ptw, .usage-ledger-tiles, .u3-kpi-grid, .inbox-workbench-split,
    .inbox-decision-pane, .sg-page-header, .sg-page-header-text, .sg-page-header-actions
  ) { min-width: 0; }
}
.sage-desktop .session-header-zone0 .shell-status[data-runtime="ready"]:not([data-stale-offline="true"]) { display: none; }
.sage-desktop .usage-card .orch-swimlane-row { border: 0; background: var(--sage-raised); }
.sage-desktop .u3-ledger-table :is(th, td:nth-child(3), td.is-num) { white-space: nowrap; overflow-wrap: normal; }
.sage-desktop .home-page:has(.session-page.is-stage-open) .composer-bindings:has(.dsh-runtime-bar) {
  flex-wrap: nowrap; gap: 6px;
}
.sage-desktop .home-page:has(.session-page.is-stage-open) .composer-bindings:has(.dsh-runtime-bar) > :is(.composer-binding-host, .composer-binding-static, .composer-autonomy-badge) {
  display: none;
}
.sage-desktop .home-page:has(.session-page.is-stage-open) .composer-bindings:has(.dsh-runtime-bar) .composer-bindings-right {
  margin-left: 0; flex: 1 1 auto; min-width: 0; justify-content: space-between;
}
.sage-desktop .home-page:has(.session-page.is-stage-open) .composer-bindings:has(.dsh-runtime-bar) .dsh-runtime-bar {
  flex-wrap: nowrap; flex: 1 1 auto; min-width: 0; gap: 6px;
}
.sage-desktop .home-page:has(.session-page.is-stage-open) .composer-bindings:has(.dsh-runtime-bar) .dsh-runtime-summary {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
@media (max-width: 1199px) and (min-width: 900px) {
  .sage-desktop:is(.product-window, [data-content-width]) .home-page:has(.session-page.is-stage-open) .home-composer.home-composer--session {
    width: calc(100% - 584px); max-width: calc(100% - 580px); margin: 0 auto 16px 12px;
  }
  .sage-desktop .home-page:has(.session-page.is-stage-open) .composer-atelier-island { padding: 10px 10px 8px; }
  .sage-desktop .home-page:has(.session-page.is-stage-open) .composer-toolbar { flex-wrap: nowrap; gap: 6px; }
  .sage-desktop .home-page:has(.session-page.is-stage-open) .composer-tools { gap: 4px; flex-wrap: nowrap; }
  .sage-desktop .home-page:has(.session-page.is-stage-open) .composer-entry { padding: 0 8px; gap: 4px; font-size: var(--sage-fs-xs); }
  .sage-desktop .home-page:has(.session-page.is-stage-open) .composer-newline-hint { display: none; }
  .sage-desktop .home-page:has(.session-page.is-stage-open) .composer-bindings { padding-top: 8px; gap: 4px; flex-wrap: nowrap; }
  .sage-desktop .home-page:has(.session-page.is-stage-open) .dsh-permission-badge { padding: 2px 6px; flex-shrink: 0; }
  .sage-desktop .home-page:has(.session-page.is-stage-open) .composer-advanced-toggle { padding: 3px 6px; gap: 3px; font-size: var(--sage-fs-xs); white-space: nowrap; flex-shrink: 0; }
  .sage-desktop:has(.session-page.is-stage-open) .product-sidebar:not(.is-stage-sidebar-expanded) {
    width: 52px; flex: 0 0 52px; overflow: hidden;
  }
  .sage-desktop:has(.session-page.is-stage-open) .product-sidebar:not(.is-stage-sidebar-expanded) :is(
    .sg-brand-row, .window-dots, .sidebar-label, .sidebar-group-label, .sidebar-attention,
    .sidebar-tree-section, .sidebar-tree-matter, .sidebar-row > span:not(.sidebar-badge),
    .sidebar-badge, .account-row > span:not(.avatar), .account-row > svg
  ) { display: none; }
  .sage-desktop:has(.session-page.is-stage-open) .product-sidebar:not(.is-stage-sidebar-expanded) :is(.sidebar-row, .account-row) {
    justify-content: center; padding: 0; gap: 0;
  }
  .sage-desktop .session-page.is-stage-open .session-layout { display: flex; flex-direction: row; flex: 1 1 0; width: 100%; min-width: 0; }
  .sage-desktop .session-page.is-stage-open .session-main { display: flex; flex: 1 1 0; min-width: 0; }
  .sage-desktop .session-page.is-stage-open .artifact-stage-pane {
    flex: 0 0 560px; width: 560px; min-width: 0; border-left: 1px solid var(--sage-border);
  }
  .sage-desktop .session-page.is-stage-open .artifact-stage-back-btn { display: none; }
}
.sage-desktop .session-page.is-stage-open:has(.artifact-stage-pane.is-maximized) .session-main { display: none; }
.sage-desktop .session-page.is-stage-open .artifact-stage-pane.is-maximized { flex: 1 1 100%; width: 100%; border-left: 0; }
@media (max-width: 899px) {
  .sage-desktop .product-sidebar:not(.mobile-expanded) { width: 52px; flex: 0 0 52px; overflow: hidden; padding-top: 40px; }
  .sage-desktop:is([data-macos-traffic-lights="true"], .product-window) .product-sidebar:not(.mobile-expanded) .sidebar-top {
    height: auto; min-height: 0; padding: 0 8px 8px; justify-content: center;
  }
  .sage-desktop .product-sidebar:not(.mobile-expanded) .sidebar-content { padding: 4px 4px 8px; }
  .sage-desktop .product-sidebar:not(.mobile-expanded) :is(
    .sg-brand-row, .window-dots, .sidebar-label, .sidebar-group-label, .sidebar-attention,
    .sidebar-tree-section, .sidebar-tree-matter, .sidebar-row > span:not(.sidebar-badge),
    .sidebar-badge, .account-row > span:not(.avatar), .account-row > svg
  ) { display: none; }
  .sage-desktop .product-sidebar:not(.mobile-expanded) :is(.sidebar-row, .account-row) {
    justify-content: center; padding: 0; gap: 0;
  }
  .sage-desktop .settings-shell { display: flex; flex-direction: column; }
  .sage-desktop .settings-nav-slot {
    width: 100%; flex: 0 0 auto; height: auto; border-right: 0;
    border-bottom: 1px solid var(--sage-divider-hairline); overflow: visible;
    padding: 8px 16px 8px 36px; display: flex; align-items: center;
  }
  .sage-desktop .settings-nav-slot .settings-nav-trigger {
    display: inline-flex; align-items: center; justify-content: space-between; gap: 8px;
    width: auto; min-width: 0; height: 36px; min-height: 36px; padding: 6px 12px;
    border: 1px solid var(--sage-border); border-radius: 8px; background: var(--sage-surface);
    color: var(--sage-ink); font-size: var(--sage-fs-body-sm); font-weight: 500; white-space: nowrap;
  }
  .sage-desktop .settings-nav-panel { display: none; }
  .sage-desktop .settings-nav-panel[data-drawer="open"] {
    display: flex; flex-direction: column; gap: 12px; position: fixed; top: 0; right: 0; bottom: 0;
    z-index: var(--z-drawer); width: min(320px, calc(100% - 48px)); padding: 16px;
    overflow-y: auto; background: var(--sage-sidebar); border-left: 1px solid var(--sage-border);
  }
  .sage-desktop .settings-nav-panel[data-drawer="open"] .settings-nav {
    display: flex; flex-direction: column; align-items: stretch; padding: 0; overflow-y: auto;
  }
  .sage-desktop .settings-nav-panel[data-drawer="open"] .settings-nav ul { display: grid; gap: 4px; }
  .sage-desktop .settings-nav-panel[data-drawer="open"] .settings-nav ul button {
    width: 100%; min-height: 36px; border: 0; border-radius: 8px; padding: 6px 12px; text-align: left;
  }
  .sage-desktop .settings-nav-scrim {
    display: block; position: fixed; inset: 0; z-index: calc(var(--z-drawer) - 1); background: var(--sage-scrim-drawer);
  }
  .sage-desktop .settings-nav-close { display: inline-flex; align-self: flex-end; }
  .sage-desktop .d7-pg, .sage-desktop .u3-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sage-desktop .session-page.is-stage-open .session-main { display: none; }
  .sage-desktop .session-page.is-stage-open .artifact-stage-pane {
    flex: 1 1 100%; width: 100%; min-width: 0; border-left: 0;
  }
  .sage-desktop .session-page.is-stage-open .artifact-stage-back-btn { display: inline-flex; }
  .sage-desktop .artifact-stage-topbar { padding-left: 36px; }
  .sage-desktop .session-header { padding-left: 36px; }
}
.sage-desktop .dsh-billing-track{display:inline-flex;align-items:center;padding:4px 8px;border-radius:999px;background:var(--sage-raised);color:var(--sage-muted);font-size:11px;line-height:1.2;white-space:nowrap;font-variant-numeric:tabular-nums}
.sage-desktop .dsh-billing-track[data-dsh-billing-track="store"]{background:var(--sage-brand-soft);color:var(--sage-brand)}
.sage-desktop .dsh-perm-option[data-preset="auto-approve"]{color:var(--sage-warning)}
.sage-desktop .dsh-permission-badge[data-dsh-permission="auto-approve"]{border-color:var(--sage-warning);color:var(--sage-warning)}
.sage-desktop .dsh-auto-approve-modal{position:fixed;inset:0;z-index:50;display:grid;place-items:center;padding:16px;background:var(--sage-scrim)}
.sage-desktop .dsh-auto-approve-panel{width:min(440px,calc(100vw - 32px));padding:20px;border:1px solid var(--sage-s4-border);border-radius:12px;background:var(--sage-s4);box-shadow:var(--sage-shadow);display:flex;flex-flow:column;gap:12px}
.sage-desktop .dsh-auto-approve-title{margin:0;font-size:16px;font-weight:600;color:var(--sage-ink)}
.sage-desktop .dsh-auto-approve-body{margin:0;font-size:13px;line-height:1.5;color:var(--sage-muted)}
.sage-desktop .dsh-auto-approve-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}
.sage-desktop :is(.dsh-auto-approve-cancel,.dsh-auto-approve-confirm){padding:8px 12px;border-radius:8px;font-size:13px;cursor:pointer}
.sage-desktop .dsh-auto-approve-cancel{border:1px solid var(--sage-border);background:var(--sage-surface);color:var(--sage-ink);font-weight:500}
.sage-desktop .dsh-auto-approve-confirm{border:1px solid var(--sage-warning);background:var(--sage-warning-soft);color:var(--sage-warning);font-weight:600}
.sage-desktop .context-ring[data-tone="brand"] .fill{stroke:var(--sage-brand)}
.sage-desktop .context-ring-wrap{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.sage-desktop .context-ring-compact-btn{padding:4px 8px;border:0;border-radius:6px;background:var(--sage-warning-soft);color:var(--sage-warning);font-size:11px;font-weight:500;white-space:nowrap;cursor:pointer}
.sage-desktop .dsh-billing-toast{margin:0;padding:8px 12px;border:0;border-radius:8px;background:var(--sage-success-soft);color:var(--sage-success);font-size:12px;font-weight:500;font-variant-numeric:tabular-nums}
`
