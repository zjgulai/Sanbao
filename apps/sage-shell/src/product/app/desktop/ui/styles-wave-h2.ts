/** Wave H2 (ADR-0691): Craft 2.7 styles for Layer 2/3 collaboration views, purified cards, and responsive 800px/x-large guards.
 *
 * Strictly uses `var(--sage-*)` and `var(--sage-fs-*)` tokens with zero bare px font-sizes,
 * zero gradients, zero opacity-based disabled states, and zero box-in-box borders.
 */
export const SAGE_WAVE_H2_CSS: string = [
  /* ─── Session Sentiment Workflow Card (A05c / A08e) ─────────────────────────────────────────── */
  `.sage-desktop {
.sage-sentiment-session-card { border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); padding: 16px; display: flex; flex-direction: column; gap: 12px; }
.sage-sentiment-title-group { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.sage-sentiment-quote-body, .sage-sentiment-result-body { display: flex; flex-direction: column; gap: 12px; }
.sage-sentiment-step-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.sage-sentiment-controls-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-sentiment-metric-num { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); font-weight: 500; font-variant-numeric: tabular-nums; }
.sage-sentiment-quote-summary { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-sentiment-deliverable-copy { flex: 1 1 220px; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.sage-sentiment-deliverable-copy small { color: var(--sage-muted); font-size: var(--sage-fs-sm); overflow-wrap: anywhere; }
.sage-sentiment-compliance-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 10px 12px; border-left: 2px solid var(--sage-warning); background: var(--sage-raised); }
}`,

  /* ─── Session Mode Switcher (21 DAG) & Sub-run Duration (A07d) ──────────────────────────────── */
  `.sage-desktop {
.sage-subrun-duration { font-size: var(--sage-fs-xs); color: var(--sage-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.sage-session-mode-switch { display: inline-flex; align-items: center; gap: 4px; padding: 4px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); flex-shrink: 0; }
.sage-session-mode-tab { padding: 4px 10px; border-radius: 6px; font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-muted); white-space: nowrap; }
.sage-session-mode-tab[aria-selected="true"] { background: var(--sage-surface); color: var(--sage-ink); }
}`,

  /* ─── Offline Countdown & Idempotency Lock (A12) ────────────────────────────────────────────── */
  `.sage-desktop {
.sage-offline-countdown { font-size: var(--sage-fs-sm); color: var(--sage-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.sage-idempotency-lock { border: 1px solid var(--sage-border); border-left: 3px solid var(--sage-warning); border-radius: 10px; background: var(--sage-surface); padding: 12px 16px; display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
.sage-idempotency-diff-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.sage-idempotency-diff-list > li { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding-top: 6px; border-top: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-sm); color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.sage-idempotency-diff-list > li strong { color: var(--sage-ink); }
}`,

  /* ─── Layer 3: Undo Stack Meta, Inbox Triage Summary, 400px Docked Channels Backdrop ─────────── */
  `.sage-desktop {
.ws-undo-meta { font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.inbox-triage-summary { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-left: 2px solid var(--sage-brand); background: var(--sage-raised); }
.inbox-triage-row { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.inbox-triage-suggestion { margin: 0; }
.inbox-triage-impact-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: var(--sage-fs-xs); }
.inbox-triage-impact-side { padding: 4px 8px; border-radius: 6px; font-weight: 500; }
.inbox-triage-impact-side[data-impact="positive"] { background: var(--sage-success-soft); color: var(--sage-success); }
.inbox-triage-impact-side[data-impact="boundary"] { background: var(--sage-surface); color: var(--sage-muted); }
.inbox-channel-divider { border: 0; border-top: 1px solid var(--sage-divider-hairline); margin: 4px 0; }
.sg-dialog-backdrop:has(> .inbox-channels-drawer) { justify-content: flex-end; align-items: stretch; padding: 0; }
}`,
  `:root .sage-desktop .sg-dialog.inbox-channels-drawer, :root[data-sage-style] .sage-desktop .sg-dialog.inbox-channels-drawer { border-radius: 0; box-shadow: none; }`,

  /* ─── Purified BusinessCanvasStorefrontPane ────────────────────────────────────────────────── */
  `.sage-desktop {
.sage-business-canvas-frame-wrap { border: 1px solid var(--sage-border); border-radius: 14px; overflow: hidden; background: var(--sage-surface); }
.sage-business-canvas-iframe { width: 100%; border: 0; display: block; background: var(--sage-canvas); }
.sage-business-canvas-storefront-pane { background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: 14px; padding: 16px; display: flex; flex-direction: column; gap: 14px; }
.sage-storefront-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.sage-storefront-title-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.sage-storefront-title { font-size: var(--sage-fs-section); color: var(--sage-ink); }
.sage-storefront-chip { background: var(--sage-raised); color: var(--sage-ink); border-radius: 999px; padding: 4px 10px; font-size: var(--sage-fs-sm); font-variant-numeric: tabular-nums; }
.sage-storefront-verdict { border-radius: 999px; padding: 4px 10px; font-size: var(--sage-fs-sm); font-variant-numeric: tabular-nums; background: var(--sage-danger-soft); color: var(--sage-danger); }
.sage-storefront-verdict[data-verdict-badge="PASS"] { background: var(--sage-success-soft); color: var(--sage-success); }
.sage-storefront-checklist { background: var(--sage-raised); border-radius: 10px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; }
.sage-storefront-checks { display: flex; gap: 12px; flex-wrap: wrap; font-size: var(--sage-fs-body-sm); }
.sage-storefront-check { color: var(--sage-danger); }
.sage-storefront-check[data-passed="true"] { color: var(--sage-success); }
.sage-storefront-violations { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.sage-storefront-violation { background: var(--sage-surface); border-radius: 10px; padding: 8px 10px; font-size: var(--sage-fs-body-sm); display: flex; flex-direction: column; gap: 4px; }
.sage-storefront-violation-head { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.sage-storefront-violation-title { color: var(--sage-danger); }
.sage-storefront-violation-mark { background: var(--sage-danger-soft); color: var(--sage-danger); border-radius: 6px; padding: 4px 6px; font-size: var(--sage-fs-sm); }
.sage-storefront-violation-guidance { color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-storefront-footer { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
.sage-storefront-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.sage-storefront-publish-btn { background: var(--sage-action); color: var(--sage-action-text); border: 1px solid var(--sage-action); border-radius: 10px; padding: 8px 16px; font-size: var(--sage-fs-body-sm); cursor: pointer; }
}`,
  `.sage-desktop .sage-storefront-publish-btn:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); border-color: var(--sage-border); cursor: not-allowed; }`,
  `.sage-desktop {
.sage-storefront-preview-note { font-size: var(--sage-fs-sm); color: var(--sage-success); }
.sage-storefront-detail-summary { font-size: var(--sage-fs-sm); color: var(--sage-muted); cursor: pointer; }
.sage-storefront-sha { font-size: var(--sage-fs-sm); font-variant-numeric: tabular-nums; }
}`,

  /* ─── Purified KeyboardApprovalDock ────────────────────────────────────────────────────────── */
  `.sage-desktop {
.sage-keyboard-approval-dock { background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: 14px; padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; }
.sage-kbd-dock-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-kbd-dock-title { font-size: var(--sage-fs-body); color: var(--sage-ink); }
.sage-kbd-dock-pills { display: flex; gap: 6px; flex-wrap: wrap; }
.sage-kbd-dock-pill { border-radius: 999px; padding: 4px 10px; font-size: var(--sage-fs-sm); }
.sage-kbd-dock-pill[data-pill="destructive-lock"] { background: var(--sage-warning-soft); color: var(--sage-warning); }
.sage-kbd-dock-pill[data-pill="taint-lock"] { background: var(--sage-danger-soft); color: var(--sage-danger); }
.sage-kbd-dock-summary { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-kbd-dock-scope { display: flex; gap: 8px; flex-wrap: wrap; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-kbd-dock-diffs { background: var(--sage-raised); border-radius: 10px; padding: 10px 12px; }
.sage-kbd-dock-diff-list { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.sage-kbd-dock-diff-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; font-size: var(--sage-fs-body-sm); font-variant-numeric: tabular-nums; }
.sage-kbd-dock-diff-label { color: var(--sage-ink); }
.sage-kbd-dock-diff-val { color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.sage-kbd-dock-diff-val strong { color: var(--sage-ink); }
.sage-kbd-dock-reject-row, .sage-kbd-dock-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.sage-kbd-dock-reject-input { flex: 1 1 200px; padding: 6px 10px; border-radius: 6px; border: 1px solid var(--sage-field-border); font-size: var(--sage-fs-body-sm); background: var(--sage-surface); color: var(--sage-ink); }
.sage-kbd-dock-reject-input:disabled { background: var(--sage-raised); color: var(--sage-faint); }
.sage-kbd-dock-btn { border-radius: 10px; padding: 6px 12px; font-size: var(--sage-fs-body-sm); border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); cursor: pointer; font-variant-numeric: tabular-nums; }
.sage-kbd-dock-btn[data-tone="primary"] { background: var(--sage-action); color: var(--sage-action-text); border-color: var(--sage-action); }
.sage-kbd-dock-btn[data-tone="danger"] { background: var(--sage-danger-soft); color: var(--sage-danger); border-color: var(--sage-border); }
.sage-kbd-dock-btn:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); border-color: var(--sage-border); cursor: not-allowed; }
}`,

  /* ─── Purified EffectiveToolsetInspector ───────────────────────────────────────────────────── */
  `.sage-desktop {
.sage-effective-toolset-inspector { background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: 14px; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; }
.sage-effective-toolset-inspector[data-variant="footer-pill"] { border-radius: 10px; }
.sage-toolset-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-toolset-title { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-toolset-pruned-badge { background: var(--sage-raised); color: var(--sage-muted); border-radius: 999px; padding: 4px 10px; font-size: var(--sage-fs-sm); font-variant-numeric: tabular-nums; }
.sage-toolset-metrics { display: flex; gap: 8px; flex-wrap: wrap; font-size: var(--sage-fs-sm); font-variant-numeric: tabular-nums; }
.sage-toolset-pill { border-radius: 999px; padding: 4px 10px; font-size: var(--sage-fs-sm); font-variant-numeric: tabular-nums; }
.sage-toolset-pill[data-tone="neutral"] { background: var(--sage-raised); color: var(--sage-ink); }
.sage-toolset-pill[data-tone="success"] { background: var(--sage-success-soft); color: var(--sage-success); }
.sage-toolset-pill[data-tone="warning"] { background: var(--sage-warning-soft); color: var(--sage-warning); }
.sage-toolset-empty { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-toolset-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.sage-toolset-item { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 6px 10px; border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-body-sm); flex-wrap: wrap; }
.sage-toolset-item-meta { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.sage-toolset-item-name { color: var(--sage-ink); font-weight: 600; overflow-wrap: anywhere; }
.sage-toolset-item-conn { color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-toolset-item-right { display: flex; align-items: center; gap: 8px; font-variant-numeric: tabular-nums; }
.sage-toolset-item-tokens { color: var(--sage-muted); font-size: var(--sage-fs-sm); font-variant-numeric: tabular-nums; }
}`,

  /* ─── Purified ConnectorSelfHealCard & StandaloneMatterClipperWindow ────────────────────────── */
  `.sage-desktop {
.sage-connector-self-heal-card { background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: 14px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; }
.sage-self-heal-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-self-heal-title { font-size: var(--sage-fs-body); color: var(--sage-ink); }
.sage-self-heal-badge { background: var(--sage-warning-soft); color: var(--sage-warning); border-radius: 999px; padding: 4px 10px; font-size: var(--sage-fs-sm); }
.sage-self-heal-summary { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-self-heal-steps { margin: 4px 0 4px 18px; padding: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); display: flex; flex-direction: column; gap: 4px; }
.sage-self-heal-actions { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.sage-self-heal-recheck-btn { background: var(--sage-action); color: var(--sage-action-text); border: 1px solid var(--sage-action); border-radius: 10px; padding: 6px 12px; font-size: var(--sage-fs-body-sm); cursor: pointer; }
.sage-self-heal-recheck-btn:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); border-color: var(--sage-border); cursor: not-allowed; }
.sage-self-heal-detail-summary { font-size: var(--sage-fs-sm); color: var(--sage-muted); cursor: pointer; }
.sage-self-heal-detail-code { font-size: var(--sage-fs-sm); }
.sage-clipper-standalone { padding: 14px; }
.sage-clipper-field { display: grid; gap: 6px; margin-bottom: 12px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-clipper-textarea { width: 100%; min-height: 90px; padding: 8px; border-radius: 6px; border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); font: inherit; resize: vertical; }
.sage-clipper-input { width: 100%; padding: 6px 8px; border-radius: 6px; border: 1px solid var(--sage-border); background: var(--sage-surface); color: var(--sage-ink); font: inherit; }
}`,

  /* ─── 800px Collapsed Icon Rail & x-large Zero-Overflow Responsive Hardening ───────────────── */
  `@media (max-width: 860px) { .sage-desktop .product-sidebar:not(.mobile-expanded) { width: 52px; overflow: hidden; } .sage-desktop .product-sidebar:not(.mobile-expanded) .sidebar-row > span:not(.sidebar-badge) { display: none; } }`,
  `.sage-desktop .session-header, .sage-desktop .sg-page-header-actions, .sage-desktop .composer-toolbar { flex-wrap: wrap; min-width: 0; }`,
].join('\n')
