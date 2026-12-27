/**
 * MKB-03: Dedicated styles for `McpFormV2` (kept <= 220 lines, strictly on DESIGN.md scale,
 * using existing `--sage-*` semantic variables and zero shadows on ordinary cards).
 */
export const SAGE_DESKTOP_MCP_CSS: string = `
.sage-desktop {
:is(.connector-drawer-head,.wf-drawer-spec-row){border-bottom:1px solid var(--sage-border-tertiary);align-items:flex-start}
:is(.wf-tab,.wf-drawer-close,.wf-drawer-spec-toggle){cursor:pointer;background:transparent}
:is(.sg-mcp-preset-card,.sg-mcp-advanced,.sg-mcp-probe-card,.wf-drawer-upcoming){border-radius:10px;padding:12px}
:is(.sg-mcp-cred-badge,.sg-mcp-tool-chip){background:var(--sage-raised);border:1px solid var(--sage-border-tertiary);padding:4px 8px}
:is(.sg-mcp-kv-row,.sg-mcp-footer,.wf-empty-search,.mcp-a18b-head,.mcp-a18b-steps-head){align-items:center;gap:8px}
:is(.sg-mcp-banner,.sg-mcp-advanced,.wf-tab-count,.wf-view-switch){background:var(--sage-raised)}
:is(.sg-mcp-v2,.workflows-pane,.sg-mcp-preset-card,.sg-mcp-kv-list,.sg-mcp-probe-card,.connector-drawer,.connector-drawer-body){flex-direction:column;display:flex}
:is(.sg-mcp-banner,.connector-drawer-head,.connector-danger-zone){justify-content:space-between;display:flex;gap:12px}
:is(.sg-mcp-preset-desc,.sg-mcp-probe-meta,.sg-approval-tier-note){font-size:var(--sage-fs-sm);color:var(--sage-muted)}
.sg-mcp-v2{gap:12px}
.sg-mcp-v2 > .sg-segmented { align-self: flex-start; border-radius: 999px; }
.sg-mcp-v2 > .sg-segmented .sg-segmented-item { border-radius: 999px; padding: 0 16px; }
.sg-mcp-v2 > .sg-mcp-v2 { max-height: 36dvh; overflow-y: auto; overscroll-behavior: contain; padding-right: 4px; }
.workflows-pane{gap:12px;min-width:0}
.sg-mcp-preset-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
.sg-mcp-preset-card{gap:4px;border:1px solid var(--sage-border);background:var(--sage-surface);text-align:left}
.sg-mcp-preset-card.is-active { border-color: var(--sage-brand-border); background: var(--sage-raised); }
.sg-mcp-preset-title { font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); }
.sg-mcp-preset-desc{line-height:1.5}
.sg-mcp-banner{align-items:center;padding:12px 16px;border:1px solid var(--sage-brand-border);border-radius:10px}
.sg-mcp-banner-copy { min-width: 0; font-size: var(--sage-fs-body-sm); line-height: 1.5; color: var(--sage-ink); }
.sg-mcp-kv-list{gap:8px}
.sg-mcp-kv-row{display:grid;grid-template-columns:160px 1fr auto}
.sg-mcp-cred-badge{display:inline-flex;align-items:center;border-radius:999px;color:var(--sage-success);font-size:var(--sage-fs-xs);font-weight:500;white-space:nowrap}
.sg-mcp-advanced{border:0}
.sg-mcp-advanced summary { font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-muted); cursor: pointer; }
.sg-mcp-probe-card{gap:8px;border:1px solid var(--sage-border);background:var(--sage-surface)}
.sg-mcp-probe-card[data-ok="true"] { border-color: var(--sage-success); }
.sg-mcp-probe-card[data-ok="false"] { border-color: var(--sage-danger); }
.sg-mcp-tool-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.sg-mcp-tool-chip{border-radius:6px;color:var(--sage-ink);font-size:var(--sage-fs-xs)}
.sg-mcp-footer{display:flex;justify-content:flex-end;flex-wrap:wrap;padding-top:12px;border-top:1px solid var(--sage-divider)}
.sg-approval-tier-note{margin:4px 0 0}
.connector-drawer{position:fixed;top:0;right:0;bottom:0;z-index:45;width:min(400px,calc(100% - 24px));overflow-y:auto;overscroll-behavior:contain;padding:24px;background:var(--sage-surface);border-left:1px solid var(--sage-border);border-radius:0;box-shadow:none;color:var(--sage-ink)}
.connector-drawer-body{gap:16px;min-width:0}
.connector-drawer-head{padding-bottom:12px}
.connector-drawer-head > div { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.connector-drawer-body > section { display: flex; flex-direction: column; gap: 8px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-border-tertiary); }
.connector-drawer-body > section:last-child { border-bottom: 0; padding-bottom: 0; }
.connector-drawer h2 { font-size: var(--sage-fs-section); color: var(--sage-ink); }
.connector-danger-zone{align-items:center;margin-top:24px;padding-top:12px;border-top:1px solid var(--sage-border-tertiary)}
}
@media (max-width: 1024px) { .sage-desktop .connector-drawer { width: min(400px, calc(100% - 48px)); } }
.sage-desktop {
:is(.wf-filter-bar,.wf-card,.wf-card-head,.wf-drawer-head,.wf-drawer-price-row,.wf-drawer-spec-toggle,.wf-drawer-spec-row,.mcp-a18b-head,.mcp-a18b-steps-head,.sg-dirty-close-bar){display:flex;justify-content:space-between}
:is(.sage-store-section,.sage-store-appeal,.store-deliverables-library,.workflow-cadence,.wf-card-head-copy,.wf-empty-search,.wf-detail-drawer,.wf-drawer-head-copy,.wf-drawer-pricing,.wf-drawer-actions,.wf-drawer-upcoming,.wf-drawer-spec-body,.mcp-a18b-steps,.mcp-a18b-step-row,.sage-effective-toolset-inspector,.sage-connector-self-heal-card){flex-direction:column;display:flex}
:is(.wf-search-box,.wf-card,.wf-pill,.sage-effective-toolset-inspector,.sage-connector-self-heal-card){background:var(--sage-surface);border:1px solid var(--sage-border)}
:is(.wf-chip,.wf-view-switch,.wf-disabled-cta,.wf-empty-search,.wf-drawer-pricing,.wf-drawer-connect-box){border:1px solid var(--sage-border-tertiary)}
:is(.wf-tab,.wf-search-box,.wf-view-switch,.wf-drawer-close,.wf-drawer-upcoming-title){align-items:center;display:inline-flex}
:is(.wf-tabs,.wf-drawer-head,.mcp-a18b-head){border-bottom:1px solid var(--sage-border-tertiary)}
:is(.mcp-a18b-rebind-warn,.mcp-a18b-step-row,.sg-dirty-close-bar){color:var(--sage-ink);font-size:var(--sage-fs-sm);padding:8px 12px}
.sage-store-appeal{border-top:1px solid var(--sage-border-tertiary)}
:is(.wf-drawer-pricing,.mcp-a18b-steps,.sg-dirty-close-bar){background:var(--sage-raised);border-radius:10px}
:is(.wf-filter-bar,.wf-scenario-chips,.wf-drawer-pills,.sg-dirty-close-bar){align-items:center;flex-wrap:wrap}
.sage-store-section{gap:12px}
.sage-store-appeal{gap:8px;padding-top:12px}
.store-deliverables-library{gap:12px}
.workflow-cadence{gap:12px}
.wf-tabs{display:flex;align-items:center;gap:20px}
.wf-tab{gap:6px;padding:8px 0;border:0;border-bottom:2px solid transparent;color:var(--sage-muted);font-family:inherit;font-size:var(--sage-fs-body-sm);font-weight:500}
.wf-tab:hover:not(:disabled) { color: var(--sage-ink); }
.wf-tab:disabled { color: var(--sage-faint); cursor: not-allowed; }
.wf-tab.is-active { border-bottom-color: var(--sage-primary); color: var(--sage-ink); font-weight: 600; }
.wf-tab-count{padding:2px 8px;border-radius:999px;color:var(--sage-ink);font-size:var(--sage-fs-xs);font-variant-numeric:tabular-nums}
.wf-filter-bar{gap:12px}
.wf-search-box{gap:8px;padding:6px 12px;border-radius:6px;color:var(--sage-faint);min-width:200px}
.wf-search-box input { flex: 1; min-width: 0; border: 0; background: transparent; color: var(--sage-ink); font-family: inherit; font-size: var(--sage-fs-body-sm); outline: none; }
.wf-chip{padding:4px 12px;border-radius:999px;background:var(--sage-surface);color:var(--sage-muted);font-family:inherit;font-size:var(--sage-fs-sm);cursor:pointer}
.wf-chip:hover { color: var(--sage-ink); background: var(--sage-raised); }
.wf-chip.is-active { border-color: var(--sage-primary); background: var(--sage-primary); color: var(--sage-primary-text); }
.wf-view-switch{gap:4px;padding:4px;border-radius:6px}
.wf-view-btn { padding: 4px 10px; border: 0; border-radius: 6px; background: transparent; color: var(--sage-muted); font-family: inherit; font-size: var(--sage-fs-sm); cursor: pointer; }
.wf-view-btn.is-active { background: var(--sage-surface); color: var(--sage-ink); font-weight: 500; }
.wf-card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 16px; }
.wf-card{flex-direction:column;gap:14px;min-height:152px;padding:16px;border-radius:10px}
.wf-card.is-active { border-color: var(--sage-ink); }
.wf-card-head{align-items:flex-start;gap:8px}
.wf-card-head-copy{gap:4px;min-width:0}
.wf-card-head-copy h3 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.wf-card-scenario { font-size: var(--sage-fs-xs); color: var(--sage-faint); }
.wf-card-summary { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 1.5; color: var(--sage-muted); }
.wf-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 16px; border-top: 1px solid var(--sage-border-tertiary); }
.wf-status-pill { padding: 4px 8px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-faint); font-size: var(--sage-fs-xs); font-weight: 600; white-space: nowrap; flex: none; }
.wf-status-pill[data-status="live"] { border: 1px solid color-mix(in oklab, var(--sage-success) 35%, transparent); background: var(--sage-surface); color: var(--sage-success); }
.wf-disabled-cta{padding:6px 12px;border-radius:6px;background:var(--sage-disabled);color:var(--sage-disabled-text);font-family:inherit;font-size:var(--sage-fs-body-sm);font-weight:500;cursor:not-allowed}
.wf-empty-search{justify-content:center;padding:32px 24px;border-radius:10px;background:var(--sage-surface);text-align:center}
.wf-empty-search h3 { margin: 0; font-size: var(--sage-fs-section); color: var(--sage-ink); }
.wf-empty-search p { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.wf-detail-drawer{position:fixed;top:0;right:0;bottom:0;z-index:45;width:min(400px,calc(100% - 24px));gap:16px;overflow-y:auto;overscroll-behavior:contain;padding:24px;background:var(--sage-surface);border-left:1px solid var(--sage-border);border-radius:0;box-shadow:none;color:var(--sage-ink)}
.wf-drawer-head{align-items:flex-start;gap:12px;padding-bottom:12px}
.wf-drawer-head-copy{gap:6px;min-width:0}
.wf-drawer-head-copy h2 { margin: 0; font-size: var(--sage-fs-page); line-height: 28px; color: var(--sage-ink); }
.wf-scenario-chips,.wf-drawer-pills{display:flex;gap:6px}
.wf-pill{padding:4px 8px;border-radius:999px;color:var(--sage-muted);font-size:var(--sage-fs-xs);font-weight:600}
.wf-drawer-close{width:32px;height:32px;border:0;border-radius:6px;color:var(--sage-muted);justify-content:center;flex:none}
.wf-drawer-close:hover { background: var(--sage-raised); color: var(--sage-ink); }
.wf-drawer-desc { margin: 0; font-size: var(--sage-fs-body); line-height: 1.55; color: var(--sage-ink); }
.wf-drawer-pricing{gap:6px;padding:14px}
.wf-drawer-price-row{align-items:baseline;gap:8px}
.wf-drawer-price-row strong { font-size: var(--sage-fs-section); color: var(--sage-ink); font-variant-numeric: tabular-nums; }
.wf-drawer-policy { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.wf-drawer-actions{gap:8px}
.wf-drawer-secondary-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.wf-copy-done { border-color: color-mix(in oklab, var(--sage-success) 35%, transparent); background: color-mix(in oklab, var(--sage-success) 12%, var(--sage-surface)); color: var(--sage-success); }
.wf-drawer-connect-box{padding:10px 12px;border-radius:6px;background:var(--sage-canvas);font-size:var(--sage-fs-sm);color:var(--sage-muted);word-break:break-all}
.wf-drawer-copy-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-success); }
.wf-drawer-upcoming{gap:6px;border:1px solid var(--sage-border-tertiary);border-left:2px solid var(--sage-border);background:var(--sage-canvas)}
.wf-drawer-upcoming p { margin: 0; font-size: var(--sage-fs-sm); line-height: 1.5; color: var(--sage-muted); }
.wf-drawer-upcoming-title{gap:8px;font-size:var(--sage-fs-sm);font-weight:600;color:var(--sage-ink)}
.wf-upcoming-dot { width: 6px; height: 6px; border-radius: 999px; background: var(--sage-faint); flex: none; }
.wf-drawer-spec { display: flex; flex-direction: column; gap: 10px; padding-top: 24px; border-top: 1px solid var(--sage-border-tertiary); }
.wf-drawer-spec-toggle{align-items:center;width:100%;border:0;padding:0;color:var(--sage-ink);font-family:inherit;font-size:var(--sage-fs-section);font-weight:600}
.wf-drawer-spec-body{gap:8px}
.wf-drawer-spec-row{gap:12px;padding:6px 0;font-size:var(--sage-fs-body-sm)}
.wf-drawer-spec-row:last-child { border-bottom: 0; }
.wf-drawer-spec-row span { color: var(--sage-muted); flex: none; }
.wf-drawer-spec-row strong { color: var(--sage-ink); font-weight: 500; text-align: right; }
.mcp-a18b-head{padding-bottom:8px}
.mcp-a18b-head strong { font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.mcp-a18b-rebind-warn{margin:0;border:1px solid var(--sage-border-tertiary);border-left:2px solid var(--sage-warning);border-radius:10px;background:var(--sage-canvas)}
.mcp-a18b-steps{gap:8px;padding:12px;border:0}
.mcp-a18b-steps-head strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.mcp-a18b-step-row{gap:4px;border:1px solid var(--sage-border-tertiary);border-left:2px solid var(--sage-border);border-radius:6px;background:var(--sage-surface)}
.mcp-a18b-step-row[data-state="ok"], .mcp-a18b-step-row[data-state="saved"] { border-left-color: var(--sage-success); }
.mcp-a18b-step-row[data-state="timeout"] { border-left-color: var(--sage-warning); }
.mcp-a18b-step-row[data-state="failed"] { border-left-color: var(--sage-danger); }
.mcp-a18b-step-meta { font-size: var(--sage-fs-xs); color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.sg-dirty-close-bar{gap:8px;border:1px solid var(--sage-border);border-left:2px solid var(--sage-warning)}
.sage-effective-toolset-inspector,.sage-connector-self-heal-card{gap:8px;border-radius:14px;padding:12px 16px}
}
`
