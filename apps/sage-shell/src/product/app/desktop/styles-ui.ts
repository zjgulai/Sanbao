/** BR-04: styles for the shared primitives that had no existing rule. Buttons, icon
 *  buttons and the dialog shell reuse `.sg-button` / `.sg-button-secondary` / `.text-button` /
 *  `.danger-button` / `.icon-button` / `.sg-dialog-backdrop` / `.sg-dialog`; only the new
 *  action row, checkbox and segmented control are declared here. Colours stay on semantic
 *  tokens and the type/radius values stay on the DESIGN.md scale. */
export const SAGE_DESKTOP_UI_CSS: string = `
.sage-desktop .icon-button:hover:not(:disabled) { background: var(--sage-raised); color: var(--sage-ink); }
.sage-desktop .icon-button:disabled { color: var(--sage-disabled-text); }
.sage-desktop .icon-button-danger { color: var(--sage-danger); }
.sage-desktop .sg-dialog-message { margin: 0 0 16px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); line-height: 1.6; overflow-wrap: anywhere; }
.sage-desktop .sg-dialog-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--sage-divider); }
.sage-desktop .sg-dialog-actions > * { flex: none; white-space: nowrap; }
.sage-desktop .sg-button, .sage-desktop .text-button, .sage-desktop .danger-button { white-space: nowrap; }
.sage-desktop .sg-checkbox { position: relative; display: inline-flex; align-items: center; gap: 8px; min-height: 24px; color: var(--sage-ink); font-size: var(--sage-fs-body-sm); line-height: 1.5; cursor: pointer; }
.sage-desktop .sg-checkbox.is-disabled { color: var(--sage-disabled-text); cursor: default; }
.sage-desktop .sg-checkbox input { position: absolute; width: 1px; height: 1px; margin: 0; clip-path: inset(50%); overflow: hidden; border: 0; padding: 0; white-space: nowrap; opacity: 1; }
.sage-desktop .sg-checkbox-box { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 16px; height: 16px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-primary-text); }
.sage-desktop .sg-checkbox input:checked + .sg-checkbox-box { border-color: var(--sage-primary); background: var(--sage-primary); }
.sage-desktop .sg-checkbox input:focus-visible + .sg-checkbox-box { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .sg-checkbox input:disabled + .sg-checkbox-box { border-color: var(--sage-disabled); background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sage-desktop .sg-checkbox-label { min-width: 0; overflow-wrap: anywhere; }
.sage-desktop .sg-segmented { display: inline-flex; align-items: center; gap: 4px; padding: 4px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-raised); }
.sage-desktop .sg-segmented-item { flex: none; min-height: 24px; padding: 4px 12px; border: 0; border-radius: 6px; background: transparent; color: var(--sage-muted); font-size: var(--sage-fs-sm); line-height: 1.5; }
.sage-desktop .sg-segmented-item.is-selected { background: var(--sage-surface); color: var(--sage-ink); box-shadow: var(--sage-shadow); }
.sage-desktop .sg-segmented-item:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .sg-segmented-item:disabled { color: var(--sage-disabled-text); }
.sage-desktop .sg-field { width: 100%; min-height: 32px; padding: 8px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); line-height: 1.5; }
.sage-desktop .sg-field::placeholder { color: var(--sage-faint); }
.sage-desktop .sg-field:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); border-color: var(--sage-field-border); }
.sage-desktop .sg-field:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sage-desktop .sg-field.is-invalid { border-color: var(--sage-danger); }
.sage-desktop .sg-field-multiline { min-height: 72px; resize: vertical; }
.sage-desktop .sg-select { width: 100%; min-height: 32px; padding: 8px 32px 8px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); line-height: 1.5; }
.sage-desktop .sg-select:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .sg-select:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sage-desktop .sg-switch { position: relative; display: inline-flex; align-items: center; flex: none; width: 36px; height: 22px; padding: 4px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-raised); }
.sage-desktop .sg-switch.is-on { border-color: var(--sage-primary); background: var(--sage-primary); }
.sage-desktop .sg-switch:disabled { border-color: var(--sage-disabled); background: var(--sage-disabled); }
.sage-desktop .sg-switch:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .sg-switch-knob { width: 14px; height: 14px; border-radius: 999px; background: var(--sage-primary-text); box-shadow: var(--sage-shadow); }
.sage-desktop .sg-switch.is-on .sg-switch-knob { transform: translateX(14px); }
.sage-desktop .sg-switch:disabled .sg-switch-knob { background: var(--sage-disabled-text); }
.sage-desktop .sg-choice-chip { display: inline-flex; align-items: center; gap: 8px; flex: none; min-height: 28px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-muted); font-size: var(--sage-fs-sm); line-height: 1.5; }
.sage-desktop .sg-choice-chip:is(.is-selected, [aria-pressed="true"]) { border-color: var(--sage-brand-border); background: var(--sage-raised); color: var(--sage-ink); }
.sage-desktop .sg-choice-chip:disabled { border-color: var(--sage-disabled); color: var(--sage-disabled-text); }
.sage-desktop .sg-choice-chip:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .sg-card-flush { padding: 0; overflow: hidden; }
.sage-desktop .sg-card-header { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--sage-divider-hairline); color: var(--sage-ink); }
.sage-desktop .sg-card-header.is-stacked { gap: 12px; }
.sage-desktop .sg-card-header-text { display: flex; align-items: center; gap: 8px; min-width: 0; }
.sage-desktop .sg-card-header.is-stacked .sg-card-header-text { flex-direction: column; align-items: flex-start; gap: 0; }
.sage-desktop .sg-card-header-title { flex: none; font-size: var(--sage-fs-body); font-weight: 500; white-space: nowrap; }
.sage-desktop .sg-card-header-subtitle { min-width: 0; color: var(--sage-muted); font-size: var(--sage-fs-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sage-desktop .sg-card-header-actions { display: flex; flex: 1 1 auto; align-items: center; justify-content: flex-end; gap: 8px; }
.sage-desktop .sg-card-header-actions > * { flex: none; white-space: nowrap; }
.sage-desktop .sg-page-header { display: flex; align-items: flex-end; gap: 12px; }
.sage-desktop .sg-page-header-text { min-width: 0; }
.sage-desktop .sg-page-header h1 { margin: 0; color: var(--sage-ink); font-size: var(--sage-fs-page); font-weight: 500; }
.sage-desktop .sg-page-header p { margin: 0; padding-top: 8px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.sage-desktop .sg-page-header-actions { display: flex; flex: 1 1 auto; justify-content: flex-end; gap: 8px; }
.sage-desktop .sg-page-header-actions > * { flex: none; white-space: nowrap; }
.sage-desktop .sg-inline-notice { display: flex; align-items: center; gap: 8px; min-height: 34px; padding: 8px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.sage-desktop .sg-inline-notice-info { display: inline-flex; gap: 8px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-desktop .sg-inline-notice-error { color: var(--sage-danger); }
.sage-desktop .sg-inline-notice-text { min-width: 0; overflow-wrap: anywhere; }
.sage-desktop .sg-inline-notice-action { flex: none; min-height: 24px; padding: 0 4px; border: 0; background: transparent; color: var(--sage-brand); font-size: var(--sage-fs-body-sm); }
.sage-desktop .sg-inline-notice-action:hover { color: var(--sage-brand-action-hover); }
.sage-desktop .sg-count-badge { display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 999px; font-size: var(--sage-fs-xs); font-weight: 600; }
.sage-desktop .sg-count-badge-brand { background: var(--sage-raised); color: var(--sage-brand); }
.sage-desktop .sg-count-badge-accent { background: var(--sage-brand); color: var(--sage-action-text); }
.sage-desktop .sg-kbd-group { display: inline-flex; align-items: center; gap: 4px; flex: none; }
.sage-desktop .sg-kbd { display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: 22px; height: 22px; padding: 0 4px; border: 1px solid var(--sage-border); border-bottom-width: 2px; border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); }
.sage-desktop .search-dialog { width: min(680px, calc(100vw - 32px)); max-height: calc(100dvh - 48px); overflow: auto; padding: 20px; }
.sage-desktop .sg-feature-gate { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); color: var(--sage-ink); }
.sage-desktop .sg-feature-gate.is-compact { padding: 8px 12px; gap: 4px; }
.sage-desktop .sg-feature-gate-inline { flex-direction: row; align-items: flex-start; gap: 8px; padding: 8px 12px; border-radius: 6px; }
.sage-desktop .sg-feature-gate-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sage-desktop .sg-feature-gate-title-row { display: inline-flex; align-items: center; gap: 8px; min-width: 0; color: var(--sage-ink); }
.sage-desktop .sg-feature-gate-title { font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); }
.sage-desktop .sg-feature-gate-badge { flex: none; padding: 4px 8px; border-radius: 999px; background: var(--sage-surface); border: 1px solid var(--sage-border); color: var(--sage-brand); font-size: var(--sage-fs-xs); line-height: 1.4; font-weight: 500; white-space: nowrap; }
.sage-desktop .sg-feature-gate-summary { margin: 0; font-size: var(--sage-fs-sm); line-height: 1.5; color: var(--sage-muted); min-width: 0; overflow-wrap: anywhere; }
.sage-desktop .sg-feature-gate-guidance { margin: 0; font-size: var(--sage-fs-sm); line-height: 1.5; color: var(--sage-faint); overflow-wrap: anywhere; }
.sage-desktop .composer-slash-badge { margin-left: auto; padding: 2px 6px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-xs); color: var(--sage-muted); }
.sage-desktop .composer-slash-badge.is-selected { border-color: var(--sage-brand-border); color: var(--sage-brand); background: var(--sage-raised); }
.sage-desktop .composer-slash-warning { padding: 2px 6px; border-radius: 999px; font-size: var(--sage-fs-xs); color: var(--sage-danger); background: var(--sage-raised); }
.sage-desktop .composer-advanced-task-row { flex-direction: column; align-items: stretch; gap: 6px; padding-bottom: 8px; border-bottom: 1px solid var(--sage-divider-hairline); }
.sage-desktop .composer-advanced-label { font-size: var(--sage-fs-xs); color: var(--sage-muted); font-weight: 500; }
.sage-desktop .composer-scope-note { font-size: var(--sage-fs-xs); color: var(--sage-muted); }
.sage-desktop .composer-advanced-seg { width: 100%; }
.sage-desktop .sage-workflow-intake { display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .sage-workflow-intake-block { display: flex; flex-direction: column; gap: 6px; }
.sage-desktop .sage-workflow-intake-label { font-size: var(--sage-fs-xs); color: var(--sage-muted); font-weight: 500; }
.sage-desktop .sage-workflow-intake-pills { display: flex; flex-wrap: wrap; gap: 6px; }
.sage-desktop .sage-workflow-intake-rowhead { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sage-desktop .sage-workflow-intake-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-desktop .sage-workflow-progress { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .sage-workflow-progress-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: var(--sage-fs-body-sm); }
.sage-desktop .sage-workflow-progress-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.sage-desktop .sage-workflow-progress-step { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .sage-workflow-progress-step[data-step-state="done"], .sage-desktop .sage-workflow-progress-step[data-step-state="active"] { color: var(--sage-ink); }
.sage-desktop .sage-workflow-step-index { width: 18px; height: 18px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; font-size: var(--sage-fs-xs); background: var(--sage-surface); border: 1px solid var(--sage-border); flex-shrink: 0; }
.sage-desktop .sage-workflow-step-label { font-weight: 500; }
.sage-desktop .sage-rail-progress-pill { flex: none; display: inline-flex; align-items: center; justify-content: center; min-height: 28px; padding: 2px 10px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); font-size: var(--sage-fs-xs); color: var(--sage-muted); white-space: nowrap; flex-shrink: 0; cursor: pointer; }
.sage-desktop .sage-rail-progress-pill:hover { border-color: var(--sage-brand-border); color: var(--sage-ink); }
.sage-desktop .sage-batch-progress, .sage-desktop .sage-partial-delivery { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .sage-batch-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.sage-desktop .sage-batch-chip { padding: 4px 10px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-xs); background: var(--sage-surface); color: var(--sage-muted); }
.sage-desktop .sage-batch-chip[data-batch-state="running"] { border-color: var(--sage-brand-border); color: var(--sage-brand); background: var(--sage-raised); }
.sage-desktop .sage-batch-chip[data-batch-state="done"] { color: var(--sage-ink); }
.sage-desktop .sage-approval-queue-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.sage-desktop .sage-command-preview { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-raised); }
.sage-desktop .sage-command-preview-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.sage-desktop .sage-command-code { margin: 0; font-size: var(--sage-fs-xs); overflow-x: auto; white-space: pre-wrap; word-break: break-all; }
.sage-desktop .sage-approval-diff-preview { font-size: var(--sage-fs-sm); }
.sage-desktop .sage-approval-diff-list { list-style: none; margin: 6px 0 0; padding: 6px 8px; border-radius: 6px; background: var(--sage-raised); display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .sage-approval-diff-list [data-diff-kind="del"] { color: var(--sage-danger); }
.sage-desktop .sage-approval-diff-list [data-diff-kind="add"] { color: var(--sage-brand); }
.sage-desktop .approval-snapshot-option { padding-top: 4px; }
.sage-desktop .knowledge-coverage-privacy { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border-radius: 6px; background: var(--sage-raised); font-size: var(--sage-fs-sm); color: var(--sage-ink); }
.sage-desktop .sage-quote-card { display: flex; flex-direction: column; gap: 10px; }
.sage-desktop .sage-quote-rows { display: flex; flex-direction: column; gap: 6px; }
.sage-desktop .sage-quote-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; font-size: var(--sage-fs-sm); }
.sage-desktop .sage-quote-label { color: var(--sage-muted); flex-shrink: 0; }
.sage-desktop .sage-quote-details { padding: 8px 10px; border-radius: 6px; background: var(--sage-raised); display: flex; flex-direction: column; gap: 6px; }
.sage-desktop .content-review-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.sage-desktop .content-review-diff { display: flex; flex-direction: column; gap: 4px; margin: 6px 0; }
.sage-desktop .content-review-diff-del { border-left: 2px solid var(--sage-danger); padding: 4px 8px; border-radius: 6px; background: var(--sage-danger-soft); color: var(--sage-danger); }
.sage-desktop .content-review-diff-add { border-left: 2px solid var(--sage-brand); padding: 4px 8px; border-radius: 6px; background: var(--sage-success-soft); color: var(--sage-ink); }
.sage-desktop .content-review-proposal-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; }
.sage-desktop .delivery-source-verify { padding: 6px 10px; border-radius: 6px; background: var(--sage-raised); }
.sage-desktop .delivery-appeal-status { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .delivery-appeal-timeline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .delivery-appeal-step { padding: 2px 8px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-xs); color: var(--sage-muted); }
.sage-desktop .delivery-appeal-step.is-done { border-color: var(--sage-brand-border); color: var(--sage-ink); }
.sage-desktop .delivery-appeal-step.is-active { border-color: var(--sage-brand); color: var(--sage-brand); font-weight: 500; }
.sage-desktop .delivery-next-steps { display: flex; flex-direction: column; gap: 6px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .appeal-modal-section { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; }
.sage-desktop .appeal-modal-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.sage-desktop .side-chat-quote { margin: 8px 0; padding: 8px 10px; border-left: 2px solid var(--sage-brand); border-radius: 6px; background: var(--sage-raised); font-size: var(--sage-fs-sm); display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .side-chat-bubble { padding: 6px 8px; border-radius: 6px; background: var(--sage-raised); margin-bottom: 6px; }
.sage-desktop .side-chat-bubble-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
.sage-desktop .companion-mode-bar, .sage-desktop .companion-capture-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.sage-desktop .orch-phase-strip { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
.sage-desktop .orch-phase-pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-raised); font-size: var(--sage-fs-xs); }
.sage-desktop .orch-legend { font-size: var(--sage-fs-xs); color: var(--sage-muted); margin-bottom: 8px; }
.sage-desktop .orch-canvas-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(240px, 320px); gap: 12px; align-items: start; }
.sage-desktop .orch-step-inspector { display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .orch-inspector-deps { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.sage-desktop .automation-rule-detail { display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .automation-detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
.sage-desktop .automation-detail-item { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .automation-routing-preview { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); }
.sage-desktop .automation-run-inspector-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(240px, 320px); gap: 12px; align-items: start; }
.sage-desktop .automation-run-inspector { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .inbox-split-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(280px, 360px); gap: 12px; align-items: start; }
.sage-desktop .inbox-decision-pane { display: flex; flex-direction: column; gap: 10px; padding: 14px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .inbox-decision-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.sage-desktop .inprogress-kanban-board { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-items: start; }
.sage-desktop .inprogress-kanban-col { display: flex; flex-direction: column; gap: 8px; padding: 10px; border: 0; border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .inprogress-kanban-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sage-desktop .inprogress-kanban-card { display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .all-tasks-expert-cell { white-space: nowrap; }
.sage-desktop .all-tasks-expert-chip { display: inline-flex; align-items: center; gap: 4px; font-size: var(--sage-fs-sm); }
.sage-desktop .ws-kpi-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 12px 0; }
.sage-desktop .ws-kpi-tile { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .ws-kpi-label { font-size: var(--sage-fs-xs); color: var(--sage-muted); }
.sage-desktop .ws-kpi-value { font-size: var(--sage-fs-body); font-weight: 500; color: var(--sage-ink); align-self: flex-start; padding: 0; }
.sage-desktop .ws-rules-summary { margin: 0 0 8px; padding: 6px 10px; border-radius: 6px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-desktop .search-scope-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 8px; }
.sage-desktop .search-highlight { padding: 0 2px; border-radius: 6px; background: var(--sage-raised); color: var(--sage-brand); font-weight: 600; }
.sage-desktop .team-lead-badge { border-color: var(--sage-brand-border); color: var(--sage-brand); }
.sage-desktop .team-selected-strip { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 8px; border-radius: 6px; background: var(--sage-raised); }
.sage-desktop .deliverables-workbench { display: grid; grid-template-columns: minmax(0, 1fr) minmax(280px, 360px); gap: 12px; align-items: start; }
.sage-desktop .deliverable-preview-panel { display: flex; flex-direction: column; gap: 10px; padding: 14px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .deliverable-preview-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sage-desktop .deliverable-handoff-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 14px; border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .deliverable-matter-select { width: auto; min-width: 140px; }
.sage-desktop .experts-recommended { border-color: var(--sage-brand-border); }
.sage-desktop .wf-roadmap-section { display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .kb-layer-toggle { display: inline-flex; align-items: center; gap: 6px; padding: 0; }
.sage-desktop .login-legal-link { display: inline-flex; align-items: center; justify-content: center; min-height: 28px; padding: 0 2px; border: 0; background: transparent; color: var(--sage-brand); text-decoration: underline; cursor: pointer; font: inherit; white-space: nowrap; flex-shrink: 0; }
.sage-desktop .inbox-attention-aggregate { display: flex; flex-direction: column; gap: 8px; padding: 12px; margin-bottom: 12px; border: 1px solid var(--sage-brand-border); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .inbox-attention-list { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
.sage-desktop .onboarding-other-models { display: flex; flex-direction: column; gap: 10px; padding: 12px; margin-top: 10px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); }
`
