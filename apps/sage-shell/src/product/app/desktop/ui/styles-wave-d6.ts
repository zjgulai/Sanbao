/**
 * Wave D6 (ADR-0726): Layer 3 workbenches, M3 Inbox List-Detail, Stripe Excel Diff,
 * Workspace 16c Time-Machine, Automation de-noising, and 83b first-day empty states.
 * Zero hex/rgb/hsl/gradient/oklch/var-fallback/opacity<1; only allowlisted semantic tokens.
 */
export const SAGE_WAVE_D6_CSS = `
.sage-desktop .tnum { font-variant-numeric: tabular-nums; }

.sage-desktop .atelier-task-sheet {
  background: var(--sage-surface);
  border: 1px solid var(--sage-border);
  border-radius: 12px;
  overflow: hidden;
  padding: 0;
  gap: 0;
}
.sage-desktop .atelier-task-sheet > .matter-row,
.sage-desktop .atelier-task-sheet > .partition-row,
.sage-desktop .atelier-task-sheet > li {
  border: 0;
  border-bottom: 1px solid var(--sage-divider-hairline);
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  margin: 0;
  padding: 8px 16px;
  min-height: 48px;
}
.sage-desktop .atelier-task-sheet > :last-child {
  border-bottom: 0;
}
.sage-desktop .atelier-task-sheet .sg-task-row {
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  padding: 0;
  min-height: 36px;
}
.sage-desktop .atelier-task-sheet .sg-task-row-main {
  padding: 2px 0;
  min-height: 36px;
}
.sage-desktop .atelier-linear-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 48px;
}
.sage-desktop .atelier-linear-dot {
  flex-shrink: 0;
}
.sage-desktop .atelier-linear-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}
.sage-desktop .atelier-linear-title {
  font-size: var(--sage-fs-body-sm);
  font-weight: 500;
  line-height: 1.35;
  color: var(--sage-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sage-desktop .atelier-linear-meta {
  font-size: var(--sage-fs-xs);
  line-height: 1.3;
  color: var(--sage-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sage-desktop .atelier-linear-trailing {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
  font-size: var(--sage-fs-xs);
  color: var(--sage-muted);
  font-variant-numeric: tabular-nums;
}
.sage-desktop .atelier-expert-inline {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--sage-fs-xs);
  color: var(--sage-muted);
  white-space: nowrap;
}
.sage-desktop .all-tasks-page .all-tasks-sheet {
  background: var(--sage-surface);
  border: 1px solid var(--sage-border);
  border-radius: 12px;
  overflow: auto;
}
.sage-desktop .all-tasks-page .all-tasks-table {
  width: 100%;
  border-collapse: collapse;
  background: transparent;
  border: 0;
}
.sage-desktop .all-tasks-page .all-tasks-table th {
  background: var(--sage-raised);
  border: 0;
  border-bottom: 1px solid var(--sage-divider-hairline);
  color: var(--sage-muted);
  font-size: var(--sage-fs-xs);
  font-weight: 500;
  padding: 10px 14px;
}
.sage-desktop .all-tasks-page .all-tasks-table td {
  border: 0;
  border-bottom: 1px solid var(--sage-divider-hairline);
  padding: 8px 14px;
  min-height: 48px;
  height: 48px;
  vertical-align: middle;
}
.sage-desktop .all-tasks-page .all-tasks-table tbody tr:last-child td {
  border-bottom: 0;
}
.sage-desktop .all-tasks-page .all-tasks-expert-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--sage-muted);
  font-size: var(--sage-fs-xs);
}
.sage-desktop .all-tasks-page time {
  font-variant-numeric: tabular-nums;
  color: var(--sage-faint);
  font-size: var(--sage-fs-xs);
}

.sage-desktop .orch-swimlane-stage-grid {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 16px;
}
.sage-desktop .orch-swimlane-row {
  display: grid;
  grid-template-columns: 164px minmax(0, 1fr);
  gap: 12px;
  align-items: center;
  background: var(--sage-surface);
  border: 1px solid var(--sage-border);
  border-radius: 12px;
  padding: 12px 16px;
}
.sage-desktop .orch-lane-owner {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.sage-desktop .orch-lane-owner-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.sage-desktop .orch-lane-owner-text strong {
  font-size: var(--sage-fs-body-sm);
  color: var(--sage-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sage-desktop .orch-lane-owner-text small {
  font-size: var(--sage-fs-xs);
  color: var(--sage-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sage-desktop .orch-stage-cards {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.sage-desktop .orch-stage-card {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: var(--sage-raised);
  border: 0;
  border-radius: 10px;
  color: var(--sage-ink);
  font-size: var(--sage-fs-xs);
  text-align: left;
  min-height: 40px;
}
.sage-desktop .orch-stage-card[data-focused="true"] {
  background: var(--sage-brand-soft);
  color: var(--sage-tag-text);
}
.sage-desktop .orch-stage-connector {
  width: 16px;
  height: 1px;
  background: var(--sage-divider);
  flex-shrink: 0;
}
.sage-desktop .orch-stage-card-meta {
  color: var(--sage-muted);
  font-variant-numeric: tabular-nums;
}
.sage-desktop .orch-step-inspector {
  background: var(--sage-raised);
  border: 0;
  border-radius: 12px;
  padding: 16px;
}
.sage-desktop .orch-phase-pill {
  border: 0;
  background: var(--sage-raised);
  border-radius: 8px;
}

.sage-desktop .inbox-workbench-split {
  display: grid;
  grid-template-columns: 340px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
.sage-desktop .inbox-queue-sheet {
  list-style: none;
  margin: 0;
  padding: 0;
  background: var(--sage-surface);
  border: 1px solid var(--sage-border);
  border-radius: 12px;
  overflow: hidden;
  width: 340px;
  max-width: 100%;
}
.sage-desktop .inbox-queue-row {
  border: 0;
  border-bottom: 1px solid var(--sage-divider-hairline);
  margin: 0;
  padding: 0;
  background: transparent;
}
.sage-desktop .inbox-queue-row:last-child {
  border-bottom: 0;
}
.sage-desktop .inbox-queue-row[data-selected="true"] {
  background: var(--sage-raised);
  box-shadow: inset 3px 0 0 var(--sage-brand);
}
.sage-desktop .inbox-queue-sheet .inbox-queue-item-btn,
.sage-desktop .inbox-queue-sheet .inbox-queue-item-btn.sg-task-row-main {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  min-height: 52px;
  padding: 10px 14px;
  border: 0;
  border-radius: 0;
  background: transparent;
  text-align: left;
}
.sage-desktop .inbox-queue-item-btn:hover:not(:disabled) {
  background: var(--sage-raised);
}
.sage-desktop .inbox-queue-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1;
}
.sage-desktop .inbox-queue-title {
  font-size: var(--sage-fs-body-sm);
  font-weight: 500;
  line-height: 1.35;
  color: var(--sage-ink);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.sage-desktop .inbox-queue-sub {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: var(--sage-fs-xs);
  color: var(--sage-muted);
  font-variant-numeric: tabular-nums;
}
.sage-desktop .inbox-decision-pane {
  background: var(--sage-surface);
  border: 1px solid var(--sage-border);
  border-radius: 12px;
  padding: 20px 24px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  box-shadow: none;
}
.sage-desktop .inbox-decision-pane .inbox-triage-summary,
.sage-desktop .inbox-decision-pane .inbox-impact-well,
.sage-desktop .inbox-decision-pane .sage-quote-details,
.sage-desktop .inbox-decision-pane .inbox-decision-approval,
.sage-desktop .inbox-decision-pane .inbox-decision-acceptance {
  background: var(--sage-raised);
  border: 0;
  border-radius: 10px;
  padding: 14px 16px;
  box-shadow: none;
}
.sage-desktop .inbox-decision-pane .workspace-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.sage-desktop .inbox-decision-pane .workspace-list .matter-row {
  border: 0;
  border-bottom: 1px solid var(--sage-divider-hairline);
  border-radius: 0;
  background: transparent;
  padding: 6px 0;
  min-height: 36px;
}
.sage-desktop .inbox-decision-pane .workspace-list .matter-row:last-child {
  border-bottom: 0;
}
.sage-desktop .inbox-remote-im-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--sage-raised);
  color: var(--sage-ink);
  font-size: var(--sage-fs-xs);
  font-variant-numeric: tabular-nums;
  width: fit-content;
}
.sage-desktop .inbox-decision-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--sage-divider-hairline);
  flex-wrap: wrap;
}
.sage-desktop .inbox-decision-pane .inbox-decision-actions .sg-button-secondary {
  background: var(--sage-surface);
  color: var(--sage-ink);
  border: 1px solid var(--sage-border);
}
.sage-desktop .inbox-decision-pane .inbox-decision-actions .sg-button-secondary:hover:not(:disabled) {
  background: var(--sage-overlay);
}
.sage-desktop .sage-drawer-scrim {
  position: fixed;
  inset: 0;
  background: var(--sage-scrim-drawer);
  z-index: var(--z-drawer);
}
.sage-desktop .inbox-channels-drawer {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  width: 400px;
  max-width: 100vw;
  border-radius: 0;
  box-shadow: none;
  background: var(--sage-surface);
  border: 0;
  border-left: 1px solid var(--sage-border);
  z-index: var(--z-drawer);
  display: flex;
  flex-direction: column;
}
.sage-desktop .inbox-channels-drawer .inbox-channels,
.sage-desktop .inbox-channels-drawer .inbox-platform-credential,
.sage-desktop .inbox-channels-drawer .inbox-channel-card,
.sage-desktop .inbox-channels-drawer .inbox-channel-form,
.sage-desktop .inbox-channels-drawer .usage-card,
.sage-desktop .inbox-channels-drawer .sg-empty {
  border: 0;
  border-bottom: 1px solid var(--sage-divider-hairline);
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  padding: 12px 0;
}
.sage-desktop .inbox-channels-drawer .inbox-channel-card:last-child {
  border-bottom: 0;
}
.sage-desktop .inbox-channel-row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.sage-desktop .notifications-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.sage-desktop .notifications-subfilters {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.sage-desktop .notifications-page .partition-list {
  background: var(--sage-surface);
  border: 1px solid var(--sage-border);
  border-radius: 12px;
  overflow: hidden;
  padding: 0;
  gap: 0;
}
.sage-desktop .notifications-page .partition-list .partition-row {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 12px;
  border: 0;
  border-bottom: 1px solid var(--sage-divider-hairline);
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  padding: 10px 16px;
  min-height: 52px;
  margin: 0;
}
.sage-desktop .notifications-page .partition-list .partition-row:last-child {
  border-bottom: 0;
}
.sage-desktop .notifications-page .partition-row[data-notification-read="false"] .partition-row-main strong::before {
  display: none;
}
.sage-desktop .notif-unread-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--sage-brand);
  flex-shrink: 0;
}
.sage-desktop .notif-read-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: transparent;
  flex-shrink: 0;
}
.sage-desktop .notifications-page .partition-row-main {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.sage-desktop .notifications-page .partition-row-main strong {
  font-size: var(--sage-fs-body-sm);
  line-height: 1.35;
  color: var(--sage-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sage-desktop .notifications-page .partition-row-main small {
  font-size: var(--sage-fs-xs);
  line-height: 1.35;
  color: var(--sage-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sage-desktop .notif-time {
  font-size: var(--sage-fs-xs);
  color: var(--sage-faint);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  margin-left: auto;
  flex-shrink: 0;
}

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
.sage-desktop .ws-s3-well {
  background: var(--sage-raised);
  border: 0;
  border-radius: 10px;
  padding: 14px 16px;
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
