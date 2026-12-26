/** BR-04: styles for the shared primitives that had no existing rule. Buttons, icon
 *  buttons and the dialog shell reuse `.sg-button` / `.sg-button-secondary` / `.text-button` /
 *  `.danger-button` / `.icon-button` / `.sg-dialog-backdrop` / `.sg-dialog`; only the new
 *  action row, checkbox and segmented control are declared here. Colours stay on semantic
 *  tokens and the type/radius values stay on the DESIGN.md scale. */
export const SAGE_DESKTOP_UI_CSS: string = `
.sage-desktop {
.icon-button:hover:not(:disabled) { background: var(--sage-raised); color: var(--sage-ink); }
.icon-button:disabled { color: var(--sage-disabled-text); }
.icon-button-danger { color: var(--sage-danger); }
.sg-dialog-message { margin: 0 0 16px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); line-height: 1.6; overflow-wrap: anywhere; }
.sg-dialog-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--sage-divider); }
.sg-dialog-actions > * { flex: none; white-space: nowrap; }
.sg-button, .text-button, .danger-button { white-space: nowrap; }
.sg-checkbox { position: relative; display: inline-flex; align-items: center; gap: 8px; min-height: 24px; color: var(--sage-ink); font-size: var(--sage-fs-body-sm); line-height: 1.5; cursor: pointer; }
.sg-checkbox.is-disabled { color: var(--sage-disabled-text); cursor: default; }
.sg-checkbox input { position: absolute; width: 1px; height: 1px; margin: 0; clip-path: inset(50%); overflow: hidden; border: 0; padding: 0; white-space: nowrap; opacity: 1; }
.sg-checkbox-box { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 16px; height: 16px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-primary-text); }
}
.sage-desktop .sg-checkbox input:checked + .sg-checkbox-box { border-color: var(--sage-primary); background: var(--sage-primary); }
.sage-desktop {
.sg-checkbox input:focus-visible + .sg-checkbox-box { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sg-checkbox input:disabled + .sg-checkbox-box { border-color: var(--sage-disabled); background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sg-checkbox-label { min-width: 0; overflow-wrap: anywhere; }
.sg-status-dot { display: inline-flex; align-items: center; gap: 6px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sg-status-dot-mark { width: 6px; height: 6px; border-radius: 999px; flex: none; background: var(--sage-faint); }
.sg-status-dot[data-tone="success"] .sg-status-dot-mark { background: var(--sage-success); }
.sg-status-dot[data-tone="warning"] .sg-status-dot-mark { background: var(--sage-warning); }
.sg-status-dot[data-tone="danger"] .sg-status-dot-mark { background: var(--sage-danger); }
.sg-status-dot[data-tone="neutral"] .sg-status-dot-mark { background: var(--sage-faint); }
.sg-status-dot-label { color: inherit; line-height: 1.4; }
.sg-info-popover-wrap { position: relative; display: inline-flex; align-items: center; }
.sg-info-popover-trigger { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; min-width: 16px; min-height: 16px; padding: 0; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-raised); color: var(--sage-faint); font-size: var(--sage-fs-xs); line-height: 1; cursor: pointer; }
.sg-info-popover-trigger:hover:not(:disabled) { background: var(--sage-overlay); color: var(--sage-ink); }
.sg-info-popover { position: absolute; top: calc(100% + 6px); left: 0; z-index: 52; width: min(280px, calc(100vw - 32px)); padding: 10px 12px; border: 1px solid var(--sage-s4-border); border-radius: 12px; background: var(--sage-s4); color: var(--sage-ink); box-shadow: var(--sage-shadow); font-size: var(--sage-fs-sm); line-height: 1.65; font-weight: 400; text-align: left; }
.sg-segmented { display: inline-flex; flex-wrap: wrap; max-width: 100%; align-items: center; gap: 2px; padding: 3px; border: 0; border-radius: 10px; background: var(--sage-raised); }
.sg-segmented-item { flex: none; min-height: 26px; padding: 4px 12px; border: 0; border-radius: 7px; background: transparent; color: var(--sage-muted); font-size: var(--sage-fs-sm); font-weight: 500; line-height: 1.5; transition: background-color var(--spring-pill), color var(--spring-pill), box-shadow var(--spring-pill), transform var(--tactile-press); }
.sg-segmented-item.is-selected, .sg-segmented > button[aria-pressed="true"], .sg-segmented > button.active { background: var(--sage-surface); color: var(--sage-ink); font-weight: 600; box-shadow: var(--sage-shadow-card); }
.sg-segmented-item:disabled { color: var(--sage-disabled-text); }
.sg-field { width: 100%; min-height: 32px; padding: 6px 12px; border: 1px solid transparent; border-radius: 8px; background: var(--sage-raised); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); line-height: 1.5; transition: background-color var(--spring-pill), border-color var(--spring-pill), box-shadow var(--spring-pill); }
.sg-field::placeholder { color: var(--sage-faint); }
.sg-field:focus, .sg-field:focus-visible { outline: none; background: var(--sage-surface); border-color: var(--sage-focus); box-shadow: 0 0 0 2px var(--sage-focus); }
.sg-field:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sg-field.is-invalid { border-color: var(--sage-danger); }
.sg-field-multiline { min-height: 72px; resize: vertical; }
.sg-select { width: 100%; min-height: 32px; padding: 6px 32px 6px 12px; border: 1px solid transparent; border-radius: 8px; background: var(--sage-raised); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); line-height: 1.5; transition: background-color var(--spring-pill), border-color var(--spring-pill), box-shadow var(--spring-pill); }
.sg-select:focus, .sg-select:focus-visible { outline: none; background: var(--sage-surface); border-color: var(--sage-focus); box-shadow: 0 0 0 2px var(--sage-focus); }
.sg-select:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sg-switch { position: relative; display: inline-flex; align-items: center; flex: none; width: 36px; height: 22px; padding: 4px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-raised); }
}
.sage-desktop .sg-switch.is-on { border-color: var(--sage-primary); background: var(--sage-primary); }
.sage-desktop {
.sg-switch:disabled { border-color: var(--sage-disabled); background: var(--sage-disabled); }
.sg-switch:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sg-switch-knob { width: 14px; height: 14px; border-radius: 999px; background: var(--sage-primary-text); box-shadow: var(--sage-shadow); }
}
.sage-desktop .sg-switch.is-on .sg-switch-knob { transform: translateX(14px); }
.sage-desktop {
.sg-switch:disabled .sg-switch-knob { background: var(--sage-disabled-text); }
.sg-choice-chip { display: inline-flex; align-items: center; gap: 8px; flex: none; min-height: 28px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-muted); font-size: var(--sage-fs-sm); line-height: 1.5; }
}
.sage-desktop .sg-choice-chip:is(.is-selected, [aria-pressed="true"]) { border-color: var(--sage-brand-border); background: var(--sage-raised); color: var(--sage-ink); }
.sage-desktop {
.sg-choice-chip:disabled { border-color: var(--sage-disabled); color: var(--sage-disabled-text); }
.sg-choice-chip:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sg-card-flush { padding: 0; overflow: hidden; }
.sg-card-header { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--sage-divider-hairline); color: var(--sage-ink); }
.sg-card-header.is-stacked { gap: 12px; }
.sg-card-header-text { display: flex; align-items: center; gap: 8px; min-width: 0; }
.sg-card-header.is-stacked .sg-card-header-text { flex-direction: column; align-items: flex-start; gap: 0; }
.sg-card-header-title { flex: none; font-size: var(--sage-fs-body); font-weight: 500; white-space: nowrap; }
.sg-card-header-subtitle { min-width: 0; color: var(--sage-muted); font-size: var(--sage-fs-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sg-card-header-actions { display: flex; flex: 1 1 auto; align-items: center; justify-content: flex-end; gap: 8px; }
.sg-card-header-actions > * { flex: none; white-space: nowrap; }
.sg-page-header p { margin: 0; padding-top: 4px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.sg-page-header-actions > * { flex: none; white-space: nowrap; }
.sg-inline-notice { display: flex; align-items: center; gap: 8px; min-height: 34px; padding: 8px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.sg-inline-notice-info { display: inline-flex; gap: 8px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sg-inline-notice-error { color: var(--sage-danger); }
.sg-inline-notice-text { min-width: 0; overflow-wrap: anywhere; }
.sg-inline-notice-action { flex: none; min-height: 24px; padding: 0 4px; border: 0; background: transparent; color: var(--sage-brand); font-size: var(--sage-fs-body-sm); }
.sg-inline-notice-action:hover { color: var(--sage-brand-action-hover); }
.sg-count-badge { display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 999px; font-size: var(--sage-fs-xs); font-weight: 600; }
.sg-count-badge-brand { background: var(--sage-raised); color: var(--sage-brand); }
.sg-count-badge-accent { background: var(--sage-brand); color: var(--sage-action-text); }
.sg-kbd-group { display: inline-flex; align-items: center; gap: 4px; flex: none; }
.sg-kbd { display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: 22px; height: 22px; padding: 0 4px; border: 1px solid var(--sage-border); border-bottom-width: 2px; border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); }
.search-dialog { width: min(680px, calc(100vw - 32px)); max-height: calc(100dvh - 48px); overflow: auto; padding: 20px; }
.sg-feature-gate { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); color: var(--sage-ink); }
.sg-feature-gate.is-compact { padding: 8px 12px; gap: 4px; }
.sg-feature-gate-inline { flex-direction: row; align-items: flex-start; gap: 8px; padding: 8px 12px; border-radius: 6px; }
.sg-feature-gate-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sg-feature-gate-title-row { display: inline-flex; align-items: center; gap: 8px; min-width: 0; color: var(--sage-ink); }
.sg-feature-gate-title { font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); }
.sg-feature-gate-badge { flex: none; padding: 4px 8px; border-radius: 999px; background: var(--sage-surface); border: 1px solid var(--sage-border); color: var(--sage-brand); font-size: var(--sage-fs-xs); line-height: 1.4; font-weight: 500; white-space: nowrap; }
.sg-feature-gate-summary { margin: 0; font-size: var(--sage-fs-sm); line-height: 1.5; color: var(--sage-muted); min-width: 0; overflow-wrap: anywhere; }
.sg-feature-gate-guidance { margin: 0; font-size: var(--sage-fs-sm); line-height: 1.5; color: var(--sage-faint); overflow-wrap: anywhere; }
.composer-slash-badge { margin-left: auto; padding: 2px 6px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-xs); color: var(--sage-muted); }
.composer-slash-badge.is-selected { border-color: var(--sage-brand-border); color: var(--sage-brand); background: var(--sage-raised); }
.composer-slash-warning { padding: 2px 6px; border-radius: 999px; font-size: var(--sage-fs-xs); color: var(--sage-danger); background: var(--sage-raised); }
.composer-advanced-task-row { flex-direction: column; align-items: stretch; gap: 6px; padding-bottom: 8px; border-bottom: 1px solid var(--sage-divider-hairline); }
.composer-advanced-label { font-size: var(--sage-fs-xs); color: var(--sage-muted); font-weight: 500; }
.composer-scope-note { font-size: var(--sage-fs-xs); color: var(--sage-muted); }
.composer-advanced-seg { width: 100%; }
.sage-workflow-intake { display: flex; flex-direction: column; gap: 12px; }
.sage-workflow-intake-block { display: flex; flex-direction: column; gap: 6px; }
.sage-workflow-intake-label { font-size: var(--sage-fs-xs); color: var(--sage-muted); font-weight: 500; }
.sage-workflow-intake-pills { display: flex; flex-wrap: wrap; gap: 6px; }
.sage-workflow-intake-rowhead { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sage-workflow-intake-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-workflow-progress { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
.sage-workflow-progress-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: var(--sage-fs-body-sm); }
.sage-workflow-progress-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.sage-workflow-progress-step { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-workflow-progress-step[data-step-state="done"], .sage-workflow-progress-step[data-step-state="active"] { color: var(--sage-ink); }
.sage-workflow-step-index { width: 18px; height: 18px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; font-size: var(--sage-fs-xs); background: var(--sage-surface); border: 1px solid var(--sage-border); flex-shrink: 0; }
.sage-workflow-step-label { font-weight: 500; }
.sage-rail-progress-pill { flex: none; display: inline-flex; align-items: center; justify-content: center; min-height: 28px; padding: 2px 10px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); font-size: var(--sage-fs-xs); color: var(--sage-muted); white-space: nowrap; flex-shrink: 0; cursor: pointer; }
.sage-rail-progress-pill:hover { border-color: var(--sage-brand-border); color: var(--sage-ink); }
.sage-batch-progress, .sage-partial-delivery { display: flex; flex-direction: column; gap: 8px; }
.sage-batch-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.sage-batch-chip { padding: 4px 10px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-xs); background: var(--sage-surface); color: var(--sage-muted); }
.sage-batch-chip[data-batch-state="running"] { border-color: var(--sage-brand-border); color: var(--sage-brand); background: var(--sage-raised); }
.sage-batch-chip[data-batch-state="done"] { color: var(--sage-ink); }
.sage-approval-queue-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.sage-command-preview { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-raised); }
.sage-command-preview-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.sage-command-code { margin: 0; font-size: var(--sage-fs-xs); overflow-x: auto; white-space: pre-wrap; word-break: break-all; }
.sage-approval-diff-preview { font-size: var(--sage-fs-sm); }
.sage-approval-diff-list { list-style: none; margin: 6px 0 0; padding: 6px 8px; border-radius: 6px; background: var(--sage-raised); display: flex; flex-direction: column; gap: 4px; }
.sage-approval-diff-list [data-diff-kind="del"] { color: var(--sage-danger); }
.sage-approval-diff-list [data-diff-kind="add"] { color: var(--sage-brand); }
.approval-snapshot-option { padding-top: 4px; }
.knowledge-coverage-privacy { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border-radius: 6px; background: var(--sage-raised); font-size: var(--sage-fs-sm); color: var(--sage-ink); }
.sage-quote-card { display: flex; flex-direction: column; gap: 10px; }
.sage-quote-rows { display: flex; flex-direction: column; gap: 6px; }
.sage-quote-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; font-size: var(--sage-fs-sm); }
.sage-quote-label { color: var(--sage-muted); flex-shrink: 0; }
.sage-quote-details { padding: 8px 10px; border-radius: 6px; background: var(--sage-raised); display: flex; flex-direction: column; gap: 6px; }
.content-review-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.content-review-diff { display: flex; flex-direction: column; gap: 4px; margin: 6px 0; }
.content-review-diff-del { border-left: 2px solid var(--sage-danger); padding: 4px 8px; border-radius: 6px; background: var(--sage-danger-soft); color: var(--sage-danger); }
.content-review-diff-add { border-left: 2px solid var(--sage-brand); padding: 4px 8px; border-radius: 6px; background: var(--sage-success-soft); color: var(--sage-ink); }
.content-review-proposal-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; }
.delivery-source-verify { padding: 6px 10px; border-radius: 6px; background: var(--sage-raised); }
.delivery-appeal-status { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); }
.delivery-appeal-timeline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.delivery-appeal-step { padding: 2px 8px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-xs); color: var(--sage-muted); }
.delivery-appeal-step.is-done { border-color: var(--sage-brand-border); color: var(--sage-ink); }
.delivery-appeal-step.is-active { border-color: var(--sage-brand); color: var(--sage-brand); font-weight: 500; }
.delivery-next-steps { display: flex; flex-direction: column; gap: 6px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); }
.appeal-modal-section { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; }
.appeal-modal-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.side-chat-quote { margin: 8px 0; padding: 8px 10px; border-left: 2px solid var(--sage-brand); border-radius: 6px; background: var(--sage-raised); font-size: var(--sage-fs-sm); display: flex; flex-direction: column; gap: 4px; }
.side-chat-bubble { padding: 6px 8px; border-radius: 6px; background: var(--sage-raised); margin-bottom: 6px; }
.side-chat-bubble-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
.companion-mode-bar, .companion-capture-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.orch-phase-strip { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
.orch-phase-pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-raised); font-size: var(--sage-fs-xs); }
.orch-legend { font-size: var(--sage-fs-xs); color: var(--sage-muted); margin-bottom: 8px; }
.orch-canvas-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(240px, 320px); gap: 12px; align-items: start; }
.orch-step-inspector { display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.orch-inspector-deps { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.automation-rule-detail { display: flex; flex-direction: column; gap: 12px; }
.automation-detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
.automation-detail-item { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.automation-routing-preview { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); }
.automation-run-inspector-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(240px, 320px); gap: 12px; align-items: start; }
.automation-run-inspector { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.inbox-split-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(280px, 360px); gap: 12px; align-items: start; }
.inbox-decision-pane { display: flex; flex-direction: column; gap: 10px; padding: 14px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.inbox-decision-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.inprogress-kanban-board { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-items: start; }
.inprogress-kanban-col { display: flex; flex-direction: column; gap: 8px; padding: 10px; border: 0; border-radius: 10px; background: var(--sage-raised); }
.inprogress-kanban-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.inprogress-kanban-card { display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.all-tasks-expert-cell { white-space: nowrap; }
.all-tasks-expert-chip { display: inline-flex; align-items: center; gap: 4px; font-size: var(--sage-fs-sm); }
.ws-kpi-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 12px 0; }
.ws-kpi-tile { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); }
.ws-kpi-label { font-size: var(--sage-fs-xs); color: var(--sage-muted); }
.ws-kpi-value { font-size: var(--sage-fs-body); font-weight: 500; color: var(--sage-ink); align-self: flex-start; padding: 0; }
.ws-rules-summary { margin: 0 0 8px; padding: 6px 10px; border-radius: 6px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.search-scope-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 8px; }
.search-highlight { padding: 0 2px; border-radius: 6px; background: var(--sage-raised); color: var(--sage-brand); font-weight: 600; }
.team-lead-badge { border-color: var(--sage-brand-border); color: var(--sage-brand); }
.team-selected-strip { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 8px; border-radius: 6px; background: var(--sage-raised); }
.deliverables-workbench { display: grid; grid-template-columns: minmax(0, 1fr) minmax(280px, 360px); gap: 12px; align-items: start; }
.deliverable-preview-panel { display: flex; flex-direction: column; gap: 10px; padding: 14px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.deliverable-preview-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.deliverable-handoff-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 14px; border-top: 1px solid var(--sage-divider-hairline); }
.deliverable-matter-select { width: auto; min-width: 140px; }
.experts-recommended { border-color: var(--sage-brand-border); }
.wf-roadmap-section { display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); }
.kb-layer-toggle { display: inline-flex; align-items: center; gap: 6px; padding: 0; }
.login-legal-link { display: inline-flex; align-items: center; justify-content: center; min-height: 28px; padding: 0 2px; border: 0; background: transparent; color: var(--sage-brand); text-decoration: underline; cursor: pointer; font: inherit; white-space: nowrap; flex-shrink: 0; }
.inbox-attention-aggregate { display: flex; flex-direction: column; gap: 8px; padding: 12px; margin-bottom: 12px; border: 1px solid var(--sage-brand-border); border-radius: 10px; background: var(--sage-raised); }
.inbox-attention-list { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
.onboarding-other-models { display: flex; flex-direction: column; gap: 10px; padding: 12px; margin-top: 10px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); }
}
`
