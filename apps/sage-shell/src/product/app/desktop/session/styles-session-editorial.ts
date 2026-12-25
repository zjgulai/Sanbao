export const SAGE_SESSION_EDITORIAL_CSS: string = [
  `.sage-desktop .sage-action-dock { background: var(--sage-surface); background: color-mix(in oklab, var(--sage-surface) 88%, transparent); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border: 1px solid var(--sage-border); border-left-width: 3px; border-left-style: solid; border-left-color: var(--sage-warning); border-radius: 14px; }`,
  `.sage-desktop {
.sage-action-dock[data-tone="brand"] { border-left-color: var(--sage-brand); }
.sage-action-dock[data-tone="danger"] { border-left-color: var(--sage-danger); }
.session-step-row { flex-wrap: wrap; align-items: baseline; gap: 4px 8px; }
.reply-more-wrap { position: relative; }
.reply-more-menu { bottom: calc(100% + 6px); top: auto; width: max-content; min-width: 216px; max-width: min(320px, calc(100vw - 32px)); max-height: min(320px, 50vh); overflow-y: auto; }
.reply-more-menu button { display: flex; align-items: center; justify-content: space-between; gap: 12px; white-space: nowrap; }
.model-selector-menu { max-height: min(360px, 60vh); overflow-y: auto; }
.sage-tech-detail-flat { border: 0; padding: 0; background: transparent; }
.sage-tech-detail-flat > summary { display: inline-flex; align-items: center; gap: 8px; list-style: none; cursor: pointer; }
.sage-tech-detail-flat > summary::-webkit-details-marker { display: none; }
.sage-tech-detail-flat > summary svg { transition: transform var(--sage-motion); flex-shrink: 0; }
.sage-tech-detail-flat[open] > summary svg { transform: rotate(90deg); }
.sage-tech-detail-list { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; padding-left: 8px; border-left: 2px solid var(--sage-divider-hairline); }
.reply-body .md-code-block pre { margin: 0; border: 0; border-radius: 0; background: transparent; }
.model-binding { display: inline-flex; align-items: center; }
.sage-tech-section { border: 0; padding: 0; background: transparent; }
.sage-tech-section > summary { display: flex; align-items: center; justify-content: space-between; gap: 8px; list-style: none; cursor: pointer; font-weight: 500; color: var(--sage-ink); padding: 8px 8px; border-radius: 6px; }
.sage-tech-section > summary::-webkit-details-marker { display: none; }
.sage-tech-section > summary::after { content: ""; width: 6px; height: 6px; border-right: 1.5px solid var(--sage-muted); border-bottom: 1.5px solid var(--sage-muted); transform: rotate(-45deg); transition: transform var(--sage-motion); flex-shrink: 0; }
.sage-tech-section[open] > summary::after { transform: rotate(45deg); }
.sage-tech-section > summary:hover { background: var(--sage-raised); }
.sage-plan-card { gap: 12px; }
.sage-plan-item { display: flex; flex-direction: column; gap: 8px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); border: 1px solid var(--sage-divider-hairline); }
.sage-plan-steps { margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-plan-step { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-plan-step-no { font-size: var(--sage-fs-sm); color: var(--sage-faint); font-variant-numeric: tabular-nums; flex: none; }
.sage-plan-step-title { flex: 1 1 180px; min-width: 0; overflow-wrap: anywhere; }
.sage-plan-step-actions { display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.sage-plan-add-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding-top: 4px; }
.sage-plan-add-row .sg-field { flex: 1; min-width: 180px; }
.sage-plan-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-plan-footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding-top: 8px; border-top: 1px solid var(--sage-divider-hairline); }
.sage-plan-footer-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-plan-confirm { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; border-top: 1px solid var(--sage-divider-hairline); }
.delivery-history-fold { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.delivery-history-fold > summary { cursor: pointer; font-weight: 500; color: var(--sage-ink); }
.archive-anchors, .session-trajectory-export { padding-top: 8px; border-top: 1px solid var(--sage-divider-hairline); }
.business-action-group { display: flex; flex-direction: column; gap: 8px; }
.business-action-seam-note { font-size: var(--sage-fs-xs); color: var(--sage-faint); }
.business-action-row { display: flex; align-items: flex-start; flex-wrap: wrap; gap: 8px; }
.business-action-slot { display: inline-flex; flex-direction: column; gap: 4px; min-width: 0; }
.business-action-button { display: inline-flex; align-items: center; justify-content: center; min-height: 32px; padding: 0 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-raised); color: var(--sage-faint); font-size: var(--sage-fs-body-sm); cursor: not-allowed; }
.business-action-disabled { background: var(--sage-raised); color: var(--sage-faint); }
.business-action-hint { font-size: var(--sage-fs-xs); line-height: 1.4; color: var(--sage-faint); max-width: 240px; }
.md-link-blocked { color: var(--sage-muted); text-decoration: none; cursor: not-allowed; }
.tool-result-fallback { display: flex; flex-direction: column; gap: 4px; }
.commerce-diagnostics-card { display: flex; flex-direction: column; gap: 12px; }
.commerce-diagnostics-head { align-items: baseline; }
.commerce-diagnostics-status { font-size: var(--sage-fs-sm); color: var(--sage-warning); }
.commerce-diagnostics-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.commerce-metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); }
.commerce-metric { display: flex; flex-direction: column; gap: 4px; min-width: 0; padding: 4px 16px; border-left: 1px solid var(--sage-divider-hairline); }
.commerce-metric:first-child { border-left: 0; padding-left: 0; }
.commerce-metric-label { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.commerce-metric-value { font-size: var(--sage-fs-display); line-height: 1.15; color: var(--sage-ink); font-variant-numeric: tabular-nums; }
.commerce-metric-missing { color: var(--sage-muted); }
.commerce-metric-meta { font-size: var(--sage-fs-sm); color: var(--sage-faint); font-variant-numeric: tabular-nums; }
.commerce-derived { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--sage-divider-hairline); border-left: 3px solid var(--sage-warning); background: var(--sage-raised); border-radius: 0 0 6px 6px; }
.commerce-derived-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.commerce-derived-badge { font-size: var(--sage-fs-sm); color: var(--sage-warning); }
.commerce-derived-note { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.commerce-derived-list { margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 4px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.commerce-derived-empty { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-faint); }
}`,
  `@media (max-width: 920px) { .sage-desktop .commerce-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 12px; } .sage-desktop .commerce-metric:nth-child(odd) { border-left: 0; padding-left: 0; } }`,
  `.sage-desktop {
.market-insights-card { display: flex; flex-direction: column; gap: 12px; }
.market-insights-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.market-insights-hint { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.market-insights-layout { display: grid; grid-template-columns: minmax(0, 1fr) 280px; gap: 16px; align-items: start; }
.market-insights-list { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.market-insight-item { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border-tertiary); border-left: 2px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.market-insight-item[data-tone="success"] { border-left-color: var(--sage-success); }
.market-insight-item[data-tone="warning"] { border-left-color: var(--sage-warning); }
.market-insight-item[data-tone="danger"] { border-left-color: var(--sage-danger); }
.market-insight-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.market-evidence-badge { display: inline-flex; align-items: center; min-height: 20px; padding: 0 8px; border-radius: 999px; font-size: var(--sage-fs-sm); background: var(--sage-raised); color: var(--sage-ink); }
.market-evidence-badge[data-tone="success"] { color: var(--sage-success); }
.market-evidence-badge[data-tone="warning"] { color: var(--sage-warning); }
.market-evidence-badge[data-tone="danger"] { color: var(--sage-danger); }
.market-insight-claim { margin: 0; font-size: var(--sage-fs-section); line-height: 1.35; color: var(--sage-ink); }
.market-insight-speculative { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-warning); }
.market-conflict { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0; border-top: 1px solid var(--sage-border-tertiary); padding-top: 8px; }
.market-conflict-side { font-size: var(--sage-fs-body-sm); color: var(--sage-muted); padding-right: 12px; }
.market-conflict-side + .market-conflict-side { border-left: 1px solid var(--sage-border-tertiary); padding-left: 12px; padding-right: 0; }
.market-conflict-missing { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-faint); }
.market-ref-empty { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.market-ref-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.market-ref-chip { display: inline-flex; align-items: center; min-height: 24px; padding: 0 8px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-canvas); color: var(--sage-muted); font-size: var(--sage-fs-sm); cursor: pointer; }
.market-ref-chip:hover { background: var(--sage-raised); color: var(--sage-ink); }
.market-ref-outside { color: var(--sage-faint); cursor: pointer; }
.market-ref-panel { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding-left: 16px; border-left: 1px solid var(--sage-border-tertiary); }
.market-ref-panel-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding-bottom: 8px; border-bottom: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.market-ref-panel-count { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.market-ref-card { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-left: 2px solid transparent; border-radius: 6px; background: var(--sage-surface); }
.market-ref-card[data-active="true"] { background: var(--sage-raised); border-left-color: var(--sage-warning); }
.market-ref-card-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.market-ref-ordinal { font-size: var(--sage-fs-sm); color: var(--sage-ink); font-variant-numeric: tabular-nums; }
.market-ref-doc { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.market-ref-outside-badge { font-size: var(--sage-fs-xs); color: var(--sage-warning); }
.market-ref-lines { font-size: var(--sage-fs-xs); color: var(--sage-faint); font-variant-numeric: tabular-nums; }
.market-ref-excerpt { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-ink); }
}`,
  `@media (max-width: 800px) { .sage-desktop .market-insights-layout { grid-template-columns: minmax(0, 1fr); } .sage-desktop .market-ref-panel { border-left: 0; padding-left: 0; border-top: 1px solid var(--sage-border-tertiary); padding-top: 12px; } }`,
  `.sage-desktop {
.content-review-card { display: flex; flex-direction: column; gap: 12px; }
.content-review-meta { display: flex; align-items: baseline; flex-wrap: wrap; gap: 12px; padding-bottom: 8px; border-bottom: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-sm); color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.content-review-risk { color: var(--sage-ink); }
.content-review-risk-clear { color: var(--sage-success); }
.content-review-risk-clear::before { content: ""; display: inline-block; width: 6px; height: 6px; margin-right: 6px; border-radius: 999px; background: var(--sage-success); }
.content-review-baseline { color: var(--sage-faint); }
.content-review-body { display: flex; flex-direction: column; gap: 8px; }
.content-review-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.content-review-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-warning); }
.content-review-empty { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-faint); }
.content-review-proposals { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; }
.content-review-proposal { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border: 1px solid var(--sage-divider-hairline); border-radius: 6px; background: var(--sage-raised); }
.content-review-location { display: flex; flex-wrap: wrap; gap: 8px; font-size: var(--sage-fs-xs); color: var(--sage-faint); font-variant-numeric: tabular-nums; }
.content-review-quote { margin: 0; padding: 4px 8px; border-left: 2px solid var(--sage-border); font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.content-review-replacement { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.content-review-citation { margin: 0; font-size: var(--sage-fs-xs); color: var(--sage-faint); }
.content-review-preview { margin: 4px 0 0; max-height: 240px; overflow: auto; padding: 8px 12px; border: 1px solid var(--sage-divider-hairline); border-radius: 6px; background: var(--sage-surface); font-size: var(--sage-fs-sm); color: var(--sage-ink); white-space: pre-wrap; }
.content-review-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.knowledge-coverage { display: flex; flex-direction: column; gap: 8px; border-left: 2px solid var(--sage-divider-hairline); padding-left: 8px; }
.knowledge-coverage-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.knowledge-coverage-title { font-size: var(--sage-fs-sm); color: var(--sage-ink); font-variant-numeric: tabular-nums; }
.knowledge-coverage-note { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.knowledge-query-empty { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.knowledge-coverage-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0; }
.knowledge-query { display: flex; flex-direction: column; gap: 4px; min-width: 0; padding: 4px 12px; border-left: 1px solid var(--sage-border-tertiary); }
.knowledge-query:first-child { border-left: 0; padding-left: 0; }
.knowledge-query-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.knowledge-query-label { font-size: var(--sage-fs-sm); color: var(--sage-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.knowledge-query-state { font-size: var(--sage-fs-xs); color: var(--sage-muted); white-space: nowrap; }
.knowledge-query-state[data-tone="success"] { color: var(--sage-success); }
.knowledge-query-state[data-tone="warning"] { color: var(--sage-warning); }
.knowledge-query-state[data-tone="danger"] { color: var(--sage-danger); }
.knowledge-query-detail { font-size: var(--sage-fs-sm); color: var(--sage-faint); font-variant-numeric: tabular-nums; }
.knowledge-coverage-sources { display: flex; align-items: baseline; gap: 16px; flex-wrap: wrap; padding-top: 8px; border-top: 1px solid var(--sage-border-tertiary); }
.knowledge-source-group { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.knowledge-source-label { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.knowledge-source { font-size: var(--sage-fs-sm); color: var(--sage-ink); }
.knowledge-source[data-source-kind="verified_local"] { color: var(--sage-success); }
.knowledge-source-link { padding: 0; border: 0; background: transparent; color: var(--sage-muted); cursor: pointer; }
.knowledge-source-empty { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.knowledge-skills { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; padding-top: 8px; border-top: 1px solid var(--sage-border-tertiary); }
.knowledge-skills-label { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.knowledge-skill { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.knowledge-skill[data-tone="success"] { color: var(--sage-success); }
.knowledge-skill[data-tone="neutral"] { color: var(--sage-ink); }
.session-offline-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 8px; padding: 10px 12px; border: 1px solid var(--sage-border-tertiary); border-left: 3px solid var(--sage-danger); border-radius: 6px; background: var(--sage-raised); font-size: var(--sage-fs-sm); color: var(--sage-ink); }
.session-offline-banner-copy { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; flex: 1; min-width: 0; }
.session-offline-reconnect { flex: none; }
.session-offline-draft { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.session-offline-draft-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.session-offline-draft-body { padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); font-size: var(--sage-fs-body-sm); color: var(--sage-ink); white-space: pre-wrap; }
.sg-approval-single-write { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.approval-knowledge-scope { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding-top: 8px; border-top: 1px solid var(--sage-border-tertiary); }
.approval-knowledge-default { font-size: var(--sage-fs-xs); color: var(--sage-faint); }
}`,
  `@media (max-width: 920px) { .sage-desktop .knowledge-coverage-grid { grid-template-columns: minmax(0, 1fr); row-gap: 8px; } .sage-desktop .knowledge-query { border-left: 0; padding-left: 0; } }`,
  `@media (max-width: 800px) { .sage-desktop .sage-action-dock { padding: 12px 16px; } .sage-desktop .approval-summary-lines .control-note { grid-template-columns: minmax(0, 1fr); gap: 4px; } .sage-desktop .sage-action-dock .control-actions { flex-wrap: wrap; gap: 8px; } .sage-desktop .session-parallel-subruns { gap: 8px; } .sage-desktop .business-action-row { flex-direction: column; align-items: stretch; gap: 8px; } .sage-desktop .business-action-slot { width: 100%; } .sage-desktop .business-action-hint { max-width: none; } .sage-desktop .content-review-head { flex-direction: column; align-items: flex-start; gap: 8px; } .sage-desktop .content-review-actions, .sage-desktop .review-finding-actions { flex-wrap: wrap; gap: 8px; } }`,
].join('\n')
