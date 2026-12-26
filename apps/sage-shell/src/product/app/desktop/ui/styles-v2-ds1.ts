/** Wave M3 (ADR-0694): Token-pure CSS for all 17 DS1-* multi-billing & cloud Store resilience screens.
 *  Zero bare hex/rgb, zero bare font-size, zero gradients, zero disabled opacity, zero idle @keyframes. */
export const SAGE_V2_DS1_CSS: string = `
.sage-desktop {
.ds1-num { font-variant-numeric: tabular-nums; }
.ds1-solid-disabled, .ds1-solid-disabled:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); border: 1px solid var(--sage-border); opacity: 1; cursor: not-allowed; }
.ds1-account-selector { position: relative; display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; max-width: 840px; }
.ds1-account-trigger { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; padding: 10px 14px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); color: var(--sage-ink); text-align: left; }
.ds1-account-trigger-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.ds1-account-trigger-meta strong { font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.ds1-account-trigger-meta small { font-size: var(--sage-fs-sm); color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.ds1-account-popover { position: absolute; top: calc(100% + 4px); left: 0; z-index: 44; width: min(440px, 100%); padding: 6px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); display: flex; flex-direction: column; gap: 4px; }
.ds1-account-option { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; padding: 10px 12px; border: 1px solid transparent; border-radius: 8px; background: var(--sage-surface); color: var(--sage-ink); text-align: left; }
.ds1-account-option.is-active { background: var(--sage-overlay); border-color: var(--sage-primary); }
.ds1-account-option.is-disabled, .ds1-account-option.is-disabled:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); border-color: var(--sage-border); opacity: 1; cursor: not-allowed; }
.ds1-account-option-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.ds1-account-option-copy strong { font-size: var(--sage-fs-body-sm); font-weight: 600; }
.ds1-account-option-copy small { font-size: var(--sage-fs-xs); color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.ds1-account-option.is-disabled .ds1-account-option-copy small { color: var(--sage-disabled-text); }
.ds1-modal-backdrop { position: fixed; inset: 0; z-index: 64; display: flex; align-items: center; justify-content: center; padding: 16px; background: var(--sage-scrim); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); }
.ds1-modal-card { width: min(520px, calc(100vw - 32px)); padding: 24px; border: 1px solid var(--sage-s4-border); border-radius: 16px; background: var(--sage-s4); color: var(--sage-ink); display: flex; flex-direction: column; gap: 14px; }
.ds1-modal-card.is-first-select { width: min(560px, calc(100vw - 32px)); }
.ds1-modal-card.is-switch-confirm { width: min(480px, calc(100vw - 32px)); }
.ds1-modal-card h2 { font-size: var(--sage-fs-section); font-weight: 600; margin: 0; }
.ds1-modal-card p { font-size: var(--sage-fs-body-sm); color: var(--sage-muted); margin: 0; line-height: 1.5; }
.ds1-modal-options { display: flex; flex-direction: column; gap: 8px; }
.ds1-modal-option { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; width: 100%; padding: 12px 14px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); color: var(--sage-ink); text-align: left; }
.ds1-modal-option.is-selected { border-color: var(--sage-primary); box-shadow: 0 0 0 1px var(--sage-primary); background: var(--sage-raised); }
.ds1-modal-option-copy { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.ds1-modal-option-copy strong { font-size: var(--sage-fs-body); font-weight: 600; }
.ds1-modal-option-copy small { font-size: var(--sage-fs-xs); color: var(--sage-muted); line-height: 1.4; }
.ds1-modal-option-credits { flex: 0 0 auto; font-size: var(--sage-fs-sm); font-weight: 600; font-variant-numeric: tabular-nums; color: var(--sage-ink); }
.ds1-compare-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.ds1-compare-cell { display: flex; flex-direction: column; gap: 4px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); }
.ds1-compare-cell span { font-size: var(--sage-fs-xs); color: var(--sage-faint); }
.ds1-compare-cell strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.ds1-compare-cell small { font-size: var(--sage-fs-xs); color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.ds1-modal-actions { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
.ds1-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); margin-bottom: 12px; flex-wrap: wrap; }
.ds1-banner[data-tone="warning"] { background: var(--sage-warning-soft); color: var(--sage-warning); }
.ds1-banner[data-tone="danger"] { background: var(--sage-danger-soft); color: var(--sage-danger); }
.ds1-banner-copy { flex: 1 1 280px; min-width: 0; line-height: 1.45; }
.ds1-banner-actions { display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; }
.ds1-state-wrap { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; min-height: 260px; padding: 28px 20px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); text-align: center; }
.ds1-state-card { max-width: 520px; width: 100%; display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 24px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); }
.ds1-state-card h2 { font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.ds1-state-card p { font-size: var(--sage-fs-body-sm); color: var(--sage-muted); line-height: 1.5; }
.ds1-skeleton-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; width: 100%; }
.ds1-skeleton-card { display: flex; flex-direction: column; gap: 10px; padding: 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); }
.ds1-skeleton-line { height: 12px; border-radius: 6px; background: var(--sage-divider-hairline); width: 100%; }
.ds1-skeleton-line.is-short { width: 58%; }
.ds1-quote-meta { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border: 1px solid var(--sage-divider-hairline); border-radius: 8px; background: var(--sage-raised); }
.ds1-quote-row { display: flex; justify-content: space-between; gap: 12px; font-size: var(--sage-fs-body-sm); font-variant-numeric: tabular-nums; }
.ds1-quote-badge { padding: 2px 8px; border-radius: 999px; background: var(--sage-warning-soft); color: var(--sage-warning); font-size: var(--sage-fs-xs); font-weight: 600; }
.ds1-quote-actions { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
.ds1-quote-banner { width: min(760px, calc(100% - 48px)); margin: 12px auto 0; }
.m4-tag-input { width: 132px; height: 28px; padding: 0 10px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-xs); }
.m4-risk-badge { padding-block: 4px; }
.m4-tools-group { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
.m4-memory-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 12px; border: 1px solid var(--sage-divider-hairline); border-radius: 8px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); margin-bottom: 8px; flex-wrap: wrap; }
.m4-memory-bar.is-retracted { background: var(--sage-surface); color: var(--sage-faint); }
.m4-checklist { list-style: none; padding: 0; margin: 10px 0; display: flex; flex-direction: column; gap: 6px; }
.m4-audit-search { flex: 1 1 200px; min-width: 160px; height: 30px; padding: 0 10px; border: 1px solid var(--sage-border); border-radius: 8px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-xs); }
}
.sage-desktop .sg-toast { border-radius: 14px; min-height: 44px; }
.sage-desktop {
.sg-toast[data-toast-tone="danger"] { background: var(--sage-danger); color: var(--sage-primary-text); }
.plugin-uninstall-locked, .plugin-uninstall-locked:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); border: 1px solid var(--sage-border); opacity: 1; cursor: not-allowed; }
.m5-refresh-banner { flex-wrap: nowrap; }
.m5-refresh-banner .ds1-banner-copy { flex: 1 1 auto; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.m5-drawer-inline-error { margin: 4px 0 0; font-size: var(--sage-fs-sm); line-height: 18px; color: var(--sage-danger); }
.m5-diagnostics-panel { margin-top: 8px; width: min(520px, 100%); padding: 12px 14px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-sm); line-height: 18px; text-align: left; }
.m5-diagnostics-panel code { font-size: var(--sage-fs-xs); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.m5-prelaunch-blank { min-height: 240px; padding: 16px 0; display: flex; flex-direction: column; gap: 8px; }
.m5-market-count { margin-left: 6px; font-size: var(--sage-fs-sm); color: var(--sage-faint); font-variant-numeric: tabular-nums; }
.sage-store-cancel-settlement { gap: 8px; }
.sage-store-appeal__categories { display: flex; flex-wrap: wrap; gap: 6px; }
.sage-store-appeal-timeline { gap: 10px; }
.sage-store-content-audit { gap: 10px; }
.sage-store-appeal-steps { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.wf-signup-cta { white-space: nowrap; }
.u3-breadcrumb { display: flex; align-items: center; gap: 6px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.u3-kpi-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.u3-kpi-grid.is-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.u3-kpi-tile { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.u3-kpi-tile span { font-size: var(--sage-fs-xs); color: var(--sage-muted); }
.u3-kpi-tile strong { font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); font-variant-numeric: tabular-nums; }
.u3-filter-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.u3-ledger-table td { vertical-align: top; }
.u3-ledger-sub { font-size: var(--sage-fs-xs); color: var(--sage-muted); line-height: 1.45; }
.u3-status-pill { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; font-size: var(--sage-fs-xs); font-weight: 600; background: var(--sage-raised); color: var(--sage-muted); white-space: nowrap; }
.u3-status-pill[data-tone="success"] { background: var(--sage-success-soft); color: var(--sage-success); }
.u3-status-pill[data-tone="warning"] { background: var(--sage-warning-soft); color: var(--sage-warning); }
.u3-status-pill[data-tone="danger"] { background: var(--sage-danger-soft); color: var(--sage-danger); }
.u3-closure-card { display: flex; flex-direction: column; gap: 10px; }
.u3-tone-strip { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; border-radius: 8px; font-size: var(--sage-fs-body-sm); line-height: 1.45; flex-wrap: wrap; }
.u3-tone-strip[data-tone="success"] { background: var(--sage-success-soft); color: var(--sage-success); }
.u3-tone-strip[data-tone="warning"] { background: var(--sage-warning-soft); color: var(--sage-warning); }
.u3-tone-strip[data-tone="danger"] { background: var(--sage-danger-soft); color: var(--sage-danger); }
}
.sage-desktop .u3-closure-card :is(.u3-kpi-tile, .u3-verdict-card) { border: 0; background: var(--sage-raised); }
.sage-desktop {
.u3-kv-list { display: flex; flex-direction: column; }
.u3-kv-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 7px 0; border-bottom: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-body-sm); }
.u3-kv-row > span:first-child { color: var(--sage-muted); flex-shrink: 0; }
.u3-chip-row { display: flex; flex-wrap: wrap; gap: 6px; }
.u3-file-chip { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 6px; background: var(--sage-raised); color: var(--sage-ink); font-size: var(--sage-fs-xs); }
.u3-unit-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; border-top: 1px solid var(--sage-divider-hairline); }
.u3-unit-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-body-sm); }
.u3-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); flex-wrap: wrap; }
.u3-modal-scrim { position: fixed; inset: 0; z-index: 66; display: flex; align-items: center; justify-content: center; padding: 16px; background: var(--sage-scrim); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); }
.u3-appeal-modal { padding: 16px; gap: 10px; }
.u3-appeal-modal .u3-card-foot { padding-top: 16px; }
.u3-appeal-locked { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; border-left: 2px solid var(--sage-border); background: var(--sage-raised); border-radius: 6px; }
.u3-attach-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.u3-attach-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 0; border-bottom: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-sm); }
.u3-textarea-field { display: flex; flex-direction: column; gap: 6px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.u3-textarea { width: 100%; min-width: 0; padding: 8px 10px; border: 1px solid var(--sage-border); border-radius: 8px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); resize: vertical; }
.u3-verdict-tabs { display: inline-flex; gap: 4px; flex-wrap: wrap; }
.u3-verdict-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.u3-verdict-grid[data-mode="approved"], .u3-verdict-grid[data-mode="rejected"] { grid-template-columns: 1fr; }
.u3-verdict-card { display: flex; flex-direction: column; gap: 10px; padding: 14px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.u3-specimen-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
}
@media (max-width: 860px) {
  .sage-desktop .ds1-compare-grid { grid-template-columns: 1fr; }
  .sage-desktop .ds1-skeleton-grid { grid-template-columns: 1fr; }
  .sage-desktop .u3-kpi-grid, .sage-desktop .u3-kpi-grid.is-3, .sage-desktop .u3-verdict-grid, .sage-desktop .u3-specimen-grid { grid-template-columns: 1fr; }
}
`
