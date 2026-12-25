// SUI-02 (ADR-0589 / ADR-0575): standalone static-surface stylesheet covering Level 0/1/2
// elevation convergence, 20px unified H1 page headers, unified toolbars/task rows, home
// attention card, inbox channels drawer, usage compact status, 780px home resting focus slot,
// full-coverage [data-content-width] rules, and bounded dialog entrance motion.
// Keep comments outside the template string so shipped CSS bytes stay comment-free.
export const SAGE_DESKTOP_STATIC_SURFACE_CSS: string = [
  `.sage-desktop {
.workspace-create, .matter-section, .new-matter, .search-hit, .search-session, .search-form textarea, .settings-appearance fieldset, .settings-observed-card, .settings-observed-group ul, .settings-models-credential, .settings-models-list, .settings-notification-matrix, .usage-card, .suggestion-card, .activity-card, .sg-card, .plan-write, .sg-task-row, .home-attention-card, .usage-compact-status { box-shadow: none; }
.suggestion-card:hover:not(:disabled), .sg-task-row:hover, .search-hit:hover, .activity-card:hover { border-color: var(--sage-brand-border); background: var(--sage-bubble); }
}`,
  `.sage-desktop .sg-page-header h1, .sage-desktop .partition-header h1, .sage-desktop .search-page h1, .sage-desktop .experts-header h1, .sage-desktop .sg-profile-hero h1, .sage-desktop .extensions-page h1, .sage-desktop .knowledge-page h1, .sage-desktop .automation-page h1, .sage-desktop .collaboration-page h1, .sage-desktop .settings-pane h1, .sage-desktop .settings-appearance h2, .sage-desktop .settings-observed h2 { font-size: var(--sage-fs-page); line-height: 1.4; font-weight: 600; color: var(--sage-ink); letter-spacing: -0.02em; margin: 0; }`,
  `.sage-desktop {
.sg-page-header { display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: 12px 16px; margin-bottom: 16px; min-width: 0; }
.sg-tab-panel { display: contents; }
}`,
  `.sage-desktop .sg-page-header-text { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1 1 260px; }`,
  `.sage-desktop {
.sg-page-header-back { align-self: flex-start; display: inline-flex; align-items: center; gap: 4px; padding: 0; margin-bottom: 4px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sg-page-header-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.sg-page-header-subtitle { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 20px; color: var(--sage-muted); max-width: 65ch; text-wrap: pretty; }
}`,
  `.sage-desktop .sg-page-header-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; flex-wrap: wrap; }`,
  `.sage-desktop {
.sg-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-divider-hairline); min-width: 0; }
.sg-toolbar input { min-height: 36px; height: 36px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sg-toolbar select { min-height: 36px; height: 36px; padding: 4px 32px 4px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sg-toolbar .experts-search input, .sg-input-wrap input { padding: 4px 12px 4px 36px; height: 36px; min-height: 36px; }
.sg-input-wrap > svg:first-of-type { left: 12px; top: 50%; transform: translateY(-50%); }
.experts-tools-side { flex-wrap: nowrap; gap: 8px; }
.experts-domain-filter { height: 36px; min-height: 36px; padding: 4px 32px 4px 12px; }
.experts-filters { gap: 4px; }
.experts-filters button { min-height: 32px; padding: 4px 12px; border-radius: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); font-weight: 500; }
.experts-filters button:hover:not(:disabled) { background: transparent; color: var(--sage-ink); }
.experts-filters button[aria-pressed="true"] { background: transparent; color: var(--sage-ink); font-weight: 600; border-bottom-color: var(--sage-ink); }
.page-tabs, .extensions-tabs { display: inline-flex; align-items: center; gap: 4px; padding: 0; background: transparent; border: 0; border-radius: 0; }
.page-tabs [role="tab"], .extensions-tabs [role="tab"], .page-tabs > button { min-height: 32px; padding: 4px 12px; border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: transparent; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); font-weight: 500; line-height: 20px; }
.page-tabs [role="tab"]:hover:not(:disabled), .extensions-tabs [role="tab"]:hover:not(:disabled), .page-tabs > button:hover:not(:disabled) { background: transparent; color: var(--sage-ink); }
.page-tabs [role="tab"][aria-selected="true"], .extensions-tabs [role="tab"][aria-selected="true"], .page-tabs > button[aria-pressed="true"], .page-tabs > button.active { background: transparent; color: var(--sage-ink); font-weight: 600; border-bottom-color: var(--sage-ink); }
.sg-segmented { display: inline-flex; flex-wrap: wrap; max-width: 100%; align-items: center; gap: 4px; padding: 4px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-raised); }
.sg-segmented-item { min-height: 28px; padding: 4px 12px; border: 1px solid transparent; border-radius: 6px; background: transparent; color: var(--sage-muted); font-size: var(--sage-fs-sm); font-weight: 500; }
.sg-segmented-item.is-selected, .sg-segmented > button[aria-pressed="true"], .sg-segmented > button.active { background: var(--sage-surface); color: var(--sage-ink); font-weight: 600; border-color: var(--sage-border); box-shadow: none; }
}`,
  `@media (min-width: 1025px) { .sage-desktop .settings-shell { grid-template-columns: minmax(160px, 210px) minmax(0, 1fr); gap: 24px; align-items: start; } }`,
  `@media (max-width: 1024px) { .sage-desktop .settings-shell { grid-template-columns: minmax(0, 1fr); gap: 16px; align-items: start; } }`,
  `.sage-desktop .settings-nav { padding: 0 16px 0 0; border: 0; border-right: 1px solid var(--sage-divider-hairline); border-radius: 0; background: transparent; gap: 8px; }`,
  `.sage-desktop .settings-nav > .text-button { border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); font-weight: 500; border-radius: 6px; padding: 4px 12px; min-height: 32px; }`,
  `.sage-desktop .settings-nav ul button { padding: 8px 12px; border-radius: 6px; font-size: var(--sage-fs-body-sm); line-height: 1.4; color: var(--sage-muted); font-weight: 500; }`,
  `.sage-desktop .settings-nav button[aria-current="page"] { font-weight: 600; color: var(--sage-ink); background: var(--sage-overlay); border-radius: 6px; }`,
  `.sage-desktop {
.settings-pane { max-width: 840px; padding-bottom: 48px; }
.settings-appearance { gap: 20px; }
.settings-appearance header p, .settings-observed header p { margin: 4px 0 0; font-size: var(--sage-fs-body-sm); line-height: 20px; color: var(--sage-muted); }
.settings-pane-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.settings-saved-pill { display: inline-flex; align-items: center; gap: 4px; font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-success); }
.settings-appearance fieldset { padding: 0; border: 0; border-radius: 0; background: transparent; }
.settings-appearance fieldset > legend, .settings-appearance legend { position: absolute; left: 0; top: 0; float: none; width: 1px; height: 1px; margin: 0; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; }
.settings-appearance .appearance-style-block { padding: 0 0 20px; gap: 12px; border-bottom: 1px solid var(--sage-divider-hairline); }
}`,
  `@media (min-width: 1024px) { .sage-desktop .settings-appearance .style-card-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; } }`,
  `.sage-desktop {
.settings-appearance .style-card { padding: 12px; gap: 8px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); align-content: start; transition: border-color var(--sage-motion), background-color var(--sage-motion); }
.settings-appearance .style-card:hover:not(:disabled) { border-color: var(--sage-border-tertiary); background: var(--sage-raised); }
.settings-appearance .style-card.is-selected { border-color: var(--sage-brand); box-shadow: inset 0 0 0 1px var(--sage-brand); background: var(--sage-surface); }
.style-card-head { display: flex; align-items: center; justify-content: space-between; gap: 4px; }
.settings-appearance .style-card-name { font-size: var(--sage-fs-body-sm); font-weight: 600; line-height: 1.4; }
.settings-appearance .style-card-description { font-size: var(--sage-fs-xs); line-height: 16px; color: var(--sage-muted); }
.settings-appearance .appearance-inline-row, .settings-appearance label { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 12px 0; border-bottom: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-body-sm); }
.settings-appearance label + label { border-top: 0; }
.settings-appearance select { width: 200px; flex-shrink: 0; min-height: 36px; height: 36px; padding: 4px 32px 4px 12px; border: 1px solid var(--sage-border); border-radius: 6px; font-size: var(--sage-fs-body-sm); }
.settings-appearance .appearance-choice-row { justify-content: flex-end; }
.settings-observed-group ul { padding: 0; border: 0; border-radius: 0; background: transparent; }
.settings-observed-row { padding: 12px 0; gap: 12px; align-items: center; border-bottom: 1px solid var(--sage-divider-hairline); }
.settings-observed-group li + li { border-top: 0; }
.settings-observed-group.settings-observed-card { padding: 16px 20px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
input.sg-toggle-input[type="checkbox"] { appearance: none; -webkit-appearance: none; position: relative; width: 36px; height: 22px; margin: 0; border-radius: 999px; border: 1px solid var(--sage-border-tertiary); background: var(--sage-disabled); cursor: pointer; flex-shrink: 0; transition: background-color var(--sage-motion), border-color var(--sage-motion); }
input.sg-toggle-input[type="checkbox"]::after { content: ""; position: absolute; top: 3px; left: 3px; width: 14px; height: 14px; border-radius: 999px; background: var(--sage-surface); transition: transform var(--sage-motion), background-color var(--sage-motion); }
input.sg-toggle-input[type="checkbox"]:checked { background: var(--sage-primary); border-color: var(--sage-primary); }
input.sg-toggle-input[type="checkbox"]:checked::after { background: var(--sage-primary-text); transform: translateX(14px); }
}`,
  `.sage-desktop input.sg-toggle-input[type="checkbox"]:disabled { background: var(--sage-raised); border-color: var(--sage-border-tertiary); color: var(--sage-faint); cursor: not-allowed; }`,
  `.sage-desktop {
.usage-kpi-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; min-width: 0; }
.usage-kpi-card { display: flex; flex-direction: column; gap: 8px; padding: 16px 20px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); min-width: 0; }
.usage-kpi-card h2 { margin: 0; font-size: var(--sage-fs-sm); line-height: 18px; font-weight: 500; color: var(--sage-muted); }
.usage-kpi-value { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; font-variant-numeric: tabular-nums; }
.usage-kpi-value strong { font-size: var(--sage-fs-display); line-height: 1.15; font-weight: 600; letter-spacing: -0.02em; color: var(--sage-ink); }
.usage-kpi-value span { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.usage-kpi-sub { margin: 0; font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.usage-bar { width: 100%; height: 6px; border-radius: 999px; background: var(--sage-raised); overflow: hidden; }
.usage-bar > span { display: block; height: 100%; border-radius: 999px; background: var(--sage-brand); }
.usage-sparkline { width: 100%; height: 64px; display: block; }
.usage-sparkline-bar { fill: var(--sage-brand); }
.usage-sparkline-track { fill: var(--sage-raised); }
.usage-sparkline-label { fill: var(--sage-faint); font-size: var(--sage-fs-xs); }
.usage-section-card { display: flex; flex-direction: column; gap: 12px; padding: 20px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); min-width: 0; }
.usage-section-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.usage-section-head h2 { margin: 0; font-size: var(--sage-fs-body); line-height: 1.45; font-weight: 600; color: var(--sage-ink); }
.usage-controls-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; min-width: 0; }
.usage-limit-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)) auto; gap: 12px; align-items: end; }
.usage-limit-field { display: flex; flex-direction: column; gap: 4px; font-size: var(--sage-fs-sm); color: var(--sage-muted); min-width: 0; }
.usage-limit-field input { height: 36px; min-height: 36px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); font-variant-numeric: tabular-nums; }
.usage-table { width: 100%; border-collapse: collapse; font-size: var(--sage-fs-body-sm); font-variant-numeric: tabular-nums; }
.usage-table th { padding: 8px 12px; text-align: left; font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-faint); border-bottom: 1px solid var(--sage-divider); }
.usage-table td { padding: 12px 12px; color: var(--sage-ink); border-bottom: 1px solid var(--sage-divider-hairline); }
.usage-table tr:last-child td { border-bottom: 0; }
.usage-table th.is-num, .usage-table td.is-num { text-align: right; white-space: nowrap; }
.billing-estimate-header { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.billing-estimate-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.billing-period-field { display: inline-flex; flex-direction: row; align-items: center; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.billing-period-field input { height: 36px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.billing-price-fold { margin-top: 8px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); }
.billing-price-fold > summary { cursor: pointer; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-muted); }
.billing-price-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin: 12px 0; }
.usage-menu { width: 280px; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
.usage-menu-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-bottom: 8px; border-bottom: 1px solid var(--sage-divider-hairline); }
.usage-menu-head strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.usage-menu-kv { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.usage-menu-kv strong { color: var(--sage-ink); font-weight: 500; }
.models-section-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 8px; border-bottom: 1px solid var(--sage-divider-hairline); }
.models-section-head h3 { margin: 0; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.models-default-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.models-default-item { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--sage-divider-hairline); }
.models-default-item:last-child { border-bottom: 0; }
.models-default-info { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.models-default-info strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.models-default-info small { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.models-cred-inline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.models-cred-inline input { flex: 1 1 220px; min-height: 36px; height: 36px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.settings-models-row { grid-template-columns: minmax(0, 1fr) auto auto; gap: 12px; padding: 12px 0; }
.settings-models-row-actions { display: inline-flex; align-items: center; gap: 4px; }
.settings-models-row-actions > .text-button { min-height: 28px; padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); }
.settings-models-row-actions > .text-button:hover:not(:disabled) { background: var(--sage-raised); }
.routing-grid { display: flex; flex-direction: column; gap: 8px; list-style: none; margin: 0; padding: 0; }
.routing-row { display: grid; grid-template-columns: minmax(140px, 1.1fr) minmax(140px, 1fr) minmax(140px, 1fr) auto; gap: 8px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--sage-divider-hairline); }
.routing-row input { height: 36px; min-height: 36px; padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); min-width: 0; width: 100%; }
.routing-row select { height: 36px; min-height: 36px; padding: 4px 32px 4px 8px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); min-width: 0; width: 100%; }
.shortcuts-columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; }
.style-card-default-badge { padding: 4px 8px; border-radius: 999px; font-size: var(--sage-fs-xs); font-weight: 500; background: var(--sage-overlay); color: var(--sage-primary); }
.settings-strategy-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 8px; }
.settings-strategy-card { display: flex; flex-direction: column; align-items: stretch; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); text-align: left; cursor: pointer; transition: border-color var(--sage-motion), background-color var(--sage-motion); }
.settings-strategy-card:hover:not(:disabled) { border-color: var(--sage-brand-border); background: var(--sage-raised); }
.settings-strategy-card.is-selected { border-color: var(--sage-primary); background: var(--sage-raised); box-shadow: inset 0 0 0 1px var(--sage-primary); }
.settings-strategy-card small { font-size: var(--sage-fs-xs); line-height: 18px; color: var(--sage-muted); }
.settings-chip-block { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }
.settings-chip-label { font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-muted); }
.settings-chip-group, .settings-audit-controls { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.settings-chip { min-height: 32px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-muted); font-size: var(--sage-fs-sm); font-weight: 500; cursor: pointer; }
.settings-chip.is-selected { border-color: var(--sage-primary); background: var(--sage-primary); color: var(--sage-primary-text); }
.settings-policy-badge { display: inline-flex; align-items: center; padding: 4px 8px; border-radius: 999px; border: 1px solid var(--sage-border); background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); font-weight: 500; white-space: nowrap; }
.settings-profile-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 12px; }
.settings-inline-field { display: flex; flex-direction: column; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.settings-inline-field input, .settings-inline-field select { height: 36px; min-height: 36px; padding: 4px 32px 4px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.settings-shortcut-card { padding: 16px 20px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.settings-shortcut-quickref { display: flex; flex-wrap: wrap; gap: 12px 16px; margin-top: 12px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.settings-shortcut-quickref > span { display: inline-flex; align-items: center; gap: 8px; }
.settings-channel-block { display: flex; flex-direction: column; gap: 12px; margin-top: 16px; }
.settings-channel-block h4 { margin: 0; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
}`,
  `@media (max-width: 960px) { .sage-desktop .settings-strategy-grid, .sage-desktop .settings-profile-fields { grid-template-columns: 1fr; } }`,
  `.sage-desktop {
.partition-page .sg-page-header, .partition-page .sg-toolbar { margin-bottom: 0; }
.sg-badge-brand { border-color: var(--sage-brand-border); color: var(--sage-brand); background: var(--sage-surface); background: color-mix(in oklab, var(--sage-brand) 10%, var(--sage-surface)); }
.sg-task-row { display: flex; align-items: center; gap: 12px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); min-width: 0; transition: border-color var(--sage-motion), background-color var(--sage-motion); }
.sg-task-row[data-selected="true"] { border-color: var(--sage-brand-border); background: var(--sage-raised); }
.sg-task-row-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; text-align: left; padding: 0; }
button.sg-task-row-main:hover:not(:disabled) { background: none; }
.sg-task-row-title-line { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px 12px; min-width: 0; }
.sg-task-row-title { font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); min-width: 0; flex: 1 1 auto; overflow-wrap: anywhere; }
.sg-task-row-badges { display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; flex-shrink: 0; justify-content: flex-end; }
.sg-task-row-meta { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; font-size: var(--sage-fs-sm); color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.sg-task-row-trailing { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.partition-list .partition-row:has(> .sg-task-row) { padding: 0; border: none; background: transparent; display: block; }
.partition-board .partition-row > .sg-task-row { height: 100%; flex-direction: column; align-items: stretch; }
}`,
  `:root[data-sage-density="compact"] .sage-desktop .sg-task-row { padding: 8px 12px; gap: 8px; }`,
  `.sage-desktop {
.home-attention-card { display: flex; flex-direction: column; gap: 12px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.home-attention-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.home-attention-title { display: flex; align-items: center; gap: 8px; }
.home-attention-title h2 { margin: 0; font-size: var(--sage-fs-body); line-height: 1.45; font-weight: 600; color: var(--sage-ink); }
.home-attention-links { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.home-attention-list { display: flex; flex-direction: column; gap: 8px; list-style: none; margin: 0; padding: 0; }
.sg-kickoff-plan-fold { margin-top: 12px; padding: 12px 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
.sg-kickoff-plan-fold > summary { cursor: pointer; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); }
.inbox-channels-drawer { position: fixed; top: 0; right: 0; bottom: 0; width: min(400px, 100vw); height: 100dvh; max-height: 100dvh; display: flex; flex-direction: column; gap: 16px; padding: 24px; border: 0; border-left: 1px solid var(--sage-border); border-radius: 0; background: var(--sage-surface); box-shadow: none; backdrop-filter: none; -webkit-backdrop-filter: none; overflow-y: auto; }
.inbox-channels-drawer-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.inbox-channels-drawer-head h2 { margin: 0; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; color: var(--sage-ink); }
.inbox-channels-drawer-body { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.usage-compact-status { display: flex; flex-direction: column; gap: 4px; padding: 12px 16px; border: 1px dashed var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-raised); font-size: var(--sage-fs-body-sm); line-height: 20px; color: var(--sage-muted); }
.usage-compact-status strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.usage-compact-status p { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.welcome-content.sg-home > *, .home-page:has(.welcome-content.sg-home) > .home-composer { width: min(760px, calc(100% - 48px)); max-width: none; }
}`,
  `@media (min-width: 1120px) { .sage-desktop .welcome-content.sg-home > *, .sage-desktop .home-page:has(.welcome-content.sg-home) > .home-composer { width: min(760px, calc(100% - 48px)); } }`,
  `.sage-desktop[data-content-width="standard"] .experts-page, .sage-desktop[data-content-width="standard"] .extensions-page, .sage-desktop[data-content-width="standard"] .collaboration-page, .sage-desktop[data-content-width="standard"] .notifications-page { width: min(1040px, calc(100% - 56px)); }`,
  `.sage-desktop[data-content-width="wide"] .experts-page, .sage-desktop[data-content-width="wide"] .extensions-page, .sage-desktop[data-content-width="wide"] .collaboration-page, .sage-desktop[data-content-width="wide"] .notifications-page { width: min(1480px, calc(100% - 40px)); }`,
  `.sage-desktop {
.settings-pane .settings-pane { padding: 0; max-width: none; gap: 16px; }
.settings-pane .settings-pane h1 { margin: 0; font-size: var(--sage-fs-page); line-height: 1.4; font-weight: 600; letter-spacing: -0.02em; color: var(--sage-highlight); }
.settings-profile-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.settings-profile-identity { display: flex; align-items: center; gap: 12px; }
.settings-profile-avatar { width: 40px; height: 40px; border-radius: 999px; display: grid; place-items: center; background: var(--sage-primary); color: var(--sage-primary-text); font-size: var(--sage-fs-section); font-weight: 600; flex-shrink: 0; }
.knowledge-topbar { align-items: center; }
.knowledge-topbar-tools { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.knowledge-filter-trigger { min-height: 32px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); display: inline-flex; align-items: center; gap: 8px; }
.knowledge-filter-trigger::after { content: ""; width: 6px; height: 6px; border-right: 1.5px solid var(--sage-muted); border-bottom: 1.5px solid var(--sage-muted); transform: translateY(-1px) rotate(45deg); flex-shrink: 0; }
.knowledge-filter-trigger:hover { border-color: var(--sage-muted); background: var(--sage-raised); }
.knowledge-topbar-tools input { min-height: 32px; height: 32px; min-width: 220px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.extensions-install-row { align-items: center; justify-content: space-between; }
.extensions-install-tools { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.extensions-install-tools input { min-height: 32px; height: 32px; min-width: 200px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.market-back { min-height: 32px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); font-weight: 500; cursor: pointer; }
.market-back:hover { background: var(--sage-raised); border-color: var(--sage-muted); }
.market-add { min-height: 32px; padding: 4px 12px; border: 1px solid transparent; border-radius: 6px; background: var(--sage-primary); color: var(--sage-primary-text); font-size: var(--sage-fs-body-sm); font-weight: 500; cursor: pointer; }
.market-add:hover { background: var(--sage-ink); }
.automation-playbook-row { display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
.automation-playbook-row .workspace-create-field { flex: 1 1 240px; margin: 0; }
.automation-page .usage-card { display: flex; flex-direction: column; gap: 12px; padding: 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.edit-draft-snapshot-badge { padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-success-soft); color: var(--sage-success); font-size: var(--sage-fs-xs); font-weight: 500; white-space: nowrap; }
.inbox-decision-approval { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border: 0; border-left: 3px solid var(--sage-brand); border-radius: 6px; background: var(--sage-raised); }
.usage-table-wrap { width: 100%; overflow-x: auto; }
.automation-page .usage-card h2 { margin: 0; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.partition-filter-count { margin-left: 4px; font-size: var(--sage-fs-xs); color: var(--sage-faint); font-variant-numeric: tabular-nums; }
.shortcuts-columns .settings-observed-row { flex-wrap: nowrap; gap: 8px; align-items: center; }
.shortcuts-columns .settings-row-text { min-width: 0; flex: 1 1 auto; }
.shortcuts-columns .settings-shortcuts-edit, .shortcuts-columns .settings-shortcuts-keys, .shortcuts-columns .settings-shortcuts-send, .shortcuts-columns .settings-observed-state { flex-shrink: 0; white-space: nowrap; }
.settings-notification-matrix th:not(:first-child), .settings-notification-matrix td { text-align: center; vertical-align: middle; }
.settings-notification-matrix td .sg-toggle-input { margin: 0 auto; }
.matter-admin-details > summary, .settings-observed-group > summary { display: inline-flex; align-items: center; gap: 8px; list-style: none; cursor: pointer; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); padding: 4px 0; }
.matter-admin-details > summary::-webkit-details-marker, .settings-observed-group > summary::-webkit-details-marker { display: none; }
.matter-admin-details > summary::before, .settings-observed-group > summary::before { content: ""; width: 6px; height: 6px; border-right: 1.5px solid var(--sage-muted); border-bottom: 1.5px solid var(--sage-muted); transform: rotate(-45deg); transition: transform var(--sage-motion); flex-shrink: 0; }
.matter-admin-details[open] > summary::before, .settings-observed-group[open] > summary::before { transform: rotate(45deg); }
}`,
  `@keyframes sageDialogEnter { from { opacity: 0; transform: translateY(4px) scale(0.97); } to { opacity: 1; transform: translateY(0) scale(1); } }`,
  `.sage-desktop .sg-task-row-main:focus-visible, .sage-desktop .sg-toolbar input:focus-visible, .sage-desktop .sg-toolbar select:focus-visible { outline: 2px solid var(--sage-brand); outline-offset: 2px; }`,
  `@media (prefers-reduced-motion: reduce) { .sage-desktop .sg-task-row, .sage-desktop .inbox-channels-drawer, .sage-desktop input.sg-toggle-input[type="checkbox"], .sage-desktop input.sg-toggle-input[type="checkbox"]::after { transition: none; animation: none; } }`,
  `@media (max-width: 960px) { .sage-desktop .usage-kpi-grid { grid-template-columns: 1fr; } .sage-desktop .usage-controls-grid, .sage-desktop .shortcuts-columns { grid-template-columns: 1fr; } .sage-desktop .billing-price-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .sage-desktop .usage-limit-form { grid-template-columns: 1fr; } .sage-desktop .routing-row { grid-template-columns: 1fr; } }`,
  `@media (max-width: 700px) { .sage-desktop .sg-page-header { flex-direction: column; gap: 8px; } .sage-desktop .sg-page-header-text { flex: 0 1 auto; width: 100%; } .sage-desktop .sg-page-header-actions { flex: 0 1 auto; width: 100%; justify-content: flex-start; gap: 8px; } .sage-desktop .sg-task-row { flex-direction: column; align-items: stretch; } .sage-desktop .sg-task-row-trailing { justify-content: flex-end; } .sage-desktop .settings-shell { grid-template-columns: 1fr; } .sage-desktop .settings-nav { border-right: 0; border-bottom: 1px solid var(--sage-divider-hairline); padding: 0 0 12px; } .sage-desktop .experts-tools-side { flex-wrap: wrap; } .sage-desktop .knowledge-topbar-tools input { min-width: 0; width: 100%; } }`,
].join('\n')
