/** BR-04: styles for the shared primitives that had no existing rule. Buttons, icon
 *  buttons and the dialog shell reuse `.sg-button` / `.sg-button-secondary` / `.text-button` /
 *  `.danger-button` / `.icon-button` / `.sg-dialog-backdrop` / `.sg-dialog`; only the new
 *  action row, checkbox and segmented control are declared here. Colours stay on semantic
 *  tokens and the type/radius values stay on the DESIGN.md scale. */
export const SAGE_DESKTOP_UI_CSS: string = `
.sage-desktop .icon-button:hover:not(:disabled) { background: var(--sage-raised); color: var(--sage-ink); }
.sage-desktop .icon-button:disabled { color: var(--sage-disabled-text); }
.sage-desktop .icon-button-danger { color: var(--sage-danger); }
.sage-desktop .sg-dialog-message { margin: 0 0 16px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); line-height: 1.6; overflow-wrap: anywhere; }
.sage-desktop .sg-dialog-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 20px; }
.sage-desktop .sg-dialog-actions > * { flex: none; white-space: nowrap; }
.sage-desktop .sg-button, .sage-desktop .text-button, .sage-desktop .danger-button { white-space: nowrap; }
.sage-desktop .sg-checkbox { position: relative; display: inline-flex; align-items: center; gap: 8px; min-height: 24px; color: var(--sage-ink); font-size: var(--sage-fs-body-sm); line-height: 1.5; cursor: pointer; }
.sage-desktop .sg-checkbox.is-disabled { color: var(--sage-disabled-text); cursor: default; }
.sage-desktop .sg-checkbox input { position: absolute; width: 1px; height: 1px; margin: 0; opacity: 0; }
.sage-desktop .sg-checkbox-box { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 16px; height: 16px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-primary-text); }
.sage-desktop .sg-checkbox input:checked + .sg-checkbox-box { border-color: var(--sage-primary); background: var(--sage-primary); }
.sage-desktop .sg-checkbox input:focus-visible + .sg-checkbox-box { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .sg-checkbox input:disabled + .sg-checkbox-box { border-color: var(--sage-disabled); background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sage-desktop .sg-checkbox-label { min-width: 0; overflow-wrap: anywhere; }
.sage-desktop .sg-segmented { display: inline-flex; align-items: center; gap: 4px; padding: 4px; border: 1px solid var(--sage-border-tertiary); border-radius: 6px; background: var(--sage-raised); }
.sage-desktop .sg-segmented-item { flex: none; min-height: 24px; padding: 4px 12px; border: 0; border-radius: 6px; background: transparent; color: var(--sage-muted); font-size: var(--sage-fs-sm); line-height: 1.5; }
.sage-desktop .sg-segmented-item.is-selected { background: var(--sage-surface); color: var(--sage-ink); box-shadow: var(--sage-shadow); }
.sage-desktop .sg-segmented-item:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .sg-segmented-item:disabled { color: var(--sage-disabled-text); }
.sage-desktop .sg-field { width: 100%; min-height: 32px; padding: 8px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); line-height: 1.5; }
.sage-desktop .sg-field::placeholder { color: var(--sage-faint); }
.sage-desktop .sg-field:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); border-color: var(--sage-field-border); }
.sage-desktop .sg-field:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sage-desktop .sg-field.is-invalid { border-color: var(--sage-danger); }
.sage-desktop .sg-field-multiline { min-height: 72px; resize: vertical; }
.sage-desktop .sg-select { width: 100%; min-height: 32px; padding: 8px 32px 8px 12px; border: 1px solid var(--sage-border); border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); line-height: 1.5; }
.sage-desktop .sg-select:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .sg-select:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text); }
.sage-desktop .sg-switch { position: relative; display: inline-flex; align-items: center; flex: none; width: 36px; height: 22px; padding: 4px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-raised); }
.sage-desktop .sg-switch.is-on { border-color: var(--sage-primary); background: var(--sage-primary); }
.sage-desktop .sg-switch:disabled { border-color: var(--sage-disabled); background: var(--sage-disabled); }
.sage-desktop .sg-switch:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .sg-switch-knob { width: 14px; height: 14px; border-radius: 999px; background: var(--sage-primary-text); box-shadow: var(--sage-shadow); }
.sage-desktop .sg-switch.is-on .sg-switch-knob { transform: translateX(14px); }
.sage-desktop .sg-switch:disabled .sg-switch-knob { background: var(--sage-disabled-text); }
.sage-desktop .sg-choice-chip { display: inline-flex; align-items: center; gap: 8px; flex: none; min-height: 28px; padding: 4px 12px; border: 1px solid var(--sage-border); border-radius: 999px; background: var(--sage-surface); color: var(--sage-muted); font-size: var(--sage-fs-sm); line-height: 1.5; }
.sage-desktop .sg-choice-chip.is-selected { border-color: var(--sage-brand-border); background: var(--sage-raised); color: var(--sage-ink); }
.sage-desktop .sg-choice-chip:disabled { border-color: var(--sage-disabled); color: var(--sage-disabled-text); }
.sage-desktop .sg-choice-chip:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }
.sage-desktop .sg-card-flush { padding: 0; overflow: hidden; }
.sage-desktop .sg-card-header { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--sage-divider-hairline); color: var(--sage-ink); }
.sage-desktop .sg-card-header.is-stacked { gap: 12px; }
.sage-desktop .sg-card-header-text { display: flex; align-items: center; gap: 8px; min-width: 0; }
.sage-desktop .sg-card-header.is-stacked .sg-card-header-text { flex-direction: column; align-items: flex-start; gap: 0; }
.sage-desktop .sg-card-header-title { flex: none; font-size: var(--sage-fs-body); font-weight: 500; white-space: nowrap; }
.sage-desktop .sg-card-header-subtitle { min-width: 0; color: var(--sage-muted); font-size: var(--sage-fs-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sage-desktop .sg-card-header-actions { display: flex; flex: 1 1 auto; align-items: center; justify-content: flex-end; gap: 8px; }
.sage-desktop .sg-card-header-actions > * { flex: none; white-space: nowrap; }
.sage-desktop .sg-page-header { display: flex; align-items: flex-end; gap: 12px; }
.sage-desktop .sg-page-header-text { min-width: 0; }
.sage-desktop .sg-page-header h1 { margin: 0; color: var(--sage-ink); font-size: var(--sage-fs-page); font-weight: 500; }
.sage-desktop .sg-page-header p { margin: 0; padding-top: 8px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.sage-desktop .sg-page-header-actions { display: flex; flex: 1 1 auto; justify-content: flex-end; gap: 8px; }
.sage-desktop .sg-page-header-actions > * { flex: none; white-space: nowrap; }
.sage-desktop .sg-inline-notice { display: flex; align-items: center; gap: 8px; min-height: 34px; padding: 8px; color: var(--sage-muted); font-size: var(--sage-fs-body-sm); }
.sage-desktop .sg-inline-notice-info { display: inline-flex; gap: 8px; padding: 8px 12px; border-radius: 6px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-sm); }
.sage-desktop .sg-inline-notice-error { color: var(--sage-danger); }
.sage-desktop .sg-inline-notice-text { min-width: 0; overflow-wrap: anywhere; }
.sage-desktop .sg-inline-notice-action { flex: none; min-height: 24px; padding: 0 4px; border: 0; background: transparent; color: var(--sage-brand); font-size: var(--sage-fs-body-sm); }
.sage-desktop .sg-inline-notice-action:hover { color: var(--sage-brand-action-hover); }
.sage-desktop .sg-count-badge { display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 999px; font-size: var(--sage-fs-xs); font-weight: 600; }
.sage-desktop .sg-count-badge-brand { background: var(--sage-raised); color: var(--sage-brand); }
.sage-desktop .sg-count-badge-accent { background: var(--sage-brand); color: var(--sage-action-text); }
.sage-desktop .sg-kbd-group { display: inline-flex; align-items: center; gap: 4px; flex: none; }
.sage-desktop .sg-kbd { display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: 22px; height: 22px; padding: 0 4px; border: 1px solid var(--sage-border); border-bottom-width: 2px; border-radius: 6px; background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-sm); }
.sage-desktop .search-dialog { width: min(760px, calc(100vw - 32px)); max-height: calc(100dvh - 48px); overflow: auto; padding: 20px; }
.sage-desktop .sg-feature-gate { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border: 1px solid var(--sage-border); border-radius: 10px; background: var(--sage-raised); color: var(--sage-ink); }
.sage-desktop .sg-feature-gate.is-compact { padding: 8px 12px; gap: 4px; }
.sage-desktop .sg-feature-gate-inline { flex-direction: row; align-items: flex-start; gap: 8px; padding: 8px 12px; border-radius: 6px; }
.sage-desktop .sg-feature-gate-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sage-desktop .sg-feature-gate-title-row { display: inline-flex; align-items: center; gap: 8px; min-width: 0; color: var(--sage-ink); }
.sage-desktop .sg-feature-gate-title { font-size: var(--sage-fs-body-sm); font-weight: 500; color: var(--sage-ink); }
.sage-desktop .sg-feature-gate-badge { flex: none; padding: 4px 8px; border-radius: 999px; background: var(--sage-surface); border: 1px solid var(--sage-border); color: var(--sage-brand); font-size: var(--sage-fs-xs); line-height: 1.4; font-weight: 500; white-space: nowrap; }
.sage-desktop .sg-feature-gate-summary { margin: 0; font-size: var(--sage-fs-sm); line-height: 1.5; color: var(--sage-muted); min-width: 0; overflow-wrap: anywhere; }
.sage-desktop .sg-feature-gate-guidance { margin: 0; font-size: var(--sage-fs-sm); line-height: 1.5; color: var(--sage-faint); overflow-wrap: anywhere; }
`
