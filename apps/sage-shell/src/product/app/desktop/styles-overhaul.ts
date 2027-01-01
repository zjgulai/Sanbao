/** Wave 139 (ADR-0429 D68): Component Class Coverage & Impeccable Overhaul Styles. */
export const SAGE_DESKTOP_OVERHAUL_CSS: string = `
.sage-desktop{
:is(.plan-write,.settings-modal,.review-report-state,.sage-estimate-panel){border:1px solid var(--sage-border)}
:is(.edit-draft-field,.settings-models-field){color:var(--sage-ink);gap:8px;font-size:var(--sage-fs-body-sm)}
:is(.edit-draft-diff-body,.archive-output,.extension-sop-pre){border-radius:10px;white-space:pre-wrap}
:is(.session-turn-status,.session-failure-card,.archive-output,.attachment-thumb,.extension-sop-pre,.expert-avatar-mini){background:var(--sage-raised);border:1px solid var(--sage-border-tertiary)}
:is(.session-title-edit-meta,.composer-queue-badge,.attachment-thumb-note,.review-status,.composer-advanced-readout,.cmdk-item-sub){color:var(--sage-muted);font-size:var(--sage-fs-xs)}
:is(.icon-button-text,.session-turn-headline,.session-step-row,.model-selector-failures,.edit-draft-diff-body,.archive-output,.matter-row-ws-pick,.composer-entry,.extension-card-meta,.composer-binding,.composer-advanced-toggle,.composer-hint-strip,.composer-status-line,.process-sources-more,.delivery-contract-check,.review-rewrite-diff-item,.user-message-versions,.turn-process-toggle,.turn-item-diff,.startup-gate-path-well,.home-more-scenarios-btn){font-size:var(--sage-fs-sm)}
:is(.reasoning-block,.session-history-banner,.usage-domain-cell){background:var(--sage-raised);border:1px solid var(--sage-divider-hairline)}
:is(.settings-models-select-value,.composer-slash-summary,.extension-card-meta,.cmdk-item-title,.cmdk-item-sub){white-space:nowrap;text-overflow:ellipsis}
:is(.tool-result-head,.cmdk-top,.cmdk-filter-bar){border-bottom:1px solid var(--sage-divider-hairline)}
:is(.settings-memory-content,.extension-sop-pre,.knowledge-wiki-markdown,.startup-gate-path-well){color:var(--sage-ink);overflow-wrap:anywhere}
:is(.settings-modal-header,.settings-basic-select,.review-report-head,.approval-card-head,.review-rewrite-banner,.turn-item-head,.cmdk-foot){justify-content:space-between}
:is(.session-title-input,.matter-row-ws-pick,.turn-item-diff){border-radius:6px;background:var(--sage-surface)}
:is(.market-card-install,.settings-models-empty){border-radius:var(--sage-radius);border:1px dashed var(--sage-border-tertiary)}
:is(.session-title-input,.matter-row-ws-pick){color:var(--sage-ink);border:1px solid var(--sage-border-tertiary)}
:is(.workspace-rename input,.settings-models-select>button,.settings-memory-quick-add select){background:var(--sage-surface);border-radius:6px;font-size:var(--sage-fs-body-sm)}
:is(.session-turn-steps summary,.matter-admin-details>summary,.settings-modal-actions>p,.settings-memory-actions small){font-size:var(--sage-fs-sm);color:var(--sage-muted)}
.md-link { color: var(--sage-link); text-decoration: underline; text-underline-offset: 2px; }
.md-cite-chip:hover{color:var(--sage-brand);border-color:var(--sage-brand)}
.composer-goal-chip{border-color:var(--sage-brand)}
.reply-actions{gap:8px;margin-top:12px;padding-top:12px}
.reply-actions .icon-button{width:auto;padding:4px 8px;gap:4px}
.icon-button-text{line-height:1.35}
.session-turn-status{margin:12px 0;padding:8px 12px;border-radius:10px}
.session-turn-headline{margin:0;color:var(--sage-muted)}
.session-turn-steps summary{cursor:pointer}
.session-step-list{margin:8px 0 0;padding:0 0 0 4px;list-style:none}
.session-step-row{padding:4px 0;color:var(--sage-muted)}
.session-step-row[data-step-state="running"]{color:var(--sage-ink)}
.session-receipt-line{margin:8px 0}
.session-failure-card{margin:12px 0;padding:12px;border-radius:10px}
.session-failure-title{margin:0;font-size:var(--sage-fs-body-sm);color:var(--sage-danger)}
.session-failure-body{margin:4px 0 0}
.session-failure-actions{display:flex;gap:8px;margin-top:8px}
.session-title-edit{gap:8px;min-height:28px;min-width:0;max-width:100%;background:none;border:none;padding:0;cursor:pointer;color:inherit;font:inherit;white-space:nowrap;flex-shrink:1}
.session-title-editing{gap:8px;flex:1;min-width:0}
.session-title-input{flex:1;min-width:0;max-width:480px;padding:4px 8px;font-size:var(--sage-fs-body);font-weight:600}
.session-title-input:focus{outline:none;box-shadow:0 0 0 2px var(--sage-focus)}
.session-title-edit-meta{white-space:nowrap}
.small-menu.reply-more-menu{position:absolute;left:0;bottom:calc(100% + 8px);min-width:148px;z-index:var(--z-portal)}
.message-flag-badge{margin-left:8px;padding:4px 8px;border:1px solid var(--sage-warning);border-radius:999px;font-size:var(--sage-fs-xs);font-weight:500;color:var(--sage-warning);vertical-align:middle}
.user-message [data-message-flag="on"]{color:var(--sage-warning)}
.session-empty{color:var(--sage-muted);overflow-wrap:anywhere}
}
.sage-desktop{
:is(.model-selector-menu,.plan-write,.market-search-empty){border-radius:var(--sage-radius);background:var(--sage-surface)}
.model-selector{position:relative;display:inline-flex;align-items:center}
.model-selector-menu{position:absolute;bottom:calc(100% + 8px);left:0;min-width:248px;max-width:calc(100vw - 48px);max-height:min(360px,55dvh);overflow-y:auto;z-index:var(--z-portal);gap:8px;padding:12px;border:1px solid var(--sage-border-tertiary);box-shadow:var(--sage-shadow)}
.model-selector-group{gap:4px}
.model-selector-group h3{margin:4px 8px 4px;font-size:var(--sage-fs-xs);font-weight:500;color:var(--sage-faint)}
.model-selector-group button{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;padding:8px 12px;border-radius:6px;font-size:var(--sage-fs-body-sm);text-align:left;color:var(--sage-ink)}
.model-selector-failures{gap:4px;padding:8px 12px;border-radius:10px;background:var(--sage-raised);color:var(--sage-warning)}
.model-selector-failures p{margin:0}
.extensions-list,.draft-list,.edit-drafts-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.extensions-row,.draft-row,.edit-draft-row{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:12px 16px;border:1px solid var(--sage-border);border-radius:10px;background:var(--sage-surface)}
.extensions-row-version,.draft-status,.edit-draft-path{font-size:var(--sage-fs-sm);color:var(--sage-muted);overflow-wrap:anywhere}
.extensions-row-origin,.draft-attempt,.edit-draft-state,.edit-draft-writeback{margin-left:auto;padding:4px 8px;border:1px solid var(--sage-border);border-radius:999px;font-size:var(--sage-fs-xs);color:var(--sage-muted);background:var(--sage-raised)}
.edit-draft-detail,.edit-draft-diff,.edit-draft-writeback-card{display:flex;flex-direction:column;gap:8px;padding:12px 16px;border:1px solid var(--sage-border-tertiary);border-radius:10px;background:var(--sage-raised)}
.edit-draft-field textarea{width:100%;min-width:0;padding:8px 12px;border:1px solid var(--sage-border-tertiary);border-radius:6px;background:var(--sage-surface);color:var(--sage-ink);font-size:var(--sage-fs-sm);resize:vertical}
.edit-draft-compliance-slot{min-height:0}
.edit-draft-compliance-slot > .compliance-warning{margin:0}
.edit-draft-diff-body{margin:0;padding:8px 12px;overflow-x:auto;max-height:240px}
.plan-write{gap:12px;padding:var(--sage-density-card-padding)}
.plan-write label{display:flex;flex-direction:column;gap:4px;font-size:var(--sage-fs-body-sm);color:var(--sage-ink)}
.plan-write input,.plan-write textarea{width:100%;min-width:0;padding:8px 12px;border:1px solid var(--sage-border-tertiary);border-radius:6px;background:var(--sage-surface);color:var(--sage-ink);font-size:var(--sage-fs-body-sm);resize:vertical}
.workspace-rename{flex-wrap:wrap;margin-top:8px}
.workspace-rename input{flex:1;min-width:140px;max-width:240px;min-height:36px;padding:8px 12px;border:1px solid var(--sage-border-tertiary);color:var(--sage-ink)}
.workspace-rename .text-button{border:1px solid var(--sage-border-tertiary)}
.market-search-empty{align-items:center;justify-content:center;gap:8px;padding:36px 20px;border:1px dashed var(--sage-border);text-align:center}
.market-card-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.market-badge{padding:4px 8px;border:1px solid var(--sage-border);border-radius:999px;font-size:var(--sage-fs-xs);line-height:1.4;color:var(--sage-muted)}
.market-badge[data-badge="tier"]{border-color:var(--sage-brand-border);color:var(--sage-brand)}
.market-badge[data-badge="trust"]{border-color:var(--sage-success);color:var(--sage-success)}
.market-card-facts{
display:flex;flex-direction:column;gap:4px;margin:0;width:100%;
> div{display:flex;gap:8px;font-size:var(--sage-fs-sm)}
dt{flex:none;color:var(--sage-faint)}
dt::after{content:'：'}
dd{margin:0;color:var(--sage-muted);overflow-wrap:anywhere}
dd[data-peer-status="ok"]{color:var(--sage-success)}
dd[data-peer-status="bad"]{color:var(--sage-danger)}
dd[data-peer-status="unknown"]{color:var(--sage-warning)}
}
.market-card-install{gap:4px;width:100%;padding:8px 12px}
.market-card-install code{font-size:var(--sage-fs-sm);overflow-wrap:anywhere}
.extension-tool-row{gap:4px;padding:8px 0;border-top:1px solid var(--sage-divider-hairline)}
.extension-tool-row:first-child{border-top:none;padding-top:0}
.extension-tool-row strong{font-size:var(--sage-fs-body-sm);font-weight:600;color:var(--sage-ink)}
.extension-tool-args{overflow-wrap:anywhere}
.context-files-use{gap:4px;padding:8px;margin-top:4px}
.matter-roster{gap:12px}
}


.sage-desktop .tool-result-table-wrap {max-width:100%;overflow-x:auto;display:flex;flex-direction:column;gap:8px;align-items:flex-start}
.sage-desktop{
.tool-result-table{width:100%;min-width:100%;border-collapse:collapse;font-size:var(--sage-fs-body-sm);background:var(--sage-surface);border-radius:6px;overflow:hidden}
}
.sage-desktop .run-log-panel {display:flex;flex-direction:column;gap:8px;padding:var(--sage-density-card-padding);border:1px solid var(--sage-border);border-radius:var(--sage-radius);background:var(--sage-surface)}
.sage-desktop{
.archive-output{max-width:100%;overflow-x:auto;overflow-wrap:anywhere;padding:12px}
.archive-user-texts,.archive-clarifications{list-style:none;margin:4px 0 0;padding:0;display:grid;gap:4px}
.matter-row{flex-wrap:wrap;min-width:0}
.matter-row > strong,.matter-row > small{min-width:0;overflow-wrap:anywhere}
.settings-models-select-value{min-width:0;overflow:hidden}
.session-state[data-session-state="executing"]{color:var(--sage-brand)}
.side-panel-toggle{position:relative;z-index:31}
}
.sage-desktop .settings-modal-backdrop { z-index: var(--z-modal);position:fixed;inset:0;display:grid;place-items:safe center;padding:16px;overflow-y:auto;background:var(--sage-scrim);backdrop-filter:blur(8px)}
.sage-desktop :is(.knowledge-dialog,.automation-dialog,.settings-modal){max-height:calc(100dvh - 48px);overflow-y:auto}
.sage-desktop .home-page:has(.session-layout.preview-open) .home-composer { width: min(820px, calc(100% - 544px)); margin-left: 32px; margin-right: auto; }
:root[data-sage-density="compact"] .sage-desktop .composer {padding:12px 16px 8px}
.sage-desktop .composer.composer-drop-hover{border-color:var(--sage-focus);box-shadow:0 0 0 2px var(--sage-focus)}
:root[data-sage-density="compact"] .sage-desktop :is(.text-button,.sg-button,.primary-button){min-height:var(--sage-density-control-min-height)}
:root[data-sage-density="compact"] .sage-desktop :is(.matter-row,.extensions-row){padding:8px 12px}
.sage-desktop[data-content-width="standard"] :is(.welcome-content,.home-composer,.partition-page,.workspace-page,.search-page,.settings-shell,.knowledge-page,.automation-page,.experts-page,.extensions-page,.collaboration-page,.notifications-page){width:min(1040px,calc(100% - 56px))}
.sage-desktop[data-content-width="wide"] :is(.welcome-content,.home-composer,.partition-page,.workspace-page,.search-page,.settings-shell,.knowledge-page,.automation-page,.experts-page,.extensions-page,.collaboration-page,.notifications-page){width:min(1480px,calc(100% - 40px))}
.sage-desktop[data-font-style="serif"],.sage-desktop[data-font-style="serif"] :is(button,input,textarea,select){font-family:"Songti SC","STSong","Noto Serif CJK SC",Georgia,serif}

@media (max-width: 950px) {
  .sage-desktop .message-scroll{padding:20px}
}
@media (max-width: 700px) {
  .sage-desktop{
    .session-header{padding:12px}
    .message-scroll{padding:20px 12px}
    .settings-appearance label{grid-template-columns:1fr}
    .settings-observed-row{grid-template-columns:28px minmax(0,1fr)}
    .settings-observed-row > :is(.settings-inline-input,.settings-observed-state){grid-column:1 / -1;justify-self:start}
    .settings-inline-input input{width:100%}
}
}

.sage-desktop{
table,.tool-result-table,code,.settings-models-row-meta{font-variant-numeric:tabular-nums}
.knowledge-topbar-tools input,.page-tools input,.collaboration-topbar-tools input{height:36px;min-height:36px;width:clamp(180px,22vw,260px);max-width:280px;padding:0 12px;border:1px solid transparent;border-radius:8px;background:var(--sage-raised);font-size:var(--sage-fs-body-sm)}
.knowledge-bases{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}
.composer-chips[aria-label="跨境电商确定性核算工具箱"]{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;padding:12px;background:var(--sage-raised);border:1px solid var(--sage-border);border-radius:10px;margin-bottom:12px}
.composer-chips[aria-label="跨境电商确定性核算工具箱"] > label.composer-mode-chip{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:34px;padding:4px 12px;background:var(--sage-surface);border:1px solid var(--sage-border-tertiary);border-radius:6px;font-size:var(--sage-fs-sm)}
.composer-chips[aria-label="跨境电商确定性核算工具箱"] > label.composer-mode-chip input{width:72px;height:24px;padding:4px 8px;border:1px solid var(--sage-border);border-radius:6px;background:var(--sage-raised);font-size:var(--sage-fs-sm);text-align:right;font-variant-numeric:tabular-nums}
.composer-chips[aria-label="跨境电商确定性核算工具箱"] > button.text-button{min-height:34px;padding:8px 12px;background:var(--sage-surface);border:1px solid var(--sage-border);border-radius:6px;font-size:var(--sage-fs-body-sm);font-weight:500;text-align:center;justify-content:center}
}

.sage-desktop .tool-results-section { flex-shrink: 0; margin: 0 32px 16px; padding: 16px 20px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); display: flex; flex-direction: column; gap: 12px; max-height: none; overflow-y: visible; }
.sage-desktop{
.tool-results-section > strong{font-size:var(--sage-fs-body);font-weight:600;color:var(--sage-ink)}
.tool-results-section > ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 16px; }
.tool-results-section li.tool-result-row{display:flex;flex-direction:column;align-items:stretch;gap:12px;padding:16px 0;border:0;border-bottom:1px solid var(--sage-divider-hairline);border-radius:0;background:var(--sage-raised);min-width:0}
.tool-result-head{font-size:var(--sage-fs-body-sm);font-weight:600;color:var(--sage-ink);padding-bottom:8px}
}
.sage-desktop .tool-result-table th { background: var(--sage-bubble); color: var(--sage-ink); font-weight: 600; padding: 8px 12px; white-space: nowrap; }
.sage-desktop{
.tool-result-table td{padding:8px 12px;color:var(--sage-ink)}
.user-message{align-items:flex-end;margin-bottom:16px}
.assistant-message table{width:100%;border-collapse:collapse;margin:12px 0;font-size:var(--sage-fs-body-sm)}
.assistant-message th,.assistant-message td{border:1px solid var(--sage-border);padding:8px 12px;text-align:left}
.assistant-message th{background:var(--sage-raised);font-weight:600}
}
.sage-desktop .side-chats-section, .sage-desktop .control-list, .sage-desktop .terminal-section, .sage-desktop .session-archive-section { flex-shrink: 0; margin: 0 32px 12px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop .composer-slash-menu { position: absolute; bottom: calc(100% + 8px); left: 0; width: 100%; max-height: min(320px, 55dvh); overflow-y: auto; z-index: var(--z-portal); display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border: 1px solid var(--sage-s4-border); border-radius: 12px; background: var(--sage-s4); box-shadow: var(--sage-shadow); }
.sage-desktop .composer-slash-menu[data-placement="below"]{bottom:auto;top:calc(100% + 8px)}
.sage-desktop .composer-slash-menu > [role="group"]{flex-shrink:0;display:flex;flex-direction:column;gap:2px}
.sage-desktop .composer-slash-option{flex-shrink:0;min-height:36px;box-sizing:border-box;display:flex;flex-direction:row;align-items:center;gap:10px;width:100%;padding:6px 10px;border:0;border-radius:8px;background:transparent;text-align:left;cursor:pointer}
.sage-desktop{
.composer-slash-head{display:flex;align-items:baseline;gap:8px;min-width:0;max-width:100%}
.composer-slash-head strong{flex-shrink:0;font-size:var(--sage-fs-body-sm);font-weight:600;color:var(--sage-ink)}
.composer-slash-head small{font-size:var(--sage-fs-xs);color:var(--sage-faint);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.composer-slash-summary{max-width:100%;line-height:1.5;overflow:hidden}
.composer-entry-badge{position:absolute;top:-6px;right:-6px;min-width:15px;height:15px;padding:0 4px;border-radius:999px;background:var(--sage-action);color:var(--sage-action-text);font-size:var(--sage-fs-xs);line-height:15px;text-align:center;pointer-events:none}
.composer-queue-badge{height:24px;padding:0 12px;border-radius:999px;background:var(--sage-overlay);white-space:nowrap}
.automation-page .workspace-list{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:12px}
}
.sage-desktop .automation-page .matter-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; padding: 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-surface); }
.sage-desktop{
.automation-page .matter-row small{flex:1 1 240px;color:var(--sage-muted)}
.automation-page .matter-row button.text-button{min-height:32px;padding:4px 12px;border:1px solid var(--sage-border-tertiary);border-radius:6px;background:var(--sage-raised);color:var(--sage-ink);font-size:var(--sage-fs-body-sm)}
.settings-modal-header{padding-bottom:12px;border-bottom:1px solid var(--sage-divider)}
.settings-modal form > .settings-modal-actions{position:sticky;bottom:0;padding-top:16px;border-top:1px solid var(--sage-divider);background:var(--sage-surface)}
.settings-models-modelid > .text-button{flex:none;white-space:nowrap}
.settings-models .composer-chips > .text-button{min-height:30px;padding:4px 12px;border:1px solid var(--sage-border-tertiary);border-radius:999px;background:var(--sage-raised);color:var(--sage-ink);font-size:var(--sage-fs-sm)}
.extensions-add-menu{position:absolute;top:calc(100% + 4px);right:0;left:auto;bottom:auto}
.workspace-note.compliance-warning{padding:12px 16px;border:1px solid var(--sage-brand-border);border-radius:var(--sage-radius);background:var(--sage-raised);display:flex;align-items:center;justify-content:space-between;gap:12px;font-weight:600}
}
.sage-desktop .effective-context-chip { margin-top: 8px; padding: 4px 12px; border: 1px solid var(--sage-border-tertiary); border-radius: 999px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-sm); display: inline-flex; align-items: center; gap: 8px; }

.sage-desktop .md-table-wrap { width: 100%; max-width: 100%; overflow-x: auto; margin: 8px 0; }
.sage-desktop{
.md-code-block{
position:relative;
.hljs{color:var(--sage-ink)}
.hljs-comment,.hljs-quote{color:var(--sage-faint);font-style:italic}
.hljs-keyword,.hljs-selector-tag,.hljs-type{color:var(--sage-brand)}
.hljs-string,.hljs-regexp,.hljs-addition{color:var(--sage-success)}
.hljs-number,.hljs-literal,.hljs-built_in,.hljs-attr,.hljs-variable,.hljs-template-variable{color:color-mix(in oklab,var(--sage-warning) 75%,var(--sage-ink))}
.hljs-title,.hljs-section,.hljs-name{color:color-mix(in oklab,var(--sage-ink) 50%,var(--sage-link));font-weight:500}
.hljs-deletion,.hljs-meta{color:var(--sage-danger)}
}
.reasoning-block{margin:4px 0 8px;border-radius:10px}
.reasoning-toggle{width:100%;padding:8px 12px;border:0;background:transparent;color:var(--sage-muted);font-size:var(--sage-fs-sm);text-align:left;cursor:pointer}
.reasoning-toggle .reasoning-label{font-weight:600;color:var(--sage-ink);flex-shrink:0}
.reasoning-toggle .reasoning-summary{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--sage-faint)}
.reasoning-body{padding:0 12px 8px 28px;white-space:pre-wrap;overflow-wrap:anywhere}
.user-message-version-nav{gap:8px;margin:4px 0 0 8px}
.user-message-version-nav .text-button{padding:0 4px;line-height:1.2}
.attachment-thumb{width:40px;height:40px;flex-shrink:0;object-fit:cover;border-radius:6px}
.attachment-thumb-note{flex-shrink:0}
}

@media (max-width: 700px) {
  .sage-desktop :is(.side-chats-section, .session-archive-section, .terminal-section, .tool-results-section, .control-list, .conversation > .control-note, .conversation-tail > .control-note) { margin: 0 12px 12px; }
}

.sage-desktop{
:is(.settings-models-row-menu,.settings-models-options,.settings-shortcuts-send-menu){position:absolute;top:calc(100% + 4px);z-index:var(--z-portal);display:flex;flex-direction:column;gap:4px;padding:8px;background:var(--sage-surface);border:1px solid var(--sage-border-tertiary);border-radius:10px;box-shadow:var(--sage-shadow)}
:is(.settings-models-row-menu,.settings-models-options,.settings-shortcuts-send-menu) button{width:100%;padding:8px 12px;border-radius:6px;text-align:left;font-size:var(--sage-fs-body-sm)}
:is(.settings-models-field input,.settings-models-text,.matter-admin-actions :is(input,select),.settings-inline-input input,.settings-basic-select,.settings-memory-edit input){border:1px solid var(--sage-border-tertiary);border-radius:6px;background:var(--sage-surface);color:var(--sage-ink);font-size:var(--sage-fs-body-sm)}
.settings-models-row-menu{right:0;min-width:140px}
.settings-models-field{display:grid}
.settings-models-field input,.settings-models-text{width:100%;min-width:0;min-height:40px;padding:8px 12px}
.settings-models-select{position:relative}
.settings-models-select>button{width:100%;min-height:40px;padding:8px 12px;border:1px solid var(--sage-border-tertiary);display:flex;align-items:center;justify-content:space-between;text-align:left}
.settings-models-options{left:0;right:0;max-height:240px;overflow-y:auto}
.settings-models-options h3{margin:8px 8px 4px;font-size:var(--sage-fs-xs);color:var(--sage-faint)}
.settings-models-options button{display:flex;align-items:center;justify-content:space-between}
.settings-models-modelids{list-style:none;margin:4px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:8px}
.settings-models-modelids li{display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border:1px solid var(--sage-border-tertiary);border-radius:999px;font-size:var(--sage-fs-sm)}
.settings-models-empty{padding:36px 20px;background:var(--sage-surface);text-align:center}
.model-selector-backdrop{position:fixed;inset:0;z-index:25}
.matter-admin-actions{flex-wrap:wrap;margin:8px 0}
.matter-admin-actions :is(input,select){min-height:38px;padding:8px 12px}
.matter-admin-actions input{min-width:0;width:180px}
.matter-admin-actions .text-button{border:1px solid var(--sage-border-tertiary);border-radius:6px;padding:8px 12px}
.matter-admin-details{margin:8px 0}
.matter-admin-details>summary{cursor:pointer}
.matter-row-ws-pick{min-height:30px;padding:4px 8px}
.settings-inline-input input{min-width:0;width:160px;min-height:38px;padding:8px 12px}
.settings-shortcuts-send{position:relative;min-width:0}
.settings-basic-select{gap:8px;min-width:110px;min-height:38px;padding:8px 12px}
.settings-shortcuts-send-menu{right:0;min-width:180px}
.settings-shortcuts-send-menu button{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--sage-ink)}
.model-selector-group button[aria-checked="true"],.settings-shortcuts-send-menu button[aria-selected="true"]{background:var(--sage-overlay);font-weight:600}
.settings-modal { min-width: 300px; max-width: 460px; display: grid; gap: 12px; padding: 24px; border: 1px solid var(--sage-border); border-radius: 14px; background: var(--sage-surface); box-shadow: var(--sage-shadow); }
.sg-dialog.settings-modal{width:auto;animation:none}
.settings-modal-content{display:contents}
.settings-modal h3{margin:0;font-size:var(--sage-fs-section);font-weight:600}
.settings-modal p{margin:0;color:var(--sage-muted);font-size:var(--sage-fs-body);overflow-wrap:anywhere}
.settings-modal-actions{justify-content:flex-end;padding-top:16px;border-top:1px solid var(--sage-divider)}
.settings-modal-actions>p{margin:0 auto 0 0}
.extensions-row-name,.draft-row strong,.settings-memory-group h3{color:var(--sage-ink);font-size:var(--sage-fs-body);font-weight:600}
.settings-memory-content{margin:0;font-size:var(--sage-fs-body);font-weight:600}
.settings-memory-actions{padding:0;gap:8px}
.settings-memory-edit{width:100%}
.settings-memory-edit input{min-width:0;flex:1 1 auto;min-height:32px;height:32px;padding:0 12px}
.settings-memory-quick-add select{flex:0 0 auto;height:32px;min-height:32px;padding:0 28px 0 10px;border:1px solid var(--sage-border);color:var(--sage-ink)}
.settings-memory-quick-add button[aria-label="快速添加记忆"]{flex:0 0 auto;height:32px;min-height:32px;white-space:nowrap}
}

.sage-desktop{
:is(.review-section,.review-report,.review-findings){flex-direction:column;display:flex;gap:12px}
.review-section{margin:0 0 16px}
.review-note{margin:0}
.review-report{padding:16px;border-radius:var(--sage-radius)}
.review-report-head{display:flex;align-items:flex-start;gap:12px}
.review-report-head h3{margin:0 0 4px;font-size:var(--sage-fs-body);font-weight:600;color:var(--sage-ink)}
.review-report-meta{margin:0}
.review-report-state{flex:none;border-radius:999px;padding:4px 12px}
.review-report-side{flex:none}
.review-category-counts,.review-experts{display:flex;flex-wrap:wrap;gap:8px}
.review-category-count,.review-expert{font-size:var(--sage-fs-sm);color:var(--sage-muted);background:var(--sage-raised);border:1px solid var(--sage-border);border-radius:999px;padding:4px 12px}
.review-empty{margin:0}
.review-finding-applied,.review-finding-dismissed{background:var(--sage-surface);color:var(--sage-muted);border-color:var(--sage-divider-hairline)}
.review-category{font-size:var(--sage-fs-sm);font-weight:600;color:var(--sage-ink)}
.review-status{margin-left:auto}
}
.sage-desktop{
.composer-entry{position:relative;gap:8px;height:32px;padding:0 12px;border:1px solid var(--sage-border-tertiary);border-radius:999px;background:var(--sage-surface);color:var(--sage-ink);white-space:nowrap}
.composer-entry:hover{background:var(--sage-overlay)}
.workspace-note.compliance-warning[data-risk="high"],.composer-entry[aria-expanded="true"]{border-color:var(--sage-focus)}
.composer-entry-menu{min-width:220px}
.composer-expert-menu{min-width:280px;max-width:min(360px,calc(100vw - 48px))}
.market-snapshot-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(268px,100%),1fr));gap:16px;align-items:stretch}
.market-snapshot-card.extension-card{height:100%;min-height:152px;display:flex;flex-direction:column;justify-content:space-between;align-items:stretch;gap:8px;padding:16px;transition:border-color var(--sage-motion)}
.streaming-message,.market-snapshot-card.extension-card:hover{border-color:var(--sage-brand-border)}
.extension-card .market-card-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;width:100%}
.extension-card .market-card-head > strong{font-size:var(--sage-fs-body);line-height:1.45;font-weight:600;color:var(--sage-ink);flex:1 1 140px;min-width:0;overflow-wrap:anywhere}
.extension-card .market-card-badges{display:inline-flex;align-items:center;flex-wrap:wrap;gap:4px;flex-shrink:0}
.extension-card-desc{margin:0;line-height:20px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:40px}
.extension-card-meta{color:var(--sage-faint);overflow:hidden}
}
.sage-desktop .extension-card .market-card-actions { margin-top: auto; padding-top: 16px; border-top: 1px solid var(--sage-divider-hairline); width: 100%; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; row-gap: 8px; }
.sage-desktop{
.extension-detail-summary{margin:4px 0 0;line-height:22px}
.extension-facts{
display:grid;gap:0;margin:0;
> div{display:flex;align-items:baseline;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid var(--sage-divider-hairline);font-size:var(--sage-fs-body-sm);line-height:20px}
> div:last-child{border-bottom:0}
dt{color:var(--sage-muted)}
dd{margin:0;color:var(--sage-ink);text-align:right}
}
.extension-sop-pre{margin:0;padding:12px 16px;font-size:var(--sage-fs-body-sm);line-height:20px}
.composer-expert-title{margin-left:8px}
.composer-bindings{gap:8px;margin-top:8px;padding:12px 4px 0;border-top:1px solid var(--sage-divider);font-size:var(--sage-fs-sm);color:var(--sage-muted)}
}
:root[data-sage-density="compact"] .sage-desktop .composer-bindings{padding-top:8px}
.sage-desktop{
.composer-binding{gap:4px;padding:4px 8px;border-radius:6px;color:var(--sage-muted);white-space:nowrap}
.composer-binding:hover{background:var(--sage-overlay);color:var(--sage-ink)}
.composer-binding[aria-expanded="true"]{color:var(--sage-ink)}
.composer-binding-static{padding:4px 8px}
.composer-bindings .model-selector{display:inline-flex}
.composer-bindings .model-selector .text-button{display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border-radius:6px;color:var(--sage-muted);font-size:var(--sage-fs-sm)}
.composer-bindings .model-selector .text-button:hover{background:var(--sage-overlay);color:var(--sage-ink)}
.composer-bindings-right{margin-left:auto;display:inline-flex;align-items:center;gap:6px;min-width:0}
.reply-more-wrap,.composer-binding-host,.composer-advanced{position:relative;display:inline-flex;flex-shrink:0}
.composer-advanced-toggle{display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border:none;border-radius:6px;background:none;color:var(--sage-muted);white-space:nowrap;flex-shrink:0;cursor:pointer}
.side-panel-toggle[aria-pressed="true"],.composer-advanced-toggle:hover,.composer-advanced-toggle[data-advanced-open="true"]{background:var(--sage-overlay);color:var(--sage-ink)}
.composer-advanced-popover{position:absolute;right:0;bottom:calc(100% + 6px);z-index:var(--z-portal);gap:8px;min-width:260px;max-width:340px;padding:12px;border:1px solid var(--sage-divider);border-radius:10px;background:var(--sage-surface);box-shadow:var(--sage-shadow)}
.composer-advanced-row{flex-wrap:wrap}
.composer-hint-strip{margin:8px 4px 0;padding:8px 12px;border-radius:10px;background:var(--sage-overlay);color:var(--sage-ink);line-height:1.5}
.composer-compaction-note{margin-right:12px;color:var(--sage-muted);font-size:var(--sage-fs-xs);line-height:16px;white-space:nowrap}
.session-step-row[data-step-state="failed"],.composer-compaction-note[data-state="failed"]{color:var(--sage-danger)}
.composer-status-line{margin:8px 0 0;line-height:1.6;color:var(--sage-muted);text-align:center}
.composer-status-line[data-composer-status="paused"],.composer-status-line[data-composer-status="blocked"]{color:var(--sage-warning)}
.home-composer[data-composer-state="paused"] .composer,.home-composer[data-composer-state="blocked"] .composer{border-color:var(--sage-warning)}
.context-ring .track{stroke:var(--sage-border-tertiary)}
.context-ring .fill{stroke:var(--sage-action)}
.context-ring[data-tone="warning"] .fill{stroke:var(--sage-warning)}
.context-ring[data-tone="danger"] .fill{stroke:var(--sage-danger)}
}

.sage-desktop .tool-results-section details.process-turn,.sage-desktop details.process-turn.process-turn-inline{border:1px solid var(--sage-border-tertiary);border-radius:10px;background:var(--sage-raised)}
.sage-desktop{
.assistant-message details.process-turn.process-turn-inline{margin-top:12px}
.rail-attention-dot{display:inline-block;width:7px;height:7px;margin-left:8px;border-radius:50%;background:var(--sage-brand);vertical-align:1px}
.process-turn-summary{padding:12px 16px;font-size:var(--sage-fs-body-sm);font-weight:600;color:var(--sage-ink);cursor:pointer}
.session-turn-status[data-status="running"] .session-turn-headline,.process-turn-summary:hover{color:var(--sage-ink)}
.process-turn-body{padding:0 16px 12px;gap:12px}
.process-class-block{gap:0}
.process-group-label{margin:0 0 4px;font-size:var(--sage-fs-sm);font-weight:600;color:var(--sage-muted)}
.tool-results-section .process-group-list,.process-trajectory .process-group-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:0}
.process-group-list li.tool-result-row,.process-trajectory li.tool-result-row{display:flex;flex-direction:column;align-items:stretch;gap:8px;padding:12px 0;border-top:1px solid var(--sage-divider-hairline);background:transparent}
.process-group-list li.tool-result-row:first-child,.process-trajectory li.tool-result-row:first-child{border-top:0}
.tool-results-section .process-group-list li.tool-result-row{border:0;border-top:1px solid var(--sage-divider-hairline);border-radius:0}
.process-trajectory{display:flex;flex-direction:column;gap:16px;margin:4px 0 12px}
.process-trajectory-turn{gap:8px}
.process-turn-label{margin:0;font-size:var(--sage-fs-sm);font-weight:600;color:var(--sage-muted)}
.process-sources{flex-wrap:wrap;padding-top:12px}
.process-sources-label{font-size:var(--sage-fs-sm);font-weight:600;color:var(--sage-muted)}
button.process-source{padding:4px 8px;border-radius:6px}
}

.sage-desktop{
:is(.approval-estimate-box,.delivery-contract-check,.review-rewrite-diff-list,.sage-estimate-panel,.sage-suggestions-block,.user-message-edit,.user-message-versions,.session-history-banner){flex-direction:column;gap:8px;display:flex}
:is(.review-rewrite-banner,.composer-presend-preview,.user-message-versions){background:var(--sage-raised);border-radius:6px;padding:8px 12px}
.control-card{gap:12px}
.control-actions{gap:8px}
.approval-card-head{gap:8px}
.approval-risk-summary{margin:0;line-height:1.5}
:is(.approval-estimate-details,.approval-grant-picker,.delivery-contract-check,.review-rewrite-diff-item){border:1px solid var(--sage-divider-hairline);border-radius:6px;padding:8px 12px;background:var(--sage-raised)}
.approval-estimate-details > summary{cursor:pointer;font-size:var(--sage-fs-sm);font-weight:500;color:var(--sage-ink)}
.approval-estimate-box{padding-top:8px}
.approval-grant-picker{gap:8px}
.approval-grant-option{gap:8px;cursor:pointer}
.approval-grant-hours{min-height:28px;padding:4px 8px;border-radius:6px}
.clarification-receipts-fold{margin-top:8px}
.clarification-receipts-fold > summary{cursor:pointer;font-size:var(--sage-fs-sm);color:var(--sage-muted)}
.delivery-playbook-save{gap:8px;padding-top:12px}
.review-notice{margin:4px 0 0}
.review-rewrite-inspect{gap:8px}
.extension-tool-list,.review-findings,.review-rewrite-diff-list{list-style:none;margin:0;padding:0}
.composer-slash-group-label{display:block;padding:4px 12px;font-size:var(--sage-fs-xs);font-weight:600;color:var(--sage-faint)}
.composer-presend-preview{gap:8px;margin-top:8px}
.sage-estimate-panel{padding:12px 16px;border-radius:10px;background:var(--sage-raised)}
.sage-suggestions-block{margin-top:8px}
.user-message-edit{width:min(100%,640px);padding:12px;border:1px solid var(--sage-border);border-radius:10px;background:var(--sage-surface)}
.user-message-versions{margin-top:8px}
.session-history-banner{margin-bottom:16px;padding:12px 16px;border-radius:10px}
.turn-stream,.historical-turn{display:flex;flex-direction:column;gap:8px}
.session-step-verb{flex-shrink:0}
.session-step-state{margin-left:auto;flex-shrink:0}
.session-step-reasoning{list-style:none;padding:4px 0}
.session-parallel-subruns{gap:12px}
.process-live,.turn-process{display:flex;flex-direction:column;gap:8px;font-size:var(--sage-fs-sm);color:var(--sage-muted)}
.reasoning-block[data-running] .reasoning-summary,.matter-row-workspace,.session-step-target,.turn-process-summary{color:var(--sage-muted)}
.turn-process-files{gap:8px}
.turn-process-toggle{padding:4px 8px}
.turn-item-head{gap:8px}
.turn-item-diff{margin-top:4px;padding:8px 12px;border:1px solid var(--sage-divider-hairline)}
.companion-browser-panel,.companion-excerpt-box{display:flex;flex-direction:column;gap:8px;padding:12px;border:1px solid var(--sage-border-tertiary);border-radius:10px;background:var(--sage-raised)}
.rail-artifacts,.rail-materials,.rail-participants,.rail-browser,.rail-preview{gap:8px}
.review-suggestion,.review-basis,.rail-thread-status,.artifact-rail-note{margin:0;font-size:var(--sage-fs-sm);color:var(--sage-muted)}
.rail-participant-name{font-weight:500;color:var(--sage-ink)}
.side-chat-transcript,.archive-tool-audit{display:flex;flex-direction:column;gap:8px;padding:8px 12px;border-radius:6px;background:var(--sage-raised);font-size:var(--sage-fs-sm)}
.side-chat-transcript{border-radius:10px}
.expert-avatar-mini{width:20px;height:20px;border-radius:999px;object-fit:cover;flex-shrink:0}
.expert-avatar-mini.is-fallback{display:inline-flex;align-items:center;justify-content:center;font-size:var(--sage-fs-xs);font-weight:600;color:var(--sage-muted)}
}
.sage-desktop:not([data-font-style="serif"]) :is(.sg-page-title,.page-header h1,.expert-name,.sg-metric-card-value,.sage-assistant-h2,.sage-assistant-h3,.expert-metrics-grid dd,.usage-domain-cell dd){font-family:"Manrope","Noto Sans SC",-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;font-variant-numeric:tabular-nums}
.sage-desktop[data-font-style="serif"] :is(.sg-page-title,.page-header h1,.home-hero-title,.first-run-tagline,.expert-name,.sg-metric-card-value,.sage-assistant-h2,.sage-assistant-h3,.expert-metrics-grid dd,.usage-domain-cell dd){font-family:"Songti SC","STSong","Noto Serif CJK SC",Georgia,serif;font-variant-numeric:tabular-nums}
.sage-desktop{
.reasoning-toggle .reasoning-chevron,:is(.cmdk-top,.cmdk-item-meta,.cmdk-foot){color:var(--sage-faint);flex-shrink:0}
.sg-row-actions{gap:8px;flex-wrap:wrap}
.search-federated-all{gap:16px}
.collaboration-embedded,.inbox-promoted-panel{display:flex;flex-direction:column;gap:16px;min-width:0}
.ws-files-row[data-depth="1"]{padding-left:28px}
.ws-files-row[data-depth="2"]{padding-left:40px}
.ws-files-row[data-depth="3"]{padding-left:52px}
.ws-files-row[data-depth="4"]{padding-left:64px}
.expert-kb-add-row .sg-select{min-width:0;flex:1 1 180px}
.expert-metrics-strip{gap:12px}
.expert-metrics-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(112px,1fr));gap:12px;margin:0;font-variant-numeric:tabular-nums}
.expert-metrics-grid > div{display:flex;flex-direction:column;gap:4px;padding:8px 12px;border-radius:6px;background:var(--sage-raised)}
.expert-metrics-grid dt,.usage-domain-cell dt{font-size:var(--sage-fs-xs);color:var(--sage-muted)}
.market-search-empty h2,.expert-metrics-grid dd,.usage-domain-cell dd{margin:0;font-size:var(--sage-fs-section);font-weight:600;color:var(--sage-ink)}
.knowledge-wiki-markdown{font-size:var(--sage-fs-body-sm);line-height:1.65;min-width:0}
.usage-context-bar{display:flex;gap:4px;height:10px;border-radius:999px;overflow:hidden;background:var(--sage-raised)}
.usage-context-seg{display:block;height:100%;border-radius:999px}
.usage-context-seg[data-part="system"]{background:var(--sage-brand)}
.usage-context-seg[data-part="tools"]{background:var(--sage-accent)}
.usage-context-seg[data-part="messages"]{background:var(--sage-muted)}
.usage-domain-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:12px;margin:0;font-variant-numeric:tabular-nums}
.usage-domain-cell{gap:4px;padding:12px;border-radius:6px}
.settings-models .sg-card{padding:16px 20px;gap:12px}
.startup-gate-path-well{padding:8px 12px;border:0;border-radius:8px;background:var(--sage-raised)}
.home-more-scenarios-btn{border:0;background:transparent;color:var(--sage-muted);min-height:28px;padding:4px 10px;border-radius:8px}
.home-more-scenarios-btn:hover:not(:disabled){background:var(--sage-raised);color:var(--sage-ink)}
.sg-toast-timer-bar { position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: var(--sage-brand); transform-origin: left center; animation: sageToastCountdown linear forwards; }
.cmdk-backdrop{background:var(--sage-scrim);backdrop-filter:blur(10px)}
.sg-dialog.search-dialog.cmdk-palette,.sg-dialog[data-cmdk-palette="true"]{width:min(580px,calc(100vw - 32px));max-height:min(520px,calc(100dvh - 64px));padding:0;border-radius:16px;background:var(--sage-s4);border:1px solid var(--sage-s4-border);box-shadow:var(--sage-shadow);overflow:hidden;display:flex;flex-direction:column;gap:0}
.cmdk-top{height:50px;min-height:50px;padding:0 14px;gap:10px}
.cmdk-input{flex:1;min-width:0;height:100%;border:0;background:transparent;color:var(--sage-ink);font-size:var(--sage-fs-body);outline:none}
.cmdk-input:focus-visible{outline:none;box-shadow:none}
.process-sources-more,.cmdk-input::placeholder{color:var(--sage-faint)}
.cmdk-esc-cap{padding:0;border:0;background:transparent;flex-shrink:0}
.cmdk-filter-bar{padding:8px 12px;flex-shrink:0}
.cmdk-body{flex:1;min-height:0;overflow-y:auto;padding:8px;display:flex;flex-direction:column;gap:8px}
.cmdk-group{gap:2px}
.cmdk-group-label{padding:4px 10px;font-size:var(--sage-fs-xs);font-weight:500;letter-spacing:0.04em;color:var(--sage-faint)}
.cmdk-item{width:100%;min-height:40px;padding:6px 10px;border:0;border-radius:8px;background:transparent;color:var(--sage-ink);text-align:left;display:flex;align-items:center;gap:10px;transition:background-color var(--spring-pill)}
.composer-slash-option:hover,.composer-slash-option[aria-selected="true"],.cmdk-item[aria-selected="true"],.cmdk-item:hover{background:var(--sage-raised)}
.cmdk-item-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.cmdk-item-title{font-size:var(--sage-fs-body-sm);font-weight:500;color:var(--sage-ink);overflow:hidden}
.cmdk-item-sub{overflow:hidden}
.cmdk-item-meta{font-size:var(--sage-fs-xs);font-variant-numeric:tabular-nums;white-space:nowrap}
.cmdk-empty{padding:28px 16px;text-align:center}
.cmdk-foot{height:36px;min-height:36px;padding:0 14px;gap:12px;background:var(--sage-sidebar);font-size:var(--sage-fs-xs)}
}
@keyframes sageToastCountdown { from { transform: scaleX(1); } to { transform: scaleX(0); } }
@media (prefers-reduced-motion: reduce) { .sage-desktop .sg-toast-timer-bar { animation: none; } }
:focus-visible { outline: 2px solid var(--atelier-accent); outline-offset: 2px; }
.sage-desktop :is(.session-page, .session-main, .artifact-stage-pane, .conversation, .plugin-drawer-body, .connector-drawer-body) { min-width: 0; min-height: 0; overscroll-behavior: contain; }
.sage-desktop :is(.plugin-drawer button, .connector-drawer button, .wf-drawer button, .wf-detail-drawer button, .sg-dialog button) { white-space: nowrap; }
.sage-desktop :is(.icon-button, .sg-info-popover-trigger, .md-copy-btn, .artifact-stage-close-btn) { min-width: 28px; min-height: 28px; }
html:root .sage-desktop.sage-desktop :is(.session-header, .wf-atelier-header, .ext-atelier-header) { z-index: var(--z-sticky); }
:is(html:root, html[data-sage-style]) .sage-desktop.sage-desktop :is(.home-composer--session, .composer-atelier-island) { z-index: var(--z-composer); }
html:root .sage-desktop.sage-desktop .sage-action-dock.action-dock-levitating { z-index: var(--z-action-dock); }
html:root .sage-desktop.sage-desktop .sage-drawer-scrim { position: fixed; inset: 0; z-index: var(--z-drawer); background: var(--sage-scrim-drawer); backdrop-filter: none; -webkit-backdrop-filter: none; }
html[data-sage-theme-effective="dark"]:root .sage-desktop.sage-desktop .sage-drawer-scrim { background: var(--sage-scrim-drawer); backdrop-filter: none; -webkit-backdrop-filter: none; }
:is(html:root, html:root[data-sage-style]) .sage-desktop.sage-desktop :is(.plugin-drawer, .connector-drawer, .wf-drawer, .wf-detail-drawer, .inbox-channels-drawer, .sage-side-chat-drawer) { z-index: var(--z-drawer); }
html:root .sage-desktop.sage-desktop :is(.sg-dialog-backdrop, .settings-modal-backdrop, .ds1-modal-backdrop, .u3-modal-scrim, .sage-modal-frosted-backdrop, .sage-excel-diff-backdrop, .cmdk-backdrop) { z-index: var(--z-modal); background: var(--sage-scrim); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); }
html:root .sage-desktop.sage-desktop :is(.sg-dialog, .cmdk-palette, [data-cmdk-palette="true"]) { z-index: var(--z-modal); }
html:root .sage-desktop.sage-desktop .sg-dialog.sg-confirm-dialog { width: min(460px, calc(100vw - 32px)); max-width: 460px; }
html:root .sage-desktop.sage-desktop .sg-dialog.sg-confirm-dialog button[data-role="confirm"].danger-button { background: var(--sage-danger); color: var(--sage-seal-ink); border-color: var(--sage-danger); }
html:root .sage-desktop.sage-desktop .sg-dialog.sg-confirm-dialog button[data-role="confirm"].danger-button:hover:not(:disabled) { background: color-mix(in oklab, var(--sage-danger) 88%, var(--sage-seal-ink)); color: var(--sage-seal-ink); border-color: var(--sage-danger); }
html:root .sage-desktop.sage-desktop :is(.sg-portal-layer, .sg-info-popover, .sg-menu-surface, .composer-slash-menu, .composer-advanced-popover, .mm-footnote-popover, .dsh-perm-menu) { z-index: var(--z-portal); }
html:root .sage-desktop.sage-desktop :is(.sg-toast, .floating-toast) { z-index: var(--z-toast); }
html:root .sage-desktop.sage-desktop .sage-lockscreen-overlay { z-index: var(--z-lockscreen); }
html:root .sage-desktop.sage-desktop :is(.sidebar-account-avatar, [data-avatar-kind="human"]) { border-radius: 999px !important; }
html:root .sage-desktop.sage-desktop :is(.expert-mineral-seal, [data-avatar-kind="expert"]) { border-radius: 8px !important; }
html:root .sage-desktop.sage-desktop .expert-seal-glyph { display: inline-block; line-height: 1; transform: translateY(-0.5px); }
html:root .sage-desktop.sage-desktop [data-avatar-kind="app"] { border-radius: 6px !important; }
`
