/**
 * MKB-03: Dedicated styles for `McpFormV2` (kept <= 220 lines, strictly on DESIGN.md scale,
 * using existing `--sage-*` semantic variables and zero shadows on ordinary cards).
 */
export const SAGE_DESKTOP_MCP_CSS: string = `
.sage-desktop .sg-mcp-v2 { display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .sg-mcp-v2 > .sg-segmented { align-self: flex-start; border-radius: 999px; }
.sage-desktop .sg-mcp-v2 > .sg-segmented .sg-segmented-item { border-radius: 999px; padding: 0 16px; }
.sage-desktop .sg-mcp-v2 > .sg-mcp-v2 { max-height: 36dvh; overflow-y: auto; overscroll-behavior: contain; padding-right: 4px; }
/* T-W1-01: the 工作流 page shell (A01). It reuses PageHeader and .empty-card, so the only rule
   it owns is the page column. */
.sage-desktop .workflows-pane { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.sage-desktop .sg-mcp-preset-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
.sage-desktop .sg-mcp-preset-card { display: flex; flex-direction: column; gap: 4px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); text-align: left; }
.sage-desktop .sg-mcp-preset-card.is-active { border-color: var(--sage-brand-border); background: var(--sage-raised); }
.sage-desktop .sg-mcp-preset-title { font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); }
.sage-desktop .sg-mcp-preset-desc { font-size: var(--sage-fs-sm); line-height: 1.5; color: var(--sage-muted); }
.sage-desktop .sg-mcp-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px; border: 1px solid var(--sage-brand-border); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .sg-mcp-banner-copy { min-width: 0; font-size: var(--sage-fs-body-sm); line-height: 1.5; color: var(--sage-ink); }
.sage-desktop .sg-mcp-kv-list { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .sg-mcp-kv-row { display: grid; grid-template-columns: 160px 1fr auto; gap: 8px; align-items: center; }
.sage-desktop .sg-mcp-cred-badge { display: inline-flex; align-items: center; padding: 4px 8px; border-radius: 999px; background: var(--sage-raised); border: 1px solid var(--sage-border-tertiary); color: var(--sage-success); font-size: var(--sage-fs-xs); font-weight: 500; white-space: nowrap; }
.sage-desktop .sg-mcp-advanced { padding: 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .sg-mcp-advanced summary { font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-muted); cursor: pointer; }
.sage-desktop .sg-mcp-probe-card { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .sg-mcp-probe-card[data-ok="true"] { border-color: var(--sage-success); }
.sage-desktop .sg-mcp-probe-card[data-ok="false"] { border-color: var(--sage-danger); }
.sage-desktop .sg-mcp-probe-meta { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .sg-mcp-tool-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.sage-desktop .sg-mcp-tool-chip { padding: 4px 8px; border-radius: 6px; background: var(--sage-raised); border: 1px solid var(--sage-border-tertiary); color: var(--sage-ink); font-size: var(--sage-fs-xs); }
.sage-desktop .sg-mcp-footer { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid var(--sage-divider); }
.sage-desktop .sg-approval-tier-note { margin: 4px 0 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
/* T-W2-02: the 400px full-height connector drawer — zero radius/shadow, 24px padding. */
.sage-desktop .connector-drawer { position: fixed; top: 0; right: 0; bottom: 0; z-index: 45; width: min(400px, calc(100% - 24px)); display: flex; flex-direction: column; overflow-y: auto; overscroll-behavior: contain; padding: 24px; background: var(--sage-surface); border-left: 1px solid var(--sage-border); border-radius: 0; box-shadow: none; color: var(--sage-ink); }
.sage-desktop .connector-drawer-body { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.sage-desktop .connector-drawer-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .connector-drawer-head > div { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.sage-desktop .connector-drawer-body > section { display: flex; flex-direction: column; gap: 8px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .connector-drawer-body > section:last-child { border-bottom: 0; padding-bottom: 0; }
.sage-desktop .connector-drawer h2 { font-size: var(--sage-fs-section); color: var(--sage-ink); }
.sage-desktop .connector-danger-zone { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 24px; padding-top: 12px; border-top: 1px solid var(--sage-border-tertiary); }
@media (max-width: 1024px) { .sage-desktop .connector-drawer { width: min(400px, calc(100% - 48px)); } }
/* T-W4-02-WIRE: the live Store section, its appeal form and the 55 library projection. */
.sage-desktop .sage-store-section { display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .sage-store-appeal { display: flex; flex-direction: column; gap: 8px; padding-top: 12px; border-top: 1px solid var(--sage-border-tertiary); }
.sage-desktop .store-deliverables-library { display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .workflow-cadence { display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .wf-tabs { display: flex; align-items: center; gap: 20px; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .wf-tab { display: inline-flex; align-items: center; gap: 6px; padding: 8px 0; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--sage-muted); font-family: inherit; font-size: var(--sage-fs-body-sm); font-weight: 500; cursor: pointer; }
.sage-desktop .wf-tab:hover:not(:disabled) { color: var(--sage-ink); }
.sage-desktop .wf-tab:disabled { color: var(--sage-faint); cursor: not-allowed; }
.sage-desktop .wf-tab.is-active { border-bottom-color: var(--sage-primary); color: var(--sage-ink); font-weight: 600; }
.sage-desktop .wf-tab-count { padding: 2px 8px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-ink); font-size: var(--sage-fs-xs); font-variant-numeric: tabular-nums; }
.sage-desktop .wf-filter-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-desktop .wf-search-box { display: inline-flex; align-items: center; gap: 8px; padding: 6px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-faint); min-width: 200px; }
.sage-desktop .wf-search-box input { flex: 1; min-width: 0; border: 0; background: transparent; color: var(--sage-ink); font-family: inherit; font-size: var(--sage-fs-body-sm); outline: none; }
.sage-desktop .wf-scenario-chips { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.sage-desktop .wf-chip { padding: 4px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; background: var(--sage-surface); color: var(--sage-muted); font-family: inherit; font-size: var(--sage-fs-sm); cursor: pointer; }
.sage-desktop .wf-chip:hover { color: var(--sage-ink); background: var(--sage-raised); }
.sage-desktop .wf-chip.is-active { border-color: var(--sage-primary); background: var(--sage-primary); color: var(--sage-primary-text); }
.sage-desktop .wf-view-switch { display: inline-flex; align-items: center; gap: 4px; padding: 4px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-raised); }
.sage-desktop .wf-view-btn { padding: 4px 10px; border: 0; border-radius: 6px; background: transparent; color: var(--sage-muted); font-family: inherit; font-size: var(--sage-fs-sm); cursor: pointer; }
.sage-desktop .wf-view-btn.is-active { background: var(--sage-surface); color: var(--sage-ink); font-weight: 500; }
.sage-desktop .wf-card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 16px; }
.sage-desktop .wf-card { display: flex; flex-direction: column; justify-content: space-between; gap: 14px; min-height: 152px; padding: 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .wf-card.is-active { border-color: var(--sage-ink); }
.sage-desktop .wf-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.sage-desktop .wf-card-head-copy { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.sage-desktop .wf-card-head-copy h3 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .wf-card-scenario { font-size: var(--sage-fs-xs); color: var(--sage-faint); }
.sage-desktop .wf-card-summary { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 1.5; color: var(--sage-muted); }
.sage-desktop .wf-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 10px; border-top: 1px solid var(--sage-border-tertiary); }
.sage-desktop .wf-status-pill { padding: 4px 8px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-faint); font-size: var(--sage-fs-xs); font-weight: 600; white-space: nowrap; flex: none; }
.sage-desktop .wf-status-pill[data-status="live"] { border: 1px solid color-mix(in oklab, var(--sage-success) 35%, transparent); background: var(--sage-surface); color: var(--sage-success); }
.sage-desktop .wf-disabled-cta { padding: 6px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-disabled); color: var(--sage-disabled-text); font-family: inherit; font-size: var(--sage-fs-body-sm); font-weight: 500; cursor: not-allowed; }
.sage-desktop .wf-empty-search { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 32px 24px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-surface); text-align: center; }
.sage-desktop .wf-empty-search h3 { margin: 0; font-size: var(--sage-fs-section); color: var(--sage-ink); }
.sage-desktop .wf-empty-search p { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .wf-detail-drawer { position: fixed; top: 0; right: 0; bottom: 0; z-index: 45; width: min(400px, calc(100% - 24px)); display: flex; flex-direction: column; gap: 16px; overflow-y: auto; overscroll-behavior: contain; padding: 24px; background: var(--sage-surface); border-left: 1px solid var(--sage-border); border-radius: 0; box-shadow: none; color: var(--sage-ink); }
.sage-desktop .wf-drawer-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .wf-drawer-head-copy { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.sage-desktop .wf-drawer-head-copy h2 { margin: 0; font-size: var(--sage-fs-page); line-height: 28px; color: var(--sage-ink); }
.sage-desktop .wf-drawer-pills { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.sage-desktop .wf-pill { padding: 4px 8px; border-radius: 999px; border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-muted); font-size: var(--sage-fs-xs); font-weight: 600; }
.sage-desktop .wf-drawer-close { width: 32px; height: 32px; border: 0; border-radius: 6px; background: transparent; color: var(--sage-muted); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex: none; }
.sage-desktop .wf-drawer-close:hover { background: var(--sage-raised); color: var(--sage-ink); }
.sage-desktop .wf-drawer-desc { margin: 0; font-size: var(--sage-fs-body); line-height: 1.55; color: var(--sage-ink); }
.sage-desktop .wf-drawer-pricing { display: flex; flex-direction: column; gap: 6px; padding: 14px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .wf-drawer-price-row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.sage-desktop .wf-drawer-price-row strong { font-size: var(--sage-fs-section); color: var(--sage-ink); font-variant-numeric: tabular-nums; }
.sage-desktop .wf-drawer-policy { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .wf-drawer-actions { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .wf-drawer-secondary-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.sage-desktop .wf-copy-done { border-color: color-mix(in oklab, var(--sage-success) 35%, transparent); background: color-mix(in oklab, var(--sage-success) 12%, var(--sage-surface)); color: var(--sage-success); }
.sage-desktop .wf-drawer-connect-box { padding: 10px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-canvas); font-size: var(--sage-fs-sm); color: var(--sage-muted); word-break: break-all; }
.sage-desktop .wf-drawer-copy-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-success); }
.sage-desktop .wf-drawer-upcoming { display: flex; flex-direction: column; gap: 6px; padding: 12px; border: 1px solid var(--sage-border-tertiary); border-left: 2px solid var(--sage-border); border-radius: 10px; background: var(--sage-canvas); }
.sage-desktop .wf-drawer-upcoming p { margin: 0; font-size: var(--sage-fs-sm); line-height: 1.5; color: var(--sage-muted); }
.sage-desktop .wf-drawer-upcoming-title { display: inline-flex; align-items: center; gap: 8px; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .wf-upcoming-dot { width: 6px; height: 6px; border-radius: 999px; background: var(--sage-faint); flex: none; }
.sage-desktop .wf-drawer-spec { display: flex; flex-direction: column; gap: 10px; padding-top: 16px; border-top: 1px solid var(--sage-border-tertiary); }
.sage-desktop .wf-drawer-spec-toggle { display: flex; align-items: center; justify-content: space-between; width: 100%; border: 0; padding: 0; background: transparent; color: var(--sage-ink); font-family: inherit; font-size: var(--sage-fs-section); font-weight: 600; cursor: pointer; }
.sage-desktop .wf-drawer-spec-body { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .wf-drawer-spec-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 6px 0; border-bottom: 1px solid var(--sage-border-tertiary); font-size: var(--sage-fs-body-sm); }
.sage-desktop .wf-drawer-spec-row:last-child { border-bottom: 0; }
.sage-desktop .wf-drawer-spec-row span { color: var(--sage-muted); flex: none; }
.sage-desktop .wf-drawer-spec-row strong { color: var(--sage-ink); font-weight: 500; text-align: right; }
.sage-desktop .mcp-a18b-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-bottom: 8px; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .mcp-a18b-head strong { font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .mcp-a18b-rebind-warn { margin: 0; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-left: 2px solid var(--sage-warning); border-radius: 10px; background: var(--sage-canvas); font-size: var(--sage-fs-sm); color: var(--sage-ink); }
.sage-desktop .mcp-a18b-steps { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .mcp-a18b-steps-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sage-desktop .mcp-a18b-steps-head strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .mcp-a18b-step-row { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-left: 2px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); font-size: var(--sage-fs-sm); color: var(--sage-ink); }
.sage-desktop .mcp-a18b-step-row[data-state="ok"], .sage-desktop .mcp-a18b-step-row[data-state="saved"] { border-left-color: var(--sage-success); }
.sage-desktop .mcp-a18b-step-row[data-state="timeout"] { border-left-color: var(--sage-warning); }
.sage-desktop .mcp-a18b-step-row[data-state="failed"] { border-left-color: var(--sage-danger); }
.sage-desktop .mcp-a18b-step-meta { font-size: var(--sage-fs-xs); color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.sage-desktop .sg-dirty-close-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 8px 12px; border: 1px solid var(--sage-border); border-left: 2px solid var(--sage-warning); border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-sm); color: var(--sage-ink); }
.sage-desktop .sage-effective-toolset-inspector { display: flex; flex-direction: column; gap: 8px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); padding: 12px 16px; }
.sage-desktop .sage-connector-self-heal-card { display: flex; flex-direction: column; gap: 8px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); padding: 12px 16px; }
`
