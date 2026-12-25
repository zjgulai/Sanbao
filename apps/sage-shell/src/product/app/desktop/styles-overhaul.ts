/** Wave 139 (ADR-0429 D68): Component Class Coverage & Impeccable Overhaul Styles. */
export const SAGE_DESKTOP_OVERHAUL_CSS: string = `
.sage-desktop {
.md-link { color: var(--sage-link); }
.md-link { text-decoration: underline; text-underline-offset: 2px; }
.md-cites { display: flex; flex-wrap: wrap; gap: 8px; margin: 4px 0 12px; }
.md-cite-chip { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; padding: 4px 8px; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; font-size: var(--sage-fs-xs); line-height: 18px; color: var(--sage-muted); background: var(--sage-raised); cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.md-cite-chip:hover { color: var(--sage-brand); border-color: var(--sage-brand); }
.composer-goal-chip { border-color: var(--sage-brand); }
.reply-actions { display: inline-flex; align-items: center; gap: 8px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); }
.reply-actions .icon-button { width: auto; padding: 4px 8px; gap: 4px; }
.icon-button-text { font-size: var(--sage-fs-sm); line-height: 1.35; }
.session-turn-status { margin: 12px 0; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
.session-turn-headline { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.session-turn-status[data-status="running"] .session-turn-headline { color: var(--sage-ink); }
.session-turn-steps summary { cursor: pointer; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.session-step-list { margin: 8px 0 0; padding: 0 0 0 4px; list-style: none; }
.session-step-row { display: flex; align-items: center; gap: 8px; padding: 4px 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.session-step-row[data-step-state="running"] { color: var(--sage-ink); }
.session-step-row[data-step-state="failed"] { color: var(--sage-danger); }
.session-receipt-line { margin: 8px 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.session-failure-card { margin: 12px 0; padding: 12px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
.session-failure-title { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-danger); }
.session-failure-body { margin: 4px 0 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.session-failure-actions { display: flex; gap: 8px; margin-top: 8px; }
.session-title-edit { display: inline-flex; align-items: center; gap: 8px; min-height: 28px; min-width: 0; max-width: 100%; background: none; border: none; padding: 0; cursor: pointer; color: inherit; font: inherit; white-space: nowrap; flex-shrink: 1; }
.session-title-editing { display: inline-flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
.session-title-input { flex: 1; min-width: 0; max-width: 480px; padding: 4px 8px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body); font-weight: 600; }
.session-title-input:focus { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.session-title-edit-meta { font-size: var(--sage-fs-xs); color: var(--sage-muted); white-space: nowrap; }
.reply-more-wrap { position: relative; display: inline-flex; }
.small-menu.reply-more-menu { position: absolute; left: 0; bottom: calc(100% + 8px); min-width: 148px; z-index: 26; }
.message-flag-badge { display: inline-flex; align-items: center; margin-left: 8px; padding: 4px 8px; border: 1px solid var(--sage-warning); border-radius: 999px; font-size: var(--sage-fs-xs); font-weight: 500; color: var(--sage-warning); vertical-align: middle; }
.user-message [data-message-flag="on"] { color: var(--sage-warning); }
.session-empty { color: var(--sage-muted); overflow-wrap: anywhere; }
}
/* Complete component class coverage (model-selector, extensions-list, plan-write, draft-list, edit-drafts, workspace-rename, breadcrumbs) */
.sage-desktop {
.model-selector { position: relative; display: inline-flex; align-items: center; }
.model-selector-menu { position: absolute; bottom: calc(100% + 8px); left: 0; min-width: 248px; max-width: calc(100vw - 48px); max-height: min(360px, 55dvh); overflow-y: auto; z-index: 35; display: flex; flex-direction: column; gap: 8px; padding: 12px; background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: var(--sage-radius); box-shadow: var(--sage-shadow); }
.model-selector-group { display: flex; flex-direction: column; gap: 4px; }
.model-selector-group h3 { margin: 4px 8px 4px; font-size: var(--sage-fs-xs); font-weight: 500; color: var(--sage-faint); }
.model-selector-group button { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; padding: 8px 12px; border-radius: 6px; font-size: var(--sage-fs-body-sm); text-align: left; color: var(--sage-ink); }
.model-selector-group button[aria-checked="true"] { background: var(--sage-overlay); font-weight: 600; }
.model-selector-failures { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-sm); color: var(--sage-warning); }
.model-selector-failures p { margin: 0; }
.extensions-list, .draft-list, .edit-drafts-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.extensions-row, .draft-row, .edit-draft-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.extensions-row-name, .draft-row strong { font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.extensions-row-version, .draft-status, .edit-draft-path { font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.extensions-row-origin, .draft-attempt, .edit-draft-state, .edit-draft-writeback { margin-left: auto; padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-xs); color: var(--sage-muted); background: var(--sage-raised); }
.edit-draft-detail, .edit-draft-diff, .edit-draft-writeback-card { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
.edit-draft-field { display: flex; flex-direction: column; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.edit-draft-field textarea { width: 100%; min-width: 0; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--sage-fs-sm); resize: vertical; }
.edit-draft-actions { display: flex; flex-wrap: wrap; gap: 8px; }
}
/* ADR-0437 D7: the compliance warning is inserted between the textarea and the action row while
   the user types, which pushed 保存 / Diff / 准备回写 down by its own height. The slot below the
   textarea keeps a stable minimum so the action row does not move when the warning appears; the
   warning itself grows upward inside its own box rather than displacing the buttons. */
.sage-desktop {
.edit-draft-compliance-slot { display: flex; flex-direction: column; min-height: 0; }
.edit-draft-compliance-slot > .compliance-warning { margin: 0; }
.edit-draft-diff-body { margin: 0; padding: 8px 12px; border-radius: 10px; background: var(--sage-surface); border: 1px solid var(--sage-border); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--sage-fs-sm); white-space: pre-wrap; overflow-x: auto; max-height: 240px; }
.plan-write { display: flex; flex-direction: column; gap: 12px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.plan-write label { display: flex; flex-direction: column; gap: 4px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.plan-write input, .plan-write textarea { width: 100%; min-width: 0; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); resize: vertical; }
.workspace-rename { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.workspace-rename input { flex: 1; min-width: 140px; max-width: 240px; min-height: 36px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.workspace-rename .text-button { border: 1px solid var(--sage-border-tertiary); }
.extension-detail-breadcrumb { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.market-search-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 36px 20px; border: 1px dashed var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); text-align: center; }
.market-search-empty h2 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); }
.market-card-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.market-badge { padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 999px; font-size: var(--sage-fs-xs); line-height: 1.4; color: var(--sage-muted); }
.market-badge[data-badge="tier"] { border-color: var(--sage-brand-border); color: var(--sage-brand); }
.market-badge[data-badge="trust"] { border-color: var(--sage-success); color: var(--sage-success); }
.market-card-facts { display: flex; flex-direction: column; gap: 4px; margin: 0; width: 100%; }
.market-card-facts > div { display: flex; gap: 8px; font-size: var(--sage-fs-sm); }
.market-card-facts dt { flex: 0 0 auto; color: var(--sage-faint); }
.market-card-facts dt::after { content: '：'; }
.market-card-facts dd { margin: 0; color: var(--sage-muted); overflow-wrap: anywhere; }
.market-card-facts dd[data-peer-status="ok"] { color: var(--sage-success); }
.market-card-facts dd[data-peer-status="bad"] { color: var(--sage-danger); }
.market-card-facts dd[data-peer-status="unknown"] { color: var(--sage-warning); }
.market-card-install { display: flex; flex-direction: column; gap: 4px; width: 100%; padding: 8px 12px; border: 1px dashed var(--sage-border-tertiary); border-radius: var(--sage-radius); }
.market-card-install code { font-size: var(--sage-fs-sm); overflow-wrap: anywhere; }
.extension-tool-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.extension-tool-row { display: flex; flex-direction: column; gap: 4px; padding: 8px 0; border-top: 1px solid var(--sage-divider-hairline); }
.extension-tool-row:first-child { border-top: none; padding-top: 0; }
.extension-tool-row strong { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.extension-tool-args { font-size: var(--sage-fs-sm); color: var(--sage-muted); overflow-wrap: anywhere; }
.context-files-use { display: flex; flex-direction: column; gap: 4px; padding: 8px 8px; border-top: 1px solid var(--sage-divider-hairline); margin-top: 4px; }
.matter-roster { display: flex; flex-direction: column; gap: 12px; }
}


.sage-desktop .tool-result-table-wrap { max-width: 100%; overflow-x: auto; display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.sage-desktop {
.tool-result-table { width: 100%; min-width: 100%; border-collapse: collapse; font-size: var(--sage-fs-body-sm); background: var(--sage-surface); border-radius: 6px; overflow: hidden; }
.tool-result-kv { min-width: 0; overflow-wrap: anywhere; }
}
.sage-desktop .run-log-panel { display: flex; flex-direction: column; gap: 8px; padding: var(--sage-density-card-padding); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-surface); }
.sage-desktop {
.archive-output { max-width: 100%; overflow-x: auto; white-space: pre-wrap; overflow-wrap: anywhere; padding: 12px 12px; border-radius: 10px; background: var(--sage-raised); border: 1px solid var(--sage-border-tertiary); font-size: var(--sage-fs-sm); }
.archive-user-texts, .archive-clarifications { list-style: none; margin: 4px 0 0; padding: 0; display: grid; gap: 4px; }
.matter-row { flex-wrap: wrap; min-width: 0; }
.matter-row > strong, .matter-row > small { min-width: 0; overflow-wrap: anywhere; }
.settings-models-select-value { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.streaming-message { border-color: var(--sage-brand-border); }
.session-state[data-session-state="executing"] { color: var(--sage-brand); }
.side-panel-toggle { position: relative; z-index: 31; }
.side-panel-toggle[aria-pressed="true"] { background: var(--sage-overlay); color: var(--sage-ink); }
}
.sage-desktop .settings-modal-backdrop { z-index: 60; position: fixed; inset: 0; display: grid; place-items: safe center; padding: 16px; overflow-y: auto; background: color-mix(in oklab, var(--sage-surface) 72%, transparent); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); }
.sage-desktop .knowledge-dialog, .sage-desktop .automation-dialog, .sage-desktop .settings-modal { max-height: calc(100dvh - 48px); overflow-y: auto; }
.sage-desktop .home-page:has(.session-layout.preview-open) .home-composer { width: min(820px, calc(100% - 544px)); margin-left: 32px; margin-right: auto; }
:root[data-sage-density="compact"] .sage-desktop .composer { padding: 12px 16px 8px; }
.sage-desktop .composer.composer-drop-hover { border-color: var(--sage-focus); box-shadow: 0 0 0 2px var(--sage-focus); }
:root[data-sage-density="compact"] .sage-desktop .text-button, :root[data-sage-density="compact"] .sage-desktop .sg-button, :root[data-sage-density="compact"] .sage-desktop .primary-button { min-height: var(--sage-density-control-min-height); }
:root[data-sage-density="compact"] .sage-desktop .matter-row, :root[data-sage-density="compact"] .sage-desktop .extensions-row { padding: 8px 12px; }
.sage-desktop[data-content-width="standard"] .welcome-content, .sage-desktop[data-content-width="standard"] .home-composer, .sage-desktop[data-content-width="standard"] .partition-page, .sage-desktop[data-content-width="standard"] .workspace-page, .sage-desktop[data-content-width="standard"] .search-page, .sage-desktop[data-content-width="standard"] .settings-shell, .sage-desktop[data-content-width="standard"] .knowledge-page, .sage-desktop[data-content-width="standard"] .automation-page, .sage-desktop[data-content-width="standard"] .experts-page, .sage-desktop[data-content-width="standard"] .extensions-page, .sage-desktop[data-content-width="standard"] .collaboration-page, .sage-desktop[data-content-width="standard"] .notifications-page { width: min(1040px, calc(100% - 56px)); }
.sage-desktop[data-content-width="wide"] .welcome-content, .sage-desktop[data-content-width="wide"] .home-composer, .sage-desktop[data-content-width="wide"] .partition-page, .sage-desktop[data-content-width="wide"] .workspace-page, .sage-desktop[data-content-width="wide"] .search-page, .sage-desktop[data-content-width="wide"] .settings-shell, .sage-desktop[data-content-width="wide"] .knowledge-page, .sage-desktop[data-content-width="wide"] .automation-page, .sage-desktop[data-content-width="wide"] .experts-page, .sage-desktop[data-content-width="wide"] .extensions-page, .sage-desktop[data-content-width="wide"] .collaboration-page, .sage-desktop[data-content-width="wide"] .notifications-page { width: min(1480px, calc(100% - 40px)); }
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
.sage-desktop {
table, .tool-result-table, code, .settings-models-row-meta { font-variant-numeric: tabular-nums; }
.page-tabs { display: inline-flex; align-items: center; gap: 4px; padding: 4px; background: var(--sage-raised); border: 1px solid var(--sage-border); border-radius: 10px; }
.page-tabs [role="tab"] { min-height: 30px; padding: 4px 12px; border: 0; border-radius: 6px; font-size: var(--sage-fs-body-sm); line-height: 20px; }
.knowledge-topbar-tools input, .page-tools input, .collaboration-topbar-tools input { height: 36px; min-height: 36px; width: clamp(180px, 22vw, 260px); max-width: 280px; padding: 0 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); font-size: var(--sage-fs-body-sm); }
.knowledge-bases { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
.composer-chips[aria-label="跨境电商确定性核算工具箱"] { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; padding: 12px; background: var(--sage-raised); border: 1px solid var(--sage-border); border-radius: 10px; margin-bottom: 12px; }
.composer-chips[aria-label="跨境电商确定性核算工具箱"] > label.composer-mode-chip { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 34px; padding: 4px 12px; background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: 6px; font-size: var(--sage-fs-sm); }
.composer-chips[aria-label="跨境电商确定性核算工具箱"] > label.composer-mode-chip input { width: 72px; height: 24px; padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-raised); font-size: var(--sage-fs-sm); text-align: right; font-variant-numeric: tabular-nums; }
.composer-chips[aria-label="跨境电商确定性核算工具箱"] > button.text-button { min-height: 34px; padding: 8px 12px; background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: 6px; font-size: var(--sage-fs-body-sm); font-weight: 500; text-align: center; justify-content: center; }
}

.sage-desktop .tool-results-section { margin: 0 32px 16px; padding: 16px 20px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); display: flex; flex-direction: column; gap: 12px; max-height: none; overflow-y: visible; }
.sage-desktop {
.tool-results-section > strong { font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.tool-results-section > ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 16px; }
.tool-results-section li.tool-result-row { display: flex; flex-direction: column; align-items: stretch; gap: 12px; padding: 16px 0; border: 0; border-bottom: 1px solid var(--sage-divider-hairline); border-radius: 0; background: var(--sage-raised); min-width: 0; }
.tool-result-head { font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); padding-bottom: 8px; border-bottom: 1px solid var(--sage-divider-hairline); }
}
.sage-desktop .tool-result-table th { background: var(--sage-bubble); color: var(--sage-ink); font-weight: 600; padding: 8px 12px; white-space: nowrap; }
.sage-desktop {
.tool-result-table td { padding: 8px 12px; color: var(--sage-ink); }
.user-message { display: flex; flex-direction: column; align-items: flex-end; margin-bottom: 16px; }
.assistant-message table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: var(--sage-fs-body-sm); }
.assistant-message th, .assistant-message td { border: 1px solid var(--sage-border); padding: 8px 12px; text-align: left; }
.assistant-message th { background: var(--sage-raised); font-weight: 600; }
}
.sage-desktop .side-chats-section, .sage-desktop .control-list, .sage-desktop .terminal-section, .sage-desktop .session-archive-section { margin: 0 32px 12px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .composer-slash-menu { position: absolute; bottom: calc(100% + 8px); left: 0; width: 100%; max-height: min(320px, 55dvh); overflow-y: auto; z-index: 40; display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: var(--sage-radius); background: var(--sage-surface); box-shadow: var(--sage-shadow); }
.sage-desktop .composer-slash-menu[data-placement="below"] { bottom: auto; top: calc(100% + 8px); }
.sage-desktop .composer-slash-menu > [role="group"] { flex-shrink: 0; display: flex; flex-direction: column; gap: 2px; }
.sage-desktop .composer-slash-option { flex-shrink: 0; min-height: 36px; box-sizing: border-box; display: flex; flex-direction: column; align-items: flex-start; gap: 4px; width: 100%; padding: 8px 12px; border: 0; border-radius: 6px; background: transparent; text-align: left; cursor: pointer; }
.sage-desktop .composer-slash-option:hover, .sage-desktop .composer-slash-option[aria-selected="true"] { background: var(--sage-overlay); }
.sage-desktop {
.composer-slash-head { display: flex; align-items: baseline; gap: 8px; min-width: 0; max-width: 100%; }
.composer-slash-head strong { flex-shrink: 0; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); }
.composer-slash-head small { font-size: var(--sage-fs-xs); color: var(--sage-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.composer-slash-summary { max-width: 100%; font-size: var(--sage-fs-sm); line-height: 1.5; color: var(--sage-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.composer-entry-badge { position: absolute; top: -6px; right: -6px; min-width: 15px; height: 15px; padding: 0 4px; border-radius: 999px; background: var(--sage-action); color: var(--sage-action-text); font-size: var(--sage-fs-xs); line-height: 15px; text-align: center; pointer-events: none; }
.composer-queue-badge { display: inline-flex; align-items: center; height: 24px; padding: 0 12px; border-radius: 999px; background: var(--sage-overlay); color: var(--sage-muted); font-size: var(--sage-fs-xs); white-space: nowrap; }
}
.sage-desktop .tool-results-section, .sage-desktop .side-chats-section, .sage-desktop .terminal-section, .sage-desktop .session-archive-section, .sage-desktop .control-list { flex-shrink: 0; }
.sage-desktop .automation-page .workspace-list { list-style: none; margin: 12px 0 0; padding: 0; display: grid; gap: 12px; }
.sage-desktop .automation-page .matter-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; padding: 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .automation-page .matter-row small { flex: 1 1 240px; color: var(--sage-muted); }
.sage-desktop .automation-page .matter-row button.text-button { min-height: 32px; padding: 4px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-raised); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop {
.settings-modal-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-divider); }
.settings-modal form > .settings-modal-actions { position: sticky; bottom: 0; padding-top: 16px; border-top: 1px solid var(--sage-divider); background: var(--sage-surface); }
.settings-models-modelid > .text-button { flex: none; white-space: nowrap; }
.settings-models .composer-chips > .text-button { min-height: 30px; padding: 4px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; background: var(--sage-raised); color: var(--sage-ink); font-size: var(--sage-fs-sm); }
.extensions-add-menu { position: absolute; top: calc(100% + 4px); right: 0; left: auto; bottom: auto; }
.workspace-note.compliance-warning { padding: 12px 16px; border: 1px solid var(--sage-brand-border); border-radius: var(--sage-radius); background: var(--sage-raised); display: flex; align-items: center; justify-content: space-between; gap: 12px; font-weight: 600; }
.workspace-note.compliance-warning[data-risk="high"] { border-color: var(--sage-focus); }
}
.sage-desktop .effective-context-chip { margin-top: 8px; padding: 4px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-sm); display: inline-flex; align-items: center; gap: 8px; }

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
.sage-desktop {
.md-code-block .hljs { color: var(--sage-ink); }
.md-code-block .hljs-comment, .md-code-block .hljs-quote { color: var(--sage-faint); font-style: italic; }
.md-code-block .hljs-keyword, .md-code-block .hljs-selector-tag, .md-code-block .hljs-type { color: var(--sage-brand); }
.md-code-block .hljs-string, .md-code-block .hljs-regexp, .md-code-block .hljs-addition { color: var(--sage-success); }
.md-code-block .hljs-number, .md-code-block .hljs-literal, .md-code-block .hljs-built_in, .md-code-block .hljs-attr, .md-code-block .hljs-variable, .md-code-block .hljs-template-variable { color: color-mix(in oklab, var(--sage-warning) 75%, var(--sage-ink)); }
.md-code-block .hljs-title, .md-code-block .hljs-section, .md-code-block .hljs-name { color: color-mix(in oklab, var(--sage-ink) 50%, var(--sage-link)); font-weight: 500; }
.md-code-block .hljs-deletion, .md-code-block .hljs-meta { color: var(--sage-danger); }
}
/* T7: collapsible 思考过程 blocks — a muted disclosure over the streaming assistant row. */
.sage-desktop {
.reasoning-block { margin: 4px 0 8px; border: 1px solid var(--sage-divider-hairline); border-radius: 10px; background: var(--sage-raised); }
.reasoning-toggle { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 12px; border: 0; background: transparent; color: var(--sage-muted); font-size: var(--sage-fs-sm); text-align: left; cursor: pointer; }
.reasoning-toggle .reasoning-label { font-weight: 600; color: var(--sage-ink); flex-shrink: 0; }
.reasoning-toggle .reasoning-summary { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--sage-faint); }
.reasoning-block[data-running] .reasoning-summary { color: var(--sage-muted); }
.reasoning-toggle .reasoning-chevron { flex-shrink: 0; color: var(--sage-faint); }
.reasoning-body { padding: 0 12px 8px 28px; color: var(--sage-muted); font-size: var(--sage-fs-sm); white-space: pre-wrap; overflow-wrap: anywhere; }
.user-message-version-nav { display: inline-flex; align-items: center; gap: 8px; margin: 4px 0 0 8px; }
.user-message-version-nav .text-button { padding: 0 4px; line-height: 1.2; }
.attachment-thumb { width: 40px; height: 40px; flex-shrink: 0; object-fit: cover; border-radius: 6px; border: 1px solid var(--sage-border-tertiary); background: var(--sage-raised); }
.attachment-thumb-note { flex-shrink: 0; font-size: var(--sage-fs-xs); color: var(--sage-muted); }
}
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
.sage-desktop {
.settings-models-row-menu { position: absolute; right: 0; top: calc(100% + 4px); min-width: 140px; z-index: 26; display: flex; flex-direction: column; gap: 4px; padding: 8px; background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: 10px; box-shadow: var(--sage-shadow); }
.settings-models-row-menu button { text-align: left; width: 100%; padding: 8px 12px; border-radius: 6px; font-size: var(--sage-fs-body-sm); }
.settings-models-field { display: grid; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.settings-models-field input, .settings-models-text { width: 100%; min-width: 0; min-height: 40px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.settings-models-select { position: relative; }
.settings-models-select > button { width: 100%; min-height: 40px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); display: flex; align-items: center; justify-content: space-between; text-align: left; font-size: var(--sage-fs-body-sm); }
.settings-models-options { position: absolute; left: 0; right: 0; top: calc(100% + 4px); max-height: 240px; overflow-y: auto; z-index: 26; display: flex; flex-direction: column; gap: 4px; padding: 8px; background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: 10px; box-shadow: var(--sage-shadow); }
.settings-models-options h3 { margin: 8px 8px 4px; font-size: var(--sage-fs-xs); color: var(--sage-faint); }
.settings-models-options button { display: flex; align-items: center; justify-content: space-between; width: 100%; padding: 8px 12px; border-radius: 6px; text-align: left; font-size: var(--sage-fs-body-sm); }
.settings-models-modelid { display: flex; gap: 8px; align-items: center; }
.settings-models-modelids { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px; }
.settings-models-modelids li { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; font-size: var(--sage-fs-sm); }
.settings-models-empty { padding: 36px 20px; border: 1px dashed var(--sage-border-tertiary); border-radius: var(--sage-radius); background: var(--sage-surface); text-align: center; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.model-selector-backdrop { position: fixed; inset: 0; z-index: 25; }
.matter-admin-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 8px 0; }
.matter-admin-actions input { min-width: 0; width: 180px; min-height: 38px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 8px 12px; background: var(--sage-surface); font-size: var(--sage-fs-body-sm); }
.matter-admin-actions select { min-height: 38px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.matter-admin-actions .text-button { border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 8px 12px; }
.matter-admin-details { margin: 8px 0; }
.matter-admin-details > summary { cursor: pointer; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.matter-row-ws-pick { min-height: 30px; padding: 4px 8px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); }
.matter-row-workspace { color: var(--sage-muted); }
.settings-inline-input input { min-width: 0; width: 160px; min-height: 38px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 8px 12px; background: var(--sage-surface); font-size: var(--sage-fs-body-sm); }
.settings-shortcuts-send { position: relative; min-width: 0; }
.settings-basic-select { display: inline-flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 110px; min-height: 38px; padding: 8px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.settings-shortcuts-send-menu { position: absolute; right: 0; top: calc(100% + 4px); min-width: 180px; z-index: 26; display: flex; flex-direction: column; gap: 4px; padding: 8px; background: var(--sage-surface); border: 1px solid var(--sage-border-tertiary); border-radius: 10px; box-shadow: var(--sage-shadow); }
.settings-shortcuts-send-menu button { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; padding: 8px 12px; border-radius: 6px; text-align: left; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.settings-shortcuts-send-menu button[aria-selected="true"] { background: var(--sage-overlay); font-weight: 600; }
.settings-modal { min-width: 300px; max-width: 460px; display: grid; gap: 12px; padding: 24px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); box-shadow: var(--sage-shadow); }
.sg-dialog.settings-modal { width: auto; animation: none; }
.settings-modal-content { display: contents; }
.settings-modal h3 { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; }
.settings-modal p { margin: 0; color: var(--sage-muted); font-size: var(--sage-fs-body); overflow-wrap: anywhere; }
.settings-modal-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding-top: 16px; border-top: 1px solid var(--sage-divider); }
.settings-modal-actions > p { margin: 0 auto 0 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.settings-memory-group h3 { color: var(--sage-ink); font-size: var(--sage-fs-body); font-weight: 600; }
.settings-memory-content { margin: 0; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); overflow-wrap: anywhere; }
.settings-memory-actions { padding: 0; gap: 8px; }
.settings-memory-actions small { color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.settings-memory-edit { display: flex; align-items: center; gap: 8px; width: 100%; }
.settings-memory-edit input { min-width: 0; flex: 1 1 auto; min-height: 32px; height: 32px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; padding: 0 12px; background: var(--sage-surface); font-size: var(--sage-fs-body-sm); }
.settings-memory-quick-add select { flex: 0 0 auto; height: 32px; min-height: 32px; padding: 0 28px 0 10px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.settings-memory-quick-add button[aria-label="快速添加记忆"] { flex: 0 0 auto; height: 32px; min-height: 32px; white-space: nowrap; }
}

.sage-desktop {
.review-section { display: flex; flex-direction: column; gap: 12px; margin: 0 0 16px; }
.review-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.review-report { display: flex; flex-direction: column; gap: 12px; padding: 16px 16px; background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); }
.review-report-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.review-report-head h3 { margin: 0 0 4px; font-size: var(--sage-fs-body); font-weight: 600; color: var(--sage-ink); }
.review-report-meta { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.review-report-state { flex: none; font-size: var(--sage-fs-sm); color: var(--sage-muted); border: 1px solid var(--sage-border); border-radius: 999px; padding: 4px 12px; }
.review-report-side { display: flex; align-items: center; gap: 8px; flex: none; }
.review-category-counts { display: flex; flex-wrap: wrap; gap: 8px; }
.review-category-count { font-size: var(--sage-fs-sm); color: var(--sage-muted); background: var(--sage-raised); border: 1px solid var(--sage-border); border-radius: 999px; padding: 4px 12px; }
.review-experts { display: flex; flex-wrap: wrap; gap: 8px; }
.review-expert { font-size: var(--sage-fs-sm); color: var(--sage-muted); background: var(--sage-raised); border: 1px solid var(--sage-border); border-radius: 999px; padding: 4px 12px; }
.review-empty { margin: 0; font-size: var(--sage-fs-body-sm); color: var(--sage-muted); }
.review-findings { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
.review-finding { display: flex; flex-direction: column; gap: 8px; padding: 12px 12px; border: 0; border-radius: 10px; background: var(--sage-raised); }
.review-finding-applied, .review-finding-dismissed { background: var(--sage-surface); color: var(--sage-muted); border-color: var(--sage-divider-hairline); }
.review-finding-head { display: flex; align-items: center; gap: 8px; }
.review-badge { font-size: var(--sage-fs-xs); font-weight: 600; border-radius: 6px; padding: 4px 8px; }
.review-severity-high { color: var(--sage-danger); border: 1px solid var(--sage-danger); }
.review-severity-medium { color: var(--sage-warning); border: 1px solid var(--sage-warning); }
.review-severity-low { color: var(--sage-muted); border: 1px solid var(--sage-border); }
.review-category { font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-ink); }
.review-status { margin-left: auto; font-size: var(--sage-fs-xs); color: var(--sage-muted); }
.review-quote { margin: 0; padding: 8px 12px; border-left: 2px solid var(--sage-border); font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.review-suggestion, .review-basis { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.review-finding-actions { display: flex; gap: 12px; }
}
/* 2026-11-12 Figma composer card bottom row: three flat context entries + binding readout row. */
.sage-desktop {
.composer-entry { position: relative; display: inline-flex; align-items: center; gap: 8px; height: 32px; padding: 0 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); white-space: nowrap; }
.composer-entry:hover { background: var(--sage-overlay); }
.composer-entry[aria-expanded="true"] { border-color: var(--sage-focus); }
.composer-entry-menu { min-width: 220px; }
.composer-expert-menu { min-width: 280px; max-width: min(360px, calc(100vw - 48px)); }
.market-snapshot-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(268px, 100%), 1fr)); gap: 16px; align-items: stretch; }
.market-snapshot-card.extension-card { height: 100%; min-height: 152px; display: flex; flex-direction: column; justify-content: space-between; align-items: stretch; gap: 8px; padding: 16px; transition: border-color var(--sage-motion); }
.market-snapshot-card.extension-card:hover { border-color: var(--sage-brand-border); }
.extension-card .market-card-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; width: 100%; }
.extension-card .market-card-head > strong { font-size: var(--sage-fs-body); line-height: 1.45; font-weight: 600; color: var(--sage-ink); flex: 1 1 140px; min-width: 0; overflow-wrap: anywhere; }
.extension-card .market-card-badges { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 4px; flex-shrink: 0; }
.extension-card-desc { margin: 0; font-size: var(--sage-fs-body-sm); line-height: 20px; color: var(--sage-muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 40px; }
.extension-card-meta { font-size: var(--sage-fs-sm); color: var(--sage-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
}
.sage-desktop .extension-card .market-card-actions { margin-top: auto; padding-top: 16px; border-top: 1px solid var(--sage-divider-hairline); width: 100%; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; row-gap: 8px; }
.sage-desktop {
.extension-detail-summary { margin: 4px 0 0; font-size: var(--sage-fs-body); line-height: 22px; color: var(--sage-ink); }
.extension-facts { display: grid; gap: 0; margin: 0; }
.extension-facts > div { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-body-sm); line-height: 20px; }
.extension-facts > div:last-child { border-bottom: 0; }
.extension-facts dt { color: var(--sage-muted); }
.extension-facts dd { margin: 0; color: var(--sage-ink); text-align: right; }
.extension-sop-pre { margin: 0; padding: 12px 16px; border-radius: 10px; background: var(--sage-raised); border: 1px solid var(--sage-border-tertiary); font-size: var(--sage-fs-body-sm); line-height: 20px; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--sage-ink); }
.composer-expert-title { margin-left: 8px; color: var(--sage-faint); font-size: var(--sage-fs-xs); }
.composer-bindings { display: flex; align-items: center; gap: 8px; margin-top: 8px; padding: 12px 4px 0; border-top: 1px solid var(--sage-divider); font-size: var(--sage-fs-sm); color: var(--sage-muted); }
}
:root[data-sage-density="compact"] .sage-desktop .composer-bindings { padding-top: 8px; }
.sage-desktop {
.composer-binding-host { position: relative; display: inline-flex; }
.composer-binding { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border-radius: 6px; color: var(--sage-muted); font-size: var(--sage-fs-sm); white-space: nowrap; }
.composer-binding:hover { background: var(--sage-overlay); color: var(--sage-ink); }
.composer-binding[aria-expanded="true"] { color: var(--sage-ink); }
.composer-binding-static { padding: 4px 8px; }
.composer-bindings .model-selector { display: inline-flex; }
.composer-bindings .model-selector .text-button { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border-radius: 6px; color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.composer-bindings .model-selector .text-button:hover { background: var(--sage-overlay); color: var(--sage-ink); }
.composer-bindings-right { margin-left: auto; display: inline-flex; align-items: center; }
.composer-advanced { position: relative; display: inline-flex; }
.composer-advanced-toggle { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border: none; border-radius: 6px; background: none; color: var(--sage-muted); font-size: var(--sage-fs-sm); cursor: pointer; }
.composer-advanced-toggle:hover, .composer-advanced-toggle[data-advanced-open="true"] { background: var(--sage-overlay); color: var(--sage-ink); }
.composer-advanced-popover { position: absolute; right: 0; bottom: calc(100% + 6px); z-index: 30; display: flex; flex-direction: column; gap: 8px; min-width: 260px; max-width: 340px; padding: 12px 12px; border: 1px solid var(--sage-divider); border-radius: 10px; background: var(--sage-surface); box-shadow: var(--sage-shadow); }
.composer-advanced-row { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); flex-wrap: wrap; }
.composer-advanced-readout { color: var(--sage-muted); font-size: var(--sage-fs-xs); }
.composer-hint-strip { margin: 8px 4px 0; padding: 8px 12px; border-radius: 10px; background: var(--sage-overlay); color: var(--sage-ink); font-size: var(--sage-fs-sm); line-height: 1.5; }
.composer-compaction-note { margin-right: 12px; color: var(--sage-muted); font-size: var(--sage-fs-xs); line-height: 16px; white-space: nowrap; }
.composer-compaction-note[data-state="failed"] { color: var(--sage-danger); }
.composer-status-line { margin: 8px 0 0; font-size: var(--sage-fs-sm); line-height: 1.6; color: var(--sage-muted); text-align: center; }
.composer-status-line[data-composer-status="paused"], .composer-status-line[data-composer-status="blocked"] { color: var(--sage-warning); }
.home-composer[data-composer-state="paused"] .composer, .home-composer[data-composer-state="blocked"] .composer { border-color: var(--sage-warning); }
.context-ring { display: inline-flex; align-items: center; }
.context-ring .track { stroke: var(--sage-border-tertiary); }
.context-ring .fill { stroke: var(--sage-action); }
.context-ring[data-tone="warning"] .fill { stroke: var(--sage-warning); }
.context-ring[data-tone="danger"] .fill { stroke: var(--sage-danger); }
}

/* A1+A2 会话过程装配：工具结果按回合分组（会话尾卡默认折叠的 disclosure，组内按工具类
   扁平分段），右栏「进度」轨迹视图为同节点集的全展开。行沿用 .tool-result-row 发丝线分隔。 */
.sage-desktop .tool-results-section details.process-turn, .sage-desktop details.process-turn.process-turn-inline { border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
/* B2 (ADR-0491 D8): the settled turn's process disclosure sits inside the reply it belongs
   to; the tail keeps the same card chrome for turns whose replies are not on screen. */
.sage-desktop {
.assistant-message details.process-turn.process-turn-inline { margin-top: 12px; }
.rail-attention-dot { display: inline-block; width: 7px; height: 7px; margin-left: 8px; border-radius: 50%; background: var(--sage-brand); vertical-align: 1px; }
.process-turn-summary { display: flex; align-items: center; gap: 8px; padding: 12px 16px; font-size: var(--sage-fs-body-sm); font-weight: 600; color: var(--sage-ink); cursor: pointer; }
.process-turn-summary:hover { color: var(--sage-ink); }
.process-turn-body { padding: 0 16px 12px; display: flex; flex-direction: column; gap: 12px; }
.process-class-block { display: flex; flex-direction: column; gap: 0; }
.process-group-label { display: flex; align-items: center; gap: 8px; margin: 0 0 4px; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-muted); }
.tool-results-section .process-group-list, .process-trajectory .process-group-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0; }
.process-group-list li.tool-result-row, .process-trajectory li.tool-result-row { display: flex; flex-direction: column; align-items: stretch; gap: 8px; padding: 12px 0; border-top: 1px solid var(--sage-divider-hairline); background: transparent; }
.process-group-list li.tool-result-row:first-child, .process-trajectory li.tool-result-row:first-child { border-top: 0; }
.tool-results-section .process-group-list li.tool-result-row { border: 0; border-top: 1px solid var(--sage-divider-hairline); border-radius: 0; }
.process-trajectory { display: flex; flex-direction: column; gap: 16px; margin: 4px 0 12px; }
.process-trajectory-turn { display: flex; flex-direction: column; gap: 8px; }
.process-turn-label { display: flex; align-items: center; gap: 8px; margin: 0; font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-muted); }
.process-sources { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); }
.process-sources-label { font-size: var(--sage-fs-sm); font-weight: 600; color: var(--sage-muted); }
.process-source { font-size: var(--sage-fs-sm); color: var(--sage-muted); }
button.process-source { padding: 4px 8px; border-radius: 6px; }
.process-sources-more { font-size: var(--sage-fs-sm); color: var(--sage-faint); }
}

/* Session Action Dock, Turn Process, Companion Browser, Review Rewrite & Composer classes (ADR-0632). */
.sage-desktop {
.control-card { display: flex; flex-direction: column; gap: 12px; }
.control-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.approval-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.approval-risk-summary { margin: 0; font-size: var(--sage-fs-sm); line-height: 1.5; color: var(--sage-muted); }
.approval-estimate-details { border: 1px solid var(--sage-divider-hairline); border-radius: 6px; padding: 8px 12px; background: var(--sage-raised); }
.approval-estimate-details > summary { cursor: pointer; font-size: var(--sage-fs-sm); font-weight: 500; color: var(--sage-ink); }
.approval-estimate-box { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.approval-grant-picker { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; border: 1px solid var(--sage-divider-hairline); border-radius: 6px; background: var(--sage-raised); }
.approval-grant-option { display: inline-flex; align-items: center; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-ink); cursor: pointer; }
.approval-grant-hours { min-height: 28px; padding: 4px 8px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); }
.clarification-receipts-fold { margin-top: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.clarification-receipts-fold > summary { cursor: pointer; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.delivery-contract-check { display: flex; flex-direction: column; gap: 8px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); border: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-sm); }
.delivery-playbook-save { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline); }
.review-notice { margin: 4px 0 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.review-rewrite-banner { justify-content: space-between; border-radius: 6px; padding: 8px 12px; background: var(--sage-raised); }
.review-rewrite-inspect { gap: 8px; }
.review-rewrite-diff-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.review-rewrite-diff-item { padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); border: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-sm); }
.composer-slash-group-label { display: block; padding: 4px 12px; font-size: var(--sage-fs-xs); font-weight: 600; color: var(--sage-faint); }
.composer-presend-preview { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 8px 12px; margin-top: 8px; border-radius: 6px; background: var(--sage-raised); font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.sage-estimate-panel { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-sm); color: var(--sage-ink); }
.sage-suggestions-block { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
.user-message-edit { display: flex; flex-direction: column; gap: 8px; width: min(100%, 640px); padding: 12px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.user-message-versions { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); font-size: var(--sage-fs-sm); }
.session-history-banner { display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px; padding: 12px 16px; border: 1px solid var(--sage-divider-hairline); border-radius: 10px; background: var(--sage-raised); }
.turn-stream, .historical-turn { display: flex; flex-direction: column; gap: 8px; }
.session-step-verb { font-weight: 600; color: var(--sage-ink); flex-shrink: 0; }
.session-step-target { color: var(--sage-muted); min-width: 0; overflow-wrap: anywhere; }
.session-step-state { margin-left: auto; font-size: var(--sage-fs-xs); color: var(--sage-faint); flex-shrink: 0; }
.session-step-reasoning { list-style: none; padding: 4px 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.session-receipt-text { min-width: 0; overflow-wrap: anywhere; }
.session-parallel-subruns { gap: 12px; }
.process-live, .turn-process { display: flex; flex-direction: column; gap: 8px; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.turn-process-label { font-weight: 600; color: var(--sage-ink); }
.turn-process-summary { color: var(--sage-muted); }
.turn-process-files { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.turn-process-toggle { padding: 4px 8px; font-size: var(--sage-fs-sm); }
.turn-item-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.turn-item-diff { margin-top: 4px; padding: 8px 12px; border-radius: 6px; background: var(--sage-surface); border: 1px solid var(--sage-divider-hairline); font-size: var(--sage-fs-sm); }
.companion-browser-panel, .companion-excerpt-box { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 10px; background: var(--sage-raised); }
.rail-artifacts, .rail-materials, .rail-participants, .rail-browser, .rail-preview { gap: 8px; }
.rail-thread-status { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.rail-participant-name { font-weight: 500; color: var(--sage-ink); }
.artifact-rail-note { margin: 0; font-size: var(--sage-fs-sm); color: var(--sage-muted); }
.side-chat-transcript { display: flex; flex-direction: column; gap: 8px; padding: 8px 12px; border-radius: 10px; background: var(--sage-raised); font-size: var(--sage-fs-sm); }
.archive-tool-audit { display: flex; flex-direction: column; gap: 8px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); font-size: var(--sage-fs-sm); }
.expert-avatar-mini { width: 20px; height: 20px; border-radius: 999px; object-fit: cover; flex-shrink: 0; border: 1px solid var(--sage-border-tertiary); background: var(--sage-raised); }
.expert-avatar-mini.is-fallback { display: inline-flex; align-items: center; justify-content: center; font-size: var(--sage-fs-xs); font-weight: 600; color: var(--sage-muted); }
}
.sage-desktop:not([data-font-style="serif"]) .sg-page-title, .sage-desktop:not([data-font-style="serif"]) .page-header h1, .sage-desktop:not([data-font-style="serif"]) .expert-name, .sage-desktop:not([data-font-style="serif"]) .sg-metric-card-value, .sage-desktop:not([data-font-style="serif"]) .sage-assistant-h2, .sage-desktop:not([data-font-style="serif"]) .sage-assistant-h3 { font-family: "Manrope", "Noto Sans SC", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; font-variant-numeric: tabular-nums; }
.sage-desktop[data-font-style="serif"] :is(.sg-page-title, .page-header h1, .home-hero-title, .first-run-tagline, .expert-name, .sg-metric-card-value, .sage-assistant-h2, .sage-assistant-h3, .expert-metrics-grid dd, .usage-domain-cell dd) { font-family: "Songti SC", "STSong", "Noto Serif CJK SC", Georgia, serif; font-variant-numeric: tabular-nums; }
.sage-desktop {
.sg-row-actions { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.search-federated-all { display: flex; flex-direction: column; gap: 16px; }
.collaboration-embedded { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.inbox-promoted-panel { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.ws-files-row[data-depth="1"] { padding-left: 28px; }
.ws-files-row[data-depth="2"] { padding-left: 40px; }
.ws-files-row[data-depth="3"] { padding-left: 52px; }
.ws-files-row[data-depth="4"] { padding-left: 64px; }
.expert-kb-add-row .sg-select { min-width: 0; flex: 1 1 180px; }
.expert-metrics-strip { display: flex; flex-direction: column; gap: 12px; }
.expert-metrics-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(112px, 1fr)); gap: 12px; margin: 0; font-variant-numeric: tabular-nums; }
.expert-metrics-grid > div { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); }
.expert-metrics-grid dt { font-size: var(--sage-fs-xs); color: var(--sage-muted); }
}
.sage-desktop:not([data-font-style="serif"]) .expert-metrics-grid dd { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); font-family: "Manrope", "Noto Sans SC", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; }
.sage-desktop {
.knowledge-wiki-markdown { font-size: var(--sage-fs-body-sm); line-height: 1.65; color: var(--sage-ink); min-width: 0; overflow-wrap: anywhere; }
.small-menu { max-height: min(320px, 60vh); overflow-y: auto; }
.usage-context-bar { display: flex; gap: 4px; height: 10px; border-radius: 999px; overflow: hidden; background: var(--sage-raised); }
.usage-context-seg { display: block; height: 100%; border-radius: 999px; }
.usage-context-seg[data-part="system"] { background: var(--sage-brand); }
.usage-context-seg[data-part="tools"] { background: var(--sage-accent); }
.usage-context-seg[data-part="messages"] { background: var(--sage-muted); }
.usage-domain-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 12px; margin: 0; font-variant-numeric: tabular-nums; }
.usage-domain-cell { display: flex; flex-direction: column; gap: 4px; padding: 12px; border-radius: 6px; background: var(--sage-raised); border: 1px solid var(--sage-divider-hairline); }
.usage-domain-cell dt { font-size: var(--sage-fs-xs); color: var(--sage-muted); }
}
.sage-desktop:not([data-font-style="serif"]) .usage-domain-cell dd { margin: 0; font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); font-family: "Manrope", "Noto Sans SC", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; }
.sage-desktop .settings-models .sg-card { padding: 16px 20px; gap: 12px; }
`
