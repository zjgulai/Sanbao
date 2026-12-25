export const SAGE_V2_FOUNDATION_CSS = `
.sage-desktop {
.turn-failure-note { margin: 0 0 20px; padding: 12px 16px; border: 1px solid var(--sage-danger); border-radius: var(--sage-radius); background: var(--sage-surface); display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.turn-failure-label { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-danger); }
.turn-failure-summary { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); overflow-wrap: anywhere; }
.approvals-section { display: flex; flex-direction: column; gap: 8px; margin: 0 32px 16px; padding: 16px 16px; border: 1px solid var(--sage-border); border-left: 3px solid var(--sage-warning); border-left-width: 3px; border-left-style: solid; border-left-color: var(--sage-warning); border-radius: var(--sage-radius); background: var(--sage-surface); }
.approval-card { display: flex; flex-direction: column; gap: 8px; }
.approval-tool { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); font-weight: 500; }
.approval-reason { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.approval-actions { display: flex; gap: 12px; }
.approval-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.model-queue-card { display: flex; flex-direction: column; gap: 8px; margin: 0 32px 16px; padding: 16px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.queue-retry, .queue-reason { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
}
.sage-desktop .side-chats-section, .sage-desktop .session-archive-section, .sage-desktop .terminal-section, .sage-desktop .tool-results-section, .sage-desktop .control-list, .sage-desktop .materials-section, .sage-desktop .orchestration-section { display: flex; flex-direction: column; gap: 8px; margin: 0 32px 12px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .side-chats-section > strong, .sage-desktop .terminal-section > strong, .sage-desktop .tool-results-section > strong, .sage-desktop .session-archive-section > strong, .sage-desktop .control-list > strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop {
.session-drawer-body { display: flex; flex-direction: column; gap: 8px; }
.session-drawer-body > strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.side-chats-section > .text-button, .session-drawer-body > .text-button { align-self: flex-start; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 4px 12px; }
.archive-group { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; border-top: 1px solid var(--sage-divider-hairline); }
.archive-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-weight: 500; color: var(--sage-ink); }
.archive-head .text-button { border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 4px 8px; }
.archive-runs, .archive-selected, .side-chats-section ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.archive-runs li, .archive-selected li, .side-chats-section li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); }
.conversation > .control-note, .conversation-tail > .control-note { margin: 0 32px 12px; padding: 12px 16px; border: 1px dashed var(--sage-border-tertiary); border-radius: var(--sage-radius); background: var(--sage-raised); }
.control-list ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.control-list li { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.control-item-text { flex: 1; min-width: 0; overflow-wrap: anywhere; color: var(--sage-ink); }
.control-item-badge { padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-xs); }
.control-item-scope { flex-basis: 100%; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.control-item-lock { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.control-note { margin: 4px 0 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.tool-results-section ul, .terminal-section ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.tool-results-section li, .terminal-section li { display: flex; align-items: center; gap: 8px; }
.tool-result-row { display: flex; flex-direction: column; align-items: stretch; }
.tool-result-text { margin: 0; padding: 8px 12px; border: 0; border-radius: var(--sage-radius); background: var(--sage-raised); white-space: pre-wrap; word-break: break-word; font-size: var(--sage-fs-sm); }
.tool-result-raw > summary { cursor: pointer; color: var(--sage-muted); font-size: var(--sage-fs-sm); padding: 4px 0; }
.tool-result-raw > summary:hover { color: var(--sage-ink); }
.tool-result-kvs { display: flex; flex-wrap: wrap; gap: 4px 12px; }
}
.sage-desktop .tool-result-table th, .sage-desktop .tool-result-table td { border: 1px solid var(--sage-border); padding: 4px 8px; text-align: left; }
.sage-desktop {
.tool-result-link { color: var(--sage-muted); }
.tool-result-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.terminal-output { margin: 0; padding: 8px 12px; border: 0; border-radius: var(--sage-radius); background: var(--sage-raised); white-space: pre-wrap; word-break: break-word; font-size: var(--sage-fs-sm); max-height: 260px; overflow: auto; }
.artifact-kind-note { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.matter-section { display: flex; flex-direction: column; gap: 8px; margin-top: 16px; }
.matter-section, .draft-section, .edit-drafts-section { display: flex; flex-direction: column; gap: 12px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.matter-section h2, .draft-section h2, .edit-drafts-section h2 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.matter-drawer { border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-surface); padding: 8px 12px; }
.matter-drawer > summary { cursor: pointer; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-muted); padding: 4px 0; }
.matter-admin-card { display: flex; flex-direction: column; gap: 8px; border: 1px solid var(--sage-border); border-radius: 10px; padding: 12px 12px; margin-top: 8px; }
.clarifications-section { display: flex; flex-direction: column; gap: 8px; margin: 0 32px 16px; }
.clarification-card { display: flex; flex-direction: column; gap: 8px; padding: 16px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.clarification-heading { display: flex; align-items: center; gap: 8px; color: var(--sage-ink); font-size: var(--sage-fs-body-sm); font-weight: 500; }
.clarification-question { display: flex; flex-direction: column; gap: 8px; }
.clarification-header { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.clarification-prompt { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.clarification-detail { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.clarification-options { display: flex; flex-direction: column; gap: 8px; }
.clarification-option { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; text-align: left; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.clarification-option.selected { background: var(--sage-bubble); border-color: var(--sage-brand-border); }
.clarification-badge { width: 22px; height: 22px; display: inline-grid; place-items: center; border-radius: 6px; background: var(--sage-overlay); color: var(--sage-ink); font-size: var(--sage-fs-xs); flex-shrink: 0; }
.clarification-custom { width: 100%; resize: vertical; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; padding: 8px 12px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.clarification-footer { display: flex; justify-content: flex-end; }
.settings-leaves { margin-top: 20px; }
.settings-leaves h3 { margin: 0 0 8px; font-size: var(--sage-fs-body); font-weight: 600; }
.settings-leaves ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.settings-leaf { display: flex; flex-direction: column; gap: 4px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; }
.settings-leaf strong { font-size: var(--sage-fs-body-sm); }
.settings-leaf-state { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.settings-leaf[data-leaf-state="unavailable"] .settings-leaf-state { color: var(--sage-warning); }
.settings-leaf small { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.small-menu.context-menu.files-open, .small-menu.context-menu.submenu-open { overflow: visible; }
.context-files { position: relative; }
.context-files-menu, .context-submenu { position: absolute; left: calc(100% + 6px); bottom: 0; top: auto; min-width: 228px; max-height: min(390px, 60dvh); overflow-y: auto; display: flex; flex-direction: column; background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: 14px; padding: 8px; box-shadow: var(--sage-shadow); z-index: 42; }
.context-files-search { margin: 8px 8px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; font-size: var(--sage-fs-body-sm); }
.context-files-note, .composer-menu-note { margin: 4px 12px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.extensions-page { width: min(1360px, calc(100% - 56px)); margin: 0 auto; display: flex; flex-direction: column; gap: 16px; padding: 28px 0; overflow-y: auto; }
.extensions-page h1 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; }
.extensions-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.extensions-install-row { justify-content: space-between; }
.extensions-install-tools { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: wrap; }
.extensions-section-label { font-weight: 500; color: var(--sage-faint); }
.market-topbar { justify-content: space-between; }
.market-topbar-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: nowrap; }
.market-search-slot { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }
.market-search-slot .text-button[data-hidden="true"] { visibility: hidden; }
.market-tabs [role="tab"].active { box-shadow: inset 0 -2px 0 var(--sage-ink); }
.market-back { padding: 8px 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-overlay); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.market-add { padding: 8px 16px; border: 0; border-radius: 999px; background: var(--sage-action); color: var(--sage-action-text); font-size: var(--sage-fs-body-sm); font-weight: 500; }
.market-kind { color: var(--sage-brand); }
.market-filter-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.market-sort { margin-left: auto; }
.market-snapshot-card { min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 16px 16px; background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); }
.extension-detail { display: flex; flex-direction: column; gap: 16px; }
.extension-detail-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 16px 16px; background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); }
.extension-detail-section { display: flex; flex-direction: column; gap: 8px; padding: 16px 16px; background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); }
.extensions-note { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.extensions-count { margin-left: 8px; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.extensions-empty, .empty-card { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 48px 24px; border: 1px dashed var(--sage-border-tertiary); border-radius: var(--sage-radius); background: var(--sage-surface); font-size: var(--sage-fs-body-sm); color: var(--sage-muted); text-align: center; }
.extensions-empty strong { font-size: var(--sage-fs-body); font-weight: 500; color: var(--sage-ink); }
.extensions-add-menu { position: static; margin-top: 4px; display: flex; flex-direction: column; gap: 4px; }
.extensions-add-menu button { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; text-align: left; }
.extensions-add-menu strong { font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); }
.extensions-add-menu small { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.mcp-form { position: relative; display: flex; flex-direction: column; gap: 12px; padding: 24px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); box-shadow: var(--sage-shadow); }
.mcp-form-header { display: flex; align-items: center; justify-content: space-between; padding-bottom: 12px; border-bottom: 1px solid var(--sage-divider); }
.mcp-field { display: flex; flex-direction: column; gap: 4px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.mcp-field input, .mcp-field select, .mcp-field textarea { border: 1px solid var(--sage-border-tertiary); border-radius: 6px; min-height: 38px; padding: 8px 12px; background: var(--sage-surface); color: var(--sage-ink); font-family: inherit; font-size: var(--sage-fs-body-sm); }
.mcp-form-footer { display: flex; justify-content: flex-end; gap: 12px; padding-top: 16px; border-top: 1px solid var(--sage-divider); }
.mcp-discard { position: absolute; inset: 0; display: flex; flex-direction: column; gap: 8px; padding: 24px; background: var(--sage-surface); background: color-mix(in oklab, var(--sage-surface) 72%, transparent); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); border: 0; border-radius: 14px; }
.mcp-discard p { margin: 0; font-size: var(--sage-fs-body); color: var(--sage-ink); }
.knowledge-page, .automation-page { width: min(1360px, calc(100% - 56px)); margin: 0 auto 28px; display: flex; flex-direction: column; gap: 16px; padding: 28px 0; overflow-y: auto; }
.knowledge-page h1, .automation-page h1 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; }
.knowledge-bases { list-style: none; margin: 0; padding: 0; }
.knowledge-bases > li { min-width: 0; }
.knowledge-topbar, .automation-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.knowledge-topbar, .collaboration-topbar { padding-bottom: 12px; border-bottom: 1px solid var(--sage-divider-hairline); }
.knowledge-topbar-tools { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: wrap; }
.knowledge-topbar-tools input { min-width: 140px; max-width: 240px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.automation-banner { display: flex; flex-direction: row; align-items: center; justify-content: space-between; gap: 12px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.automation-banner div { display: grid; gap: 4px; min-width: 0; }
.automation-banner span { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.usage-root { position: relative; }
.usage-menu { width: 100%; display: flex; flex-direction: column; gap: 8px; padding: 12px 12px; }
.usage-row { font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.usage-actions { display: flex; justify-content: flex-end; gap: 8px; border-top: 1px solid var(--sage-divider-hairline); padding-top: 16px; }
.page-tabs { display: flex; gap: 16px; }
.page-tabs [role="tab"] { padding: 8px 12px; border: 0; border-radius: 6px; background: none; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.page-tabs [role="tab"].active { color: var(--sage-ink); background: var(--sage-overlay); font-weight: 600; }
.page-tools { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; border: 0; margin: 0; padding: 0; min-width: 0; }
.page-tools [aria-pressed] { padding: 8px 12px; border: 0; border-radius: 6px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.page-tools [aria-pressed].active { background: var(--sage-overlay); color: var(--sage-ink); font-weight: 600; }
.page-tools input { flex: 1; min-width: 140px; max-width: 240px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.page-tools input::placeholder { color: var(--sage-faint); }
.page-note { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.knowledge-graph { display: flex; flex-direction: column; gap: 12px; }
.knowledge-graph-toolbar { display: flex; align-items: center; gap: 12px; }
.knowledge-graph-toolbar input { flex: 0 1 280px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.knowledge-graph-toolbar input::placeholder { color: var(--sage-faint); }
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
.knowledge-graph-detail { border: 1px solid var(--sage-border-tertiary); border-radius: 14px; padding: 16px; background: var(--sage-surface); display: flex; flex-direction: column; gap: 8px; max-height: 560px; overflow-y: auto; }
.knowledge-graph-detail h3 { margin: 0; font-size: var(--sage-fs-section); }
.knowledge-graph-detail h4 { margin: 8px 0 4px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.knowledge-graph-detail p { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.kg-detail-meta { font-size: var(--sage-fs-sm) !important; color: var(--sage-muted) !important; }
.kg-facts, .knowledge-graph-detail ul { margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 8px; font-size: var(--sage-fs-sm); }
.kg-facts li { display: flex; flex-direction: column; }
.kg-facts em, .knowledge-graph-detail li em { font-style: normal; color: var(--sage-faint); font-size: var(--sage-fs-xs); }
.kg-fact-superseded { color: var(--sage-faint); border-style: dashed; }
.knowledge-dialog { min-width: 300px; max-width: 440px; display: flex; flex-direction: column; gap: 12px; padding: var(--sage-density-card-padding); background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: 14px; box-shadow: var(--sage-shadow); }
.knowledge-dialog-header { display: flex; align-items: center; justify-content: space-between; }
.automation-dialog { box-sizing: border-box; width: min(580px, calc(100vw - 32px)); min-width: 340px; max-width: 580px; max-height: calc(100dvh - 48px); display: flex; flex-direction: column; gap: 12px; overflow: hidden; padding: var(--sage-density-card-padding); background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: 14px; box-shadow: var(--sage-shadow); }
.automation-check { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.knowledge-scope { display: flex; gap: 16px; border: 0; margin: 0; padding: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.knowledge-scope label { display: flex; align-items: center; gap: 8px; }
.knowledge-workspace-scope { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.knowledge-workspace-menu { position: static; margin-top: 4px; }
.knowledge-chips { display: flex; gap: 8px; flex-wrap: wrap; }
.knowledge-chip { padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-sm); color: var(--sage-ink); }
.collaboration-page { width: min(1360px, calc(100% - 56px)); margin: 0 auto 28px; display: flex; flex-direction: column; gap: 16px; padding: 28px 0; overflow-y: auto; }
.collaboration-page h1 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; }
.collaboration-topbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.collaboration-topbar-tools { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: wrap; }
.collaboration-topbar-tools input { min-width: 140px; max-width: 220px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.collaboration-topbar-tools input::placeholder { color: var(--sage-faint); }
.collaboration-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.collaboration-row { min-width: 0; display: flex; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.collaboration-row-main { flex: 1; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "title status" "summary summary" "meta meta"; gap: 4px 12px; padding: 12px 16px; border: 0; background: none; text-align: start; color: var(--sage-ink); font: inherit; cursor: pointer; }
.collaboration-row-main:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); border-radius: 6px; }
.collaboration-row-main strong { grid-area: title; font-size: var(--sage-fs-body); font-weight: 600; overflow-wrap: anywhere; }
.collaboration-row-main > span:nth-of-type(1) { grid-area: summary; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.collaboration-row-main .collaboration-status { grid-area: status; align-self: start; white-space: nowrap; padding: 4px 8px; border-radius: 999px; font-size: var(--sage-fs-xs); color: var(--sage-muted); background: var(--sage-overlay); }
.collaboration-row-main .collaboration-status.active { color: var(--sage-success); }
.collaboration-row-main .collaboration-status.waiting { color: var(--sage-warning); }
.collaboration-row-main .collaboration-status.done { color: var(--sage-faint); }
.collaboration-row-main .collaboration-meta { grid-area: meta; font-size: var(--sage-fs-sm); color: var(--sage-faint); overflow-wrap: anywhere; }
.collaboration-run-output { margin: 0; padding: 12px 12px; border: 0; border-radius: var(--sage-radius); background: var(--sage-raised); white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; font-size: var(--sage-fs-sm); max-height: 320px; overflow-y: auto; }
.collaboration-pending { padding: var(--sage-density-card-padding); border: 1px dashed var(--sage-border); border-radius: var(--sage-radius); color: var(--sage-muted); }
.collaboration-unavailable { padding: var(--sage-density-card-padding); border: 1px solid var(--sage-danger); border-radius: var(--sage-radius); background: var(--sage-surface); color: var(--sage-danger); }
.collaboration-unavailable .page-note { color: inherit; }
.collaboration-detail { display: flex; flex-direction: column; gap: 8px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.collaboration-detail strong { font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }
.collaboration-detail ul { margin: 0; padding-inline-start: 16px; display: flex; flex-direction: column; gap: 4px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.collaboration-draft { display: flex; flex-direction: column; gap: 12px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.collaboration-draft input, .collaboration-draft textarea { box-sizing: border-box; width: 100%; min-height: 38px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-raised); color: var(--sage-ink); font: inherit; }
.collaboration-draft label { display: flex; flex-direction: column; gap: 4px; }
.collaboration-draft select { box-sizing: border-box; width: 100%; min-height: 38px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-raised); color: var(--sage-ink); font: inherit; }
.collaboration-draft select:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.collaboration-draft textarea { min-height: 64px; resize: vertical; }
.collaboration-draft input:focus-visible, .collaboration-draft textarea:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.collaboration-draft .primary-button { align-self: flex-start; }
}
@media (max-width: 480px) {
  .sage-desktop .collaboration-page { width: calc(100% - 32px); }
  .sage-desktop .collaboration-row-main { grid-template-columns: minmax(0, 1fr); grid-template-areas: "title" "status" "summary" "meta"; }
  .sage-desktop .collaboration-row-main .collaboration-status { justify-self: start; }
  .sage-desktop .collaboration-topbar-tools input { max-width: none; width: 100%; }
}
.sage-desktop {
.appearance-menu { position: static; width: 100%; margin: 4px 0 8px; display: flex; flex-direction: column; gap: 8px; padding: 8px 12px; background: var(--sage-raised); border-radius: 10px; border: 1px solid var(--sage-border); box-shadow: none; }
.appearance-field { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-ink); min-width: 0; }
.appearance-field select { max-width: 108px; min-width: 0; padding: 4px 8px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); font-size: var(--sage-fs-sm); }
.appearance-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.diff-hunk { margin-top: 8px; border: 1px solid var(--sage-border); border-radius: 10px; overflow: hidden; }
.diff-hunk pre { margin: 0; padding: 8px 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--sage-fs-sm); line-height: 1.55; overflow-x: auto; }
.diff-old { background: color-mix(in oklab, var(--sage-danger) 12%, transparent); color: var(--sage-danger); }
.diff-new { background: color-mix(in oklab, var(--sage-success) 12%, transparent); color: var(--sage-success); }
.artifact-rail { width: 300px; flex: 0 0 300px; display: flex; flex-direction: column; gap: 12px; padding: 20px 16px; border-left: 1px solid var(--sage-border); overflow-y: auto; }
.artifact-rail .side-chats-section, .artifact-rail .session-archive-section, .artifact-rail .terminal-section, .artifact-rail .materials-section, .artifact-rail .orchestration-section { margin: 0; padding: 0; border: 0; background: transparent; box-shadow: none; }
.rail-section { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); }
.rail-section h2 { margin: 0; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-faint); }
.rail-thread { padding: 0; background: none; border: 0; box-shadow: none; }
.rail-thread-title { margin: 0; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }
.rail-thread-updated { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.rail-thread-tool { border-top: 1px solid var(--sage-divider-hairline); padding-top: 8px; margin-top: 8px; }
.rail-thread-tool > summary { cursor: pointer; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-faint); list-style-position: inside; }
.rail-thread-tool[open] > summary { margin-bottom: 8px; }
.rail-participant-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.rail-participant-list li { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: var(--sage-fs-body-sm); }
.rail-participant-role { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.artifact-rail-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.artifact-empty { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.artifact-card { display: flex; flex-direction: column; gap: 8px; padding: 8px 0; background: none; border: 0; box-shadow: none; }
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
.artifact-versions { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; }
.artifact-versions-title { margin: 0; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-ink); }
.artifact-versions-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.artifact-versions-list { margin: 0; padding-left: 20px; font-size: var(--sage-fs-sm); color: var(--sage-muted); display: flex; flex-direction: column; gap: 4px; }
.artifact-versions-compare { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.artifact-versions-field { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.artifact-versions-field select { font-size: var(--sage-fs-sm); }
.artifact-versions-diff { display: flex; flex-direction: column; gap: 8px; }
.artifact-versions-diff-head { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.artifact-versions-hunks { margin: 0; padding: 12px 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-sm); line-height: 1.5; white-space: pre-wrap; word-break: break-word; max-height: 320px; overflow-y: auto; }
.artifact-hunk-added { display: block; color: var(--sage-success); }
.artifact-hunk-removed { display: block; color: var(--sage-danger); }
.artifact-hunk-unchanged { display: block; color: var(--sage-muted); }
.artifact-preview-status { display: flex; flex-direction: column; gap: 8px; padding: 12px 12px; border: 1px dashed var(--sage-border); border-radius: 10px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.artifact-preview-status p { margin: 0; }
}
.sage-desktop .conversation { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; overflow-y: auto; scrollbar-gutter: stable; }
.sage-desktop .conversation-tail { display: flex; flex-direction: column; flex-shrink: 0; min-width: 0; width: min(100%, 760px); margin-inline: auto; }
.sage-desktop .message-scroll { min-width: 0; padding: 28px 32px; width: min(100%, 760px); margin-inline: auto; }
.sage-desktop .reply-body { font-size: var(--sage-fs-body); line-height: 24px; color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .user-message > span { min-width: 0; max-width: 85%; padding: 16px 20px; background: var(--sage-action); color: var(--sage-action-text); border: 0; border-radius: 14px; white-space: pre-wrap; overflow-wrap: anywhere; }
.sage-desktop {
.conversation:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--sage-focus); }
.user-message { display: flex; justify-content: flex-end; margin-bottom: 24px; font-size: var(--sage-fs-body); line-height: 24px; }
.assistant-heading { display: flex; align-items: center; gap: 12px; margin-bottom: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.assistant-heading strong { font-weight: 600; }
.reply-body p { margin: 0 0 12px; }
.reply-body > :last-child { margin-bottom: 0; }
.reply-body h1, .reply-body h2, .reply-body h3, .reply-body h4 { margin: 16px 0 12px; line-height: 1.5; }
.reply-body h1 { font-size: var(--sage-fs-page); }
.reply-body h2 { font-size: var(--sage-fs-page); }
.reply-body h3, .reply-body h4 { font-size: var(--sage-fs-section); }
.reply-body ul, .reply-body ol { margin: 0 0 12px; padding-left: 20px; }
.reply-body li { margin: 4px 0; }
.reply-body pre { margin: 0 0 12px; padding: 12px 16px; background: var(--sage-raised); border: 1px solid var(--sage-border); border-radius: 10px; overflow-x: auto; }
.reply-body pre code { background: none; border: 0; padding: 0; }
.reply-body code { padding: 4px 4px; background: var(--sage-raised); border: 1px solid var(--sage-border); border-radius: 6px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--sage-fs-sm); }
.reply-body blockquote { margin: 0 0 12px; padding-left: 12px; border-left: 2px solid var(--sage-border); color: var(--sage-muted); }
.reply-body table { border-collapse: collapse; margin: 0 0 12px; }
.reply-body th, .reply-body td { border: 1px solid var(--sage-border); padding: 8px 12px; }
}
`
