/** T-W7-03 (Stitch A16): the 400px extension-package drawer.
 *
 * Flat 1px segments, no nested cards and no shadow. Kept out of `styles-mcp.ts` so the
 * existing 220-line MCP sheet ceiling stays intact. The built-in uninstall control is a
 * solid disabled block with opacity pinned to 1.
 */
export const SAGE_DESKTOP_PLUGIN_DRAWER_CSS: string = `
.sage-desktop .plugin-drawer { position: fixed; top: 0; right: 0; bottom: 0; z-index: 45; width: min(400px, calc(100% - 24px)); display: flex; flex-direction: column; overflow-y: auto; overscroll-behavior: contain; padding: 24px; background: var(--sage-surface); border-left: 1px solid var(--sage-border); border-radius: 0; box-shadow: none; color: var(--sage-ink); }
.sage-desktop .plugin-drawer-body { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.sage-desktop .plugin-drawer-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .plugin-drawer-head > div { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.sage-desktop .plugin-drawer-body > section { display: flex; flex-direction: column; gap: 8px; padding-bottom: 12px; border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .plugin-drawer-body > section:last-child { border-bottom: 0; padding-bottom: 0; }
.sage-desktop .plugin-drawer h2 { font-size: var(--sage-fs-section); color: var(--sage-ink); }
.sage-desktop .plugin-drawer h3 { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .plugin-uninstall-locked { align-self: flex-start; padding: 8px 14px; border: 0; border-radius: 10px; background: var(--sage-raised); color: var(--sage-muted); font-family: inherit; font-size: var(--sage-fs-sm); font-weight: 500; opacity: 1; cursor: not-allowed; }
.sage-desktop .plugin-uninstall-impact { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; }
.sage-desktop .plugin-drawer-step { display: flex; flex-direction: column; gap: 4px; }
.sage-desktop .plugin-drawer-step-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sage-desktop .plugin-drawer-step-head strong { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .plugin-drawer-step-head button { margin-left: auto; }
.sage-desktop .plugin-drawer-step-num { width: 20px; height: 20px; border-radius: 999px; background: var(--sage-primary); color: var(--sage-primary-text); font-size: var(--sage-fs-xs); font-weight: 600; display: inline-flex; align-items: center; justify-content: center; flex: none; font-variant-numeric: tabular-nums; }
.sage-desktop .plugin-drawer-foot { margin-top: auto; padding-top: 12px; border-top: 1px solid var(--sage-border-tertiary); display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
.sage-desktop .access-plan-drawer { width: min(400px, calc(100% - 24px)); border-radius: 0; box-shadow: none; }
.sage-desktop .access-plan-num { font-variant-numeric: tabular-nums; }
.sage-desktop .access-plan-code-row { display: flex; align-items: center; gap: 8px; }
.sage-desktop .access-plan-code-input { flex: 1; min-width: 0; min-height: 32px; padding: 6px 10px; border-radius: 6px; border: 1px solid var(--sage-field-border); background: var(--sage-surface); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .access-plan-freeze-banner { padding: 8px 10px; border: 0; border-left: 2px solid var(--sage-primary); border-radius: 0; background: var(--sage-raised); color: var(--sage-ink); font-size: var(--sage-fs-body-sm); }
.sage-desktop .access-plan-notice { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border: 0; border-left: 2px solid var(--sage-border); border-radius: 0; font-size: var(--sage-fs-body-sm); }
.sage-desktop .access-plan-notice-warn { background: var(--sage-warning-soft); color: var(--sage-warning); border-left-color: var(--sage-warning); }
.sage-desktop .access-plan-notice-danger { background: var(--sage-danger-soft); color: var(--sage-danger); border-left-color: var(--sage-danger); }
.sage-desktop .access-plan-section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sage-desktop .access-plan-badge { padding: 2px 8px; border-radius: 999px; background: var(--sage-raised); color: var(--sage-ink); font-size: var(--sage-fs-xs); font-weight: 600; font-variant-numeric: tabular-nums; }
.sage-desktop .access-plan-badge[data-overall-state="succeeded"] { background: var(--sage-success-soft); color: var(--sage-success); }
.sage-desktop .access-plan-badge[data-overall-state="partial_blocked"] { background: var(--sage-warning-soft); color: var(--sage-warning); }
.sage-desktop .access-plan-badge[data-overall-state="failed"] { background: var(--sage-danger-soft); color: var(--sage-danger); }
.sage-desktop .access-plan-bucket-groups { display: flex; flex-direction: column; gap: 6px; }
.sage-desktop .access-plan-bucket { display: flex; flex-direction: column; gap: 6px; padding: 8px 0; border: 0; border-bottom: 1px solid var(--sage-divider-hairline); border-radius: 0; background: transparent; }
.sage-desktop .access-plan-bucket:last-child { border-bottom: 0; }
.sage-desktop .access-plan-kb-layer-row { padding: 6px 8px; border-radius: 6px; background: var(--sage-raised); color: var(--sage-muted); font-size: var(--sage-fs-xs); }
.sage-desktop .access-plan-four-state-bar { display: flex; flex-wrap: wrap; gap: 6px; }
.sage-desktop .access-plan-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.sage-desktop .access-plan-item-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px; border: 0; border-radius: 6px; background: var(--sage-raised); }
.sage-desktop .access-plan-item-row > div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.sage-desktop .access-plan-item-row strong { font-size: var(--sage-fs-body-sm); color: var(--sage-ink); overflow-wrap: anywhere; }
.sage-desktop .access-plan-version { font-size: var(--sage-fs-xs); color: var(--sage-muted); font-weight: 500; flex-shrink: 0; font-variant-numeric: tabular-nums; }
.sage-desktop .access-plan-checkbox-row { display: flex; align-items: center; gap: 8px; font-size: var(--sage-fs-body-sm); color: var(--sage-ink); cursor: pointer; }
.sage-desktop .access-plan-sync-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border: 0; border-radius: 6px; background: var(--sage-raised); }
.sage-desktop .access-plan-sync-bar > div { display: flex; flex-direction: column; gap: 2px; }
.sage-desktop .access-plan-receipt-card { display: flex; flex-direction: column; gap: 6px; padding: 8px 0; border: 0; border-bottom: 1px solid var(--sage-divider-hairline); border-radius: 0; background: transparent; }
.sage-desktop .access-plan-receipt-card:last-child { border-bottom: 0; }
.sage-desktop .access-plan-meta-line { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sage-desktop .access-plan-state-pill { padding: 2px 8px; border-radius: 999px; font-size: var(--sage-fs-xs); font-weight: 500; background: var(--sage-raised); color: var(--sage-ink); font-variant-numeric: tabular-nums; }
.sage-desktop .access-plan-state-pill[data-item-state="succeeded"] { background: var(--sage-success-soft); color: var(--sage-success); }
.sage-desktop .access-plan-state-pill[data-item-state="failed"] { background: var(--sage-danger-soft); color: var(--sage-danger); }
.sage-desktop .access-plan-state-pill[data-item-state="pending"] { background: var(--sage-warning-soft); color: var(--sage-warning); }
.sage-desktop .access-plan-seven-dims { display: flex; flex-wrap: wrap; gap: 4px; }
.sage-desktop .access-plan-dim-chip { padding: 2px 6px; border: 0; border-radius: 4px; font-size: var(--sage-fs-xs); background: var(--sage-raised); color: var(--sage-muted); font-variant-numeric: tabular-nums; }
.sage-desktop .access-plan-dim-chip[data-dim-pass="true"] { background: var(--sage-success-soft); color: var(--sage-success); }
.sage-desktop .access-plan-dim-chip[data-dim-pass="false"] { background: var(--sage-danger-soft); color: var(--sage-danger); }
:root .sage-desktop.sage-desktop .sage-drawer-scrim { position: fixed; inset: 0; z-index: 44; background: color-mix(in oklab, var(--sage-ink) 25%, transparent); }
:root .sage-desktop.sage-desktop .plugin-drawer[data-uninstall-layer="behind"] { z-index: 41; }
.sage-desktop .plugin-uninstall-mode-pill { position: fixed; top: 12px; right: 16px; z-index: 48; display: inline-flex; align-items: center; gap: 4px; padding: 4px; border-radius: 999px; background: var(--sage-surface); border: 1px solid var(--sage-border); }
.sage-desktop .plugin-uninstall-mode-btn { min-height: 28px; padding: 4px 12px; border-radius: 999px; font-size: var(--sage-fs-xs); font-weight: 500; color: var(--sage-muted); background: transparent; white-space: nowrap; }
.sage-desktop .plugin-uninstall-mode-btn[aria-pressed="true"] { background: var(--sage-ink); color: var(--sage-surface); }
.sage-desktop .plugin-uninstall-modal-wrap { position: fixed; inset: 0; z-index: 46; display: flex; align-items: center; justify-content: center; padding: 24px; }
.sage-desktop .plugin-uninstall-modal { width: min(480px, 100%); padding: 24px; border-radius: 14px; border: 0; box-shadow: 0 0 0 1px var(--sage-border), var(--sage-shadow); background: var(--sage-surface); color: var(--sage-ink); display: flex; flex-direction: column; gap: 16px; }
.sage-desktop .plugin-uninstall-modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.sage-desktop .plugin-uninstall-modal-head > div { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.sage-desktop .plugin-uninstall-modal-head h3 { font-size: var(--sage-fs-section); font-weight: 600; color: var(--sage-ink); margin: 0; }
.sage-desktop .plugin-uninstall-danger-badge { align-self: flex-start; padding: 2px 10px; border-radius: 999px; background: var(--sage-danger-soft); color: var(--sage-danger); font-size: var(--sage-fs-xs); font-weight: 600; white-space: nowrap; }
.sage-desktop .plugin-uninstall-impact-rows { display: flex; flex-direction: column; border-top: 1px solid var(--sage-border-tertiary); border-bottom: 1px solid var(--sage-border-tertiary); }
.sage-desktop .plugin-uninstall-impact-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--sage-border-tertiary); font-size: var(--sage-fs-body-sm); color: var(--sage-ink); }
.sage-desktop .plugin-uninstall-impact-row:last-child { border-bottom: 0; }
.sage-desktop .plugin-uninstall-impact-label { color: var(--sage-faint); font-size: var(--sage-fs-sm); flex-shrink: 0; }
.sage-desktop .plugin-uninstall-modal-foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding-top: 24px; border-top: 1px solid var(--sage-border-tertiary); }
:root[data-sage-theme-effective="dark"] .sage-desktop.sage-desktop .sage-drawer-scrim { background: color-mix(in oklab, var(--sage-canvas) 60%, transparent); }
@media (prefers-color-scheme: dark) {
  :root[data-sage-theme-effective="unknown"] .sage-desktop.sage-desktop .sage-drawer-scrim,
  :root:not([data-sage-theme-effective]) .sage-desktop.sage-desktop .sage-drawer-scrim { background: color-mix(in oklab, var(--sage-canvas) 60%, transparent); }
}
:root .sage-desktop.sage-desktop :is(.plugin-drawer, .wf-detail-drawer, .connector-drawer, .inbox-channels-drawer, .sage-side-chat-drawer),
:root[data-sage-style] .sage-desktop.sage-desktop :is(.plugin-drawer, .wf-detail-drawer, .connector-drawer, .inbox-channels-drawer, .sage-side-chat-drawer) {
  position: fixed; top: 0; right: 0; bottom: 0; left: auto;
  width: 400px; max-width: 100vw; height: 100vh; max-height: 100vh;
  border: 0; border-left: 1px solid var(--sage-border); border-radius: 0;
  box-shadow: none; background: var(--sage-surface);
  backdrop-filter: none; -webkit-backdrop-filter: none;
  overflow-y: auto; overscroll-behavior: contain; z-index: 45; box-sizing: border-box;
}
:root .sage-desktop.sage-desktop .plugin-drawer[data-uninstall-layer="behind"],
:root[data-sage-style] .sage-desktop.sage-desktop .plugin-drawer[data-uninstall-layer="behind"] { z-index: 41; }
:root .sage-desktop.sage-desktop .inbox-channels-drawer { display: flex; flex-direction: column; gap: 16px; padding: 24px; color: var(--sage-ink); }
:root .sage-desktop.sage-desktop .sage-side-chat-drawer { display: flex; flex-direction: column; gap: 12px; padding: 20px; color: var(--sage-ink); }
:root .sage-desktop.sage-desktop .market-topbar { gap: 12px; flex-wrap: wrap; overflow: visible; }
:root .sage-desktop.sage-desktop .market-topbar-actions { flex: 1 1 360px; min-width: 0; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-left: auto; }
:root .sage-desktop.sage-desktop .market-topbar-actions > input { flex: 1 1 220px; min-width: 0; max-width: 320px; }
:root .sage-desktop.sage-desktop .ds1-modal-backdrop { position: fixed; inset: 0; z-index: 60; background: color-mix(in oklab, var(--sage-canvas) 65%, transparent); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); }
:root[data-sage-theme-effective="dark"] .sage-desktop.sage-desktop .ds1-modal-backdrop { background: color-mix(in oklab, var(--sage-canvas) 70%, transparent); }
@media (prefers-color-scheme: dark) {
  :root[data-sage-theme-effective="unknown"] .sage-desktop.sage-desktop .ds1-modal-backdrop,
  :root:not([data-sage-theme-effective]) .sage-desktop.sage-desktop .ds1-modal-backdrop { background: color-mix(in oklab, var(--sage-canvas) 70%, transparent); }
}
:root .sage-desktop.sage-desktop .ds1-modal-card { max-height: min(840px, calc(100vh - 48px)); overflow-y: auto; }
:root .sage-desktop.sage-desktop .sage-modal-frosted-backdrop { position: fixed; inset: 0; z-index: 50; display: grid; place-items: center; padding: 24px; background: color-mix(in oklab, var(--sage-canvas) 65%, color-mix(in oklab, var(--sage-ink) 14%, transparent)); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); box-sizing: border-box; }
:root .sage-desktop.sage-desktop .sage-modal-frosted-backdrop:has(> .sage-wizard-modal) { left: 256px; background: color-mix(in oklab, var(--sage-ink) 15%, transparent); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); }
:root[data-sage-theme-effective="dark"] .sage-desktop.sage-desktop .sage-modal-frosted-backdrop { background: color-mix(in oklab, var(--sage-canvas) 65%, transparent); }
@media (prefers-color-scheme: dark) {
  :root[data-sage-theme-effective="unknown"] .sage-desktop.sage-desktop .sage-modal-frosted-backdrop,
  :root:not([data-sage-theme-effective]) .sage-desktop.sage-desktop .sage-modal-frosted-backdrop { background: color-mix(in oklab, var(--sage-canvas) 65%, transparent); }
}
:root .sage-desktop.sage-desktop .sage-wizard-modal { width: min(660px, calc(100% - 32px)); max-height: min(852px, calc(100vh - 48px)); border-radius: 14px; border: 0; box-shadow: 0 0 0 1px var(--sage-border), var(--sage-shadow); background: var(--sage-surface); color: var(--sage-ink); display: flex; flex-direction: column; overflow: hidden; box-sizing: border-box; }
:root .sage-desktop.sage-desktop .sage-wizard-modal[data-step="1"] .sage-wizard-modal-head { padding: 16px 24px 10px; gap: 8px; }
:root .sage-desktop.sage-desktop .sage-wizard-modal[data-step="1"] .sg-page-header { margin-bottom: 0; }
:root .sage-desktop.sage-desktop .sage-wizard-modal[data-step="1"] .sage-wizard-modal-body { padding: 12px 24px; gap: 10px; }
:root .sage-desktop.sage-desktop .sage-wizard-modal[data-step="1"] .sg-card { padding: 14px 16px; gap: 8px; }
:root .sage-desktop.sage-desktop .sage-wizard-modal[data-step="6"] { width: min(820px, calc(100% - 32px)); max-height: min(852px, calc(100vh - 48px)); }
:root .sage-desktop.sage-desktop .sage-wizard-modal .sg-card { border: 0; background: var(--sage-canvas); }
:root .sage-desktop.sage-desktop .sage-wizard-preview-details { border-top: 1px solid var(--sage-divider-hairline); padding-top: 8px; }
:root .sage-desktop.sage-desktop .sage-wizard-preview-details > summary { cursor: pointer; font-size: var(--sage-fs-sm); color: var(--sage-muted); padding: 4px 0; }
:root .sage-desktop.sage-desktop .sage-wizard-modal-head { flex: none; padding: 20px 24px 12px; border-bottom: 1px solid var(--sage-divider-hairline); display: flex; flex-direction: column; gap: 10px; }
:root .sage-desktop.sage-desktop .sage-wizard-modal-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 16px 24px; display: flex; flex-direction: column; gap: 14px; }
:root .sage-desktop.sage-desktop .sage-wizard-modal-body .sg-profile-layout { grid-template-columns: 1fr; gap: 12px; }
:root .sage-desktop.sage-desktop .sage-wizard-modal-foot { flex: none; padding: 12px 24px 20px; border-top: 1px solid var(--sage-divider-hairline); background: var(--sage-surface); display: flex; flex-direction: column; gap: 8px; }
:root .sage-desktop.sage-desktop .mcp-form.sage-mcp-modal,
:root[data-sage-style] .sage-desktop.sage-desktop .mcp-form.sage-mcp-modal { width: min(680px, calc(100vw - 48px)); max-height: min(840px, calc(100vh - 48px)); border-radius: 14px; border: 0; box-shadow: 0 0 0 1px var(--sage-border), var(--sage-shadow); background: var(--sage-surface); display: flex; flex-direction: column; gap: 0; padding: 0; overflow: hidden; box-sizing: border-box; }
:root .sage-desktop.sage-desktop .sage-mcp-modal > .mcp-form-header { flex: none; padding: 20px 24px 12px; }
:root .sage-desktop.sage-desktop .sage-mcp-modal > .sg-mcp-v2 { flex: 1 1 auto; min-height: 0; gap: 0; overflow: hidden; }
.sage-desktop .sg-mcp-scroll-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; gap: 12px; }
:root .sage-desktop.sage-desktop .sage-mcp-modal .sg-mcp-scroll-body { padding: 16px 24px; }
:root .sage-desktop.sage-desktop .sage-mcp-modal .sg-mcp-scroll-body > .sg-mcp-v2 { max-height: none; overflow: visible; padding-right: 0; }
:root .sage-desktop.sage-desktop .sage-mcp-modal .sg-mcp-footer { flex: none; padding: 12px 24px 20px; background: var(--sage-surface); }
:root .sage-desktop.sage-desktop .mcp-a18b-step-row { border: 0; border-bottom: 1px solid var(--sage-divider-hairline); border-left: 2px solid var(--sage-border); border-radius: 0; background: transparent; padding: 8px 12px; }
:root .sage-desktop.sage-desktop .sg-mcp-preset-card { height: auto; white-space: normal; align-items: flex-start; }
.sage-excel-diff-backdrop { position: fixed; inset: 0; z-index: 50; display: grid; place-items: center; padding: 24px; background: color-mix(in oklab, var(--sage-ink) 25%, transparent); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); box-sizing: border-box; }
:root[data-sage-theme-effective="dark"] .sage-excel-diff-backdrop { background: color-mix(in oklab, var(--sage-canvas) 60%, transparent); }
.sage-excel-diff-modal { width: min(1060px, calc(100vw - 64px)); max-width: min(1060px, calc(100vw - 64px)); height: auto; max-height: min(820px, calc(100vh - 48px)); border-radius: 14px; border: 1px solid var(--sage-border); background: var(--sage-surface); overflow: hidden; display: flex; flex-direction: column; box-sizing: border-box; }
.sage-desktop.sage-desktop.excel-diff-window[data-embedded="true"] { min-height: 0; height: auto; max-height: 100%; overflow: hidden; background: var(--sage-surface); }
.sage-desktop.excel-diff-window[data-embedded="true"] .excel-diff-header { background: var(--sage-canvas); padding: 14px 24px; }
.sage-desktop.excel-diff-window[data-embedded="true"] .excel-diff-redlines { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 20px; background: var(--sage-raised); padding: 10px 24px; }
.sage-desktop.excel-diff-window[data-embedded="true"] .excel-diff-redline-banner { padding: 0; border-bottom: 0; }
.sage-desktop.excel-diff-window[data-embedded="true"] .excel-diff-redline { display: inline-flex; align-items: center; gap: 8px; padding: 0; border-bottom: 0; }
.sage-desktop.excel-diff-window[data-embedded="true"] .excel-diff-body { background: var(--sage-surface); padding: 20px 24px; }
.sage-desktop.excel-diff-window[data-embedded="true"] .excel-diff-footer { background: var(--sage-canvas); padding: 14px 24px; }
@media (max-width: 860px) { :root .sage-desktop.sage-desktop .sage-modal-frosted-backdrop:has(> .sage-wizard-modal) { left: 52px; } }
@media (max-width: 1024px) { :root .sage-desktop.sage-desktop :is(.plugin-drawer, .wf-detail-drawer, .connector-drawer, .inbox-channels-drawer, .sage-side-chat-drawer) { width: min(400px, 100vw); } }
`
