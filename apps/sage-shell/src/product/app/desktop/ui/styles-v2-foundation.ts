export const SAGE_V2_FOUNDATION_CSS = `
.sage-desktop {
:is(.extensions-page, .knowledge-page, .automation-page, .collaboration-page) { width: min(1360px, calc(100% - 56px)); margin: 0 auto 28px; display: flex; flex-direction: column; gap: 16px; padding: 28px 0; overflow-y: auto; }
.extensions-page { margin-bottom: 0; }
:is(.extensions-page, .knowledge-page, .automation-page, .collaboration-page) h1 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; }
:is(.turn-failure-note, .approvals-section, .model-queue-card, .matter-section, .draft-section, .edit-drafts-section, .clarification-card, .market-snapshot-card, .extension-detail-header, .extension-detail-section, .automation-banner, .collaboration-detail, .collaboration-draft, .rail-section) { border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
:is(.turn-failure-note, .approvals-section, .approval-card, .model-queue-card, .session-drawer-body, .archive-group, .matter-section, .matter-admin-card, .clarifications-section, .clarification-card, .clarification-question, .clarification-options, .extension-detail-section, .knowledge-graph-detail, .collaboration-detail, .rail-section, .artifact-card, .artifact-versions, .artifact-versions-diff, .artifact-preview-status) { display: flex; flex-direction: column; gap: 8px; }
:is(.archive-runs, .archive-selected, .side-chats-section ul, .control-list ul, .tool-results-section ul, .terminal-section ul, .settings-leaves ul, .collaboration-list, .rail-participant-list) { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
:is(.queue-retry, .queue-reason, .approval-note, .control-note, .tool-result-note, .artifact-kind-note, .clarification-header, .clarification-detail, .appearance-note, .rail-thread-updated, .artifact-versions-note, .artifact-versions-diff-head) { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.turn-failure-note { margin: 0 0 20px; padding: 12px 16px; border-color: var(--sage-danger); min-width: 0; }
.turn-failure-label { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-danger); }
.turn-failure-summary { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); overflow-wrap: anywhere; }
.approvals-section { margin: 0 32px 16px; padding: 16px; border-left: 3px solid var(--sage-warning); }
.approval-tool { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); font-weight: 500; }
.approval-reason { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.approval-actions { display: flex; gap: 12px; }
.model-queue-card { margin: 0 32px 16px; padding: 16px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
:is(.side-chats-section, .session-archive-section, .terminal-section, .tool-results-section, .control-list, .materials-section, .orchestration-section) { display: flex; flex-direction: column; gap: 8px; margin: 0 32px 12px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
:is(.side-chats-section, .terminal-section, .tool-results-section, .session-archive-section, .control-list, .session-drawer-body) > strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
:is(.side-chats-section, .session-drawer-body) > .text-button { align-self: flex-start; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 4px 12px; }
.archive-group { padding-top: 8px; border-top: 1px solid var(--sage-divider-hairline); }
.archive-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-weight: 500; color: var(--sage-ink); }
.archive-head .text-button { border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 4px 8px; }
:is(.archive-runs, .archive-selected, .side-chats-section) li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); }
:is(.conversation, .conversation-tail) > .control-note { margin: 0 32px 12px; padding: 12px 16px; border: 1px dashed var(--sage-border-tertiary); border-radius: var(--sage-radius); background: var(--sage-raised); }
.control-list li { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.control-item-text { flex: 1; min-width: 0; overflow-wrap: anywhere; color: var(--sage-ink); }
.control-item-badge { padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-xs); }
.control-item-scope { flex-basis: 100%; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.control-item-lock { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.control-note { margin-top: 4px; }
:is(.tool-results-section, .terminal-section) li { display: flex; align-items: center; gap: 8px; }
.tool-result-row { display: flex; flex-direction: column; align-items: stretch; }
.tool-result-text, .terminal-output { margin: 0; padding: 8px 12px; border: 0; border-radius: var(--sage-radius); background: var(--sage-raised); white-space: pre-wrap; word-break: break-word; font-size: var(--sage-fs-sm); }
.terminal-output { max-height: 260px; overflow: auto; }
.tool-result-raw > summary { cursor: pointer; color: var(--sage-muted); font-size: var(--sage-fs-sm); padding: 4px 0; }
.tool-result-raw > summary:hover { color: var(--sage-ink); }
.tool-result-kvs { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.tool-result-table :is(th, td) { border: 1px solid var(--sage-border); padding: 4px 8px; text-align: left; }
.tool-result-link { color: var(--sage-muted); }
.matter-section { margin-top: 16px; }
:is(.matter-section, .draft-section, .edit-drafts-section) { display: flex; flex-direction: column; gap: 12px; padding: var(--sage-density-card-padding); }
:is(.matter-section, .draft-section, .edit-drafts-section) h2 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.matter-drawer { border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-surface); padding: 8px 12px; }
.matter-drawer > summary { cursor: pointer; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-muted); padding: 4px 0; }
.matter-admin-card { border: 1px solid var(--sage-border); border-radius: 10px; padding: 12px; margin-top: 8px; }
.clarifications-section { margin: 0 32px 16px; }
.clarification-card { padding: 16px; }
.clarification-heading { display: flex; align-items: center; gap: 8px; color: var(--sage-ink); font-size: var(--sage-fs-body-sm); font-weight: 500; }
.clarification-prompt { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.clarification-option { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; text-align: left; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.clarification-option.selected { background: var(--sage-bubble); border-color: var(--sage-brand-border); }
.clarification-badge { width: 22px; height: 22px; display: inline-grid; place-items: center; border-radius: 6px; background: var(--sage-overlay); color: var(--sage-ink); font-size: var(--sage-fs-xs); flex-shrink: 0; }
.clarification-custom { width: 100%; resize: vertical; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; padding: 8px 12px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.clarification-footer { display: flex; justify-content: flex-end; }
.settings-leaves { margin-top: 20px; }
.settings-leaves h3 { margin: 0 0 8px; font-size: var(--sage-fs-body); font-weight: 600; }
.settings-leaf { display: flex; flex-direction: column; gap: 4px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; }
.settings-leaf strong { font-size: var(--sage-fs-body-sm); }
.settings-leaf-state, .settings-leaf small { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.settings-leaf[data-leaf-state="unavailable"] .settings-leaf-state { color: var(--sage-warning); }
.small-menu.context-menu:is(.files-open, .submenu-open) { overflow: visible; }
.context-files { position: relative; }
.context-files-menu, .context-submenu { position: absolute; left: calc(100% + 6px); bottom: 0; top: auto; min-width: 228px; max-height: min(390px, 60dvh); overflow-y: auto; display: flex; flex-direction: column; background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: 14px; padding: 8px; box-shadow: var(--sage-shadow); z-index: 42; }
.context-files-search { margin: 8px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; font-size: var(--sage-fs-body-sm); }
.context-files-note, .composer-menu-note { margin: 4px 12px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.extensions-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.extensions-install-row, .market-topbar { justify-content: space-between; }
.extensions-install-tools, .collaboration-topbar-tools { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: wrap; }
.extensions-section-label { font-weight: 500; color: var(--sage-faint); }
.market-topbar-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: nowrap; }
.market-search-slot { display: flex; align-items: center; gap: 8px; flex: none; }
.market-search-slot .text-button[data-hidden="true"] { visibility: hidden; }
.market-tabs [role="tab"].active { box-shadow: inset 0 -2px 0 var(--sage-ink); }
.market-kind { color: var(--sage-brand); }
.market-filter-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.market-sort { margin-left: auto; }
.market-snapshot-card { min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 16px; }
.extension-detail { display: flex; flex-direction: column; gap: 16px; }
.extension-detail-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 16px; }
.extension-detail-section { padding: 16px; }
.extensions-note { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.extensions-count { margin-left: 8px; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.extensions-empty, .empty-card { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 48px 24px; border: 1px dashed var(--sage-border-tertiary); border-radius: var(--sage-radius); background: var(--sage-surface); font-size: var(--sage-fs-body-sm); color: var(--sage-muted); text-align: center; }
.extensions-empty strong { font-size: var(--sage-fs-body); font-weight: 500; color: var(--sage-ink); }
.extensions-add-menu {
position: static; margin-top: 4px; display: flex; flex-direction: column; gap: 4px;
button { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; text-align: left; }
strong { font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); }
small { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
}
.mcp-form { position: relative; display: flex; flex-direction: column; gap: 12px; padding: 24px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); box-shadow: var(--sage-shadow); }
.mcp-form-header { display: flex; align-items: center; justify-content: space-between; padding-bottom: 12px; border-bottom: 1px solid var(--sage-divider); }
.mcp-field { display: flex; flex-direction: column; gap: 4px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.mcp-field :is(input, select, textarea) { border: 1px solid var(--sage-border-tertiary); border-radius: 6px; min-height: 38px; padding: 8px 12px; background: var(--sage-surface); color: var(--sage-ink); font-family: inherit; font-size: var(--sage-fs-body-sm); }
.mcp-form-footer { display: flex; justify-content: flex-end; gap: 12px; padding-top: 16px; border-top: 1px solid var(--sage-divider); }
.mcp-discard { position: absolute; inset: 0; display: flex; flex-direction: column; gap: 8px; padding: 24px; background: color-mix(in oklab, var(--sage-surface) 72%, transparent); backdrop-filter: blur(18px); border: 0; border-radius: 14px; }
.mcp-discard p { margin: 0; font-size: var(--sage-fs-body); color: var(--sage-ink); }
.knowledge-bases { list-style: none; margin: 0; padding: 0; }
.knowledge-bases > li { min-width: 0; }
.knowledge-topbar, .automation-header, .collaboration-topbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.knowledge-topbar, .collaboration-topbar { padding-bottom: 8px; }
.automation-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: var(--sage-density-card-padding); }
.automation-banner div { display: grid; gap: 4px; min-width: 0; }
.automation-banner span { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.usage-root { position: relative; }
.usage-row { font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.usage-actions { display: flex; justify-content: flex-end; gap: 8px; border-top: 1px solid var(--sage-divider-hairline); padding-top: 16px; }
.page-tools { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; border: 0; margin: 0; padding: 0; min-width: 0; }
.page-tools [aria-pressed] { padding: 8px 12px; border: 0; border-radius: 6px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.page-tools [aria-pressed].active { background: var(--sage-overlay); color: var(--sage-ink); font-weight: 600; }
.page-tools input::placeholder, .knowledge-graph-toolbar input::placeholder, .collaboration-topbar-tools input::placeholder { color: var(--sage-faint); }
.page-note { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 1.65; color: var(--sage-muted); overflow-wrap: anywhere; }
.knowledge-graph { display: flex; flex-direction: column; gap: 12px; }
.knowledge-graph-toolbar { display: flex; align-items: center; gap: 12px; }
.knowledge-graph-toolbar input { flex: 0 1 280px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.knowledge-graph-count { font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.knowledge-graph-filters { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.knowledge-graph-filters button { padding: 4px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; background: none; color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.knowledge-graph-filters button.active { background: var(--sage-overlay); color: var(--sage-ink); border-color: transparent; font-weight: 600; }
.knowledge-graph-body { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 16px; align-items: start; }
.knowledge-graph-canvas { border: 1px solid var(--sage-border-tertiary); border-radius: 14px; background: var(--sage-surface); overflow: hidden; }
.knowledge-graph-canvas svg { display: block; width: 100%; height: auto; }
.kg-edge { stroke: var(--sage-divider); stroke-width: 1; }
.kg-edge-business { stroke: var(--sage-faint); }
.kg-edge-collab { stroke: var(--sage-border); stroke-dasharray: 4 3; }
.kg-edge-handoff { stroke: var(--sage-warning); stroke-dasharray: 2 3; }
.kg-edge-label { font-size: var(--sage-fs-xs); fill: var(--sage-faint); }
.kg-node { cursor: pointer; }
.kg-node-circle { stroke: var(--sage-surface); stroke-width: 2; }
.kg-node-market { fill: var(--sage-accent); }
.kg-node-competitor { fill: var(--sage-focus); }
.kg-node-regulation { fill: var(--sage-warning); }
.kg-node-product { fill: var(--sage-success); }
.kg-node-channel { fill: var(--sage-muted); }
.kg-node-matter { fill: var(--sage-ink); }
.kg-node-expert { fill: var(--sage-overlay); stroke: var(--sage-divider); }
.kg-node-superseded { stroke: var(--sage-border); stroke-dasharray: 3 2; }
.kg-node-selected { stroke: var(--sage-ink); stroke-width: 3; }
.kg-node-label { font-size: var(--sage-fs-xs); fill: var(--sage-surface); font-weight: 600; pointer-events: none; }
.kg-node-expert .kg-node-label { fill: var(--sage-ink); }
.kg-node-sub { font-size: var(--sage-fs-xs); fill: var(--sage-muted); pointer-events: none; }
.knowledge-graph-detail {
border: 1px solid var(--sage-border-tertiary); border-radius: 14px; padding: 16px; background: var(--sage-surface); max-height: 560px; overflow-y: auto;
h3 { margin: 0; font-size: var(--sage-fs-section); }
h4 { margin: 8px 0 4px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
p { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
}
.kg-detail-meta { font-size: var(--sage-fs-sm) !important; color: var(--sage-muted) !important; }
.kg-facts, .knowledge-graph-detail ul { margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 8px; font-size: var(--sage-fs-sm); }
.kg-facts li { display: flex; flex-direction: column; }
.kg-facts em, .knowledge-graph-detail li em { font-style: normal; color: var(--sage-faint); font-size: var(--sage-fs-xs); }
.kg-fact-superseded { color: var(--sage-faint); border-style: dashed; }
.knowledge-dialog, .automation-dialog { display: flex; flex-direction: column; gap: 12px; padding: var(--sage-density-card-padding); background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: 14px; box-shadow: var(--sage-shadow); }
.knowledge-dialog { min-width: 300px; max-width: 440px; }
.knowledge-dialog-header { display: flex; align-items: center; justify-content: space-between; }
.automation-dialog { box-sizing: border-box; width: min(580px, calc(100vw - 32px)); min-width: 340px; max-width: 580px; max-height: calc(100dvh - 48px); overflow: hidden; }
.automation-check { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.knowledge-scope { display: flex; gap: 16px; border: 0; margin: 0; padding: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.knowledge-scope label { display: flex; align-items: center; gap: 8px; }
.knowledge-workspace-scope { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.knowledge-workspace-menu { position: static; margin-top: 4px; }
.knowledge-chips { display: flex; gap: 8px; flex-wrap: wrap; }
.knowledge-chip { padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-sm); color: var(--sage-ink); }
.collaboration-topbar-tools input { min-width: 140px; max-width: 220px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.collaboration-row { min-width: 0; display: flex; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.collaboration-row-main {
flex: 1; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "title status" "summary summary" "meta meta"; gap: 4px 12px; padding: 12px 16px; border: 0; background: none; text-align: start; color: var(--sage-ink); font: inherit; cursor: pointer;
&:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); border-radius: 6px; }
strong { grid-area: title; font-size: var(--sage-fs-body); font-weight: 600; overflow-wrap: anywhere; }
> span:nth-of-type(1) { grid-area: summary; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.collaboration-status { grid-area: status; align-self: start; white-space: nowrap; padding: 4px 8px; border-radius: 999px; font-size: var(--sage-fs-xs); color: var(--sage-muted); background: var(--sage-overlay); }
.collaboration-status.active { color: var(--sage-success); }
.collaboration-status.waiting { color: var(--sage-warning); }
.collaboration-status.done { color: var(--sage-faint); }
.collaboration-meta { grid-area: meta; font-size: var(--sage-fs-sm); color: var(--sage-faint); overflow-wrap: anywhere; }
}
.collaboration-run-output { margin: 0; padding: 12px; border: 0; border-radius: var(--sage-radius); background: var(--sage-raised); white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; font-size: var(--sage-fs-sm); max-height: 320px; overflow-y: auto; }
.collaboration-pending { padding: var(--sage-density-card-padding); border: 1px dashed var(--sage-border); border-radius: var(--sage-radius); color: var(--sage-muted); }
.collaboration-unavailable { padding: var(--sage-density-card-padding); border: 1px solid var(--sage-danger); border-radius: var(--sage-radius); background: var(--sage-surface); color: var(--sage-danger); }
.collaboration-unavailable .page-note { color: inherit; }
.collaboration-detail { padding: var(--sage-density-card-padding); }
.collaboration-detail strong { font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }
.collaboration-detail ul { margin: 0; padding-inline-start: 16px; display: flex; flex-direction: column; gap: 4px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.collaboration-draft {
display: flex; flex-direction: column; gap: 12px; padding: var(--sage-density-card-padding);
:is(input, textarea, select) { box-sizing: border-box; width: 100%; min-height: 36px; padding: 6px 12px; border: 1px solid transparent; border-radius: 8px; background: var(--sage-raised); color: var(--sage-ink); font: inherit; }
label { display: flex; flex-direction: column; gap: 4px; }
textarea { min-height: 64px; resize: vertical; }
.primary-button { align-self: flex-start; }
}
.appearance-menu { position: static; width: 100%; margin: 4px 0 8px; display: flex; flex-direction: column; gap: 8px; padding: 8px 12px; background: var(--sage-raised); border-radius: 10px; border: 1px solid var(--sage-border); box-shadow: none; }
.appearance-field { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-ink); min-width: 0; }
.appearance-field select { max-width: 108px; min-width: 0; padding: 4px 8px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); font-size: var(--sage-fs-sm); }
.diff-hunk { margin-top: 8px; border: 1px solid var(--sage-border); border-radius: 10px; overflow: hidden; }
.diff-hunk pre { margin: 0; padding: 8px 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--sage-fs-sm); line-height: 1.55; overflow-x: auto; }
.diff-old { background: color-mix(in oklab, var(--sage-danger) 12%, transparent); color: var(--sage-danger); }
.diff-new { background: color-mix(in oklab, var(--sage-success) 12%, transparent); color: var(--sage-success); }
.artifact-rail { width: 300px; flex: 0 0 300px; display: flex; flex-direction: column; gap: 12px; padding: 20px 16px; border-left: 1px solid var(--sage-border); overflow-y: auto; }
.artifact-rail :is(.side-chats-section, .session-archive-section, .terminal-section, .materials-section, .orchestration-section) { margin: 0; padding: 0; border: 0; background: transparent; box-shadow: none; }
.rail-section { padding: 12px 16px; }
.rail-section h2 { margin: 0; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-faint); }
.rail-thread { padding: 0; background: none; border: 0; box-shadow: none; }
.rail-thread-title { margin: 0; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }
.rail-thread-updated { overflow-wrap: anywhere; }
.rail-thread-tool { border-top: 1px solid var(--sage-divider-hairline); padding-top: 8px; margin-top: 8px; }
.rail-thread-tool > summary { cursor: pointer; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-faint); list-style-position: inside; }
.rail-thread-tool[open] > summary { margin-bottom: 8px; }
.rail-participant-list li { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: var(--sage-fs-body-sm); }
.rail-participant-role { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.artifact-rail-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.artifact-empty { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.artifact-card { padding: 8px 0; background: none; border: 0; box-shadow: none; }
.artifact-card + .artifact-card { border-top: 1px solid var(--sage-divider-hairline); }
.artifact-card-title { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; min-width: 0; }
.artifact-name { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); overflow-wrap: anywhere; }
.artifact-kind { font-size: var(--sage-fs-xs); color: var(--sage-muted); border: 1px solid var(--sage-border); border-radius: 999px; padding: 4px 8px; white-space: nowrap; }
.artifact-card-meta { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.artifact-card-actions { display: flex; gap: 12px; flex-wrap: wrap; }
.artifact-menu { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.artifact-menu summary { cursor: pointer; list-style: none; }
.artifact-menu summary::-webkit-details-marker { display: none; }
.artifact-menu-body { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding-top: 8px; }
.artifact-versions-entry { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.artifact-versions-entry > .text-button { padding: 0; }
.artifact-versions { padding-top: 8px; }
.artifact-versions-title { margin: 0; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-ink); }
.artifact-versions-list { margin: 0; padding-left: 20px; font-size: var(--sage-fs-sm); color: var(--sage-muted); display: flex; flex-direction: column; gap: 4px; }
.artifact-versions-compare { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.artifact-versions-field { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.artifact-versions-field select { font-size: var(--sage-fs-sm); }
.artifact-versions-hunks { margin: 0; padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-sm); line-height: 1.5; white-space: pre-wrap; word-break: break-word; max-height: 320px; overflow-y: auto; }
.artifact-hunk-added { display: block; color: var(--sage-success); }
.artifact-hunk-removed { display: block; color: var(--sage-danger); }
.artifact-hunk-unchanged { display: block; color: var(--sage-muted); }
.artifact-preview-status { padding: 12px; border: 1px dashed var(--sage-border); border-radius: 10px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.artifact-preview-status p { margin: 0; }
.conversation:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--sage-focus); }
.user-message { display: flex; justify-content: flex-end; margin-bottom: 24px; font-size: var(--sage-fs-body); line-height: 24px; }
.reply-body > :last-child { margin-bottom: 0; }
.reply-body pre { margin: 0 0 12px; padding: 12px 16px; background: var(--sage-raised); border: 1px solid var(--sage-border); border-radius: 10px; overflow-x: auto; }
.reply-body table { border-collapse: collapse; margin: 0 0 12px; }
.reply-body :is(th, td) { border: 1px solid var(--sage-border); padding: 8px 12px; }
}
@media (max-width: 480px) {
  .sage-desktop {
    .collaboration-page { width: calc(100% - 32px); }
    .collaboration-row-main { grid-template-columns: minmax(0, 1fr); grid-template-areas: "title" "status" "summary" "meta"; }
    .collaboration-row-main .collaboration-status { justify-self: start; }
    .collaboration-topbar-tools input { max-width: none; width: 100%; }
  }
}
.sage-desktop .conversation { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; overflow-y: auto; scrollbar-gutter: stable; }
.sage-desktop .conversation-tail { display: flex; flex-direction: column; flex-shrink: 0; min-width: 0; width: min(100%, 760px); margin-inline: auto; }
.sage-desktop .message-scroll { min-width: 0; padding: 28px 32px; width: min(100%, 760px); margin-inline: auto; }
.sage-desktop .user-message > span { min-width: 0; max-width: 85%; padding: 16px 20px; background: var(--sage-action); color: var(--sage-action-text); border: 0; border-radius: 14px; white-space: pre-wrap; overflow-wrap: anywhere; }
`
