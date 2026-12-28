/** BR-04: styles for the shared primitives that had no existing rule. Buttons, icon
 *  buttons and the dialog shell reuse `.sg-button` / `.sg-button-secondary` / `.text-button` /
 *  `.danger-button` / `.icon-button` / `.sg-dialog-backdrop` / `.sg-dialog`; only the new
 *  action row, checkbox and segmented control are declared here. Colours stay on semantic
 *  tokens and the type/radius values stay on the DESIGN.md scale. */
export const SAGE_DESKTOP_UI_CSS: string = `
.sage-desktop {
:is(.sg-status-dot,.sg-choice-chip,.sg-kbd,.sage-workflow-progress-step,.sage-approval-diff-preview,.knowledge-coverage-privacy,.sage-quote-row,.side-chat-quote,.all-tasks-expert-chip){font-size:var(--sage-fs-sm)}
:is(.sg-checkbox,.sg-checkbox-box,.sg-choice-chip){align-items:center;display:inline-flex}
:is(.sg-status-dot-mark,.sg-switch,.sg-choice-chip,.sg-count-badge){border-radius:999px;flex:none}
:is(.sg-dialog-message,.sg-checkbox,.sg-inline-notice,.sg-inline-notice-action,.sage-workflow-progress-head){font-size:var(--sage-fs-body-sm)}
:is(.orch-step-inspector, .automation-detail-item, .automation-run-inspector, .inbox-decision-pane, .inprogress-kanban-card, .deliverable-preview-panel) { display: flex; flex-direction: column; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
:is(.sg-feature-gate, .delivery-appeal-status, .ws-kpi-tile, .wf-roadmap-section, .inbox-attention-aggregate, .onboarding-other-models) { display: flex; flex-direction: column; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); }
:is(.sage-workflow-intake-pills, .sage-batch-chips, .sage-approval-queue-tabs, .content-review-tabs, .appeal-modal-chips, .side-chat-bubble-actions, .orch-inspector-deps, .search-scope-bar) { display: flex; flex-wrap: wrap; gap: 6px; }
:is(.sg-info-popover-trigger,.sage-workflow-step-index),:is(.composer-slash-badge, .sage-batch-chip, .delivery-appeal-step, .orch-phase-pill, .sage-rail-progress-pill, .sg-feature-gate-badge){border:1px solid var(--sage-border);border-radius:999px;font-size:var(--sage-fs-xs)}
:is(.orch-canvas-layout, .automation-run-inspector-layout) { display: grid; grid-template-columns: minmax(0, 1fr) minmax(240px, 320px); gap: 12px; align-items: start; }
:is(.inbox-split-layout, .deliverables-workbench) { display: grid; grid-template-columns: minmax(0, 1fr) minmax(280px, 360px); gap: 12px; align-items: start; }
.icon-button:hover:not(:disabled) { background: var(--sage-raised); color: var(--sage-ink); }
.icon-button:disabled { color: var(--sage-disabled-text); }
.sg-dialog-message{margin:0 0 16px;color:var(--sage-muted);line-height:1.6;overflow-wrap:anywhere}
.sg-dialog-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--sage-divider); }
:is(.sg-dialog-actions, .sg-card-header-actions, .sg-page-header-actions) > *, .sg-button, .text-button, .danger-button { white-space: nowrap; }
:is(.sg-dialog-actions, .sg-card-header-actions, .sg-page-header-actions) > * { flex: none; }
.sg-checkbox{position:relative;gap:8px;min-height:24px;color:var(--sage-ink);line-height:1.5;cursor:pointer}
.sg-checkbox.is-disabled { color: var(--sage-disabled-text); cursor: default; }
.sg-checkbox input { position: absolute; width: 1px; height: 1px; margin: 0; clip-path: inset(50%); overflow: hidden; border: 0; padding: 0; white-space: nowrap; opacity: 1; }
.sg-checkbox-box{justify-content:center;flex-shrink:0;width:16px;height:16px;border:1px solid var(--sage-border);border-radius:6px;background:var(--sage-surface);color:var(--sage-primary-text)}
}
.sage-desktop .sg-checkbox input:checked + .sg-checkbox-box { border-color: var(--sage-primary); background: var(--sage-primary); }
.sage-desktop {
:is(.sg-status-dot,.sg-info-popover-wrap,.sg-info-popover-trigger,.sg-segmented,.sg-switch){display:inline-flex;align-items:center}
.sg-checkbox input:focus-visible + .sg-checkbox-box, .sg-switch:focus-visible, .sg-choice-chip:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sg-checkbox input:disabled + .sg-checkbox-box { border-color: var(--sage-disabled); background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sg-status-dot{gap:6px;color:var(--sage-muted);white-space:nowrap;flex-shrink:0}
.sg-status-dot-mark{width:6px;height:6px;background:var(--sage-faint)}
.sg-status-dot[data-tone="success"] .sg-status-dot-mark { background: var(--sage-success); }
.sg-status-dot[data-tone="warning"] .sg-status-dot-mark { background: var(--sage-warning); }
.sg-status-dot[data-tone="danger"] .sg-status-dot-mark { background: var(--sage-danger); }
.sg-status-dot[data-tone="neutral"] .sg-status-dot-mark { background: var(--sage-faint); }
.sg-status-dot-label { color: inherit; line-height: 1.4; white-space: nowrap; flex-shrink: 0; }
.sg-info-popover-wrap{position:relative}
.sg-info-popover-trigger{justify-content:center;width:16px;height:16px;min-width:16px;min-height:16px;padding:0;background:var(--sage-raised);color:var(--sage-faint);line-height:1;cursor:pointer}
.sg-info-popover-trigger:hover:not(:disabled) { background: var(--sage-overlay); color: var(--sage-ink); }
.sg-info-popover { position: absolute; top: calc(100% + 6px); left: 0; z-index: 52; width: min(280px, calc(100vw - 32px)); padding: 10px 12px; border: 1px solid var(--sage-s4-border); border-radius: 12px; background: var(--sage-s4); color: var(--sage-ink); box-shadow: var(--sage-shadow); font-size: var(--sage-fs-sm); line-height: 1.65; font-weight: 400; text-align: left; }
.sg-segmented{position:relative;flex-wrap:wrap;max-width:100%;gap:2px;padding:3px;border:0;border-radius:10px;background:var(--sage-raised)}
.sg-segmented-thumb { position: absolute; top: 3px; bottom: 3px; left: 0; border-radius: 7px; background: var(--sage-surface); box-shadow: var(--sage-shadow-card); pointer-events: none; transition: transform var(--spring-pill), width var(--spring-pill); z-index: 0; }
.sg-segmented-item { position: relative; z-index: 1; flex: none; min-height: 26px; padding: 4px 12px; border: 0; border-radius: 7px; background: transparent; color: var(--sage-muted); font-size: var(--sage-fs-sm); font-weight: 500; line-height: 1.5; transition: background-color var(--spring-pill), color var(--spring-pill), box-shadow var(--spring-pill), transform var(--tactile-press); }
.sg-segmented-item.is-selected, .sg-segmented > button[aria-pressed="true"], .sg-segmented > button.active { background: var(--sage-surface); color: var(--sage-ink); font-weight: 600; box-shadow: var(--sage-shadow-card); }
.sg-segmented[data-sliding-ready="true"] .sg-segmented-item.is-selected { background: transparent; box-shadow: none; }
.sg-segmented-item:disabled { color: var(--sage-disabled-text); }
.sg-field, .sg-select { width: 100%; min-height: 32px; padding: 6px 12px; border: 1px solid transparent; border-radius: 8px; background: var(--sage-raised); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); line-height: 1.5; transition: background-color var(--spring-pill), border-color var(--spring-pill), box-shadow var(--spring-pill); }
.sg-select { padding-right: 32px; }
.sg-field::placeholder { color: var(--sage-faint); }
:is(.sg-field, .sg-select):is(:focus, :focus-visible) { outline: none; background: var(--sage-surface); border-color: var(--sage-focus); box-shadow: 0 0 0 2px var(--sage-focus); }
:is(.sg-field, .sg-select):disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sg-field.is-invalid { border-color: var(--sage-danger); }
.sg-field-multiline { min-height: 72px; resize: vertical; }
.sg-switch{position:relative;width:36px;height:22px;padding:4px;border:1px solid var(--sage-border);background:var(--sage-raised)}
}
.sage-desktop .sg-switch.is-on { border-color: var(--sage-primary); background: var(--sage-primary); }
.sage-desktop {
.sg-switch:disabled { border-color: var(--sage-disabled); background: var(--sage-disabled); }
.sg-switch-knob { width: 14px; height: 14px; border-radius: 999px; background: var(--sage-primary-text); box-shadow: var(--sage-shadow); }
}
.sage-desktop .sg-switch.is-on .sg-switch-knob { transform: translateX(14px); }
.sage-desktop {
.sg-switch:disabled .sg-switch-knob { background: var(--sage-disabled-text); }
.sg-choice-chip{gap:8px;min-height:28px;padding:4px 12px;border:1px solid var(--sage-border);background:var(--sage-surface);color:var(--sage-muted);line-height:1.5}
}
.sage-desktop .sg-choice-chip:is(.is-selected, [aria-pressed="true"]) { border-color: var(--sage-brand-border); background: var(--sage-raised); color: var(--sage-ink); }
.sage-desktop {
:is(.sg-inline-notice-info,.sage-command-preview,.sage-approval-diff-list,.knowledge-coverage-privacy,.sage-quote-details,.delivery-source-verify,.side-chat-quote,.side-chat-bubble,.automation-routing-preview,.ws-rules-summary,.search-highlight,.team-selected-strip){background:var(--sage-raised);border-radius:6px}
:is(.sg-count-badge,.sg-kbd-group,.sg-kbd,.sg-feature-gate-title-row,.sage-workflow-step-index,.sage-rail-progress-pill,.orch-phase-pill,.all-tasks-expert-chip,.kb-layer-toggle,.login-legal-link){align-items:center;display:inline-flex}
:is(.sage-workflow-progress,.sage-command-preview,.sage-approval-diff-list,.sage-quote-card,.sage-quote-details,.delivery-next-steps,.side-chat-quote,.automation-routing-preview,.inprogress-kanban-col){display:flex;flex-direction:column}
:is(.sg-card-header,.sg-card-header-actions,.sg-inline-notice,.sage-workflow-progress-head,.sage-workflow-progress-step,.knowledge-coverage-privacy,.deliverable-handoff-actions){align-items:center;display:flex;gap:8px}
:is(.sg-kbd,.sage-workflow-step-index,.sage-rail-progress-pill){background:var(--sage-surface);justify-content:center}
:is(.sg-card-header-subtitle,.sg-inline-notice-info,.ws-rules-summary){font-size:var(--sage-fs-sm);color:var(--sage-muted)}
.sg-choice-chip:disabled { border-color: var(--sage-disabled); color: var(--sage-disabled-text); }
.sg-card-flush { padding: 0; overflow: hidden; }
.sg-card-header{padding:12px 16px;border-bottom:1px solid var(--sage-divider-hairline);color:var(--sage-ink)}
.sg-card-header.is-stacked { gap: 12px; }
.sg-card-header-text { display: flex; align-items: center; gap: 8px; min-width: 0; }
.sg-card-header.is-stacked .sg-card-header-text { flex-direction: column; align-items: flex-start; gap: 0; }
.sg-card-header-title { flex: none; font-size: var(--sage-fs-body); font-weight: 500; white-space: nowrap; }
.sg-card-header-subtitle{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sg-card-header-actions{flex:1 1 auto;justify-content:flex-end}
.sg-page-header p { margin: 0; padding-top: 4px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.sg-inline-notice{min-height:34px;padding:8px;color:var(--sage-muted)}
.sg-inline-notice-info{display:inline-flex;gap:8px;padding:8px 12px}
.sg-checkbox-label,.sg-inline-notice-text{min-width:0;overflow-wrap:anywhere}
.sg-inline-notice-action{flex:none;min-height:24px;padding:0 4px;border:0;background:transparent;color:var(--sage-brand)}
.sg-inline-notice-action:hover { color: var(--sage-brand-action-hover); }
.sg-count-badge{justify-content:center;min-width:18px;height:18px;padding:0 4px;font-size:var(--sage-fs-xs);font-weight:600}
.sg-count-badge-brand { background: var(--sage-raised); color: var(--sage-brand); }
.sg-count-badge-accent { background: var(--sage-brand); color: var(--sage-action-text); }
.sg-kbd-group{gap:4px;flex:none}
.sg-kbd{flex:none;min-width:22px;height:22px;padding:0 4px;border:1px solid var(--sage-border);border-bottom-width:2px;border-radius:6px;color:var(--sage-ink)}
.search-dialog { width: min(680px, calc(100vw - 32px)); max-height: calc(100dvh - 48px); overflow: auto; padding: 20px; }
.sg-feature-gate { gap: 8px; padding: 12px 16px; color: var(--sage-ink); }
.sg-feature-gate.is-compact { padding: 8px 12px; gap: 4px; }
.sg-feature-gate-inline { flex-direction: row; align-items: flex-start; gap: 8px; padding: 8px 12px; border-radius: 6px; }
.sg-feature-gate-head, .sage-workflow-intake-rowhead, .inprogress-kanban-head, .deliverable-preview-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sg-feature-gate-title-row{gap:8px;min-width:0;color:var(--sage-ink)}
.sg-feature-gate-title { font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); }
.sg-feature-gate-badge { flex: none; padding: 4px 8px; background: var(--sage-surface); color: var(--sage-brand); line-height: 1.4; font-weight: 500; white-space: nowrap; }
.sg-feature-gate-summary, .sg-feature-gate-guidance { margin: 0; font-size: var(--sage-fs-sm); line-height: 1.5; color: var(--sage-muted); overflow-wrap: anywhere; }
.sg-feature-gate-summary { min-width: 0; }
.sg-feature-gate-guidance { color: var(--sage-faint); }
.composer-slash-badge { margin-left: auto; padding: 2px 6px; color: var(--sage-muted); }
.composer-slash-warning { padding: 2px 6px; border-radius: 999px; font-size: var(--sage-fs-xs); color: var(--sage-danger); background: var(--sage-raised); }
.composer-advanced-task-row { flex-direction: column; align-items: stretch; gap: 6px; padding-bottom: 8px; border-bottom: 1px solid var(--sage-divider-hairline); }
.composer-advanced-label, .sage-workflow-intake-label { font-size: var(--sage-fs-xs); color: var(--sage-muted); font-weight: 500; }
.composer-scope-note, .ws-kpi-label { font-size: var(--sage-fs-xs); color: var(--sage-muted); }
.composer-advanced-seg { width: 100%; }
.sage-workflow-intake, .automation-rule-detail { display: flex; flex-direction: column; gap: 12px; }
.sage-workflow-intake-block, .sage-quote-rows, .appeal-modal-section { display: flex; flex-direction: column; gap: 6px; }
.appeal-modal-section { margin-bottom: 12px; }
.sage-workflow-intake-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-workflow-progress{gap:8px;padding:10px 12px;border:1px solid var(--sage-border-tertiary);border-radius:10px;background:var(--sage-raised)}
.sage-workflow-progress-head{justify-content:space-between}
.sage-workflow-progress-list, .inbox-attention-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.sage-workflow-progress-step{color:var(--sage-muted)}
.sage-workflow-step-index{width:18px;height:18px;flex-shrink:0}
.sage-workflow-step-label { font-weight: 500; }
.sage-rail-progress-pill{flex:none;min-height:28px;padding:2px 10px;color:var(--sage-muted);white-space:nowrap;cursor:pointer}
.sage-batch-progress, .sage-partial-delivery { display: flex; flex-direction: column; gap: 8px; }
.sage-batch-chip { padding: 4px 10px; background: var(--sage-surface); color: var(--sage-muted); }
.composer-slash-badge.is-selected,.sage-batch-chip[data-batch-state="running"]{border-color:var(--sage-brand-border);color:var(--sage-brand);background:var(--sage-raised)}
.sage-workflow-progress-step:is([data-step-state="done"], [data-step-state="active"]),.sage-batch-chip[data-batch-state="done"]{color:var(--sage-ink)}
.sage-command-preview{gap:6px;padding:8px 10px;border:1px solid var(--sage-border)}
.sage-command-preview-head, .companion-mode-bar, .companion-capture-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.sage-command-code { margin: 0; font-size: var(--sage-fs-xs); overflow-x: auto; white-space: pre-wrap; word-break: break-all; }
.sage-approval-diff-list{list-style:none;margin:6px 0 0;padding:6px 8px;gap:4px}
.icon-button-danger,.sg-inline-notice-error,.sage-approval-diff-list [data-diff-kind="del"]{color:var(--sage-danger)}
.sage-approval-diff-list [data-diff-kind="add"] { color: var(--sage-brand); }
.approval-snapshot-option { padding-top: 4px; }
.knowledge-coverage-privacy{justify-content:space-between;padding:6px 10px;color:var(--sage-ink)}
.sage-quote-card{gap:10px}
.sage-quote-row{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.sage-quote-label { color: var(--sage-muted); flex-shrink: 0; }
.sage-quote-details{padding:8px 10px;gap:6px}
.content-review-tabs { margin-bottom: 10px; }
.content-review-diff { display: flex; flex-direction: column; gap: 4px; margin: 6px 0; }
.content-review-diff-del { border-left: 2px solid var(--sage-danger); padding: 4px 8px; border-radius: 6px; background: var(--sage-danger-soft); color: var(--sage-danger); }
.content-review-diff-add { border-left: 2px solid var(--sage-brand); padding: 4px 8px; border-radius: 6px; background: var(--sage-success-soft); color: var(--sage-ink); }
.content-review-proposal-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; }
.delivery-source-verify{padding:6px 10px}
.delivery-appeal-status { gap: 8px; padding: 10px 12px; }
.delivery-appeal-timeline, .inbox-decision-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.delivery-appeal-step { padding: 2px 8px; color: var(--sage-muted); }
.sage-rail-progress-pill:hover,.delivery-appeal-step.is-done{border-color:var(--sage-brand-border);color:var(--sage-ink)}
.delivery-appeal-step.is-active { border-color: var(--sage-brand); color: var(--sage-brand); font-weight: 500; }
.delivery-next-steps{gap:6px;padding-top:12px;border-top:1px solid var(--sage-divider-hairline)}
.side-chat-quote{margin:8px 0;padding:8px 10px;border-left:2px solid var(--sage-brand);gap:4px}
.side-chat-bubble{padding:6px 8px;margin-bottom:6px}
.side-chat-bubble-actions { margin-top: 4px; }
.orch-phase-strip { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
.orch-phase-pill{gap:6px;padding:4px 10px;background:var(--sage-raised)}
.orch-legend { font-size: var(--sage-fs-xs); color: var(--sage-muted); margin-bottom: 8px; }
.orch-inspector-deps, .search-scope-bar { align-items: center; }
.automation-detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
.automation-routing-preview{gap:4px;padding:8px 12px}
.automation-run-inspector { gap: 8px; padding: 12px; }
.inbox-decision-pane, .deliverable-preview-panel { gap: 10px; padding: 14px; }
.inprogress-kanban-board { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-items: start; }
.inprogress-kanban-col{gap:8px;padding:10px;border:0;border-radius:10px;background:var(--sage-raised)}
.inprogress-kanban-card { gap: 6px; padding: 10px; }
.all-tasks-expert-cell { white-space: nowrap; }
.all-tasks-expert-chip{gap:4px}
.ws-kpi-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 12px 0; }
.automation-detail-item,.ws-kpi-tile{gap:4px;padding:10px 12px}
.ws-kpi-value { font-size: var(--sage-fs-body); font-weight: 500; color: var(--sage-ink); align-self: flex-start; padding: 0; }
.ws-rules-summary{margin:0 0 8px;padding:6px 10px}
.search-scope-bar { margin-bottom: 8px; }
.search-highlight{padding:0 2px;color:var(--sage-brand);font-weight:600}
.team-lead-badge { border-color: var(--sage-brand-border); color: var(--sage-brand); }
.team-selected-strip{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:6px 8px}
.deliverable-handoff-actions{flex-wrap:wrap;padding-top:14px;border-top:1px solid var(--sage-divider-hairline)}
.deliverable-matter-select { width: auto; min-width: 140px; }
.experts-recommended { border-color: var(--sage-brand-border); }
.orch-step-inspector,.wf-roadmap-section{gap:10px;padding:12px}
.kb-layer-toggle{gap:6px;padding:0}
.login-legal-link{justify-content:center;min-height:28px;padding:0 2px;border:0;background:transparent;color:var(--sage-brand);text-decoration:underline;cursor:pointer;font:inherit;white-space:nowrap;flex-shrink:0}
.inbox-attention-aggregate { gap: 8px; padding: 12px; margin-bottom: 12px; border-color: var(--sage-brand-border); }
.onboarding-other-models { gap: 10px; padding: 12px; margin-top: 10px; }
}
`
