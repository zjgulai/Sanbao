// WSX-01 (ADR-0587 / ADR-0575): standalone stylesheet for the workspace overview grid,
// three-part cards, detail tabs workbench, dual-column rules editor, read-only files tree,
// appearance picker, and narrow-window responsive breakpoints.
// Keep comments outside the template string so shipped CSS bytes stay comment-free.
export const SAGE_DESKTOP_WORKSPACE_CSS: string = [
  `.sage-desktop {
.ws-overview { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.ws-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; min-width: 0; }
.ws-toolbar input { min-width: 220px; flex: 1; max-width: 360px; min-height: 32px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
}`,
  `.sage-desktop .ws-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 16px; min-width: 0; }`,
  `.sage-desktop .ws-card { position: relative; display: flex; flex-direction: column; gap: 12px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); box-shadow: none; min-width: 0; transition: border-color var(--sage-motion), background-color var(--sage-motion); }`,
  `.sage-desktop {
.ws-card:hover { border-color: var(--sage-brand-border); }
.ws-card-head { display: flex; align-items: center; gap: 12px; min-width: 0; }
.ws-card-badge { display: grid; place-items: center; width: 36px; height: 36px; flex-shrink: 0; border-radius: 10px; background: var(--sage-raised); color: var(--sage-muted); }
.ws-card-badge[data-tone="success"] { background: var(--sage-raised); background: color-mix(in oklab, var(--sage-success) 12%, var(--sage-raised)); color: var(--sage-success); }
.ws-card-badge[data-tone="brand"] { background: var(--sage-raised); background: color-mix(in oklab, var(--sage-brand) 12%, var(--sage-raised)); color: var(--sage-brand); }
.ws-card-badge[data-tone="warning"] { background: var(--sage-raised); background: color-mix(in oklab, var(--sage-warning) 12%, var(--sage-raised)); color: var(--sage-warning); }
.ws-card-identity { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1; }
.ws-card-identity strong { font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ws-card-path { font-size: var(--sage-fs-sm); color: var(--sage-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
}`,
  // T-W1-03-DATA B3: the verification badge sits beside the path. A missing path is a warning
  // tone, not a red alarm — the workspace still opens, only its directory is gone.
  `.sage-desktop .ws-path-verification { padding: 4px 8px; border-radius: 999px; border: 1px solid var(--sage-border-tertiary); font-size: var(--sage-fs-xs); color: var(--sage-faint); background: var(--sage-raised); white-space: nowrap; }`,
  `.sage-desktop .ws-path-verification[data-verification="missing"] { border-color: var(--sage-warning); color: var(--sage-warning); }`,  `.sage-desktop .ws-card-desc { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 20px; color: var(--sage-muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }`,
  `.sage-desktop {
.ws-card-desc.is-empty { color: var(--sage-faint); }
.ws-card-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ws-card-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: auto; padding-top: 4px; }
.ws-card-menu { position: absolute; right: 12px; top: calc(100% - 8px); z-index: 20; min-width: 168px; padding: 4px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-surface); box-shadow: var(--sage-shadow); display: flex; flex-direction: column; gap: 4px; }
.ws-card-menu button { width: 100%; text-align: left; padding: 8px 12px; border-radius: 6px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.ws-card-menu button.is-danger { color: var(--sage-danger); }
.ws-detail { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.ws-detail-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; min-width: 0; }
.ws-detail-meta { display: flex; align-items: center; gap: 12px; min-width: 0; flex: 1; }
.ws-detail-head h1 { font-size: var(--sage-fs-page); line-height: 1.4; font-weight: 600; color: var(--sage-ink); }
.ws-detail-actions { position: relative; display: flex; align-items: center; gap: 8px; flex-shrink: 0; flex-wrap: wrap; }
.ws-tabs { display: inline-flex; align-items: center; gap: 4px; padding: 4px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); align-self: flex-start; }
.ws-tab { min-height: 30px; padding: 4px 12px; border-radius: 6px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.ws-tab[aria-selected="true"] { background: var(--sage-surface); color: var(--sage-ink); font-weight: 500; }
.ws-rules-workbench { display: grid; grid-template-columns: 280px minmax(0, 1fr); gap: 16px; align-items: start; min-width: 0; }
.ws-rules-rail { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.ws-rules-editor { display: flex; flex-direction: column; gap: 12px; padding: 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); min-width: 0; }
.ws-rules-editor textarea { width: 100%; min-height: 180px; padding: 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-canvas); font-size: var(--sage-fs-body-sm); line-height: 20px; resize: vertical; }
.ws-rules-history { display: flex; flex-direction: column; gap: 8px; list-style: none; margin: 0; padding: 0; }
.ws-files-panel { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.ws-files-breadcrumbs { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.ws-files-list { list-style: none; margin: 0; padding: 0; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.ws-files-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 16px; border-top: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-body-sm); }
.ws-files-row:first-child { border-top: 0; }
.ws-file-preview { display: flex; flex-direction: column; gap: 12px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); min-width: 0; }
.ws-appearance-picker { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.ws-appearance-options { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ws-appearance-option { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); font-size: var(--sage-fs-body-sm); }
.ws-appearance-option[aria-pressed="true"] { border-color: var(--sage-brand); background: var(--sage-raised); color: var(--sage-ink); font-weight: 500; }
.ws-color-dot { width: 10px; height: 10px; border-radius: 999px; flex-shrink: 0; }
.ws-color-dot[data-tone="success"] { background: var(--sage-success); }
.ws-color-dot[data-tone="brand"] { background: var(--sage-brand); }
.ws-color-dot[data-tone="warning"] { background: var(--sage-warning); }
}`,
  `.sage-desktop .ws-appearance-desc { width: 100%; max-width: none; padding: 8px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); font-size: var(--sage-fs-body-sm); line-height: 20px; }`,
  `.sage-desktop {
.ws-adopt-card { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-raised); }
.ws-adopt-verified { font-size: var(--sage-fs-sm); color: var(--sage-success); font-weight: 500; }
.ws-dialog-field { display: flex; flex-direction: column; gap: 8px; }
.ws-undo-stack { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); min-width: 0; }
.ws-undo-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.ws-undo-bar-main { display: inline-flex; align-items: center; gap: 8px; min-width: 0; }
.ws-undo-bar-main strong { font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.ws-undo-badge { padding: 4px 8px; border-radius: 999px; border: 1px solid var(--sage-border); background: var(--sage-raised); font-size: var(--sage-fs-xs); color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.ws-undo-badge[data-tone="warning"] { border-color: var(--sage-warning); color: var(--sage-warning); background: color-mix(in oklab, var(--sage-warning) 10%, var(--sage-surface)); }
.ws-undo-panel { display: flex; flex-direction: column; gap: 12px; padding-top: 8px; border-top: 1px solid var(--sage-divider-hairline); min-width: 0; }
.ws-undo-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.ws-undo-row { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); min-width: 0; }
.ws-undo-row-main { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.ws-undo-row-main > div { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ws-undo-row-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ws-undo-state-pill { padding: 4px 8px; border-radius: 999px; border: 1px solid var(--sage-border); background: var(--sage-surface); font-size: var(--sage-fs-xs); color: var(--sage-ink); }
.ws-undo-state-pill[data-state="undone"] { border-color: var(--sage-border-tertiary); background: var(--sage-disabled); color: var(--sage-disabled-text); }
.ws-undo-state-pill[data-state="conflict"] { border-color: var(--sage-warning); color: var(--sage-warning); background: color-mix(in oklab, var(--sage-warning) 10%, var(--sage-surface)); }
.ws-undo-conflict { display: flex; flex-direction: column; gap: 8px; padding: 8px 12px; border: 1px solid var(--sage-warning); border-radius: 10px; background: color-mix(in oklab, var(--sage-warning) 8%, var(--sage-surface)); min-width: 0; }
.ws-undo-diff { display: flex; flex-direction: column; gap: 8px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-surface); min-width: 0; }
.ws-xlsx-sheet-wrap { display: flex; flex-direction: column; gap: 8px; overflow-x: auto; min-width: 0; }
.ws-xlsx-preview-table { width: 100%; border-collapse: collapse; font-size: var(--sage-fs-xs); font-variant-numeric: tabular-nums; }
.ws-xlsx-preview-table th, .ws-xlsx-preview-table td { padding: 4px 8px; border: 1px solid var(--sage-border-tertiary); text-align: left; white-space: nowrap; }
.sg-dialog > h2 { margin: 0; font-size: var(--sage-fs-section); line-height: 24px; font-weight: 600; color: var(--sage-ink); }
.sage-business-canvas-storefront-pane { display: flex; flex-direction: column; gap: 12px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); padding: 16px; }
.sage-business-canvas-frame-wrap { border: 1px solid var(--sage-border); border-radius: 14px; overflow: hidden; background: var(--sage-surface); }
.sage-business-canvas-iframe { width: 100%; border: none; display: block; background: var(--sage-canvas); }
}`,
  `@media (max-width: 840px) { .sage-desktop .ws-rules-workbench { grid-template-columns: minmax(0, 1fr); } }`,
  `@media (max-width: 800px) { .sage-desktop .ws-grid { grid-template-columns: minmax(0, 1fr); } }`,
].join('\n')
