/** ADR-0438 D8 / B1: styles for the three lifecycle pages (收件 / 进行中 / 成果) and the sidebar
 *  badge they share. Kept in its own module because `styles.ts` sits against the 800-line cap
 *  (ADR-0429 D68/D69), the same reason `styles-overhaul.ts` exists — adding here rather than there
 *  keeps this batch's rules identifiable as one unit. */
export const SAGE_DESKTOP_LIFECYCLE_CSS: string = `
.sage-desktop {
:is(.inbox-channels, .all-tasks-batch-confirm, .knowledge-entry, .inbox-triage-bar, .kb-auth-table-wrap, .kb-auth-card, .deliverable-auto-freq-card, .deliverable-auto-advanced) { border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
:is(.team-create-field input, .inbox-remote-arming input, .inbox-field :is(input, select), .inbox-link-select, .knowledge-entry-search) { border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
:is(.kb-engine-pill, .kb-layer-pill, .kb-validation-pill, .kb-auth-chip) { border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-xs); }
.sidebar-badge { margin-left: auto; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 10px; background: var(--sage-bubble); color: var(--sage-brand); font-size: var(--sage-fs-xs); font-weight: 600; text-align: center; line-height: 18px; }
.partition-page { width: min(1360px, calc(100% - 56px)); margin: 0 auto 28px; padding: 28px 0; display: flex; flex-direction: column; gap: 16px; overflow-y: auto; }
.partition-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding-bottom: 12px; border-bottom: 1px solid var(--sage-divider-hairline); }
.partition-header h1 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; display: flex; align-items: baseline; gap: 12px; }
.partition-count { font-size: var(--sage-fs-body); font-weight: 500; color: var(--sage-muted); }
.partition-filter-count { margin-left: 4px; font-size: var(--sage-fs-xs); color: var(--sage-faint); }
.partition-list .partition-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.partition-row-main { display: grid; gap: 4px; min-width: 0; }
.partition-row-main strong { font-size: var(--sage-fs-body); color: var(--sage-ink); overflow-wrap: anywhere; }
.partition-row-main small { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.partition-row-note { color: var(--sage-faint); font-size: var(--sage-fs-sm); font-variant-numeric: tabular-nums; }
.matter-expert-stack { display: inline-flex; align-items: center; flex-shrink: 0; padding-inline-start: 6px; }
.matter-expert-stack > .expert-avatar-mini { margin-inline-start: -6px; box-shadow: 0 0 0 1px var(--sage-surface); }
.matter-expert-stack-more { display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 20px; margin-inline-start: -6px; padding: 0 4px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); box-shadow: 0 0 0 1px var(--sage-surface); font-size: var(--sage-fs-xs); font-weight: 600; font-variant-numeric: tabular-nums; }
.usage-kpi-value, .usage-kpi-sub, .usage-table, .usage-section-card .control-item-badge { font-variant-numeric: tabular-nums; }
.partition-groups { display: grid; gap: 16px; }
.partition-group-title { display: flex; align-items: baseline; gap: 8px; margin: 0 0 8px; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.partition-group-count { font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-muted); }
.matter-partition-links { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.matter-row { display: flex; align-items: center; gap: 8px; }
.usage-card { display: flex; flex-direction: column; gap: 8px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.usage-card h2 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; }
.usage-bar { height: 6px; border-radius: 999px; background: var(--sage-overlay); overflow: hidden; }
.usage-bar span { display: block; height: 100%; background: var(--sage-brand); }
.usage-scope-note { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.usage-watermarks { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 8px; font-size: var(--sage-fs-sm); }
.usage-watermark { padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 999px; color: var(--sage-faint); background: var(--sage-surface); }
.usage-watermark[data-triggered="true"] { border-color: var(--sage-warning); color: var(--sage-warning); background: var(--sage-raised); }
.usage-watermark-current { margin-left: auto; font-variant-numeric: tabular-nums; color: var(--sage-muted); }
.usage-watermark-current[data-triggered="true"] { color: var(--sage-warning); }
.team-row { flex-wrap: wrap; }
.team-members { flex-basis: 100%; margin: 8px 0 0; }
.team-members .matter-row { gap: 12px; }
.team-create-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.team-create-head h2 { margin: 0; }
.team-create-form { display: grid; gap: 12px; margin-top: 12px; }
.team-create-field { display: grid; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.team-create-field input { min-height: 38px; padding: 8px 12px; }
.team-member-picker { display: grid; gap: 4px; max-height: 220px; overflow-y: auto; margin: 0; padding: 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; }
.team-member-picker legend { padding: 0 8px; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.team-member-option { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); padding: 4px 0; }
.team-create-actions, .wizard-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.partition-row[data-step-state="current"] { border-color: var(--sage-brand-border); }
.inbox-channels { display: flex; flex-direction: column; gap: 12px; padding: 16px; }
.inbox-channels-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.inbox-channels-header h2 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; }
.inbox-channels-header .page-note { margin: 4px 0 0; }
.inbox-channel-list, .inbox-message-list { margin: 0; padding: 0; list-style: none; display: grid; gap: 8px; }
.inbox-channel-card { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; padding: 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; }
.inbox-channel-main, .inbox-message-main { display: grid; gap: 4px; min-width: 0; }
.inbox-channel-main strong, .inbox-message-head strong { font-size: var(--sage-fs-body); color: var(--sage-ink); }
.inbox-channel-main small, .inbox-remote-arming small, .inbox-message-head time { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.inbox-channel-actions { display: flex; align-items: center; gap: 12px; flex-shrink: 0; }
.inbox-remote-arming { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; flex-basis: 100%; }
.inbox-remote-arming input { min-height: 32px; padding: 6px 10px; }
.inbox-channel-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; padding: 12px; border: 1px dashed var(--sage-border-tertiary); border-radius: 10px; }
.inbox-field { display: grid; gap: 4px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.inbox-field :is(input, select) { min-height: 34px; padding: 8px 12px; }
.inbox-field select { padding-right: 32px; }
.inbox-channel-form-actions { grid-column: 1 / -1; display: flex; align-items: center; gap: 12px; }
.inbox-channel-form .page-note, .inbox-platform-credential .workspace-note { grid-column: 1 / -1; margin: 0; }
.inbox-platform-credential { display: grid; gap: 8px; padding: 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; }
.inbox-platform-credential-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.inbox-platform-credential-head strong { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.inbox-message-card { display: grid; gap: 8px; padding: 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; }
.inbox-message-card[data-unread="true"] { border-color: var(--sage-brand-border); }
.inbox-message-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.inbox-message-unread { color: var(--sage-brand); font-size: var(--sage-fs-xs); line-height: 1; }
.inbox-message-text { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); white-space: pre-wrap; overflow-wrap: anywhere; }
.inbox-message-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.inbox-link-select { min-height: 30px; max-width: 220px; padding: 4px 32px 4px 8px; font-size: var(--sage-fs-sm); }
.inbox-message-remove-confirm { display: inline-flex; align-items: center; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.inbox-message-annotate { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; padding: 12px; border: 1px dashed var(--sage-border-tertiary); border-radius: 6px; }
.billing-estimate { gap: 12px; }
.billing-estimate-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.billing-estimate-header h2 { margin: 0; }
.billing-estimate-header .page-note { margin: 4px 0 0; }
.billing-estimate-actions { display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
.billing-period-field { min-width: 140px; }
.billing-records-table { width: 100%; border-collapse: collapse; font-size: var(--sage-fs-body-sm); }
.billing-records-table th { text-align: left; font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-faint); padding: 8px; border-bottom: 1px solid var(--sage-border-tertiary); }
.billing-records-table td { padding: 8px; border-bottom: 1px solid var(--sage-border-tertiary); color: var(--sage-ink); vertical-align: top; }
.billing-record-details {
summary { cursor: pointer; color: var(--sage-brand); font-size: var(--sage-fs-sm); }
table { margin-top: 8px; width: 100%; border-collapse: collapse; font-size: var(--sage-fs-sm); }
th { text-align: left; font-weight: 500; color: var(--sage-faint); padding: 4px 8px; }
td { padding: 4px 8px; color: var(--sage-muted); }
}
.billing-price-book { display: grid; gap: 8px; padding-top: 12px; border-top: 1px solid var(--sage-border-tertiary); }
.billing-price-book h3, .delivery-card h3, .style-matrix h3 { margin: 0; font-size: var(--sage-fs-body-sm); font-weight: 600; }
.billing-price-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }
.billing-price-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.billing-price-actions .page-note { margin: 0; }
.delivery-card, .style-matrix { display: flex; flex-direction: column; gap: 8px; }
.style-matrix { margin-top: 12px; }
.style-matrix-list { margin: 0; padding-left: 20px; font-size: var(--sage-fs-sm); color: var(--sage-muted); display: grid; gap: 4px; }
.rail-section[hidden] { display: none; }
.partition-board { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; }
.partition-board .partition-row { flex-direction: column; align-items: stretch; }
.sidebar-label-actions { display: inline-flex; align-items: center; gap: 4px; }
.sidebar-label-link { padding: 4px 8px; border-radius: 6px; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sidebar-label-link:hover { color: var(--sage-ink); background: var(--sage-bubble); }
}
@media (max-width: 1100px) {
  .sage-desktop .session-layout.preview-open { padding-right: 0; }
  .sage-desktop .partition-page, .sage-desktop .welcome-content.partition-page { width: calc(100% - 32px); }
  .sage-desktop .artifact-rail { position: fixed; top: 9px; right: 8px; bottom: 8px; z-index: 30; width: min(320px, calc(100vw - 16px)); border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-canvas); box-shadow: var(--sage-shadow); }
}
#sage-trial-banner { display: none; height: 0; padding: 0; border: 0; overflow: hidden; }
body:has(#sage-trial-banner) .sage-desktop.product-window { padding-top: 0; }
.sage-desktop {
.home-page > .desktop-read[data-desktop-read="read"] { position: absolute; width: 1px; height: 1px; padding: 0; margin: -4px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; pointer-events: none; }
.welcome-content.sg-home .tree-stamp { width: 32px; }
.first-connect-guide {
display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin: 0 0 8px; padding: 12px 16px; border: 1px solid var(--sage-warning); border-radius: var(--sage-radius); background: var(--sage-surface);
> div { flex: 1 1 240px; min-width: 0; display: grid; gap: 4px; }
strong { font-size: var(--sage-fs-body-sm); line-height: 20px; color: var(--sage-ink); }
p { font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-muted); }
}
.home-page:has(.welcome-content.sg-home) .composer-toolbar { margin-top: 4px; min-height: 37px; }
.home-page:has(.welcome-content.sg-home) .composer-local-note { margin-top: 4px; padding-top: 4px; font-size: var(--sage-fs-xs); line-height: 1.3; }
.sg-kickoff-card { margin: 0; padding: 20px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); display: grid; gap: 12px; }
.sg-kickoff-card h2, .sg-credential-guide h2 { margin: 0; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; color: var(--sage-ink); }
.sg-kickoff-goal { margin: 0; padding: 12px; border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-body); line-height: 22px; color: var(--sage-ink); white-space: pre-wrap; }
.sg-kickoff-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
.sg-kickoff-plan { display: grid; gap: 8px; max-height: 260px; overflow-y: auto; }
.sg-kickoff-plan-row { display: grid; grid-template-columns: 64px 1fr; gap: 8px; font-size: var(--sage-fs-body-sm); line-height: 20px; }
.sg-kickoff-plan-label { color: var(--sage-muted); }
.sg-kickoff-plan-value { color: var(--sage-ink); white-space: pre-wrap; }
.sg-credential-guide-actions { display: flex; justify-content: flex-start; gap: 4px; margin: 4px 0 0 -12px; }
.welcome-suggestions { margin-top: 4px; }
.welcome-suggestions-title { margin: 0 0 8px; font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-faint); }
.suggestion-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.suggestion-card { display: flex; align-items: center; gap: 8px; padding: 6px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; background: var(--sage-surface); color: var(--sage-ink); text-align: left; }
.suggestion-card:hover:not(:disabled) { border-color: var(--sage-border); background: var(--sage-raised); }
.suggestion-card:active:not(:disabled) { transform: scale(0.985); background: var(--sage-overlay); }
.suggestion-icon { display: grid; place-items: center; width: 20px; height: 20px; flex-shrink: 0; color: var(--sage-faint); }
.suggestion-copy { display: grid; gap: 4px; min-width: 0; }
.suggestion-copy strong { font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); }
.product-sidebar .sidebar-primary { flex: 1; min-height: 0; overflow-y: auto; padding-bottom: 12px; }
.product-sidebar .workspace-row { min-height: 30px; padding: 0 12px; gap: 8px; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); }
.product-sidebar .account-row.active { background: var(--sage-overlay); color: var(--sage-ink); }
.product-sidebar .account-row[aria-current="page"] strong { color: var(--sage-ink); }
.sidebar-kbd { margin-left: auto; padding: 0; border: 0; background: none; color: var(--sage-faint); font-family: inherit; font-size: var(--sage-fs-xs); font-weight: 400; letter-spacing: 0.02em; line-height: 16px; }
.sidebar-row.new-task:hover { background: var(--sage-bubble); }
.artifact-rail-tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; width: 100%; }
.artifact-rail-tabs [role="tab"] { display: flex; align-items: center; justify-content: center; max-width: 160px; min-height: 28px; padding: 4px 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.artifact-rail-tabs [role="tab"][data-count]::after { content: attr(data-count); margin-left: 8px; padding: 0 8px; border-radius: 999px; background: var(--sage-overlay); color: var(--sage-muted); font-size: var(--sage-fs-xs); font-weight: 600; }
.rail-empty { padding: 12px; border: 1px dashed var(--sage-border-tertiary); border-radius: 10px; text-align: center; }
.settings-nav { position: sticky; top: 16px; max-height: calc(100dvh - 48px); overflow-y: auto; }
}
@media (max-width: 700px) { .sage-desktop .settings-nav { position: static; max-height: none; } }

@media (max-width: 860px) {
  .sage-desktop .product-sidebar { width: 52px; }
  .sage-desktop .product-sidebar.mobile-expanded { width: 256px; box-shadow: var(--sage-shadow); }
  .sage-desktop .product-sidebar {
    .sidebar-content { padding: 0 4px 12px; }
    .sidebar-row { justify-content: center; font-size: 0; gap: 0; padding: 0; }
    .sidebar-row svg { margin: 0 auto; }
    :is(.sidebar-badge, .sg-brand-row, .sidebar-kbd, .sidebar-label, .sidebar-tree-matter, .sidebar-tree-group, .sidebar-tree-section, .account-row > span:not(.avatar), .account-row > svg) { display: none; }
    .account-row { justify-content: center; padding: 0 4px; }
    &.mobile-expanded {
      .sidebar-row { justify-content: flex-start; font-size: var(--sage-fs-body); gap: 12px; padding: 0 12px; }
      .sidebar-row svg { margin: 0; }
      .sidebar-badge { display: inline; }
      .sg-brand-row, .sidebar-label, .sidebar-tree-matter, .sidebar-tree-section { display: flex; }
      .sidebar-kbd { display: inline-block; }
      .sidebar-tree-group, .account-row > span:not(.avatar), .account-row > svg { display: block; }
      .account-row { justify-content: flex-start; padding: 0 8px; }
    }
  }
}
@media (max-width: 700px) {
  .sage-desktop .suggestion-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 520px) {
  .sage-desktop .product-sidebar .sidebar-content { overflow: visible; }
  .sage-desktop .product-sidebar .sidebar-primary { overflow: visible; padding-bottom: 0; }
}

/* R4: 全部任务 is the table view over the same matterList projection. The page shell, header,
   filters and empty card reuse the partition-page vocabulary; only the table and its count chips
   are new, so the flat list and the three partition views cannot drift apart visually. */
.sage-desktop {
.all-tasks-filters [role="tab"] { display: inline-flex; align-items: center; gap: 8px; }
.all-tasks-filter-count { min-width: 18px; padding: 0 8px; border-radius: 999px; background: var(--sage-overlay); color: var(--sage-muted); font-size: var(--sage-fs-xs); font-weight: 600; text-align: center; }
.all-tasks-table {
width: 100%; border: 1px solid var(--sage-border); border-radius: 10px; border-collapse: separate; border-spacing: 0; overflow: hidden; background: var(--sage-surface);
th, td { padding: 12px 16px; text-align: start; font-size: var(--sage-fs-body-sm); border-bottom: 1px solid var(--sage-divider-hairline); }
th { background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-sm); font-weight: 600; }
tbody tr:last-child td { border-bottom: 0; }
tr[data-openable="true"] { cursor: pointer; }
tr[data-openable="true"]:hover { background: var(--sage-bubble); }
tr[data-openable="true"]:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--sage-focus); }
}
.all-tasks-cell-task { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.all-tasks-cell-task strong { font-weight: 600; overflow-wrap: anywhere; }
.all-tasks-cell-note, .all-tasks-workspace-unlinked { color: var(--sage-faint); font-size: var(--sage-fs-sm); }
.all-tasks-cell-check { width: 28px; }
.all-tasks-cell-check input { accent-color: var(--sage-accent); }
.all-tasks-batchbar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.all-tasks-batch-count { font-weight: 600; color: var(--sage-ink); }
.all-tasks-batch-confirm { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.all-tasks-batch-confirm p { margin: 0; }
.all-tasks-batch-receipt { margin: 8px 0 0; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.delivery-candidate { flex-wrap: wrap; }
.delivery-candidate-name { min-width: 0; overflow-wrap: anywhere; }
.delivery-card-actions { display: flex; align-items: center; gap: 4px; margin-left: auto; }
.delivery-card-actions .text-button { min-height: 28px; padding: 4px 8px; font-size: var(--sage-fs-sm); }
.delivery-card-reason { flex-basis: 100%; display: grid; gap: 4px; margin-top: 4px; }
.delivery-card-reason textarea { width: 100%; min-height: 48px; padding: 8px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font: inherit; font-size: var(--sage-fs-sm); resize: vertical; box-sizing: border-box; }
.delivery-card-reason .text-button { justify-self: start; min-height: 28px; padding: 4px 12px; font-size: var(--sage-fs-sm); }
.knowledge-entries { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.knowledge-entry { display: flex; flex-direction: column; gap: 4px; padding: 12px 16px; }
.knowledge-entry-toggle { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; width: 100%; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; }
.knowledge-entry-toggle:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.knowledge-entry-title, .knowledge-wiki-name { font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }
.knowledge-entry-summary { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.knowledge-entry-full { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 1.6; color: var(--sage-ink); white-space: pre-wrap; overflow-wrap: anywhere; }
.knowledge-entry-search { align-self: flex-start; min-width: 220px; max-width: 360px; padding: 8px 12px; }
.knowledge-detail-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.knowledge-wiki { display: flex; flex-direction: column; gap: 8px; }
.knowledge-wiki-title { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.knowledge-wiki-list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
.knowledge-wiki-row { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.automation-runs-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.automation-runs-head h2, .diagnostics-export h2 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; }
.automation-runs-head .control-item-badge[data-scheduler-state="stopped"] { color: var(--sage-warning); }
.automation-definition-row { flex-wrap: wrap; align-items: flex-start; }
.automation-definition-main { display: grid; gap: 4px; min-width: 0; }
.automation-definition-main small, .automation-run-row time, .automation-run-reason { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.automation-definition-actions { display: flex; align-items: center; gap: 4px; margin-left: auto; flex-wrap: wrap; }
.automation-definition-reason { flex-basis: 100%; margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-warning); }
.automation-run-row { flex-wrap: wrap; align-items: baseline; }
.automation-run-definition { font-size: var(--sage-fs-sm); color: var(--sage-ink); overflow-wrap: anywhere; }
.automation-run-outcome { font-size: var(--sage-fs-body-sm); font-weight: 600; }
.automation-run-outcome[data-outcome="succeeded"] { color: var(--sage-success); }
.automation-run-outcome[data-outcome="failed"] { color: var(--sage-danger); }
.automation-run-outcome[data-outcome="skipped"] { color: var(--sage-warning); }
.automation-run-summary { margin: 4px 0 8px; }
.automation-run-filters { margin-bottom: 8px; flex-wrap: wrap; }
.automation-run-filters .workspace-create-field { margin: 0; }
.automation-run-list { padding-left: 0; }
.automation-run-day { list-style: none; }
.automation-run-day > h3 { margin: 12px 0 4px; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-muted); }
.automation-run-day-list { list-style: none; padding-left: 0; margin: 0; display: grid; gap: 4px; }
.automation-run-duration { font-size: var(--sage-fs-sm); color: var(--sage-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.partition-row[data-notification-read="false"] { border-left-width: 3px; border-left-color: var(--sage-brand); }
.diagnostics-export { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
.diagnostics-export .sg-row-actions > .text-button { border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); }
.diagnostics-export .sg-row-actions > .text-button:hover:not(:disabled) { background: var(--sage-raised); border-color: var(--sage-border-tertiary); }
.parameter-field { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); cursor: ew-resize; user-select: none; touch-action: none; }
.parameter-field:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
}
.sage-desktop .parameter-field[aria-disabled="true"] { cursor: not-allowed; background: var(--sage-raised); border-color: var(--sage-border-tertiary); color: var(--sage-faint); }
.sage-desktop {
.parameter-field[data-dragging="true"] { cursor: none; border-color: var(--sage-brand); }
.parameter-field-label { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.parameter-field-value { font-size: var(--sage-fs-body); font-weight: 600; font-variant-numeric: tabular-nums; color: var(--sage-ink); }
.parameter-field-value[data-empty="true"] { color: var(--sage-faint); font-weight: 500; }
.parameter-field-input { font: inherit; font-size: var(--sage-fs-body); font-variant-numeric: tabular-nums; padding: 4px; border: 1px solid var(--sage-brand); border-radius: 6px; background: var(--sage-canvas); color: var(--sage-ink); }
.parameter-field-error { font-size: var(--sage-fs-xs); color: var(--sage-danger); }
.parameter-field-note { font-size: var(--sage-fs-xs); color: var(--sage-faint); }
.search-pages { display: flex; flex-direction: column; gap: 4px; margin: 8px 0; }
.search-pages ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.search-page-hit { display: flex; align-items: baseline; gap: 8px; padding: 8px 12px; border-radius: 6px; cursor: pointer; }
.search-page-hit:hover { background: var(--sage-raised); }
.search-page-hit[aria-selected="true"] { background: var(--sage-bubble); box-shadow: 0 0 0 1px var(--sage-brand-border); }
.companion-browser-slot { width: 100%; min-height: 280px; height: 320px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); display: flex; align-items: center; justify-content: center; overflow: hidden; }
.companion-browser-slot-placeholder { padding: 16px; text-align: center; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.search-pages-empty { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.usage-alert { display: flex; flex-direction: column; gap: 4px; margin: 4px 0 0; padding: 8px 12px; border-left: 3px solid var(--sage-danger); border-radius: 6px; background: var(--sage-raised); }
.usage-alert-line { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-ink); }
.partition-group { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.partition-filters, .partition-views, .all-tasks-mode-tabs { display: inline-flex; align-items: center; gap: 4px; }
.partition-row-icon { display: grid; place-items: center; width: 32px; height: 32px; flex-shrink: 0; border-radius: 6px; background: var(--sage-raised); color: var(--sage-muted); }
.partition-row[data-notification-read="false"] .partition-row-icon { color: var(--sage-brand); background: color-mix(in oklab, var(--sage-brand) 12%, var(--sage-raised)); }
.partition-row-actions { display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; justify-content: flex-end; }
.notifications-page {
.partition-list .partition-row { display: grid; grid-template-columns: 32px minmax(0, 1fr) auto; align-items: center; gap: 12px 16px; padding: 12px 16px; }
.partition-row-main { min-width: 0; gap: 4px; align-content: center; }
.partition-row-main strong { display: inline-flex; align-items: center; gap: 8px; font-weight: 600; line-height: 20px; }
.partition-row[data-notification-read="false"] .partition-row-main strong::before { content: ""; width: 6px; height: 6px; border-radius: 999px; background: var(--sage-brand); flex-shrink: 0; }
.partition-row-main :is(small, time) { line-height: 18px; }
.partition-row-actions { flex-wrap: wrap; align-self: center; }
.partition-row-actions > .text-button { border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); }
.partition-row-actions > .text-button:hover:not(:disabled) { background: var(--sage-raised); border-color: var(--sage-border-tertiary); }
}
.all-tasks-page { gap: 16px; }
.all-tasks-groups { gap: 20px; }
.deliverables-library, .schedule-panel, .inbox-messages, .inbox-wake-funnel { gap: 12px; }
.deliverable-select { display: inline-flex; align-items: center; gap: 8px; min-width: 0; }
.deliverable-select input[type="checkbox"] { flex: none; margin: 0; }
.schedule-entry-row { justify-content: space-between; gap: 12px; }
.inbox-delivery-select { min-height: 32px; padding: 4px 32px 4px 8px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); }
.inbox-triage-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 12px 16px; }
.inbox-funnel-steps { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; }
.matter-admin-drawer { margin-top: 12px; }
.artifact-versions-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 4px 0; font-variant-numeric: tabular-nums; }
.artifact-versions-diff-button { font-size: var(--sage-fs-sm); color: var(--sage-brand); padding: 4px 8px; border-radius: 6px; }
.artifact-versions-diff-button:hover { background: var(--sage-raised); }
.kb-engine-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 8px 0 4px; }
.kb-engine-pill { display: inline-flex; align-items: center; gap: 4px; padding: 4px 10px; background: var(--sage-raised); color: var(--sage-muted); }
.kb-engine-pill-num { font-variant-numeric: tabular-nums; color: var(--sage-ink); }
.kb-layer-strip { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 4px 0 12px; }
.kb-layer-pill { min-height: 28px; padding: 4px 12px; background: var(--sage-surface); color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.kb-layer-pill:hover:not(:disabled) { background: var(--sage-raised); color: var(--sage-ink); }
.kb-layer-pill[aria-pressed="true"], .kb-validation-pill[data-active="true"] { border-color: var(--sage-brand-border); background: var(--sage-raised); color: var(--sage-ink); font-weight: 600; }
.kb-layer-hint { font-size: var(--sage-fs-xs); font-weight: 400; color: var(--sage-faint); margin-left: 8px; }
.kb-modal-section-kicker { margin: 8px 0 4px; font-size: var(--sage-fs-xs); font-weight: 600; color: var(--sage-muted); }
.kb-validation-states { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin: 4px 0 8px; }
.kb-validation-pill { padding: 4px 8px; background: var(--sage-surface); color: var(--sage-faint); }
.kb-auth-view { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.kb-auth-notice { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); }
.kb-auth-notice-text { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); flex: 1; min-width: 220px; }
.kb-auth-table-wrap { width: 100%; overflow-x: auto; }
.kb-auth-table {
width: 100%; border-collapse: collapse; font-size: var(--sage-fs-body-sm); text-align: left;
th, td { padding: 12px; border-bottom: 1px solid var(--sage-divider-hairline); vertical-align: top; }
th { font-size: var(--sage-fs-xs); font-weight: 600; color: var(--sage-muted); background: var(--sage-raised); }
tbody tr:last-child td { border-bottom: 0; }
}
.kb-auth-num { font-variant-numeric: tabular-nums; white-space: nowrap; }
.kb-auth-chips { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-top: 4px; }
.kb-auth-chip { padding: 4px 8px; background: var(--sage-raised); color: var(--sage-ink); }
.kb-auth-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.kb-auth-governance-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; }
.kb-auth-card { display: flex; flex-direction: column; gap: 8px; padding: 16px; }
.kb-auth-card h3 { margin: 0; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.kb-auth-rules-list, .kb-auth-attention-list { margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 4px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.kb-auth-attention-list li { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.deliverable-auto-modal { width: min(640px, calc(100vw - 32px)); max-height: 90dvh; overflow-y: auto; }
.deliverable-auto-freq-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.deliverable-auto-freq-card {
display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 12px; text-align: left;
&:hover:not(:disabled) { background: var(--sage-raised); }
&[aria-pressed="true"] { border-color: var(--sage-brand-border); background: var(--sage-raised); box-shadow: 0 0 0 1px var(--sage-brand-border); }
> div { display: flex; align-items: center; gap: 8px; }
small { font-size: var(--sage-fs-xs); color: var(--sage-muted); }
}
.deliverable-auto-hint { margin: 0; padding: 8px 12px; border-left: 3px solid var(--sage-warning); border-radius: 6px; background: color-mix(in oklab, var(--sage-warning) 10%, var(--sage-surface)); font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.deliverable-auto-steps { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-body-sm); }
.deliverable-auto-steps ol { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 4px; color: var(--sage-muted); }
.deliverable-auto-advanced { display: flex; flex-direction: column; gap: 8px; padding: 12px; }
}
@media (max-width: 640px) { .sage-desktop .deliverable-auto-freq-grid { grid-template-columns: minmax(0, 1fr); } }
`
