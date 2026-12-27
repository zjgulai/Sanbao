/**
 * MKB-03: Dedicated styles for `McpFormV2` (kept <= 220 lines, strictly on DESIGN.md scale,
 * using existing `--sage-*` semantic variables and zero shadows on ordinary cards).
 */
export const SAGE_DESKTOP_MCP_CSS: string = `
.sage-desktop {.connector-drawer-head,.wf-drawer-spec-row{border-bottom:1px solid var(--sage-border-tertiary);align-items:flex-start}.wf-tab,.wf-drawer-close,.wf-drawer-spec-toggle{cursor:pointer;background:transparent}.sg-mcp-preset-card,.sg-mcp-advanced,.sg-mcp-probe-card,.wf-drawer-upcoming{border-radius:10px;padding:12px}.sg-mcp-cred-badge,.sg-mcp-tool-chip{background:var(--sage-raised);border:1px solid var(--sage-border-tertiary);padding:4px 8px}.sg-mcp-kv-row,.sg-mcp-footer,.wf-empty-search,.mcp-a18b-head,.mcp-a18b-steps-head{align-items:center;gap:8px}.sg-mcp-banner,.sg-mcp-advanced,.wf-tab-count,.wf-view-switch{background:var(--sage-raised)}.sg-mcp-v2,.workflows-pane,.sg-mcp-preset-card,.sg-mcp-kv-list,.sg-mcp-probe-card,.connector-drawer,.connector-drawer-body{flex-direction:column;display:flex}.sg-mcp-banner,.connector-drawer-head,.connector-danger-zone{justify-content:space-between;display:flex;gap:12px}.sg-mcp-preset-desc,.sg-mcp-probe-meta,.sg-approval-tier-note{font-size:var(--sage-fs-sm);color:var(--sage-muted)}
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
.connector-drawer{padding:24px;color:var(--sage-ink)}
.connector-drawer-body{gap:16px;min-width:0}
.connector-drawer-head{padding-bottom:12px}
.connector-drawer-head > div { display: flex; flex-flow:column; gap: 4px; min-width: 0; }
.connector-drawer-body > section { display: flex; flex-flow:column; gap: 8px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-border-tertiary); }
.connector-drawer-body > section:last-child { border-bottom: 0; padding-bottom: 0; }
.connector-drawer h2 { font-size: var(--sage-fs-section); color: var(--sage-ink); }
.connector-danger-zone{align-items:center;margin-top:24px;padding-top:12px;border-top:1px solid var(--sage-border-tertiary)}
}
@media (max-width: 1024px) { .sage-desktop .connector-drawer { width: min(400px, calc(100% - 48px)); } }
.sage-desktop {.wf-filter-bar,.wf-card,.wf-card-head,.wf-drawer-head,.wf-drawer-price-row,.wf-drawer-spec-toggle,.wf-drawer-spec-row,.mcp-a18b-head,.mcp-a18b-steps-head,.sg-dirty-close-bar{display:flex;justify-content:space-between}.sage-store-section,.sage-store-appeal,.store-deliverables-library,.workflow-cadence,.wf-card-head-copy,.wf-empty-search,.wf-detail-drawer,.wf-drawer-head-copy,.wf-drawer-pricing,.wf-drawer-actions,.wf-drawer-upcoming,.wf-drawer-spec-body,.mcp-a18b-steps,.mcp-a18b-step-row,.sage-effective-toolset-inspector,.sage-connector-self-heal-card{flex-direction:column;display:flex}.wf-search-box,.wf-card,.wf-pill,.sage-effective-toolset-inspector,.sage-connector-self-heal-card{background:var(--sage-surface);border:1px solid var(--sage-border)}.wf-chip,.wf-view-switch,.wf-disabled-cta,.wf-empty-search,.wf-drawer-pricing,.wf-drawer-connect-box{border:1px solid var(--sage-border-tertiary)}.wf-tab,.wf-search-box,.wf-view-switch,.wf-drawer-close,.wf-drawer-upcoming-title{align-items:center;display:inline-flex}.wf-tabs,.wf-drawer-head,.mcp-a18b-head{border-bottom:1px solid var(--sage-border-tertiary)}.mcp-a18b-rebind-warn,.mcp-a18b-step-row,.sg-dirty-close-bar{color:var(--sage-ink);font-size:var(--sage-fs-sm);padding:8px 12px}
.sage-store-appeal{border-top:1px solid var(--sage-border-tertiary)}.wf-drawer-pricing,.mcp-a18b-steps,.sg-dirty-close-bar{background:var(--sage-raised);border-radius:10px}.wf-filter-bar,.wf-scenario-chips,.wf-drawer-pills,.sg-dirty-close-bar{align-items:center;flex-wrap:wrap}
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
.wf-card-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.wf-card{flex-flow:column;gap:12px;min-height:144px;padding:16px;border-radius:10px;border:1px solid var(--sage-border);background:var(--sage-surface)}
.wf-card.is-active { border-color: var(--sage-ink); }
.wf-card-head{align-items:flex-start;gap:8px}
.wf-card-head-copy{gap:4px;min-width:0}
.wf-card-head-copy h3 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.wf-card-scenario { font-size: var(--sage-fs-xs); color: var(--sage-faint); }
.wf-card-summary { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 1.5; color: var(--sage-muted); display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }
.wf-card-credits { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--sage-fs-xs); color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.wf-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); }
.wf-card-secondary { border: 0; background: var(--sage-raised); color: var(--sage-ink); padding: 6px 12px; border-radius: 8px; }
.wf-card-secondary:hover:not(:disabled) { background: var(--sage-border-tertiary); }
.wf-status-pill { padding: 4px 8px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-faint); font-size: var(--sage-fs-xs); font-weight: 600; white-space: nowrap; flex: none; }
.wf-status-pill[data-status="live"] { border: 1px solid color-mix(in oklab, var(--sage-success) 35%, transparent); background: var(--sage-surface); color: var(--sage-success); }
.wf-disabled-cta{padding:6px 12px;border-radius:6px;background:var(--sage-disabled);color:var(--sage-disabled-text);font-family:inherit;font-size:var(--sage-fs-body-sm);font-weight:500;cursor:not-allowed}
.wf-empty-search{justify-content:center;padding:32px 24px;border-radius:10px;background:var(--sage-surface);text-align:center}
.wf-empty-search h3 { margin: 0; font-size: var(--sage-fs-section); color: var(--sage-ink); }
.wf-empty-search p { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.wf-detail-drawer{gap:16px;padding:24px;color:var(--sage-ink)}
.wf-drawer-head{align-items:flex-start;gap:12px;padding-bottom:12px}
.wf-drawer-head-copy{gap:6px;min-width:0}
.wf-drawer-head-copy h2 { margin: 0; font-size: var(--sage-fs-page); line-height: 28px; color: var(--sage-ink); }
.wf-scenario-chips,.wf-drawer-pills{display:flex;gap:6px}
.wf-pill{padding:4px 8px;border-radius:999px;color:var(--sage-muted);font-size:var(--sage-fs-xs);font-weight:600}
.wf-drawer-close{width:32px;height:32px;border:0;border-radius:6px;color:var(--sage-muted);justify-content:center;flex:none}
.wf-drawer-close:hover { background: var(--sage-raised); color: var(--sage-ink); }
.wf-drawer-desc { margin: 0; font-size: var(--sage-fs-body); line-height: 1.55; color: var(--sage-ink); }
.wf-drawer-pricing{gap:6px;padding:14px;border:0;background:var(--sage-raised);border-radius:10px}
.wf-drawer-price-row{align-items:baseline;gap:8px}
.wf-drawer-price-row strong { font-size: var(--sage-fs-section); color: var(--sage-ink); font-variant-numeric: tabular-nums; }
.wf-drawer-policy { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.wf-drawer-actions{gap:8px}
.wf-drawer-secondary-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.wf-copy-done { border-color: color-mix(in oklab, var(--sage-success) 35%, transparent); background: color-mix(in oklab, var(--sage-success) 12%, var(--sage-surface)); color: var(--sage-success); }
.wf-drawer-connect-box{padding:10px 12px;border:0;border-radius:6px;background:var(--sage-raised);font-size:var(--sage-fs-sm);color:var(--sage-muted);word-break:break-all}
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
.wf-atelier-header,.ext-atelier-header{display:flex;flex-direction:column;gap:0;border-bottom:1px solid var(--sage-divider-hairline);background:var(--sage-canvas)}
.wf-topbar-layer1,.ext-topbar-layer1{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:56px;max-height:56px;padding:0;box-sizing:border-box}
.wf-topbar-title{display:inline-flex;align-items:center;gap:8px;min-width:0}
.wf-topbar-title h1{margin:0;font-size:var(--sage-fs-page);line-height:1.25;font-weight:600;color:var(--sage-ink);white-space:nowrap}
.ext-topbar-subtitle{font-size:var(--sage-fs-xs);color:var(--sage-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wf-topbar-actions{display:inline-flex;align-items:center;gap:8px;flex:none}
.wf-search-s3{display:inline-flex;align-items:center;gap:6px;min-width:176px;height:30px;padding:0 10px;border:0;border-radius:8px;background:var(--sage-raised);color:var(--sage-muted)}
.wf-search-s3 input{flex:1;min-width:0;border:0;background:transparent;color:var(--sage-ink);font-family:inherit;font-size:var(--sage-fs-sm);outline:none}
.wf-search-s3 input::placeholder{color:var(--sage-muted)}
.wf-billing-switcher{display:inline-flex;align-items:center;height:30px;padding:0 10px;border:0;border-radius:8px;background:transparent;color:var(--sage-ink);font-family:inherit;font-size:var(--sage-fs-xs);font-weight:500;cursor:pointer;white-space:nowrap}
.wf-billing-switcher:hover{background:var(--sage-raised)}
.wf-ready-pill{display:inline-flex;align-items:center;height:26px;padding:0 10px;border-radius:999px;background:var(--sage-raised);white-space:nowrap}
.wf-refresh-icon{width:28px;height:28px;min-width:28px;min-height:28px;display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:6px;background:transparent;color:var(--sage-muted);cursor:pointer}
.wf-refresh-icon:hover:not(:disabled){background:var(--sage-raised);color:var(--sage-ink)}
.wf-topbar-layer2,.ext-topbar-layer2{display:flex;align-items:center;gap:12px;min-height:38px;max-height:38px;padding:0;box-sizing:border-box;min-width:0}
.wf-sliding-pill,.ext-sliding-pill{display:inline-flex;align-items:center;gap:2px;padding:2px;border:0;border-radius:999px;background:var(--sage-raised);flex:none}
.wf-sliding-pill .sg-segmented-item,.ext-sliding-pill .sg-segmented-item{height:28px;min-height:28px;padding:0 10px;border:0;border-radius:999px;background:transparent;color:var(--sage-muted);font-size:var(--sage-fs-xs);font-weight:500;cursor:pointer;white-space:nowrap}
.wf-sliding-pill .sg-segmented-item.is-active,.ext-sliding-pill .sg-segmented-item.active{background:var(--sage-surface);color:var(--sage-ink);font-weight:600}
.wf-topbar-layer2 .wf-scenario-chips{flex:1;min-width:0;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none}
.wf-topbar-layer2 .wf-scenario-chips::-webkit-scrollbar{display:none}
.wf-topbar-layer2 .wf-chip{flex:none;white-space:nowrap;border:0;background:transparent}
.wf-topbar-layer2 .wf-chip.is-active{background:var(--sage-ink);color:var(--sage-surface)}
.wf-secondary-filters{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding-top:4px}
.ext-atelier-header .extensions-install-row{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:38px;max-height:38px;padding:0;margin:0;border:0;flex-wrap:nowrap}
.ext-atelier-header .extensions-install-tools{display:inline-flex;align-items:center;gap:8px;flex:none}
.ext-atelier-header .extensions-install-tools input{height:28px;min-height:28px;padding:0 10px;border:0;border-radius:8px;background:var(--sage-raised)}
.market-heading-row{display:flex;align-items:baseline;gap:10px;margin:4px 0 2px;min-width:0}
.market-heading-row h1{margin:0;font-size:var(--sage-fs-section);line-height:1.25;white-space:nowrap}
.market-kind{color:var(--sage-tag-text)}
.market-inline-subtitle{margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.market-section-head{display:flex;align-items:center;gap:8px}
.connector-state-dots{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;padding:4px 0}
.connector-revoke-row{display:flex;justify-content:flex-start;padding-top:12px;border-top:1px solid var(--sage-divider-hairline)}
.connector-revoke-btn{color:var(--sage-danger)}
.connector-revoke-backdrop{z-index:var(--z-modal)}
.connector-revoke-dialog{width:min(460px,calc(100vw - 32px));z-index:var(--z-modal)}
.connector-revoke-dialog [data-role="confirm"]{background:var(--sage-danger);border-color:var(--sage-danger);color:var(--sage-seal-ink)}
.connector-revoke-dialog [data-role="confirm"]:hover:not(:disabled){background:color-mix(in oklab,var(--sage-danger) 88%,var(--sage-ink));border-color:color-mix(in oklab,var(--sage-danger) 88%,var(--sage-ink));color:var(--sage-seal-ink)}
.preset-skill-seals-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 0}
.preset-skill-seals{display:inline-flex;align-items:center;gap:4px}
.preset-skill-seals .expert-mineral-seal{width:24px;height:24px;border-radius:8px;object-fit:cover;flex:none}
.review-expert{display:inline-flex;align-items:center;gap:6px}
.review-expert .expert-mineral-seal{width:24px;height:24px;border-radius:8px;object-fit:cover;flex:none}
@media (max-width:960px){.wf-card-grid{grid-template-columns:1fr}.ext-topbar-subtitle,.market-inline-subtitle{display:none}}
}
`
