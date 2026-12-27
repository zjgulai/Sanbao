/** Wave D7 (ADR-0727): personal settings grouped cards CSS (74/68/75/71/72). */
export const SAGE_WAVE_D7_PERSONAL_CSS = `.sage-desktop{
:is(.settings-group-block,.settings-grouped-card,.settings-memory-quick-bar,.settings-memory-list,.settings-memory-item,.style-card-mini-rail,.style-card-mini-canvas){display:flex;flex-flow:column}
:is(.settings-grouped-row,.settings-appearance-select-row,.settings-shortcuts-toolbar,.style-card-mini-composer){display:flex;align-items:center;justify-content:space-between}
:is(.settings-dnd-times,.settings-shortcut-keycell){display:inline-flex;align-items:center;gap:8px}
.settings-group-block{gap:8px;min-width:0}
.settings-group-eyebrow{margin:0;padding:0 4px;font-size:11.5px;font-weight:500;line-height:1.35;letter-spacing:.01em;color:var(--sage-faint)}
.settings-grouped-card{background:var(--sage-surface);border:1px solid var(--sage-border);border-radius:12px;overflow:hidden;min-width:0}
.settings-grouped-row{gap:16px;padding:12px 16px;min-height:48px;border-bottom:1px solid var(--sage-divider-hairline);min-width:0}
.settings-grouped-row.is-column{flex-flow:column;align-items:stretch;gap:10px}
.settings-grouped-card>:last-child,.settings-grouped-card ul>li:last-child,.settings-memory-list>:last-child{border-bottom:0}
:is(.settings-field-well,.settings-appearance-select-row select,.settings-shortcuts-toolbar input[type="search"],.settings-memory-edit input){background:var(--sage-raised);border:0;border-radius:8px;color:var(--sage-ink);font-size:var(--sage-fs-body-sm);min-height:36px;padding:6px 12px}
:is(.settings-field-well,.settings-shortcuts-toolbar input[type="search"])::placeholder{color:var(--sage-faint);opacity:1}
.settings-profile{
.settings-profile-avatar{width:44px;height:44px;font-size:16px}
.settings-observed-group.settings-observed-card{border-radius:12px;padding:16px}
.settings-profile-fields{margin-top:0;gap:14px}
.settings-chip-block{margin-top:0}
.settings-chip{background:var(--sage-raised);border:0;color:var(--sage-muted);min-height:30px;padding:4px 12px}
.settings-chip.is-selected{background:var(--sage-primary);color:var(--sage-primary-text)}
.settings-chip.ds1-solid-disabled,.settings-chip.ds1-solid-disabled:disabled{border:0}
.settings-policy-badge{background:var(--sage-raised);border:0;border-radius:999px;color:var(--sage-muted);padding:4px 10px;font-size:var(--sage-fs-xs);font-weight:500;white-space:nowrap;font-variant-numeric:tabular-nums}
.m4-tag-input{width:128px;min-height:30px;height:30px;border-radius:999px;padding:0 12px}
.settings-grouped-row .text-button{white-space:nowrap}
.settings-observed-note{margin:0;font-size:var(--sage-fs-sm)}
}
.settings-appearance{
.appearance-style-block,.appearance-live-preview{border-bottom:0;padding:0}
.style-card-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;min-width:0}
.style-card{position:relative;flex-flow:column;align-items:stretch;gap:10px;min-height:0;max-height:none;padding:10px;border-radius:12px;cursor:pointer}
.style-card:hover:not(:disabled){background:var(--sage-raised);border-color:var(--sage-divider)}
.style-card.is-selected{border:1.5px solid var(--sage-brand);box-shadow:none;background:var(--sage-surface)}
.style-card:disabled{background:var(--sage-disabled);color:var(--sage-disabled-text);border-color:var(--sage-border-tertiary);opacity:1;cursor:not-allowed}
.style-card-copy{gap:3px}
.style-card-name{font-size:var(--sage-fs-body-sm)}
.style-card-description{font-size:var(--sage-fs-xs);line-height:1.35;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.style-card-default-badge{padding:2px 6px;background:var(--sage-overlay);color:var(--sage-ink)}
.style-card-status{padding:2px 8px;background:var(--sage-brand-soft);color:var(--sage-tag-text);font-weight:500}
.appearance-inline-row{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:48px;padding:12px 16px;border-bottom:1px solid var(--sage-divider-hairline)}
.appearance-inline-row:last-child{border-bottom:0}
.appearance-actions{margin-top:0}
button[type="submit"]{background:var(--sage-primary);color:var(--sage-primary-text);border-radius:8px;min-height:36px;padding:6px 16px}
button[type="submit"]:disabled{background:var(--sage-disabled);color:var(--sage-disabled-text);opacity:1}
.settings-observed-row{padding:0}
}
.style-card-check{position:absolute;top:6px;right:6px;width:18px;height:18px;border-radius:999px;background:var(--sage-brand);color:var(--sage-primary-text);display:inline-grid;place-items:center}
.style-card-mini-desktop{display:grid;grid-template-columns:26% 74%;width:100%;height:64px;overflow:hidden;border:1px solid var(--sage-border);border-top-width:3px;flex:none}
.style-card-mini-desktop[hidden]{display:none}
.style-card-mini-rail{gap:5px;padding:7px 5px}
.style-card-mini-rail-dot{width:8px;height:8px;border-radius:999px;flex:none}
.style-card-mini-rail-line{width:100%;height:4px;border-radius:2px;flex:none}
.style-card-mini-canvas{justify-content:space-between;gap:5px;padding:7px}
.style-card-mini-sheet{height:22px;border:1px solid var(--sage-border);border-radius:4px}
.style-card-mini-composer{height:14px;padding:0 4px;border:1px solid var(--sage-border);border-radius:4px}
.style-card-mini-seal{width:6px;height:6px;border-radius:999px;flex:none}
.style-card-mini-send{width:14px;height:6px;border-radius:999px;flex:none}
.style-card-meta-row{display:flex;align-items:center;gap:6px;margin-top:auto;flex-wrap:wrap}
.style-card-radius{padding:2px 6px;border-radius:6px;background:var(--sage-raised);color:var(--sage-muted);font-size:var(--sage-fs-xs);font-variant-numeric:tabular-nums}
.settings-appearance-select-row{gap:16px;min-height:48px;padding:10px 16px;border-bottom:1px solid var(--sage-divider-hairline);font-size:var(--sage-fs-body-sm);color:var(--sage-ink)}
.settings-appearance-select-row:last-child{border-bottom:0}
.settings-appearance-select-row>span{font-weight:500}
.settings-appearance-select-row select{min-width:210px}
.settings-notifications{
.settings-notification-matrix{border:0;border-radius:0;background:transparent}
.settings-notification-matrix thead th{background:var(--sage-raised);font-size:var(--sage-fs-xs);font-weight:500;color:var(--sage-muted);border-bottom:1px solid var(--sage-divider-hairline);padding:10px 16px}
.settings-notification-matrix tbody :is(th,td){padding:12px 16px}
.settings-toggle-row{border:0;border-bottom:1px solid var(--sage-divider-hairline);border-radius:0;background:transparent;padding:12px 16px;min-height:48px;justify-content:space-between}
.settings-notification-window{display:flex;align-items:center;justify-content:space-between;gap:12px;border:0;border-radius:0;background:transparent;padding:12px 16px;min-height:48px}
.settings-notification-window input[type="time"]{margin-left:0;border:0;border-radius:8px;padding:6px 10px;min-height:34px;font-variant-numeric:tabular-nums}
.settings-grouped-row>.sg-feature-gate-inline{margin:0;border:0;padding:0;background:transparent}
}
.settings-dnd-times{font-variant-numeric:tabular-nums}
.settings-dnd-sep{color:var(--sage-faint);font-size:var(--sage-fs-sm)}
.settings-memory-quick-bar{gap:8px;padding:12px 14px;background:var(--sage-raised);border-radius:12px;
.settings-memory-quick-add{display:flex;align-items:center;gap:8px;width:100%}
.settings-memory-quick-add :is(select,input){background:var(--sage-surface);border:0;border-radius:8px;min-height:34px;height:34px;color:var(--sage-ink);font-size:var(--sage-fs-body-sm)}
button[aria-label="快速添加记忆"]{background:var(--sage-primary);color:var(--sage-primary-text);border:0;border-radius:8px;min-height:34px;height:34px;padding:0 14px}
button[aria-label="快速添加记忆"]:disabled{background:var(--sage-disabled);color:var(--sage-disabled-text);opacity:1}
}
.settings-memory{
.settings-memory-item{gap:6px;padding:12px 16px;border:0;border-bottom:1px solid var(--sage-divider-hairline);border-radius:0;background:transparent}
.settings-memory-item:last-child{border-bottom:0}
.settings-memory-content{font-size:var(--sage-fs-body-sm);font-weight:500;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.settings-memory-actions{gap:6px;min-height:0}
.settings-memory-actions small{margin-right:auto;color:var(--sage-faint);font-size:var(--sage-fs-xs);font-variant-numeric:tabular-nums}
.settings-memory-action-btn{opacity:1;color:var(--sage-faint);background:transparent;border:0;border-radius:6px;padding:4px 8px;min-height:26px;font-size:var(--sage-fs-xs);font-weight:500;white-space:nowrap;cursor:pointer}
.settings-memory-action-btn:hover:not(:disabled){color:var(--sage-ink);background:var(--sage-raised)}
.settings-memory-action-btn.danger-button:hover:not(:disabled){color:var(--sage-danger);background:var(--sage-danger-soft)}
.settings-memory-action-btn:disabled{background:transparent;color:var(--sage-disabled-text);opacity:1;cursor:not-allowed}
.settings-observed-note{margin:0;padding:12px 16px;font-size:var(--sage-fs-sm)}
}
.sg-kbd{border-color:var(--sage-s4-border);border-bottom-width:1px;box-shadow:inset 0 -1px 0 var(--sage-s4-border);min-width:24px;height:24px;padding:0 6px;font-size:var(--sage-fs-xs);font-weight:500;font-variant-numeric:tabular-nums}
.settings-shortcuts-toolbar{gap:12px;flex-wrap:wrap;min-width:0}
.settings-shortcuts-toolbar .settings-search{flex:1 1 280px;margin:0}
.settings-shortcut-card{border:0;background:transparent;padding:0}
.settings-shortcut-keycell{margin-left:auto;flex-shrink:0}
.settings-shortcut-conflict{color:var(--sage-warning);white-space:nowrap}
.shortcuts-columns .settings-grouped-card ul{margin:0;padding:0;list-style:none}
.shortcuts-columns .settings-observed-row{padding:10px 16px;min-height:48px;border-bottom:1px solid var(--sage-divider-hairline)}
.settings-shortcuts-edit{padding:2px;border:0;background:transparent;border-radius:6px}
.settings-shortcuts-edit:hover:not(:disabled){background:var(--sage-raised)}
.settings-shortcut-quickref{margin-top:0;padding:10px 16px;border-top:1px solid var(--sage-divider-hairline)}
}
@media(max-width:1024px){.sage-desktop .settings-appearance .style-card-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:620px){.sage-desktop .settings-appearance .style-card-grid{grid-template-columns:minmax(0,1fr)}}`
