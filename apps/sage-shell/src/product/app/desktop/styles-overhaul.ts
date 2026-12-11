/** Wave 139 (ADR-0429 D68): Component Class Coverage & Impeccable Overhaul Styles. */
export const SAGE_DESKTOP_OVERHAUL_CSS: string = `
.sage-desktop .md-link { color: var(--sage-link); }
.sage-desktop .md-link { text-decoration: underline; text-underline-offset: 2px; }
.sage-desktop .md-cites { display: flex; flex-wrap: wrap; gap: 8px; margin: 4px 0 12px; }
.sage-desktop .md-cite-chip { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; padding: 4px 8px; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; font-size: var(--sage-fs-xs); line-height: 18px; color: var(--sage-muted); background: var(--sage-raised); cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sage-desktop .md-cite-chip:hover { color: var(--sage-brand); border-color: var(--sage-brand); }
.sage-desktop .composer-goal-chip { border-color: var(--sage-brand); }
.sage-desktop .session-command-result { margin: 12px 0; padding: 12px 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .session-command-result > strong { display: block; margin-bottom: 4px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .session-command-result-failed > strong { color: var(--sage-warning); }
.sage-desktop .home-top-actions { display: inline-flex; align-items: center; gap: 12px; }
.sage-desktop .reply-actions { display: inline-flex; align-items: center; gap: 8px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .reply-actions .icon-button { width: auto; padding: 4px 8px; gap: 4px; }
.sage-desktop .icon-button-text { font-size: var(--sage-fs-sm); line-height: 1.35; }
.sage-desktop .session-turn-status { margin: 12px 0; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .session-turn-headline { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .session-turn-status[data-status="running"] .session-turn-headline { color: var(--sage-ink); }
.sage-desktop .session-turn-steps summary { cursor: pointer; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .session-step-list { margin: 8px 0 0; padding: 0 0 0 4px; list-style: none; }
.sage-desktop .session-step-row { display: flex; align-items: center; gap: 8px; padding: 4px 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .session-step-row[data-step-state="running"] { color: var(--sage-ink); }
.sage-desktop .session-step-row[data-step-state="failed"] { color: var(--sage-danger); }
.sage-desktop .session-receipt-line { margin: 8px 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .session-failure-card { margin: 12px 0; padding: 12px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .session-failure-title { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-danger); }
.sage-desktop .session-failure-body { margin: 4px 0 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .session-failure-actions { display: flex; gap: 8px; margin-top: 8px; }
.sage-desktop .session-title-edit { display: inline-flex; align-items: center; gap: 8px; background: none; border: none; padding: 0; cursor: pointer; color: inherit; font: inherit; }
.sage-desktop .session-title-edit:hover .session-title-edit-hint { opacity: 1; }
.sage-desktop .session-title-edit-hint { opacity: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); transition: opacity var(--sage-motion); }
.sage-desktop .session-title-editing { display: inline-flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
.sage-desktop .session-title-input { flex: 1; min-width: 0; max-width: 480px; padding: 4px 8px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body); font-weight: 600; }
.sage-desktop .session-title-input:focus { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .session-title-edit-meta { font-size: var(--sage-fs-xs); color: var(--sage-muted); white-space: nowrap; }
.sage-desktop .reply-more-wrap { position: relative; display: inline-flex; }
.sage-desktop .small-menu.reply-more-menu { position: absolute; left: 0; bottom: calc(100% + 8px); min-width: 148px; z-index: 26; }
.sage-desktop .message-flag-badge { display: inline-flex; align-items: center; margin-left: 8px; padding: 4px 8px; border: 1px solid var(--sage-warning); border-radius: 999px; font-size: var(--sage-fs-xs); font-weight: 500; color: var(--sage-warning); vertical-align: middle; }
.sage-desktop .user-message [data-message-flag="on"] { color: var(--sage-warning); }
.sage-desktop .session-empty { color: var(--sage-muted); overflow-wrap: anywhere; }
/* Complete component class coverage (model-selector, extensions-list, plan-write, draft-list, edit-drafts, workspace-rename, breadcrumbs) */
.sage-desktop .model-selector { position: relative; display: inline-flex; align-items: center; }
.sage-desktop .model-selector-menu { position: absolute; bottom: calc(100% + 8px); left: 0; min-width: 248px; max-width: calc(100vw - 48px); max-height: min(360px, 55dvh); overflow-y: auto; z-index: 35; display: flex; flex-direction: column; gap: 8px; padding: 12px; background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: var(--sage-radius); box-shadow: var(--sage-shadow); }
.sage-desktop .model-selector-group { display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .model-selector-group h3 { margin: 4px 8px 4px; font-size: var(--sage-fs-xs); font-weight: 500; color: var(--sage-faint); }
.sage-desktop .model-selector-group button { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; padding: 8px 12px; border-radius: 6px; font-size: var(--sage-fs-body-sm); text-align: left; color: var(--sage-ink); }
.sage-desktop .model-selector-group button[aria-checked="true"] { background: var(--sage-overlay); font-weight: 600; }
.sage-desktop .model-selector-failures { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-sm); color: var(--sage-warning); }
.sage-desktop .model-selector-failures p { margin: 0; }
.sage-desktop .extensions-list, .sage-desktop .draft-list, .sage-desktop .edit-drafts-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .extensions-row, .sage-desktop .draft-row, .sage-desktop .edit-draft-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .extensions-row-name, .sage-desktop .draft-row strong { font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .extensions-row-version, .sage-desktop .draft-status, .sage-desktop .edit-draft-path { font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .extensions-row-origin, .sage-desktop .draft-attempt, .sage-desktop .edit-draft-state, .sage-desktop .edit-draft-writeback { margin-left: auto; padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-xs); color: var(--sage-muted); background: var(--sage-raised); }
.sage-desktop .edit-draft-detail, .sage-desktop .edit-draft-diff, .sage-desktop .edit-draft-writeback-card { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .edit-draft-field { display: flex; flex-direction: column; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .edit-draft-field textarea { width: 100%; min-width: 0; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--sage-fs-sm); resize: vertical; }
.sage-desktop .edit-draft-actions { display: flex; flex-wrap: wrap; gap: 8px; }
/* ADR-0437 D7: the compliance warning is inserted between the textarea and the action row while
   the user types, which pushed 保存 / Diff / 准备回写 down by its own height. The slot below the
   textarea keeps a stable minimum so the action row does not move when the warning appears; the
   warning itself grows upward inside its own box rather than displacing the buttons. */
.sage-desktop .edit-draft-compliance-slot { display: flex; flex-direction: column; min-height: 0; }
.sage-desktop .edit-draft-compliance-slot > .compliance-warning { margin: 0; }
.sage-desktop .edit-draft-diff-body { margin: 0; padding: 8px 12px; border-radius: 10px; background: var(--sage-surface); border: 1px solid var(--sage-border); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--sage-fs-sm); white-space: pre-wrap; overflow-x: auto; max-height: 240px; }
.sage-desktop .plan-write { display: flex; flex-direction: column; gap: 12px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .plan-write label { display: flex; flex-direction: column; gap: 4px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .plan-write input, .sage-desktop .plan-write textarea { width: 100%; min-width: 0; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); resize: vertical; }
.sage-desktop .plan-write-actions { display: flex; justify-content: flex-start; gap: 8px; }
.sage-desktop .plan-write-actions .text-button { border: 1px solid var(--sage-border-tertiary); background: var(--sage-action); color: var(--sage-action-text); border-radius: 999px; padding: 8px 16px; }
.sage-desktop .plan-step-card { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .workspace-rename { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.sage-desktop .workspace-rename input { flex: 1; min-width: 140px; max-width: 240px; min-height: 36px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .workspace-rename .text-button { border: 1px solid var(--sage-border-tertiary); }
.sage-desktop .mcp-rows { display: flex; flex-direction: column; gap: 8px; width: 100%; }
.sage-desktop .extension-detail-breadcrumb { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .market-search-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 36px 20px; border: 1px dashed var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); text-align: center; }
.sage-desktop .market-search-empty h2 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .market-plugin-command { display: flex; flex-direction: column; gap: 4px; padding: 8px 0; }
.sage-desktop .market-card-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .market-badge { padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-xs); line-height: 1.4; color: var(--sage-muted); }
.sage-desktop .market-badge[data-badge="tier"] { border-color: var(--sage-brand-border); color: var(--sage-brand); }
.sage-desktop .market-badge[data-badge="trust"] { border-color: var(--sage-success); color: var(--sage-success); }
.sage-desktop .market-card-facts { display: flex; flex-direction: column; gap: 4px; margin: 0; width: 100%; }
.sage-desktop .market-card-facts > div { display: flex; gap: 8px; font-size: var(--sage-fs-sm); }
.sage-desktop .market-card-facts dt { flex: 0 0 auto; color: var(--sage-faint); }
.sage-desktop .market-card-facts dt::after { content: '：'; }
.sage-desktop .market-card-facts dd { margin: 0; color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .market-card-facts dd[data-peer-status="ok"] { color: var(--sage-success); }
.sage-desktop .market-card-facts dd[data-peer-status="bad"] { color: var(--sage-danger); }
.sage-desktop .market-card-facts dd[data-peer-status="unknown"] { color: var(--sage-warning); }
.sage-desktop .market-card-install { display: flex; flex-direction: column; gap: 4px; width: 100%; padding: 8px 12px; border: 1px dashed var(--sage-border-tertiary); border-radius: var(--sage-radius); }
.sage-desktop .market-card-install code { font-size: var(--sage-fs-sm); overflow-wrap: anywhere; }
.sage-desktop .extension-tool-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.sage-desktop .extension-tool-row { display: flex; flex-direction: column; gap: 4px; padding: 8px 0; border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .extension-tool-row:first-child { border-top: none; padding-top: 0; }
.sage-desktop .extension-tool-row strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .extension-tool-args { font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.sage-desktop .context-files-use { display: flex; flex-direction: column; gap: 4px; padding: 8px 8px; border-top: 1px solid var(--sage-divider-hairline); margin-top: 4px; }
.sage-desktop .matter-roster { display: flex; flex-direction: column; gap: 12px; }


.sage-desktop .tool-result-table-wrap { max-width: 100%; overflow-x: auto; display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.sage-desktop .tool-result-table { width: max-content; min-width: 100%; border-collapse: collapse; }
.sage-desktop .tool-result-kv { min-width: 0; overflow-wrap: anywhere; }
.sage-desktop .run-log-panel { display: flex; flex-direction: column; gap: 8px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .run-log-output pre, .sage-desktop .archive-output { max-width: 100%; overflow-x: auto; white-space: pre-wrap; overflow-wrap: anywhere; padding: 12px 12px; border-radius: 10px; background: var(--sage-raised); border: 1px solid var(--sage-border-tertiary); font-size: var(--sage-fs-sm); }
.sage-desktop .archive-user-texts, .sage-desktop .archive-clarifications { list-style: none; margin: 4px 0 0; padding: 0; display: grid; gap: 4px; }
.sage-desktop .matter-row { flex-wrap: wrap; min-width: 0; }
.sage-desktop .matter-row > strong, .sage-desktop .matter-row > small { min-width: 0; overflow-wrap: anywhere; }
.sage-desktop .plan-lifecycle { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .plan-lifecycle-item { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .settings-models-select-value { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sage-desktop .streaming-message { border-color: var(--sage-brand-border); }
.sage-desktop .session-state[data-session-state="executing"] { color: var(--sage-brand); }
.sage-desktop .side-panel-toggle { position: relative; z-index: 31; }
.sage-desktop .side-panel-toggle[aria-pressed="true"] { background: var(--sage-overlay); color: var(--sage-ink); }
.sage-desktop .settings-modal-backdrop { z-index: 60; place-items: safe center; padding: 16px; overflow-y: auto; }
.sage-desktop .knowledge-dialog, .sage-desktop .automation-dialog, .sage-desktop .settings-modal { max-height: calc(100dvh - 48px); overflow-y: auto; }
.sage-desktop .home-page:has(.session-layout.preview-open) .home-composer { width: min(820px, calc(100% - 544px)); margin-left: 32px; margin-right: auto; }
:root[data-sage-density="compact"] .sage-desktop .composer { padding: 12px 16px 8px; }
.sage-desktop .composer.composer-drop-hover { border-color: var(--sage-focus); box-shadow: 0 0 0 2px var(--sage-focus); }
:root[data-sage-density="compact"] .sage-desktop .text-button, :root[data-sage-density="compact"] .sage-desktop .sg-button, :root[data-sage-density="compact"] .sage-desktop .primary-button { min-height: var(--sage-density-control-min-height); }
:root[data-sage-density="compact"] .sage-desktop .message-row { padding: 8px 12px; gap: 8px; }
:root[data-sage-density="compact"] .sage-desktop .matter-row, :root[data-sage-density="compact"] .sage-desktop .extensions-row { padding: 8px 12px; }
.sage-desktop[data-content-width="standard"] .welcome-content, .sage-desktop[data-content-width="standard"] .home-composer, .sage-desktop[data-content-width="standard"] .partition-page, .sage-desktop[data-content-width="standard"] .workspace-page, .sage-desktop[data-content-width="standard"] .search-page, .sage-desktop[data-content-width="standard"] .settings-shell, .sage-desktop[data-content-width="standard"] .knowledge-page, .sage-desktop[data-content-width="standard"] .sites-page, .sage-desktop[data-content-width="standard"] .automation-page, .sage-desktop[data-content-width="standard"] .experts-page, .sage-desktop[data-content-width="standard"] .extensions-page, .sage-desktop[data-content-width="standard"] .collaboration-page, .sage-desktop[data-content-width="standard"] .notifications-page { width: min(1040px, calc(100% - 56px)); }
.sage-desktop[data-content-width="wide"] .welcome-content, .sage-desktop[data-content-width="wide"] .home-composer, .sage-desktop[data-content-width="wide"] .partition-page, .sage-desktop[data-content-width="wide"] .workspace-page, .sage-desktop[data-content-width="wide"] .search-page, .sage-desktop[data-content-width="wide"] .settings-shell, .sage-desktop[data-content-width="wide"] .knowledge-page, .sage-desktop[data-content-width="wide"] .sites-page, .sage-desktop[data-content-width="wide"] .automation-page, .sage-desktop[data-content-width="wide"] .experts-page, .sage-desktop[data-content-width="wide"] .extensions-page, .sage-desktop[data-content-width="wide"] .collaboration-page, .sage-desktop[data-content-width="wide"] .notifications-page { width: min(1480px, calc(100% - 40px)); }
.sage-desktop[data-font-style="serif"], .sage-desktop[data-font-style="serif"] button, .sage-desktop[data-font-style="serif"] input, .sage-desktop[data-font-style="serif"] textarea, .sage-desktop[data-font-style="serif"] select { font-family: "Songti SC", "STSong", "Noto Serif CJK SC", Georgia, serif; }

@media (min-width: 951px) {
  .sage-desktop .home-page .session-page[data-rail="open"] ~ .home-composer { width: calc(100% - 364px); max-width: calc(100% - 364px); margin-left: 32px; margin-right: 332px; }
}
@media (max-width: 950px) {
  .sage-desktop .message-scroll { padding: 20px; }
  .sage-desktop .artifact-rail { position: fixed; right: 8px; top: 9px; bottom: 8px; z-index: 30; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-canvas); box-shadow: var(--sage-shadow); }
}
@media (max-width: 700px) {
  .sage-desktop .session-header { padding: 12px 12px; }
  .sage-desktop .message-scroll { padding: 20px 12px; }
  .sage-desktop .settings-appearance label { grid-template-columns: 1fr; }
  .sage-desktop .settings-observed-row { grid-template-columns: 28px minmax(0, 1fr); }
  .sage-desktop .settings-observed-row > .settings-inline-input,
  .sage-desktop .settings-observed-row > .settings-observed-state { grid-column: 1 / -1; justify-self: start; }
  .sage-desktop .settings-inline-input input { width: 100%; }
}

/* Wave 96-98 (ADR-0429 D59): Unified 36px Control Baseline, Segmented Filter Bars, Tabular Numerals & Fluid Card Grids */
.sage-desktop table, .sage-desktop .tool-result-table, .sage-desktop code, .sage-desktop .settings-models-row-meta {
  font-variant-numeric: tabular-nums;
}
.sage-desktop .page-tabs, .sage-desktop .sites-tabs, .sage-desktop .mcp-tabs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  background: var(--sage-raised);
  border: 1px solid var(--sage-border);
  border-radius: 10px;
}
.sage-desktop .page-tabs [role="tab"], .sage-desktop .sites-tabs [role="tab"], .sage-desktop .mcp-tabs [role="tab"] {
  min-height: 30px;
  padding: 4px 12px;
  border: 0;
  border-radius: 6px;
  font-size: var(--sage-fs-body-sm);
  line-height: 20px;
}
.sage-desktop .knowledge-topbar-tools input,
.sage-desktop .sites-topbar input,
.sage-desktop .page-tools input,
.sage-desktop .collaboration-topbar-tools input {
  height: 36px;
  min-height: 36px;
  width: clamp(180px, 22vw, 260px);
  max-width: 280px;
  padding: 0 12px;
  border: 1px solid var(--sage-border-tertiary);
  border-radius: 6px;
  background: var(--sage-surface);
  font-size: var(--sage-fs-body-sm);
}
.sage-desktop .knowledge-bases {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 12px;
}
.sage-desktop .monitor-axes {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
}
.sage-desktop .monitor-axis {
  padding: 12px 12px;
  background: var(--sage-raised);
  border: 1px solid var(--sage-border);
  border-radius: var(--sage-radius);
}
.sage-desktop .composer-chips[aria-label="跨境电商确定性核算工具箱"] {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 8px;
  padding: 12px 12px;
  background: var(--sage-raised);
  border: 1px solid var(--sage-border);
  border-radius: 10px;
  margin-bottom: 12px;
}
.sage-desktop .composer-chips[aria-label="跨境电商确定性核算工具箱"] > label.composer-mode-chip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 34px;
  padding: 4px 12px;
  background: var(--sage-surface);
  border: 1px solid var(--sage-border-tertiary);
  border-radius: 6px;
  font-size: var(--sage-fs-sm);
}
.sage-desktop .composer-chips[aria-label="跨境电商确定性核算工具箱"] > label.composer-mode-chip input {
  width: 72px;
  height: 24px;
  padding: 4px 8px;
  border: 1px solid var(--sage-border);
  border-radius: 6px;
  background: var(--sage-raised);
  font-size: var(--sage-fs-sm);
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.sage-desktop .composer-chips[aria-label="跨境电商确定性核算工具箱"] > button.text-button {
  min-height: 34px;
  padding: 8px 12px;
  background: var(--sage-surface);
  border: 1px solid var(--sage-border);
  border-radius: 6px;
  font-size: var(--sage-fs-body-sm);
  font-weight: 500;
  text-align: center;
  justify-content: center;
}

/* Wave 101-102 (ADR-0429 D60): Tool Results Card Grid (BUG-LIVE-12), Session Bubble Alignment, Knowledge & Sites Card Polish */
.sage-desktop .tool-results-section { margin: 0 32px 16px; padding: 16px 20px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .tool-results-section > strong { font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .tool-results-section > ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 16px; }
.sage-desktop .tool-results-section li.tool-result-row { display: flex; flex-direction: column; align-items: stretch; gap: 12px; padding: 16px 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); min-width: 0; }
.sage-desktop .tool-result-head { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); padding-bottom: 8px; border-bottom: 1px solid var(--sage-divider-hairline); }
.sage-desktop .tool-result-table { width: 100%; min-width: 100%; border-collapse: collapse; font-size: var(--sage-fs-body-sm); background: var(--sage-surface); border-radius: 6px; overflow: hidden; }
.sage-desktop .tool-result-table th { background: var(--sage-bubble); color: var(--sage-ink); font-weight: 600; padding: 8px 12px; }
.sage-desktop .tool-result-table td { padding: 8px 12px; color: var(--sage-ink); }
.sage-desktop .user-message { display: flex; flex-direction: column; align-items: flex-end; margin-bottom: 16px; }
.sage-desktop .assistant-message table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: var(--sage-fs-body-sm); }
.sage-desktop .assistant-message th, .sage-desktop .assistant-message td { border: 1px solid var(--sage-border); padding: 8px 12px; text-align: left; }
.sage-desktop .assistant-message th { background: var(--sage-raised); font-weight: 600; }
.sage-desktop .sites-page ul { list-style: none; margin: 8px 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
.sage-desktop .sites-page li { display: flex; flex-direction: column; justify-content: space-between; gap: 12px; padding: 16px 20px; border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop .sites-page li button.text-button { align-self: flex-start; min-height: 32px; padding: 4px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-action); color: var(--sage-action-text); font-weight: 500; }
.sage-desktop .side-chats-section, .sage-desktop .control-list, .sage-desktop .terminal-section, .sage-desktop .session-archive-section { margin: 0 32px 12px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
/* Wave 107-109 (ADR-0429 D61): Slash Popover, Tool Results Scroll Cap, Modal Sticky Footer & EffectiveContext Chip */
.sage-desktop .composer-slash-menu {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 0;
  width: 100%;
  max-height: min(320px, 55dvh);
  overflow-y: auto;
  z-index: 40;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 12px;
  border: 1px solid var(--sage-border-tertiary);
  border-radius: var(--sage-radius);
  background: var(--sage-surface);
  box-shadow: var(--sage-shadow);
}
/* P2 composer: slash options carry command + args + summary (registry summary field was
 *  previously unrendered); category stays in /help output only. */
.sage-desktop .composer-slash-option {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  width: 100%;
  padding: 8px 12px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.sage-desktop .composer-slash-option:hover { background: var(--sage-overlay); }
.sage-desktop .composer-slash-option[aria-selected="true"] {
  background: var(--sage-overlay);
}
.sage-desktop .composer-slash-head { display: flex; align-items: baseline; gap: 8px; min-width: 0; max-width: 100%; }
.sage-desktop .composer-slash-head strong { flex-shrink: 0; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .composer-slash-head small {
  font-size: var(--sage-fs-xs);
  color: var(--sage-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sage-desktop .composer-slash-summary {
  max-width: 100%;
  font-size: var(--sage-fs-sm);
  line-height: 1.5;
  color: var(--sage-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* P2 composer: in-play attachment count on the 资料 entry, and the live queue depth pill. */
.sage-desktop .composer-entry { position: relative; }
.sage-desktop .composer-entry-badge {
  position: absolute;
  top: -6px;
  right: -6px;
  min-width: 15px;
  height: 15px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--sage-action);
  color: var(--sage-action-text);
  font-size: var(--sage-fs-xs);
  line-height: 15px;
  text-align: center;
  pointer-events: none;
}
.sage-desktop .composer-queue-badge {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 12px;
  border-radius: 999px;
  background: var(--sage-overlay);
  color: var(--sage-muted);
  font-size: var(--sage-fs-xs);
  white-space: nowrap;
}
.sage-desktop .tool-results-section,
.sage-desktop .side-chats-section,
.sage-desktop .terminal-section,
.sage-desktop .session-archive-section,
.sage-desktop .control-list {
  flex-shrink: 0;
}
.sage-desktop .tool-results-section {
  max-height: none;
  overflow-y: visible;
}
.sage-desktop .automation-page .workspace-list {
  list-style: none;
  margin: 12px 0 0;
  padding: 0;
  display: grid;
  gap: 12px;
}
.sage-desktop .automation-page .matter-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; padding: 16px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .automation-page .matter-row small {
  flex: 1 1 240px;
  color: var(--sage-muted);
}
.sage-desktop .automation-page .matter-row button.text-button {
  min-height: 32px;
  padding: 4px 12px;
  border: 1px solid var(--sage-border-tertiary);
  border-radius: 6px;
  background: var(--sage-raised);
  color: var(--sage-ink);
  font-size: var(--sage-fs-body-sm);
}
.sage-desktop .settings-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--sage-divider);
}
.sage-desktop .settings-modal form > .settings-modal-actions {
  position: sticky;
  bottom: 0;
  padding-top: 12px;
  border-top: 1px solid var(--sage-divider);
  background: var(--sage-surface);
}
.sage-desktop .settings-models-modelid > .text-button {
  flex: none;
  white-space: nowrap;
}
.sage-desktop .settings-models .composer-chips > .text-button {
  min-height: 30px;
  padding: 4px 12px;
  border: 1px solid var(--sage-border-tertiary);
  border-radius: 999px;
  background: var(--sage-raised);
  color: var(--sage-ink);
  font-size: var(--sage-fs-sm);
}
.sage-desktop .extensions-add-menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  left: auto;
  bottom: auto;
}
.sage-desktop .workspace-note.compliance-warning {
  padding: 12px 16px;
  border: 1px solid var(--sage-brand-border);
  border-radius: var(--sage-radius);
  background: var(--sage-raised);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-weight: 600;
}
.sage-desktop .workspace-note.compliance-warning[data-risk="high"] {
  border-color: var(--sage-focus);
}
.sage-desktop .effective-context-chip {
  margin-top: 8px;
  padding: 4px 12px;
  border: 1px solid var(--sage-border-tertiary);
  border-radius: 999px;
  background: var(--sage-raised);
  color: var(--sage-muted);
  font-size: var(--sage-fs-sm);
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.sage-desktop .md-table-wrap {
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  margin: 8px 0;
}
.sage-desktop .md-code-block {
  position: relative;
  margin: 8px 0;
  border: 1px solid var(--sage-border-tertiary);
  border-radius: 10px;
  background: var(--sage-raised);
  overflow: hidden;
}
.sage-desktop .md-code-header {
  display: flex;
  justify-content: flex-end;
  padding: 4px 8px;
  border-bottom: 1px solid var(--sage-divider-hairline);
}
.sage-desktop .md-code-block pre {
  margin: 0;
  padding: 12px 12px;
  overflow-x: auto;
}
/* T7: hljs token colors over the shared code surface (registered grammar set in markdown.tsx). The
   palette reuses product tokens so it follows theme and dark mode with the rest of the app. */
.sage-desktop .md-code-block .hljs { color: var(--sage-ink); }
.sage-desktop .md-code-block .hljs-comment, .sage-desktop .md-code-block .hljs-quote { color: var(--sage-faint); font-style: italic; }
.sage-desktop .md-code-block .hljs-keyword, .sage-desktop .md-code-block .hljs-selector-tag, .sage-desktop .md-code-block .hljs-type { color: var(--sage-brand); }
.sage-desktop .md-code-block .hljs-string, .sage-desktop .md-code-block .hljs-regexp, .sage-desktop .md-code-block .hljs-addition { color: var(--sage-success); }
.sage-desktop .md-code-block .hljs-number, .sage-desktop .md-code-block .hljs-literal,
.sage-desktop .md-code-block .hljs-built_in, .sage-desktop .md-code-block .hljs-attr,
.sage-desktop .md-code-block .hljs-variable, .sage-desktop .md-code-block .hljs-template-variable { color: color-mix(in oklab, var(--sage-warning) 75%, var(--sage-ink)); }
.sage-desktop .md-code-block .hljs-title, .sage-desktop .md-code-block .hljs-section, .sage-desktop .md-code-block .hljs-name { color: color-mix(in oklab, var(--sage-ink) 50%, var(--sage-link)); font-weight: 500; }
.sage-desktop .md-code-block .hljs-deletion, .sage-desktop .md-code-block .hljs-meta { color: var(--sage-danger); }
/* T7: collapsible 思考过程 blocks — a muted disclosure over the streaming assistant row. */
.sage-desktop .reasoning-block { margin: 4px 0 8px; border: 1px solid var(--sage-divider-hairline); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .reasoning-toggle { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 12px; border: 0; background: transparent; color: var(--sage-muted); font-size: var(--sage-fs-sm); text-align: left; cursor: pointer; }
.sage-desktop .reasoning-toggle .reasoning-label { font-weight: 600; color: var(--sage-ink); flex-shrink: 0; }
.sage-desktop .reasoning-toggle .reasoning-summary { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--sage-faint); }
.sage-desktop .reasoning-block[data-running] .reasoning-summary { color: var(--sage-muted); }
.sage-desktop .reasoning-toggle .reasoning-chevron { flex-shrink: 0; color: var(--sage-faint); }
.sage-desktop .reasoning-body { padding: 0 12px 8px 28px; color: var(--sage-muted); font-size: var(--sage-fs-sm); white-space: pre-wrap; overflow-wrap: anywhere; }
.sage-desktop .user-message-version-nav { display: inline-flex; align-items: center; gap: 8px; margin: 4px 0 0 8px; }
.sage-desktop .user-message-version-nav .text-button { padding: 0 4px; line-height: 1.2; }
.sage-desktop .attachment-thumb { width: 40px; height: 40px; flex-shrink: 0; object-fit: cover; border-radius: 6px; border: 1px solid var(--sage-border-tertiary); background: var(--sage-raised); }
.sage-desktop .attachment-thumb-note { flex-shrink: 0; font-size: var(--sage-fs-xs); color: var(--sage-muted); }
.sage-desktop .tool-result-table th {
  white-space: nowrap;
}

/* Wave 141: mobile card gutter, placed last so it outranks every unconditional
   card margin in this file (notably .tool-results-section at line ~191). */
@media (max-width: 700px) {
  .sage-desktop .side-chats-section, .sage-desktop .session-archive-section,
  .sage-desktop .terminal-section, .sage-desktop .tool-results-section,
  .sage-desktop .control-list, .sage-desktop .conversation > .control-note,
  .sage-desktop .conversation-tail > .control-note { margin: 0 12px 12px; }
}

/* Moved from styles.ts (line-count contract): settings controls + review cards. */
.sage-desktop .settings-models-row-menu { position: absolute; right: 0; top: calc(100% + 4px); min-width: 140px; z-index: 26; display: flex; flex-direction: column; gap: 4px; padding: 8px; background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: 10px; box-shadow: var(--sage-shadow); }
.sage-desktop .settings-models-row-menu button { text-align: left; width: 100%; padding: 8px 12px; border-radius: 6px; font-size: var(--sage-fs-body-sm); }
.sage-desktop .settings-models-field { display: grid; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .settings-models-field input, .sage-desktop .settings-models-text { width: 100%; min-width: 0; min-height: 40px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .settings-models-select { position: relative; }
.sage-desktop .settings-models-select > button { width: 100%; min-height: 40px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); display: flex; align-items: center; justify-content: space-between; text-align: left; font-size: var(--sage-fs-body-sm); }
.sage-desktop .settings-models-options { position: absolute; left: 0; right: 0; top: calc(100% + 4px); max-height: 240px; overflow-y: auto; z-index: 26; display: flex; flex-direction: column; gap: 4px; padding: 8px; background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: 10px; box-shadow: var(--sage-shadow); }
.sage-desktop .settings-models-options h3 { margin: 8px 8px 4px; font-size: var(--sage-fs-xs); color: var(--sage-faint); }
.sage-desktop .settings-models-options button { display: flex; align-items: center; justify-content: space-between; width: 100%; padding: 8px 12px; border-radius: 6px; text-align: left; font-size: var(--sage-fs-body-sm); }
.sage-desktop .settings-models-modelid { display: flex; gap: 8px; align-items: center; }
.sage-desktop .settings-models-modelids { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px; }
.sage-desktop .settings-models-modelids li { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; font-size: var(--sage-fs-sm); }
.sage-desktop .settings-models-empty { padding: 36px 20px; border: 1px dashed var(--sage-border-tertiary); border-radius: var(--sage-radius); background: var(--sage-surface); text-align: center; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.sage-desktop .model-selector-backdrop { position: fixed; inset: 0; z-index: 25; }
.sage-desktop .matter-admin-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 8px 0; }
.sage-desktop .matter-admin-actions input { min-width: 0; width: 180px; min-height: 38px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 8px 12px; background: var(--sage-surface); font-size: var(--sage-fs-body-sm); }
.sage-desktop .matter-admin-actions select { min-height: 38px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .matter-admin-actions .text-button { border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 8px 12px; }
.sage-desktop .matter-admin-details { margin: 8px 0; }
.sage-desktop .matter-admin-details > summary { cursor: pointer; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .matter-row-ws-pick { min-height: 30px; padding: 4px 8px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); }
.sage-desktop .matter-row-workspace { color: var(--sage-muted); }
.sage-desktop .settings-inline-input input { min-width: 0; width: 160px; min-height: 38px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 8px 12px; background: var(--sage-surface); font-size: var(--sage-fs-body-sm); }
.sage-desktop .settings-word-chips { display: flex; flex-wrap: wrap; gap: 8px; padding: 4px 0 0; }
.sage-desktop .settings-word-chip { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; font-size: var(--sage-fs-sm); background: var(--sage-raised); color: var(--sage-ink); }
.sage-desktop .settings-word-chip .text-button { padding: 0 4px; font-size: var(--sage-fs-xs); line-height: 1; }
.sage-desktop .settings-shortcuts-send { position: relative; min-width: 0; }
.sage-desktop .settings-basic-select { display: inline-flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 110px; min-height: 38px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .settings-shortcuts-send-menu { position: absolute; right: 0; top: calc(100% + 4px); min-width: 180px; z-index: 26; display: flex; flex-direction: column; gap: 4px; padding: 8px; background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: 10px; box-shadow: var(--sage-shadow); }
.sage-desktop .settings-shortcuts-send-menu button { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; padding: 8px 12px; border-radius: 6px; text-align: left; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .settings-shortcuts-send-menu button[aria-selected="true"] { background: var(--sage-overlay); font-weight: 600; }
.sage-desktop .settings-modal-backdrop { position: fixed; inset: 0; display: grid; place-items: center; background: color-mix(in oklab, var(--sage-surface) 72%, transparent); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); }
.sage-desktop .settings-modal { min-width: 300px; max-width: 460px; display: grid; gap: 12px; padding: 24px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); box-shadow: var(--sage-shadow); }
.sage-desktop .sg-dialog.settings-modal { width: auto; animation: none; }
.sage-desktop .settings-modal-content { display: contents; }
.sage-desktop .settings-modal h3 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; }
.sage-desktop .settings-modal p { margin: 0; color: var(--sage-muted); font-size: var(--sage-fs-body); overflow-wrap: anywhere; }
.sage-desktop .settings-modal-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding-top: 12px; border-top: 1px solid var(--sage-divider); }
.sage-desktop .settings-modal-actions > p { margin: 0 auto 0 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .settings-memory-group h3 { color: var(--sage-ink); font-size: var(--sage-fs-body); font-weight: 600; }
.sage-desktop .settings-memory-content { margin: 0; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .settings-memory-actions { padding: 0; gap: 8px; }
.sage-desktop .settings-memory-actions small { color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-desktop .settings-memory-edit input { min-width: 0; flex: 1 1 auto; width: 100%; min-height: 38px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 8px 12px; background: var(--sage-surface); font-size: var(--sage-fs-body-sm); }

.sage-desktop .review-section { display: flex; flex-direction: column; gap: 12px; margin: 0 0 16px; }
.sage-desktop .review-section-title { margin: 0; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .review-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .review-report { display: flex; flex-direction: column; gap: 12px; padding: 16px 16px; background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); }
.sage-desktop .review-report-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.sage-desktop .review-report-head h3 { margin: 0 0 4px; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .review-report-meta { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .review-report-state { flex: none; font-size: var(--sage-fs-sm); color: var(--sage-muted); border: 1px solid var(--sage-border); border-radius: 999px; padding: 4px 12px; }
.sage-desktop .review-report-side { display: flex; align-items: center; gap: 8px; flex: none; }
.sage-desktop .review-category-counts { display: flex; flex-wrap: wrap; gap: 8px; }
.sage-desktop .review-category-count { font-size: var(--sage-fs-sm); color: var(--sage-muted); background: var(--sage-raised); border: 1px solid var(--sage-border); border-radius: 999px; padding: 4px 12px; }
.sage-desktop .review-experts { display: flex; flex-wrap: wrap; gap: 8px; }
.sage-desktop .review-expert { font-size: var(--sage-fs-sm); color: var(--sage-muted); background: var(--sage-raised); border: 1px solid var(--sage-border); border-radius: 999px; padding: 4px 12px; }
.sage-desktop .review-empty { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.sage-desktop .review-findings { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .review-finding { display: flex; flex-direction: column; gap: 8px; padding: 12px 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .review-finding-applied, .sage-desktop .review-finding-dismissed { opacity: 0.72; }
.sage-desktop .review-finding-head { display: flex; align-items: center; gap: 8px; }
.sage-desktop .review-badge { font-size: var(--sage-fs-xs); font-weight: 600; border-radius: 6px; padding: 4px 8px; }
.sage-desktop .review-severity-high { color: var(--sage-danger); border: 1px solid var(--sage-danger); }
.sage-desktop .review-severity-medium { color: var(--sage-warning); border: 1px solid var(--sage-warning); }
.sage-desktop .review-severity-low { color: var(--sage-muted); border: 1px solid var(--sage-border); }
.sage-desktop .review-category { font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-ink); }
.sage-desktop .review-status { margin-left: auto; font-size: var(--sage-fs-xs); color: var(--sage-muted); }
.sage-desktop .review-quote { margin: 0; padding: 8px 12px; border-left: 2px solid var(--sage-border); font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .review-suggestion, .sage-desktop .review-basis { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .review-finding-actions { display: flex; gap: 12px; }
/* 2026-11-12 Figma composer card bottom row: three flat context entries + binding readout row. */
.sage-desktop .composer-entry { display: inline-flex; align-items: center; gap: 8px; height: 32px; padding: 0 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); white-space: nowrap; }
.sage-desktop .composer-entry:hover { background: var(--sage-overlay); }
.sage-desktop .composer-entry[aria-expanded="true"] { border-color: var(--sage-focus); }
.sage-desktop .composer-entry-menu { min-width: 220px; }
.sage-desktop .composer-expert-menu { min-width: 280px; max-width: min(360px, calc(100vw - 48px)); }
.sage-desktop .market-snapshot-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(268px, 100%), 1fr)); gap: 16px; align-items: stretch; }
.sage-desktop .market-snapshot-card.extension-card { height: 100%; min-height: 152px; display: flex; flex-direction: column; justify-content: space-between; align-items: stretch; gap: 8px; padding: 16px; transition: border-color var(--sage-motion); }
.sage-desktop .market-snapshot-card.extension-card:hover { border-color: var(--sage-brand-border); }
.sage-desktop .extension-card .market-card-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; width: 100%; }
.sage-desktop .extension-card .market-card-head > strong { font-size: var(--sage-fs-body); line-height: 1.45; font-weight: 600; color: var(--sage-ink); flex: 1 1 140px; min-width: 0; overflow-wrap: anywhere; }
.sage-desktop .extension-card .market-card-badges { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 4px; flex-shrink: 0; }
.sage-desktop .extension-card-desc { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 20px; color: var(--sage-muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 40px; }
.sage-desktop .extension-card-meta { font-size: var(--sage-fs-sm); color: var(--sage-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sage-desktop .extension-card .market-card-actions { margin-top: auto; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sage-desktop .extension-detail-summary { margin: 4px 0 0; font-size: var(--sage-fs-body); line-height: 22px; color: var(--sage-ink); }
.sage-desktop .extension-facts { display: grid; gap: 0; margin: 0; }
.sage-desktop .extension-facts > div { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-body-sm); line-height: 20px; }
.sage-desktop .extension-facts > div:last-child { border-bottom: 0; }
.sage-desktop .extension-facts dt { color: var(--sage-muted); }
.sage-desktop .extension-facts dd { margin: 0; color: var(--sage-ink); text-align: right; }
.sage-desktop .extension-sop-pre { margin: 0; padding: 12px 16px; border-radius: 10px; background: var(--sage-raised); border: 1px solid var(--sage-border-tertiary); font-size: var(--sage-fs-body-sm); line-height: 20px; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--sage-ink); }
.sage-desktop .composer-expert-title { margin-left: 8px; color: var(--sage-faint); font-size: var(--sage-fs-xs); }
.sage-desktop .composer-bindings { display: flex; align-items: center; gap: 8px; margin-top: 8px; padding: 8px 4px 0; border-top: 1px solid var(--sage-divider); font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .composer-binding-host { position: relative; display: inline-flex; }
.sage-desktop .composer-binding { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border-radius: 6px; color: var(--sage-muted); font-size: var(--sage-fs-sm); white-space: nowrap; }
.sage-desktop .composer-binding:hover { background: var(--sage-overlay); color: var(--sage-ink); }
.sage-desktop .composer-binding[aria-expanded="true"] { color: var(--sage-ink); }
.sage-desktop .composer-binding-static { padding: 4px 8px; }
.sage-desktop .composer-bindings-sep { color: var(--sage-faint); }
.sage-desktop .composer-bindings .model-selector { display: inline-flex; }
.sage-desktop .composer-bindings .model-selector .text-button { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border-radius: 6px; color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-desktop .composer-bindings .model-selector .text-button:hover { background: var(--sage-overlay); color: var(--sage-ink); }
.sage-desktop .composer-bindings-right { margin-left: auto; display: inline-flex; align-items: center; }
.sage-desktop .composer-advanced { position: relative; display: inline-flex; }
.sage-desktop .composer-advanced-toggle { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border: none; border-radius: 6px; background: none; color: var(--sage-muted); font-size: var(--sage-fs-sm); cursor: pointer; }
.sage-desktop .composer-advanced-toggle:hover, .sage-desktop .composer-advanced-toggle[data-advanced-open="true"] { background: var(--sage-overlay); color: var(--sage-ink); }
.sage-desktop .composer-advanced-popover { position: absolute; right: 0; bottom: calc(100% + 6px); z-index: 30; display: flex; flex-direction: column; gap: 8px; min-width: 260px; max-width: 340px; padding: 12px 12px; border: 1px solid var(--sage-divider); border-radius: 10px; background: var(--sage-surface); box-shadow: var(--sage-shadow); }
.sage-desktop .composer-advanced-row { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); flex-wrap: wrap; }
.sage-desktop .composer-advanced-readout { color: var(--sage-muted); font-size: var(--sage-fs-xs); }
.sage-desktop .composer-hint-strip { margin: 8px 4px 0; padding: 8px 12px; border-radius: 10px; background: var(--sage-overlay); color: var(--sage-ink); font-size: var(--sage-fs-sm); line-height: 1.5; }
.sage-desktop .composer-compaction-note { margin-right: 12px; color: var(--sage-muted); font-size: var(--sage-fs-xs); line-height: 16px; white-space: nowrap; }
.sage-desktop .composer-compaction-note[data-state="failed"] { color: var(--sage-danger); }
.sage-desktop .composer-status-line { margin: 8px 0 0; font-size: var(--sage-fs-sm); line-height: 1.6; color: var(--sage-muted); text-align: center; }
.sage-desktop .composer-status-line[data-composer-status="paused"],
.sage-desktop .composer-status-line[data-composer-status="blocked"] { color: var(--sage-warning); }
.sage-desktop .home-composer[data-composer-state="paused"] .composer,
.sage-desktop .home-composer[data-composer-state="blocked"] .composer { border-color: var(--sage-warning); }
.sage-desktop .context-ring { display: inline-flex; align-items: center; }
.sage-desktop .context-ring .track { stroke: var(--sage-border-tertiary); }
.sage-desktop .context-ring .fill { stroke: var(--sage-action); }
.sage-desktop .context-ring[data-tone="warning"] .fill { stroke: var(--sage-warning); }
.sage-desktop .context-ring[data-tone="danger"] .fill { stroke: var(--sage-danger); }

/* A1+A2 会话过程装配：工具结果按回合分组（会话尾卡默认折叠的 disclosure，组内按工具类
   扁平分段），右栏「进度」轨迹视图为同节点集的全展开。行沿用 .tool-result-row 发丝线分隔。 */
.sage-desktop .tool-results-section details.process-turn, .sage-desktop details.process-turn.process-turn-inline { border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
/* B2 (ADR-0491 D8): the settled turn's process disclosure sits inside the reply it belongs
   to; the tail keeps the same card chrome for turns whose replies are not on screen. */
.sage-desktop .assistant-message details.process-turn.process-turn-inline { margin-top: 12px; }
.sage-desktop .rail-attention-dot { display: inline-block; width: 7px; height: 7px; margin-left: 8px; border-radius: 50%; background: var(--sage-brand); vertical-align: 1px; }
.sage-desktop .process-turn-summary { display: flex; align-items: center; gap: 8px; padding: 12px 16px; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); cursor: pointer; }
.sage-desktop .process-turn-summary:hover { color: var(--sage-ink); }
.sage-desktop .process-turn-body { padding: 0 16px 12px; display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .process-class-block { display: flex; flex-direction: column; gap: 0; }
.sage-desktop .process-group-label { display: flex; align-items: center; gap: 8px; margin: 0 0 4px; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-muted); }
.sage-desktop .tool-results-section .process-group-list, .sage-desktop .process-trajectory .process-group-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0; }
.sage-desktop .process-group-list li.tool-result-row, .sage-desktop .process-trajectory li.tool-result-row { display: flex; flex-direction: column; align-items: stretch; gap: 8px; padding: 12px 0; border-top: 1px solid var(--sage-divider-hairline); background: transparent; }
.sage-desktop .process-group-list li.tool-result-row:first-child, .sage-desktop .process-trajectory li.tool-result-row:first-child { border-top: 0; }
.sage-desktop .tool-results-section .process-group-list li.tool-result-row { border: 0; border-top: 1px solid var(--sage-divider-hairline); border-radius: 0; }
.sage-desktop .process-trajectory { display: flex; flex-direction: column; gap: 16px; margin: 4px 0 12px; }
.sage-desktop .process-trajectory-turn { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .process-turn-label { display: flex; align-items: center; gap: 8px; margin: 0; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-muted); }
.sage-desktop .process-sources { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .process-sources-label { font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-muted); }
.sage-desktop .process-source { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop button.process-source { padding: 4px 8px; border-radius: 6px; }
.sage-desktop .process-sources-more { font-size: var(--sage-fs-sm); color: var(--sage-faint); }

/* Session Action Dock, Turn Process, Companion Browser, Review Rewrite & Composer classes (ADR-0632). */
.sage-desktop .control-card { display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .control-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .approval-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.sage-desktop .approval-risk-summary { margin: 0; font-size: var(--sage-fs-sm); line-height: 1.5; color: var(--sage-muted); }
.sage-desktop .approval-estimate-details { border: 1px solid var(--sage-divider-hairline); border-radius: 6px; padding: 8px 12px; background: var(--sage-raised); }
.sage-desktop .approval-estimate-details > summary { cursor: pointer; font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-ink); }
.sage-desktop .approval-estimate-box { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .approval-grant-picker { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; border: 1px solid var(--sage-divider-hairline); border-radius: 6px; background: var(--sage-raised); }
.sage-desktop .approval-grant-option { display: inline-flex; align-items: center; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-ink); cursor: pointer; }
.sage-desktop .approval-grant-hours { min-height: 28px; padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); }
.sage-desktop .clarification-receipts-fold { margin-top: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .clarification-receipts-fold > summary { cursor: pointer; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .delivery-contract-check { display: flex; flex-direction: column; gap: 8px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); border: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-sm); }
.sage-desktop .delivery-playbook-save { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 8px; border-top: 1px solid var(--sage-divider-hairline); }
.sage-desktop .review-notice { margin: 4px 0 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .review-rewrite-banner { justify-content: space-between; border-radius: 6px; padding: 8px 12px; background: var(--sage-raised); }
.sage-desktop .review-rewrite-inspect { gap: 8px; }
.sage-desktop .review-rewrite-diff-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .review-rewrite-diff-item { padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); border: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-sm); }
.sage-desktop .composer-slash-group-label { display: block; padding: 4px 12px; font-size: var(--sage-fs-xs); font-weight: 600; color: var(--sage-faint); }
.sage-desktop .composer-presend-preview { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 8px 12px; margin-top: 8px; border-radius: 6px; background: var(--sage-raised); font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .sage-estimate-panel { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-sm); color: var(--sage-ink); }
.sage-desktop .sage-suggestions-block { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
.sage-desktop .user-message-edit { display: flex; flex-direction: column; gap: 8px; width: min(100%, 640px); padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .user-message-versions { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); font-size: var(--sage-fs-sm); }
.sage-desktop .session-history-banner { display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px; padding: 12px 16px; border: 1px solid var(--sage-divider-hairline); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .turn-stream, .sage-desktop .historical-turn { display: flex; flex-direction: column; gap: 8px; }
.sage-desktop .session-step-verb { font-weight: 600; color: var(--sage-ink); flex-shrink: 0; }
.sage-desktop .session-step-target { color: var(--sage-muted); min-width: 0; overflow-wrap: anywhere; }
.sage-desktop .session-step-state { margin-left: auto; font-size: var(--sage-fs-xs); color: var(--sage-faint); flex-shrink: 0; }
.sage-desktop .session-step-reasoning { list-style: none; padding: 4px 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .session-receipt-text { min-width: 0; overflow-wrap: anywhere; }
.sage-desktop .session-parallel-subruns { gap: 12px; }
.sage-desktop .process-live, .sage-desktop .turn-process { display: flex; flex-direction: column; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .turn-process-label { font-weight: 600; color: var(--sage-ink); }
.sage-desktop .turn-process-summary { color: var(--sage-muted); }
.sage-desktop .turn-process-files { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.sage-desktop .turn-process-toggle { padding: 4px 8px; font-size: var(--sage-fs-sm); }
.sage-desktop .turn-item-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.sage-desktop .turn-item-diff { margin-top: 4px; padding: 8px 12px; border-radius: 6px; background: var(--sage-surface); border: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-sm); }
.sage-desktop .companion-browser-panel, .sage-desktop .companion-excerpt-box { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
.sage-desktop .rail-artifacts, .sage-desktop .rail-materials, .sage-desktop .rail-participants, .sage-desktop .rail-browser, .sage-desktop .rail-preview { gap: 8px; }
.sage-desktop .rail-thread-status { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .rail-participant-name { font-weight: 500; color: var(--sage-ink); }
.sage-desktop .artifact-rail-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-desktop .side-chat-transcript { display: flex; flex-direction: column; gap: 8px; padding: 8px 12px; border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-sm); }
.sage-desktop .archive-tool-audit { display: flex; flex-direction: column; gap: 8px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); font-size: var(--sage-fs-sm); }
.sage-desktop .expert-avatar-mini { width: 20px; height: 20px; border-radius: 999px; object-fit: cover; flex-shrink: 0; border: 1px solid var(--sage-border-tertiary); background: var(--sage-raised); }
.sage-desktop .expert-avatar-mini.is-fallback { display: inline-flex; align-items: center; justify-content: center; font-size: var(--sage-fs-xs); font-weight: 600; color: var(--sage-muted); }
.sage-desktop .settings-appearance .style-card-mini-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 4px; }
.sage-desktop .settings-appearance .style-card-mini-avatars { display: inline-flex; align-items: center; gap: 4px; }
.sage-desktop .settings-appearance .style-card-mini-avatar { width: 20px; height: 20px; border-radius: 6px; object-fit: cover; border: 1px solid var(--sage-border-tertiary); }
.sage-desktop .settings-appearance .style-card-font-sample { font-size: var(--sage-fs-xs); font-weight: 600; letter-spacing: 0.01em; opacity: 0.85; }
.sage-desktop .settings-appearance .style-card-font-sample[data-preview-font="sharp-electric"] { font-family: "Space Grotesk", "Noto Sans SC", sans-serif; }
.sage-desktop .settings-appearance .style-card-font-sample[data-preview-font="comfortable-legible"] { font-family: "Atkinson Hyperlegible", "Noto Sans SC", sans-serif; }
.sage-desktop .settings-appearance .style-card-font-sample[data-preview-font="minimal-focus"] { font-family: "Geist", "Noto Sans SC", sans-serif; }
.sage-desktop .settings-appearance .style-card-font-sample[data-preview-font="sage"], .sage-desktop .settings-appearance .style-card-font-sample[data-preview-font="fashion-editorial"] { font-family: "Manrope", "Noto Sans SC", sans-serif; }
.sage-desktop:not([data-font-style="serif"]) .sg-page-title, .sage-desktop:not([data-font-style="serif"]) .page-header h1, .sage-desktop:not([data-font-style="serif"]) .expert-name, .sage-desktop:not([data-font-style="serif"]) .sg-metric-card-value, .sage-desktop:not([data-font-style="serif"]) .sage-assistant-h2, .sage-desktop:not([data-font-style="serif"]) .sage-assistant-h3 { font-family: "Manrope", "Noto Sans SC", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; font-variant-numeric: tabular-nums; }
.sage-desktop[data-font-style="serif"] :is(.sg-page-title, .page-header h1, .home-hero-title, .first-run-tagline, .expert-name, .sg-metric-card-value, .sage-assistant-h2, .sage-assistant-h3, .expert-metrics-grid dd, .usage-domain-cell dd) { font-family: "Songti SC", "STSong", "Noto Serif CJK SC", Georgia, serif; font-variant-numeric: tabular-nums; }
.sage-desktop .sg-row-actions { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .search-federated-all { display: flex; flex-direction: column; gap: 16px; }
.sage-desktop .collaboration-embedded { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.sage-desktop .inbox-promoted-panel { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.sage-desktop .ws-files-row[data-depth="1"] { padding-left: 28px; }
.sage-desktop .ws-files-row[data-depth="2"] { padding-left: 40px; }
.sage-desktop .ws-files-row[data-depth="3"] { padding-left: 52px; }
.sage-desktop .ws-files-row[data-depth="4"] { padding-left: 64px; }
.sage-desktop .expert-kb-add-row .sg-select { min-width: 0; flex: 1 1 180px; }
.sage-desktop .expert-metrics-strip { display: flex; flex-direction: column; gap: 12px; }
.sage-desktop .expert-metrics-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(112px, 1fr)); gap: 12px; margin: 0; font-variant-numeric: tabular-nums; }
.sage-desktop .expert-metrics-grid > div { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); }
.sage-desktop .expert-metrics-grid dt { font-size: var(--sage-fs-xs); color: var(--sage-muted); }
.sage-desktop:not([data-font-style="serif"]) .expert-metrics-grid dd { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); font-family: "Manrope", "Noto Sans SC", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; }
.sage-desktop .knowledge-wiki-markdown { font-size: var(--sage-fs-body-sm); line-height: 1.65; color: var(--sage-ink); min-width: 0; overflow-wrap: anywhere; }
.sage-desktop .small-menu { max-height: min(320px, 60vh); overflow-y: auto; }
.sage-desktop .usage-context-bar { display: flex; gap: 4px; height: 10px; border-radius: 999px; overflow: hidden; background: var(--sage-raised); }
.sage-desktop .usage-context-seg { display: block; height: 100%; border-radius: 999px; }
.sage-desktop .usage-context-seg[data-part="system"] { background: var(--sage-brand); }
.sage-desktop .usage-context-seg[data-part="tools"] { background: var(--sage-accent); }
.sage-desktop .usage-context-seg[data-part="messages"] { background: var(--sage-muted); }
.sage-desktop .usage-domain-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 12px; margin: 0; font-variant-numeric: tabular-nums; }
.sage-desktop .usage-domain-cell { display: flex; flex-direction: column; gap: 4px; padding: 12px; border-radius: 6px; background: var(--sage-raised); border: 1px solid var(--sage-divider-hairline); }
.sage-desktop .usage-domain-cell dt { font-size: var(--sage-fs-xs); color: var(--sage-muted); }
.sage-desktop:not([data-font-style="serif"]) .usage-domain-cell dd { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); font-family: "Manrope", "Noto Sans SC", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; }
.sage-desktop .settings-models .sg-card { padding: 16px 20px; gap: 12px; }
`
