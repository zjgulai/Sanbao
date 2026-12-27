/**
 * Wave D6 Panels (split from styles-wave-d6.ts for Wave D8 <800L cap):
 * Deliverables library, Stripe Excel Diff, Workspace 16c, Automation, Empty states.
 */
export const SAGE_WAVE_D6_PANELS_CSS = `
.sage-desktop .deliverables-library .workspace-list {
  background: var(--sage-surface);
  border: 1px solid var(--sage-border);
  border-radius: 12px;
  overflow: hidden;
  padding: 0;
  gap: 0;
}
.sage-desktop .deliverables-library .workspace-list > .matter-row {
  border: 0;
  border-bottom: 1px solid var(--sage-divider-hairline);
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  padding: 10px 16px;
  min-height: 52px;
  margin: 0;
}
.sage-desktop .deliverables-library .workspace-list > .matter-row:last-child {
  border-bottom: 0;
}
.sage-desktop .deliverable-file-icon {
  color: var(--sage-muted);
  flex-shrink: 0;
}
.sage-desktop .deliverable-version-chip {
  display: inline-flex;
  align-items: center;
  padding: 2px 6px;
  border-radius: 6px;
  background: var(--sage-raised);
  color: var(--sage-muted);
  font-size: var(--sage-fs-xs);
  font-variant-numeric: tabular-nums;
}
.sage-desktop .deliverable-preview-panel {
  border: 0;
  background: transparent;
  padding: 0;
}
.sage-desktop .deliverable-doc-layout {
  display: grid;
  grid-template-columns: minmax(0, 760px) minmax(220px, 280px);
  gap: 16px;
  align-items: start;
  justify-content: center;
}
.sage-desktop .deliverable-doc-stage {
  max-width: 760px;
  width: 100%;
  margin: 0 auto;
  background: var(--sage-surface);
  border: 1px solid var(--sage-border);
  border-radius: 12px;
  padding: 24px 28px;
  font-size: 14px;
  line-height: 1.72;
  color: var(--sage-ink);
  box-shadow: none;
}
.sage-desktop .deliverable-meta-rail {
  background: var(--sage-surface);
  border: 1px solid var(--sage-border);
  border-radius: 12px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.sage-desktop .deliverable-doc-stage .workspace-block,
.sage-desktop .deliverable-doc-stage .deliverable-relay-card {
  background: var(--sage-raised);
  border: 0;
  border-radius: 10px;
  padding: 12px 14px;
  box-shadow: none;
}
.sage-desktop .deliverable-relay-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--sage-fs-body-sm);
  font-weight: 500;
  color: var(--sage-ink);
}

.sage-excel-diff-backdrop {
  position: fixed;
  inset: 0;
  z-index: var(--z-modal);
  background: var(--sage-scrim);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}
.sage-excel-diff-modal {
  width: min(1040px, 94vw);
  max-height: 88vh;
  overflow: auto;
  background: var(--sage-s4);
  border: 1px solid var(--sage-s4-border);
  border-radius: 16px;
  box-shadow: none;
}
.sage-excel-diff-modal .sage-desktop.excel-diff-window,
.sage-desktop.excel-diff-window[data-embedded="true"] {
  min-height: 0;
  background: transparent;
  border: 0;
  box-shadow: none;
}
.sage-desktop .excel-diff-fingerprint-s3 {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border: 0;
  border-radius: 6px;
  background: var(--sage-raised);
  color: var(--sage-muted);
  font-size: var(--sage-fs-xs);
  font-variant-numeric: tabular-nums;
}
.sage-desktop .excel-diff-redlines {
  background: var(--sage-raised);
  border: 0;
  border-radius: 10px;
  margin: 0 24px 12px;
  padding: 10px 14px;
}
.sage-desktop .excel-diff-redline[data-state="ok"] .excel-diff-redline-state {
  color: var(--sage-ink);
  background: var(--sage-surface);
  padding: 2px 8px;
  border-radius: 999px;
}
.sage-desktop .excel-diff-cell-old {
  text-decoration: line-through;
  background: var(--sage-danger-soft);
  color: var(--sage-ink);
  text-align: end;
  font-variant-numeric: tabular-nums;
}
.sage-desktop .excel-diff-cell-new {
  background: var(--sage-success-soft);
  color: var(--sage-ink);
  text-align: end;
  font-variant-numeric: tabular-nums;
}
.sage-desktop .excel-diff-table th.excel-diff-num-col,
.sage-desktop .excel-diff-table td.excel-diff-delta,
.sage-desktop .excel-diff-table td.excel-diff-cell-ref {
  text-align: end;
  font-variant-numeric: tabular-nums;
}
.sage-desktop .excel-diff-confirm {
  background: var(--sage-primary);
  color: var(--sage-primary-text);
  border: 1px solid var(--sage-primary);
  border-radius: 8px;
  padding: 6px 16px;
  min-height: 36px;
}
.sage-desktop .excel-diff-confirm:disabled {
  background: var(--sage-disabled);
  border-color: var(--sage-disabled);
  color: var(--sage-disabled-text);
}

.sage-desktop .ws-card-metrics-tnum {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: var(--sage-fs-xs);
  color: var(--sage-muted);
  font-variant-numeric: tabular-nums;
}
.sage-desktop .ws-card-seals {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.sage-desktop .ws-detail .ws-rules-editor,
.sage-desktop .ws-detail .ws-rules-rail,
.sage-desktop .ws-detail .workspace-block {
  background: var(--sage-raised);
  border: 0;
  border-radius: 10px;
  box-shadow: none;
}
.sage-desktop .ws-16c-split {
  display: grid;
  grid-template-columns: minmax(260px, 340px) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
.sage-desktop .ws-16c-tree-col,
.sage-desktop .ws-16c-timeline-col {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.sage-desktop .ws-detail .ws-undo-stack {
  background: var(--sage-surface);
  border: 1px solid var(--sage-border);
  border-radius: 12px;
  padding: 16px;
  box-shadow: none;
}
.sage-desktop .ws-detail .ws-undo-panel,
.sage-desktop .ws-detail .ws-undo-list {
  border: 0;
  background: transparent;
  padding: 0;
  margin: 0;
  list-style: none;
  box-shadow: none;
}
.sage-desktop .ws-detail .ws-undo-row {
  border: 0;
  border-bottom: 1px solid var(--sage-divider-hairline);
  border-radius: 0;
  background: transparent;
  padding: 12px 0;
  box-shadow: none;
}
.sage-desktop .ws-detail .ws-undo-row:last-child {
  border-bottom: 0;
}
.sage-desktop .ws-detail .ws-undo-diff,
.sage-desktop .ws-detail .ws-undo-conflict {
  background: var(--sage-raised);
  border: 0;
  border-radius: 10px;
  padding: 12px 14px;
  margin-top: 8px;
  box-shadow: none;
}
.sage-desktop .ws-undo-subtitle {
  font-size: var(--sage-fs-xs);
  color: var(--sage-faint);
}
.sage-desktop .ws-undo-expert {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--sage-fs-xs);
  color: var(--sage-muted);
}

.sage-desktop .deliverable-auto-modal.sg-dialog {
  width: 520px;
  max-width: calc(100vw - 32px);
  background: var(--sage-s4);
  border: 1px solid var(--sage-s4-border);
  border-radius: 16px;
  box-shadow: none;
  z-index: var(--z-modal);
}
.sage-desktop .deliverable-auto-modal input,
.sage-desktop .deliverable-auto-modal select,
.sage-desktop .deliverable-auto-modal textarea,
.sage-desktop .deliverable-auto-modal .deliverable-auto-steps,
.sage-desktop .deliverable-auto-modal .deliverable-auto-freq-card {
  background: var(--sage-raised);
  border: 0;
  border-radius: 8px;
  box-shadow: none;
}
.sage-desktop .deliverable-auto-modal .deliverable-auto-freq-card[aria-pressed="true"] {
  background: var(--sage-brand-soft);
  color: var(--sage-tag-text);
}
.sage-desktop .deliverable-auto-modal input::placeholder,
.sage-desktop .deliverable-auto-modal textarea::placeholder {
  color: var(--sage-muted);
  opacity: 1;
}
.sage-desktop section.usage-card.automation-runs-panel,
.sage-desktop section.usage-card.deliverables-library {
  border: 0;
  background: transparent;
  padding: 0;
  box-shadow: none;
}
.sage-desktop .automation-rule-detail .atelier-task-sheet {
  border: 0;
  background: var(--sage-raised);
  border-radius: 10px;
}
.sage-desktop .automation-definition-row-linear {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  min-height: 48px;
}
.sage-desktop .automation-definition-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}
.sage-desktop .automation-def-line {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--sage-fs-body-sm);
  line-height: 1.35;
  color: var(--sage-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sage-desktop .automation-def-sub {
  font-size: var(--sage-fs-xs);
  line-height: 1.3;
  color: var(--sage-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}
.sage-desktop .automation-spec-grid-2x3 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin: 12px 0 16px;
}
.sage-desktop .automation-spec-cell-s3 {
  background: var(--sage-raised);
  border: 0;
  border-radius: 10px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.sage-desktop .automation-spec-cell-s3 .sage-quote-label {
  font-size: var(--sage-fs-xs);
  color: var(--sage-faint);
}
.sage-desktop .automation-spec-cell-s3 strong {
  font-size: var(--sage-fs-body-sm);
  font-weight: 500;
  color: var(--sage-ink);
  font-variant-numeric: tabular-nums;
}
.sage-desktop .automation-rule-detail {
  background: var(--sage-surface);
  border: 1px solid var(--sage-border);
  border-radius: 12px;
  padding: 18px 20px;
  box-shadow: none;
}
.sage-desktop .automation-rule-detail .automation-run-inspector {
  background: var(--sage-raised);
  border: 0;
  border-radius: 10px;
  padding: 14px 16px;
  box-shadow: none;
}
.sage-desktop .automation-run-credits {
  font-size: var(--sage-fs-xs);
  color: var(--sage-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.sage-desktop .atelier-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 12px;
  padding: 72px 32px;
  min-height: 360px;
  border: 0;
  background: transparent;
  box-shadow: none;
}
.sage-desktop .atelier-empty-state.is-compact {
  padding: 48px 24px;
  min-height: 260px;
  background: var(--sage-surface);
  border: 1px solid var(--sage-border);
  border-radius: 12px;
}
.sage-desktop .atelier-empty-icon {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: var(--sage-raised);
  color: var(--sage-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.sage-desktop .atelier-empty-title {
  font-size: 15px;
  font-weight: 500;
  line-height: 1.4;
  color: var(--sage-ink);
  margin: 0;
}
.sage-desktop .atelier-empty-desc {
  font-size: var(--sage-fs-body-sm);
  line-height: 1.5;
  color: var(--sage-muted);
  max-width: 360px;
  margin: 0;
}
.sage-desktop .atelier-empty-cta {
  min-height: 36px;
  white-space: nowrap;
}
.sage-desktop .atelier-empty-secondary {
  min-height: 36px;
  white-space: nowrap;
  color: var(--sage-muted);
}
.sage-desktop .atelier-empty-actions {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  margin-top: 6px;
  flex-wrap: wrap;
  justify-content: center;
}
.sage-desktop.s83b-empty-matrix {
  min-height: 100vh;
  background: var(--sage-canvas);
  padding: 48px 64px;
  display: flex;
  flex-direction: column;
  gap: 28px;
}
.sage-desktop .s83b-matrix-head {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sage-desktop .s83b-matrix-head h1 {
  font-size: 20px;
  font-weight: 600;
  color: var(--sage-ink);
}
.sage-desktop .s83b-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 24px;
}
.sage-desktop .s83b-quadrant-label {
  font-size: var(--sage-fs-xs);
  color: var(--sage-faint);
  margin-bottom: 8px;
  font-variant-numeric: tabular-nums;
}

@media (max-width: 1024px) {
  .sage-desktop .inbox-workbench-split,
  .sage-desktop .ws-16c-split,
  .sage-desktop .deliverable-doc-layout,
  .sage-desktop .s83b-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .sage-desktop .inbox-queue-sheet {
    width: 100%;
  }
  .sage-desktop .orch-swimlane-row {
    grid-template-columns: minmax(0, 1fr);
  }
}
`
