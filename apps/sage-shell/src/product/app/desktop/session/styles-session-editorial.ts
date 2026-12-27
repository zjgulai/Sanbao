export const SAGE_SESSION_EDITORIAL_CSS: string = [
  `.sage-desktop .sage-action-dock { border-radius: 14px; }`,
  `.sage-desktop {.market-ref-panel,.knowledge-query{border-left:1px solid var(--sage-border-tertiary);min-width:0}.sage-tech-detail-list,.knowledge-coverage{border-left:2px solid var(--sage-divider-hairline);padding-left:8px}.commerce-derived-head,.market-ref-panel-head,.knowledge-coverage-head,.knowledge-source-group,.knowledge-skills{align-items:baseline;gap:8px;display:flex}.sage-plan-item,.session-offline-banner,.session-offline-draft-body{background:var(--sage-raised);border-radius:6px}.sage-plan-footer,.sage-plan-confirm{border-top:1px solid var(--sage-divider-hairline);padding-top:8px}
.sage-action-dock[data-tone="brand"]{border-left-color:var(--sage-brand)}
.session-step-row{flex-wrap:wrap;align-items:baseline;gap:4px 8px}
.reply-more-menu{bottom:calc(100% + 6px);top:auto;width:max-content;min-width:216px;max-width:min(320px,calc(100vw - 32px));max-height:min(320px,50vh);overflow-y:auto}
.reply-more-menu button{display:flex;align-items:center;justify-content:space-between;gap:12px;white-space:nowrap}
.sage-tech-detail-flat,.sage-tech-section{background:transparent;border:0;padding:0}
.sage-tech-detail-flat > summary{display:inline-flex;align-items:center;gap:8px;list-style:none;cursor:pointer}
.sage-tech-detail-flat > summary::-webkit-details-marker{display:none}
.sage-tech-detail-flat > summary svg{transition:transform var(--sage-motion);flex-shrink:0}
.sage-tech-detail-flat[open] > summary svg{transform:rotate(90deg)}
.sage-tech-detail-list{gap:8px;margin-top:8px}
.reply-body .md-code-block pre{margin:0;border:0;border-radius:0;background:transparent}
.sage-tech-section > summary{display:flex;align-items:center;justify-content:space-between;gap:8px;list-style:none;cursor:pointer;font-weight:500;color:var(--sage-ink);padding:8px;border-radius:6px}
.sage-tech-section > summary::-webkit-details-marker{display:none}
.sage-tech-section > summary::after{content:"";width:6px;height:6px;border-right:1.5px solid var(--sage-muted);border-bottom:1.5px solid var(--sage-muted);transform:rotate(-45deg);transition:transform var(--sage-motion);flex-shrink:0}
.sage-tech-section[open] > summary::after{transform:rotate(45deg)}
.sage-tech-section > summary:hover{background:var(--sage-raised)}
.sage-plan-item{gap:8px;padding:8px 12px;border:1px solid var(--sage-divider-hairline)}
.sage-plan-steps{margin:0;padding-left:16px;gap:8px}
.sage-plan-step-no{font-size:var(--sage-fs-sm);color:var(--sage-faint);font-variant-numeric:tabular-nums;flex:none}
.sage-plan-step-title{flex:1 1 180px}
.sage-plan-step-actions{gap:4px;flex-wrap:wrap}
.sage-plan-add-row{gap:8px;padding-top:4px}
.sage-plan-add-row .sg-field{flex:1;min-width:180px}
.sage-plan-footer{justify-content:space-between;gap:8px}
.sage-plan-confirm{gap:8px}
.delivery-history-fold{font-size:var(--sage-fs-sm)}
.delivery-history-fold > summary{cursor:pointer;font-weight:500;color:var(--sage-ink)}
.archive-anchors,.session-trajectory-export{padding-top:8px;border-top:1px solid var(--sage-divider-hairline)}
.business-action-seam-note{font-size:var(--sage-fs-xs);color:var(--sage-faint)}
.business-action-row{display:flex;align-items:flex-start;flex-wrap:wrap;gap:8px}
.business-action-slot{display:inline-flex;flex-flow:column;gap:4px;min-width:0}
.business-action-button{display:inline-flex;align-items:center;justify-content:center;min-height:32px;padding:0 12px;border:1px solid var(--sage-border-tertiary);border-radius:6px;background:var(--sage-raised);color:var(--sage-faint);font-size:var(--sage-fs-body-sm);cursor:not-allowed}
.business-action-hint{font-size:var(--sage-fs-xs);line-height:1.4;color:var(--sage-faint);max-width:240px}
.md-link-blocked{text-decoration:none;cursor:not-allowed}
.commerce-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}
.commerce-metric{gap:4px;min-width:0;padding:4px 16px;border-left:1px solid var(--sage-divider-hairline)}
.commerce-metric:first-child{border-left:0;padding-left:0}
.commerce-metric-value{line-height:1.15;color:var(--sage-ink)}
.commerce-derived{gap:8px;padding:12px 16px;border-top:1px solid var(--sage-divider-hairline);border-left:3px solid var(--sage-warning);background:var(--sage-raised);border-radius:0 0 6px 6px}
.commerce-diagnostics-status,.commerce-derived-badge{font-size:var(--sage-fs-sm);color:var(--sage-warning)}
.commerce-derived-list{margin:0;padding-left:16px;gap:4px}
}`,
  `@media (max-width: 920px) { .sage-desktop .commerce-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 12px; } .sage-desktop .commerce-metric:nth-child(odd) { border-left: 0; padding-left: 0; } }`,
  `.sage-desktop {
.market-insights-head{align-items:baseline;justify-content:space-between}
.market-insights-layout{display:grid;grid-template-columns:minmax(0,1fr) 280px;gap:16px;align-items:start}
.market-insight-item{gap:8px;padding:12px 16px;border:1px solid var(--sage-border-tertiary);border-left:2px solid var(--sage-border);border-radius:10px;background:var(--sage-surface)}
.market-insight-item[data-tone="success"]{border-left-color:var(--sage-success)}
.market-insight-item[data-tone="warning"]{border-left-color:var(--sage-warning)}
.market-insight-item[data-tone="danger"]{border-left-color:var(--sage-danger)}
.market-evidence-badge{min-height:20px;padding:0 8px;border-radius:999px;font-size:var(--sage-fs-sm);background:var(--sage-raised);color:var(--sage-ink)}
.market-evidence-badge[data-tone="success"]{color:var(--sage-success)}
.market-evidence-badge[data-tone="warning"]{color:var(--sage-warning)}
.market-insight-claim{margin:0;font-size:var(--sage-fs-section);line-height:1.35;color:var(--sage-ink)}
.market-insight-speculative{margin:0;font-size:var(--sage-fs-body-sm);color:var(--sage-warning)}
.market-conflict{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0;border-top:1px solid var(--sage-border-tertiary);padding-top:8px}
.market-conflict-side{font-size:var(--sage-fs-body-sm);padding-right:12px}
.market-conflict-side + .market-conflict-side{border-left:1px solid var(--sage-border-tertiary);padding-left:12px;padding-right:0}
.commerce-derived-empty,.market-conflict-missing{margin:0;font-size:var(--sage-fs-body-sm);color:var(--sage-faint)}
.market-ref-chip{min-height:24px;padding:0 8px;border:1px solid var(--sage-border-tertiary);border-radius:6px;background:var(--sage-canvas);font-size:var(--sage-fs-sm);cursor:pointer}
.market-ref-chip:hover{background:var(--sage-raised);color:var(--sage-ink)}
.market-ref-outside{color:var(--sage-faint);cursor:pointer}
.market-ref-panel{gap:8px;padding-left:16px}
.market-ref-panel-head{justify-content:space-between;padding-bottom:8px;border-bottom:1px solid var(--sage-divider-hairline)}
.market-ref-card{gap:4px;padding:8px 12px;border:1px solid var(--sage-border-tertiary);border-left:2px solid transparent;border-radius:6px;background:var(--sage-surface)}
.commerce-diagnostics-head,.market-ref-card-head{align-items:baseline}
.market-ref-outside-badge{font-size:var(--sage-fs-xs);color:var(--sage-warning)}
.market-ref-lines,.usage-metric-val-pct{color:var(--sage-faint);font-size:var(--sage-fs-xs);font-variant-numeric:tabular-nums}
}`,
  `@media (max-width: 800px) { .sage-desktop .market-insights-layout { grid-template-columns: minmax(0, 1fr); } .sage-desktop .market-ref-panel { border-left: 0; padding-left: 0; border-top: 1px solid var(--sage-border-tertiary); padding-top: 12px; } }`,
  `.sage-desktop {.knowledge-coverage-sources,.knowledge-skills,.approval-knowledge-scope{border-top:1px solid var(--sage-border-tertiary);flex-wrap:wrap;padding-top:8px}
.content-review-card{display:flex;flex-flow:column;gap:12px}
.content-review-meta{display:flex;align-items:baseline;flex-wrap:wrap;gap:12px;padding-bottom:8px;border-bottom:1px solid var(--sage-divider-hairline);font-size:var(--sage-fs-sm);font-variant-numeric:tabular-nums}
.content-review-risk-clear::before{content:"";display:inline-block;width:6px;height:6px;margin-right:6px;border-radius:999px;background:var(--sage-success)}
.content-review-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.content-review-note{margin:0;font-size:var(--sage-fs-sm);color:var(--sage-warning)}
.content-review-empty{margin:0;font-size:var(--sage-fs-body-sm);color:var(--sage-faint)}
.content-review-proposals{margin:0;padding:0;list-style:none;display:flex;flex-flow:column;gap:8px}
.content-review-proposal{display:flex;flex-flow:column;gap:4px;padding:8px 12px;border:1px solid var(--sage-divider-hairline);border-radius:6px;background:var(--sage-raised)}
.content-review-location{display:flex;flex-wrap:wrap;gap:8px;font-size:var(--sage-fs-xs);color:var(--sage-faint);font-variant-numeric:tabular-nums}
.content-review-quote{margin:0;padding:4px 8px;border-left:2px solid var(--sage-border);font-size:var(--sage-fs-body-sm)}
.content-review-replacement{margin:0;font-size:var(--sage-fs-body-sm);color:var(--sage-ink)}
.content-review-citation{margin:0;font-size:var(--sage-fs-xs);color:var(--sage-faint)}
.content-review-preview{margin:4px 0 0;max-height:240px;overflow:auto;padding:8px 12px;border:1px solid var(--sage-divider-hairline);border-radius:6px;background:var(--sage-surface);font-size:var(--sage-fs-sm);color:var(--sage-ink);white-space:pre-wrap}
.content-review-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.knowledge-coverage{gap:8px}
.commerce-derived-head,.knowledge-coverage-head{justify-content:space-between;flex-wrap:wrap}
.market-ref-ordinal,.knowledge-coverage-title{font-size:var(--sage-fs-sm);color:var(--sage-ink);font-variant-numeric:tabular-nums}
.knowledge-coverage-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0}
.knowledge-query{display:flex;flex-flow:column;gap:4px;padding:4px 12px}
.knowledge-query:first-child{border-left:0;padding-left:0}
.knowledge-query-label,.artifact-trigger-title,.artifact-stage-title strong,.artifact-trigger-summary,.companion-browser-url,.artifact-stage-title :is(span,small),.mm-tool-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.knowledge-query-state{font-size:var(--sage-fs-xs);white-space:nowrap}
.knowledge-query-state[data-tone="success"]{color:var(--sage-success)}
.knowledge-query-state[data-tone="warning"]{color:var(--sage-warning)}
.market-evidence-badge[data-tone="danger"],.knowledge-query-state[data-tone="danger"]{color:var(--sage-danger)}
.commerce-metric-meta,.knowledge-query-detail{font-size:var(--sage-fs-sm);color:var(--sage-faint);font-variant-numeric:tabular-nums}
.knowledge-coverage-sources{display:flex;align-items:baseline;gap:16px}
.knowledge-source{font-size:var(--sage-fs-sm);color:var(--sage-ink)}
.knowledge-source[data-source-kind="verified_local"]{color:var(--sage-success)}
.knowledge-source-link{padding:0;border:0;background:transparent;cursor:pointer}
.knowledge-skill{font-size:var(--sage-fs-sm)}
.knowledge-skill[data-tone="success"]{color:var(--sage-success)}
.knowledge-skill[data-tone="neutral"]{color:var(--sage-ink)}
.session-offline-banner{gap:12px;flex-wrap:wrap;margin-bottom:8px;padding:10px 12px;border:1px solid var(--sage-border-tertiary);border-left:3px solid var(--sage-danger)}
.session-offline-banner-copy{display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:1;min-width:0}
.session-offline-draft{gap:6px;margin-bottom:12px;padding:12px;border:1px solid var(--sage-border);border-radius:10px;background:var(--sage-surface)}
.session-offline-draft-body{padding:8px 12px;white-space:pre-wrap}
}`,
  `@media (max-width: 920px) { .sage-desktop .knowledge-coverage-grid { grid-template-columns: minmax(0, 1fr); row-gap: 8px; } .sage-desktop .knowledge-query { border-left: 0; padding-left: 0; } }`,
  `@media (max-width: 800px) { .sage-desktop { .approval-summary-lines .control-note { grid-template-columns: minmax(0, 1fr); gap: 4px; } .sage-action-dock .control-actions { flex-wrap: wrap; gap: 8px; } .session-parallel-subruns { gap: 8px; } .business-action-row { flex-flow:column; align-items: stretch; gap: 8px; } .business-action-slot { width: 100%; } .business-action-hint { max-width: none; } .content-review-head { flex-flow:column; align-items: flex-start; gap: 8px; } .content-review-actions, .review-finding-actions { flex-wrap: wrap; gap: 8px; } } }`,
].join('\n')
