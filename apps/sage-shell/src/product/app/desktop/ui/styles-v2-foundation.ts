export const SAGE_V2_FOUNDATION_CSS = `
.sage-desktop .turn-failure-note { margin: 0 0 20px; padding: 12px 16px; border: 1px solid var(--sage-danger); border-radius: var(--sage-radius); background: var(--sage-surface); display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.sage-desktop .turn-failure-label { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-danger); }
.sage-desktop .turn-failure-summary { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .approvals-section { display: flex; flex-direction: column; gap: 8px; margin: 0 32px 16px; padding: 16px 16px; border: 1px solid var(--sage-border); border-left: 3px solid var(--sage-warning); border-left-width: 3px; border-left-style: solid; border-left-color: var(--sage-warning); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .approval-card { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .approval-tool { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); font-weight: 500; }
.sage-desktop .approval-reason { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .approval-actions { display: flex; gap: 12px; }
.sage-desktop .approval-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .model-queue-card { display: flex; flex-direction: column; gap: 8px; margin: 0 32px 16px; padding: 16px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .queue-retry, .sage-desktop .queue-reason { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .side-chats-section, .sage-desktop .session-archive-section, .sage-desktop .terminal-section, .sage-desktop .tool-results-section, .sage-desktop .control-list, .sage-desktop .materials-section, .sage-desktop .orchestration-section { display: flex; flex-direction: column; gap: 8px; margin: 0 32px 12px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .side-chats-section > strong, .sage-desktop .terminal-section > strong, .sage-desktop .tool-results-section > strong, .sage-desktop .session-archive-section > strong, .sage-desktop .control-list > strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .session-drawer-body { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .session-drawer-body > strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .side-chats-section > .text-button, .sage-desktop .session-drawer-body > .text-button { align-self: flex-start; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 4px 12px; }
.sage-desktop .archive-group { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .archive-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-weight: 500; color: var(--sage-ink); }
.sage-desktop .archive-head .text-button { border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 4px 8px; }
.sage-desktop .archive-runs, .sage-desktop .archive-selected, .sage-desktop .side-chats-section ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .archive-runs li, .sage-desktop .archive-selected li, .sage-desktop .side-chats-section li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); }
.sage-desktop .conversation > .control-note, .sage-desktop .conversation-tail > .control-note { margin: 0 32px 12px; padding: 12px 16px; border: 1px dashed var(--sage-border-tertiary); border-radius: var(--sage-radius); background: var(--sage-raised); }
.sage-desktop .control-list ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .control-list li { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .control-item-text { flex: 1; min-width: 0; overflow-wrap: anywhere; color: var(--sage-ink); }
.sage-desktop .control-item-badge { padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-xs); }
.sage-desktop .control-item-scope { flex-basis: 100%; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .control-item-lock { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .control-note { margin: 4px 0 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .tool-results-section ul, .sage-desktop .terminal-section ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .tool-results-section li, .sage-desktop .terminal-section li { display: flex; align-items: center; gap: 8px; }
.sage-desktop .tool-result-row { display: flex; flex-direction: column; align-items: stretch; }
.sage-desktop .tool-result-text { margin: 0; padding: 8px 12px; border: 0; border-radius: var(--sage-radius); background: var(--sage-raised); white-space: pre-wrap; word-break: break-word; font-size: var(--sage-fs-sm); }
.sage-desktop .tool-result-raw > summary { cursor: pointer; color: var(--sage-muted); font-size: var(--sage-fs-sm); padding: 4px 0; }
.sage-desktop .tool-result-raw > summary:hover { color: var(--sage-ink); }
.sage-desktop .tool-result-kvs { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.sage-desktop .tool-result-table th, .sage-desktop .tool-result-table td { border: 1px solid var(--sage-border); padding: 4px 8px; text-align: left; }
.sage-desktop .tool-result-link { color: var(--sage-muted); }
.sage-desktop .tool-result-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .terminal-output { margin: 0; padding: 8px 12px; border: 0; border-radius: var(--sage-radius); background: var(--sage-raised); white-space: pre-wrap; word-break: break-word; font-size: var(--sage-fs-sm); max-height: 260px; overflow: auto; }
.sage-desktop .artifact-kind-note { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .matter-section { display: flex; flex-direction: column; gap: 8px; margin-top: 16px; }
.sage-desktop .matter-section, .sage-desktop .draft-section, .sage-desktop .edit-drafts-section { display: flex; flex-direction: column; gap: 12px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .matter-section h2, .sage-desktop .draft-section h2, .sage-desktop .edit-drafts-section h2 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .matter-drawer { border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-surface); padding: 8px 12px; }
.sage-desktop .matter-drawer > summary { cursor: pointer; font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-muted); padding: 4px 0; }
.sage-desktop .matter-admin-card { display: flex; flex-direction: column; gap: 8px; border: 1px solid var(--sage-border); border-radius: 10px; padding: 12px 12px; margin-top: 8px; }
.sage-desktop .clarifications-section { display: flex; flex-direction: column; gap: 8px; margin: 0 32px 16px; }
.sage-desktop .clarification-card { display: flex; flex-direction: column; gap: 8px; padding: 16px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .clarification-heading { display: flex; align-items: center; gap: 8px; color: var(--sage-ink); font-size: var(--sage-fs-body-sm); font-weight: 500; }
.sage-desktop .clarification-question { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .clarification-header { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .clarification-prompt { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .clarification-detail { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .clarification-options { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .clarification-option { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; text-align: left; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .clarification-option.selected { background: var(--sage-bubble); border-color: var(--sage-brand-border); }
.sage-desktop .clarification-badge { width: 22px; height: 22px; display: inline-grid; place-items: center; border-radius: 6px; background: var(--sage-overlay); color: var(--sage-ink); font-size: var(--sage-fs-xs); flex-shrink: 0; }
.sage-desktop .clarification-custom { width: 100%; resize: vertical; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; padding: 8px 12px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .clarification-footer { display: flex; justify-content: flex-end; }
.sage-desktop .settings-leaves { margin-top: 20px; }
.sage-desktop .settings-leaves h3 { margin: 0 0 8px; font-size: var(--sage-fs-body); font-weight: 600; }
.sage-desktop .settings-leaves ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .settings-leaf { display: flex; flex-direction: column; gap: 4px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; }
.sage-desktop .settings-leaf strong { font-size: var(--sage-fs-body-sm); }
.sage-desktop .settings-leaf-state { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .settings-leaf[data-leaf-state="unavailable"] .settings-leaf-state { color: var(--sage-warning); }
.sage-desktop .settings-leaf small { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .small-menu.context-menu.files-open, .sage-desktop .small-menu.context-menu.submenu-open { overflow: visible; }
.sage-desktop .context-files { position: relative; }
.sage-desktop .context-files-menu, .sage-desktop .context-submenu { position: absolute; left: calc(100% + 6px); bottom: 0; top: auto; min-width: 228px; max-height: min(390px, 60dvh); overflow-y: auto; display: flex; flex-direction: column; background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: 14px; padding: 8px; box-shadow: var(--sage-shadow); z-index: 42; }
.sage-desktop .context-files-search { margin: 8px 8px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; font-size: var(--sage-fs-body-sm); }
.sage-desktop .context-files-note, .sage-desktop .composer-menu-note { margin: 4px 12px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .extensions-page { width: min(1360px, calc(100% - 56px)); margin: 0 auto; display: flex; flex-direction: column; gap: 16px; padding: 28px 0; overflow-y: auto; }
.sage-desktop .extensions-page h1 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; }
.sage-desktop .extensions-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-desktop .extensions-install-row { justify-content: space-between; }
.sage-desktop .extensions-install-tools { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: wrap; }
.sage-desktop .extensions-section-label { font-weight: 500; color: var(--sage-faint); }
.sage-desktop .market-topbar { justify-content: space-between; }
.sage-desktop .market-topbar-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: nowrap; }
.sage-desktop .market-search-slot { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; }
.sage-desktop .market-search-slot .text-button[data-hidden="true"] { visibility: hidden; }
.sage-desktop .market-tabs [role="tab"].active { box-shadow: inset 0 -2px 0 var(--sage-ink); }
.sage-desktop .market-back { padding: 8px 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-overlay); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .market-add { padding: 8px 16px; border: 0; border-radius: 999px; background: var(--sage-action); color: var(--sage-action-text); font-size: var(--sage-fs-body-sm); font-weight: 500; }
.sage-desktop .market-kind { color: var(--sage-brand); }
.sage-desktop .market-filter-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.sage-desktop .market-sort { margin-left: auto; }
.sage-desktop .market-snapshot-card { min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 16px 16px; background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); }
.sage-desktop .extension-detail { display: flex; flex-direction: column; gap: 16px; }
.sage-desktop .extension-detail-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 16px 16px; background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); }
.sage-desktop .extension-detail-section { display: flex; flex-direction: column; gap: 8px; padding: 16px 16px; background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); }
.sage-desktop .extensions-note { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .extensions-count { margin-left: 8px; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .extensions-empty, .sage-desktop .empty-card { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 48px 24px; border: 1px dashed var(--sage-border-tertiary); border-radius: var(--sage-radius); background: var(--sage-surface); font-size: var(--sage-fs-body-sm); color: var(--sage-muted); text-align: center; }
.sage-desktop .extensions-empty strong { font-size: var(--sage-fs-body); font-weight: 500; color: var(--sage-ink); }
.sage-desktop .extensions-add-menu { position: static; margin-top: 4px; display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .extensions-add-menu button { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; text-align: left; }
.sage-desktop .extensions-add-menu strong { font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); }
.sage-desktop .extensions-add-menu small { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .mcp-form { position: relative; display: flex; flex-direction: column; gap: 12px; padding: 24px 24px 16px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); box-shadow: var(--sage-shadow); }
.sage-desktop .mcp-form-header { display: flex; align-items: center; justify-content: space-between; padding-bottom: 12px; border-bottom: 1px solid var(--sage-divider); }
.sage-desktop .mcp-field { display: flex; flex-direction: column; gap: 4px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .mcp-field input, .sage-desktop .mcp-field select, .sage-desktop .mcp-field textarea { border: 1px solid var(--sage-border-tertiary); border-radius: 6px; min-height: 38px; padding: 8px 12px; background: var(--sage-surface); color: var(--sage-ink); font-family: inherit; font-size: var(--sage-fs-body-sm); }
.sage-desktop .mcp-form-footer { display: flex; justify-content: flex-end; gap: 12px; padding-top: 16px; border-top: 1px solid var(--sage-divider); }
.sage-desktop .mcp-discard { position: absolute; inset: 0; display: flex; flex-direction: column; gap: 8px; padding: 24px; background: var(--sage-surface); background: color-mix(in oklab, var(--sage-surface) 72%, transparent); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); border: 0; border-radius: 14px; }
.sage-desktop .mcp-discard p { margin: 0; font-size: var(--sage-fs-body); color: var(--sage-ink); }
.sage-desktop .knowledge-page, .sage-desktop .automation-page { width: min(1360px, calc(100% - 56px)); margin: 0 auto 28px; display: flex; flex-direction: column; gap: 16px; padding: 28px 0; overflow-y: auto; }
.sage-desktop .knowledge-page h1, .sage-desktop .automation-page h1 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; }
.sage-desktop .knowledge-bases { list-style: none; margin: 0; padding: 0; }
.sage-desktop .knowledge-bases > li { min-width: 0; }
.sage-desktop .knowledge-topbar, .sage-desktop .automation-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-desktop .knowledge-topbar, .sage-desktop .collaboration-topbar { padding-bottom: 12px; border-bottom: 1px solid var(--sage-divider-hairline); }
.sage-desktop .knowledge-topbar-tools { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: wrap; }
.sage-desktop .knowledge-topbar-tools input { min-width: 140px; max-width: 240px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .automation-banner { display: flex; flex-direction: row; align-items: center; justify-content: space-between; gap: 12px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .automation-banner div { display: grid; gap: 4px; min-width: 0; }
.sage-desktop .automation-banner span { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .usage-root { position: relative; }
.sage-desktop .usage-menu { width: 100%; display: flex; flex-direction: column; gap: 8px; padding: 12px 12px; }
.sage-desktop .usage-row { font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .usage-actions { display: flex; justify-content: flex-end; gap: 8px; border-top: 1px solid var(--sage-divider-hairline); padding-top: 16px; }
.sage-desktop .page-tabs { display: flex; gap: 16px; }
.sage-desktop .page-tabs [role="tab"] { padding: 8px 12px; border: 0; border-radius: 6px; background: none; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.sage-desktop .page-tabs [role="tab"].active { color: var(--sage-ink); background: var(--sage-overlay); font-weight: 600; }
.sage-desktop .page-tools { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; border: 0; margin: 0; padding: 0; min-width: 0; }
.sage-desktop .page-tools [aria-pressed] { padding: 8px 12px; border: 0; border-radius: 6px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.sage-desktop .page-tools [aria-pressed].active { background: var(--sage-overlay); color: var(--sage-ink); font-weight: 600; }
.sage-desktop .page-tools input { flex: 1; min-width: 140px; max-width: 240px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .page-tools input::placeholder { color: var(--sage-faint); }
.sage-desktop .page-note { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .knowledge-graph { display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .knowledge-graph-toolbar { display: flex; align-items: center; gap: 12px; }
.sage-desktop .knowledge-graph-toolbar input { flex: 0 1 280px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .knowledge-graph-toolbar input::placeholder { color: var(--sage-faint); }
.sage-desktop .knowledge-graph-count { font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .knowledge-graph-filters { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .knowledge-graph-filters button { padding: 4px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; background: none; color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-desktop .knowledge-graph-filters button.active { background: var(--sage-overlay); color: var(--sage-ink); border-color: transparent; font-weight: 600; }
.sage-desktop .knowledge-graph-body { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 16px; align-items: start; }
.sage-desktop .knowledge-graph-canvas { border: 1px solid var(--sage-border-tertiary); border-radius: 14px; background: var(--sage-surface); overflow: hidden; }
.sage-desktop .knowledge-graph-canvas svg { display: block; width: 100%; height: auto; }
.sage-desktop .kg-edge { stroke: var(--sage-divider); stroke-width: 1; }
.sage-desktop .kg-edge-business { stroke: var(--sage-faint); }
.sage-desktop .kg-edge-collab { stroke: var(--sage-border); stroke-dasharray: 4 3; }
.sage-desktop .kg-edge-handoff { stroke: var(--sage-warning); stroke-dasharray: 2 3; }
.sage-desktop .kg-edge-label { font-size: var(--sage-fs-xs); fill: var(--sage-faint); }
.sage-desktop .kg-node { cursor: pointer; }
.sage-desktop .kg-node-circle { stroke: var(--sage-surface); stroke-width: 2; }
.sage-desktop .kg-node-market { fill: var(--sage-accent); }
.sage-desktop .kg-node-competitor { fill: var(--sage-focus); }
.sage-desktop .kg-node-regulation { fill: var(--sage-warning); }
.sage-desktop .kg-node-product { fill: var(--sage-success); }
.sage-desktop .kg-node-channel { fill: var(--sage-muted); }
.sage-desktop .kg-node-matter { fill: var(--sage-ink); }
.sage-desktop .kg-node-expert { fill: var(--sage-overlay); stroke: var(--sage-divider); }
.sage-desktop .kg-node-superseded { stroke: var(--sage-border); stroke-dasharray: 3 2; }
.sage-desktop .kg-node-selected { stroke: var(--sage-ink); stroke-width: 3; }
.sage-desktop .kg-node-label { font-size: var(--sage-fs-xs); fill: var(--sage-surface); font-weight: 600; pointer-events: none; }
.sage-desktop .kg-node-expert .kg-node-label { fill: var(--sage-ink); }
.sage-desktop .kg-node-sub { font-size: var(--sage-fs-xs); fill: var(--sage-muted); pointer-events: none; }
.sage-desktop .knowledge-graph-detail { border: 1px solid var(--sage-border-tertiary); border-radius: 14px; padding: 16px; background: var(--sage-surface); display: flex; flex-direction: column; gap: 8px; max-height: 560px; overflow-y: auto; }
.sage-desktop .knowledge-graph-detail h3 { margin: 0; font-size: var(--sage-fs-section); }
.sage-desktop .knowledge-graph-detail h4 { margin: 8px 0 4px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .knowledge-graph-detail p { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .kg-detail-meta { font-size: var(--sage-fs-sm) !important; color: var(--sage-muted) !important; }
.sage-desktop .kg-facts, .sage-desktop .knowledge-graph-detail ul { margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 8px; font-size: var(--sage-fs-sm); }
.sage-desktop .kg-facts li { display: flex; flex-direction: column; }
.sage-desktop .kg-facts em, .sage-desktop .knowledge-graph-detail li em { font-style: normal; color: var(--sage-faint); font-size: var(--sage-fs-xs); }
.sage-desktop .kg-fact-superseded { color: var(--sage-faint); border-style: dashed; }
.sage-desktop .knowledge-dialog { min-width: 300px; max-width: 440px; display: flex; flex-direction: column; gap: 12px; padding: var(--sage-density-card-padding); background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: 14px; box-shadow: var(--sage-shadow); }
.sage-desktop .knowledge-dialog-header { display: flex; align-items: center; justify-content: space-between; }
.sage-desktop .automation-dialog { box-sizing: border-box; width: min(580px, calc(100vw - 32px)); min-width: 340px; max-width: 580px; max-height: calc(100dvh - 48px); display: flex; flex-direction: column; gap: 12px; overflow: hidden; padding: var(--sage-density-card-padding); background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: 14px; box-shadow: var(--sage-shadow); }
.sage-desktop .automation-check { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .knowledge-scope { display: flex; gap: 16px; border: 0; margin: 0; padding: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .knowledge-scope label { display: flex; align-items: center; gap: 8px; }
.sage-desktop .knowledge-workspace-scope { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.sage-desktop .knowledge-workspace-menu { position: static; margin-top: 4px; }
.sage-desktop .knowledge-chips { display: flex; gap: 8px; flex-wrap: wrap; }
.sage-desktop .knowledge-chip { padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-sm); color: var(--sage-ink); }
.sage-desktop .collaboration-page { width: min(1360px, calc(100% - 56px)); margin: 0 auto 28px; display: flex; flex-direction: column; gap: 16px; padding: 28px 0; overflow-y: auto; }
.sage-desktop .collaboration-page h1 { margin: 0; font-size: var(--sage-fs-display); line-height: 1.28; font-weight: 600; }
.sage-desktop .collaboration-topbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sage-desktop .collaboration-topbar-tools { display: flex; align-items: center; gap: 8px; margin-left: auto; flex-wrap: wrap; }
.sage-desktop .collaboration-topbar-tools input { min-width: 140px; max-width: 220px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .collaboration-topbar-tools input::placeholder { color: var(--sage-faint); }
.sage-desktop .collaboration-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .collaboration-row { min-width: 0; display: flex; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .collaboration-row-main { flex: 1; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "title status" "summary summary" "meta meta"; gap: 4px 12px; padding: 12px 16px; border: 0; background: none; text-align: start; color: var(--sage-ink); font: inherit; cursor: pointer; }
.sage-desktop .collaboration-row-main:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); border-radius: 6px; }
.sage-desktop .collaboration-row-main strong { grid-area: title; font-size: var(--sage-fs-body); font-weight: 600; overflow-wrap: anywhere; }
.sage-desktop .collaboration-row-main > span:nth-of-type(1) { grid-area: summary; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .collaboration-row-main .collaboration-status { grid-area: status; align-self: start; white-space: nowrap; padding: 4px 8px; border-radius: 999px; font-size: var(--sage-fs-xs); color: var(--sage-muted); background: var(--sage-overlay); }
.sage-desktop .collaboration-row-main .collaboration-status.active { color: var(--sage-success); }
.sage-desktop .collaboration-row-main .collaboration-status.waiting { color: var(--sage-warning); }
.sage-desktop .collaboration-row-main .collaboration-status.done { color: var(--sage-faint); }
.sage-desktop .collaboration-row-main .collaboration-meta { grid-area: meta; font-size: var(--sage-fs-sm); color: var(--sage-faint); overflow-wrap: anywhere; }
.sage-desktop .collaboration-run-output { margin: 0; padding: 12px 12px; border: 0; border-radius: var(--sage-radius); background: var(--sage-raised); white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; font-size: var(--sage-fs-sm); max-height: 320px; overflow-y: auto; }
.sage-desktop .collaboration-pending { padding: var(--sage-density-card-padding); border: 1px dashed var(--sage-border); border-radius: var(--sage-radius); color: var(--sage-muted); }
.sage-desktop .collaboration-unavailable { padding: var(--sage-density-card-padding); border: 1px solid var(--sage-danger); border-radius: var(--sage-radius); background: var(--sage-surface); color: var(--sage-danger); }
.sage-desktop .collaboration-unavailable .page-note { color: inherit; }
.sage-desktop .collaboration-detail { display: flex; flex-direction: column; gap: 8px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .collaboration-detail strong { font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .collaboration-detail ul { margin: 0; padding-inline-start: 16px; display: flex; flex-direction: column; gap: 4px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .collaboration-draft { display: flex; flex-direction: column; gap: 12px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .collaboration-draft input, .sage-desktop .collaboration-draft textarea { box-sizing: border-box; width: 100%; min-height: 38px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-raised); color: var(--sage-ink); font: inherit; }
.sage-desktop .collaboration-draft label { display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .collaboration-draft select { box-sizing: border-box; width: 100%; min-height: 38px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-raised); color: var(--sage-ink); font: inherit; }
.sage-desktop .collaboration-draft select:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .collaboration-draft textarea { min-height: 64px; resize: vertical; }
.sage-desktop .collaboration-draft input:focus-visible, .sage-desktop .collaboration-draft textarea:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .collaboration-draft .primary-button { align-self: flex-start; }
@media (max-width: 480px) {
  .sage-desktop .collaboration-page { width: calc(100% - 32px); }
  .sage-desktop .collaboration-row-main { grid-template-columns: minmax(0, 1fr); grid-template-areas: "title" "status" "summary" "meta"; }
  .sage-desktop .collaboration-row-main .collaboration-status { justify-self: start; }
  .sage-desktop .collaboration-topbar-tools input { max-width: none; width: 100%; }
}
.sage-desktop .appearance-menu { position: static; width: 100%; margin: 4px 0 8px; display: flex; flex-direction: column; gap: 8px; padding: 8px 12px; background: var(--sage-raised); border-radius: 10px; border: 1px solid var(--sage-border); box-shadow: none; }
.sage-desktop .appearance-field { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-ink); min-width: 0; }
.sage-desktop .appearance-field select { max-width: 108px; min-width: 0; padding: 4px 8px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); font-size: var(--sage-fs-sm); }
.sage-desktop .appearance-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .diff-hunk { margin-top: 8px; border: 1px solid var(--sage-border); border-radius: 10px; overflow: hidden; }
.sage-desktop .diff-hunk pre { margin: 0; padding: 8px 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--sage-fs-sm); line-height: 1.55; overflow-x: auto; }
.sage-desktop .diff-old { background: color-mix(in oklab, var(--sage-danger) 12%, transparent); color: var(--sage-danger); }
.sage-desktop .diff-new { background: color-mix(in oklab, var(--sage-success) 12%, transparent); color: var(--sage-success); }
.sage-desktop .artifact-rail { width: 300px; flex: 0 0 300px; display: flex; flex-direction: column; gap: 12px; padding: 20px 16px; border-left: 1px solid var(--sage-border); overflow-y: auto; }
.sage-desktop .artifact-rail .side-chats-section, .sage-desktop .artifact-rail .session-archive-section, .sage-desktop .artifact-rail .terminal-section, .sage-desktop .artifact-rail .materials-section, .sage-desktop .artifact-rail .orchestration-section { margin: 0; padding: 0; border: 0; background: transparent; box-shadow: none; }
.sage-desktop .rail-section { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); }
.sage-desktop .rail-section h2 { margin: 0; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-faint); }
.sage-desktop .rail-thread { padding: 0; background: none; border: 0; box-shadow: none; }
.sage-desktop .rail-thread-title { margin: 0; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .rail-thread-updated { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .rail-thread-tool { border-top: 1px solid var(--sage-divider-hairline); padding-top: 8px; margin-top: 8px; }
.sage-desktop .rail-thread-tool > summary { cursor: pointer; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-faint); list-style-position: inside; }
.sage-desktop .rail-thread-tool[open] > summary { margin-bottom: 8px; }
.sage-desktop .rail-participant-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .rail-participant-list li { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: var(--sage-fs-body-sm); }
.sage-desktop .rail-participant-role { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .artifact-rail-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .artifact-empty { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .artifact-card { display: flex; flex-direction: column; gap: 8px; padding: 8px 0; background: none; border: 0; box-shadow: none; }
.sage-desktop .artifact-card + .artifact-card { border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .artifact-card-title { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; min-width: 0; }
.sage-desktop .artifact-name { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .artifact-kind { font-size: var(--sage-fs-xs); color: var(--sage-muted); border: 1px solid var(--sage-border); border-radius: 999px; padding: 4px 8px; white-space: nowrap; }
.sage-desktop .artifact-card-meta { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
.sage-desktop .artifact-card-actions { display: flex; gap: 12px; flex-wrap: wrap; }
.sage-desktop .artifact-menu { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .artifact-menu summary { cursor: pointer; list-style: none; }
.sage-desktop .artifact-menu summary::-webkit-details-marker { display: none; }
.sage-desktop .artifact-menu-body { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding-top: 8px; }
.sage-desktop .artifact-versions-entry { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .artifact-versions-entry > .text-button { padding: 0; }
.sage-desktop .artifact-versions { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; }
.sage-desktop .artifact-versions-title { margin: 0; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .artifact-versions-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .artifact-versions-list { margin: 0; padding-left: 20px; font-size: var(--sage-fs-sm); color: var(--sage-muted); display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .artifact-versions-compare { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .artifact-versions-field { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .artifact-versions-field select { font-size: var(--sage-fs-sm); }
.sage-desktop .artifact-versions-diff { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .artifact-versions-diff-head { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .artifact-versions-hunks { margin: 0; padding: 12px 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-sm); line-height: 1.5; white-space: pre-wrap; word-break: break-word; max-height: 320px; overflow-y: auto; }
.sage-desktop .artifact-hunk-added { display: block; color: var(--sage-success); }
.sage-desktop .artifact-hunk-removed { display: block; color: var(--sage-danger); }
.sage-desktop .artifact-hunk-unchanged { display: block; color: var(--sage-muted); }
.sage-desktop .artifact-preview-status { display: flex; flex-direction: column; gap: 8px; padding: 12px 12px; border: 1px dashed var(--sage-border); border-radius: 10px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .artifact-preview-status p { margin: 0; }
.sage-desktop .conversation { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; overflow-y: auto; scrollbar-gutter: stable; }
.sage-desktop .conversation-tail { display: flex; flex-direction: column; flex-shrink: 0; min-width: 0; width: min(100%, 760px); margin-inline: auto; }
.sage-desktop .message-scroll { min-width: 0; padding: 28px 32px; width: min(100%, 760px); margin-inline: auto; }
.sage-desktop .conversation:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--sage-focus); }
.sage-desktop .user-message { display: flex; justify-content: flex-end; margin-bottom: 24px; font-size: var(--sage-fs-body); line-height: 24px; }
.sage-desktop .user-message > span { min-width: 0; max-width: 85%; padding: 16px 20px; background: var(--sage-action); color: var(--sage-action-text); border: 0; border-radius: 14px; white-space: pre-wrap; overflow-wrap: anywhere; }
.sage-desktop .assistant-heading { display: flex; align-items: center; gap: 12px; margin-bottom: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .assistant-heading strong { font-weight: 600; }
.sage-desktop .reply-body { font-size: var(--sage-fs-body); line-height: 24px; color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .reply-body p { margin: 0 0 12px; }
.sage-desktop .reply-body > :last-child { margin-bottom: 0; }
.sage-desktop .reply-body h1, .sage-desktop .reply-body h2, .sage-desktop .reply-body h3,
.sage-desktop .reply-body h4 { margin: 16px 0 12px; line-height: 1.5; }
.sage-desktop .reply-body h1 { font-size: var(--sage-fs-page); }
.sage-desktop .reply-body h2 { font-size: var(--sage-fs-page); }
.sage-desktop .reply-body h3, .sage-desktop .reply-body h4 { font-size: var(--sage-fs-section); }
.sage-desktop .reply-body ul, .sage-desktop .reply-body ol { margin: 0 0 12px; padding-left: 20px; }
.sage-desktop .reply-body li { margin: 4px 0; }
.sage-desktop .reply-body pre { margin: 0 0 12px; padding: 12px 16px; background: var(--sage-raised); border: 1px solid var(--sage-border); border-radius: 10px; overflow-x: auto; }
.sage-desktop .reply-body pre code { background: none; border: 0; padding: 0; }
.sage-desktop .reply-body code { padding: 4px 4px; background: var(--sage-raised); border: 1px solid var(--sage-border); border-radius: 6px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--sage-fs-sm); }
.sage-desktop .reply-body blockquote { margin: 0 0 12px; padding-left: 12px; border-left: 2px solid var(--sage-border); color: var(--sage-muted); }
.sage-desktop .reply-body table { border-collapse: collapse; margin: 0 0 12px; }
.sage-desktop .reply-body th, .sage-desktop .reply-body td { border: 1px solid var(--sage-border); padding: 8px 12px; }
`
