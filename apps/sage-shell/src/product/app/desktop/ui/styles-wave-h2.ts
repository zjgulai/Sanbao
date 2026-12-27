/** Wave H2 (ADR-0691): Craft 2.7 styles for Layer 2/3 collaboration views, purified cards, and responsive 800px/x-large guards.
 *
 * Strictly uses `var(--sage-*)` and `var(--sage-fs-*)` tokens with zero bare px font-sizes,
 * zero gradients, zero opacity-based disabled states, and zero box-in-box borders.
 */
export const SAGE_WAVE_H2_CSS: string = [
  /* ─── Session Sentiment Workflow Card (A05c / A08e) ─────────────────────────────────────────── */
  `.sage-desktop {
:is(.sage-storefront-publish-btn,.sage-self-heal-recheck-btn){border:1px solid var(--sage-action);background:var(--sage-action);color:var(--sage-action-text)}
:is(.sage-sentiment-session-card,.sage-idempotency-lock,.sage-business-canvas-storefront-pane,.sage-storefront-violation,.sage-keyboard-approval-dock,.sage-effective-toolset-inspector){display:flex;flex-direction:column;background:var(--sage-surface)}
:is(.inbox-triage-row,.sage-storefront-checks,.sage-storefront-violation,.sage-storefront-publish-btn,.sage-kbd-dock-summary,.sage-kbd-dock-reject-input,.sage-toolset-title,.sage-toolset-empty,.sage-toolset-item,.sage-self-heal-summary,.sage-self-heal-steps,.sage-self-heal-recheck-btn){font-size:var(--sage-fs-body-sm)}
:is(.sage-session-mode-switch,.sage-storefront-checklist,.sage-kbd-dock-diffs,.sage-toolset-item){background:var(--sage-raised);border-radius:10px}
:is(.sage-storefront-chip,.sage-storefront-verdict,.sage-kbd-dock-pill,.sage-toolset-pruned-badge,.sage-toolset-pill,.sage-self-heal-badge){border-radius:999px;padding:4px 10px}
:is(.sage-sentiment-session-card,.sage-business-canvas-frame-wrap,.sage-business-canvas-storefront-pane,.sage-keyboard-approval-dock){border:1px solid var(--sage-border);border-radius:14px}
:is(.sage-sentiment-step-head,.sage-sentiment-quote-summary,.sage-sentiment-compliance-bar){align-items:center;justify-content:space-between;flex-wrap:wrap}
.sage-sentiment-session-card{padding:16px;gap:12px}
.sage-sentiment-title-group { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.sage-sentiment-quote-body, .sage-sentiment-result-body { display: flex; flex-direction: column; gap: 12px; }
.sage-sentiment-step-head{display:flex;gap:8px}
.sage-sentiment-controls-row{align-items:center}
.sage-sentiment-metric-num { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); font-weight: 500; font-variant-numeric: tabular-nums; }
.sage-sentiment-quote-summary{display:flex;gap:12px}
.sage-sentiment-deliverable-copy { flex: 1 1 220px; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.sage-sentiment-deliverable-copy small { color: var(--sage-muted); font-size: var(--sage-fs-sm); overflow-wrap: anywhere; }
.sage-sentiment-compliance-bar{display:flex;gap:12px;padding:10px 12px;border-left:2px solid var(--sage-warning);background:var(--sage-raised)}
}`,

  /* ─── Session Mode Switcher (21 DAG) & Sub-run Duration (A07d) ──────────────────────────────── */
  `.sage-desktop {
.sage-subrun-duration { font-size: var(--sage-fs-xs); color: var(--sage-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.sage-session-mode-switch{display:inline-flex;align-items:center;gap:4px;padding:4px;border:1px solid var(--sage-border);flex-shrink:0}
.sage-session-mode-tab { padding: 4px 10px; border-radius: 6px; font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-muted); white-space: nowrap; }
.sage-session-mode-tab[aria-selected="true"] { background: var(--sage-surface); color: var(--sage-ink); }
}`,

  /* ─── Offline Countdown & Idempotency Lock (A12) ────────────────────────────────────────────── */
  `.sage-desktop {
.sage-offline-countdown { font-size: var(--sage-fs-sm); color: var(--sage-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.sage-idempotency-lock{border:1px solid var(--sage-border);border-left:3px solid var(--sage-warning);border-radius:10px;padding:12px 16px;gap:8px;margin-bottom:12px}
.sage-idempotency-diff-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.sage-idempotency-diff-list > li { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding-top: 6px; border-top: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-sm); color: var(--sage-muted); font-variant-numeric: tabular-nums; }
}`,

  /* ─── Layer 3: Undo Stack Meta, Inbox Triage Summary, 400px Docked Channels Backdrop ─────────── */
  `.sage-desktop {
.inbox-triage-summary{gap:8px;padding:12px;border-left:2px solid var(--sage-brand);background:var(--sage-raised)}
.inbox-triage-row{align-items:baseline;color:var(--sage-ink)}
.inbox-triage-suggestion { margin: 0; }
.inbox-triage-impact-bar{align-items:center;font-size:var(--sage-fs-xs)}
.inbox-triage-impact-side { padding: 4px 8px; border-radius: 6px; font-weight: 500; }
.inbox-triage-impact-side[data-impact="positive"] { background: var(--sage-success-soft); color: var(--sage-success); }
.inbox-triage-impact-side[data-impact="boundary"] { background: var(--sage-surface); color: var(--sage-muted); }
.inbox-channel-divider { border: 0; border-top: 1px solid var(--sage-divider-hairline); margin: 4px 0; }
.sg-dialog-backdrop:has(> .inbox-channels-drawer) { justify-content: flex-end; align-items: stretch; padding: 0; }
}`,
  `:root .sage-desktop .sg-dialog.inbox-channels-drawer, :root[data-sage-style] .sage-desktop .sg-dialog.inbox-channels-drawer { border-radius: 0; box-shadow: none; }`,

  /* ─── Purified BusinessCanvasStorefrontPane ────────────────────────────────────────────────── */
  `.sage-desktop {
.sage-business-canvas-frame-wrap{overflow:hidden;background:var(--sage-surface)}
.sage-business-canvas-iframe { width: 100%; border: 0; display: block; background: var(--sage-canvas); }
.sage-business-canvas-storefront-pane{padding:16px;gap:14px}
.sage-storefront-head{justify-content:space-between;gap:10px}
.sage-storefront-title-group{gap:8px;min-width:0}
.sage-storefront-title { font-size: var(--sage-fs-section); color: var(--sage-ink); }
.sage-storefront-chip{background:var(--sage-raised);color:var(--sage-ink);font-size:var(--sage-fs-sm);font-variant-numeric:tabular-nums}
.sage-storefront-verdict{font-size:var(--sage-fs-sm);font-variant-numeric:tabular-nums;background:var(--sage-danger-soft);color:var(--sage-danger)}
.sage-storefront-checklist{padding:12px 14px;gap:8px}
.sage-storefront-checks{display:flex;gap:12px;flex-wrap:wrap}
.sage-storefront-check { color: var(--sage-danger); }
.sage-storefront-check[data-passed="true"] { color: var(--sage-success); }
.sage-storefront-violations{list-style:none;margin:4px 0 0;padding:0;gap:6px}
.sage-storefront-violation{border-radius:10px;padding:8px 10px;gap:4px}
.sage-storefront-violation-head{justify-content:space-between}
.sage-storefront-violation-title { color: var(--sage-danger); }
.sage-storefront-violation-mark { background: var(--sage-danger-soft); color: var(--sage-danger); border-radius: 6px; padding: 4px 6px; font-size: var(--sage-fs-sm); }
.sage-storefront-footer{justify-content:space-between;gap:12px}
.sage-storefront-actions{gap:10px}
.sage-storefront-publish-btn{border-radius:10px;padding:8px 16px;cursor:pointer}
}`,
  `.sage-desktop .sage-storefront-publish-btn:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); border-color: var(--sage-border); cursor: not-allowed; }`,
  `.sage-desktop {
.sage-storefront-preview-note { font-size: var(--sage-fs-sm); color: var(--sage-success); }
.sage-storefront-detail-summary{cursor:pointer}
}`,

  /* ─── Purified KeyboardApprovalDock ────────────────────────────────────────────────────────── */
  `.sage-desktop {
.sage-keyboard-approval-dock{padding:14px 16px;gap:10px}
.sage-kbd-dock-pills { display: flex; gap: 6px; flex-wrap: wrap; }
.sage-kbd-dock-pill{font-size:var(--sage-fs-sm)}
.sage-kbd-dock-pill[data-pill="destructive-lock"] { background: var(--sage-warning-soft); color: var(--sage-warning); }
.sage-kbd-dock-pill[data-pill="taint-lock"] { background: var(--sage-danger-soft); color: var(--sage-danger); }
.sage-kbd-dock-diffs{padding:10px 12px}
.sage-kbd-dock-diff-list{list-style:none;margin:10px 0 0;padding:0;gap:6px}
.sage-kbd-dock-diff-row{gap:12px;font-size:var(--sage-fs-body-sm);font-variant-numeric:tabular-nums}
.sage-kbd-dock-diff-val { color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.sage-kbd-dock-reject-row, .sage-kbd-dock-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.sage-kbd-dock-reject-input{flex:1 1 200px;padding:6px 10px;border-radius:6px;border:1px solid var(--sage-field-border);background:var(--sage-surface);color:var(--sage-ink)}
.sage-kbd-dock-reject-input:disabled { background: var(--sage-raised); color: var(--sage-faint); }
.sage-kbd-dock-btn { border-radius: 10px; padding: 6px 12px; font-size: var(--sage-fs-body-sm); border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); cursor: pointer; font-variant-numeric: tabular-nums; }
.sage-kbd-dock-btn[data-tone="primary"] { background: var(--sage-action); color: var(--sage-action-text); border-color: var(--sage-action); }
.sage-kbd-dock-btn[data-tone="danger"] { background: var(--sage-danger-soft); color: var(--sage-danger); border-color: var(--sage-border); }
}`,

  /* ─── Purified EffectiveToolsetInspector ───────────────────────────────────────────────────── */
  `.sage-desktop {
.sage-effective-toolset-inspector{border:1px solid var(--sage-border);border-radius:14px;padding:12px 14px;gap:10px}
.sage-effective-toolset-inspector[data-variant="footer-pill"] { border-radius: 10px; }
.sage-idempotency-diff-list > li strong,.sage-kbd-dock-diff-label,.sage-kbd-dock-diff-val strong,.sage-toolset-title{color:var(--sage-ink)}
.sage-toolset-pruned-badge{background:var(--sage-raised);color:var(--sage-muted);font-size:var(--sage-fs-sm);font-variant-numeric:tabular-nums}
.sage-storefront-sha,.sage-toolset-metrics,.sage-toolset-pill{font-size:var(--sage-fs-sm);font-variant-numeric:tabular-nums}
.sage-toolset-pill[data-tone="neutral"] { background: var(--sage-raised); color: var(--sage-ink); }
.sage-storefront-verdict[data-verdict-badge="PASS"],.sage-toolset-pill[data-tone="success"]{background:var(--sage-success-soft);color:var(--sage-success)}
.sage-toolset-pill[data-tone="warning"] { background: var(--sage-warning-soft); color: var(--sage-warning); }
.sage-toolset-list{list-style:none;margin:0;padding:0;gap:6px}
.sage-toolset-item{gap:10px;padding:6px 10px;flex-wrap:wrap}
.sage-toolset-item-meta{gap:4px;min-width:0}
.ws-undo-meta,.sage-toolset-item-name{overflow-wrap:anywhere}
.sage-toolset-item-right{display:flex;align-items:center;gap:8px}
.sage-toolset-item-tokens { color: var(--sage-muted); font-size: var(--sage-fs-sm); font-variant-numeric: tabular-nums; }
}`,

  /* ─── Purified ConnectorSelfHealCard & StandaloneMatterClipperWindow ────────────────────────── */
  `.sage-desktop {
.sage-connector-self-heal-card{border-radius:14px;padding:12px 14px;gap:8px}
.sage-kbd-dock-head,.sage-toolset-head,.sage-self-heal-head{gap:8px;flex-wrap:wrap}
.sage-self-heal-badge{background:var(--sage-warning-soft);color:var(--sage-warning);font-size:var(--sage-fs-sm)}
.sage-kbd-dock-summary,.sage-toolset-empty,.sage-self-heal-summary{margin:0;color:var(--sage-muted)}
.sage-self-heal-steps{margin:4px 0 4px 18px;padding:0;color:var(--sage-ink);gap:4px}
.sage-self-heal-actions{gap:10px;flex-wrap:wrap}
.sage-self-heal-recheck-btn{border-radius:10px;padding:6px 12px;cursor:pointer}
.sage-kbd-dock-btn:disabled,.sage-self-heal-recheck-btn:disabled{background:var(--sage-disabled);color:var(--sage-disabled-text);border-color:var(--sage-border);cursor:not-allowed}
.sage-self-heal-detail-summary{cursor:pointer}
.sage-self-heal-detail-code { font-size: var(--sage-fs-sm); }
.sage-clipper-standalone { padding: 14px; }
.sage-clipper-field{display:grid;gap:6px;margin-bottom:12px}
.sage-clipper-textarea{width:100%;min-height:90px;padding:8px;border-radius:6px;color:var(--sage-ink);font:inherit;resize:vertical}
.sage-clipper-input{width:100%;padding:6px 8px;border-radius:6px;color:var(--sage-ink);font:inherit}
}`,

  /* ─── 800px Collapsed Icon Rail & x-large Zero-Overflow Responsive Hardening ───────────────── */
  `@media (max-width: 860px) { .sage-desktop .product-sidebar:not(.mobile-expanded) { width: 52px; overflow: hidden; } .sage-desktop .product-sidebar:not(.mobile-expanded) .sidebar-row > span:not(.sidebar-badge) { display: none; } }`,
  `.sage-desktop .session-header, .sage-desktop .sg-page-header-actions, .sage-desktop .composer-toolbar { flex-wrap: wrap; min-width: 0; }`,
].join('\n')
